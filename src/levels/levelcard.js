// levelcard.js: komenda /3lvl (karta użytkownika z paskiem postępu) + automatyczna ranga po przekroczeniu zadanego poziomu (domyślnie 100).
// Pasek postępu jest generowanym na bieżąco obrazkiem PNG (czysty Node.js – bez dodatkowych paczek i bez czcionek systemowych).
const zlib = require('node:zlib');
const db = require('../core/db.js');
const levels = require('./levels.js');
const { Events, EmbedBuilder, SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');

let client = null;
let gid = null;
const eph = MessageFlags.Ephemeral;

const MS_DEFAULTS = { enabled: true, level: 100, name: '🏆 Poziom 100+', color: '#f1c40f', hoist: true, announce: true, roleId: null, lastError: null };
function ms() {
  const c = levels.cfg();
  c.milestone = { ...MS_DEFAULTS, ...(c.milestone ?? {}) };
  return c.milestone;
}
const guild = () => client?.guilds.cache.get(gid) ?? null;
const short = (e) => String(e?.message ?? e).slice(0, 120);
const hexToInt = (h, d = 0xf1c40f) => (/^#[0-9a-f]{6}$/i.test(h ?? '') ? parseInt(h.slice(1), 16) : d);

// ---------- generator PNG (pasek postępu) ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bitów na kanał
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// czcionka bitmapowa 5×7: cyfry i znak %
const GLYPHS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
};

/** Pasek postępu jako PNG. frac 0–1. */
function progressBarPng(frac, { width = 560, height = 36, fill = [79, 131, 224], bg = [236, 239, 244], text = true } = {}) {
  const f = Math.max(0, Math.min(1, frac));
  const r = height / 2;
  const px = Buffer.alloc(width * height * 4);
  const S = 3; // supersampling dla gładkich rogów
  const inside = (x, y) => {
    const cx = Math.min(Math.max(x, r), width - r);
    return (x - cx) ** 2 + (y - r) ** 2 <= r * r;
  };
  const fillEnd = Math.round(width * f);
  const label = `${Math.floor(f * 100)}%`;
  const scale = 3;
  const tw = label.length * 6 * scale - scale;
  const tx = Math.round((width - tw) / 2);
  const ty = Math.round((height - 7 * scale) / 2);
  const textOn = (x, y) => {
    if (!text || y < ty || y >= ty + 7 * scale) return false;
    const i = Math.floor((x - tx) / (6 * scale));
    if (i < 0 || i >= label.length) return false;
    const gx = Math.floor(((x - tx) % (6 * scale)) / scale);
    if (gx > 4) return false;
    return GLYPHS[label[i]]?.[Math.floor((y - ty) / scale)]?.[gx] === '1';
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let cov = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) if (inside(x + (sx + 0.5) / S, y + (sy + 0.5) / S)) cov++;
      const a = cov / (S * S);
      if (a === 0) continue;
      let col = x < fillEnd ? fill : bg;
      if (textOn(x, y)) col = x < fillEnd ? [255, 255, 255] : [80, 86, 106];
      const o = (y * width + x) * 4;
      px[o] = col[0];
      px[o + 1] = col[1];
      px[o + 2] = col[2];
      px[o + 3] = Math.round(a * 255);
    }
  }
  return encodePng(width, height, px);
}

// ---------- karta /3lvl ----------
function cardPayload(user, member) {
  const d = levels.data().users[user.id];
  const xp = d?.xp ?? 0;
  const L = levels.levelFromXp(xp);
  const all = levels.sorted('all');
  const pos = all.findIndex((u) => u.id === user.id) + 1;
  const percent = Math.floor((L.into / L.need) * 100);
  const embed = new EmbedBuilder()
    .setColor(member?.displayColor || 0x5865f2)
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: 'Level', value: String(L.level), inline: true },
      { name: 'Miejsce w topce', value: pos ? `#${pos} z ${all.length}` : '—', inline: true },
      { name: 'Doświadczenie', value: `${L.into}/${L.need} XP`, inline: true },
    )
    .setImage('attachment://postep.png')
    .setFooter({ text: `Łącznie zdobyte doświadczenie: ${xp}` })
    .setTimestamp();
  return { embeds: [embed], files: [{ attachment: progressBarPng(percent / 100), name: 'postep.png' }] };
}

