// Giveaway z giftcardami: kody dodajesz w panelu (kafelki 5–100 zł), bot po losowaniu wysyła je zwycięzcom w DM.
// Można planować giveaway z wyprzedzeniem (np. jeden dziś, drugi jutro) oraz całe serie.
// Moduł jest samodzielny: index.js woła start() i onButton(), web.js woła web().
const crypto = require('node:crypto');
const db = require('../core/db.js');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

const TIERS = [5, 10, 20, 50, 100]; // dostępne nominały (zł) – zmień tutaj, jeśli chcesz inne
const MAX_DURATION_MS = 60 * 86_400_000;
const MIN_DURATION_MS = 60_000;
const MAX_PLAN_AHEAD_MS = 365 * 86_400_000;
const DAY_MS = 86_400_000;
const TZ = process.env.TZ || 'Europe/Warsaw';

let client = null;
let guildId = null;
let ticker = null;
const refreshTimers = new Map();
const launching = new Set();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = () => crypto.randomBytes(5).toString('hex');
const ts = (ms, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;

// ---------- czas w strefie panelu (TZ) ----------
function tzOffset(ms) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
/** „2026-12-01T18:00” (pole datetime-local, czas lokalny panelu) -> timestamp UTC w ms. */
function parseLocal(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(str ?? '').trim());
  if (!m) return NaN;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const first = guess - tzOffset(guess);
  return guess - tzOffset(first);
}
function toLocalInput(ms) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function store() {
  const g = db.guild(guildId);
  g.giveaways ??= {};
  g.giftcards ??= { codes: [] };
  g.giftcards.codes ??= [];
  return g;
}
const gws = () => store().giveaways;
const cards = () => store().giftcards.codes;
const stock = (tier) => cards().filter((c) => c.tier === tier && c.status === 'available').length;
/** Ile kodów danego nominału jest „zajętych” przez trwające i zaplanowane giveaway (jeszcze nie rozlosowane). */
const committed = (tier) =>
  Object.values(gws())
    .filter((g) => g.tier === tier && (g.status === 'scheduled' || g.status === 'running'))
    .reduce((sum, g) => sum + g.winners, 0);
const free = (tier) => stock(tier) - committed(tier);

function pick(arr, n) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

const prizeLabel = (gw) => gw.prizeText || (gw.tier ? `Giftcard ${gw.tier} zł` : 'Nagroda');
const render = (text, gw) =>
  String(text ?? '')
    .replaceAll('{prize}', prizeLabel(gw))
    .replaceAll('{winners}', String(gw.winners))
    .replaceAll('{ends}', ts(gw.endsAt))
    .replaceAll('{entries}', String(gw.entries.length));

const getGuild = () => client?.guilds.cache.get(guildId) ?? null;

// ---------- embed + przycisk ----------
function buildMessage(gw) {
  const e = gw.embed;
  const ended = gw.status !== 'running' && gw.status !== 'scheduled'; // nowy embed (jeszcze „scheduled”) nie jest zakończony
  const embed = new EmbedBuilder().setColor(ended ? 0x747f8d : e.color);
  const prefix = gw.status === 'cancelled' ? '❌ ANULOWANY · ' : ended ? '🏁 ZAKOŃCZONY · ' : '';
  embed.setTitle((prefix + render(e.title, gw)).slice(0, 256));
  const desc = render(e.description, gw);
  if (desc) embed.setDescription(desc.slice(0, 3500));
  if (e.imageUrl) embed.setImage(e.imageUrl);
  if (e.thumbnailUrl) embed.setThumbnail(e.thumbnailUrl);
  const fields = [
    { name: '🏆 Nagroda', value: prizeLabel(gw).slice(0, 1000), inline: true },
    { name: '👑 Zwycięzców', value: String(gw.winners), inline: true },
    { name: '🎟️ Uczestników', value: String(gw.entries.length), inline: true },
  ];
  if (!ended) fields.push({ name: '⏰ Koniec', value: `${ts(gw.endsAt)} (${ts(gw.endsAt, 'f')})` });
  if (gw.status === 'ended') {
    fields.push({
      name: '🎉 Wygrani',
      value: gw.result.length ? gw.result.map((r) => `<@${r.userId}>`).join(', ').slice(0, 1000) : 'Brak uczestników',
    });
  }
  if (gw.requiredRoleId) fields.push({ name: '🔒 Wymagana rola', value: `<@&${gw.requiredRoleId}>`, inline: true });
  embed.addFields(fields);
  if (e.footer) embed.setFooter({ text: e.footer.slice(0, 2048) });
  const button = new ButtonBuilder()
    .setCustomId(`gw:join:${gw.id}`)
    .setLabel(e.buttonLabel)
    .setEmoji('🎉')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(ended);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)], allowedMentions: { parse: [] } };
}

