// moderation.js: system moderacji (ban, tempban, unban, kick, warn, timeout, notatki, purge, slowmode, lock)
// + komendy slash + wspólna logika dla panelu WWW (modpanel.js).
const db = require('../core/db.js');
const {
  Events,
  EmbedBuilder,
  SlashCommandBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  AuditLogEvent,
} = require('discord.js');

let client = null;
let gid = null;

const DAY = 86_400_000;
const MAX_TIMEOUT = 28 * DAY;
const SNOWFLAKE = /^\d{15,22}$/;

// ---------- ustawienia i dane ----------
const DEFAULTS = {
  logChannelId: null,
  dmEnabled: true,
  dmShowModerator: true,
  appealText: '',
  requireReason: false,
  defaultReason: 'Brak podanego powodu',
  reasonTemplates: ['Spam', 'Wyzwiska / obraza', 'Reklama bez zgody', 'Naruszenie regulaminu', 'Trolling'],
  roles: {}, // komenda -> [id ról]
  panelModActions: ['warn', 'timeout', 'untimeout', 'kick', 'note', 'edit'],
  banDeleteDays: 0,
  logExternal: true,
};

function cfg() {
  const s = db.settings(gid);
  s.mod ??= {};
  for (const [k, v] of Object.entries(DEFAULTS)) if (!(k in s.mod)) s.mod[k] = structuredClone(v);
  return s.mod;
}

function data() {
  const g = db.guild(gid);
  g.mod ??= {};
  g.mod.cases ??= [];
  g.mod.nextCase ??= 1;
  g.mod.notes ??= {};
  return g.mod;
}

// ---------- opisy typów ----------
const META = {
  warn: { emoji: '⚠️', label: 'Ostrzeżenie', color: 0xfee75c },
  timeout: { emoji: '⏳', label: 'Timeout', color: 0xe67e22 },
  untimeout: { emoji: '✅', label: 'Zdjęcie timeoutu', color: 0x57f287 },
  kick: { emoji: '👢', label: 'Wyrzucenie (kick)', color: 0xe67e22 },
  ban: { emoji: '🔨', label: 'Ban', color: 0xed4245 },
  tempban: { emoji: '⏱️', label: 'Ban czasowy', color: 0xed4245 },
  unban: { emoji: '🔓', label: 'Odbanowanie', color: 0x57f287 },
};

const CMD_PERMS = {
  ban: 'BanMembers', tempban: 'BanMembers', unban: 'BanMembers', kick: 'KickMembers',
  warn: 'ModerateMembers', warny: 'ModerateMembers', usunwarn: 'ModerateMembers', timeout: 'ModerateMembers',
  untimeout: 'ModerateMembers', historia: 'ModerateMembers', kara: 'ModerateMembers', notatka: 'ModerateMembers',
  sprawdz: 'ModerateMembers', purge: 'ManageMessages', slowmode: 'ManageChannels', lock: 'ManageChannels', unlock: 'ManageChannels',
  warnings: 'ModerateMembers', clearwarnings: 'ModerateMembers', modlog: 'ModerateMembers',
};
const CMD_DESC = {
  ban: 'Banuje użytkownika', tempban: 'Banuje użytkownika na czas', unban: 'Odbanowuje użytkownika', kick: 'Wyrzuca użytkownika',
  warn: 'Ostrzega użytkownika', warny: 'Pokazuje ostrzeżenia użytkownika', usunwarn: 'Usuwa ostrzeżenie (po numerze sprawy)',
  timeout: 'Wycisza użytkownika (timeout)', untimeout: 'Zdejmuje timeout', historia: 'Historia kar użytkownika',
  kara: 'Szczegóły sprawy po numerze', notatka: 'Dodaje wewnętrzną notatkę o użytkowniku', sprawdz: 'Podsumowanie użytkownika i ocena ryzyka',
  purge: 'Usuwa wiadomości z kanału', slowmode: 'Ustawia tryb powolny kanału', lock: 'Blokuje pisanie na kanale', unlock: 'Odblokowuje kanał',
  warnings: 'Pokazuje ostrzeżenia użytkownika', clearwarnings: 'Usuwa wszystkie aktywne ostrzeżenia', modlog: 'Wpisuje sprawy użytkownika z moderatorem',
};

// ---------- narzędzia ----------
const short = (err) => String(err?.message ?? err).slice(0, 120);
const guild = () => client?.guilds.cache.get(gid) ?? null;
const unix = (ms) => Math.floor(ms / 1000);
const stamp = (ms, style = 'R') => `<t:${unix(ms)}:${style}>`;

