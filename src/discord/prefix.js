// prefix.js: komendy tekstowe z prefiksem (domyślnie „3”): 3lvl oraz wersje moderacji, np. 3ban @osoba powód.
// Działają równolegle do komend slash i korzystają z TEJ SAMEJ logiki (uprawnienia, hierarchia ról, DM, logi, sprawy).
// Wymagają uprzywilejowanego intentu „Message Content” (Developer Portal → Bot). Wyłączysz je: PREFIX_COMMANDS=0 w .env.
const { Events, EmbedBuilder } = require('discord.js');

let client = null;
let gid = null;
const PREFIX = process.env.PREFIX_CHAR || '3';
const short = (e) => String(e?.message ?? e).slice(0, 120);

// Schemat argumentów: u = użytkownik (wzmianka lub ID), t = czas, r = reszta jako powód (opcjonalny),
// n = liczba, s = tekst/ID (jedno słowo), x = reszta jako tekst (wymagany), u? = opcjonalny użytkownik.
const SCHEMA = {
  ban: { args: [['u', 'uzytkownik'], ['r', 'powod']], usage: 'ban @osoba [powód]' },
  tempban: { args: [['u', 'uzytkownik'], ['t', 'czas'], ['r', 'powod']], usage: 'tempban @osoba 3d [powód]' },
  unban: { args: [['s', 'uzytkownik'], ['r', 'powod']], usage: 'unban ID [powód]' },
  kick: { args: [['u', 'uzytkownik'], ['r', 'powod']], usage: 'kick @osoba [powód]' },
  warn: { args: [['u', 'uzytkownik'], ['r', 'powod']], usage: 'warn @osoba [powód]' },
  warny: { args: [['u', 'uzytkownik']], usage: 'warny @osoba', quiet: true },
  usunwarn: { args: [['n', 'numer']], usage: 'usunwarn numer' },
  timeout: { args: [['u', 'uzytkownik'], ['t', 'czas'], ['r', 'powod']], usage: 'timeout @osoba 30m [powód]' },
  untimeout: { args: [['u', 'uzytkownik'], ['r', 'powod']], usage: 'untimeout @osoba [powód]' },
  historia: { args: [['u', 'uzytkownik']], usage: 'historia @osoba', quiet: true },
  kara: { args: [['n', 'numer']], usage: 'kara numer', quiet: true },
  notatka: { args: [['u', 'uzytkownik'], ['x', 'tresc']], usage: 'notatka @osoba treść' },
  sprawdz: { args: [['u', 'uzytkownik']], usage: 'sprawdz @osoba', quiet: true },
  purge: { args: [['n', 'ilosc'], ['u?', 'uzytkownik']], usage: 'purge 20 [@osoba]' },
  slowmode: { args: [['n', 'sekundy']], usage: 'slowmode sekundy' },
  lock: { args: [['r', 'powod']], usage: 'lock [powód]' },
  unlock: { args: [['r', 'powod']], usage: 'unlock [powód]' },
  warnings: { args: [['u', 'uzytkownik']], usage: 'warnings @osoba', quiet: true },
  clearwarnings: { args: [['u', 'uzytkownik']], usage: 'clearwarnings @osoba' },
  modlog: { args: [['u', 'uzytkownik']], usage: 'modlog @osoba' },
};

const idOf = (tok) => (String(tok ?? '').match(/^<@!?(\d{15,22})>$|^(\d{15,22})$/) ?? []).slice(1).find(Boolean) ?? null;

