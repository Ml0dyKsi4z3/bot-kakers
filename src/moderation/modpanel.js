// modpanel.js: rozbudowany panel moderacji (dashboard, sprawy, gracze, aktywne kary, akcje, ustawienia, eksport CSV).
const mod = require('./moderation.js');
const db = require('../core/db.js');

const TZ = process.env.TZ || 'Europe/Warsaw';
const PAGE = 25;
const SNOWFLAKE = /^\d{15,22}$/;
const ACTIONS = {
  warn: 'Ostrzeżenia (warn, usuwanie warnów)',
  timeout: 'Timeout',
  untimeout: 'Zdejmowanie timeoutu',
  kick: 'Kick',
  ban: 'Ban',
  tempban: 'Ban czasowy',
  unban: 'Unban',
  note: 'Notatki o graczach',
  edit: 'Edycja powodów spraw',
  purge: 'Purge (czyszczenie kanału)',
  slowmode: 'Slowmode',
  lock: 'Lock / unlock kanału',
  sync: 'Synchronizacja z Discordem / import banów',
};
const FORM_TYPES = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'tempban', 'unban'];
const DANGEROUS = ['kick', 'ban', 'tempban'];
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

const CSS = `<style>
.mbadge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;color:#111;white-space:nowrap}
.bars{display:flex;align-items:flex-end;gap:5px;height:130px;padding-top:8px}
.bars .col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:11px;color:var(--muted)}
.bars .b{width:100%;background:var(--accent);border-radius:4px 4px 0 0;min-height:2px}
.hrow{display:grid;grid-template-columns:130px 1fr 40px;gap:10px;align-items:center;margin:6px 0;font-size:13px}
.hbar{background:var(--bg);border-radius:6px;height:14px;overflow:hidden}.hbar>div{height:100%}
.avatar{width:72px;height:72px;border-radius:50%;background:var(--bg)}
.profile{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
.pill{display:inline-block;padding:2px 10px;border-radius:8px;background:var(--bg);border:1px solid var(--line);font-size:12px}
.tabs{display:flex;gap:8px;flex-wrap:wrap}
details.act{border:1px solid var(--line);border-radius:10px;padding:10px 14px;background:var(--bg)}
details.act summary{cursor:pointer;font-weight:600}
.rolesel{min-height:96px}
.pager{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:12px}
.note{border-left:3px solid var(--accent);padding:6px 10px;margin:8px 0;background:var(--bg);border-radius:0 8px 8px 0}
tr.dim td{opacity:.55}
</style>`;