function buildCommands() {
  return [
    new SlashCommandBuilder()
      .setName('3lvl')
      .setDescription('Karta poziomu: level, miejsce w topce i postęp')
      .addUserOption((o) => o.setName('uzytkownik').setDescription('Czyją kartę pokazać (domyślnie Twoją)'))
      .setContexts(InteractionContextType.Guild),
  ].map((c) => c.toJSON());
}

async function onInteraction(i) {
  if (i.guildId !== gid || !i.isChatInputCommand() || i.commandName !== '3lvl') return;
  try {
    const user = i.options.getUser('uzytkownik') ?? i.user;
    const member = await guild()?.members.fetch(user.id).catch(() => null);
    await i.reply(cardPayload(user, member));
  } catch (err) {
    console.error('Karta /3lvl:', err);
    if (i.deferred || i.replied) await i.editReply({ content: '❌ Coś poszło nie tak.' }).catch(() => {});
    else await i.reply({ content: '❌ Coś poszło nie tak.', flags: eph }).catch(() => {});
  }
}

// ---------- ranga za poziom (domyślnie 100+) ----------
async function ensureRole() {
  const g = guild();
  const m = ms();
  let role = m.roleId ? g.roles.cache.get(m.roleId) : null;
  role ??= g.roles.cache.find((r) => r.name.toLowerCase() === m.name.toLowerCase()) ?? null;
  if (!role) {
    role = await g.roles.create({ name: m.name.slice(0, 100), color: hexToInt(m.color), hoist: !!m.hoist, mentionable: false, reason: `System leveli: ranga za poziom ${m.level}` });
    try {
      const me = g.members.me ?? (await g.members.fetchMe());
      await role.setPosition(Math.max(1, me.roles.highest.position - 1)); // tuż pod rolą bota, żeby bot mógł nią zarządzać
    } catch {
      /* brak możliwości przesunięcia – rola zostaje na dole listy */
    }
    console.log(`🏆 Levele: utworzono rangę „${role.name}”`);
  }
  if (m.roleId !== role.id) {
    m.roleId = role.id;
    db.save();
  }
  return role;
}

let scanning = false;
/** Nadaje rangę osobom z poziomem ≥ progu (tworząc ją, jeśli nie istnieje) i zdejmuje tym, którzy spadli poniżej. */
async function scan() {
  const m = ms();
  const g = guild();
  if (scanning || !m.enabled || !g) return { given: 0, removed: 0 };
  scanning = true;
  let given = 0;
  let removed = 0;
  try {
    const threshold = levels.totalForLevel(m.level);
    const users = levels.data().users;
    const need = Object.entries(users).filter(([, u]) => u.xp >= threshold && !u.milestoneAt);
    const revoke = Object.entries(users).filter(([, u]) => u.milestoneAt && u.xp < threshold);
    if (!need.length && !revoke.length) return { given, removed };
    const role = need.length ? await ensureRole() : m.roleId ? g.roles.cache.get(m.roleId) : null;
    for (const [id, u] of need) {
      const member = await g.members.fetch(id).catch(() => null);
      if (!member) continue; // wyszedł z serwera – spróbujemy, gdy wróci
      if (!member.roles.cache.has(role.id)) await member.roles.add(role, `Poziom ${m.level}+`);
      u.milestoneAt = Date.now();
      given++;
      if (m.announce) await announce(member, role, levels.levelFromXp(u.xp).level);
      m.lastError = null;
    }
    for (const [id, u] of revoke) {
      const member = await g.members.fetch(id).catch(() => null);
      if (member && role && member.roles.cache.has(role.id)) await member.roles.remove(role, 'Poziom spadł poniżej progu');
      delete u.milestoneAt;
      removed++;
    }
    if (given || removed) levels.touch();
  } catch (err) {
    ms().lastError = short(err);
    console.warn('Levele: ranga za poziom nie powiodła się (bot potrzebuje „Zarządzanie rolami”):', short(err));
  } finally {
    scanning = false;
    levels.flush();
  }
  return { given, removed };
}