// ---------- komendy leveli i XP (prefiks „3”) ----------
const LEVEL_SCHEMA = {
  rank: { args: [['u?', 'uzytkownik']], usage: 'rank [@osoba]', desc: 'poziom, XP i postęp do kolejnego poziomu' },
  top: { args: [['n?', 'strona']], usage: 'top [strona]', desc: 'ranking użytkowników' },
  addxp: { args: [['u', 'uzytkownik'], ['n', 'ilosc']], usage: 'addxp @osoba ilość', desc: 'dodaje XP', manage: true },
  setlevel: { args: [['u', 'uzytkownik'], ['n', 'poziom']], usage: 'setlevel @osoba poziom', desc: 'ustawia poziom', manage: true },
  resetlevel: { args: [['u', 'uzytkownik']], usage: 'resetlevel @osoba', desc: 'resetuje postęp gracza', manage: true },
  levelrole: { args: [['x', 'argumenty']], usage: 'levelrole list | add <poziom> <rola> | remove <poziom>', desc: 'role-nagrody za poziomy', manage: true },
  levelconfig: { args: [['r', 'argumenty']], usage: 'levelconfig [klucz wartość]', desc: 'pokazuje lub zmienia ustawienia levelowania', manage: true },
  leveltoggle: { args: [], usage: 'leveltoggle', desc: 'włącza lub wyłącza levelowanie', manage: true },
};

const canManage = (member) =>
  !!member &&
  (member.guild?.ownerId === member.id || member.permissions.has('Administrator') || member.permissions.has('ManageGuild'));

/** Znajduje rolę po wzmiance, ID lub nazwie (dokładnej, potem po początku nazwy). */
async function findRole(message, token) {
  const guild = message.guild;
  const id = (String(token ?? '').match(/^<@&?(\d{15,22})>$|^(\d{15,22})$/) ?? []).slice(1).find(Boolean);
  if (id) return guild.roles.cache.get(id) ?? (await guild.roles.fetch(id).catch(() => null));
  const name = String(token ?? '').trim().toLowerCase();
  if (!name) return null;
  const all = guild.roles.cache.filter((r) => r.id !== guild.id);
  return all.find((r) => r.name.toLowerCase() === name) ?? all.find((r) => r.name.toLowerCase().startsWith(name)) ?? null;
}

const fmtWait = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 1440 ? `${Math.floor(m / 1440)} dni` : m >= 60 ? `${Math.floor(m / 60)} godz ${m % 60} min` : `${m} min`;
};

/** Podgląd aktualnych ustawień levelowania. */
function levelConfigEmbed(levels) {
  const c = levels.cfg();
  const guild = client?.guilds.cache.get(gid) ?? null;
  const nameOf = (id) => guild?.roles.cache.get(id)?.name ?? null;
  const rewards =
    [...c.rewards]
      .sort((a, b) => a.level - b.level)
      .map((r) => `poz. **${r.level}** → ${nameOf(r.roleId) ? `@${nameOf(r.roleId)}` : `<@&${r.roleId}>`}`)
      .join('\n') || 'brak';
  const modes = { channel: 'na kanale, na którym pisze', dm: 'w wiadomości prywatnej', fixed: 'na stałym kanale', off: 'wyłączone' };
  const event = c.event?.until && c.event.until > Date.now() ? `×${c.event.mult} przez ${fmtWait(c.event.until - Date.now())}` : 'brak';
  return new EmbedBuilder()
    .setColor(c.enabled ? 0x57f287 : 0x747f8d)
    .setTitle('⚙️ Ustawienia levelowania')
    .setDescription(
      [
        `Status: **${c.enabled ? 'włączone' : 'wyłączone'}**`,
        `XP za wiadomość: **${c.xpMin}–${c.xpMax}** · cooldown: **${c.cooldown} s**`,
        `Kanały głosowe: **${c.voice.enabled ? `${c.voice.perMinute} XP/min (min. ${c.voice.minUsers} os.)` : 'wyłączone'}**`,
        `Ogłaszanie awansów: **${modes[c.announce.mode] ?? c.announce.mode}**`,
        `Nagrody-role (${c.stackRewards ? 'kumulowane' : 'tylko najwyższa'}):\n${rewards}`,
        `Krzywa XP: need(n) = ${c.curve?.a ?? 5}n² + ${c.curve?.b ?? 50}n + ${c.curve?.c ?? 100}`,
        `Mnożnik wydarzenia: **${event}**`,
      ].join('\n').slice(0, 4000),
    )
    .setFooter({ text: `${PREFIX}levelconfig enabled|xpmin|xpmax|cooldown|stack|voice|voicemin|voicepermin|curve|event …` });
}