function parseDuration(text) {
  const m = String(text ?? '').trim().toLowerCase().match(/^(\d{1,6})\s*(s|sek|m|min|h|g|godz|d|dni|dzien|w|tyg)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  const mult = unit === 's' || unit === 'sek' ? 1000 : unit === 'm' || unit === 'min' ? 60_000 : ['h', 'g', 'godz'].includes(unit) ? 3_600_000 : ['d', 'dni', 'dzien'].includes(unit) ? DAY : 7 * DAY;
  return n * mult;
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return '∞';
  const parts = [];
  let r = Math.max(0, Math.round(ms / 1000));
  for (const [sec, label] of [[604800, 'tyg'], [86400, 'd'], [3600, 'godz'], [60, 'min'], [1, 's']]) {
    if (r >= sec) {
      parts.push(`${Math.floor(r / sec)} ${label}`);
      r %= sec;
    }
    if (parts.length === 2) break;
  }
  return parts.join(' ') || '0 s';
}

const fail = (msg) => ({ ok: false, msg });

async function fetchUser(id) {
  return client.users.fetch(id).catch(() => null);
}

// czasowe „wyciszenie” zdarzeń zewnętrznych: gdy bot sam wykonuje akcję, nie loguj jej drugi raz jako zewnętrznej
const recent = new Map();
const markSelf = (kind, userId) => recent.set(`${kind}:${userId}`, Date.now());
const wasSelf = (kind, userId) => Date.now() - (recent.get(`${kind}:${userId}`) ?? 0) < 20_000;

// ---------- sprawy ----------
function reserveCase(fields) {
  const d = data();
  const rec = { id: d.nextCase++, createdAt: Date.now(), active: true, ...fields };
  d.cases.push(rec);
  return rec;
}
function dropCase(rec) {
  const d = data();
  const i = d.cases.indexOf(rec);
  if (i !== -1) d.cases.splice(i, 1);
  if (d.nextCase === rec.id + 1) d.nextCase = rec.id;
}
const getCase = (id) => data().cases.find((c) => c.id === Number(id)) ?? null;

function endActive(userId, types, by, why) {
  let n = 0;
  for (const c of data().cases) {
    if (c.userId === userId && c.active && types.includes(c.type)) {
      Object.assign(c, { active: false, endedAt: Date.now(), endedBy: by, endReason: why });
      n++;
    }
  }
  return n;
}

// ---------- logi i DM ----------
async function sendLog(embed) {
  const id = cfg().logChannelId;
  if (!id) return;
  try {
    const ch = await client.channels.fetch(id);
    await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn('Moderacja: nie udało się wysłać logu:', short(err));
  }
}

function caseEmbed(c) {
  const m = META[c.type];
  const e = new EmbedBuilder()
    .setColor(m.color)
    .setTitle(`${m.emoji} ${m.label} · sprawa #${c.id}`)
    .addFields(
      { name: 'Użytkownik', value: `<@${c.userId}> (\`${c.username ?? '?'}\`, \`${c.userId}\`)` },
      { name: 'Moderator', value: c.moderatorId ? `<@${c.moderatorId}>` : `\`${c.moderatorName}\``, inline: true },
      { name: 'Powód', value: String(c.reason).slice(0, 1000) },
    )
    .setTimestamp(c.createdAt);
  if (c.expiresAt) e.addFields({ name: 'Do', value: `${stamp(c.expiresAt, 'f')} (${stamp(c.expiresAt)})`, inline: true });
  if (c.source === 'external') e.setFooter({ text: 'Akcja wykonana poza botem (wykryta w logu zdarzeń)' });
  else if (c.dmStatus) e.setFooter({ text: `DM: ${{ sent: 'wysłano', failed: 'nie udało się (zablokowane DM)', off: 'wyłączone' }[c.dmStatus] ?? c.dmStatus}` });
  return e;
}

function dmEmbed(c) {
  const s = cfg();
  const g = guild();
  const m = META[c.type];
  const desc = {
    warn: 'Otrzymałeś **ostrzeżenie**.',
    timeout: 'Zostałeś **wyciszony (timeout)**.',
    untimeout: 'Twój **timeout został zdjęty**.',
    kick: 'Zostałeś **wyrzucony** z serwera.',
    ban: 'Zostałeś **zbanowany** na serwerze.',
    tempban: 'Zostałeś **tymczasowo zbanowany** na serwerze.',
    unban: 'Zostałeś **odbanowany**.',
  }[c.type];
  const e = new EmbedBuilder()
    .setColor(m.color)
    .setTitle(`${m.emoji} ${g?.name ?? 'Serwer'} – ${m.label}`)
    .setDescription(desc)
    .addFields({ name: 'Powód', value: String(c.reason).slice(0, 1000) })
    .setFooter({ text: `Sprawa #${c.id}` })
    .setTimestamp();
  if (c.expiresAt) e.addFields({ name: c.type === 'timeout' ? 'Timeout do' : 'Ban do', value: stamp(c.expiresAt, 'f') });
  if (s.dmShowModerator && c.moderatorName && c.source !== 'panel') e.addFields({ name: 'Moderator', value: c.moderatorName, inline: true });
  if (s.appealText && ['ban', 'tempban', 'kick', 'timeout'].includes(c.type)) e.addFields({ name: 'Odwołanie', value: s.appealText.slice(0, 1000) });
  return e;
}

async function sendDm(user, c) {
  try {
    await user.send({ embeds: [dmEmbed(c)] });
    return 'sent';
  } catch {
    return 'failed';
  }
}

// ---------- główna funkcja wykonująca kary ----------
/**
 * @param {{type: string, userId: string, reason?: string, durationMs?: number, dm?: boolean, deleteDays?: number,
 *   moderator: {id: string|null, name: string, source: 'discord'|'panel', member?: any}}} o
 */
async function execute(o) {
  const s = cfg();
  const g = guild();
  if (!g) return fail('Bota nie ma na serwerze.');
  const type = o.type;
  if (!META[type]) return fail('Nieznany typ akcji.');
  if (!SNOWFLAKE.test(o.userId ?? '')) return fail('Nieprawidłowe ID użytkownika.');
  const reasonIn = (o.reason ?? '').trim();
  if (!reasonIn && s.requireReason && ['warn', 'timeout', 'kick', 'ban', 'tempban'].includes(type)) return fail('Powód jest wymagany.');
  const reason = (reasonIn || s.defaultReason).slice(0, 900);
  if (o.userId === client.user.id) return fail('Nie mogę ukarać samego siebie.');
  if (o.userId === g.ownerId) return fail('Nie można ukarać właściciela serwera.');

  const user = await fetchUser(o.userId);
  if (!user) return fail('Nie znaleziono takiego użytkownika na Discordzie.');
  const member = await g.members.fetch(o.userId).catch(() => null);

  if (member && o.moderator.member && o.moderator.id !== g.ownerId) {
    if (member.roles.highest.position >= o.moderator.member.roles.highest.position) return fail('Ta osoba ma rolę równą lub wyższą niż Twoja.');
  }
  if (o.moderator.id && o.moderator.id === o.userId) return fail('Nie możesz ukarać samego siebie.');

  let durationMs = o.durationMs ?? null;
  if (type === 'timeout') {
    if (!member) return fail('Użytkownik nie jest na serwerze – nie można dać timeoutu.');
    if (!durationMs || durationMs < 5000 || durationMs > MAX_TIMEOUT) return fail('Czas timeoutu: od 5 sekund do 28 dni.');
    if (!member.moderatable) return fail('Bot nie może wyciszyć tej osoby (jej rola jest wyżej niż rola bota albo to administrator).');
  }
  if (type === 'tempban' && (!durationMs || durationMs < 60_000 || durationMs > 365 * DAY)) return fail('Czas bana: od 1 minuty do 365 dni.');
  if (type === 'kick') {
    if (!member) return fail('Użytkownik nie jest na serwerze.');
    if (!member.kickable) return fail('Bot nie może wyrzucić tej osoby (jej rola jest wyżej niż rola bota).');
  }
  if ((type === 'ban' || type === 'tempban') && member && !member.bannable) return fail('Bot nie może zbanować tej osoby (jej rola jest wyżej niż rola bota).');
  if (type === 'untimeout') {
    if (!member) return fail('Użytkownik nie jest na serwerze.');
    if (!member.communicationDisabledUntilTimestamp || member.communicationDisabledUntilTimestamp < Date.now()) return fail('Ta osoba nie ma aktywnego timeoutu.');
  }
  if (type === 'unban') {
    const ban = await g.bans.fetch(o.userId).catch(() => null);
    if (!ban) return fail('Ta osoba nie jest zbanowana.');
  }

  const rec = reserveCase({
    type,
    userId: o.userId,
    username: user.username,
    moderatorId: o.moderator.id ?? null,
    moderatorName: o.moderator.name,
    source: o.moderator.source,
    reason,
    expiresAt: type === 'timeout' || type === 'tempban' ? Date.now() + durationMs : null,
    dmStatus: 'off',
    active: ['timeout', 'ban', 'tempban', 'warn'].includes(type),
  });
  const auditReason = `[${o.moderator.name}] ${reason}`.slice(0, 500);
  const wantDm = o.dm !== false && s.dmEnabled && type !== 'unban';
  try {
    if (wantDm && ['kick', 'ban', 'tempban'].includes(type)) rec.dmStatus = await sendDm(user, rec); // przed akcją – po niej DM bywa niemożliwy
    switch (type) {
      case 'warn':
        break;
      case 'timeout':
        markSelf('timeout', o.userId);
        await member.timeout(durationMs, auditReason);
        break;
      case 'untimeout':
        markSelf('timeout', o.userId);
        await member.timeout(null, auditReason);
        endActive(o.userId, ['timeout'], o.moderator.name, 'zdjęty ręcznie');
        break;
      case 'kick':
        markSelf('kick', o.userId);
        await member.kick(auditReason);
        break;
      case 'ban':
      case 'tempban': {
        markSelf('ban', o.userId);
        const days = Math.min(7, Math.max(0, o.deleteDays ?? s.banDeleteDays ?? 0));
        await g.members.ban(o.userId, { reason: auditReason, deleteMessageSeconds: days * 86400 });
        break;
      }
      case 'unban':
        markSelf('unban', o.userId);
        await g.members.unban(o.userId, auditReason);
        endActive(o.userId, ['ban', 'tempban'], o.moderator.name, 'odbanowany ręcznie');
        break;
      default:
    }
  } catch (err) {
    dropCase(rec);
    return fail(`Discord odrzucił akcję: ${short(err)}`);
  }
  if (wantDm && ['warn', 'timeout', 'untimeout'].includes(type)) rec.dmStatus = await sendDm(user, rec);
  if (type === 'untimeout' || type === 'unban') rec.active = false;
  db.save();
  console.log(`[mod] #${rec.id} ${type} ${rec.username} (${rec.userId}) przez ${rec.moderatorName}`);
  await sendLog(caseEmbed(rec));
  return { ok: true, case: rec, msg: `${META[type].emoji} ${META[type].label} #${rec.id} dla ${user.username}.` };
}

/** Cofa karę z danej sprawy (unban / zdjęcie timeoutu / usunięcie warnu). */
async function revertCase(id, moderator) {
  const c = getCase(id);
  if (!c) return fail('Nie ma takiej sprawy.');
  if (!c.active) return fail('Ta sprawa jest już nieaktywna.');
  if (c.type === 'warn') {
    Object.assign(c, { active: false, endedAt: Date.now(), endedBy: moderator.name, endReason: 'usunięte' });
    db.save();
    await sendLog(new EmbedBuilder().setColor(0x57f287).setTitle(`🗑️ Usunięto ostrzeżenie · sprawa #${c.id}`).setDescription(`<@${c.userId}> – usunął: ${moderator.id ? `<@${moderator.id}>` : moderator.name}`).setTimestamp());
    return { ok: true, msg: `Ostrzeżenie #${c.id} usunięte.` };
  }
  if (c.type === 'ban' || c.type === 'tempban') return execute({ type: 'unban', userId: c.userId, reason: `Cofnięcie sprawy #${c.id}`, moderator });
  if (c.type === 'timeout') {
    const r = await execute({ type: 'untimeout', userId: c.userId, reason: `Cofnięcie sprawy #${c.id}`, moderator });
    if (!r.ok) {
      // timeout mógł już wygasnąć albo zostać zdjęty poza botem
      Object.assign(c, { active: false, endedAt: Date.now(), endedBy: moderator.name, endReason: 'wygasł / zdjęty' });
      db.save();
    }
    return r;
  }
  return fail('Tego typu sprawy nie da się cofnąć.');
}

function editReason(id, reason, by) {
  const c = getCase(id);
  if (!c) return fail('Nie ma takiej sprawy.');
  const r = String(reason ?? '').trim().slice(0, 900);
  if (!r) return fail('Powód nie może być pusty.');
  (c.edits ??= []).push({ at: Date.now(), by, old: c.reason });
  c.reason = r;
  db.save();
  return { ok: true, msg: `Zmieniono powód sprawy #${c.id}.` };
}

// ---------- notatki ----------
function addNote(userId, text, by) {
  if (!SNOWFLAKE.test(userId ?? '')) return fail('Nieprawidłowe ID użytkownika.');
  const t = String(text ?? '').trim().slice(0, 1000);
  if (!t) return fail('Notatka jest pusta.');
  const d = data();
  const list = (d.notes[userId] ??= []);
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: t, by, at: Date.now() });
  db.save();
  return { ok: true, msg: 'Dodano notatkę.' };
}
function delNote(userId, noteId) {
  const list = data().notes[userId];
  const i = list?.findIndex((n) => n.id === noteId) ?? -1;
  if (i === -1) return fail('Nie znaleziono notatki.');
  list.splice(i, 1);
  if (!list.length) delete data().notes[userId];
  db.save();
  return { ok: true, msg: 'Notatka usunięta.' };
}
const notesOf = (userId) => data().notes[userId] ?? [];

