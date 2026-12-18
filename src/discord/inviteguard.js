// inviteguard.js: strona panelu „Ochrona zaproszeń” – ustawienia anty-fake i lista podejrzanych zapraszających.
const db = require('../core/db.js');

function web({ page, esc, options, fmtDate, ctx, gid }) {
  const DEFAULTS = { fakeMinutes: 30, fakeFlagAt: 3, fakeAlerts: true };
  const cfg = () => (db.settings(gid).invites ??= {});
  const inviters = () => db.guild(gid).invites?.inviters ?? {};
  const eff = (r) => (r.joins ?? 0) - (r.left ?? 0) + (r.bonus ?? 0);
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;

  async function get(session, flash) {
    const csrf = csrfOf(session);
    const admin = session.role === 'admin';
    const c = cfg();
    const channels = await ctx.listChannels().catch(() => []);
    const rows = Object.entries(inviters())
      .map(([id, r]) => ({ id, ...r }))
      .filter((r) => (r.fake ?? 0) > 0 || r.flagged)
      .sort((a, b) => Number(!!b.flagged) - Number(!!a.flagged) || (b.fake ?? 0) - (a.fake ?? 0));
    const body = rows.length
      ? rows
          .map(
            (r) => `<tr>
              <td><b>${esc(r.username ?? 'nieznany')}</b><div><code>${esc(r.id)}</code></div></td>
              <td>${eff(r)}</td><td>${r.joins ?? 0}</td><td>${r.left ?? 0}</td><td><b>${r.fake ?? 0}</b></td>
              <td>${r.flagged ? `🚩 <span class="muted">${esc(fmtDate(r.flaggedAt))}</span>${r.manual ? ' <span class="muted">(ręcznie)</span>' : ''}${r.reason ? `<div class="muted">${esc(r.reason)}</div>` : ''}` : '<span class="muted">—</span>'}</td>
              <td>${admin ? `<div class="actions"><a href="/invites/user?id=${esc(r.id)}"><button type="button" class="small">Kontrola</button></a><form method="post" action="/inviteguard/clear">${csrf}<input type="hidden" name="userId" value="${esc(r.id)}"><button class="small">Zdejmij flagę i wyzeruj puste</button></form></div>` : ''}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="7" class="muted">Nikt jeszcze nie ma pustych zaproszeń.</td></tr>';
    return page(
      'Ochrona zaproszeń',
      `<section class="card"><h2>Ochrona przed pustymi zaproszeniami</h2>
        <p class="muted">Jeśli ktoś wejdzie na serwer i wyjdzie szybciej niż po ustawionym czasie, zaproszenie <b>nie jest liczone</b>, a zapraszający dostaje licznik „pustych”. Po osiągnięciu progu dostaje flagę „próbuje oszukać system”.</p>
        <form method="post" action="/inviteguard/save">${csrf}
          <div class="grid">
            <div><label for="fm">Puste = wyszedł w ciągu (minuty)</label><input id="fm" type="number" name="fakeMinutes" min="0" max="1440" value="${esc(c.fakeMinutes ?? DEFAULTS.fakeMinutes)}"${admin ? '' : ' disabled'}><span class="hint">0 = wyłączone.</span></div>
            <div><label for="ff">Flaga po ilu pustych</label><input id="ff" type="number" name="fakeFlagAt" min="0" max="1000" value="${esc(c.fakeFlagAt ?? DEFAULTS.fakeFlagAt)}"${admin ? '' : ' disabled'}><span class="hint">0 = nie flaguj.</span></div>
            <div><label for="fc">Kanał alertów</label><select id="fc" name="alertChannelId"${admin ? '' : ' disabled'}>${options(channels, c.alertChannelId ?? '', 'ten sam co powiadomienia o dołączeniach', '#')}</select></div>
          </div>
          <label class="check"><input type="checkbox" name="fakeAlerts" value="1"${(c.fakeAlerts ?? DEFAULTS.fakeAlerts) ? ' checked' : ''}${admin ? '' : ' disabled'}> Wysyłaj alerty o pustych zaproszeniach na Discordzie</label>
          ${admin ? '<div style="margin-top:16px"><button>Zapisz</button></div>' : '<p class="muted">Zmiany ustawień: tylko administrator.</p>'}
        </form></section>
      ${admin ? `<section class="card"><h2>Dodaj osobę ręcznie</h2>
        <p class="muted">Dla kogoś, kto robił puste zaproszenia, a bot tego nie wyłapał (np. przed wgraniem ochrony). Dostaje flagę „próbuje oszukać system”.</p>
        <form method="post" action="/inviteguard/add">${csrf}
          <div class="grid">
            <div><label for="au">ID użytkownika (zapraszającego)</label><input id="au" type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}" required></div>
            <div><label for="an">Ile pustych zaproszeń</label><input id="an" type="number" name="count" min="1" max="1000" value="1" required></div>
            <div><label for="ar">Powód / notatka (opcjonalnie)</label><input id="ar" type="text" name="reason" maxlength="100"></div>
          </div>
          <label class="check"><input type="checkbox" name="subtract" value="1" checked> Odejmij te zaproszenia od liczonych (maks. tyle, ile ma dołączeń)</label>
          <div style="margin-top:16px"><button>Dodaj i oflaguj</button></div>
        </form></section>` : ''}
      <section class="card"><h2>Kontrola zaproszeń użytkownika</h2>
        <p class="muted">Dodawanie i odejmowanie zaproszeń, bonus, flagi, zerowanie i usuwanie wpisu dla wybranej osoby: <a href="/invites/user"><b>Kontrola zaproszeń</b></a>. Przy każdym podejrzanym poniżej jest też przycisk „Kontrola”.</p></section>
      <section class="card"><h2>Podejrzani zapraszający</h2>
        <div class="scroll"><table><thead><tr><th>Zapraszający</th><th>Zaproszeń (liczone)</th><th>Dołączyło</th><th>Wyszło</th><th>Puste</th><th>Flaga</th><th></th></tr></thead><tbody>${body}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const bad = (msg) => ({ to: '/inviteguard', ok: false, msg });
    const ok = (msg) => ({ to: '/inviteguard', ok: true, msg });
    if (session.role !== 'admin') return bad('Ta akcja wymaga konta administratora.');
    if (path === '/inviteguard/save') {
      const minutes = Number(str('fakeMinutes'));
      const flagAt = Number(str('fakeFlagAt'));
      if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) return bad('Minuty: liczba całkowita 0–1440.');
      if (!Number.isInteger(flagAt) || flagAt < 0 || flagAt > 1000) return bad('Próg flagi: liczba całkowita 0–1000.');
      const alertChannelId = str('alertChannelId') || null;
      if (alertChannelId) {
        const channels = await ctx.listChannels().catch(() => []);
        if (!channels.some((c) => c.id === alertChannelId)) return bad('Nie ma takiego kanału.');
      }
      Object.assign(cfg(), { fakeMinutes: minutes, fakeFlagAt: flagAt, alertChannelId, fakeAlerts: form.get('fakeAlerts') === '1' });
      db.save();
      return ok('Zapisano ustawienia ochrony zaproszeń.');
    }
    if (path === '/inviteguard/add') {
      const id = str('userId');
      const n = Number(str('count'));
      const reason = str('reason').slice(0, 100);
      if (!/^\d{15,22}$/.test(id)) return bad('Podaj poprawne ID użytkownika Discord.');
      if (!Number.isInteger(n) || n < 1 || n > 1000) return bad('Liczba pustych zaproszeń: 1–1000.');
      const st = (db.guild(gid).invites ??= { inviters: {}, members: {} });
      st.inviters ??= {};
      let r = st.inviters[id];
      if (!r) {
        const name = await ctx.resolveUsername(id).catch(() => null);
        r = st.inviters[id] = { username: name, joins: 0, left: 0, bonus: 0, fake: 0, flagged: false, flaggedAt: null };
      }
      let removed = 0;
      if (form.get('subtract') === '1') {
        removed = Math.min(n, Math.max(0, r.joins ?? 0));
        r.joins = (r.joins ?? 0) - removed;
      }
      Object.assign(r, { fake: (r.fake ?? 0) + n, flagged: true, flaggedAt: Date.now(), manual: true, reason: reason || null });
      db.save();
      console.log(`[panel] ${session.user} ręcznie oflagował ${r.username ?? id} (+${n} pustych, odjęto ${removed})`);
      return ok(`Dodano: ${r.username ?? id} (+${n} pustych${removed ? `, odjęto ${removed} liczonych zaproszeń` : ''}).`);
    }
    if (path === '/inviteguard/clear') {
      const r = inviters()[str('userId')];
      if (!r) return bad('Nie znaleziono zapraszającego.');
      Object.assign(r, { flagged: false, flaggedAt: null, fake: 0, manual: false, reason: null });
      db.save();
      console.log(`[panel] ${session.user} zdjął flagę z ${r.username ?? str('userId')}`);
      return ok('Flaga zdjęta, licznik pustych wyzerowany.');
    }
    return null;
  }

  return { get, post };
}

module.exports = { web };