async function cmdLevelRole(message, text, levels, save) {
  const c = levels.cfg();
  const [sub = 'list', a1, ...restTok] = String(text ?? '').split(/\s+/).filter(Boolean);
  const listEmbed = () => {
    const rows = [...c.rewards].sort((a, b) => a.level - b.level);
    const body = rows.length ? rows.map((r) => `Poziom **${r.level}** → <@&${r.roleId}>`).join('\n') : 'Brak ról-nagród.';
    return new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('🎁 Role za poziomy')
      .setDescription(`${body}\n\n${c.stackRewards ? 'Role z niższych poziomów zostają.' : 'Zostaje tylko rola najwyższego poziomu.'}`.slice(0, 4000));
  };
  const reply = (payload) => message.reply({ ...payload, allowedMentions: { parse: [] } });
  if (sub === 'list') return reply({ embeds: [listEmbed()] });
  if (sub === 'add') {
    const level = Number(a1);
    if (!Number.isInteger(level) || level < 1 || level > 1000) {
      return message.reply({ content: `❌ Poziom: liczba całkowita 1–1000.\nUżycie: \`${PREFIX}levelrole add <poziom> <rola>\``, allowedMentions: { repliedUser: false } });
    }
    const role = await findRole(message, restTok.join(' '));
    if (!role) return message.reply({ content: '❌ Nie znalazłem takiej roli (użyj @roli, ID albo nazwy).', allowedMentions: { repliedUser: false } });
    c.rewards = c.rewards.filter((r) => r.level !== level);
    c.rewards.push({ level, roleId: role.id });
    save();
    return reply({ embeds: [listEmbed()] });
  }
  if (sub === 'remove') {
    const level = Number(a1);
    if (!Number.isInteger(level)) {
      return message.reply({ content: `❌ Podaj poziom.\nUżycie: \`${PREFIX}levelrole remove <poziom>\``, allowedMentions: { repliedUser: false } });
    }
    const before = c.rewards.length;
    c.rewards = c.rewards.filter((r) => r.level !== level);
    if (c.rewards.length === before) return message.reply({ content: `❌ Nie ma nagrody za poziom ${level}.`, allowedMentions: { repliedUser: false } });
    save();
    return reply({ embeds: [listEmbed()] });
  }
  return message.reply({ content: `Użycie: \`${PREFIX}${LEVEL_SCHEMA.levelrole.usage}\``, allowedMentions: { repliedUser: false } });
}

