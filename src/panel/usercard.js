// usercard.js: kategoria „Karta użytkownika” w panelu.
//   /card        – lista WSZYSTKICH osób, które kogoś zaprosiły (z wyszukiwaniem i sortowaniem),
//   /card/user   – karta jednej osoby: zaproszenia (bonus, puste, flagi) + moderacja
//                  (warn, timeout, kick, ban, ban czasowy, zdjęcie kary, notatki, historia spraw).
// Zmiany zaproszeń wykonuje invitecontrol.js (POST /invites/user z polem back=/card/user),
// a kary moderacja (moderation.js), żeby nie dublować logiki.
const db = require('../core/db.js');
const mod = require('../moderation/moderation.js');

const ID_RE = /^\d{15,22}$/;
const MAX_INVITERS = 500;
const MAX_MEMBERS = 100;
const UNITS = [['s', 'sekundy'], ['m', 'minuty'], ['h', 'godziny'], ['d', 'dni'], ['w', 'tygodnie']];
const CASE_TYPES = ['warn', 'timeout', 'kick', 'ban', 'tempban', 'unban', 'untimeout'];
const REVERT_FOR = { warn: 'warn', timeout: 'untimeout', ban: 'unban', tempban: 'unban' };

const CSS = `<style>
.avatar{width:72px;height:72px;border-radius:50%;background:var(--bg)}
.profile{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
.pill{display:inline-block;padding:2px 10px;border-radius:8px;background:var(--bg);border:1px solid var(--line);font-size:12px}
.mbadge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;color:#111;white-space:nowrap}
.note{border-left:3px solid var(--accent);padding:6px 10px;margin:8px 0;background:var(--bg);border-radius:0 8px 8px 0}
</style>`;

