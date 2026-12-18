// invitecontrol.js: strona panelu „Kontrola zaproszeń” – ręczne dodawanie i odejmowanie zaproszeń
// wybranej osobie, bonus, flagi, zerowanie liczników i usuwanie wpisu. Sam tracker (invites.js)
// dalej liczy dołączenia automatycznie; tutaj poprawiamy to, czego bot nie wyłapał.
const db = require('../core/db.js');

const ID_RE = /^\d{15,22}$/;

function web({ page, esc, fmtDate, ctx, gid }) {
  const store = () => {
    const g = db.guild(gid);
    g.invites ??= { inviters: {}, members: {} };
    g.invites.inviters ??= {};
    g.invites.members ??= {};
    return g.invites;
  };
  const inviters = () => store().inviters;
  const eff = (r) => (r.joins ?? 0) - (r.left ?? 0) + (r.bonus ?? 0);
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;

  const stat = (label, value) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;

  /** Formularz zmiany liczby zaproszeń (działa też, gdy wpisu jeszcze nie ma – utworzy go). */
  function countForm(id, csrf) {
    return `<form method="post" action="/invites/user">${csrf}<input type="hidden" name="id" value="${esc(id)}">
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
        <p class="hint">Bonus to zaproszenia doliczone ręcznie – nie znikają, gdy zaproszona osoba wyjdzie. „Usuń z dołączeń” zabiera zaproszenia z historii (nie schodzi poniżej zera).</p>
        <div style="margin-top:14px"><button>Zastosuj</button></div>
      </form>`;
  }

  function flagForm(id, csrf, op, label, cls = '') {
    return `<form method="post" action="/invites/user">${csrf}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="op" value="${op}"><button${cls ? ` class="${cls}"` : ''}>${label}</button></form>`;
  }

  function deleteForm(id, csrf) {
    return `<form method="post" action="/invites/user">${csrf}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="op" value="delete">
        <label class="check"><input type="checkbox" name="confirm" value="1"> Potwierdzam</label>
        <button class="danger">Usuń wpis</button>
      </form>`;
  }

  function membersTable(id) {
    const rows = Object.entries(store().members)
      .map(([mid, m]) => ({ id: mid, ...m }))
      .filter((m) => m.inviterId === id)
      .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0))
      .slice(0, 100);
    if (!rows.length) return '<p class="muted">Tracker nie przypisał tej osobie jeszcze żadnego dołączenia.</p>';
    return `<div class="scroll"><table><thead><tr><th>Nowy członek</th><th>Kod</th><th>Dołączył</th><th>Status</th></tr></thead><tbody>${rows
      .map(
        (m) => `<tr><td><b>${esc(m.username ?? 'nieznany')}</b><div><code>${esc(m.id)}</code></div></td>
          <td>${m.code ? `<code>${esc(m.code)}</code>` : '—'}</td>
          <td>${esc(fmtDate(m.joinedAt))}</td>
          <td>${m.fake ? 'puste (nie liczone)' : m.left ? `wyszedł ${esc(fmtDate(m.leftAt))}` : 'na serwerze'}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  }

  async function get(session, flash, url) {
    const admin = session.role === 'admin';
    const csrf = csrfOf(session);
    const id = (url?.searchParams.get('id') ?? '').trim();
    const valid = ID_RE.test(id);
    const r = valid ? inviters()[id] : null;

    const picker = `<section class="card"><h2>Kontrola zaproszeń użytkownika</h2>
        <p class="muted">Wybierz osobę, której chcesz dodać albo odjąć zaproszenia, wyzerować liczniki lub usunąć wpis. Nowe dołączenia tracker liczy dalej sam.</p>
        <form method="get" action="/invites/user">
          <div class="grid"><div><label for="cu">ID użytkownika Discord</label>
            <input id="cu" type="text" name="id" inputmode="numeric" pattern="[0-9]{15,22}" value="${esc(id)}" placeholder="np. 123456789012345678" required></div></div>
          <div style="margin-top:14px"><button>Pokaż</button></div>
        </form>
        <p class="hint">ID skopiujesz w Discordzie: tryb dewelopera → PPM na osobę → Kopiuj ID użytkownika. W <a href="/invites">rankingu zaproszeń</a> każda osoba ma przycisk „Kontrola”, a w <a href="/card">kategorii „Karta użytkownika”</a> są zaproszenia i moderacja razem.</p>
      </section>`;

    if (id && !valid) {
      return page('Kontrola zaproszeń', `${picker}<section class="card"><h2>Złe ID</h2><p class="muted">ID użytkownika to same cyfry (15–22 znaki).</p></section>`, { session, flash });
    }

    if (!id) return page('Kontrola zaproszeń', `${picker}`, { session, flash });

    const flagInfo = r?.flagged
      ? `🚩 oflagowana/y ${r.flaggedAt ? esc(fmtDate(r.flaggedAt)) : ''}${r.manual ? ' <span class="muted">(ręcznie)</span>' : ''}${r.reason ? `<div class="muted">${esc(r.reason)}</div>` : ''}`
      : '<span class="muted">brak</span>';

    const stats = `<section class="card"><h2>${esc(r?.username ?? 'nieznany')}</h2>
        <p class="muted">ID: <code>${esc(id)}</code></p>
        <div class="stats">
          ${stat('zaproszeń (liczone)', r ? eff(r) : 0)}
          ${stat('dołączyło', r?.joins ?? 0)}
          ${stat('wyszło', r?.left ?? 0)}
          ${stat('bonus', r?.bonus ?? 0)}
          ${stat('puste (nie liczone)', r?.fake ?? 0)}
        </div>
        <p style="margin-top:14px">Flaga: ${flagInfo}</p>
        ${r ? '' : '<p class="muted">Ta osoba nie ma jeszcze wpisu w trackerze – pierwsza zmiana poniżej go utworzy.</p>'}
      </section>`;

    const controls = admin
      ? `<section class="card"><h2>Zmiana liczby zaproszeń</h2>${countForm(id, csrf)}</section>
        <section class="card"><h2>Flaga i czyszczenie</h2>
          <div class="actions">
            ${flagForm(id, csrf, 'flag', '🚩 Oflaguj jako oszusta')}
            ${flagForm(id, csrf, 'unflag', 'Zdejmij flagę')}
            ${flagForm(id, csrf, 'reset', 'Wyzeruj liczniki')}
          </div>
          <p class="hint">„Wyzeruj liczniki” ustawia dołączenia, wyjścia, bonus i puste na 0 oraz zdejmuje flagę. Poniżej usuwa cały wpis.</p>
          <div class="actions" style="margin-top:14px">${deleteForm(id, csrf)}</div>
        </section>`
      : '<p class="muted">Zmiany zaproszeń: tylko administrator.</p>';

    return page(
      'Kontrola zaproszeń',
      `${picker}${stats}
      <section class="card"><h2>Osoby zaproszone przez tę osobę</h2>${membersTable(id)}</section>
      ${controls}`,
      { session, flash },
    );
  }

  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const id = str('id');
    // akcje zrobione w karcie użytkownika (/card/user) wracają do karty, nie do /invites/user
    const backPath = form.get('back') === '/card/user' ? '/card/user' : '/invites/user';
    const backTo = (ok, msg) => ({ to: backPath, ok, msg, query: { id } });
    if (session.role !== 'admin') return backTo(false, 'Ta akcja wymaga konta administratora.');
    if (!ID_RE.test(id)) return backTo(false, 'Podaj poprawne ID użytkownika Discord.');

    const op = str('op');
    const n = Number(str('amount'));
    const reason = str('reason').slice(0, 100);
    const list = inviters();

    if (op === 'delete') {
      if (form.get('confirm') !== '1') return backTo(false, 'Zaznacz „Potwierdzam”, aby usunąć wpis.');
      const r = list[id];
      if (!r) return backTo(false, 'Ten użytkownik nie ma wpisu w trackerze.');
      const name = r.username ?? id;
      delete list[id];
      db.save();
      console.log(`[panel] ${session.user} usunął wpis zaproszeń ${name} (${id})`);
      return backTo(true, `Usunięto wpis zaproszeń: ${name}.`);
    }

    let r = list[id];
    if (!r) {
      const name = await ctx.resolveUsername(id).catch(() => null);
      r = list[id] = { username: name, joins: 0, left: 0, bonus: 0, fake: 0, flagged: false, flaggedAt: null };
    }

    if (op === 'flag') {
      Object.assign(r, { flagged: true, flaggedAt: Date.now(), manual: true, reason: reason || r.reason || null });
      db.save();
      console.log(`[panel] ${session.user} oflagował ${r.username ?? id} (zaproszenia)`);
      return backTo(true, `Oflagowano ${r.username ?? id} (próbuje oszukać system).`);
    }
    if (op === 'unflag') {
      Object.assign(r, { flagged: false, flaggedAt: null, manual: false, reason: null });
      db.save();
      console.log(`[panel] ${session.user} zdjął flagę z ${r.username ?? id} (zaproszenia)`);
      return backTo(true, 'Flaga zdjęta.');
    }
    if (op === 'reset') {
      Object.assign(r, { joins: 0, left: 0, bonus: 0, fake: 0, flagged: false, flaggedAt: null, manual: false, reason: null });
      db.save();
      console.log(`[panel] ${session.user} wyzerował zaproszenia ${r.username ?? id}`);
      return backTo(true, 'Liczniki zaproszeń wyzerowane.');
    }

    if (!['bonus_add', 'bonus_take', 'joins_take', 'fake_add', 'fake_clear'].includes(op)) return backTo(false, 'Nieznana akcja.');
    if (op !== 'fake_clear' && (!Number.isInteger(n) || n < 1 || n > 1000)) return backTo(false, 'Ilość: liczba całkowita 1–1000.');

    const who = r.username ?? id;
    if (reason) r.reason = reason;
    if (op === 'bonus_add') {
      r.bonus = (r.bonus ?? 0) + n;
      db.save();
      console.log(`[panel] ${session.user} dodał ${n} zaproszeń (bonus) dla ${who}`);
      return backTo(true, `Dodano ${n} zaproszeń. Liczone teraz: ${eff(r)}.`);
    }
    if (op === 'bonus_take') {
      const had = r.bonus ?? 0;
      r.bonus = Math.max(0, had - n);
      db.save();
      console.log(`[panel] ${session.user} odjął ${had - r.bonus} z bonusu ${who}`);
      return backTo(true, had ? `Odjęto ${had - r.bonus} z bonusu. Liczone teraz: ${eff(r)}.` : 'Ta osoba nie ma bonusu do odjęcia.');
    }
    if (op === 'joins_take') {
      const removed = Math.min(n, Math.max(0, r.joins ?? 0));
      r.joins = (r.joins ?? 0) - removed;
      db.save();
      console.log(`[panel] ${session.user} odjął ${removed} dołączeń ${who}`);
      return backTo(true, removed ? `Usunięto ${removed} zaproszeń z dołączeń. Liczone teraz: ${eff(r)}.` : 'Nie ma dołączeń do odjęcia – użyj „Odejmij z bonusu”.');
    }
    if (op === 'fake_add') {
      r.fake = (r.fake ?? 0) + n;
      db.save();
      console.log(`[panel] ${session.user} dodał ${n} pustych zaproszeń ${who}`);
      return backTo(true, `Dodano ${n} pustych zaproszeń (razem: ${r.fake}).`);
    }
    r.fake = 0;
    db.save();
    console.log(`[panel] ${session.user} wyzerował puste zaproszenia ${who}`);
    return backTo(true, 'Licznik pustych zaproszeń wyzerowany.');
  }

  return { get, post };
}

module.exports = { web };
