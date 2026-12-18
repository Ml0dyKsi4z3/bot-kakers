// levels.js: system leveli (XP za wiadomości i czas na kanałach głosowych, nagrody-role, rankingi, komendy).
// Bez uprzywilejowanego intentu Message Content XP liczymy za każdą wiadomość (z cooldownem), bez oceny długości tekstu.
const db = require('../core/db.js');
const {
  Events,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
} = require('discord.js');

let client = null;
let gid = null;

const TZ = process.env.TZ || 'Europe/Warsaw';
const DEFAULTS = {
  enabled: false,
  xpMin: 15,
  xpMax: 25,
  cooldown: 60, // sekundy między wiadomościami, które dają XP
  voice: { enabled: true, perMinute: 6, minUsers: 2, countMuted: false },
  multipliers: [], // [{ roleId, mult }] – bierzemy najwyższy pasujący
  ignoredChannels: [],
  ignoredRoles: [],
  announce: { mode: 'channel', channelId: null, message: '🎉 {user} awansował na poziom **{level}**!' }, // channel | dm | fixed | off
  rewards: [], // [{ level, roleId }]
  stackRewards: true, // true = zachowuj role z niższych poziomów, false = tylko najwyższa
  event: { mult: 1, until: null }, // tymczasowy mnożnik XP (np. ×2 przez weekend)
};

function cfg() {
  const s = db.settings(gid);
  const cur = (s.levels ??= {});
  for (const [k, v] of Object.entries(DEFAULTS)) if (!(k in cur)) cur[k] = structuredClone(v);
  cur.voice = { ...DEFAULTS.voice, ...cur.voice };
  cur.announce = { ...DEFAULTS.announce, ...cur.announce };
  cur.event = { ...DEFAULTS.event, ...cur.event };
  return cur;
}

function data() {
  const g = db.guild(gid);
  g.levels ??= { users: {} };
  g.levels.users ??= {};
  return g.levels;
}

const guild = () => client?.guilds.cache.get(gid) ?? null;
const short = (e) => String(e?.message ?? e).slice(0, 100);
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------- matematyka poziomów (taka sama krzywa jak w popularnych botach) ----------
// Krzywa XP: need(n) = a·n² + b·n + c (domyślnie 5·n² + 50·n + 100). Zmieniasz ją w panelu przez preset/import (settings.levels.curve).
let CURVE = null;
const resetCurve = () => {
  CURVE = null;
};
const need = (n) => {
  CURVE ??= { a: 5, b: 50, c: 100, ...((gid && db.settings(gid)?.levels?.curve) || {}) };
  return Math.max(1, Math.round(CURVE.a * n * n + CURVE.b * n + CURVE.c)); // XP potrzebne, żeby przejść z poziomu n na n+1
};
function levelFromXp(xp) {
  let level = 0;
  let rem = Math.max(0, Math.floor(xp));
  while (level < 1000 && rem >= need(level)) {
    rem -= need(level);
    level++;
  }
  return { level, into: rem, need: need(level) };
}
function totalForLevel(L) {
  let s = 0;
  for (let i = 0; i < L; i++) s += need(i);
  return s;
}

// ---------- tydzień (do rankingu tygodniowego) ----------
function weekKey(now = Date.now()) {
  const day = new Date(now).toLocaleDateString('sv-SE', { timeZone: TZ });
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // poniedziałek
  return d.toISOString().slice(0, 10);
}

function rec(id) {
  const u = (data().users[id] ??= { xp: 0, msgs: 0, voiceMs: 0, lastMsgAt: 0, weekXp: 0, weekKey: weekKey(), name: null });
  if (u.weekKey !== weekKey()) {
    u.weekKey = weekKey();
    u.weekXp = 0;
  }
  return u;
}

// ---------- zapis z opóźnieniem (XP leci co wiadomość – nie zapisujemy całego pliku za każdym razem) ----------
let dirty = false;
const touch = () => {
  dirty = true;
};
function flush() {
  if (!dirty) return;
  dirty = false;
  db.save();
}

// ---------- mnożniki ----------
function multiplierFor(member) {
  const c = cfg();
  let m = 1;
  for (const x of c.multipliers) if (member?.roles?.cache?.has(x.roleId)) m = Math.max(m, Number(x.mult) || 1);
  if (c.event.until && c.event.until > Date.now()) m *= Number(c.event.mult) || 1;
  return m;
}
const eventActive = () => cfg().event.until && cfg().event.until > Date.now();

// ---------- nagrody ----------
function rewardRoleIds() {
  return [...new Set(cfg().rewards.map((r) => r.roleId))];
}