function web({ page, esc, fmtDate, gid }) {
  const invStore = () => {
    const g = db.guild(gid);
    g.invites ??= { inviters: {}, members: {} };
    g.invites.inviters ??= {};
    g.invites.members ??= {};
    return g.invites;
  };
  const eff = (r) => (r?.joins ?? 0) - (r?.left ?? 0) + (r?.bonus ?? 0);
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const can = (s, action) => s.role === 'admin' || (mod.cfg().panelModActions ?? []).includes(action);
  // mod.* rzuca, gdy bot jeszcze nie wystartował (brak klienta) – panel ma wtedy pokazać kartę bez danych z Discorda
  const guild = () => { try { return mod.guild(); } catch { return null; } };
  const fetchUser = async (id) => { try { return await mod.fetchUser(id); } catch { return null; } };
  const moderatorOf = (s) => ({ id: null, name: `panel:${s.user}`, source: 'panel' });
  const stat = (label, value) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  const pill = (text) => `<span class="pill">${text}</span>`;
  const badge = (type) => {
    const m = mod.META[type];
    return m ? `<span class="mbadge" style="background:#${m.color.toString(16).padStart(6, '0')}">${m.emoji} ${esc(m.label)}</span>` : esc(type);
  };
  const flagText = (r) =>
    r?.flagged
      ? `🚩 oflagowana/y${r.flaggedAt ? ` ${esc(fmtDate(r.flaggedAt))}` : ''}${r.manual ? ' <span class="muted">(ręcznie)</span>' : ''}`
      : '<span class="muted">czysto</span>';

  // ---------- lista zapraszających ----------
  function renderList(session, flash, url) {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const inv = invStore();
    const all = Object.entries(inv.inviters).map(([id, r]) => ({ id, ...r }));
    const rows = all
      .filter((r) => !q || r.id.includes(q) || String(r.username ?? '').toLowerCase().includes(q))
      .sort((a, b) => eff(b) - eff(a) || (b.joins ?? 0) - (a.joins ?? 0));
    const shown = rows.slice(0, MAX_INVITERS);
    const members = Object.values(inv.members ?? {});
    const vanity = inv.vanity;
    const admin = session.role === 'admin';

    const body = shown.length
      ? shown
          .map(
            (r, n) => `<tr>
            <td>${n + 1}</td>
            <td><b>${esc(r.username ?? 'nieznany')}</b><div><code>${esc(r.id)}</code></div></td>
            <td><b>${eff(r)}</b></td><td>${r.joins ?? 0}</td><td>${r.left ?? 0}</td><td>${r.bonus ?? 0}</td>
            <td>${r.fake ?? 0}</td><td>${flagText(r)}</td>
            <td><div class="actions"><a href="/card/user?id=${esc(r.id)}"><button type="button" class="small">🃏 Karta</button></a>${
              admin ? `<a href="/invites/user?id=${esc(r.id)}"><button type="button" class="small">🔧 Zaproszenia</button></a>` : ''
            }</div></td></tr>`,
          )
          .join('')
      : '<tr><td colspan="9" class="muted">Brak danych – tracker zlicza zaproszenia od chwili włączenia.</td></tr>';

    return page(
      'Karta użytkownika',
      `${CSS}<section class="card"><h2>🃏 Osoby, które zapraszały</h2>
        <div class="stats">
          ${stat('zapraszających', all.length)}
          ${stat('śledzonych dołączeń', members.length)}
          ${stat('nadal na serwerze', members.filter((m) => !m.left).length)}
          ${stat('z nieznanego źródła', members.filter((m) => !m.inviterId && !m.vanity).length)}
          ${stat('link vanity', vanity?.code ? `discord.gg/${esc(vanity.code)}` : '—')}
        </div>
        <p class="muted">Liczba zaproszeń = dołączyli − wyszli + bonus. Kliknij „Karta”, żeby zobaczyć zaproszenia i moderację wybranej osoby. Pełna lista przewijana – pokazano ${shown.length} z ${rows.length}.</p>
        <form method="get" action="/card" class="row" style="margin-top:14px">
          <div><label for="q">Szukaj (nazwa lub ID)</label><input id="q" type="text" name="q" value="${esc(q)}"></div>
          <button>Szukaj</button>
        </form>
        <form method="get" action="/card/user" class="row" style="margin-top:14px">
          <div><label for="cid">Albo od razu ID użytkownika</label>
            <input id="cid" type="text" name="id" inputmode="numeric" pattern="[0-9]{15,22}" placeholder="np. 123456789012345678" required></div>
          <button>Otwórz kartę</button>
        </form>
      </section>
      <section class="card"><h2>Lista zapraszających (${rows.length})</h2>
        <div class="scroll"><table>
          <thead><tr><th>#</th><th>Użytkownik</th><th>Zaproszeń</th><th>Dołączyło</th><th>Wyszło</th><th>Bonus</th><th>Puste</th><th>Flaga</th><th>Akcje</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
      </section>`,
      { session, flash },
    );
  }

  // ---------- karta użytkownika: zaproszenia ----------
  function countForm(id, csrf) {
    return `<form method="post" action="/invites/user">${csrf}
        <input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="back" value="/card/user">
        <div class="grid">
          <div><label for="cop">Co zrobić</label><select id="cop" name="op">
            <option value="bonus_add">Dodaj do liczonych (bonus +)</option>
            <option value="bonus_take">Odejmij z bonusu (−)</option>
            <option value="joins_take">Usuń z dołączeń (−)</option>
            <option value="fake_add">Dodaj puste zaproszenia</option>
            <option value="fake_clear">Wyzeruj licznik pustych</option>
          </select></div>
          <div><label for="camount">Ile</label><input id="camount" type="number" name="amount" min="1" max="1000" value="1"></div>
          <div><label for="creason">Notatka (opcjonalnie)</label><input id="creason" type="text" name="reason" maxlength="100"></div>
        </div>
        <p class="hint">„Usuń z dołączeń” zabiera zaproszenia z historii (nie schodzi poniżej zera). Bonus zostaje, gdy zaproszona osoba wyjdzie.</p>
        <div style="margin-top:14px"><button>Zastosuj</button></div>
      </form>`;
  }

  const quick = (id, csrf, op, label, cls = '') =>
    `<form method="post" action="/invites/user">${csrf}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="back" value="/card/user"><input type="hidden" name="op" value="${op}"><button${cls ? ` class="${cls}"` : ''}>${label}</button></form>`;

  function invitedTable(id) {
    const rows = Object.entries(invStore().members)
      .map(([mid, m]) => ({ id: mid, ...m }))
      .filter((m) => m.inviterId === id)
      .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0))
      .slice(0, MAX_MEMBERS);
    if (!rows.length) return '<p class="muted">Tracker nie przypisał tej osobie jeszcze żadnego dołączenia.</p>';
    return `<div class="scroll"><table><thead><tr><th>Nowy członek</th><th>Kod</th><th>Dołączył</th><th>Status</th><th></th></tr></thead><tbody>${rows
      .map(
        (m) => `<tr><td><b>${esc(m.username ?? 'nieznany')}</b><div><code>${esc(m.id)}</code></div></td>
          <td>${m.code ? `<code>${esc(m.code)}</code>` : '—'}</td><td>${esc(fmtDate(m.joinedAt))}</td>
          <td>${m.fake ? 'puste (nie liczone)' : m.left ? `wyszedł ${esc(fmtDate(m.leftAt))}` : 'na serwerze'}</td>
          <td><a href="/card/user?id=${esc(m.id)}"><button type="button" class="small">Karta</button></a></td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  }

  // ---------- karta użytkownika: moderacja ----------
  function actionForm(session, id) {
    const opts = CASE_TYPES.filter((t) => can(session, t === 'tempban' ? 'ban' : t));
    if (!opts.length) return '<p class="muted">Twoje konto nie ma uprawnień do kar moderacyjnych.</p>';
    const del = [0, 1, 2, 3, 4, 5, 6, 7];
    return `<form method="post" action="/card/user">${csrfOf(session)}
        <input type="hidden" name="id" value="${esc(id)}">
        <div class="grid">
          <div><label for="mop">Akcja</label><select id="mop" name="op">${opts
            .map((t) => `<option value="${t}">${mod.META[t].emoji} ${esc(mod.META[t].label)}</option>`)
            .join('')}</select></div>
          <div><label for="mamount">Czas (timeout / ban czasowy)</label>
            <div class="row" style="align-items:center;gap:8px">
              <input id="mamount" type="number" name="amount" min="1" max="365" value="1" style="max-width:110px">
              <select name="unit" style="max-width:150px">${UNITS.map(([u, l]) => `<option value="${u}">${l}</option>`).join('')}</select>
            </div>
            <span class="hint">Timeout: 5 s – 28 dni. Ban czasowy: 1 min – 365 dni.</span></div>
          <div><label for="mdel">Usuń wiadomości (ban, dni)</label>
            <select id="mdel" name="deleteDays">${del.map((d) => `<option value="${d}">${d ? `${d} dni` : 'nie usuwaj'}</option>`).join('')}</select></div>
        </div>
        <label for="mreason">Powód</label>
        <input id="mreason" type="text" name="reason" maxlength="900" placeholder="np. obraźliwe treści na czacie">
        <label class="check"><input type="checkbox" name="dm" value="1" checked> Wyślij karę w DM (jeśli włączone w ustawieniach)</label>
        <label class="check"><input type="checkbox" name="confirm" value="1"> Potwierdzam kick / ban (wymagane)</label>
        <div style="margin-top:16px"><button>Wykonaj akcję</button></div>
      </form>`;
  }

  function notesSection(session, id) {
    const notes = mod.notesOf(id);
    const list = notes.length
      ? notes
          .slice()
          .reverse()
          .map(
            (n) => `<div class="note"><span class="muted">${esc(fmtDate(n.at))} · ${esc(n.by)}</span><div>${esc(n.text)}</div>${
              can(session, 'note')
                ? `<form method="post" action="/card/user" style="margin-top:6px">${csrfOf(session)}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="op" value="note_del"><input type="hidden" name="noteId" value="${esc(n.id)}"><button class="small">Usuń</button></form>`
                : ''
            }</div>`,
          )
          .join('')
      : '<p class="muted">Brak notatek.</p>';
    const add = can(session, 'note')
      ? `<form method="post" action="/card/user">${csrfOf(session)}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="op" value="note_add">
          <label for="ntext">Nowa notatka (widoczna tylko dla moderatorów)</label>
          <textarea id="ntext" name="text" rows="3" maxlength="1000" required></textarea>
          <div style="margin-top:10px"><button class="small">Dodaj notatkę</button></div></form>`
      : '';
    return `${list}${add}`;
  }

  function history(session, cases) {
    if (!cases.length) return '<p class="muted">Brak spraw moderacyjnych – ta osoba nie ma historii kar.</p>';
    const rows = [...cases]
      .sort((a, b) => b.id - a.id)
      .slice(0, 30)
      .map((c) => {
        const need = REVERT_FOR[c.type];
        const revert =
          c.active && need && can(session, need)
            ? `<form method="post" action="/card/user">${csrfOf(session)}<input type="hidden" name="id" value="${esc(c.userId)}"><input type="hidden" name="op" value="revert"><input type="hidden" name="case" value="${esc(c.id)}"><button class="small">${c.type === 'warn' ? 'Usuń warn' : c.type === 'timeout' ? 'Zdejmij timeout' : 'Odbanuj'}</button></form>`
            : '';
        return `<tr><td><a href="/mod/case?id=${esc(c.id)}"><b>#${esc(c.id)}</b></a></td><td>${badge(c.type)}</td>
          <td>${esc(fmtDate(c.createdAt))}</td><td>${c.expiresAt ? esc(fmtDate(c.expiresAt)) : '<span class="muted">—</span>'}</td>
          <td>${esc(String(c.reason ?? '').slice(0, 120))}</td><td>${esc(c.moderatorName ?? '—')}</td>
          <td>${c.active ? '<span class="pill">aktywna</span>' : '<span class="muted">zakończona</span>'}</td><td>${revert}</td></tr>`;
      })
      .join('');
    return `<div class="scroll"><table><thead><tr><th>#</th><th>Typ</th><th>Data</th><th>Wygasa</th><th>Powód</th><th>Moderator</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  async function renderCard(session, flash, url) {
    const id = (url.searchParams.get('id') ?? '').trim();
    const csrf = csrfOf(session);
    if (!ID_RE.test(id)) {
      return page(
        'Karta użytkownika',
        `${CSS}<section class="card"><h2>Karta użytkownika</h2>
          <p class="muted">Podaj ID użytkownika Discord (same cyfry, 15–22 znaki). Listę wszystkich zapraszających znajdziesz w <a href="/card">„Osoby, które zapraszały”</a>.</p>
          <form method="get" action="/card/user">
            <div class="grid"><div><label for="cu">ID użytkownika</label>
              <input id="cu" type="text" name="id" inputmode="numeric" pattern="[0-9]{15,22}" value="${esc(id)}" placeholder="np. 123456789012345678" required></div></div>
            <div style="margin-top:14px"><button>Pokaż kartę</button></div>
          </form></section>`,
        { session, flash },
      );
    }

    const inv = invStore();
    const r = inv.inviters[id] ?? null;
    const admin = session.role === 'admin';
    const user = await fetchUser(id);
    const g = guild();
    const member = g ? await g.members.fetch(id).catch(() => null) : null;
    const ban = g ? await g.bans.fetch(id).catch(() => null) : null;
    const sum = mod.summarize(id);
    const name = user?.username ?? r?.username ?? sum.cases.at(-1)?.username ?? 'nieznany';
    const tUntil = member?.communicationDisabledUntilTimestamp;
    const status = [
      member ? pill('✅ na serwerze') : pill('🚪 poza serwerem'),
      ban ? `<span class="pill" style="border-color:var(--err)">🔨 zbanowany${ban.reason ? `: ${esc(String(ban.reason).slice(0, 80))}` : ''}</span>` : '',
      tUntil && tUntil > Date.now() ? pill(`⏳ timeout jeszcze ${esc(mod.fmtDuration(tUntil - Date.now()))}`) : '',
      pill(`${sum.risk.icon} ryzyko: ${esc(sum.risk.label)}`),
    ]
      .filter(Boolean)
      .join(' ');

    const inviteStats = `<div class="stats" style="margin-top:16px">
        ${stat('zaproszeń (liczone)', r ? eff(r) : 0)}
        ${stat('dołączyło', r?.joins ?? 0)}
        ${stat('wyszło', r?.left ?? 0)}
        ${stat('bonus', r?.bonus ?? 0)}
        ${stat('puste (nie liczone)', r?.fake ?? 0)}
      </div>`;

    const modStats = `<div class="stats" style="margin-top:16px">
        ${stat('aktywne warny', sum.warns)}
        ${stat('timeouty', sum.timeouts)}
        ${stat('kicki', sum.kicks)}
        ${stat('bany', sum.bans)}
        ${stat('notatki', sum.notes)}
      </div>`;

    const inviteControls = admin
      ? `<section class="card"><h2>Zmiana liczby zaproszeń</h2>${countForm(id, csrf)}</section>
        <section class="card"><h2>Flaga i czyszczenie</h2>
          <div class="actions">
            ${quick(id, csrf, 'flag', '🚩 Oflaguj jako oszusta')}
            ${quick(id, csrf, 'unflag', 'Zdejmij flagę')}
            ${quick(id, csrf, 'reset', 'Wyzeruj liczniki')}
          </div>
          <p class="hint">„Wyzeruj liczniki” ustawia dołączenia, wyjścia, bonus i puste na 0 oraz zdejmuje flagę. Usuwanie wpisu i pełna kontrola: <a href="/invites/user?id=${esc(id)}">Kontrola zaproszeń</a>.</p>
        </section>`
      : '<section class="card"><h2>Zaproszenia</h2><p class="muted">Zmiany liczby zaproszeń: tylko administrator.</p></section>';

    return page(
      `Karta: ${name}`,
      `${CSS}<section class="card"><div class="profile">
          ${user ? `<img class="avatar" src="${esc(user.displayAvatarURL({ size: 128, extension: 'png' }))}" alt="">` : '<div class="avatar"></div>'}
          <div><h2 style="margin:0">${esc(name)}</h2><div><code>${esc(id)}</code></div>
            <div style="margin-top:8px">${status}</div>
            <div class="muted" style="margin-top:6px">${user ? `Konto: ${esc(fmtDate(user.createdTimestamp))}` : ''}${member?.joinedTimestamp ? ` · Dołączył: ${esc(fmtDate(member.joinedTimestamp))}` : ''}</div></div>
          <div style="margin-left:auto;text-align:right"><div style="font-size:28px">${sum.risk.icon}</div><div>Ryzyko: <b>${esc(sum.risk.label)}</b></div></div>
        </div>
        <p style="margin-top:14px">Flaga zaproszeń: ${flagText(r)}</p>
        ${inviteStats}
        ${modStats}
        <div class="actions" style="margin-top:16px">
          <a href="/mod/user?id=${esc(id)}"><button type="button" class="small">🧑‍⚖️ Pełny profil moderacji</button></a>
          <a href="/invites/user?id=${esc(id)}"><button type="button" class="small">🔧 Kontrola zaproszeń</button></a>
          <a href="/card"><button type="button" class="small">← Lista zapraszających</button></a>
        </div>
      </section>
      <section class="card"><h2>🛠️ Moderacja: ${esc(name)}</h2>${actionForm(session, id)}</section>
      <section class="card"><h2>📝 Notatki</h2>${notesSection(session, id)}</section>
      <section class="card"><h2>Historia kar (${sum.cases.length})</h2>${history(session, sum.cases)}</section>
      <section class="card"><h2>Osoby zaproszone przez tę osobę</h2>${invitedTable(id)}</section>
      ${inviteControls}`,
      { session, flash },
    );
  }

  async function get(session, flash, url) {
    return url.pathname === '/card/user' ? renderCard(session, flash, url) : renderList(session, flash, url);
  }

  // ---------- akcje moderacyjne z karty ----------
  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const id = str('id');
    const backTo = (ok, msg) => ({ to: '/card/user', ok, msg, query: { id } });
    if (!ID_RE.test(id)) return backTo(false, 'Podaj poprawne ID użytkownika Discord.');
    const op = str('op');
    const moderator = moderatorOf(session);

    if (op === 'note_add' || op === 'note_del') {
      if (!can(session, 'note')) return backTo(false, 'Twoje konto nie ma uprawnienia do notatek.');
      const r = op === 'note_add' ? mod.addNote(id, str('text'), moderator.name) : mod.delNote(id, str('noteId'));
      if (r.ok) console.log(`[panel] ${session.user} ${op === 'note_add' ? 'dodał' : 'usunął'} notatkę o ${id}`);
      return backTo(r.ok, r.msg);
    }

    if (op === 'revert') {
      const c = mod.getCase(str('case'));
      if (!c) return backTo(false, 'Nie ma takiej sprawy.');
      const need = REVERT_FOR[c.type];
      if (!need || !can(session, need)) return backTo(false, 'Twoje konto nie ma uprawnienia do cofnięcia tej kary.');
      const r = await mod.revertCase(c.id, moderator);
      if (r.ok) console.log(`[panel] ${session.user} cofnął sprawę #${c.id} (${c.type})`);
      return backTo(r.ok, r.msg);
    }

    if (!CASE_TYPES.includes(op)) return backTo(false, 'Nieznana akcja.');
    if (!can(session, op === 'tempban' ? 'ban' : op)) return backTo(false, 'Twoje konto nie ma uprawnienia do tej akcji.');
    if (['kick', 'ban', 'tempban'].includes(op) && form.get('confirm') !== '1') return backTo(false, 'Zaznacz „Potwierdzam” przy kick / ban.');
    let durationMs;
    if (op === 'timeout' || op === 'tempban') {
      durationMs = mod.parseDuration(`${str('amount')}${str('unit')}`);
      if (!durationMs) return backTo(false, 'Podaj poprawny czas (liczba + jednostka).');
    }
    const r = await mod.execute({
      type: op,
      userId: id,
      reason: str('reason'),
      durationMs,
      dm: form.get('dm') === '1',
      deleteDays: parseInt(str('deleteDays'), 10) || 0,
      moderator,
    });
    if (r.ok) console.log(`[panel] ${session.user} wykonał ${op} na ${id}`);
    return backTo(r.ok, r.msg);
  }

  return { get, post };
}

module.exports = { web };