async function fetchChannel(channelId) {
  const guild = getGuild();
  if (!guild) throw new Error('Bot nie jest na tym serwerze.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.send) throw new Error('Nie znaleziono kanału tekstowego.');
  return { guild, channel };
}

async function publish(gw) {
  const { guild, channel } = await fetchChannel(gw.channelId);
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const perms = channel.permissionsFor(me);
  const missing = ['ViewChannel', 'SendMessages', 'EmbedLinks'].filter((p) => !perms?.has(p));
  if (missing.length) throw new Error(`bot nie ma uprawnień na tym kanale: ${missing.join(', ')}`);
  const msg = await channel.send(buildMessage(gw));
  gw.messageId = msg.id;
}

async function refresh(gw) {
  if (!gw.messageId) return;
  const { channel } = await fetchChannel(gw.channelId);
  const message = await channel.messages.fetch(gw.messageId);
  await message.edit(buildMessage(gw));
}

function scheduleRefresh(id) {
  if (refreshTimers.has(id)) return;
  refreshTimers.set(
    id,
    setTimeout(() => {
      refreshTimers.delete(id);
      const gw = gws()[id];
      if (gw) refresh(gw).catch((err) => console.warn('Giveaway: nie udało się odświeżyć embeda:', err.message));
    }, 3000),
  );
}

async function sendLog(text) {
  const { logChannelId } = db.settings(guildId);
  if (!logChannelId) return;
  try {
    const channel = await client.channels.fetch(logChannelId);
    await channel.send({
      embeds: [new EmbedBuilder().setColor(0xfee75c).setTitle('🎉 Giveaway').setDescription(text.slice(0, 4000)).setTimestamp()],
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    console.warn('Giveaway: nie udało się wysłać logu:', err.message);
  }
}

// ---------- przycisk „Dołącz” ----------
async function onButton(i) {
  const [, action, id] = i.customId.split(':');
  if (action !== 'join') return;
  const flags = MessageFlags.Ephemeral;
  const gw = gws()[id];
  if (!gw || gw.status !== 'running' || gw.endsAt <= Date.now()) {
    return i.reply({ content: '⛔ Ten giveaway już się zakończył.', flags });
  }
  if (gw.requiredRoleId) {
    const roles = i.member?.roles;
    const has = Array.isArray(roles) ? roles.includes(gw.requiredRoleId) : roles?.cache?.has(gw.requiredRoleId);
    if (!has) return i.reply({ content: `🔒 Żeby wziąć udział, potrzebujesz roli <@&${gw.requiredRoleId}>.`, flags });
  }
  const idx = gw.entries.indexOf(i.user.id);
  let text;
  if (idx === -1) {
    gw.entries.push(i.user.id);
    text = '✅ Jesteś w losowaniu! Powodzenia. Kliknij jeszcze raz, żeby się wypisać.';
  } else {
    gw.entries.splice(idx, 1);
    text = '👋 Wypisałeś się z giveaway. Kliknij jeszcze raz, żeby wrócić.';
  }
  db.save();
  scheduleRefresh(id);
  return i.reply({ content: text, flags });
}

// ---------- start zaplanowanego giveaway ----------
async function launch(id) {
  const gw = gws()[id];
  if (!gw || gw.status !== 'scheduled' || launching.has(id)) return false;
  launching.add(id);
  try {
    gw.endsAt = Date.now() + gw.durationMs; // czas trwania liczymy od faktycznego startu
    try {
      await publish(gw);
    } catch (err) {
      gw.status = 'failed';
      gw.error = err.message;
      db.save();
      await sendLog(`⚠️ Zaplanowany giveaway **${gw.embed.title}** (\`${gw.id}\`) nie wystartował: ${err.message}`);
      return false;
    }
    gw.status = 'running';
    gw.startedAt = Date.now();
    db.save();
    console.log(`🎉 Wystartował zaplanowany giveaway ${gw.id}`);
    return true;
  } finally {
    launching.delete(id);
  }
}

// ---------- losowanie i wysyłka kodów ----------
function reserveCode(gw, r) {
  const c = cards().find((x) => x.tier === gw.tier && x.status === 'available');
  if (!c) return false;
  c.status = 'assigned';
  c.userId = r.userId;
  c.giveawayId = gw.id;
  r.codeId = c.id;
  return true;
}

async function deliverOne(gw, r) {
  if (!gw.tier) {
    r.delivered = true; // nagroda bez kodu – ustalacie ją sami
    return true;
  }
  if (!r.codeId && !reserveCode(gw, r)) {
    r.error = 'Brak kodu w puli – dodaj kody w zakładce Giftcardy i kliknij „Wyślij ponownie”.';
    db.save();
    return false;
  }
  const card = cards().find((c) => c.id === r.codeId);
  try {
    const user = await client.users.fetch(r.userId);
    const embed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle('🎉 Wygrałeś giveaway!')
      .setDescription(
        `Gratulacje! Wygrałeś **${prizeLabel(gw)}** na serwerze **${getGuild()?.name ?? 'Discord'}**.\n\n` +
          `Twój kod: ||${card.code}||\n\nKliknij w czarny pasek, żeby odsłonić kod. Nie pokazuj go nikomu.`,
      )
      .setFooter({ text: 'Wiadomość automatyczna od bota serwera.' });
    await user.send({ embeds: [embed] });
    card.status = 'sent';
    card.sentAt = Date.now();
    r.delivered = true;
    r.deliveredAt = Date.now();
    r.error = null;
    return true;
  } catch (err) {
    r.error = `Nie udało się wysłać DM: ${err.message}`;
    return false;
  } finally {
    db.save();
  }
}

async function end(id) {
  const gw = gws()[id];
  if (!gw || gw.status !== 'running') return false;
  gw.status = 'ended';
  gw.endedAt = Date.now();
  gw.result = pick(gw.entries, gw.winners).map((userId) => ({
    userId,
    codeId: null,
    delivered: false,
    deliveredAt: null,
    error: null,
  }));
  if (gw.tier) for (const r of gw.result) reserveCode(gw, r);
  db.save();

  await refresh(gw).catch((err) => console.warn('Giveaway: nie udało się edytować embeda:', err.message));
  try {
    const { channel } = await fetchChannel(gw.channelId);
    const mentions = gw.result.map((r) => `<@${r.userId}>`).join(', ');
    await channel.send({
      content: gw.result.length
        ? `🎉 Gratulacje ${mentions}! Wygrywacie **${prizeLabel(gw)}**.${gw.tier ? ' Kod dostaniecie w wiadomości prywatnej (sprawdźcie DM).' : ''}`
        : '😕 Giveaway zakończony, ale nikt nie wziął udziału.',
      allowedMentions: { users: gw.result.map((r) => r.userId) },
      ...(gw.messageId ? { reply: { messageReference: gw.messageId, failIfNotExists: false } } : {}),
    });
  } catch (err) {
    console.warn('Giveaway: nie udało się ogłosić wyników:', err.message);
  }

  let failed = 0;
  for (const r of gw.result) {
    if (!(await deliverOne(gw, r))) failed++;
    await sleep(1000); // spokojnie z DM-ami (limity Discorda)
  }
  await sendLog(
    `Zakończono giveaway **${gw.embed.title}** (\`${gw.id}\`): ${gw.result.length} zwycięzców, ${gw.entries.length} uczestników.` +
      (failed ? `\n⚠️ Nie dostarczono ${failed} nagród – zobacz panel → Giveaway.` : ''),
  );
  return true;
}

async function cancel(id) {
  const gw = gws()[id];
  if (!gw || (gw.status !== 'running' && gw.status !== 'scheduled')) return false;
  gw.status = 'cancelled';
  db.save();
  await refresh(gw).catch(() => {});
  return true;
}

async function resend(id) {
  const gw = gws()[id];
  if (!gw || gw.status !== 'ended') return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (const r of gw.result.filter((x) => !x.delivered)) {
    if (await deliverOne(gw, r)) sent++;
    else failed++;
    await sleep(1000);
  }
  return { sent, failed };
}

/** Tworzy giveaway. publishNow=true wysyła go od razu na kanał, w przeciwnym razie zostaje zaplanowany na spec.startsAt. */
async function create(spec, { publishNow }) {
  const gw = {
    id: newId(), createdAt: Date.now(), entries: [], result: [], messageId: null,
    status: 'scheduled', ...spec,
  };
  if (publishNow) {
    gw.endsAt = Date.now() + gw.durationMs;
    await publish(gw);
    gw.status = 'running';
    gw.startedAt = Date.now();
  } else {
    gw.endsAt = gw.startsAt + gw.durationMs; // orientacyjnie, ustali się przy starcie
  }
  gws()[gw.id] = gw;
  db.save();
  return gw;
}

/** Usuwa wiele giveaway naraz. Trwające i zaplanowane są najpierw anulowane; niewysłane kody wracają do puli. */
async function bulkDelete(ids) {
  let n = 0;
  for (const id of ids) {
    const gw = gws()[id];
    if (!gw) continue;
    if (gw.status === 'running' || gw.status === 'scheduled') await cancel(id);
    for (const r of gw.result ?? []) {
      const c = r.codeId ? cards().find((x) => x.id === r.codeId) : null;
      if (c && c.status === 'assigned') {
        c.status = 'available';
        c.userId = null;
        c.giveawayId = null;
      }
    }
    delete gws()[id];
    n++;
  }
  db.save();
  return n;
}

function remove(id) {
  const gw = gws()[id];
  if (!gw || gw.status === 'running' || gw.status === 'scheduled') return false;
  delete gws()[id];
  db.save();
  return true;
}

function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
  const tick = () => {
    for (const gw of Object.values(gws())) {
      if (gw.status === 'scheduled' && gw.startsAt <= Date.now()) launch(gw.id).catch((err) => console.error('Giveaway:', err));
      else if (gw.status === 'running' && gw.endsAt <= Date.now()) end(gw.id).catch((err) => console.error('Giveaway:', err));
    }
  };
  ticker = setInterval(tick, 10_000);
  ticker.unref?.();
  tick();
  const all = Object.values(gws());
  // po restarcie odśwież embedy trwających giveaway (naprawia te wysłane z błędem „ZAKOŃCZONY”)
  (async () => {
    for (const g of all.filter((x) => x.status === 'running' && x.messageId)) {
      await refresh(g).catch(() => {});
      await sleep(1500);
    }
  })();
  console.log(
    `🎉 Giveaway: trwa ${all.filter((g) => g.status === 'running').length}, zaplanowanych ${all.filter((g) => g.status === 'scheduled').length}, kodów w puli ${cards().filter((c) => c.status === 'available').length}`,
  );
}

// ====================== część dla panelu (web.js) ======================
const mask = (code) => (code.length <= 6 ? '••••' : `${code.slice(0, 2)}${'•'.repeat(Math.min(8, code.length - 4))}${code.slice(-2)}`);
const validUrl = (v) => {
  if (!v) return true;
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol) && !/[\s"'()<>\\]/.test(v);
  } catch {
    return false;
  }
};

function web({ page, esc, options, fmtDate, ctx, gid }) {
  guildId ??= gid;
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const tierName = (t) => (t ? `${t} zł` : 'bez giftcarda');
  const statusPl = {
    scheduled: '🗓️ zaplanowany',
    running: '🟢 trwa',
    ended: '🏁 zakończony',
    cancelled: '❌ anulowany',
    failed: '⚠️ nie wystartował',
  };
  const cardStatus = { available: 'dostępny', assigned: 'przypisany (czeka na wysłanie)', sent: 'wysłany' };

  function stockTable() {
    const rows = TIERS.map((t) => {
      const list = cards().filter((c) => c.tier === t);
      const n = (s) => list.filter((c) => c.status === s).length;
      return `<tr><td><b>${t} zł</b></td><td>${n('available')}</td><td>${committed(t)}</td><td>${n('assigned')}</td><td>${n('sent')}</td><td><a href="/giftcards?tier=${t}">pokaż</a></td></tr>`;
    }).join('');
    return `<div class="scroll"><table><thead><tr><th>Nominał</th><th>Dostępne</th><th>Zarezerwowane przez giveaway</th><th>Przypisane</th><th>Wysłane</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderGiftcards(session, flash, url) {
    const csrf = csrfOf(session);
    const tierQ = Number(url.searchParams.get('tier'));
    const filter = TIERS.includes(tierQ) ? tierQ : null;
    const list = cards()
      .filter((c) => filter == null || c.tier === filter)
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 200);
    const rows = list.length
      ? list
          .map(
            (c) => `<tr><td>${c.tier} zł</td><td><code>${esc(mask(c.code))}</code></td><td>${esc(cardStatus[c.status] ?? c.status)}</td>
              <td>${esc(fmtDate(c.addedAt))}</td><td>${c.userId ? `<code>${esc(c.userId)}</code>` : '—'}</td>
              <td>${c.status === 'available' ? `<form method="post" action="/giftcards/delete">${csrf}<input type="hidden" name="id" value="${esc(c.id)}"><button class="small danger">Usuń</button></form>` : ''}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="muted">Brak kodów.</td></tr>';
    const tierOpts = TIERS.map((t) => `<option value="${t}">${t} zł</option>`).join('');
    return page(
      'Giftcardy',
      `<section class="card"><h2>Pula giftcardów</h2>${stockTable()}
        <p class="muted">Kody są zapisane w <code>data/db.json</code> na serwerze bota – nie udostępniaj tego pliku. W panelu są zamaskowane.</p></section>
      <form class="card" method="post" action="/giftcards/add">${csrf}
        <h2>Dodaj kody</h2>
        <div class="row"><div><label for="tier">Nominał</label><select id="tier" name="tier">${tierOpts}</select></div></div>
        <label for="codes">Kody (jeden w linii)</label>
        <textarea id="codes" name="codes" rows="8" placeholder="XXXX-XXXX-XXXX&#10;YYYY-YYYY-YYYY" required></textarea>
        <span class="hint">Maks. 1000 kodów naraz. Duplikaty (także z innych nominałów) są pomijane.</span>
        <div style="margin-top:16px"><button>Dodaj do puli</button></div>
      </form>
      <section class="card"><h2>Kody ${filter ? `(${filter} zł)` : '(ostatnie 200)'}</h2>
        <p><a href="/giftcards">wszystkie</a> ${TIERS.map((t) => `· <a href="/giftcards?tier=${t}">${t} zł</a>`).join(' ')}</p>
        <div class="scroll"><table><thead><tr><th>Nominał</th><th>Kod</th><th>Status</th><th>Dodano</th><th>Zwycięzca</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>`,
      { session, flash },
    );
  }

  async function renderGiveaways(session, flash, selectAll = false) {
    const csrf = csrfOf(session);
    const [channels, roles] = await Promise.all([ctx.listChannels().catch(() => []), ctx.listRoles().catch(() => [])]);
    const order = { scheduled: 0, running: 1 };
    const all = Object.values(gws()).sort((a, b) => {
      const oa = order[a.status] ?? 2;
      const ob = order[b.status] ?? 2;
      if (oa !== ob) return oa - ob;
      if (a.status === 'scheduled') return a.startsAt - b.startsAt; // najbliższy start na górze
      return b.createdAt - a.createdAt;
    });
    const when = (g) =>
      g.status === 'scheduled' ? `start: ${esc(fmtDate(g.startsAt))}`
        : g.status === 'running' ? `koniec: ${esc(fmtDate(g.endsAt))}`
        : g.status === 'failed' ? `miał wystartować: ${esc(fmtDate(g.startsAt))}`
        : esc(fmtDate(g.endedAt ?? g.startsAt ?? g.createdAt));
    const rows = all.length
      ? all
          .map((g) => {
            const act = (op, label, cls = '') =>
              `<form method="post" action="/giveaways/${op}">${csrf}<input type="hidden" name="id" value="${esc(g.id)}"><button class="small ${cls}">${label}</button></form>`;
            const pending = g.result.filter((r) => !r.delivered).length;
            const buttons =
              g.status === 'scheduled' ? act('launch', 'Start teraz') + act('cancel', 'Anuluj', 'danger')
              : g.status === 'running' ? act('end', 'Zakończ teraz') + act('cancel', 'Anuluj', 'danger')
              : act('delete', 'Usuń wpis', 'danger');
            return `<tr><td><input type="checkbox" form="bulkform" name="ids" value="${esc(g.id)}"${selectAll ? ' checked' : ''}></td><td><b>${esc(g.embed.title)}</b><div><code>${esc(g.id)}</code></div></td>
              <td>${statusPl[g.status] ?? g.status}${pending && g.status === 'ended' ? ` <span class="muted">(${pending} niedostarczone)</span>` : ''}${g.error ? `<div class="muted">${esc(g.error)}</div>` : ''}</td>
              <td>${when(g)}<div class="muted">czas trwania: ${esc(fmtDuration(g.durationMs))}</div></td>
              <td>${g.entries.length}</td><td>${g.winners} × ${esc(tierName(g.tier))}</td>
              <td><div class="actions"><a href="/giveaways/view?id=${esc(g.id)}"><button class="small" type="button">Szczegóły</button></a>${buttons}</div></td></tr>`;
          })
          .join('')
      : '<tr><td colspan="7" class="muted">Brak giveaway. Utwórz pierwszy poniżej.</td></tr>';
    const tierOpts =
      `<option value="0">Bez giftcarda (sama nagroda opisowa)</option>` +
      TIERS.map((t) => `<option value="${t}">Giftcard ${t} zł (w puli: ${stock(t)}, wolne po rezerwacjach: ${free(t)})</option>`).join('');
    const defaultStart = toLocalInput(Date.now() + DAY_MS);
    return page(
      'Giveaway',
      `<section class="card"><h2>Giveaway</h2>
        <p class="muted">Zaplanowane są na górze, od najbliższego. Strefa czasowa panelu: ${esc(TZ)}.</p>
        <form id="bulkform" method="post" action="/giveaways/bulk">${csrf}
          <div class="actions" style="margin:8px 0 12px">
            <a href="/giveaways?all=1"><button type="button" class="small">Zaznacz wszystko</button></a>
            <a href="/giveaways"><button type="button" class="small">Odznacz</button></a>
            <button class="small danger" name="op" value="delete_selected">Usuń zaznaczone</button>
            <button class="small" name="op" value="cancel_selected">Anuluj zaznaczone</button>
            <button class="small danger" name="op" value="delete_ended">Usuń wszystkie zakończone</button>
            <button class="small danger" name="op" value="delete_all">Usuń WSZYSTKIE</button>
            <label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> Potwierdzam (wymagane przy usuwaniu)</label>
          </div>
        </form>
        <div class="scroll"><table><thead><tr><th></th><th>Giveaway</th><th>Status</th><th>Termin</th><th>Uczestników</th><th>Nagrody</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>
      <form class="card" method="post" action="/giveaways/create">${csrf}
        <h2>Kreator giveaway</h2>
        <label for="gtitle">Tytuł</label>
        <input id="gtitle" type="text" name="title" maxlength="200" value="🎁 Giveaway: {prize}" required>
        <label for="gdesc">Opis</label>
        <textarea id="gdesc" name="description" rows="5" maxlength="3500">Kliknij przycisk poniżej, żeby wziąć udział!\nZwycięzców: **{winners}**\nKoniec: {ends}</textarea>
        <span class="hint">Zmienne: <code>{prize}</code>, <code>{winners}</code>, <code>{ends}</code>, <code>{entries}</code>.</span>
        <div class="grid">
          <div><label for="gch">Kanał</label><select id="gch" name="channelId" required>${options(channels, '', '— wybierz kanał —', '#')}</select></div>
          <div><label for="gtier">Nagroda</label><select id="gtier" name="tier">${tierOpts}</select></div>
          <div><label for="gwin">Liczba zwycięzców</label><input id="gwin" type="number" name="winners" min="1" max="100" value="1" required></div>
          <div><label for="gdur">Czas trwania</label>
            <div class="row"><input type="number" name="duration" min="1" max="100000" value="24" required style="max-width:110px">
            <select name="unit" style="max-width:130px"><option value="m">minut</option><option value="h" selected>godzin</option><option value="d">dni</option></select></div></div>
          <div><label for="gprize">Własny opis nagrody (opcjonalnie)</label><input id="gprize" type="text" name="prizeText" maxlength="100" placeholder="np. Steam 50 zł"></div>
          <div><label for="grole">Wymagana rola (opcjonalnie)</label><select id="grole" name="requiredRoleId">${options(roles, '', '— każdy może wziąć udział —', '@')}</select></div>
        </div>
        <h2 style="margin-top:26px">Kiedy wystartować?</h2>
        <div class="grid">
          <div><label for="gmode">Start</label>
            <select id="gmode" name="mode"><option value="now">Od razu</option><option value="later">Zaplanuj na termin</option></select></div>
          <div><label for="gstart">Data i godzina startu (${esc(TZ)})</label>
            <input id="gstart" type="datetime-local" name="startAt" value="${esc(defaultStart)}">
            <span class="hint">Używane tylko przy „Zaplanuj na termin”.</span></div>
          <div><label for="grep">Powtórz (ile giveaway w serii)</label>
            <input id="grep" type="number" name="repeat" min="1" max="30" value="1">
            <span class="hint">1 = pojedynczy. Np. 7 = siedem takich samych giveaway.</span></div>
          <div><label for="gevery">Co ile dni</label>
            <input id="gevery" type="number" name="every" min="1" max="30" value="1">
            <span class="hint">Odstęp między startami w serii.</span></div>
        </div>
        <h2 style="margin-top:26px">Wygląd embeda</h2>
        <div class="grid">
          <div><label for="gcolor">Kolor</label><input id="gcolor" type="color" name="color" value="#5865f2"></div>
          <div><label for="gbtn">Napis na przycisku</label><input id="gbtn" type="text" name="buttonLabel" maxlength="80" value="Dołącz"></div>
          <div><label for="gfoot">Stopka (opcjonalnie)</label><input id="gfoot" type="text" name="footer" maxlength="2048"></div>
        </div>
        <div class="grid">
          <div><label for="gimg">Duży obraz (URL, opcjonalnie)</label><input id="gimg" type="text" name="imageUrl" placeholder="https://..."></div>
          <div><label for="gthumb">Miniatura (URL, opcjonalnie)</label><input id="gthumb" type="text" name="thumbnailUrl" placeholder="https://..."></div>
        </div>
        <p class="muted">Przy nagrodzie z giftcardem kody muszą już być w puli (<a href="/giftcards">Giftcardy</a>). Zaplanowane giveaway rezerwują kody, więc seria 7 × 1 zwycięzca potrzebuje 7 wolnych kodów.</p>
        <div style="margin-top:16px"><button>Utwórz giveaway</button></div>
      </form>`,
      { session, flash },
    );
  }

  async function renderView(session, flash, url) {
    const csrf = csrfOf(session);
    const gw = gws()[url.searchParams.get('id') ?? ''];
    if (!gw) return null;
    const names = await Promise.all(gw.result.map((r) => ctx.resolveUsername(r.userId).catch(() => null)));
    const rows = gw.result.length
      ? gw.result
          .map((r, n) => {
            const card = r.codeId ? cards().find((c) => c.id === r.codeId) : null;
            const state = r.delivered ? `✅ wysłano ${esc(fmtDate(r.deliveredAt))}` : `⚠️ ${esc(r.error ?? 'oczekuje')}`;
            const code = !gw.tier ? '—' : card ? (r.delivered ? `<code>${esc(mask(card.code))}</code>` : `<code class="break">${esc(card.code)}</code>`) : '<span class="muted">brak kodu</span>';
            return `<tr><td><b>${esc(names[n] ?? 'nieznany')}</b><div><code>${esc(r.userId)}</code></div></td><td>${state}</td><td>${code}</td></tr>`;
          })
          .join('')
      : '<tr><td colspan="3" class="muted">Brak zwycięzców (jeszcze trwa, nie wystartował albo nikt nie wziął udziału).</td></tr>';
    const pending = gw.result.some((r) => !r.delivered);
    return page(
      'Giveaway – szczegóły',
      `<section class="card"><h2>${esc(gw.embed.title)}</h2>
        <p class="muted">Status: ${statusPl[gw.status] ?? gw.status} · uczestników: ${gw.entries.length} · zwycięzców: ${gw.winners} · nagroda: ${esc(prizeLabel(gw))}
        ${gw.status === 'scheduled' ? `· start: ${esc(fmtDate(gw.startsAt))}` : ''}</p>
        <p class="muted">Niedostarczone nagrody pokazują pełny kod – możesz go wysłać ręcznie, jeśli gracz ma zablokowane DM.</p>
        <div class="scroll"><table><thead><tr><th>Zwycięzca</th><th>Dostarczenie</th><th>Kod</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${pending && gw.status === 'ended' ? `<form method="post" action="/giveaways/resend" style="margin-top:14px">${csrf}<input type="hidden" name="id" value="${esc(gw.id)}"><button>Wyślij ponownie niedostarczone</button></form>` : ''}
        <p><a href="/giveaways">← wróć do listy</a></p>
      </section>`,
      { session, flash },
    );
  }

  async function get(path, url, session, flash) {
    if (path === '/giftcards') return renderGiftcards(session, flash, url);
    if (path === '/giveaways') return renderGiveaways(session, flash, url.searchParams.get('all') === '1');
    if (path === '/giveaways/view') return renderView(session, flash, url);
    return null;
  }

  async function post(path, form) {
    const str = (k) => (form.get(k) ?? '').trim();
    const bad = (msg, to = '/giveaways') => ({ to, ok: false, msg });
    const ok = (msg, to = '/giveaways') => ({ to, ok: true, msg });

    switch (path) {
      case '/giftcards/add': {
        const tier = Number(str('tier'));
        if (!TIERS.includes(tier)) return bad('Wybierz nominał.', '/giftcards');
        const lines = (form.get('codes') ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) return bad('Wklej przynajmniej jeden kod.', '/giftcards');
        if (lines.length > 1000) return bad('Maksymalnie 1000 kodów naraz.', '/giftcards');
        if (lines.some((l) => l.length > 120 || /[\u0000-\u001f<>]/.test(l))) return bad('Kod ma niedozwolone znaki albo jest za długi (max 120).', '/giftcards');
        const known = new Set(cards().map((c) => c.code));
        let added = 0;
        for (const code of lines) {
          if (known.has(code)) continue;
          known.add(code);
          cards().push({ id: newId(), tier, code, status: 'available', addedAt: Date.now(), userId: null, giveawayId: null, sentAt: null });
          added++;
        }
        db.save();
        console.log(`[panel] dodano ${added} kodów (${tier} zł)`);
        return ok(`Dodano ${added} kodów ${tier} zł${lines.length - added ? `, pominięto duplikaty: ${lines.length - added}` : ''}.`, '/giftcards');
      }
      case '/giftcards/delete': {
        const i = cards().findIndex((c) => c.id === str('id') && c.status === 'available');
        if (i === -1) return bad('Tego kodu nie można usunąć.', '/giftcards');
        cards().splice(i, 1);
        db.save();
        return ok('Kod usunięty.', '/giftcards');
      }
      case '/giveaways/create': {
        const channels = await ctx.listChannels().catch(() => []);
        const roles = await ctx.listRoles().catch(() => []);
        const channelId = str('channelId');
        if (!channels.some((c) => c.id === channelId)) return bad('Wybierz poprawny kanał.');
        const title = str('title');
        const description = (form.get('description') ?? '').trim();
        if (!title || title.length > 200) return bad('Tytuł: 1–200 znaków.');
        if (description.length > 3500) return bad('Opis: maks. 3500 znaków.');
        const color = str('color');
        if (!/^#[0-9a-f]{6}$/i.test(color)) return bad('Nieprawidłowy kolor.');
        const buttonLabel = str('buttonLabel') || 'Dołącz';
        const footer = str('footer');
        const imageUrl = str('imageUrl');
        const thumbnailUrl = str('thumbnailUrl');
        if (buttonLabel.length > 80 || footer.length > 2048) return bad('Za długi napis na przycisku lub stopka.');
        if (!validUrl(imageUrl) || !validUrl(thumbnailUrl)) return bad('Linki do obrazów muszą być poprawnymi adresami http(s) bez spacji, cudzysłowów i nawiasów.');
        const winners = Number(str('winners'));
        if (!Number.isInteger(winners) || winners < 1 || winners > 100) return bad('Liczba zwycięzców: 1–100.');
        const tier = Number(str('tier'));
        if (tier !== 0 && !TIERS.includes(tier)) return bad('Nieprawidłowy nominał.');
        const amount = Number(str('duration'));
        const unitMs = { m: 60_000, h: 3_600_000, d: 86_400_000 }[str('unit')];
        const durationMs = Math.round(amount * (unitMs ?? NaN));
        if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) return bad('Czas trwania: od 1 minuty do 60 dni.');
        const prizeText = str('prizeText');
        if (prizeText.length > 100) return bad('Opis nagrody: maks. 100 znaków.');
        const requiredRoleId = str('requiredRoleId') || null;
        if (requiredRoleId && !roles.some((r) => r.id === requiredRoleId)) return bad('Nie ma takiej roli.');

        const later = str('mode') === 'later';
        const repeat = later || str('repeat') ? Number(str('repeat') || 1) : 1;
        const every = Number(str('every') || 1);
        if (!Number.isInteger(repeat) || repeat < 1 || repeat > 30) return bad('Powtórzenia: 1–30.');
        if (!Number.isInteger(every) || every < 1 || every > 30) return bad('Odstęp w dniach: 1–30.');
        let firstStart = Date.now();
        if (later) {
          firstStart = parseLocal(str('startAt'));
          if (!Number.isFinite(firstStart)) return bad('Podaj poprawną datę i godzinę startu.');
          if (firstStart <= Date.now()) return bad('Termin startu musi być w przyszłości (strefa: ' + TZ + ').');
        }
        const lastStart = firstStart + (repeat - 1) * every * DAY_MS;
        if (lastStart - Date.now() > MAX_PLAN_AHEAD_MS) return bad('Można planować maksymalnie rok do przodu.');
        if (tier && free(tier) < winners * repeat) {
          return bad(`Za mało wolnych kodów ${tier} zł: wolnych ${free(tier)} (w puli ${stock(tier)}, zarezerwowane ${committed(tier)}), a ta seria potrzebuje ${winners * repeat}. Dodaj kody w zakładce Giftcardy.`);
        }

        const base = {
          channelId, durationMs, winners, tier, prizeText, requiredRoleId,
          embed: { title, description, color: parseInt(color.slice(1), 16), footer, imageUrl, thumbnailUrl, buttonLabel },
        };
        try {
          if (!later) {
            await create({ ...base, startsAt: Date.now() }, { publishNow: true }); // pierwszy od razu (błąd = przerywamy całość)
          }
          for (let k = later ? 0 : 1; k < repeat; k++) {
            await create({ ...base, startsAt: firstStart + k * every * DAY_MS }, { publishNow: false });
          }
        } catch (err) {
          return bad(`Nie udało się utworzyć giveaway: ${err.message}`);
        }
        console.log(`[panel] utworzono giveaway: ${repeat} × (${later ? 'zaplanowane' : 'start od razu'})`);
        if (!later && repeat === 1) return ok('Giveaway wystartował!');
        if (!later) return ok(`Pierwszy giveaway wystartował, kolejne ${repeat - 1} zaplanowano co ${every} d.`);
        return ok(repeat === 1 ? `Giveaway zaplanowany na ${fmtDate(firstStart)}.` : `Zaplanowano ${repeat} giveaway, pierwszy: ${fmtDate(firstStart)}, co ${every} d.`);
      }
      case '/giveaways/bulk': {
        const op = str('op');
        if (op !== 'cancel_selected' && form.get('confirm') !== '1') return bad('Zaznacz „Potwierdzam”, żeby usunąć.');
        const all = Object.values(gws());
        let targets;
        if (op === 'delete_all') targets = all;
        else if (op === 'delete_ended') targets = all.filter((g) => g.status !== 'running' && g.status !== 'scheduled');
        else if (op === 'delete_selected' || op === 'cancel_selected') {
          const ids = new Set(form.getAll('ids'));
          targets = all.filter((g) => ids.has(g.id));
          if (!targets.length) return bad('Nic nie zaznaczono.');
        } else return bad('Nieznana akcja.');
        if (op === 'cancel_selected') {
          let n = 0;
          for (const g of targets) if (await cancel(g.id)) n++;
          return ok(`Anulowano: ${n}.`);
        }
        const n = await bulkDelete(targets.map((g) => g.id));
        console.log(`[panel] usunięto giveaway: ${n}`);
        return ok(`Usunięto giveaway: ${n}.`);
      }
      case '/giveaways/launch':
        return (await launch(str('id'))) ? ok('Giveaway wystartował teraz.') : bad('Nie udało się wystartować (sprawdź kanał i uprawnienia bota – szczegóły w logach).');
      case '/giveaways/end':
        return (await end(str('id'))) ? ok('Giveaway zakończony, losowanie wykonane.') : bad('Nie można zakończyć tego giveaway.');
      case '/giveaways/cancel':
        return (await cancel(str('id'))) ? ok('Giveaway anulowany.') : bad('Nie można anulować tego giveaway.');
      case '/giveaways/delete':
        return remove(str('id')) ? ok('Wpis usunięty.') : bad('Nie można usunąć trwającego ani zaplanowanego giveaway (najpierw go zakończ lub anuluj).');
      case '/giveaways/resend': {
        const r = await resend(str('id'));
        return { to: `/giveaways/view?id=${encodeURIComponent(str('id'))}`, ok: r.failed === 0, msg: `Wysłano: ${r.sent}, nieudane: ${r.failed}.` };
      }
      default:
        return null;
    }
  }

  return { get, post };
}

function fmtDuration(ms) {
  if (!ms) return '—';
  const m = Math.round((ms ?? 0) / 60_000);
  if (m % 1440 === 0) return `${m / 1440} d`;
  if (m % 60 === 0) return `${m / 60} h`;
  return `${m} min`;
}

module.exports = { start, onButton, web, TIERS, _test: { end, create, launch, resend, cancel, cards, gws, parseLocal, toLocalInput } };