// ---------- narzędzia kanałów ----------
async function textChannel(id) {
  const ch = await client.channels.fetch(id).catch(() => null);
  if (!ch || ch.guildId !== gid || !ch.isTextBased() || !ch.messages) return null;
  return ch;
}

async function purge({ channelId, amount, userId, moderator }) {
  const ch = await textChannel(channelId);
  if (!ch) return fail('Nie znaleziono kanału tekstowego.');
  const n = Math.min(100, Math.max(1, Number(amount) || 0));
  try {
    let deleted;
    if (userId) {
      const msgs = (await ch.messages.fetch({ limit: 100 })).filter((m) => m.author.id === userId);
      deleted = await ch.bulkDelete([...msgs.values()].slice(0, n), true);
    } else {
      deleted = await ch.bulkDelete(n, true);
    }
    await sendLog(new EmbedBuilder().setColor(0x5865f2).setTitle('🧹 Purge').setDescription(`Usunięto **${deleted.size}** wiadomości na <#${channelId}>${userId ? ` (od <@${userId}>)` : ''}.\nModerator: ${moderator.id ? `<@${moderator.id}>` : moderator.name}`).setTimestamp());
    return { ok: true, msg: `Usunięto wiadomości: ${deleted.size} (Discord nie kasuje zbiorczo wiadomości starszych niż 14 dni).` };
  } catch (err) {
    return fail(`Nie udało się: ${short(err)}`);
  }
}