async function announce(member, role, level) {
  const a = levels.cfg().announce;
  const target = a.channelId ? await client.channels.fetch(a.channelId).catch(() => null) : null;
  if (!target?.send || a.mode === 'off') return;
  await target
    .send({ content: `🏆 <@${member.id}> osiągnął poziom **${level}** i otrzymuje rangę <@&${role.id}>!`, allowedMentions: { users: [member.id] } })
    .catch(() => {});
}

// ---------- panel ----------
function milestoneCard(session, esc) {
  const m = ms();
  const g = guild();
  const role = m.roleId ? g?.roles.cache.get(m.roleId) : null;
  const holders = Object.values(levels.data().users).filter((u) => u.milestoneAt).length;
  const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
  const chk = (v) => (v ? ' checked' : '');
  return `<form class="card" method="post" action="/levels/milestone">${csrf}
      <h2>🏆 Ranga za wysoki poziom</h2>
      <p class="muted">Gdy ktoś osiągnie poziom <b>${esc(m.level)}</b>, bot sam tworzy rangę (jeśli jeszcze jej nie ma) i nadaje ją. Status: ${role ? `ranga <b>@${esc(role.name)}</b> istnieje` : 'ranga zostanie utworzona przy pierwszej osobie z tym poziomem'} · posiadaczy: <b>${holders}</b>${m.lastError ? ` · <span style="color:var(--err)">ostatni błąd: ${esc(m.lastError)}</span>` : ''}.</p>
      <label class="check"><input type="checkbox" name="enabled" value="1"${chk(m.enabled)}> Włączone</label>
      <div class="grid"><div><label>Od poziomu</label><input type="number" name="level" min="1" max="1000" value="${esc(m.level)}"></div>
        <div><label>Nazwa rangi</label><input type="text" name="name" maxlength="100" value="${esc(m.name)}"></div>
        <div><label>Kolor</label><input type="color" name="color" value="${esc(m.color)}"></div></div>
      <label class="check"><input type="checkbox" name="hoist" value="1"${chk(m.hoist)}> Wyświetlaj osobno na liście członków</label>
      <label class="check"><input type="checkbox" name="announce" value="1"${chk(m.announce)}> Ogłoś awans na kanale ogłoszeń leveli</label>
      <span class="hint">Nowa ranga powstaje tuż pod rolą bota. Bot potrzebuje uprawnienia „Zarządzanie rolami”. Zmiana nazwy nie zmienia już utworzonej rangi – edytuj ją na Discordzie.</span>
      <div style="margin-top:16px"><button>Zapisz i przeskanuj teraz</button></div></form>`;
}

function saveMilestone(form) {
  const str = (k) => (form.get(k) ?? '').trim();
  const m = ms();
  const level = Number(str('level'));
  const name = str('name');
  if (!Number.isInteger(level) || level < 1 || level > 1000) return { to: '/levels/settings', ok: false, msg: 'Poziom: liczba całkowita 1–1000.' };
  if (!name || name.length > 100) return { to: '/levels/settings', ok: false, msg: 'Nazwa rangi: 1–100 znaków.' };
  const color = /^#[0-9a-f]{6}$/i.test(str('color')) ? str('color') : MS_DEFAULTS.color;
  if (level !== m.level) for (const u of Object.values(levels.data().users)) delete u.milestoneAt; // nowy próg = ponowna ocena wszystkich
  Object.assign(m, { enabled: form.get('enabled') === '1', level, name, color, hoist: form.get('hoist') === '1', announce: form.get('announce') === '1' });
  db.save();
  scan().then((r) => console.log(`[levele] ranga ${m.level}+: nadano ${r.given}, zdjęto ${r.removed}`)).catch(() => {});
  return { to: '/levels/settings', ok: true, msg: 'Zapisano ustawienia rangi. Skanowanie osób ruszyło w tle.' };
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
  client.on(Events.InteractionCreate, (i) => onInteraction(i));
  setTimeout(() => scan().catch(() => {}), 25_000).unref?.();
  setInterval(() => scan().catch(() => {}), 45_000).unref?.();
}

module.exports = { start, buildCommands, scan, milestoneCard, saveMilestone, progressBarPng, cardPayload, ms };
