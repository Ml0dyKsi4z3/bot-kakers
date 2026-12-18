// winners.js: strona „Wygrani” (Do wysłania / Wysłane skrzynki, cofanie wygranych) oraz „Testy bota”.
const crypto = require('node:crypto');
const db = require('../core/db.js');
const { isTradeLink } = require('../core/trade.js');
const { roll } = require('./claim.js');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

let client = null;
let guildId = null;
const ID_RE = /^\d{15,22}$/;
const getGuild = () => client?.guilds.cache.get(guildId) ?? null;
const short = (err) => String(err?.message ?? err).slice(0, 70);

function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
}

// ---------- wiadomości do graczy ----------
const tradeRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('crate:trade').setLabel('Podaj trade link').setEmoji('🔗').setStyle(ButtonStyle.Success),
  );

/** DM z prośbą o trade link (taki sam jak po wygranej; test = z dopiskiem TEST). Zwraca 'sent' | 'failed'. */
async function sendTradeDm(user, test = false) {
  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(test ? '🧪 [TEST] 🎁 Wygrałeś skrzynkę!' : '🎁 Wygrałeś skrzynkę!')
    .setDescription(
      `Wygrałeś skrzynkę na serwerze **${getGuild()?.name ?? 'Discord'}**. Żeby odebrać nagrodę, podaj swój **Steam trade link**.\n\n` +
        '1. Kliknij przycisk poniżej.\n' +
        '2. Wklej link w okienku. Znajdziesz go na Steam: Ekwipunek → Oferty wymiany → „Kto może wysyłać mi oferty wymiany?” → Trade URL.\n\n' +
        'Link posłuży **tylko** do wysłania Ci nagrody. Nigdy nie podawaj nikomu hasła do Steam ani kodów Steam Guard – bot ich nie potrzebuje.' +
        (test ? '\n\n🧪 To jest wiadomość testowa wysłana z panelu admina.' : ''),
    )
    .setFooter({ text: 'Wiadomość automatyczna od bota serwera.' });
  try {
    await user.send({ embeds: [embed], components: [tradeRow()] });
    return 'sent';
  } catch {
    return 'failed';
  }
}

/** DM „skrzynka została wysłana”. */
async function sendSentDm(user, test = false) {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(test ? '🧪 [TEST] 📦 Twoja skrzynka została wysłana!' : '📦 Twoja skrzynka została wysłana!')
    .setDescription(
      `Skrzynka z serwera **${getGuild()?.name ?? 'Discord'}** została wysłana. Sprawdź ofertę wymiany na Steam i ją zaakceptuj.\n` +
        'Jeśli nic nie widzisz, napisz do administracji.' +
        (test ? '\n\n🧪 To jest wiadomość testowa wysłana z panelu admina.' : ''),
    );
  try {
    await user.send({ embeds: [embed] });
    return 'sent';
  } catch {
    return 'failed';
  }
}

async function fetchUser(id) {
  return client.users.fetch(id).catch(() => null);
}