async function slowmode({ channelId, seconds, moderator }) {
  const ch = await textChannel(channelId);
  if (!ch?.setRateLimitPerUser) return fail('Nie znaleziono kanału tekstowego.');
  const sec = Math.min(21600, Math.max(0, Number(seconds) || 0));
  try {
    await ch.setRateLimitPerUser(sec, `[${moderator.name}] slowmode`);
    await sendLog(new EmbedBuilder().setColor(0x5865f2).setTitle('🐌 Slowmode').setDescription(`<#${channelId}>: **${sec ? `${sec} s` : 'wyłączony'}**\nModerator: ${moderator.id ? `<@${moderator.id}>` : moderator.name}`).setTimestamp());
    return { ok: true, msg: sec ? `Slowmode ${sec} s.` : 'Slowmode wyłączony.' };
  } catch (err) {
    return fail(`Nie udało się: ${short(err)}`);
  }
}

async function lockChannel({ channelId, lock, reason, moderator }) {
  const ch = await textChannel(channelId);
  if (!ch?.permissionOverwrites) return fail('Nie znaleziono kanału tekstowego.');
  try {
    await ch.permissionOverwrites.edit(guild().roles.everyone, { SendMessages: lock ? false : null }, { reason: `[${moderator.name}] ${reason || (lock ? 'lock' : 'unlock')}`.slice(0, 500) });
    await sendLog(new EmbedBuilder().setColor(lock ? 0xed4245 : 0x57f287).setTitle(lock ? '🔒 Kanał zablokowany' : '🔓 Kanał odblokowany').setDescription(`<#${channelId}>${reason ? `\nPowód: ${reason}` : ''}\nModerator: ${moderator.id ? `<@${moderator.id}>` : moderator.name}`).setTimestamp());
    return { ok: true, msg: lock ? 'Kanał zablokowany dla @everyone.' : 'Kanał odblokowany.' };
  } catch (err) {
    return fail(`Nie udało się: ${short(err)}`);
  }
}