/** Ustawia role-nagrody członka zgodnie z poziomem (dodaje należne, odbiera nienależne). */
async function syncRewards(member, level) {
  const c = cfg();
  if (!c.rewards.length) return { added: 0, removed: 0 };
  const sorted = [...c.rewards].sort((a, b) => a.level - b.level);
  const earned = sorted.filter((r) => r.level <= level);
  const shouldHave = new Set(c.stackRewards ? earned.map((r) => r.roleId) : earned.length ? [earned.at(-1).roleId] : []);
  const all = rewardRoleIds();
  const toAdd = [...shouldHave].filter((id) => !member.roles.cache.has(id));
  const toRemove = all.filter((id) => !shouldHave.has(id) && member.roles.cache.has(id));
  try {
    if (toAdd.length) await member.roles.add(toAdd, `Nagroda za poziom ${level}`);
    if (toRemove.length) await member.roles.remove(toRemove, `Poziom ${level}: zmiana nagród`);
  } catch (err) {
    console.warn(`Levele: nie udało się ustawić ról-nagród (rola bota musi być wyżej!): ${short(err)}`);
    return { added: 0, removed: 0, error: short(err) };
  }
  return { added: toAdd.length, removed: toRemove.length };
}

// ---------- dodawanie XP ----------
const fillText = (t, vars) => t.replace(/\{(user|username|level|xp|server)\}/g, (_, k) => String(vars[k] ?? ''));

async function announce(member, level, xp, channel) {
  const a = cfg().announce;
  if (a.mode === 'off') return;
  const text = fillText(a.message, { user: `<@${member.id}>`, username: member.user.username, level, xp, server: guild()?.name });
  try {
    if (a.mode === 'dm') await member.send(text);
    else {
      const target = a.mode === 'fixed' ? await client.channels.fetch(a.channelId).catch(() => null) : channel ?? (a.channelId ? await client.channels.fetch(a.channelId).catch(() => null) : null);
      if (target?.send) await target.send({ content: text, allowedMentions: { users: [member.id] } });
    }
  } catch (err) {
    console.warn('Levele: nie udało się ogłosić awansu:', short(err));
  }
}

/** Dodaje XP (amount może być ujemne). Zwraca { before, after, leveledUp }. */
async function addXp(userId, amount, { member = null, channel = null, source = 'admin', announceUp = true } = {}) {
  const u = rec(userId);
  const before = levelFromXp(u.xp).level;
  u.xp = Math.max(0, Math.round(u.xp + amount));
  if (amount > 0) u.weekXp += Math.round(amount);
  if (member?.user) u.name = member.user.username;
  const after = levelFromXp(u.xp).level;
  touch();
  const m = member ?? (await guild()?.members.fetch(userId).catch(() => null));
  if (m && after !== before) {
    await syncRewards(m, after);
    if (after > before && announceUp) await announce(m, after, u.xp, channel);
  }
  return { before, after, leveledUp: after > before, xp: u.xp };
}

async function setXp(userId, xp) {
  const u = rec(userId);
  const delta = Math.max(0, Math.round(xp)) - u.xp;
  const r = await addXp(userId, delta, { announceUp: false });
  if (delta < 0) u.weekXp = Math.max(0, u.weekXp + delta);
  return r;
}

function resetUser(userId) {
  if (!data().users[userId]) return false;
  delete data().users[userId];
  touch();
  flush();
  return true;
}
function resetAll() {
  const n = Object.keys(data().users).length;
  data().users = {};
  touch();
  flush();
  return n;
}

async function onMessage(m) {
  const c = cfg();
  if (!c.enabled || m.guildId !== gid || m.author.bot || m.webhookId || !m.member) return;
  if (c.ignoredChannels.includes(m.channelId) || (m.channel?.parentId && c.ignoredChannels.includes(m.channel.parentId))) return;
  if (c.ignoredRoles.some((r) => m.member.roles.cache.has(r))) return;
  const u = rec(m.author.id);
  if (Date.now() - u.lastMsgAt < c.cooldown * 1000) return;
  u.lastMsgAt = Date.now();
  u.msgs++;
  const gain = Math.round(rand(Math.min(c.xpMin, c.xpMax), Math.max(c.xpMin, c.xpMax)) * multiplierFor(m.member));
  await addXp(m.author.id, gain, { member: m.member, channel: m.channel, source: 'msg' });
}

async function voiceTick() {
  const c = cfg();
  const g = guild();
  if (!c.enabled || !c.voice.enabled || !g) return;
  for (const ch of g.channels.cache.values()) {
    if (!ch.isVoiceBased?.() || ch.id === g.afkChannelId || c.ignoredChannels.includes(ch.id)) continue;
    const humans = [...ch.members.values()].filter((m) => !m.user.bot);
    if (humans.length < c.voice.minUsers) continue;
    for (const m of humans) {
      const vs = m.voice;
      if (!c.voice.countMuted && (vs.selfDeaf || vs.serverDeaf || vs.selfMute || vs.serverMute)) continue;
      if (c.ignoredRoles.some((r) => m.roles.cache.has(r))) continue;
      const u = rec(m.id);
      u.voiceMs += 60_000;
      await addXp(m.id, Math.round(c.voice.perMinute * multiplierFor(m)), { member: m, source: 'voice' });
    }
  }
}