function web({ page, esc, options, fmtDate, ctx, gid }) {
  const cfg = () => mod.cfg();
  const data = () => mod.data();
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const can = (s, action) => s.role === 'admin' || cfg().panelModActions.includes(action);
  const moderatorOf = (s) => ({ id: null, name: `panel:${s.user}`, source: 'panel' });
  const badge = (type) => {
    const m = mod.META[type];
    return `<span class="mbadge" style="background:${hex(m.color)}">${m.emoji} ${esc(m.label)}</span>`;
  };
  const userLink = (id, name) => `<a href="/mod/user?id=${esc(id)}"><b>${esc(name ?? 'nieznany')}</b></a><div><code>${esc(id)}</code></div>`;
  const dayKey = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: TZ });
  const safeTo = (v, fallback) => (typeof v === 'string' && /^\/mod(\/[A-Za-z0-9_\-./]*)?(\?[A-Za-z0-9_=&%.\-]*)?$/.test(v) && v.length < 200 ? v : fallback);
  const caseStatus = (c) => (c.active ? (c.expiresAt ? `<span class="pill">aktywna · ${esc(mod.fmtDuration(c.expiresAt - Date.now()))}</span>` : '<span class="pill">aktywna</span>') : `<span class="muted">zakończona${c.endReason ? ` (${esc(c.endReason)})` : ''}</span>`);
  const srcLabel = (c) => (c.source === 'external' ? ' <span class="pill" title="Wykonana poza botem">zewn.</span>' : c.source === 'panel' ? ' <span class="pill">panel</span>' : c.source === 'system' ? ' <span class="pill">auto</span>' : '');

  function pager(url, total, pageNo) {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    if (pages <= 1) return '';
    const link = (p, label) => {
      const u = new URLSearchParams(url.searchParams);
      u.set('page', String(p));
      return `<a href="${esc(url.pathname)}?${esc(u.toString())}"><button type="button" class="small"${p === pageNo ? ' style="outline:2px solid var(--accent)"' : ''}>${label}</button></a>`;
    };
    const items = [];
    for (let p = 1; p <= pages; p++) if (p === 1 || p === pages || Math.abs(p - pageNo) <= 2) items.push(link(p, p));
    return `<div class="pager">${pageNo > 1 ? link(pageNo - 1, '‹') : ''}${items.join('')}${pageNo < pages ? link(pageNo + 1, '›') : ''}<span class="muted">${total} wyników</span></div>`;
  }

  // ---------- filtrowanie spraw ----------
  function filterCases(url) {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const type = url.searchParams.get('type') ?? '';
    const status = url.searchParams.get('status') ?? '';
    const by = (url.searchParams.get('by') ?? '').trim().toLowerCase();
    const src = url.searchParams.get('src') ?? '';
    return data()
      .cases.filter((c) => {
        if (type && c.type !== type) return false;
        if (status === 'active' && !c.active) return false;
        if (status === 'ended' && c.active) return false;
        if (src && c.source !== src) return false;
        if (by && !String(c.moderatorName ?? '').toLowerCase().includes(by)) return false;
        if (q && !(String(c.id) === q.replace('#', '') || c.userId.includes(q) || String(c.username ?? '').toLowerCase().includes(q) || String(c.reason).toLowerCase().includes(q))) return false;
        return true;
      })
      .sort((a, b) => b.id - a.id);
  }

  function caseRows(list, session, { select = false } = {}) {
    if (!list.length) return `<tr><td colspan="${select ? 9 : 8}" class="muted">Brak spraw.</td></tr>`;
    return list
      .map(
        (c) => `<tr class="${c.active || c.type === 'unban' || c.type === 'untimeout' ? '' : 'dim'}">
          ${select ? `<td><input type="checkbox" form="bulkform" name="ids" value="${c.id}"></td>` : ''}
          <td><a href="/mod/case?id=${c.id}"><b>#${c.id}</b></a></td><td>${badge(c.type)}${srcLabel(c)}</td>
          <td>${userLink(c.userId, c.username)}</td><td>${esc(c.moderatorName)}</td>
          <td>${esc(String(c.reason).slice(0, 90))}${String(c.reason).length > 90 ? '…' : ''}</td>
          <td>${esc(fmtDate(c.createdAt))}</td><td>${caseStatus(c)}</td>
          <td>${{ sent: '📩', failed: '⚠️', off: '—' }[c.dmStatus] ?? '—'}</td></tr>`,
      )
      .join('');
  }

  // ---------- formularz akcji ----------
  async function actionForm(session, userId = '', back = '/mod/new') {
    const reasons = cfg().reasonTemplates;
    const types = FORM_TYPES.filter((t) => can(session, t));
    if (!types.length) return '<p class="muted">Twoje konto nie ma uprawnień do wykonywania kar.</p>';
    const L = { warn: '⚠️ Warn', timeout: '⏳ Timeout', untimeout: '✅ Zdejmij timeout', kick: '👢 Kick', ban: '🔨 Ban', tempban: '⏱️ Ban czasowy', unban: '🔓 Unban' };
    return `<form method="post" action="/mod/do">${csrfOf(session)}<input type="hidden" name="back" value="${esc(back)}">
      <div class="grid">
        <div><label>ID użytkownika</label><input type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}" value="${esc(userId)}" required></div>
        <div><label>Akcja</label><select name="type">${types.map((t) => `<option value="${t}">${L[t]}</option>`).join('')}</select></div>
        <div><label>Czas (timeout / ban czasowy)</label><div class="row"><div><input type="number" name="duration" min="1" max="100000" value="1"></div>
          <div><select name="unit"><option value="m">minut</option><option value="h" selected>godzin</option><option value="d">dni</option><option value="w">tygodni</option></select></div></div></div>
        <div><label>Usuń wiadomości z (ban)</label><select name="deleteDays">${[0, 1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${d === cfg().banDeleteDays ? ' selected' : ''}>${d ? `${d} dni` : 'nie usuwaj'}</option>`).join('')}</select></div>
      </div>
      <label>Powód</label><input type="text" name="reason" maxlength="900" list="reasons" placeholder="${cfg().requireReason ? 'wymagany' : 'opcjonalny'}">
      <datalist id="reasons">${reasons.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <div class="actions" style="margin-top:6px"><label class="check"><input type="checkbox" name="dm" value="1" checked> Wyślij DM do użytkownika</label>
        <label class="check"><input type="checkbox" name="confirm" value="1"> Potwierdzam (wymagane dla kick / ban)</label></div>
      <div style="margin-top:14px"><button>Wykonaj</button></div></form>`;
  }

  // ---------- strony ----------
  async function renderDashboard(session, flash) {
    const cases = data().cases;
    const now = Date.now();
    const act = (t) => cases.filter((c) => c.active && (Array.isArray(t) ? t.includes(c.type) : c.type === t));
    const since = (ms) => cases.filter((c) => c.createdAt >= now - ms && !['unban', 'untimeout'].includes(c.type)).length;
    const activeTimeouts = act('timeout').filter((c) => c.expiresAt > now).length;
    const byType = {};
    for (const c of cases) byType[c.type] = (byType[c.type] ?? 0) + 1;
    const maxType = Math.max(1, ...Object.values(byType));
    const days = [];
    for (let i = 13; i >= 0; i--) days.push(dayKey(now - i * mod.DAY));
    const perDay = Object.fromEntries(days.map((d) => [d, 0]));
    for (const c of cases) if (!['unban', 'untimeout'].includes(c.type) && c.createdAt >= now - 15 * mod.DAY) {
      const k = dayKey(c.createdAt);
      if (k in perDay) perDay[k]++;
    }
    const maxDay = Math.max(1, ...Object.values(perDay));
    const mods = {};
    for (const c of cases) if (c.createdAt >= now - 30 * mod.DAY && !['unban', 'untimeout'].includes(c.type)) mods[c.moderatorName] = (mods[c.moderatorName] ?? 0) + 1;
    const topMods = Object.entries(mods).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const recent = [...cases].sort((a, b) => b.id - a.id).slice(0, 10);
    const botPerms = (() => {
      const me = mod.guild()?.members.me;
      return me ? ['BanMembers', 'KickMembers', 'ModerateMembers', 'ManageMessages', 'ManageChannels', 'ViewAuditLog'].filter((p) => !me.permissions.has(p)) : null;
    })();
    return page(
      'Moderacja',
      `${CSS}
      ${botPerms?.length ? `<div class="flash err">Bot nie ma uprawnień: <b>${esc(botPerms.join(', '))}</b>. Część akcji nie zadziała (sprawdź rolę bota).</div>` : ''}
      <section class="card"><h2>🛡️ Moderacja – przegląd</h2>
        <div class="stats">
          <div class="stat"><b>${cases.length}</b><span>wszystkich spraw</span></div>
          <div class="stat"><b>${act('warn').length}</b><span>aktywnych ostrzeżeń</span></div>
          <div class="stat"><b>${act(['ban', 'tempban']).length}</b><span>aktywnych banów</span></div>
          <div class="stat"><b>${activeTimeouts}</b><span>aktywnych timeoutów</span></div>
          <div class="stat"><b>${since(mod.DAY)}</b><span>kar w 24 h</span></div>
          <div class="stat"><b>${since(7 * mod.DAY)}</b><span>kar w 7 dni</span></div>
          <div class="stat"><b>${since(30 * mod.DAY)}</b><span>kar w 30 dni</span></div>
        </div>
        <form method="get" action="/mod/users" class="row" style="margin-top:16px"><div><label>Szukaj gracza (nazwa lub ID)</label><input type="text" name="q" placeholder="np. 123456789012345678"></div><div><button>Szukaj</button></div></form>
        <div class="actions" style="margin-top:14px"><a href="/mod/new"><button type="button">➕ Nowa akcja</button></a><a href="/mod/active"><button type="button" class="small">⏱️ Aktywne kary</button></a><a href="/mod/cases"><button type="button" class="small">📋 Wszystkie sprawy</button></a><a href="/mod/export.csv"><button type="button" class="small">⬇️ Eksport CSV</button></a></div></section>
      <div class="grid" style="gap:20px">
        <section class="card"><h2>Kary w ostatnich 14 dniach</h2><div class="bars">${days.map((d) => `<div class="col" title="${esc(d)}: ${perDay[d]}"><span>${perDay[d] || ''}</span><div class="b" style="height:${Math.round((perDay[d] / maxDay) * 100)}%"></div><span>${esc(d.slice(8))}</span></div>`).join('')}</div></section>
        <section class="card"><h2>Rodzaje kar</h2>${Object.keys(mod.META).map((t) => `<div class="hrow"><span>${mod.META[t].emoji} ${esc(mod.META[t].label)}</span><div class="hbar"><div style="width:${Math.round(((byType[t] ?? 0) / maxType) * 100)}%;background:${hex(mod.META[t].color)}"></div></div><b>${byType[t] ?? 0}</b></div>`).join('')}</section>
      </div>
      <div class="grid" style="gap:20px">
        <section class="card"><h2>Najaktywniejsi moderatorzy (30 dni)</h2>${topMods.length ? `<table><tbody>${topMods.map(([n, c], i) => `<tr><td>${i + 1}.</td><td><b>${esc(n)}</b></td><td>${c}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Brak danych.</p>'}</section>
        <section class="card"><h2>Najbardziej ryzykowni gracze</h2>${(() => {
          const ids = [...new Set(cases.map((c) => c.userId))];
          const top = ids.map((id) => ({ id, ...mod.summarize(id) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 6);
          return top.length ? `<table><tbody>${top.map((x) => `<tr><td>${userLink(x.id, x.cases.at(-1)?.username)}</td><td>${x.risk.icon} ${esc(x.risk.label)}</td><td class="muted">⚠️${x.warns} ⏳${x.timeouts} 👢${x.kicks} 🔨${x.bans}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Brak danych.</p>';
        })()}</section>
      </div>
      <section class="card"><h2>Ostatnie sprawy</h2><div class="scroll"><table><thead><tr><th>#</th><th>Typ</th><th>Gracz</th><th>Moderator</th><th>Powód</th><th>Data</th><th>Status</th><th>DM</th></tr></thead><tbody>${caseRows(recent, session)}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  function renderCases(session, flash, url) {
    const list = filterCases(url);
    const pageNo = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const slice = list.slice((pageNo - 1) * PAGE, pageNo * PAGE);
    const v = (k) => esc(url.searchParams.get(k) ?? '');
    const sel = (k, val) => ((url.searchParams.get(k) ?? '') === val ? ' selected' : '');
    const qs = new URLSearchParams(url.searchParams);
    qs.delete('page');
    return page(
      'Sprawy',
      `${CSS}<section class="card"><h2>📋 Sprawy moderacyjne</h2>
        <form method="get" action="/mod/cases"><div class="grid">
          <div><label>Szukaj (nr sprawy, gracz, powód)</label><input type="text" name="q" value="${v('q')}"></div>
          <div><label>Typ</label><select name="type"><option value="">wszystkie</option>${Object.entries(mod.META).map(([t, m]) => `<option value="${t}"${sel('type', t)}>${m.emoji} ${esc(m.label)}</option>`).join('')}</select></div>
          <div><label>Status</label><select name="status"><option value="">dowolny</option><option value="active"${sel('status', 'active')}>aktywne</option><option value="ended"${sel('status', 'ended')}>zakończone</option></select></div>
          <div><label>Moderator</label><input type="text" name="by" value="${v('by')}"></div>
          <div><label>Źródło</label><select name="src"><option value="">dowolne</option><option value="discord"${sel('src', 'discord')}>komenda Discord</option><option value="panel"${sel('src', 'panel')}>panel</option><option value="external"${sel('src', 'external')}>poza botem</option><option value="system"${sel('src', 'system')}>automat</option></select></div>
        </div><div class="actions" style="margin-top:12px"><button>Filtruj</button><a href="/mod/cases"><button type="button" class="small">Wyczyść</button></a><a href="/mod/export.csv?${esc(qs.toString())}"><button type="button" class="small">⬇️ Eksport CSV (z filtrami)</button></a></div></form></section>
      <section class="card">
        <form id="bulkform" method="post" action="/mod/bulk">${csrfOf(session)}<div class="actions" style="margin-bottom:10px"><button class="small danger" name="op" value="revert">↩ Cofnij zaznaczone aktywne kary</button><label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> Potwierdzam</label></div></form>
        <div class="scroll"><table><thead><tr><th></th><th>#</th><th>Typ</th><th>Gracz</th><th>Moderator</th><th>Powód</th><th>Data</th><th>Status</th><th>DM</th></tr></thead><tbody>${caseRows(slice, session, { select: true })}</tbody></table></div>${pager(url, list.length, pageNo)}</section>`,
      { session, flash },
    );
  }

  function renderCase(session, flash, url) {
    const c = mod.getCase(url.searchParams.get('id'));
    if (!c) return page('Sprawa', '<div class="card">Nie znaleziono sprawy.</div>', { session, flash });
    const csrf = csrfOf(session);
    const revertAction = { warn: 'warn', timeout: 'untimeout', ban: 'unban', tempban: 'unban' }[c.type];
    const sameUser = data().cases.filter((x) => x.userId === c.userId && x.id !== c.id).sort((a, b) => b.id - a.id).slice(0, 8);
    return page(
      `Sprawa #${c.id}`,
      `${CSS}<section class="card"><h2>${mod.META[c.type].emoji} Sprawa #${c.id} ${badge(c.type)}${srcLabel(c)}</h2>
        <table><tbody>
          <tr><th>Gracz</th><td>${userLink(c.userId, c.username)}</td></tr>
          <tr><th>Moderator</th><td>${esc(c.moderatorName)}${c.moderatorId ? ` <code>${esc(c.moderatorId)}</code>` : ''}</td></tr>
          <tr><th>Data</th><td>${esc(fmtDate(c.createdAt))}</td></tr>
          ${c.expiresAt ? `<tr><th>${c.type === 'timeout' ? 'Timeout do' : 'Ban do'}</th><td>${esc(fmtDate(c.expiresAt))}</td></tr>` : ''}
          <tr><th>Status</th><td>${caseStatus(c)}${c.endedAt ? ` <span class="muted">· ${esc(fmtDate(c.endedAt))}${c.endedBy ? `, ${esc(c.endedBy)}` : ''}</span>` : ''}</td></tr>
          <tr><th>DM</th><td>${{ sent: '📩 wysłano', failed: '⚠️ nie udało się (zablokowane DM)', off: '— nie wysyłano' }[c.dmStatus] ?? '—'}</td></tr>
          <tr><th>Powód</th><td>${esc(c.reason)}</td></tr>
        </tbody></table>
        ${can(session, 'edit') ? `<form method="post" action="/mod/reason" style="margin-top:16px">${csrf}<input type="hidden" name="id" value="${c.id}"><label>Edytuj powód</label><input type="text" name="reason" maxlength="900" value="${esc(c.reason)}" required><div style="margin-top:10px"><button class="small">Zapisz powód</button></div></form>` : ''}
        ${c.active && revertAction && can(session, revertAction) ? `<form method="post" action="/mod/revert" style="margin-top:14px">${csrf}<input type="hidden" name="id" value="${c.id}"><input type="hidden" name="back" value="/mod/case?id=${c.id}"><button class="danger">${c.type === 'warn' ? '🗑️ Usuń ostrzeżenie' : c.type === 'timeout' ? '✅ Zdejmij timeout' : '🔓 Odbanuj'}</button></form>` : ''}
        ${c.edits?.length ? `<h2 style="margin-top:20px">Historia edycji</h2>${c.edits.map((e) => `<div class="note"><span class="muted">${esc(fmtDate(e.at))} · ${esc(e.by)}</span><div>Poprzedni powód: ${esc(e.old)}</div></div>`).join('')}` : ''}
      </section>
      <section class="card"><h2>Inne sprawy tego gracza</h2><div class="scroll"><table><thead><tr><th>#</th><th>Typ</th><th>Gracz</th><th>Moderator</th><th>Powód</th><th>Data</th><th>Status</th><th>DM</th></tr></thead><tbody>${caseRows(sameUser, session)}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  function renderUsers(session, flash, url) {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const ids = [...new Set(data().cases.map((c) => c.userId))];
    let rows = ids.map((id) => ({ id, ...mod.summarize(id) }));
    for (const r of rows) r.name = r.cases.at(-1)?.username;
    if (q) rows = rows.filter((r) => r.id.includes(q) || String(r.name ?? '').toLowerCase().includes(q));
    rows.sort((a, b) => b.score - a.score || (b.cases.at(-1)?.id ?? 0) - (a.cases.at(-1)?.id ?? 0));
    const pageNo = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const slice = rows.slice((pageNo - 1) * PAGE, pageNo * PAGE);
    const direct = SNOWFLAKE.test(q) ? `<p>Gracza o ID <code>${esc(q)}</code> ${rows.some((r) => r.id === q) ? 'znajdziesz poniżej.' : 'nie ma w historii kar.'} <a href="/mod/user?id=${esc(q)}">Otwórz jego profil →</a></p>` : '';
    return page(
      'Gracze',
      `${CSS}<section class="card"><h2>👥 Gracze z historią kar</h2>
        <form method="get" action="/mod/users" class="row"><div><label>Szukaj (nazwa lub ID)</label><input type="text" name="q" value="${esc(q)}"></div><div><button>Szukaj</button></div></form>${direct}
        <div class="scroll"><table><thead><tr><th>Gracz</th><th>Ryzyko</th><th>⚠️ Warny</th><th>⏳ Timeouty</th><th>👢 Kicki</th><th>🔨 Bany</th><th>📝 Notatki</th><th>Ostatnia sprawa</th></tr></thead><tbody>${
          slice.length
            ? slice.map((r) => `<tr><td>${userLink(r.id, r.name)}</td><td>${r.risk.icon} ${esc(r.risk.label)}</td><td>${r.warns}</td><td>${r.timeouts}</td><td>${r.kicks}</td><td>${r.bans}</td><td>${r.notes}</td><td>${esc(fmtDate(r.cases.at(-1)?.createdAt))}</td></tr>`).join('')
            : '<tr><td colspan="8" class="muted">Brak wyników.</td></tr>'
        }</tbody></table></div>${pager(url, rows.length, pageNo)}</section>`,
      { session, flash },
    );
  }

  async function renderUser(session, flash, url) {
    const id = (url.searchParams.get('id') ?? '').trim();
    if (!SNOWFLAKE.test(id)) return page('Gracz', '<div class="card">Nieprawidłowe ID użytkownika. <a href="/mod/users">← wróć</a></div>', { session, flash });
    const csrf = csrfOf(session);
    const user = await mod.fetchUser(id);
    const g = mod.guild();
    const member = g ? await g.members.fetch(id).catch(() => null) : null;
    const ban = g ? await g.bans.fetch(id).catch(() => null) : null;
    const s = mod.summarize(id);
    const notes = mod.notesOf(id);
    const name = user?.username ?? s.cases.at(-1)?.username ?? 'nieznany';
    const tUntil = member?.communicationDisabledUntilTimestamp;
    const statusLine = [
      member ? '<span class="pill">✅ na serwerze</span>' : '<span class="pill">🚪 poza serwerem</span>',
      ban ? `<span class="pill" style="border-color:var(--err)">🔨 zbanowany${ban.reason ? `: ${esc(String(ban.reason).slice(0, 80))}` : ''}</span>` : '',
      tUntil && tUntil > Date.now() ? `<span class="pill">⏳ timeout jeszcze ${esc(mod.fmtDuration(tUntil - Date.now()))}</span>` : '',
    ].join(' ');
    const history = [...s.cases].sort((a, b) => b.id - a.id);
    return page(
      `Gracz ${name}`,
      `${CSS}<section class="card"><div class="profile">
          ${user ? `<img class="avatar" src="${esc(user.displayAvatarURL({ size: 128, extension: 'png' }))}" alt="">` : '<div class="avatar"></div>'}
          <div><h2 style="margin:0">${esc(name)}</h2><div><code>${esc(id)}</code></div><div style="margin-top:8px">${statusLine}</div>
            <div class="muted" style="margin-top:6px">${user ? `Konto: ${esc(fmtDate(user.createdTimestamp))}` : ''}${member?.joinedTimestamp ? ` · Dołączył: ${esc(fmtDate(member.joinedTimestamp))}` : ''}</div></div>
          <div style="margin-left:auto;text-align:right"><div style="font-size:28px">${s.risk.icon}</div><div>Ryzyko: <b>${esc(s.risk.label)}</b></div></div></div>
        <div class="stats" style="margin-top:16px"><div class="stat"><b>${s.warns}</b><span>aktywnych warnów</span></div><div class="stat"><b>${s.timeouts}</b><span>timeoutów</span></div><div class="stat"><b>${s.kicks}</b><span>kicków</span></div><div class="stat"><b>${s.bans}</b><span>banów</span></div><div class="stat"><b>${s.notes}</b><span>notatek</span></div></div></section>
      <section class="card"><h2>Akcja na tym graczu</h2>${await actionForm(session, id, `/mod/user?id=${id}`)}</section>
      <section class="card"><h2>📝 Notatki (widoczne tylko dla moderatorów)</h2>
        ${notes.length ? notes.slice().reverse().map((n) => `<div class="note"><span class="muted">${esc(fmtDate(n.at))} · ${esc(n.by)}</span><div>${esc(n.text)}</div>${can(session, 'note') ? `<form method="post" action="/mod/note/del" style="margin-top:6px">${csrf}<input type="hidden" name="userId" value="${esc(id)}"><input type="hidden" name="noteId" value="${esc(n.id)}"><button class="small">Usuń</button></form>` : ''}</div>`).join('') : '<p class="muted">Brak notatek.</p>'}
        ${can(session, 'note') ? `<form method="post" action="/mod/note/add">${csrf}<input type="hidden" name="userId" value="${esc(id)}"><label>Nowa notatka</label><textarea name="text" rows="3" maxlength="1000" required></textarea><div style="margin-top:10px"><button class="small">Dodaj notatkę</button></div></form>` : ''}</section>
      <section class="card"><h2>Historia kar (${history.length})</h2><div class="scroll"><table><thead><tr><th>#</th><th>Typ</th><th>Gracz</th><th>Moderator</th><th>Powód</th><th>Data</th><th>Status</th><th>DM</th></tr></thead><tbody>${caseRows(history, session)}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  function renderActive(session, flash) {
    const now = Date.now();
    const csrf = csrfOf(session);
    const list = data().cases.filter((c) => c.active && ['ban', 'tempban', 'timeout'].includes(c.type) && (!c.expiresAt || c.expiresAt > now)).sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
    const revertAction = { ban: 'unban', tempban: 'unban', timeout: 'untimeout' };
    const rows = list.length
      ? list.map((c) => `<tr><td><a href="/mod/case?id=${c.id}">#${c.id}</a></td><td>${badge(c.type)}</td><td>${userLink(c.userId, c.username)}</td><td>${esc(String(c.reason).slice(0, 80))}</td>
          <td>${c.expiresAt ? `${esc(fmtDate(c.expiresAt))}<div class="muted">za ${esc(mod.fmtDuration(c.expiresAt - now))}</div>` : '<span class="muted">bezterminowo</span>'}</td>
          <td>${can(session, revertAction[c.type]) ? `<form method="post" action="/mod/revert">${csrf}<input type="hidden" name="id" value="${c.id}"><input type="hidden" name="back" value="/mod/active"><button class="small danger">${c.type === 'timeout' ? 'Zdejmij' : 'Odbanuj'}</button></form>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="6" class="muted">Brak aktywnych banów i timeoutów.</td></tr>';
    return page(
      'Aktywne kary',
      `${CSS}<section class="card"><h2>⏱️ Aktywne bany i timeouty</h2>
        ${can(session, 'sync') ? `<form method="post" action="/mod/sync" class="actions" style="margin-bottom:12px">${csrf}<button class="small">🔄 Synchronizuj z Discordem</button><span class="muted">Zamyka sprawy zdjęte poza botem i importuje istniejące bany, których bot jeszcze nie ma w historii.</span></form>` : ''}
        <div class="scroll"><table><thead><tr><th>#</th><th>Typ</th><th>Gracz</th><th>Powód</th><th>Do kiedy</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  async function renderNew(session, flash) {
    const csrf = csrfOf(session);
    const channels = await ctx.listChannels().catch(() => []);
    const chanSel = `<select name="channelId" required>${options(channels, '', '— wybierz kanał —', '#')}</select>`;
    return page(
      'Nowa akcja',
      `${CSS}<section class="card"><h2>➕ Nowa akcja moderacyjna</h2>${await actionForm(session)}</section>
      <div class="grid" style="gap:20px">
      ${can(session, 'purge') ? `<section class="card"><h2>🧹 Purge</h2><form method="post" action="/mod/purge">${csrf}<label>Kanał</label>${chanSel}<label>Ile wiadomości (1–100)</label><input type="number" name="amount" min="1" max="100" value="10" required><label>Tylko od użytkownika (ID, opcjonalnie)</label><input type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}"><div style="margin-top:12px"><button class="danger">Usuń wiadomości</button></div></form></section>` : ''}
      ${can(session, 'slowmode') ? `<section class="card"><h2>🐌 Slowmode</h2><form method="post" action="/mod/slowmode">${csrf}<label>Kanał</label>${chanSel}<label>Sekundy (0 = wyłącz)</label><input type="number" name="seconds" min="0" max="21600" value="0" required><div style="margin-top:12px"><button>Ustaw</button></div></form></section>` : ''}
      ${can(session, 'lock') ? `<section class="card"><h2>🔒 Lock / unlock</h2><form method="post" action="/mod/lock">${csrf}<label>Kanał</label>${chanSel}<label>Akcja</label><select name="lock"><option value="1">Zablokuj pisanie (@everyone)</option><option value="0">Odblokuj</option></select><label>Powód (opcjonalnie)</label><input type="text" name="reason" maxlength="200"><div style="margin-top:12px"><button>Wykonaj</button></div></form></section>` : ''}
      </div>`,
      { session, flash },
    );
  }

  async function renderSettings(session, flash) {
    const csrf = csrfOf(session);
    const c = cfg();
    const [channels, roles] = await Promise.all([ctx.listChannels().catch(() => []), ctx.listRoles().catch(() => [])]);
    const me = mod.guild()?.members.me;
    const perms = [['BanMembers', 'Banowanie'], ['KickMembers', 'Wyrzucanie'], ['ModerateMembers', 'Timeout'], ['ManageMessages', 'Purge'], ['ManageChannels', 'Slowmode / lock'], ['ViewAuditLog', 'Wykrywanie akcji poza botem']];
    const roleSel = (cmd) => `<select class="rolesel" name="roles_${cmd}" multiple size="4">${roles.map((r) => `<option value="${esc(r.id)}"${(c.roles[cmd] ?? []).includes(r.id) ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`;
    return page(
      'Ustawienia moderacji',
      `${CSS}<section class="card"><h2>Uprawnienia bota</h2><div class="actions">${perms.map(([p, l]) => `<span class="pill">${me?.permissions.has(p) ? '✅' : '❌'} ${esc(l)}</span>`).join('')}</div><p class="muted">Rola bota musi być wyżej niż role osób, które ma karać.</p></section>
      <form method="post" action="/mod/settings/save">${csrf}
      <section class="card"><h2>⚙️ Ogólne</h2><div class="grid">
          <div><label>Kanał logów moderacji</label><select name="logChannelId">${options(channels, c.logChannelId ?? '', '— brak —', '#')}</select></div>
          <div><label>Domyślny powód</label><input type="text" name="defaultReason" maxlength="200" value="${esc(c.defaultReason)}"></div>
          <div><label>Domyślnie usuwaj wiadomości przy banie</label><select name="banDeleteDays">${[0, 1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${d === c.banDeleteDays ? ' selected' : ''}>${d ? `${d} dni` : 'nie usuwaj'}</option>`).join('')}</select></div>
        </div>
        <label class="check"><input type="checkbox" name="requireReason" value="1"${c.requireReason ? ' checked' : ''}> Wymagaj powodu przy warn / timeout / kick / ban</label>
        <label class="check"><input type="checkbox" name="logExternal" value="1"${c.logExternal ? ' checked' : ''}> Zapisuj bany, kicki i timeouty wykonane poza botem (wymaga „Wyświetlanie dziennika zdarzeń”)</label></section>
      <section class="card"><h2>📩 Wiadomości DM do ukaranych</h2>
        <label class="check"><input type="checkbox" name="dmEnabled" value="1"${c.dmEnabled ? ' checked' : ''}> Wysyłaj DM o karze (warn, timeout, kick, ban)</label>
        <label class="check"><input type="checkbox" name="dmShowModerator" value="1"${c.dmShowModerator ? ' checked' : ''}> Pokazuj w DM, kto ukarał (nie dotyczy kar z panelu)</label>
        <label>Tekst o odwołaniu (opcjonalnie, np. link do formularza)</label><textarea name="appealText" rows="3" maxlength="1000">${esc(c.appealText)}</textarea></section>
      <section class="card"><h2>🏷️ Szablony powodów</h2><textarea name="reasonTemplates" rows="6" maxlength="2000">${esc(c.reasonTemplates.join('\n'))}</textarea><span class="hint">Jedna linia = jeden szablon (maks. 20). Podpowiadają się w formularzach panelu.</span></section>
      <section class="card"><h2>🧑‍⚖️ Co mogą konta „mod” w panelu</h2><div class="grid">${Object.entries(ACTIONS).map(([k, l]) => `<label class="check"><input type="checkbox" name="panelModActions" value="${k}"${c.panelModActions.includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div><span class="hint">Konta administratora mogą wszystko.</span></section>
      <section class="card"><h2>🎭 Role Discord uprawnione do komend</h2>
        <p class="muted">Wybierz role (przytrzymaj Ctrl, żeby zaznaczyć kilka). <b>Puste = domyślne uprawnienia Discorda</b> (np. /ban wymaga „Banowanie członków”). Gdy wybierzesz role, komendę mogą używać tylko one (oraz administratorzy i właściciel serwera).</p>
        <div class="scroll"><table><thead><tr><th>Komenda</th><th>Domyślne uprawnienie</th><th>Role</th></tr></thead><tbody>${Object.keys(mod.CMD_PERMS).map((cmd) => `<tr><td><code>/${cmd}</code><div class="muted">${esc(mod.CMD_DESC[cmd])}</div></td><td class="muted">${esc(mod.CMD_PERMS[cmd])}</td><td>${roleSel(cmd)}</td></tr>`).join('')}</tbody></table></div></section>
      <div style="margin:4px 0 20px"><button>Zapisz ustawienia</button></div></form>`,
      { session, flash },
    );
  }

  async function get(path, url, session, flash) {
    if (path === '/mod') return renderDashboard(session, flash);
    if (path === '/mod/cases') return renderCases(session, flash, url);
    if (path === '/mod/case') return renderCase(session, flash, url);
    if (path === '/mod/users') return renderUsers(session, flash, url);
    if (path === '/mod/user') return renderUser(session, flash, url);
    if (path === '/mod/active') return renderActive(session, flash);
    if (path === '/mod/new') return renderNew(session, flash);
    if (path === '/mod/settings') {
      if (session.role !== 'admin') return page('Brak uprawnień', '<div class="card">Ustawienia moderacji wymagają konta administratora.</div>', { session });
      return renderSettings(session, flash);
    }
    if (path === '/mod/export.csv') {
      const cell = (v) => {
        let t = String(v ?? '');
        if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
        return `"${t.replace(/"/g, '""')}"`;
      };
      const iso = (ms) => (ms ? new Date(ms).toISOString() : '');
      const head = ['numer', 'typ', 'id_gracza', 'nazwa_gracza', 'moderator', 'zrodlo', 'powod', 'utworzono', 'wygasa', 'aktywna', 'dm'];
      const lines = filterCases(url).map((c) => [c.id, c.type, c.userId, c.username, c.moderatorName, c.source, c.reason, iso(c.createdAt), iso(c.expiresAt), c.active ? 'tak' : 'nie', c.dmStatus].map(cell).join(','));
      return { csv: `\ufeff${head.join(',')}\r\n${lines.join('\r\n')}\r\n`, filename: `sprawy-${new Date().toISOString().slice(0, 10)}.csv` };
    }
    return null;
  }

  // ---------- akcje POST ----------
  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const deny = (a) => ({ to: '/mod', ok: false, msg: `Twoje konto nie ma uprawnienia: ${ACTIONS[a] ?? a}.` });
    const done = (r, to) => ({ to, ok: r.ok, msg: r.msg });
    const moderator = moderatorOf(session);

    switch (path) {
      case '/mod/do': {
        const type = str('type');
        const userId = str('userId');
        const back = safeTo(str('back'), '/mod/new');
        if (!FORM_TYPES.includes(type)) return { to: back, ok: false, msg: 'Nieznana akcja.' };
        if (!can(session, type)) return deny(type);
        if (DANGEROUS.includes(type) && form.get('confirm') !== '1') return { to: back, ok: false, msg: 'Zaznacz „Potwierdzam” przy kick / ban.' };
        let durationMs;
        if (type === 'timeout' || type === 'tempban') {
          durationMs = mod.parseDuration(`${str('duration')}${str('unit')}`);
          if (!durationMs) return { to: back, ok: false, msg: 'Podaj poprawny czas.' };
        }
        const r = await mod.execute({ type, userId, reason: str('reason'), durationMs, dm: form.get('dm') === '1', deleteDays: parseInt(str('deleteDays'), 10) || 0, moderator });
        return done(r, r.ok && SNOWFLAKE.test(userId) ? `/mod/user?id=${userId}` : back);
      }
      case '/mod/revert': {
        const c = mod.getCase(str('id'));
        const back = safeTo(str('back'), '/mod/active');
        if (!c) return { to: back, ok: false, msg: 'Nie ma takiej sprawy.' };
        const need = { warn: 'warn', timeout: 'untimeout', ban: 'unban', tempban: 'unban' }[c.type];
        if (!need || !can(session, need)) return deny(need ?? 'warn');
        return done(await mod.revertCase(c.id, moderator), back);
      }
      case '/mod/bulk': {
        if (form.get('confirm') !== '1') return { to: '/mod/cases', ok: false, msg: 'Zaznacz „Potwierdzam”.' };
        const ids = [...new Set(form.getAll('ids'))];
        if (!ids.length) return { to: '/mod/cases', ok: false, msg: 'Nic nie zaznaczono.' };
        let okN = 0;
        let skipped = 0;
        for (const id of ids) {
          const c = mod.getCase(id);
          const need = c && { warn: 'warn', timeout: 'untimeout', ban: 'unban', tempban: 'unban' }[c.type];
          if (!c || !c.active || !need || !can(session, need)) {
            skipped++;
            continue;
          }
          if ((await mod.revertCase(c.id, moderator)).ok) okN++;
          else skipped++;
        }
        return { to: '/mod/cases', ok: okN > 0, msg: `Cofnięto: ${okN}, pominięto: ${skipped}.` };
      }
      case '/mod/reason': {
        if (!can(session, 'edit')) return deny('edit');
        const id = str('id');
        return done(mod.editReason(id, str('reason'), moderator.name), `/mod/case?id=${encodeURIComponent(id)}`);
      }
      case '/mod/note/add':
        if (!can(session, 'note')) return deny('note');
        return done(mod.addNote(str('userId'), str('text'), moderator.name), `/mod/user?id=${encodeURIComponent(str('userId'))}`);
      case '/mod/note/del':
        if (!can(session, 'note')) return deny('note');
        return done(mod.delNote(str('userId'), str('noteId')), `/mod/user?id=${encodeURIComponent(str('userId'))}`);
      case '/mod/purge':
        if (!can(session, 'purge')) return deny('purge');
        if (str('userId') && !SNOWFLAKE.test(str('userId'))) return { to: '/mod/new', ok: false, msg: 'Nieprawidłowe ID użytkownika.' };
        return done(await mod.purge({ channelId: str('channelId'), amount: str('amount'), userId: str('userId') || null, moderator }), '/mod/new');
      case '/mod/slowmode':
        if (!can(session, 'slowmode')) return deny('slowmode');
        return done(await mod.slowmode({ channelId: str('channelId'), seconds: str('seconds'), moderator }), '/mod/new');
      case '/mod/lock':
        if (!can(session, 'lock')) return deny('lock');
        return done(await mod.lockChannel({ channelId: str('channelId'), lock: str('lock') === '1', reason: str('reason'), moderator }), '/mod/new');
      case '/mod/sync': {
        if (!can(session, 'sync')) return deny('sync');
        const g = mod.guild();
        if (!g) return { to: '/mod/active', ok: false, msg: 'Bota nie ma na serwerze.' };
        let bans;
        try {
          bans = await g.bans.fetch();
        } catch (err) {
          return { to: '/mod/active', ok: false, msg: `Nie udało się pobrać banów (brak uprawnienia?): ${String(err.message).slice(0, 80)}` };
        }
        let closed = 0;
        let imported = 0;
        let timeouts = 0;
        for (const c of data().cases) {
          if (c.active && (c.type === 'ban' || c.type === 'tempban') && !bans.has(c.userId)) {
            Object.assign(c, { active: false, endedAt: Date.now(), endedBy: 'synchronizacja', endReason: 'zdjęty poza botem' });
            closed++;
          }
          if (c.active && c.type === 'timeout') {
            const m = await g.members.fetch(c.userId).catch(() => null);
            if (!m || !(m.communicationDisabledUntilTimestamp > Date.now())) {
              Object.assign(c, { active: false, endedAt: Date.now(), endedBy: 'synchronizacja', endReason: 'wygasł / zdjęty' });
              timeouts++;
            }
          }
        }
        for (const b of bans.values()) {
          if (data().cases.some((c) => c.userId === b.user.id && c.active && (c.type === 'ban' || c.type === 'tempban'))) continue;
          data().cases.push({ id: data().nextCase++, createdAt: Date.now(), active: true, type: 'ban', userId: b.user.id, username: b.user.username, moderatorId: null, moderatorName: 'import z Discorda', source: 'external', reason: b.reason || 'Brak powodu (import)', expiresAt: null, dmStatus: 'off' });
          imported++;
        }
        db.save();
        return { to: '/mod/active', ok: true, msg: `Synchronizacja: zamknięto banów ${closed}, timeoutów ${timeouts}, zaimportowano banów ${imported}.` };
      }
      case '/mod/settings/save': {
        if (session.role !== 'admin') return { to: '/mod', ok: false, msg: 'Tylko administrator może zmieniać ustawienia moderacji.' };
        const [channels, roles] = await Promise.all([ctx.listChannels().catch(() => []), ctx.listRoles().catch(() => [])]);
        const logId = str('logChannelId') || null;
        if (logId && !channels.some((c) => c.id === logId)) return { to: '/mod/settings', ok: false, msg: 'Nie ma takiego kanału logów.' };
        const del = parseInt(str('banDeleteDays'), 10);
        if (!(del >= 0 && del <= 7)) return { to: '/mod/settings', ok: false, msg: 'Dni usuwania wiadomości: 0–7.' };
        const templates = (form.get('reasonTemplates') ?? '').split(/\r?\n/).map((l) => l.trim().slice(0, 80)).filter(Boolean).slice(0, 20);
        const roleIds = new Set(roles.map((r) => r.id));
        const rolesCfg = {};
        for (const cmd of Object.keys(mod.CMD_PERMS)) {
          const sel = form.getAll(`roles_${cmd}`).filter((id) => roleIds.has(id));
          if (sel.length) rolesCfg[cmd] = sel;
        }
        Object.assign(cfg(), {
          logChannelId: logId,
          defaultReason: str('defaultReason').slice(0, 200) || mod.DEFAULTS.defaultReason,
          banDeleteDays: del,
          requireReason: form.get('requireReason') === '1',
          logExternal: form.get('logExternal') === '1',
          dmEnabled: form.get('dmEnabled') === '1',
          dmShowModerator: form.get('dmShowModerator') === '1',
          appealText: (form.get('appealText') ?? '').trim().slice(0, 1000),
          reasonTemplates: templates,
          panelModActions: form.getAll('panelModActions').filter((a) => a in ACTIONS),
          roles: rolesCfg,
        });
        db.save();
        console.log(`[panel] ${session.user} zapisał ustawienia moderacji`);
        return { to: '/mod/settings', ok: true, msg: 'Zapisano ustawienia moderacji.' };
      }
      default:
        return null;
    }
  }

  return { get, post };
}

module.exports = { web };