// ---------- podsumowanie użytkownika (komenda /sprawdz i profil w panelu) ----------
function summarize(userId) {
  const cases = data().cases.filter((c) => c.userId === userId);
  const count = (t) => cases.filter((c) => c.type === t).length;
  const warns = cases.filter((c) => c.type === 'warn' && c.active).length;
  const bans = count('ban') + count('tempban');
  const timeouts = count('timeout');
  const kicks = count('kick');
  const score = warns * 2 + timeouts * 2 + kicks * 3 + bans * 5;
  const risk = score === 0 ? { icon: '⚪', label: 'Brak historii' } : score < 4 ? { icon: '🟡', label: 'Niskie' } : score < 8 ? { icon: '🟠', label: 'Średnie' } : { icon: '🔴', label: 'Wysokie' };
  return { cases, warns, bans, timeouts, kicks, notes: notesOf(userId).length, risk, score };
}

// ---------- komendy slash ----------
function buildCommands() {
  const b = (name) => new SlashCommandBuilder().setName(name).setDescription(CMD_DESC[name]).setContexts(InteractionContextType.Guild);
  const user = (c, desc = 'Użytkownik') => c.addUserOption((o) => o.setName('uzytkownik').setDescription(desc).setRequired(true));
  const reason = (c) => c.addStringOption((o) => o.setName('powod').setDescription('Powód').setMaxLength(900));
  const dm = (c) => c.addBooleanOption((o) => o.setName('dm').setDescription('Wysłać DM do użytkownika? (domyślnie tak)'));
  const del = (c) => c.addIntegerOption((o) => o.setName('usun_wiadomosci').setDescription('Usuń jego wiadomości z ostatnich X dni (0–7)').setMinValue(0).setMaxValue(7));
  const time = (c, d) => c.addStringOption((o) => o.setName('czas').setDescription(d).setRequired(true).setMaxLength(10));
  const chan = (c, req = false) => c.addChannelOption((o) => o.setName('kanal').setDescription('Kanał (domyślnie obecny)').setRequired(req));
  return [
    dm(del(reason(user(b('ban'))))),
    dm(del(reason(time(user(b('tempban')), 'Czas bana, np. 12h, 3d, 2w')))),
    reason(b('unban').addStringOption((o) => o.setName('uzytkownik').setDescription('ID użytkownika lub @wzmianka').setRequired(true))),
    dm(reason(user(b('kick')))),
    dm(reason(user(b('warn')))),
    user(b('warny')),
    reason(b('usunwarn').addIntegerOption((o) => o.setName('numer').setDescription('Numer sprawy z ostrzeżeniem').setRequired(true).setMinValue(1))),
    dm(reason(time(user(b('timeout')), 'Czas, np. 30m, 2h, 7d (maks. 28 dni)'))),
    reason(user(b('untimeout'))),
    user(b('historia')),
    b('kara').addIntegerOption((o) => o.setName('numer').setDescription('Numer sprawy').setRequired(true).setMinValue(1)),
    user(b('notatka')).addStringOption((o) => o.setName('tresc').setDescription('Treść notatki').setRequired(true).setMaxLength(1000)),
    user(b('sprawdz')),
    b('purge')
      .addIntegerOption((o) => o.setName('ilosc').setDescription('Ile wiadomości (1–100)').setRequired(true).setMinValue(1).setMaxValue(100))
      .addUserOption((o) => o.setName('uzytkownik').setDescription('Tylko wiadomości tego użytkownika (z ostatnich 100)')),
    chan(b('slowmode').addIntegerOption((o) => o.setName('sekundy').setDescription('0 = wyłącz, maks. 21600').setRequired(true).setMinValue(0).setMaxValue(21600))),
    reason(chan(b('lock'))),
    reason(chan(b('unlock'))),
  ].map((c) => c.toJSON());
}