// ---------- ranking ----------
function sorted(mode = 'all') {
  const wk = weekKey();
  return Object.entries(data().users)
    .map(([id, u]) => ({ id, ...u, score: mode === 'week' ? (u.weekKey === wk ? u.weekXp : 0) : u.xp }))
    .filter((u) => u.score > 0)
    .sort((a, b) => b.score - a.score);
}
const positionOf = (id, mode = 'all') => {
  const i = sorted(mode).findIndex((u) => u.id === id);
  return i === -1 ? null : i + 1;
};

const bar = (frac, n = 14) => {
  const f = Math.max(0, Math.min(n, Math.round(frac * n)));
  return '▰'.repeat(f) + '▱'.repeat(n - f);
};
const fmtVoice = (ms) => {
  const m = Math.floor(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} godz ${m % 60} min` : `${m} min`;
};

function rankEmbed(user, member) {
  const u = data().users[user.id];
  const xp = u?.xp ?? 0;
  const L = levelFromXp(xp);
  const pos = positionOf(user.id);
  const next = [...cfg().rewards].sort((a, b) => a.level - b.level).find((r) => r.level > L.level);
  const color = member?.displayColor || 0x5865f2;
  const e = new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 128 }))
    .setTitle(`Poziom ${L.level}`)
    .setDescription(`${bar(L.into / L.need)} **${L.into}** / ${L.need} XP`)
    .addFields(
      { name: 'Ranking', value: pos ? `#${pos}` : '—', inline: true },
      { name: 'Łącznie XP', value: String(xp), inline: true },
      { name: 'XP w tym tygodniu', value: String(u && u.weekKey === weekKey() ? u.weekXp : 0), inline: true },
      { name: 'Wiadomości', value: String(u?.msgs ?? 0), inline: true },
      { name: 'Na głosowym', value: fmtVoice(u?.voiceMs ?? 0), inline: true },
    );
  if (next) e.addFields({ name: 'Następna nagroda', value: `<@&${next.roleId}> na poziomie **${next.level}**`, inline: true });
  if (!cfg().enabled) e.setFooter({ text: 'System leveli jest obecnie wyłączony.' });
  return e;
}