async function sendLogEmbed(embed) {
  const { logChannelId } = db.settings(guildId);
  if (!logChannelId) throw new Error('Kanał logów nie jest ustawiony.');
  const channel = await client.channels.fetch(logChannelId);
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function setRole(userId, add) {
  const { rewardRoleId } = db.settings(guildId);
  if (!rewardRoleId) throw new Error('Rola nagrody nie jest ustawiona.');
  const member = await getGuild().members.fetch(userId);
  if (add) await member.roles.add(rewardRoleId, 'Test z panelu');
  else await member.roles.remove(rewardRoleId, 'Cofnięcie wygranej / test z panelu');
}

/** Cofa wygraną: zeruje skrzynki i wygrane, opcjonalnie zwraca pulę/próbę i zdejmuje rolę. */
async function revokeWin(id, { returnPool, restoreAttempt, removeRole, wipe }) {
  const users = db.guild(guildId).users;
  const u = users[id];
  if (!u) return false;
  const prevWins = Math.max(0, u.wins ?? 0);
  const s = db.settings(guildId);
  if (returnPool && prevWins) s.poolGiven = Math.max(0, (Number.isInteger(s.poolGiven) ? s.poolGiven : 0) - prevWins);
  if (wipe) delete users[id];
  else {
    if (restoreAttempt && prevWins) u.attempts = Math.max(0, (u.attempts ?? 0) - prevWins);
    Object.assign(u, { wins: 0, crates: 0, lastWinAt: null, tradeLink: null, tradeLinkAt: null });
    delete u.crateSent;
    delete u.crateSentAt;
    delete u.crateSentBy;
    delete u.testWin;
  }
  db.save();
  if (removeRole && s.rewardRoleId) await setRole(id, false).catch(() => {});
  return true;
}

// ---------- strony ----------
function web({ page, esc, options, fmtDate, ctx, gid }) {
  guildId ??= gid;
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const isWinner = (u) => (u.wins ?? 0) > 0 || (u.crates ?? 0) > 0;
  const toTab = (tab) => (tab === 'sent' ? '/winners/sent' : '/winners');

  function winnersLists() {
    const all = Object.entries(db.guild(guildId).users)
      .map(([id, u]) => ({ id, ...u }))
      .filter(isWinner);
    return {
      pending: all.filter((u) => !u.crateSent).sort((a, b) => (a.lastWinAt ?? 0) - (b.lastWinAt ?? 0)),
      sent: all.filter((u) => u.crateSent).sort((a, b) => (b.crateSentAt ?? 0) - (a.crateSentAt ?? 0)),
    };
  }

  function renderWinners(session, flash, url, tab) {
    const csrf = csrfOf(session);
    const admin = session.role === 'admin';
    const selectAll = url.searchParams.get('all') === '1';
    const { pending, sent } = winnersLists();
    const rows = tab === 'sent' ? sent : pending;
    const tabLink = (t, label, n) =>
      `<a href="${toTab(t)}"><button type="button" class="small"${t === tab ? ' style="outline:2px solid var(--accent)"' : ''}>${label} (${n})</button></a>`;
    const body = rows.length
      ? rows
          .map((u) => {
            const link = isTradeLink(u.tradeLink)
              ? `<a href="/winners/open?id=${esc(u.id)}&amp;t=${esc(session.csrf)}" target="_blank" rel="noreferrer noopener">Otwórz ofertę wymiany</a><div><code class="break">${esc(u.tradeLink)}</code></div>`
              : '<span class="muted">czeka na trade link</span>';
            return `<tr>
              <td><input type="checkbox" form="winbulk" name="ids" value="${esc(u.id)}"${selectAll ? ' checked' : ''}></td>
              <td><b>${esc(u.username ?? 'nieznany')}</b>${u.testWin ? ' <span class="muted">🧪 test</span>' : ''}<div><code>${esc(u.id)}</code></div></td>
              <td>${u.crates ?? 0}</td><td>${esc(fmtDate(u.lastWinAt))}</td><td>${link}</td>
              ${tab === 'sent' ? `<td>${esc(fmtDate(u.crateSentAt))}<div class="muted">${esc(u.crateSentBy ?? '')}</div></td>` : ''}
              <td><div class="actions">
                <form method="post" action="/winners/mark">${csrf}<input type="hidden" name="userId" value="${esc(u.id)}"><input type="hidden" name="tab" value="${tab}">
                  <input type="hidden" name="state" value="${tab === 'sent' ? 'pending' : 'sent'}"><button class="small">${tab === 'sent' ? '↩ Do wysłania' : '✅ Wysłano'}</button></form>
                <form method="post" action="/winners/dm">${csrf}<input type="hidden" name="userId" value="${esc(u.id)}"><input type="hidden" name="tab" value="${tab}"><button class="small" title="Wyślij DM z prośbą o trade link">📩 DM</button></form>
              </div></td></tr>`;
          })
          .join('')
      : `<tr><td colspan="${tab === 'sent' ? 7 : 6}" class="muted">${tab === 'sent' ? 'Nikt jeszcze nie ma oznaczonej wysłanej skrzynki.' : 'Nikt nie czeka na skrzynkę.'}</td></tr>`;
    const adminOps = admin
      ? `<button class="small danger" name="op" value="revoke_selected" title="Zeruje skrzynki i wygrane zaznaczonych">↩ Cofnij wygraną (błąd)</button>
         <button class="small danger" name="op" value="wipe_selected" title="Usuwa gracza z bazy – może losować od nowa">🗑 Usuń z bazy</button>`
      : '';
    const adminOpts = admin
      ? `<div class="actions" style="margin-bottom:10px">
           <label class="check" style="margin:0"><input type="checkbox" name="returnPool" value="1" checked> zwróć skrzynkę do puli</label>
           <label class="check" style="margin:0"><input type="checkbox" name="restoreAttempt" value="1"> przywróć próbę graczowi</label>
           <label class="check" style="margin:0"><input type="checkbox" name="removeRole" value="1"> zdejmij rolę nagrody</label>
           <label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> Potwierdzam (cofanie / usuwanie)</label>
         </div>`
      : '';
    return page(
      tab === 'sent' ? 'Wysłane skrzynki' : 'Do wysłania',
      `<section class="card"><h2>Wygrani</h2>
        <div class="actions" style="margin-bottom:12px">${tabLink('pending', '📬 Do wysłania', pending.length)}${tabLink('sent', '✅ Wysłane skrzynki', sent.length)}
          <a href="${toTab(tab)}"><button type="button" class="small">🔄 Odśwież</button></a></div>
        <form id="winbulk" method="post" action="/winners/bulk">${csrf}<input type="hidden" name="tab" value="${tab}">
          <div class="actions" style="margin-bottom:10px">
            <a href="${toTab(tab)}?all=1"><button type="button" class="small">Zaznacz wszystko</button></a>
            <a href="${toTab(tab)}"><button type="button" class="small">Odznacz</button></a>
            ${tab === 'sent' ? '<button class="small" name="op" value="mark_pending">↩ Przenieś do „Do wysłania”</button>' : '<button class="small" name="op" value="mark_sent">✅ Oznacz jako wysłane</button>'}
            <button class="small" name="op" value="dm_selected">📩 DM z prośbą o trade link</button>
            ${adminOps}
          </div>
          <div class="actions" style="margin-bottom:10px"><label class="check" style="margin:0"><input type="checkbox" name="notify" value="1"> przy „Oznacz jako wysłane” wyślij graczowi DM „skrzynka wysłana”</label></div>
          ${adminOpts}
        </form>
        <div class="scroll"><table><thead><tr><th></th><th>Gracz</th><th>Skrzynki</th><th>Ostatnia wygrana</th><th>Trade link</th>${tab === 'sent' ? '<th>Wysłano</th>' : ''}<th></th></tr></thead><tbody>${body}</tbody></table></div>
        <p class="muted">Pomyłka w losowaniu? Zaznacz osoby i użyj „Cofnij wygraną”: zeruje im skrzynki, trade link i oznaczenia. „Usuń z bazy” kasuje cały wpis gracza (może losować od nowa).</p>
      </section>`,
      { session, flash },
    );
  }

  async function diagnostics() {
    const rows = [];
    const add = (level, label, detail = '') => rows.push({ level, label, detail });
    const guild = getGuild();
    if (!guild) {
      add('bad', 'Bot na serwerze', 'Bota nie ma na serwerze o podanym GUILD_ID.');
      return rows;
    }
    add('ok', 'Bot na serwerze', guild.name);
    const me = guild.members.me ?? (await guild.members.fetchMe());
    const s = db.settings(guildId);
    const needChan = ['ViewChannel', 'SendMessages', 'EmbedLinks'];
    const chanCheck = async (id, label) => {
      const ch = await guild.channels.fetch(id).catch(() => null);
      if (!ch) return add('bad', label, 'Nie znaleziono kanału (usunięty?).');
      const missing = needChan.filter((p) => !ch.permissionsFor(me)?.has(p));
      add(missing.length ? 'bad' : 'ok', label, missing.length ? `#${ch.name}: brak ${missing.join(', ')}` : `#${ch.name}`);
    };
    if (s.logChannelId) await chanCheck(s.logChannelId, 'Kanał logów');
    else add('warn', 'Kanał logów', 'Nie ustawiony (opcjonalne).');
    if (s.panelMessage) {
      const msg = await client.channels
        .fetch(s.panelMessage.channelId)
        .then((c) => c.messages.fetch(s.panelMessage.messageId))
        .catch(() => null);
      add(msg ? 'ok' : 'bad', 'Embed ze skrzynkami na kanale', msg ? 'wiadomość istnieje' : 'Wiadomość nie istnieje – wyślij embed ponownie.');
    } else add('warn', 'Embed ze skrzynkami na kanale', 'Jeszcze nie wysłany.');
    if (s.rewardRoleId) {
      const role = guild.roles.cache.get(s.rewardRoleId) ?? (await guild.roles.fetch(s.rewardRoleId).catch(() => null));
      if (!role) add('bad', 'Rola nagrody', 'Nie znaleziono roli.');
      else {
        const can = me.permissions.has('ManageRoles') && me.roles.highest.comparePositionTo(role) > 0;
        add(can ? 'ok' : 'bad', 'Rola nagrody', can ? `@${role.name} – bot może ją nadawać` : `@${role.name}: bot potrzebuje „Zarządzanie rolami” i roli wyżej niż ta.`);
      }
    } else add('warn', 'Rola nagrody', 'Nie ustawiona (opcjonalne).');
    add(me.permissions.has('ManageGuild') ? 'ok' : 'warn', 'Uprawnienie „Zarządzanie serwerem”', me.permissions.has('ManageGuild') ? 'jest (Invite Tracker zadziała)' : 'brak – Invite Tracker nie zobaczy zaproszeń.');
    add(s.enabled ? 'ok' : 'warn', 'Skrzynki', s.enabled ? 'włączone' : 'WYŁĄCZONE w ustawieniach');
    add('ok', 'DM po wygranej', s.tradeLinkDm ? 'włączone' : 'wyłączone w ustawieniach');
    const pool = db.pool(guildId);
    add(pool.empty ? 'warn' : 'ok', 'Pula skrzynek', pool.limited ? `zostało ${pool.remaining} z ${pool.limit}` : 'bez limitu');
    return rows;
  }

  async function renderTests(session, flash) {
    const csrf = csrfOf(session);
    const channels = await ctx.listChannels().catch(() => []);
    const diag = await diagnostics().catch((err) => [{ level: 'bad', label: 'Diagnostyka', detail: short(err) }]);
    const icon = { ok: '✅', warn: '⚠️', bad: '❌' };
    const uidInput = '<input type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}" placeholder="ID użytkownika Discord" required>';
    return page(
      'Testy bota',
      `<section class="card"><h2>Diagnostyka</h2>
        <div class="scroll"><table><tbody>${diag.map((r) => `<tr><td>${icon[r.level]}</td><td><b>${esc(r.label)}</b></td><td class="muted">${esc(r.detail)}</td></tr>`).join('')}</tbody></table></div>
        <p class="muted">Sprawdza się przy każdym otwarciu tej strony – odśwież ją po zmianie uprawnień.</p></section>
      <section class="card"><h2>Wiadomości prywatne (DM)</h2>
        <p class="muted">Użyj swojego ID (Discord → Ustawienia → Zaawansowane → Tryb dewelopera → prawy klik na siebie → Kopiuj ID użytkownika). Gracz musi mieć otwarte DM od członków serwera.</p>
        <form method="post" action="/tests/dm">${csrf}<div class="row">
          <div><label>ID użytkownika</label>${uidInput}</div>
          <div><label>Rodzaj wiadomości</label><select name="kind"><option value="trade">Prośba o trade link (jak po wygranej)</option><option value="sent">„Skrzynka została wysłana”</option></select></div>
          <div><button>Wyślij test DM</button></div></div></form></section>
      <section class="card"><h2>Log, kanał i embed</h2>
        <form method="post" action="/tests/log" style="margin-bottom:14px">${csrf}<button>📝 Wyślij testowy wpis na kanał logów</button></form>
        <form method="post" action="/tests/refresh" style="margin-bottom:14px">${csrf}<button>🔄 Odśwież embed ze skrzynkami na kanale</button></form>
        <form method="post" action="/tests/message">${csrf}<div class="row">
          <div><label>Kanał</label><select name="channelId" required>${options(channels, '', '— wybierz kanał —', '#')}</select></div>
          <div><button>Wyślij testową wiadomość (zniknie po 15 s)</button></div></div></form></section>
      <section class="card"><h2>Rola nagrody</h2>
        <form method="post" action="/tests/role">${csrf}<div class="row">
          <div><label>ID użytkownika</label>${uidInput}</div>
          <div><label>Akcja</label><select name="action"><option value="add">Nadaj rolę</option><option value="remove">Zdejmij rolę</option></select></div>
          <div><button>Wykonaj</button></div></div></form></section>
      <section class="card"><h2>Losowanie</h2>
        <form method="post" action="/tests/roll" style="margin-bottom:18px">${csrf}<div class="row">
          <div><label>Symulacja losowań (nic nie zapisuje)</label><select name="n"><option value="1000">1 000 losowań</option><option value="10000" selected>10 000 losowań</option><option value="100000">100 000 losowań</option></select></div>
          <div><button>Symuluj</button></div></div></form>
        <h2 style="margin-top:8px">Pełna symulacja wygranej</h2>
        <p class="muted">Tworzy PRAWDZIWĄ wygraną wskazanej osobie: skrzynka +1, pula +1, DM z prośbą o trade link, rola nagrody i wpis w logu. Wpis ma znaczek 🧪 test. Cofniesz go w Wygrani → „Cofnij wygraną”.</p>
        <form method="post" action="/tests/simulate">${csrf}<div class="row">
          <div><label>ID użytkownika</label>${uidInput}</div>
          <div><label class="check"><input type="checkbox" name="confirm" value="1" required> Rozumiem, że to zapisze prawdziwy wpis</label></div>
          <div><button class="danger">Symuluj wygraną</button></div></div></form></section>
      <p class="muted">Nie obejmuje: giveaway/giftcardów i Invite Trackera (mają własne moduły).</p>`,
      { session, flash },
    );
  }

  async function get(path, url, session, flash) {
    if (path === '/winners') return renderWinners(session, flash, url, 'pending');
    if (path === '/winners/sent') return renderWinners(session, flash, url, 'sent');
    if (path === '/tests') return renderTests(session, flash);
    return null;
  }

  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const admin = session.role === 'admin';
    const tab = str('tab');
    const home = toTab(tab);
    const bad = (msg, to = home) => ({ to, ok: false, msg });
    const ok = (msg, to = home) => ({ to, ok: true, msg });
    const users = () => db.guild(guildId).users;

    if (path.startsWith('/tests/') && !admin) return bad('Testy są tylko dla administratora.', '/');

    switch (path) {
      case '/winners/mark': {
        const u = users()[str('userId')];
        if (!u) return bad('Nie znaleziono gracza.');
        if (str('state') === 'sent') Object.assign(u, { crateSent: true, crateSentAt: Date.now(), crateSentBy: session.user });
        else {
          delete u.crateSent;
          delete u.crateSentAt;
          delete u.crateSentBy;
        }
        db.save();
        console.log(`[panel] ${session.user}: ${u.username ?? str('userId')} → ${str('state') === 'sent' ? 'skrzynka wysłana' : 'do wysłania'}`);
        return ok(str('state') === 'sent' ? 'Oznaczono jako wysłane.' : 'Przeniesiono do „Do wysłania”.');
      }
      case '/winners/dm': {
        const user = await fetchUser(str('userId'));
        if (!user) return bad('Nie znaleziono użytkownika na Discordzie.');
        return (await sendTradeDm(user)) === 'sent' ? ok('DM z prośbą o trade link wysłane.') : bad('Nie udało się wysłać DM (gracz ma zablokowane wiadomości?).');
      }
      case '/winners/bulk': {
        const op = str('op');
        const ids = [...new Set(form.getAll('ids'))].filter((id) => users()[id]);
        if (!ids.length) return bad('Nic nie zaznaczono.');
        if (op === 'mark_sent' || op === 'mark_pending') {
          let notified = 0;
          for (const id of ids) {
            const u = users()[id];
            if (op === 'mark_sent') {
              Object.assign(u, { crateSent: true, crateSentAt: Date.now(), crateSentBy: session.user });
              if (form.get('notify') === '1') {
                const user = await fetchUser(id);
                if (user && (await sendSentDm(user)) === 'sent') notified++;
              }
            } else {
              delete u.crateSent;
              delete u.crateSentAt;
              delete u.crateSentBy;
            }
          }
          db.save();
          return ok(op === 'mark_sent' ? `Oznaczono jako wysłane: ${ids.length}${form.get('notify') === '1' ? `, DM wysłane: ${notified}` : ''}.` : `Przeniesiono do „Do wysłania”: ${ids.length}.`);
        }
        if (op === 'dm_selected') {
          let sent = 0;
          for (const id of ids) {
            const user = await fetchUser(id);
            if (user && (await sendTradeDm(user)) === 'sent') sent++;
          }
          return ok(`DM wysłane: ${sent} z ${ids.length}.`);
        }
        if (op === 'revoke_selected' || op === 'wipe_selected') {
          if (!admin) return bad('Cofanie i usuwanie wygranych wymaga konta administratora.');
          if (form.get('confirm') !== '1') return bad('Zaznacz „Potwierdzam”, żeby cofnąć lub usunąć.');
          const opts = { returnPool: form.get('returnPool') === '1', restoreAttempt: form.get('restoreAttempt') === '1', removeRole: form.get('removeRole') === '1', wipe: op === 'wipe_selected' };
          let n = 0;
          for (const id of ids) if (await revokeWin(id, opts)) n++;
          if (opts.returnPool) ctx.refreshPublic().catch(() => {});
          console.log(`[panel] ${session.user}: ${op} dla ${n} graczy`);
          return ok(`${op === 'wipe_selected' ? 'Usunięto z bazy' : 'Cofnięto wygraną'}: ${n}.`);
        }
        return bad('Nieznana akcja.');
      }
      case '/tests/dm': {
        const id = str('userId');
        if (!ID_RE.test(id)) return bad('Podaj poprawne ID użytkownika.', '/tests');
        const user = await fetchUser(id);
        if (!user) return bad('Nie znaleziono użytkownika.', '/tests');
        const r = str('kind') === 'sent' ? await sendSentDm(user, true) : await sendTradeDm(user, true);
        return r === 'sent' ? ok(`Test DM wysłany do ${user.username}.`, '/tests') : bad('Nie udało się wysłać DM (zablokowane wiadomości prywatne?).', '/tests');
      }
      case '/tests/log': {
        try {
          await sendLogEmbed(new EmbedBuilder().setColor(0xfee75c).setTitle('🧪 Test logów').setDescription(`Testowy wpis z panelu (${session.user}).`).setTimestamp());
        } catch (err) {
          return bad(`Log nie działa: ${short(err)}`, '/tests');
        }
        return ok('Testowy wpis wysłany na kanał logów.', '/tests');
      }
      case '/tests/refresh': {
        try {
          await ctx.refreshPublic();
        } catch (err) {
          return bad(`Nie udało się odświeżyć embeda: ${short(err)}`, '/tests');
        }
        return ok('Embed ze skrzynkami odświeżony.', '/tests');
      }
      case '/tests/message': {
        const channelId = str('channelId');
        const channels = await ctx.listChannels().catch(() => []);
        if (!channels.some((c) => c.id === channelId)) return bad('Wybierz poprawny kanał.', '/tests');
        try {
          const ch = await client.channels.fetch(channelId);
          const msg = await ch.send({ embeds: [new EmbedBuilder().setColor(0xfee75c).setTitle('🧪 Test bota').setDescription('Ta wiadomość zniknie za 15 sekund.')], allowedMentions: { parse: [] } });
          setTimeout(() => msg.delete().catch(() => {}), 15_000);
        } catch (err) {
          return bad(`Nie udało się wysłać: ${short(err)}`, '/tests');
        }
        return ok('Wiadomość testowa wysłana (zniknie po 15 s).', '/tests');
      }
      case '/tests/role': {
        const id = str('userId');
        if (!ID_RE.test(id)) return bad('Podaj poprawne ID użytkownika.', '/tests');
        try {
          await setRole(id, str('action') !== 'remove');
        } catch (err) {
          return bad(`Rola: ${short(err)}`, '/tests');
        }
        return ok(str('action') === 'remove' ? 'Rola zdjęta.' : 'Rola nadana.', '/tests');
      }
      case '/tests/roll': {
        const n = Math.min(100_000, Math.max(100, parseInt(str('n'), 10) || 10_000));
        const chance = db.settings(guildId).chance;
        let wins = 0;
        for (let i = 0; i < n; i++) if (roll(chance)) wins++;
        return ok(`Symulacja: ${wins} wygranych z ${n} (${((wins / n) * 100).toFixed(2)}%) przy ustawionej szansie ${chance}%. Nic nie zapisano.`, '/tests');
      }
      case '/tests/simulate': {
        const id = str('userId');
        if (!ID_RE.test(id)) return bad('Podaj poprawne ID użytkownika.', '/tests');
        if (form.get('confirm') !== '1') return bad('Zaznacz potwierdzenie.', '/tests');
        const user = await fetchUser(id);
        if (!user) return bad('Nie znaleziono użytkownika.', '/tests');
        const s = db.settings(guildId);
        const u = db.user(guildId, id);
        u.username = user.username;
        u.wins += 1;
        u.crates += 1;
        u.lastWinAt = Date.now();
        u.testWin = true;
        s.poolGiven = (Number.isInteger(s.poolGiven) ? s.poolGiven : 0) + 1;
        db.save();
        const steps = ['wpis ✅'];
        steps.push((await sendTradeDm(user, true)) === 'sent' ? 'DM ✅' : 'DM ❌');
        steps.push(await setRole(id, true).then(() => 'rola ✅', (e) => `rola ❌ (${short(e)})`));
        steps.push(
          await sendLogEmbed(new EmbedBuilder().setColor(0xfee75c).setTitle('🧪 Symulowana wygrana').setDescription(`${user} (\`${user.username}\`) – test z panelu.`).setTimestamp()).then(
            () => 'log ✅',
            () => 'log ❌',
          ),
        );
        ctx.refreshPublic().catch(() => {});
        return ok(`Symulacja dla ${user.username}: ${steps.join(', ')}. Cofnij ją w Wygrani.`, '/tests');
      }
      default:
        return null;
    }
  }

  /** Kliknięcie „Otwórz ofertę wymiany”: oznacza gracza jako „wysłane” i przekierowuje na jego trade link. */
  function open(url, session) {
    const given = Buffer.from(url.searchParams.get('t') ?? '');
    const want = Buffer.from(session.csrf);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return { msg: 'Nieprawidłowy token. Odśwież stronę i spróbuj ponownie.' };
    const u = db.guild(guildId).users[url.searchParams.get('id') ?? ''];
    if (!u || !isTradeLink(u.tradeLink)) return { msg: 'Ten gracz nie ma poprawnego trade linku.' };
    if (!u.crateSent) {
      Object.assign(u, { crateSent: true, crateSentAt: Date.now(), crateSentBy: `${session.user} · otworzył ofertę` });
      db.save();
      console.log(`[panel] ${session.user} otworzył ofertę ${u.username ?? ''} → skrzynka wysłana`);
    }
    return { location: u.tradeLink };
  }

  return { get, post, open };
}

module.exports = { start, web };