function allowedFor(i, cmd) {
  const m = i.member;
  if (!m) return false;
  if (i.guild.ownerId === i.user.id) return true;
  if (m.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const roles = cfg().roles?.[cmd] ?? [];
  if (roles.length) return m.roles.cache.some((r) => roles.includes(r.id));
  return m.permissions.has(PermissionFlagsBits[CMD_PERMS[cmd]]);
}

const eph = MessageFlags.Ephemeral;
const modOf = (i) => ({ id: i.user.id, name: i.user.username, source: 'discord', member: i.member });

/** Embed z listą ostrzeżeń użytkownika (wspólny dla /warny i 3warnings). */
function warnListEmbed(u) {
  const warns = data().cases.filter((c) => c.userId === u.id && c.type === 'warn');
  const active = warns.filter((c) => c.active);
  const text = warns.length ? warns.slice(-15).reverse().map(line).join('\n') : 'Brak ostrzeżeń.';
  return new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle(`⚠️ Ostrzeżenia: ${u.username}`)
    .setDescription(`Aktywnych: **${active.length}** (łącznie ${warns.length})\n\n${text}`.slice(0, 4000));
}

const warningsList = (i) => ({ ok: true, msg: '', embed: warnListEmbed(i.options.getUser('uzytkownik', true)) });

/** Usuwa wszystkie aktywne ostrzeżenia użytkownika (3clearwarnings). */
async function clearWarns(user, moderator) {
  const active = data().cases.filter((c) => c.userId === user.id && c.type === 'warn' && c.active);
  if (!active.length) return { ok: true, msg: `**${user.username}** nie ma aktywnych ostrzeżeń.` };
  const now = Date.now();
  for (const c of active) Object.assign(c, { active: false, endedAt: now, endedBy: moderator.name, endReason: 'wyczyszczone' });
  db.save();
  await sendLog(
    new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle('🧽 Wyczyszczono ostrzeżenia')
      .setDescription(`<@${user.id}> (\`${user.username}\`, \`${user.id}\`) – usunięto **${active.length}** aktywnych ostrzeżeń.\nModerator: ${moderator.id ? `<@${moderator.id}>` : moderator.name}`)
      .setTimestamp(),
  );
  return { ok: true, msg: `Wyczyszczono **${active.length}** aktywnych ostrzeżeń użytkownika **${user.username}**.` };
}

async function replyResult(i, r) {
  if (!r.ok) return i.editReply({ content: `❌ ${r.msg}` });
  return i.editReply(r.case ? { embeds: [caseEmbed(r.case)] } : { content: `✅ ${r.msg}` });
}

function line(c) {
  const m = META[c.type];
  return `**#${c.id}** ${m.emoji} ${m.label} · ${stamp(c.createdAt, 'd')} · ${String(c.reason).slice(0, 80)}${c.active ? '' : ' *(nieaktywna)*'}`;
}

const HANDLERS = {
  ban: (i) => execute({ type: 'ban', userId: i.options.getUser('uzytkownik', true).id, reason: i.options.getString('powod'), dm: i.options.getBoolean('dm') ?? true, deleteDays: i.options.getInteger('usun_wiadomosci') ?? undefined, moderator: modOf(i) }),
  tempban: (i) => {
    const ms = parseDuration(i.options.getString('czas', true));
    if (!ms) return fail('Zły format czasu. Przykłady: 30m, 12h, 3d, 2w.');
    return execute({ type: 'tempban', userId: i.options.getUser('uzytkownik', true).id, durationMs: ms, reason: i.options.getString('powod'), dm: i.options.getBoolean('dm') ?? true, deleteDays: i.options.getInteger('usun_wiadomosci') ?? undefined, moderator: modOf(i) });
  },
  unban: (i) => {
    const id = (i.options.getString('uzytkownik', true).match(/\d{15,22}/) ?? [])[0];
    if (!id) return fail('Podaj ID użytkownika (lub wzmiankę).');
    return execute({ type: 'unban', userId: id, reason: i.options.getString('powod'), moderator: modOf(i) });
  },
  kick: (i) => execute({ type: 'kick', userId: i.options.getUser('uzytkownik', true).id, reason: i.options.getString('powod'), dm: i.options.getBoolean('dm') ?? true, moderator: modOf(i) }),
  warn: (i) => execute({ type: 'warn', userId: i.options.getUser('uzytkownik', true).id, reason: i.options.getString('powod'), dm: i.options.getBoolean('dm') ?? true, moderator: modOf(i) }),
  timeout: (i) => {
    const ms = parseDuration(i.options.getString('czas', true));
    if (!ms) return fail('Zły format czasu. Przykłady: 30m, 2h, 7d.');
    return execute({ type: 'timeout', userId: i.options.getUser('uzytkownik', true).id, durationMs: ms, reason: i.options.getString('powod'), dm: i.options.getBoolean('dm') ?? true, moderator: modOf(i) });
  },
  untimeout: (i) => execute({ type: 'untimeout', userId: i.options.getUser('uzytkownik', true).id, reason: i.options.getString('powod'), moderator: modOf(i) }),
  usunwarn: (i) => {
    const c = getCase(i.options.getInteger('numer', true));
    if (!c || c.type !== 'warn') return fail('Sprawa o tym numerze nie jest ostrzeżeniem.');
    return revertCase(c.id, modOf(i));
  },
  warny: (i) => warningsList(i),
  warnings: (i) => warningsList(i),
  clearwarnings: (i) => clearWarns(i.options.getUser('uzytkownik', true), modOf(i)),
  modlog: (i) => {
    const u = i.options.getUser('uzytkownik', true);
    const cases = data().cases.filter((c) => c.userId === u.id).slice(-20).reverse();
    const text = cases.length
      ? cases
          .map((c) => {
            const m = META[c.type];
            const mod = c.moderatorId ? `<@${c.moderatorId}>` : `\`${c.moderatorName ?? '?'}\``;
            const status = c.active ? 'aktywna' : `nieaktywna${c.endReason ? ` (${c.endReason})` : ''}`;
            return `**#${c.id}** ${m.emoji} ${m.label} · ${stamp(c.createdAt, 'd')} · ${mod} · ${status}\n> ${String(c.reason).slice(0, 160)}`;
          })
          .join('\n')
          .slice(0, 3900)
      : 'Brak wpisów w historii.';
    return {
      ok: true,
      msg: '',
      embed: new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`🗒️ Modlog: ${u.username}`)
        .setThumbnail(u.displayAvatarURL())
        .setDescription(text)
        .setFooter({ text: `Spraw: ${cases.length}` }),
    };
  },
  historia: (i) => {
    const u = i.options.getUser('uzytkownik', true);
    const s = summarize(u.id);
    const text = s.cases.length ? s.cases.slice(-15).reverse().map(line).join('\n') : 'Brak kar.';
    return { ok: true, msg: '', embed: new EmbedBuilder().setColor(0x5865f2).setTitle(`📜 Historia: ${u.username}`).setDescription(`Ostrzeżenia: **${s.warns}** · timeouty: **${s.timeouts}** · kicki: **${s.kicks}** · bany: **${s.bans}**\n\n${text}`.slice(0, 4000)) };
  },
  kara: (i) => {
    const c = getCase(i.options.getInteger('numer', true));
    return c ? { ok: true, msg: '', embed: caseEmbed(c).addFields({ name: 'Status', value: c.active ? 'aktywna' : `nieaktywna${c.endReason ? ` (${c.endReason})` : ''}`, inline: true }) } : fail('Nie ma takiej sprawy.');
  },
  notatka: (i) => addNote(i.options.getUser('uzytkownik', true).id, i.options.getString('tresc', true), i.user.username),
  sprawdz: async (i) => {
    const u = i.options.getUser('uzytkownik', true);
    const s = summarize(u.id);
    const member = await guild().members.fetch(u.id).catch(() => null);
    const e = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`🔎 ${u.username}`)
      .setThumbnail(u.displayAvatarURL())
      .addFields(
        { name: 'Konto utworzone', value: stamp(u.createdTimestamp), inline: true },
        { name: 'Dołączył', value: member?.joinedTimestamp ? stamp(member.joinedTimestamp) : 'nie ma na serwerze', inline: true },
        { name: 'Ryzyko', value: `${s.risk.icon} ${s.risk.label}`, inline: true },
        { name: 'Kary', value: `⚠️ ${s.warns} aktywnych ostrzeżeń · ⏳ ${s.timeouts} timeoutów · 👢 ${s.kicks} kicków · 🔨 ${s.bans} banów`, inline: false },
        { name: 'Notatki', value: String(s.notes), inline: true },
      );
    if (member?.communicationDisabledUntilTimestamp > Date.now()) e.addFields({ name: 'Timeout do', value: stamp(member.communicationDisabledUntilTimestamp, 'f'), inline: true });
    const notes = notesOf(u.id).slice(-3);
    if (notes.length) e.addFields({ name: 'Ostatnie notatki', value: notes.map((n) => `• ${n.text.slice(0, 150)} *(${n.by})*`).join('\n').slice(0, 1000) });
    return { ok: true, msg: '', embed: e };
  },
  purge: (i) => purge({ channelId: i.channelId, amount: i.options.getInteger('ilosc', true), userId: i.options.getUser('uzytkownik')?.id, moderator: modOf(i) }),
  slowmode: (i) => slowmode({ channelId: (i.options.getChannel('kanal') ?? i.channel).id, seconds: i.options.getInteger('sekundy', true), moderator: modOf(i) }),
  lock: (i) => lockChannel({ channelId: (i.options.getChannel('kanal') ?? i.channel).id, lock: true, reason: i.options.getString('powod'), moderator: modOf(i) }),
  unlock: (i) => lockChannel({ channelId: (i.options.getChannel('kanal') ?? i.channel).id, lock: false, reason: i.options.getString('powod'), moderator: modOf(i) }),
};

