// kitpanel.js: strony panelu dla logów serwerowych (/logs), leveli (/levels...) i funkcji podstawowych (/basics).
const db = require('../core/db.js');
const logs = require('../discord/serverlogs.js');
const levels = require('../levels/levels.js');
const basics = require('../discord/basics.js');

const PAGE = 25;
const SNOWFLAKE = /^\d{15,22}$/;
const CSS = `<style>
.kbadge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;background:var(--bg);border:1px solid var(--line)}
.mrow{display:grid;grid-template-columns:1fr 110px;gap:10px;margin:6px 0}
.rrow{display:grid;grid-template-columns:90px 1fr;gap:10px;margin:6px 0}
.srow{display:grid;grid-template-columns:1.4fr 1fr 90px;gap:10px;margin:6px 0}
.hbar{background:var(--bg);border-radius:6px;height:14px;overflow:hidden}.hbar>div{height:100%;background:var(--accent)}
.hrow{display:grid;grid-template-columns:110px 1fr 46px;gap:10px;align-items:center;margin:6px 0;font-size:13px}
.msel{min-height:130px}
.pager{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:12px}
.lvl{font-size:18px;font-weight:700}
</style>`;

function web({ page, esc, options, fmtDate, ctx, gid }) {
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const admin = (s) => s.role === 'admin';
  const fmtN = (n) => Number(n ?? 0).toLocaleString('pl-PL');
  const multiSel = (items, selected, name, cls = 'msel') => `<select class="${cls}" name="${name}" multiple size="6">${items.map((i) => `<option value="${esc(i.id)}"${selected.includes(i.id) ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select>`;
  const roleSel = (roles, sel, name, empty = '— brak —') => `<select name="${name}"><option value="">${esc(empty)}</option>${roles.map((r) => `<option value="${esc(r.id)}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`;
  const lists = async () => {
    const [channels, roles] = await Promise.all([ctx.listChannels().catch(() => []), ctx.listRoles().catch(() => [])]);
    return { channels, roles };
  };
  const dis = (s) => (admin(s) ? '' : ' disabled');
  const onlyAdmin = (to) => ({ to, ok: false, msg: 'Ta akcja wymaga konta administratora.' });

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

  // =================== LOGI ===================
  async function renderLogs(session, flash, url) {
    const c = logs.cfg();
    const { channels } = await lists();
    const csrf = csrfOf(session);
    const catF = url.searchParams.get('cat') ?? '';
    const events = logs.buffer.filter((e) => !catF || e.cat === catF).slice(0, 100);
    const catRows = Object.entries(logs.CATS)
      .map(([k, v]) => `<tr><td><label class="check" style="margin:0"><input type="checkbox" name="cat_${k}" value="1"${c.categories[k] ? ' checked' : ''}${dis(session)}> ${v.emoji} <b>${esc(v.label)}</b></label><div class="muted">${esc(v.hint)}</div></td>
        <td><select name="ch_${k}"${dis(session)}>${options(channels, c.channelsByCat[k] ?? '', '— kanał domyślny —', '#')}</select></td></tr>`)
      .join('');
    return page(
      'Logi serwerowe',
      `${CSS}<form class="card" method="post" action="/logs/save">${csrf}
        <h2>📜 Logi serwerowe</h2>
        <label class="check"><input type="checkbox" name="enabled" value="1"${c.enabled ? ' checked' : ''}${dis(session)}> Logowanie włączone</label>
        <div class="grid"><div><label>Domyślny kanał logów</label><select name="channelId"${dis(session)}>${options(channels, c.channelId ?? '', '— brak —', '#')}</select></div></div>
        <label class="check"><input type="checkbox" name="ignoreBots" value="1"${c.ignoreBots ? ' checked' : ''}${dis(session)}> Pomijaj zdarzenia botów</label>
        <h2 style="margin-top:22px">Kategorie</h2>
        <div class="scroll"><table><thead><tr><th>Co logować</th><th>Osobny kanał (opcjonalnie)</th></tr></thead><tbody>${catRows}</tbody></table></div>
        <label>Ignorowane kanały (nic z nich nie logujemy; Ctrl = wiele)</label>${multiSel(channels, c.ignoredChannels, 'ignoredChannels').replace('<select', `<select${dis(session)}`)}
        <p class="muted">Bot loguje <b>metadane</b> wiadomości (autor, kanał, czas, kto usunął). Treść edytowanych i usuniętych wiadomości jest pokazywana, jeśli bot ją zapamiętał (wiadomości wysłane po ostatnim uruchomieniu bota; wymaga włączonego „Message Content Intent”). Kto wykonał akcję, bot sprawdza w dzienniku zdarzeń (potrzebuje uprawnienia „Wyświetlanie dziennika zdarzeń”).</p>
        ${admin(session) ? '<div style="margin-top:14px"><button>Zapisz ustawienia logów</button></div>' : '<p class="muted">Zmiany ustawień: tylko administrator.</p>'}</form>
      ${admin(session) ? `<form class="card" method="post" action="/logs/test">${csrf}<h2>🧪 Test</h2><p class="muted">Wysyła testowy wpis na kanał logów.</p><button class="small">Wyślij testowy log</button></form>` : ''}
      <section class="card"><h2>Ostatnie zdarzenia</h2>
        <div class="actions" style="margin-bottom:10px"><a href="/logs"><button type="button" class="small"${catF ? '' : ' style="outline:2px solid var(--accent)"'}>Wszystkie</button></a>${Object.entries(logs.CATS).map(([k, v]) => `<a href="/logs?cat=${k}"><button type="button" class="small"${catF === k ? ' style="outline:2px solid var(--accent)"' : ''}>${v.emoji} ${esc(v.label)}</button></a>`).join('')}</div>
        <div class="scroll"><table><thead><tr><th>Czas</th><th>Kategoria</th><th>Zdarzenie</th></tr></thead><tbody>${
          events.length
            ? events.map((e) => `<tr><td>${esc(fmtDate(e.at))}</td><td><span class="kbadge">${logs.CATS[e.cat].emoji} ${esc(logs.CATS[e.cat].label)}</span></td><td><b>${esc(e.title)}</b><div class="muted">${esc(String(e.text).replace(/\s+/g, ' ').slice(0, 180))}</div></td></tr>`).join('')
            : '<tr><td colspan="3" class="muted">Brak zdarzeń od ostatniego uruchomienia bota (lub logowanie jest wyłączone).</td></tr>'
        }</tbody></table></div><p class="muted">Podgląd trzyma ostatnie 300 zdarzeń od uruchomienia bota. Pełna historia jest na kanałach logów w Discordzie.</p></section>`,
      { session, flash },
    );
  }

  // =================== LEVELE ===================
  async function renderLevels(session, flash) {
    const c = levels.cfg();
    const csrf = csrfOf(session);
    const all = Object.entries(levels.data().users).map(([id, u]) => ({ id, ...u, lvl: levels.levelFromXp(u.xp).level }));
    const top = levels.sorted('all').slice(0, 10);
    const wk = levels.sorted('week').length;
    const totalXp = all.reduce((n, u) => n + u.xp, 0);
    const totalMsgs = all.reduce((n, u) => n + (u.msgs ?? 0), 0);
    const totalVoice = all.reduce((n, u) => n + (u.voiceMs ?? 0), 0);
    const buckets = [['0–4', 0, 4], ['5–9', 5, 9], ['10–19', 10, 19], ['20–29', 20, 29], ['30–49', 30, 49], ['50+', 50, 9999]].map(([l, a, b]) => [l, all.filter((u) => u.lvl >= a && u.lvl <= b).length]);
    const maxB = Math.max(1, ...buckets.map((b) => b[1]));
    const ev = levels.eventActive();
    return page(
      'Poziomy',
      `${CSS}<section class="card"><h2>🏆 System leveli ${c.enabled ? '<span class="kbadge">włączony</span>' : '<span class="kbadge" style="border-color:var(--err)">wyłączony</span>'}</h2>
        <div class="stats"><div class="stat"><b>${fmtN(all.length)}</b><span>osób z XP</span></div><div class="stat"><b>${fmtN(totalXp)}</b><span>łącznie XP</span></div><div class="stat"><b>${fmtN(totalMsgs)}</b><span>wiadomości z XP</span></div><div class="stat"><b>${esc(levels.fmtVoice(totalVoice))}</b><span>czasu na głosowych</span></div><div class="stat"><b>${wk}</b><span>aktywnych w tym tygodniu</span></div></div>
        <div class="actions" style="margin-top:14px"><a href="/levels/users"><button type="button" class="small">👥 Gracze i XP</button></a><a href="/levels/settings"><button type="button" class="small">⚙️ Ustawienia</button></a><a href="/levels/export.csv"><button type="button" class="small">⬇️ Eksport CSV</button></a></div></section>
      <div class="grid" style="gap:20px">
        <section class="card"><h2>Top 10</h2>${top.length ? `<table><tbody>${top.map((u, i) => `<tr><td>${i + 1}.</td><td><b>${esc(u.name ?? u.id)}</b><div><code>${esc(u.id)}</code></div></td><td>poz. <b>${levels.levelFromXp(u.xp).level}</b></td><td class="muted">${fmtN(u.xp)} XP</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nikt jeszcze nie ma XP.</p>'}</section>
        <section class="card"><h2>Rozkład poziomów</h2>${buckets.map(([l, n]) => `<div class="hrow"><span>${l}</span><div class="hbar"><div style="width:${Math.round((n / maxB) * 100)}%"></div></div><b>${n}</b></div>`).join('')}</section>
      </div>
      ${admin(session) ? `<section class="card"><h2>⚡ Event XP</h2>
        <p class="muted">${ev ? `Trwa event ×${esc(c.event.mult)} do ${esc(fmtDate(c.event.until))}.` : 'Brak aktywnego eventu. Tymczasowy mnożnik XP dla wszystkich (np. weekend ×2).'}</p>
        <form method="post" action="/levels/event" class="row">${csrf}<div><label>Mnożnik</label><input type="number" name="mult" min="1" max="10" step="0.5" value="2"></div><div><label>Godzin</label><input type="number" name="hours" min="1" max="720" value="24"></div><div><button>Włącz event</button></div></form>
        ${ev ? `<form method="post" action="/levels/event" style="margin-top:10px">${csrf}<input type="hidden" name="off" value="1"><button class="small danger">Zakończ event</button></form>` : ''}</section>
      <section class="card"><h2>🧰 Narzędzia</h2>
        <form method="post" action="/levels/sync" style="margin-bottom:14px">${csrf}<button class="small">🔄 Nałóż role-nagrody wszystkim według ich poziomów</button><span class="hint">Przydatne po dodaniu nagród. Działa w tle (ok. 0,4 s na osobę).</span></form>
        <form method="post" action="/levels/reset">${csrf}<label>Zresetuj WSZYSTKIE poziomy (nieodwracalne). Wpisz <code>RESET</code>:</label><div class="row"><div><input type="text" name="confirm" autocomplete="off"></div><div><button class="danger">Zresetuj wszystko</button></div></div></form></section>` : ''}`,
      { session, flash },
    );
  }

  function renderLevelUsers(session, flash, url) {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const csrf = csrfOf(session);
    let rows = levels.sorted('all');
    rows = rows.map((u, i) => ({ ...u, pos: i + 1 }));
    if (q) rows = rows.filter((u) => u.id.includes(q) || String(u.name ?? '').toLowerCase().includes(q));
    const pageNo = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const slice = rows.slice((pageNo - 1) * PAGE, pageNo * PAGE);
    const direct = SNOWFLAKE.test(q) && !rows.some((u) => u.id === q) ? `<p class="muted">Brak XP dla <code>${esc(q)}</code>. ${admin(session) ? 'Możesz mu go dodać formularzem poniżej.' : ''}</p>` : '';
    return page(
      'Gracze i XP',
      `${CSS}<section class="card"><h2>👥 Gracze i XP</h2>
        <form method="get" action="/levels/users" class="row"><div><label>Szukaj (nazwa lub ID)</label><input type="text" name="q" value="${esc(q)}"></div><div><button>Szukaj</button></div></form>${direct}
        <div class="scroll"><table><thead><tr><th>#</th><th>Gracz</th><th>Poziom</th><th>XP</th><th>Wiad.</th><th>Głosowy</th><th>XP/tydz.</th>${admin(session) ? '<th>Akcja</th>' : ''}</tr></thead><tbody>${
          slice.length
            ? slice.map((u) => `<tr><td>${u.pos}</td><td><b>${esc(u.name ?? 'nieznany')}</b><div><code>${esc(u.id)}</code></div></td><td class="lvl">${levels.levelFromXp(u.xp).level}</td><td>${fmtN(u.xp)}</td><td>${fmtN(u.msgs)}</td><td>${esc(levels.fmtVoice(u.voiceMs ?? 0))}</td><td>${u.weekKey === levels.weekKey() ? fmtN(u.weekXp) : 0}</td>
              ${admin(session) ? `<td><form method="post" action="/levels/xp" class="row" style="align-items:center;flex-wrap:nowrap">${csrf}<input type="hidden" name="userId" value="${esc(u.id)}"><input type="hidden" name="back" value="/levels/users?q=${esc(q)}"><select name="op" style="width:92px"><option value="add">+ dodaj</option><option value="remove">− odejmij</option><option value="set">= ustaw</option><option value="reset">reset</option></select><input type="number" name="amount" min="0" max="10000000" value="100" style="width:90px"><button class="small">OK</button></form></td>` : ''}</tr>`).join('')
            : '<tr><td colspan="8" class="muted">Brak wyników.</td></tr>'
        }</tbody></table></div>${pager(url, rows.length, pageNo)}</section>
      ${admin(session) ? `<form class="card" method="post" action="/levels/xp">${csrf}<h2>Akcja po ID użytkownika</h2><div class="row"><div><label>ID użytkownika</label><input type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}" value="${SNOWFLAKE.test(q) ? esc(q) : ''}" required></div><div><label>Akcja</label><select name="op"><option value="add">Dodaj XP</option><option value="remove">Odejmij XP</option><option value="set">Ustaw XP</option><option value="reset">Zresetuj gracza</option></select></div><div><label>Ilość XP</label><input type="number" name="amount" min="0" max="10000000" value="100"></div><div><button>Wykonaj</button></div></div></form>` : ''}`,
      { session, flash },
    );
  }

  async function renderLevelSettings(session, flash) {
    const c = levels.cfg();
    const { channels, roles } = await lists();
    const csrf = csrfOf(session);
    const mrows = [...c.multipliers, ...Array.from({ length: Math.max(0, 5 - c.multipliers.length) }, () => ({ roleId: '', mult: 1.5 }))].slice(0, 8);
    const rrows = [...[...c.rewards].sort((a, b) => a.level - b.level), ...Array.from({ length: Math.max(0, 8 - c.rewards.length) }, () => ({ level: '', roleId: '' }))].slice(0, 20);
    const preview = [1, 2, 3, 5, 10, 15, 20, 30, 50].map((L) => `<tr><td>${L}</td><td>${fmtN(levels.totalForLevel(L))} XP</td></tr>`).join('');
    const sel = (a, b) => (a === b ? ' selected' : '');
    return page(
      'Ustawienia leveli',
      `${CSS}<form method="post" action="/levels/settings/save">${csrf}
      <section class="card"><h2>⚙️ System leveli</h2>
        <label class="check"><input type="checkbox" name="enabled" value="1"${c.enabled ? ' checked' : ''}> System leveli włączony</label>
        <div class="grid"><div><label>XP za wiadomość – minimum</label><input type="number" name="xpMin" min="0" max="1000" value="${esc(c.xpMin)}"></div><div><label>XP za wiadomość – maksimum</label><input type="number" name="xpMax" min="0" max="1000" value="${esc(c.xpMax)}"></div><div><label>Cooldown (sekundy)</label><input type="number" name="cooldown" min="0" max="3600" value="${esc(c.cooldown)}"><span class="hint">XP dostaje się najwyżej raz na tyle sekund.</span></div></div></section>
      <section class="card"><h2>🔊 XP na kanałach głosowych</h2>
        <label class="check"><input type="checkbox" name="voiceEnabled" value="1"${c.voice.enabled ? ' checked' : ''}> Włączone</label>
        <div class="grid"><div><label>XP na minutę</label><input type="number" name="voicePerMinute" min="0" max="500" value="${esc(c.voice.perMinute)}"></div><div><label>Min. osób na kanale</label><input type="number" name="voiceMinUsers" min="1" max="20" value="${esc(c.voice.minUsers)}"><span class="hint">Liczone są osoby, nie boty (chroni przed farmieniem w samotności).</span></div></div>
        <label class="check"><input type="checkbox" name="voiceCountMuted" value="1"${c.voice.countMuted ? ' checked' : ''}> Licz także osoby wyciszone / ogłuszone</label></section>
      <section class="card"><h2>🎉 Ogłaszanie awansów</h2>
        <div class="grid"><div><label>Gdzie</label><select name="announceMode"><option value="channel"${sel(c.announce.mode, 'channel')}>Na kanale, na którym pisał</option><option value="fixed"${sel(c.announce.mode, 'fixed')}>Zawsze na stałym kanale</option><option value="dm"${sel(c.announce.mode, 'dm')}>W wiadomości prywatnej</option><option value="off"${sel(c.announce.mode, 'off')}>Nie ogłaszaj</option></select></div>
        <div><label>Kanał stały (lub zapasowy dla awansów z głosowego)</label><select name="announceChannel">${options(channels, c.announce.channelId ?? '', '— brak —', '#')}</select></div></div>
        <label>Treść</label><textarea name="announceMessage" rows="2" maxlength="500">${esc(c.announce.message)}</textarea><span class="hint">Zmienne: <code>{user}</code>, <code>{username}</code>, <code>{level}</code>, <code>{xp}</code>, <code>{server}</code>.</span></section>
      <section class="card"><h2>🎁 Nagrody-role za poziomy</h2>
        <label class="check"><input type="checkbox" name="stackRewards" value="1"${c.stackRewards ? ' checked' : ''}> Zachowuj role z niższych poziomów (odznacz = tylko najwyższa)</label>
        ${rrows.map((r, i) => `<div class="rrow"><input type="number" name="rlevel_${i}" min="1" max="1000" placeholder="poziom" value="${esc(r.level)}">${roleSel(roles, r.roleId, `rrole_${i}`, '— rola —')}</div>`).join('')}
        <span class="hint">Puste wiersze są pomijane. Rola bota musi być wyżej niż role-nagrody.</span></section>
      <section class="card"><h2>✖️ Mnożniki XP dla ról</h2>
        ${mrows.map((m, i) => `<div class="mrow">${roleSel(roles, m.roleId, `mrole_${i}`, '— rola —')}<input type="number" name="mval_${i}" min="1" max="10" step="0.1" value="${esc(m.mult)}"></div>`).join('')}
        <span class="hint">Np. boosterzy ×1.5. Działa najwyższy pasujący mnożnik.</span></section>
      <section class="card"><h2>🚫 Wyjątki</h2><div class="grid"><div><label>Kanały tekstowe bez XP</label>${multiSel(channels, c.ignoredChannels, 'ignoredChannels')}</div><div><label>Role bez XP</label>${multiSel(roles, c.ignoredRoles, 'ignoredRoles')}</div></div></section>
      <div style="margin:4px 0 20px"><button>Zapisz ustawienia leveli</button></div></form>
      ${require('../levels/levelcard.js').milestoneCard(session, esc)}
      ${require('../levels/levelpreset.js').presetCard(session, esc)}
      <section class="card"><h2>📐 Tabela poziomów</h2><div class="scroll"><table><thead><tr><th>Poziom</th><th>Łącznie XP</th></tr></thead><tbody>${preview}</tbody></table></div><p class="muted">Z poziomu n na n+1 potrzeba ${(() => { const k = levels.cfg().curve ?? { a: 5, b: 50, c: 100 }; return `${k.a}n² + ${k.b}n + ${k.c}`; })()} XP.</p></section>`,
      { session, flash },
    );
  }

  // =================== FUNKCJE PODSTAWOWE ===================
  async function renderBasics(session, flash) {
    const b = basics.cfg();
    const { channels, roles } = await lists();
    const csrf = csrfOf(session);
    const ps = Object.values(basics.panels());
    return page(
      'Powitania i role',
      `${CSS}<form class="card" method="post" action="/basics/save">${csrf}
        <h2>👋 Powitania</h2>
        <label class="check"><input type="checkbox" name="wEnabled" value="1"${b.welcome.enabled ? ' checked' : ''}> Wysyłaj powitanie nowym członkom</label>
        <div class="grid"><div><label>Kanał powitań</label><select name="wChannel">${options(channels, b.welcome.channelId ?? '', '— brak —', '#')}</select></div><div><label>Kolor</label><input type="color" name="wColor" value="${esc(b.welcome.color)}"></div></div>
        <label>Tytuł</label><input type="text" name="wTitle" maxlength="256" value="${esc(b.welcome.title)}">
        <label>Treść</label><textarea name="wMessage" rows="3" maxlength="2000">${esc(b.welcome.message)}</textarea><span class="hint">Zmienne: <code>{user}</code> (wzmianka), <code>{username}</code>, <code>{server}</code>, <code>{count}</code>, <code>{id}</code>.</span>
        <label>Obrazek (link https, opcjonalnie)</label><input type="text" name="wImage" maxlength="400" value="${esc(b.welcome.image)}" placeholder="https://...">
        <label class="check"><input type="checkbox" name="wDm" value="1"${b.welcome.dm ? ' checked' : ''}> Wyślij też w wiadomości prywatnej</label>
        <h2 style="margin-top:24px">🚪 Pożegnania</h2>
        <label class="check"><input type="checkbox" name="gEnabled" value="1"${b.goodbye.enabled ? ' checked' : ''}> Informuj o wyjściu członka</label>
        <div class="grid"><div><label>Kanał</label><select name="gChannel">${options(channels, b.goodbye.channelId ?? '', '— brak —', '#')}</select></div><div><label>Kolor</label><input type="color" name="gColor" value="${esc(b.goodbye.color)}"></div></div>
        <label>Treść</label><textarea name="gMessage" rows="2" maxlength="2000">${esc(b.goodbye.message)}</textarea>
        <h2 style="margin-top:24px">🎭 Autorola</h2>
        <label class="check"><input type="checkbox" name="aEnabled" value="1"${b.autorole.enabled ? ' checked' : ''}> Nadawaj role po dołączeniu</label>
        <div class="grid"><div><label>Role dla ludzi</label>${multiSel(roles, b.autorole.roleIds, 'aRoles')}</div><div><label>Role dla botów</label>${multiSel(roles, b.autorole.botRoleIds, 'aBotRoles')}</div></div>
        <div class="grid"><div><label>Opóźnienie (sekundy)</label><input type="number" name="aDelay" min="0" max="3600" value="${esc(b.autorole.delaySec)}"><span class="hint">Jeśli serwer ma ekran weryfikacji, role wchodzą dopiero po jego zaakceptowaniu.</span></div></div>
        <div style="margin-top:16px"><button>Zapisz</button></div></form>
      <section class="card"><h2>🎛️ Panele ról (przyciski)</h2>
        <p><a href="/basics/panel"><button type="button">➕ Nowy panel ról</button></a></p>
        <div class="scroll"><table><thead><tr><th>Panel</th><th>Role</th><th>Tryb</th><th>Wiadomość</th><th></th></tr></thead><tbody>${
          ps.length
            ? ps.map((p) => `<tr><td><b>${esc(p.title)}</b></td><td>${p.roles.length}</td><td>${p.mode === 'single' ? 'jedna rola' : 'dowolnie'}</td><td>${p.messageId ? `<a target="_blank" rel="noreferrer noopener" href="https://discord.com/channels/${esc(gid)}/${esc(p.channelId)}/${esc(p.messageId)}">otwórz</a>` : '<span class="muted">nie wysłano</span>'}</td>
              <td><div class="actions"><a href="/basics/panel?id=${esc(p.id)}"><button type="button" class="small">Edytuj</button></a><form method="post" action="/basics/panel/delete">${csrf}<input type="hidden" name="id" value="${esc(p.id)}"><label class="check" style="margin:0"><input type="checkbox" name="withMessage" value="1" checked> usuń wiadomość</label><label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> ok</label><button class="small danger">Usuń</button></form></div></td></tr>`).join('')
            : '<tr><td colspan="5" class="muted">Brak paneli ról.</td></tr>'
        }</tbody></table></div></section>`,
      { session, flash },
    );
  }

  async function renderPanelForm(session, flash, url) {
    const { channels, roles } = await lists();
    const csrf = csrfOf(session);
    const p = basics.panels()[url.searchParams.get('id') ?? ''] ?? null;
    const rows = [...(p?.roles ?? []), ...Array.from({ length: Math.max(0, 8 - (p?.roles.length ?? 0)) }, () => ({ roleId: '', label: '', emoji: '' }))].slice(0, 25);
    return page(
      p ? 'Edycja panelu ról' : 'Nowy panel ról',
      `${CSS}<form class="card" method="post" action="/basics/panel/save">${csrf}${p ? `<input type="hidden" name="id" value="${esc(p.id)}">` : ''}
        <h2>${p ? `Edycja: ${esc(p.title)}` : 'Nowy panel ról'}</h2>
        <label>Tytuł</label><input type="text" name="title" maxlength="256" value="${esc(p?.title ?? 'Wybierz swoje role')}" required>
        <label>Opis</label><textarea name="description" rows="3" maxlength="2000">${esc(p?.description ?? '')}</textarea>
        <div class="grid"><div><label>Kanał</label><select name="channelId" required>${options(channels, p?.channelId ?? '', '— wybierz —', '#')}</select></div><div><label>Kolor</label><input type="color" name="color" value="${esc(p?.color ?? '#5865f2')}"></div>
          <div><label>Tryb</label><select name="mode"><option value="toggle"${p?.mode !== 'single' ? ' selected' : ''}>Dowolnie wiele ról</option><option value="single"${p?.mode === 'single' ? ' selected' : ''}>Tylko jedna rola z panelu</option></select></div></div>
        <h2 style="margin-top:20px">Role (maks. 25)</h2>
        ${rows.map((r, i) => `<div class="srow">${roleSel(roles, r.roleId, `role_${i}`, '— rola —')}<input type="text" name="label_${i}" maxlength="80" placeholder="napis na przycisku" value="${esc(r.label)}"><input type="text" name="emoji_${i}" maxlength="60" placeholder="emoji" value="${esc(r.emoji ?? '')}"></div>`).join('')}
        <span class="hint">Puste wiersze są pomijane. Rola bota musi być wyżej niż role w panelu. Zapisanie wysyła wiadomość na kanał (lub aktualizuje już wysłaną).</span>
        <div style="margin-top:16px"><button>${p ? 'Zapisz i zaktualizuj wiadomość' : 'Zapisz i wyślij na kanał'}</button> <a href="/basics">← wróć</a></div></form>`,
      { session, flash },
    );
  }

  // =================== GET / POST ===================
  async function get(path, url, session, flash) {
    if (path === '/logs') return renderLogs(session, flash, url);
    if (path === '/levels') return renderLevels(session, flash);
    if (path === '/levels/users') return renderLevelUsers(session, flash, url);
    if (path === '/levels/settings') return renderLevelSettings(session, flash);
    if (path === '/levels/export.csv') {
      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
      const lines = levels.sorted('all').map((u, i) => [i + 1, u.id, u.name, levels.levelFromXp(u.xp).level, u.xp, u.msgs ?? 0, Math.round((u.voiceMs ?? 0) / 60000), u.weekKey === levels.weekKey() ? u.weekXp : 0].map(cell).join(','));
      return { csv: `\ufeffmiejsce,id,nazwa,poziom,xp,wiadomosci,minuty_glosowe,xp_tygodnia\r\n${lines.join('\r\n')}\r\n`, filename: `levele-${new Date().toISOString().slice(0, 10)}.csv` };
    }
    if (path === '/basics') return renderBasics(session, flash);
    if (path === '/basics/panel') return renderPanelForm(session, flash, url);
    return null;
  }

  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const bad = (msg, to) => ({ to, ok: false, msg });
    const ok = (msg, to) => ({ to, ok: true, msg });
    if (!admin(session)) return onlyAdmin(path.startsWith('/logs') ? '/logs' : path.startsWith('/levels') ? '/levels' : '/basics');
    const { channels, roles } = await lists();
    const chOk = (id) => !id || channels.some((c) => c.id === id);
    const roleIds = new Set(roles.map((r) => r.id));
    const intIn = (k, lo, hi) => {
      const n = Number(str(k));
      return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
    };

    switch (path) {
      case '/logs/save': {
        const c = logs.cfg();
        const byCat = {};
        const cats = {};
        for (const k of Object.keys(logs.CATS)) {
          cats[k] = form.get(`cat_${k}`) === '1';
          const id = str(`ch_${k}`);
          if (id && !chOk(id)) return bad('Nie ma takiego kanału.', '/logs');
          if (id) byCat[k] = id;
        }
        if (!chOk(str('channelId'))) return bad('Nie ma takiego kanału logów.', '/logs');
        Object.assign(c, { enabled: form.get('enabled') === '1', channelId: str('channelId') || null, categories: cats, channelsByCat: byCat, ignoreBots: form.get('ignoreBots') === '1', ignoredChannels: form.getAll('ignoredChannels').filter((id) => channels.some((x) => x.id === id)) });
        db.save();
        console.log(`[panel] ${session.user} zapisał ustawienia logów`);
        return ok('Zapisano ustawienia logów serwerowych.', '/logs');
      }
      case '/logs/test': {
        const r = await logs.sendTest(session.user);
        return { to: '/logs', ok: r.ok, msg: r.msg };
      }
      case '/levels/settings/save': {
        const c = levels.cfg();
        const xpMin = intIn('xpMin', 0, 1000);
        const xpMax = intIn('xpMax', 0, 1000);
        const cooldown = intIn('cooldown', 0, 3600);
        const perMin = intIn('voicePerMinute', 0, 500);
        const minUsers = intIn('voiceMinUsers', 1, 20);
        if ([xpMin, xpMax, cooldown, perMin, minUsers].includes(null)) return bad('Sprawdź liczby: XP 0–1000, cooldown 0–3600, głosowy 0–500, min. osób 1–20.', '/levels/settings');
        if (xpMin > xpMax) return bad('XP minimum nie może być większe od maksimum.', '/levels/settings');
        const mode = str('announceMode');
        if (!['channel', 'fixed', 'dm', 'off'].includes(mode)) return bad('Nieznany tryb ogłoszeń.', '/levels/settings');
        if (!chOk(str('announceChannel'))) return bad('Nie ma takiego kanału.', '/levels/settings');
        if (mode === 'fixed' && !str('announceChannel')) return bad('Tryb „stały kanał” wymaga wybrania kanału.', '/levels/settings');
        const msg = (form.get('announceMessage') ?? '').trim();
        if (!msg || msg.length > 500) return bad('Treść ogłoszenia: 1–500 znaków.', '/levels/settings');
        const rewards = [];
        const mults = [];
        for (let i = 0; i < 20; i++) {
          const lv = Number(str(`rlevel_${i}`));
          const rid = str(`rrole_${i}`);
          if (!str(`rlevel_${i}`) && !rid) continue;
          if (!Number.isInteger(lv) || lv < 1 || lv > 1000 || !roleIds.has(rid)) return bad(`Nagroda w wierszu ${i + 1}: podaj poziom 1–1000 i wybierz rolę.`, '/levels/settings');
          if (!rewards.some((r) => r.level === lv && r.roleId === rid)) rewards.push({ level: lv, roleId: rid });
        }
        for (let i = 0; i < 8; i++) {
          const rid = str(`mrole_${i}`);
          if (!rid) continue;
          const m = Number(str(`mval_${i}`));
          if (!roleIds.has(rid) || !(m >= 1 && m <= 10)) return bad(`Mnożnik w wierszu ${i + 1}: rola i wartość 1–10.`, '/levels/settings');
          if (!mults.some((x) => x.roleId === rid)) mults.push({ roleId: rid, mult: Math.round(m * 10) / 10 });
        }
        Object.assign(c, {
          enabled: form.get('enabled') === '1',
          xpMin, xpMax, cooldown,
          voice: { enabled: form.get('voiceEnabled') === '1', perMinute: perMin, minUsers, countMuted: form.get('voiceCountMuted') === '1' },
          announce: { mode, channelId: str('announceChannel') || null, message: msg },
          stackRewards: form.get('stackRewards') === '1',
          rewards, multipliers: mults,
          ignoredChannels: form.getAll('ignoredChannels').filter((id) => SNOWFLAKE.test(id)),
          ignoredRoles: form.getAll('ignoredRoles').filter((id) => roleIds.has(id)),
        });
        db.save();
        console.log(`[panel] ${session.user} zapisał ustawienia leveli`);
        return ok('Zapisano ustawienia leveli.', '/levels/settings');
      }
      case '/levels/xp': {
        const id = str('userId');
        const op = str('op');
        const back = /^\/levels\/users(\?[A-Za-z0-9_=&%.\-]*)?$/.test(str('back')) ? str('back') : '/levels/users';
        if (!SNOWFLAKE.test(id)) return bad('Nieprawidłowe ID użytkownika.', back);
        const n = intIn('amount', 0, 10_000_000) ?? 0;
        if (op === 'reset') return levels.resetUser(id) ? ok('Zresetowano dane gracza.', back) : bad('Ten gracz nie ma XP.', back);
        if (!['add', 'remove', 'set'].includes(op)) return bad('Nieznana akcja.', back);
        const u = levels.rec(id);
        if (!u.name) u.name = await ctx.resolveUsername(id).catch(() => null);
        const before = u.xp;
        const r = op === 'set' ? await levels.setXp(id, n) : await levels.addXp(id, op === 'add' ? n : -n, { announceUp: false });
        levels.flush();
        return ok(`${u.name ?? id}: ${before} → ${r.xp} XP (poziom ${r.after}).`, back);
      }
      case '/levels/milestone':
        return require('../levels/levelcard.js').saveMilestone(form);
      case '/levels/preset':
      case '/levels/preset/undo':
        return await require('../levels/levelpreset.js').handle(path, form);
      case '/levels/event': {
        const c = levels.cfg();
        if (form.get('off') === '1') {
          c.event = { mult: 1, until: null };
          db.save();
          return ok('Event XP zakończony.', '/levels');
        }
        const mult = Number(str('mult'));
        const hours = intIn('hours', 1, 720);
        if (!(mult >= 1 && mult <= 10) || !hours) return bad('Mnożnik 1–10, czas 1–720 godzin.', '/levels');
        c.event = { mult, until: Date.now() + hours * 3_600_000 };
        db.save();
        return ok(`Event XP ×${mult} włączony na ${hours} godz.`, '/levels');
      }
      case '/levels/sync': {
        levels
          .syncAll()
          .then((r) => console.log(`[levele] synchronizacja ról: ${r.done} osób, zmieniono ${r.changed}`))
          .catch((e) => console.warn('[levele] synchronizacja:', String(e?.message ?? e).slice(0, 100)));
        return ok('Synchronizacja ról ruszyła w tle. Wynik zobaczysz w logach bota.', '/levels');
      }
      case '/levels/reset': {
        if (str('confirm') !== 'RESET') return bad('Wpisz dokładnie RESET, żeby potwierdzić.', '/levels');
        const n = levels.resetAll();
        console.log(`[panel] ${session.user} zresetował levele (${n} osób)`);
        return ok(`Zresetowano levele: ${n} osób.`, '/levels');
      }
      case '/basics/save': {
        const c = basics.cfg();
        const hex = (k, d) => (/^#[0-9a-f]{6}$/i.test(str(k)) ? str(k) : d);
        const img = str('wImage');
        if (img && !/^https:\/\/[^\s"'()<>\\]{1,380}$/.test(img)) return bad('Link do obrazka musi zaczynać się od https://.', '/basics');
        if (!chOk(str('wChannel')) || !chOk(str('gChannel'))) return bad('Nie ma takiego kanału.', '/basics');
        const delay = intIn('aDelay', 0, 3600);
        if (delay === null) return bad('Opóźnienie: 0–3600 s.', '/basics');
        const title = (form.get('wTitle') ?? '').trim();
        const wMsg = (form.get('wMessage') ?? '').trim();
        const gMsg = (form.get('gMessage') ?? '').trim();
        if (!title || !wMsg || !gMsg) return bad('Tytuł i treści nie mogą być puste.', '/basics');
        Object.assign(c.welcome, { enabled: form.get('wEnabled') === '1', channelId: str('wChannel') || null, title, message: wMsg, color: hex('wColor', '#57f287'), image: img, dm: form.get('wDm') === '1' });
        Object.assign(c.goodbye, { enabled: form.get('gEnabled') === '1', channelId: str('gChannel') || null, message: gMsg, color: hex('gColor', '#ed4245') });
        Object.assign(c.autorole, { enabled: form.get('aEnabled') === '1', roleIds: form.getAll('aRoles').filter((id) => roleIds.has(id)), botRoleIds: form.getAll('aBotRoles').filter((id) => roleIds.has(id)), delaySec: delay });
        db.save();
        return ok('Zapisano powitania, pożegnania i autorolę.', '/basics');
      }
      case '/basics/panel/save': {
        const id = str('id');
        const existing = id ? basics.panels()[id] : null;
        if (id && !existing) return bad('Nie znaleziono panelu.', '/basics');
        const title = str('title');
        if (!title) return bad('Podaj tytuł panelu.', '/basics/panel');
        if (!str('channelId') || !chOk(str('channelId'))) return bad('Wybierz poprawny kanał.', '/basics/panel');
        const rs = [];
        for (let i = 0; i < 25; i++) {
          const rid = str(`role_${i}`);
          if (!rid) continue;
          if (!roleIds.has(rid)) return bad(`Wiersz ${i + 1}: nieznana rola.`, '/basics/panel');
          if (rs.some((r) => r.roleId === rid)) continue;
          rs.push({ roleId: rid, label: str(`label_${i}`) || roles.find((r) => r.id === rid)?.name || 'Rola', emoji: str(`emoji_${i}`) });
        }
        if (!rs.length) return bad('Dodaj przynajmniej jedną rolę.', '/basics/panel');
        const p = existing ?? { id: Math.random().toString(36).slice(2, 9), messageId: null };
        Object.assign(p, { title, description: (form.get('description') ?? '').trim().slice(0, 2000), channelId: str('channelId'), color: /^#[0-9a-f]{6}$/i.test(str('color')) ? str('color') : '#5865f2', mode: str('mode') === 'single' ? 'single' : 'toggle', roles: rs });
        if (existing && existing.channelId !== p.channelId) p.messageId = null;
        basics.panels()[p.id] = p;
        db.save();
        try {
          await basics.publishPanel(p);
        } catch (err) {
          return bad(`Zapisano, ale nie udało się wysłać wiadomości: ${String(err.message).slice(0, 100)}`, `/basics/panel?id=${p.id}`);
        }
        return ok('Panel ról zapisany i wysłany na kanał.', '/basics');
      }
      case '/basics/panel/delete': {
        if (form.get('confirm') !== '1') return bad('Zaznacz „ok”, żeby usunąć panel.', '/basics');
        return (await basics.deletePanel(str('id'), form.get('withMessage') === '1')) ? ok('Panel ról usunięty.', '/basics') : bad('Nie znaleziono panelu.', '/basics');
      }
      default:
        return null;
    }
  }

  return { get, post };
}

module.exports = { web };