async function cmdLevelconfig(message, text, levels, save) {
  const c = levels.cfg();
  const tokens = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const key = (tokens[0] ?? '').toLowerCase();
  const val = (i) => tokens[i];
  const num = (t, min, max) => {
    const n = Number(String(t ?? '').replace(',', '.'));
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  const int = (t, min, max) => {
    const n = Number.parseInt(t, 10);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const on = (t) => ['on', 'tak', '1', 'wl', 'włącz', 'wlacz', 'true'].includes(String(t ?? '').toLowerCase());
  const reply = (msg) => message.reply({ content: msg, allowedMentions: { repliedUser: false } });
  if (!key) return message.reply({ embeds: [levelConfigEmbed(levels)], allowedMentions: { parse: [] } });

  if (key === 'enabled') c.enabled = on(val(1));
  else if (key === 'stack') c.stackRewards = on(val(1));
  else if (key === 'voice') c.voice.enabled = on(val(1));
  else if (key === 'xpmin') {
    const n = int(val(1), 0, 1000);
    if (n === null) return reply('❌ Użycie: `xpmin 0–1000`');
    c.xpMin = n;
    if (c.xpMax < n) c.xpMax = n;
  } else if (key === 'xpmax') {
    const n = int(val(1), 0, 1000);
    if (n === null) return reply('❌ Użycie: `xpmax 0–1000`');
    c.xpMax = n;
    if (c.xpMin > n) c.xpMin = n;
  } else if (key === 'cooldown') {
    const n = int(val(1), 0, 3600);
    if (n === null) return reply('❌ Użycie: `cooldown 0–3600` (sekundy)');
    c.cooldown = n;
  } else if (key === 'voicemin') {
    const n = int(val(1), 1, 20);
    if (n === null) return reply('❌ Użycie: `voicemin 1–20`');
    c.voice.minUsers = n;
  } else if (key === 'voicepermin') {
    const n = int(val(1), 0, 500);
    if (n === null) return reply('❌ Użycie: `voicepermin 0–500`');
    c.voice.perMinute = n;
  } else if (key === 'curve') {
    const a = num(val(1), 0, 100);
    const b = num(val(2), 0, 1000);
    const cc = num(val(3), 0, 100000);
    if (a === null || b === null || cc === null) return reply(`❌ Użycie: \`${PREFIX}levelconfig curve <a> <b> <c>\``);
    c.curve = { a, b, c: cc };
    levels.resetCurve();
  } else if (key === 'event') {
    if (['off', 'wyłącz', 'wylacz', 'stop'].includes(String(val(1) ?? '').toLowerCase())) c.event = { mult: 1, until: null };
    else {
      const mult = num(val(1), 0.1, 100);
      let ms = null;
      try {
        ms = require('../moderation/moderation.js').parseDuration(val(2));
      } catch {
        ms = null;
      }
      if (mult === null) return reply(`❌ Użycie: \`${PREFIX}levelconfig event <mnożnik> <czas>\` lub \`event off\``);
      c.event = { mult, until: ms ? Date.now() + ms : null };
    }
  } else {
    return reply(`❌ Nieznane ustawienie „${key}”.\nDostępne: enabled, xpmin, xpmax, cooldown, stack, voice, voicemin, voicepermin, curve, event.`);
  }
  save();
  return message.reply({ embeds: [levelConfigEmbed(levels)], allowedMentions: { parse: [] } });
}

async function cmdLevel(message, name, rest) {
  let levels;
  try {
    levels = require('../levels/levels.js');
  } catch {
    return;
  }
  const schema = LEVEL_SCHEMA[name];
  if (schema.manage && !canManage(message.member)) return message.react('⛔').catch(() => {});
  const parsed = await parseArgs(schema, rest);
  const out = (content) => message.reply({ content, allowedMentions: { repliedUser: false } });
  if (parsed.error) return out(`❌ ${parsed.error}\nUżycie: \`${PREFIX}${schema.usage}\``);
  const v = parsed.values;
  const save = () => {
    levels.touch();
    levels.flush();
  };
  const target = v.uzytkownik ?? message.author;

  if (name === 'rank') {
    const member = v.uzytkownik ? await message.guild.members.fetch(target.id).catch(() => null) : message.member;
    return message.reply({ embeds: [levels.rankEmbed(target, member)], allowedMentions: { parse: [] } });
  }
  if (name === 'top') return message.reply({ ...levels.rankingPayload('all', Math.max(1, v.strona ?? 1) - 1), allowedMentions: { repliedUser: false } });
  if (name === 'levelrole') return cmdLevelRole(message, v.argumenty, levels, save);
  if (name === 'levelconfig') return cmdLevelconfig(message, v.argumenty ?? '', levels, save);
  if (name === 'leveltoggle') {
    const c = levels.cfg();
    c.enabled = !c.enabled;
    save();
    return message.reply({ embeds: [levelConfigEmbed(levels)], allowedMentions: { parse: [] } });
  }
  if (name === 'addxp') {
    const amount = v.ilosc;
    if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000) return out(`❌ Ilość XP: liczba całkowita 1–1000000.\nUżycie: \`${PREFIX}${schema.usage}\``);
    const r = await levels.addXp(target.id, amount, { announceUp: false });
    return out(`✅ **${target.username}**: ${r.before} → **${r.xp}** XP (poziom **${r.after}**).`);
  }
  if (name === 'setlevel') {
    const level = v.poziom;
    if (!Number.isInteger(level) || level < 0 || level > 1000) return out(`❌ Poziom: liczba całkowita 0–1000.\nUżycie: \`${PREFIX}${schema.usage}\``);
    const r = await levels.setXp(target.id, levels.totalForLevel(level));
    return out(`✅ **${target.username}**: ustawiono poziom **${r.after}** (${r.xp} XP).`);
  }
  if (name === 'resetlevel') {
    const done = levels.resetUser(target.id);
    return out(done ? `✅ Zresetowano postęp **${target.username}**.` : `ℹ️ **${target.username}** nie ma jeszcze XP.`);
  }
}

/** Zamienia tekst po prefiksie na „opcje” w takiej samej formie, jakiej oczekują handlery komend slash. */
async function parseArgs(schema, rest) {
  const values = {};
  const tokens = rest.trim() ? rest.trim().split(/\s+/) : [];
  let pos = 0;
  for (const [kind, name] of schema.args) {
    const optional = kind.endsWith('?') || kind === 'r';
    const k = kind[0];
    if (k === 'r' || k === 'x') {
      const text = tokens.slice(pos).join(' ').trim();
      if (!text && k === 'x') return { error: 'Brakuje treści.' };
      values[name] = text || null;
      pos = tokens.length;
      continue;
    }
    const tok = tokens[pos];
    if (tok === undefined) {
      if (optional) continue;
      return { error: 'Brakuje argumentu.' };
    }
    if (k === 'u') {
      const id = idOf(tok);
      if (!id) {
        if (optional) continue;
        return { error: 'Oznacz osobę (@wzmianka) albo podaj jej ID.' };
      }
      const user = await client.users.fetch(id).catch(() => null);
      if (!user) return { error: 'Nie znaleziono takiego użytkownika na Discordzie.' };
      values[name] = user;
    } else if (k === 'n') {
      const n = Number(tok);
      if (!Number.isInteger(n)) return { error: `„${tok.slice(0, 30)}” nie jest liczbą całkowitą.` };
      values[name] = n;
    } else values[name] = tok; // t, s
    pos++;
  }
  return { values };
}

function fakeInteraction(message, values, replies) {
  const get = (name) => values[name] ?? null;
  const need = (v, name) => {
    if (v == null) throw new Error(`Brak wartości: ${name}`);
    return v;
  };
  return {
    guild: message.guild,
    guildId: message.guildId,
    user: message.author,
    member: message.member,
    channel: message.channel,
    channelId: message.channelId,
    options: {
      getUser: (n, req) => (req ? need(get(n), n) : get(n)),
      getString: (n, req) => (req ? need(get(n), n) : get(n)),
      getInteger: (n, req) => (req ? need(get(n), n) : get(n)),
      getBoolean: () => null,
      getChannel: () => null,
    },
    editReply: (p) => replies(p),
  };
}

const lastLvl = new Map(); // prosty anty-spam dla 3lvl

async function cmdLvl(message, rest) {
  let lc;
  try {
    lc = require('../levels/levelcard.js');
  } catch {
    return;
  }
  if (Date.now() - (lastLvl.get(message.author.id) ?? 0) < 5000) return;
  lastLvl.set(message.author.id, Date.now());
  const id = idOf(rest.trim().split(/\s+/)[0]) ?? message.mentions.users.first()?.id ?? message.author.id;
  const user = id === message.author.id ? message.author : await client.users.fetch(id).catch(() => null);
  if (!user) return message.reply({ content: '❌ Nie znaleziono takiego użytkownika.', allowedMentions: { repliedUser: false } });
  const member = await message.guild.members.fetch(user.id).catch(() => null);
  await message.reply({ ...lc.cardPayload(user, member), allowedMentions: { repliedUser: false } });
}

async function cmdHelp(message, mod) {
  const ident = { member: message.member, guild: message.guild, user: message.author };
  const levelLines = Object.entries(LEVEL_SCHEMA)
    .filter(([, s]) => !s.manage || canManage(message.member))
    .map(([, s]) => `\`${PREFIX}${s.usage}\` – ${s.desc}`);
  const lines = Object.entries(SCHEMA)
    .filter(([name]) => mod.allowedFor(ident, name))
    .map(([, s]) => `\`${PREFIX}${s.usage}\``);
  const text = [`\`${PREFIX}lvl [@osoba]\` – karta poziomu`, ...levelLines, ...lines].join('\n');
  await message.reply({ content: `**Komendy z prefiksem \`${PREFIX}\`** (działają też jako /komendy):\n${text}`.slice(0, 1900), allowedMentions: { repliedUser: false } });
}

async function cmdMod(message, name, rest, mod) {
  const schema = SCHEMA[name];
  const ident = { member: message.member, guild: message.guild, user: message.author };
  if (!mod.allowedFor(ident, name)) return message.react('⛔').catch(() => {});
  const parsed = await parseArgs(schema, rest);
  if (parsed.error) {
    return message.reply({ content: `❌ ${parsed.error}\nUżycie: \`${PREFIX}${schema.usage}\``, allowedMentions: { repliedUser: false } });
  }
  const sent = [];
  const fi = fakeInteraction(message, parsed.values, async (p) => {
    const m = await message.reply({ ...p, allowedMentions: { parse: [], repliedUser: false } });
    sent.push(m);
    return m;
  });
  const r = await mod.HANDLERS[name](fi);
  if (r.embed) await fi.editReply({ embeds: [r.embed] });
  else await mod.replyResult(fi, r);
  // odpowiedzi „tylko do wglądu” kasujemy po minucie, żeby historia kar nie wisiała na kanale
  if (schema.quiet) {
    setTimeout(() => {
      for (const m of sent) m.delete().catch(() => {});
      message.delete().catch(() => {});
    }, 60_000).unref?.();
  }
}

async function onMessage(message) {
  if (message.guildId !== gid || message.author.bot || message.webhookId || !message.member) return;
  const text = message.content;
  if (!text || !text.startsWith(PREFIX)) return;
  const m = text.slice(PREFIX.length).match(/^([a-ząćęłńóśźż]+)(?:\s+([\s\S]*))?$/i);
  if (!m) return;
  const name = m[1].toLowerCase();
  const rest = m[2] ?? '';
  if (name === 'lvl') return cmdLvl(message, rest);
  if (LEVEL_SCHEMA[name]) {
    try {
      await cmdLevel(message, name, rest);
    } catch (err) {
      console.error(`Prefiks: błąd komendy ${name}:`, err);
      await message.reply({ content: '❌ Coś poszło nie tak.', allowedMentions: { repliedUser: false } }).catch(() => {});
    }
    return;
  }
  let mod;
  try {
    mod = require('../moderation/moderation.js');
  } catch {
    return;
  }
  if (name === 'pomoc' || name === 'komendy') return cmdHelp(message, mod);
  if (!SCHEMA[name] || !mod.HANDLERS?.[name]) return;
  try {
    await cmdMod(message, name, rest, mod);
  } catch (err) {
    console.error(`Prefiks: błąd komendy ${name}:`, err);
    await message.reply({ content: '❌ Coś poszło nie tak.', allowedMentions: { repliedUser: false } }).catch(() => {});
  }
}

function start(opts) {
  if (process.env.PREFIX_COMMANDS === '0') {
    console.log('ℹ️ Komendy z prefiksem wyłączone (PREFIX_COMMANDS=0).');
    return;
  }
  client = opts.client;
  gid = opts.guildId;
  client.on(Events.MessageCreate, (m) => onMessage(m).catch((e) => console.warn('Prefiks:', short(e))));
  console.log(`✅ Komendy z prefiksem „${PREFIX}” aktywne (np. ${PREFIX}lvl, ${PREFIX}ban, ${PREFIX}pomoc)`);
}

module.exports = { start, SCHEMA, parseArgs, onMessage, PREFIX };