async function onInteraction(i) {
  if (!i.isChatInputCommand() || i.guildId !== gid || !HANDLERS[i.commandName]) return;
  try {
    if (!allowedFor(i, i.commandName)) {
      return await i.reply({ content: '⛔ Nie masz uprawnień do tej komendy.', flags: eph });
    }
    await i.deferReply({ flags: eph });
    const r = await HANDLERS[i.commandName](i);
    if (r.embed) return await i.editReply({ embeds: [r.embed] });
    return await replyResult(i, r);
  } catch (err) {
    console.error('Moderacja: błąd komendy', i.commandName, err);
    const msg = { content: '❌ Coś poszło nie tak.' };
    if (i.deferred || i.replied) await i.editReply(msg).catch(() => {});
    else await i.reply({ ...msg, flags: eph }).catch(() => {});
  }
}

/** Dodaje/aktualizuje tylko NASZE komendy (nie rusza komend z index.js). */
async function ensureCommands() {
  const g = guild();
  if (!g) return;
  try {
    const existing = await g.commands.fetch();
    let created = 0;
    let edited = 0;
    for (const json of buildCommands()) {
      const found = existing.find((c) => c.name === json.name);
      if (!found) {
        await g.commands.create(json);
        created++;
      } else if (!found.equals(json, true)) {
        await g.commands.edit(found.id, json);
        edited++;
      }
    }
    console.log(`🛡️ Moderacja: komendy gotowe (nowe: ${created}, zaktualizowane: ${edited})`);
  } catch (err) {
    console.warn('Moderacja: nie udało się zarejestrować komend:', short(err));
  }
}