const PAGE = 10;
function rankingPayload(mode, page) {
  const list = sorted(mode);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = list.slice(p * PAGE, p * PAGE + PAGE);
  const medals = ['🥇', '🥈', '🥉'];
  const lines = slice.map((u, i) => {
    const pos = p * PAGE + i + 1;
    return `${medals[pos - 1] ?? `**${pos}.**`} <@${u.id}> · poziom **${levelFromXp(u.xp).level}** · ${u.score} XP`;
  });
  const e = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(mode === 'week' ? '🏆 Ranking tygodnia' : '🏆 Ranking wszech czasów')
    .setDescription(lines.join('\n') || 'Nikt jeszcze nie zdobył XP.')
    .setFooter({ text: `Strona ${p + 1}/${pages} · ${list.length} osób` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lvl:top:${mode}:${p - 1}`).setLabel('◀').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`lvl:top:${mode}:${p + 1}`).setLabel('▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
    new ButtonBuilder().setCustomId(`lvl:top:${mode === 'week' ? 'all' : 'week'}:0`).setLabel(mode === 'week' ? 'Cały czas' : 'Ten tydzień').setStyle(ButtonStyle.Primary),
  );
  return { embeds: [e], components: [row], allowedMentions: { parse: [] } };
}

// ---------- komendy ----------
function buildCommands() {
  const g = (b) => b.setContexts(InteractionContextType.Guild);
  return [
    g(new SlashCommandBuilder().setName('rank').setDescription('Pokazuje poziom i postęp użytkownika').addUserOption((o) => o.setName('uzytkownik').setDescription('Kogo sprawdzić (domyślnie Ty)'))),
    g(
      new SlashCommandBuilder()
        .setName('ranking')
        .setDescription('Ranking poziomów serwera')
        .addStringOption((o) => o.setName('typ').setDescription('Który ranking').addChoices({ name: 'Cały czas', value: 'all' }, { name: 'Ten tydzień', value: 'week' }))
        .addIntegerOption((o) => o.setName('strona').setDescription('Numer strony').setMinValue(1)),
    ),
    g(new SlashCommandBuilder().setName('nagrody').setDescription('Lista nagród za poziomy')),
    g(
      new SlashCommandBuilder()
        .setName('xp')
        .setDescription('Zarządzanie XP użytkownika (administracja)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption((o) => o.setName('akcja').setDescription('Co zrobić').setRequired(true).addChoices({ name: 'Dodaj XP', value: 'add' }, { name: 'Odejmij XP', value: 'remove' }, { name: 'Ustaw XP', value: 'set' }, { name: 'Zresetuj', value: 'reset' }))
        .addUserOption((o) => o.setName('uzytkownik').setDescription('Użytkownik').setRequired(true))
        .addIntegerOption((o) => o.setName('ilosc').setDescription('Ilość XP (nie dotyczy resetu)').setMinValue(0).setMaxValue(10_000_000)),
    ),
  ].map((c) => c.toJSON());
}

const eph = MessageFlags.Ephemeral;

async function onInteraction(i) {
  if (i.guildId !== gid) return;
  try {
    if (i.isButton() && i.customId.startsWith('lvl:top:')) {
      const [, , mode, page] = i.customId.split(':');
      return await i.update(rankingPayload(mode === 'week' ? 'week' : 'all', parseInt(page, 10) || 0));
    }
    if (!i.isChatInputCommand()) return;
    if (i.commandName === 'rank') {
      const user = i.options.getUser('uzytkownik') ?? i.user;
      const member = await guild().members.fetch(user.id).catch(() => null);
      return await i.reply({ embeds: [rankEmbed(user, member)] });
    }
    if (i.commandName === 'ranking') {
      const payload = rankingPayload(i.options.getString('typ') === 'week' ? 'week' : 'all', (i.options.getInteger('strona') ?? 1) - 1);
      return await i.reply(payload);
    }
    if (i.commandName === 'nagrody') {
      const rw = [...cfg().rewards].sort((a, b) => a.level - b.level);
      const text = rw.length ? rw.map((r) => `Poziom **${r.level}** → <@&${r.roleId}>`).join('\n') : 'Nie ustawiono jeszcze nagród.';
      return await i.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('🎁 Nagrody za poziomy').setDescription(`${text}\n\n${cfg().stackRewards ? 'Role z niższych poziomów zostają.' : 'Zostaje tylko rola najwyższego poziomu.'}`)], flags: eph });
    }
    if (i.commandName === 'xp') {
      if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return await i.reply({ content: '⛔ Ta komenda wymaga uprawnienia „Zarządzanie serwerem”.', flags: eph });
      const user = i.options.getUser('uzytkownik', true);
      const act = i.options.getString('akcja', true);
      const n = i.options.getInteger('ilosc') ?? 0;
      await i.deferReply({ flags: eph });
      let msg;
      if (act === 'reset') msg = resetUser(user.id) ? `Zresetowano dane leveli dla **${user.username}**.` : 'Ten użytkownik nie ma jeszcze XP.';
      else {
        const before = rec(user.id).xp;
        const r = act === 'set' ? await setXp(user.id, n) : await addXp(user.id, act === 'add' ? n : -n, { announceUp: false });
        msg = `**${user.username}**: ${before} → ${r.xp} XP (poziom ${r.after}).`;
      }
      return await i.editReply({ content: `✅ ${msg}` });
    }
  } catch (err) {
    console.error('Levele: błąd interakcji:', err);
    const m = { content: '❌ Coś poszło nie tak.', flags: eph };
    if (i.deferred || i.replied) await i.editReply({ content: m.content }).catch(() => {});
    else await i.reply(m).catch(() => {});
  }
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
  client.on(Events.MessageCreate, (m) => onMessage(m).catch((e) => console.warn('Levele (wiadomość):', short(e))));
  client.on(Events.InteractionCreate, (i) => onInteraction(i));
  setInterval(() => voiceTick().catch((e) => console.warn('Levele (głosowe):', short(e))), 60_000).unref?.();
  setInterval(flush, 15_000).unref?.();
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, flush);
}

/** Nakłada role-nagrody wszystkim zapisanym graczom (np. po zmianie nagród). Zwraca liczbę przetworzonych. */
async function syncAll() {
  const g = guild();
  if (!g) return { done: 0, changed: 0 };
  let done = 0;
  let changed = 0;
  for (const [id, u] of Object.entries(data().users)) {
    const m = await g.members.fetch(id).catch(() => null);
    if (!m) continue;
    const r = await syncRewards(m, levelFromXp(u.xp).level);
    done++;
    if (r.added || r.removed) changed++;
    await new Promise((r2) => setTimeout(r2, 400));
  }
  return { done, changed };
}

module.exports = { start, buildCommands, cfg, data, DEFAULTS, levelFromXp, totalForLevel, need, resetCurve, weekKey, rec, addXp, setXp, resetUser, resetAll, sorted, positionOf, syncAll, fmtVoice, flush, eventActive, touch, voiceTick, rankEmbed, rankingPayload };
