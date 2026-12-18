// basics.js: powitania/pożegnania, autorole, role z przycisków oraz komendy ogólne (avatar, userinfo, serverinfo, ankieta, ping).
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
  ChannelType,
} = require('discord.js');

let client = null;
let gid = null;
const eph = MessageFlags.Ephemeral;

const DEFAULTS = {
  welcome: {
    enabled: false,
    channelId: null,
    title: '👋 Witaj na {server}!',
    message: 'Cześć {user}! Jesteś **{count}.** osobą na serwerze. Miłej zabawy!',
    color: '#57f287',
    image: '',
    dm: false,
  },
  goodbye: { enabled: false, channelId: null, message: '**{username}** opuścił serwer. Zostało nas **{count}**.', color: '#ed4245' },
  autorole: { enabled: false, roleIds: [], botRoleIds: [], delaySec: 0 },
};

function cfg() {
  const s = db.settings(gid);
  const cur = (s.basics ??= {});
  for (const [k, v] of Object.entries(DEFAULTS)) cur[k] = { ...v, ...(cur[k] ?? {}) };
  return cur;
}
function panels() {
  const g = db.guild(gid);
  g.selfroles ??= { panels: {} };
  g.selfroles.panels ??= {};
  return g.selfroles.panels;
}

const guild = () => client?.guilds.cache.get(gid) ?? null;
const short = (e) => String(e?.message ?? e).slice(0, 100);
const hexToInt = (h, d = 0x5865f2) => (/^#[0-9a-f]{6}$/i.test(h ?? '') ? parseInt(h.slice(1), 16) : d);
const fill = (t, v) => String(t ?? '').replace(/\{(user|username|server|count|id)\}/g, (_, k) => String(v[k] ?? ''));
const ts = (ms) => `<t:${Math.floor(ms / 1000)}:D> (<t:${Math.floor(ms / 1000)}:R>)`;

// ---------- powitania, pożegnania, autorole ----------
const pending = new Set(); // członkowie czekający na zakończenie ekranu weryfikacji (membership screening)

async function applyAutorole(member) {
  const a = cfg().autorole;
  if (!a.enabled) return;
  const ids = member.user.bot ? a.botRoleIds : a.roleIds;
  if (!ids?.length) return;
  const run = async () => {
    try {
      await member.roles.add(ids, 'Autorola');
    } catch (err) {
      console.warn('Autorola: nie udało się nadać ról (rola bota musi być wyżej!):', short(err));
    }
  };
  if (a.delaySec > 0) setTimeout(run, a.delaySec * 1000).unref?.();
  else await run();
}

async function sendWelcome(member) {
  const w = cfg().welcome;
  if (!w.enabled) return;
  const vars = { user: `<@${member.id}>`, username: member.user.username, server: member.guild.name, count: member.guild.memberCount, id: member.id };
  const embed = new EmbedBuilder().setColor(hexToInt(w.color, 0x57f287)).setTitle(fill(w.title, vars).slice(0, 256)).setDescription(fill(w.message, vars).slice(0, 4000)).setThumbnail(member.user.displayAvatarURL({ size: 128 }));
  if (w.image) embed.setImage(w.image);
  try {
    if (w.channelId) {
      const ch = await client.channels.fetch(w.channelId);
      await ch.send({ content: `<@${member.id}>`, embeds: [embed], allowedMentions: { users: [member.id] } });
    }
    if (w.dm) await member.send({ embeds: [embed] }).catch(() => {});
  } catch (err) {
    console.warn('Powitanie: nie udało się wysłać:', short(err));
  }
}

async function onAdd(member) {
  if (member.guild.id !== gid) return;
  if (member.pending) pending.add(member.id);
  else await applyAutorole(member);
  await sendWelcome(member);
}
async function onUpdate(o, n) {
  if (n.guild.id !== gid) return;
  if (pending.has(n.id) && !n.pending) {
    pending.delete(n.id);
    await applyAutorole(n);
  }
}
async function onRemove(member) {
  if (member.guild.id !== gid) return;
  pending.delete(member.id);
  const g = cfg().goodbye;
  if (!g.enabled || !g.channelId) return;
  const user = member.user ?? { id: member.id, username: 'ktoś' };
  const text = fill(g.message, { user: `<@${member.id}>`, username: user.username, server: member.guild.name, count: member.guild.memberCount, id: member.id });
  try {
    const ch = await client.channels.fetch(g.channelId);
    await ch.send({ embeds: [new EmbedBuilder().setColor(hexToInt(g.color, 0xed4245)).setDescription(text.slice(0, 4000))], allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn('Pożegnanie: nie udało się wysłać:', short(err));
  }
}

// ---------- role z przycisków ----------
function panelPayload(p) {
  const embed = new EmbedBuilder().setColor(hexToInt(p.color)).setTitle(String(p.title).slice(0, 256));
  if (p.description) embed.setDescription(String(p.description).slice(0, 4000));
  embed.setFooter({ text: p.mode === 'single' ? 'Możesz mieć tylko jedną z tych ról – kliknij, żeby wybrać.' : 'Kliknij przycisk, żeby dodać lub zdjąć rolę.' });
  const rows = [];
  for (let i = 0; i < p.roles.length && rows.length < 5; i += 5) {
    const row = new ActionRowBuilder();
    for (const r of p.roles.slice(i, i + 5)) {
      const b = new ButtonBuilder().setCustomId(`sr:${p.id}:${r.roleId}`).setLabel(String(r.label || 'Rola').slice(0, 80)).setStyle(ButtonStyle.Secondary);
      if (r.emoji) {
        try {
          b.setEmoji(r.emoji);
        } catch {
          /* nieprawidłowe emoji – pomijamy */
        }
      }
      row.addComponents(b);
    }
    rows.push(row);
  }
  return { embeds: [embed], components: rows };
}

/** Wysyła (lub edytuje) wiadomość panelu ról. */
async function publishPanel(p) {
  const ch = await client.channels.fetch(p.channelId).catch(() => null);
  if (!ch?.isTextBased() || !ch.send) throw new Error('Nie znaleziono kanału tekstowego.');
  const payload = panelPayload(p);
  if (p.messageId) {
    const old = await ch.messages.fetch(p.messageId).catch(() => null);
    if (old) {
      await old.edit(payload);
      return;
    }
  }
  const msg = await ch.send(payload);
  p.messageId = msg.id;
  db.save();
}

async function deletePanel(id, withMessage) {
  const p = panels()[id];
  if (!p) return false;
  if (withMessage && p.messageId) {
    const ch = await client.channels.fetch(p.channelId).catch(() => null);
    const msg = await ch?.messages.fetch(p.messageId).catch(() => null);
    await msg?.delete().catch(() => {});
  }
  delete panels()[id];
  db.save();
  return true;
}

async function onSelfRole(i) {
  const [, panelId, roleId] = i.customId.split(':');
  const p = panels()[panelId];
  if (!p || !p.roles.some((r) => r.roleId === roleId)) return i.reply({ content: '❌ Ten panel ról już nie istnieje.', flags: eph });
  const role = i.guild.roles.cache.get(roleId);
  if (!role) return i.reply({ content: '❌ Tej roli już nie ma na serwerze.', flags: eph });
  if (!role.editable) return i.reply({ content: '❌ Nie mogę nadawać tej roli (rola bota musi być wyżej).', flags: eph });
  const member = i.member;
  try {
    if (member.roles.cache.has(roleId)) {
      await member.roles.remove(roleId, 'Panel ról');
      return await i.reply({ content: `➖ Zdjęto rolę **${role.name}**.`, flags: eph });
    }
    if (p.mode === 'single') {
      const others = p.roles.map((r) => r.roleId).filter((id) => id !== roleId && member.roles.cache.has(id));
      if (others.length) await member.roles.remove(others, 'Panel ról (jedna rola)');
    }
    await member.roles.add(roleId, 'Panel ról');
    return await i.reply({ content: `➕ Dodano rolę **${role.name}**.`, flags: eph });
  } catch (err) {
    console.warn('Panel ról:', short(err));
    return i.reply({ content: '❌ Nie udało się zmienić roli.', flags: eph });
  }
}

// ---------- komendy ----------
const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];

function buildCommands() {
  const g = (b) => b.setContexts(InteractionContextType.Guild);
  const poll = new SlashCommandBuilder().setName('ankieta').setDescription('Tworzy ankietę z reakcjami').addStringOption((o) => o.setName('pytanie').setDescription('Pytanie ankiety').setRequired(true).setMaxLength(250));
  for (let n = 1; n <= 6; n++) poll.addStringOption((o) => o.setName(`opcja${n}`).setDescription(`Opcja ${n}`).setRequired(n <= 2).setMaxLength(100));
  return [
    g(new SlashCommandBuilder().setName('avatar').setDescription('Pokazuje avatar użytkownika').addUserOption((o) => o.setName('uzytkownik').setDescription('Czyj avatar (domyślnie Twój)'))),
    g(new SlashCommandBuilder().setName('userinfo').setDescription('Informacje o użytkowniku').addUserOption((o) => o.setName('uzytkownik').setDescription('Kogo sprawdzić (domyślnie Ty)'))),
    g(new SlashCommandBuilder().setName('serverinfo').setDescription('Informacje o serwerze')),
    g(new SlashCommandBuilder().setName('ping').setDescription('Sprawdza opóźnienie bota')),
    g(poll),
  ].map((c) => c.toJSON());
}

async function cmdUserinfo(i) {
  const user = i.options.getUser('uzytkownik') ?? i.user;
  const m = await i.guild.members.fetch(user.id).catch(() => null);
  const roles = m?.roles.cache.filter((r) => r.id !== gid).sort((a, b) => b.position - a.position).map((r) => `<@&${r.id}>`) ?? [];
  const e = new EmbedBuilder()
    .setColor(m?.displayColor || 0x5865f2)
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .addFields({ name: 'ID', value: `\`${user.id}\``, inline: true }, { name: 'Konto założone', value: ts(user.createdTimestamp) });
  if (m) {
    e.addFields({ name: 'Dołączył', value: m.joinedTimestamp ? ts(m.joinedTimestamp) : '—' });
    if (m.nickname) e.addFields({ name: 'Nick na serwerze', value: m.nickname, inline: true });
    if (m.premiumSinceTimestamp) e.addFields({ name: 'Boostuje od', value: ts(m.premiumSinceTimestamp), inline: true });
    e.addFields({ name: `Role (${roles.length})`, value: roles.length ? roles.slice(0, 15).join(' ') + (roles.length > 15 ? ' …' : '') : '—' });
  } else e.setFooter({ text: 'Tej osoby nie ma na serwerze.' });
  return i.reply({ embeds: [e], allowedMentions: { parse: [] } });
}

async function cmdServerinfo(i) {
  const g = i.guild;
  const ch = g.channels.cache;
  const count = (t) => ch.filter((c) => c.type === t).size;
  const owner = await g.fetchOwner().catch(() => null);
  const e = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(g.name)
    .setThumbnail(g.iconURL({ size: 256 }))
    .addFields(
      { name: 'Właściciel', value: owner ? `<@${owner.id}>` : '—', inline: true },
      { name: 'Założony', value: ts(g.createdTimestamp), inline: true },
      { name: 'Członkowie', value: String(g.memberCount), inline: true },
      { name: 'Kanały', value: `💬 ${count(ChannelType.GuildText) + count(ChannelType.GuildAnnouncement)} · 🔊 ${count(ChannelType.GuildVoice) + count(ChannelType.GuildStageVoice)} · 📁 ${count(ChannelType.GuildCategory)}`, inline: true },
      { name: 'Role', value: String(g.roles.cache.size - 1), inline: true },
      { name: 'Boosty', value: `${g.premiumSubscriptionCount ?? 0} (poziom ${g.premiumTier})`, inline: true },
    );
  return i.reply({ embeds: [e], allowedMentions: { parse: [] } });
}

async function cmdPoll(i) {
  const q = i.options.getString('pytanie', true);
  const opts = [];
  for (let n = 1; n <= 6; n++) {
    const v = i.options.getString(`opcja${n}`);
    if (v) opts.push(v);
  }
  const e = new EmbedBuilder().setColor(0x5865f2).setTitle(`📊 ${q}`).setDescription(opts.map((o, k) => `${NUM[k]} ${o}`).join('\n\n')).setFooter({ text: `Ankieta od ${i.user.username} · zagłosuj reakcją` });
  const msg = await i.reply({ embeds: [e], withResponse: true }).then((r) => r.resource?.message).catch(async () => null);
  const sent = msg ?? (await i.fetchReply().catch(() => null));
  if (!sent) return;
  for (let k = 0; k < opts.length; k++) await sent.react(NUM[k]).catch(() => {});
}

async function onInteraction(i) {
  if (i.guildId !== gid) return;
  try {
    if (i.isButton() && i.customId.startsWith('sr:')) return await onSelfRole(i);
    if (!i.isChatInputCommand()) return;
    switch (i.commandName) {
      case 'avatar': {
        const u = i.options.getUser('uzytkownik') ?? i.user;
        const url = u.displayAvatarURL({ size: 1024 });
        return await i.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`Avatar: ${u.username}`).setImage(url).setDescription(`[Otwórz w pełnym rozmiarze](${url})`)] });
      }
      case 'userinfo':
        return await cmdUserinfo(i);
      case 'serverinfo':
        return await cmdServerinfo(i);
      case 'ping':
        return await i.reply({ content: `🏓 Pong! Opóźnienie: **${Math.round(client.ws.ping)} ms**`, flags: eph });
      case 'ankieta':
        return await cmdPoll(i);
      default:
    }
  } catch (err) {
    console.error('Basics: błąd interakcji:', err);
    if (i.deferred || i.replied) await i.editReply({ content: '❌ Coś poszło nie tak.' }).catch(() => {});
    else await i.reply({ content: '❌ Coś poszło nie tak.', flags: eph }).catch(() => {});
  }
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
  client.on(Events.GuildMemberAdd, (m) => onAdd(m).catch((e) => console.warn('Basics (dołączenie):', short(e))));
  client.on(Events.GuildMemberUpdate, (o, n) => onUpdate(o, n).catch((e) => console.warn('Basics (aktualizacja):', short(e))));
  client.on(Events.GuildMemberRemove, (m) => onRemove(m).catch((e) => console.warn('Basics (wyjście):', short(e))));
  client.on(Events.InteractionCreate, (i) => onInteraction(i));
}

module.exports = { start, buildCommands, cfg, panels, publishPanel, deletePanel, DEFAULTS, sendWelcomePreview: sendWelcome };