// ---------- wygasanie kar i zdarzenia zewnętrzne ----------
async function expiryTick() {
  const g = guild();
  if (!g) return;
  const now = Date.now();
  let changed = false;
  for (const c of data().cases) {
    if (!c.active || !c.expiresAt || c.expiresAt > now) continue;
    if (c.type === 'timeout') {
      Object.assign(c, { active: false, endedAt: c.expiresAt, endedBy: 'system', endReason: 'wygasł' });
      changed = true;
    } else if (c.type === 'tempban') {
      try {
        markSelf('unban', c.userId);
        await g.members.unban(c.userId, `[auto] koniec bana czasowego #${c.id}`);
      } catch (err) {
        if (err?.code !== 10026) {
          console.warn(`Moderacja: nie udało się zdjąć bana #${c.id}:`, short(err));
          continue; // spróbujemy ponownie przy kolejnym przebiegu
        }
      }
      Object.assign(c, { active: false, endedAt: now, endedBy: 'system', endReason: 'koniec bana czasowego' });
      const rec = reserveCase({ type: 'unban', userId: c.userId, username: c.username, moderatorId: null, moderatorName: 'system (auto)', source: 'system', reason: `Koniec bana czasowego #${c.id}`, expiresAt: null, dmStatus: 'off', active: false });
      changed = true;
      await sendLog(caseEmbed(rec));
    }
  }
  if (changed) db.save();
}

async function auditEntry(types, targetId) {
  const g = guild();
  for (const type of types) {
    const logs = await g.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
    const e = logs?.entries.find((x) => x.target?.id === targetId && Date.now() - x.createdTimestamp < 20_000);
    if (e) return { entry: e, type };
  }
  return null;
}

async function onMemberRemove(member) {
  if (member.guild.id !== gid || !cfg().logExternal) return;
  await new Promise((r) => setTimeout(r, 2500));
  if (wasSelf('kick', member.id) || wasSelf('ban', member.id)) return;
  const found = await auditEntry([AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberKick], member.id);
  if (!found || found.entry.executorId === client.user.id) return;
  const isBan = found.type === AuditLogEvent.MemberBanAdd;
  const exec = found.entry.executor;
  const rec = reserveCase({
    type: isBan ? 'ban' : 'kick',
    userId: member.id,
    username: member.user?.username ?? null,
    moderatorId: exec?.id ?? null,
    moderatorName: exec?.username ?? 'nieznany',
    source: 'external',
    reason: found.entry.reason || 'Brak powodu (akcja poza botem)',
    expiresAt: null,
    dmStatus: 'off',
    active: isBan,
  });
  db.save();
  await sendLog(caseEmbed(rec));
}

async function onMemberUpdate(oldM, newM) {
  if (newM.guild.id !== gid) return;
  const before = oldM.communicationDisabledUntilTimestamp ?? 0;
  const after = newM.communicationDisabledUntilTimestamp ?? 0;
  if (after > Date.now() && after !== before && cfg().logExternal) {
    await new Promise((r) => setTimeout(r, 1500));
    if (wasSelf('timeout', newM.id)) return;
    const found = await auditEntry([AuditLogEvent.MemberUpdate], newM.id);
    if (!found || found.entry.executorId === client.user.id) return;
    const exec = found.entry.executor;
    const rec = reserveCase({ type: 'timeout', userId: newM.id, username: newM.user.username, moderatorId: exec?.id ?? null, moderatorName: exec?.username ?? 'nieznany', source: 'external', reason: found.entry.reason || 'Brak powodu (akcja poza botem)', expiresAt: after, dmStatus: 'off', active: true });
    db.save();
    await sendLog(caseEmbed(rec));
  } else if (!after && before > Date.now() && !wasSelf('timeout', newM.id)) {
    if (endActive(newM.id, ['timeout'], 'poza botem', 'zdjęty poza botem')) db.save();
  }
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
  client.on(Events.InteractionCreate, (i) => onInteraction(i));
  client.on(Events.GuildMemberRemove, (m) => onMemberRemove(m).catch((e) => console.warn('Moderacja (usunięcie):', short(e))));
  client.on(Events.GuildMemberUpdate, (a, b) => onMemberUpdate(a, b).catch((e) => console.warn('Moderacja (aktualizacja):', short(e))));
  // index.js nadpisuje komendy przy starcie, więc dokładamy swoje chwilę później i sprawdzamy ponownie
  setTimeout(ensureCommands, 12_000).unref?.();
  setTimeout(ensureCommands, 75_000).unref?.();
  setTimeout(() => expiryTick().catch(() => {}), 20_000).unref?.();
  setInterval(() => expiryTick().catch((e) => console.warn('Moderacja (wygasanie):', short(e))), 30_000).unref?.();
}

module.exports = {
  start, cfg, data, META, DEFAULTS, CMD_PERMS, CMD_DESC, DAY, MAX_TIMEOUT, buildCommands,
  execute, revertCase, editReason, addNote, delNote, notesOf, getCase, summarize,
  purge, slowmode, lockChannel, parseDuration, fmtDuration, expiryTick, fetchUser, guild, stamp,
  HANDLERS, allowedFor, replyResult, warnListEmbed, clearWarns,
};
