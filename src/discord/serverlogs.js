// serverlogs.js: logi serwerowe (wiadomości, członkowie, role, kanały, serwer, bany, głosowe).
// Bez uprzywilejowanego intentu Message Content logujemy METADANE (kto, gdzie, kiedy) – nie treść wiadomości.
const db = require('../core/db.js');
const { Events, EmbedBuilder, AuditLogEvent, ChannelType } = require('discord.js');

let client = null;
let gid = null;

const CATS = {
  messages: { label: 'Wiadomości', emoji: '💬', hint: 'edycje i usunięcia' },
  members: { label: 'Członkowie', emoji: '👥', hint: 'dołączenia, wyjścia, nicki, role osób' },
  roles: { label: 'Role', emoji: '🎭', hint: 'tworzenie, usuwanie i zmiany ról' },
  channels: { label: 'Kanały i wątki', emoji: '📺', hint: 'tworzenie, usuwanie i zmiany kanałów' },
  server: { label: 'Ustawienia serwera', emoji: '🏠', hint: 'nazwa, ikona, weryfikacja' },
  moderation: { label: 'Bany i unbany', emoji: '🔨', hint: 'tylko akcje spoza modułu moderacji (ten loguje sam)' },
  voice: { label: 'Kanały głosowe', emoji: '🔊', hint: 'wejścia, wyjścia, przenosiny' },
};

const DEFAULTS = {
  enabled: false,
  channelId: null,
  categories: { messages: true, members: true, roles: true, channels: true, server: true, moderation: true, voice: false },
  channelsByCat: {},
  ignoredChannels: [],
  ignoreBots: true,
};

function cfg() {
  const s = db.settings(gid);
  const cur = (s.serverlog ??= {});
  for (const [k, v] of Object.entries(DEFAULTS)) if (!(k in cur)) cur[k] = structuredClone(v);
  cur.categories = { ...DEFAULTS.categories, ...cur.categories };
  cur.channelsByCat ??= {};
  return cur;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GAP_MS = process.env.LOGS_GAP_MS !== undefined ? Number(process.env.LOGS_GAP_MS) : 350; // przerwa między wysyłkami (limity Discorda)
const AUDIT_WAIT_MS = process.env.LOGS_AUDIT_WAIT_MS !== undefined ? Number(process.env.LOGS_AUDIT_WAIT_MS) : 1300; // czas na pojawienie się wpisu w dzienniku zdarzeń
const guild = () => client?.guilds.cache.get(gid) ?? null;
const short = (e) => String(e?.message ?? e).slice(0, 100);
const ts = (ms) => `<t:${Math.floor(ms / 1000)}:f> (<t:${Math.floor(ms / 1000)}:R>)`;
const usr = (u) => (u?.id ? `<@${u.id}> (\`${u.username ?? '?'}\`, \`${u.id}\`)` : '*nieznany*');
const cut = (t, n = 1000) => String(t ?? '').slice(0, n) || '—';

// ---------- bufor ostatnich zdarzeń (tylko w pamięci – do podglądu w panelu) ----------
const buffer = [];
const BUF_MAX = 300;

// ---------- kolejka wysyłki (chroni przed limitami Discorda) ----------
let chain = Promise.resolve();
function enqueue(channelId, embed) {
  chain = chain
    .then(async () => {
      const ch = await client.channels.fetch(channelId);
      await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
      await sleep(GAP_MS);
    })
    .catch((err) => console.warn('Logi serwerowe: nie udało się wysłać:', short(err)));
}

/** Wspólny punkt wejścia: zapisuje w buforze i (jeśli włączone) wysyła na odpowiedni kanał. */
function emit(cat, embed, { channelId = null, actor = null } = {}) {
  const c = cfg();
  if (!c.enabled || !c.categories[cat]) return;
  if (channelId && c.ignoredChannels.includes(channelId)) return;
  if (actor?.bot && c.ignoreBots) return;
  const e = embed.data ?? embed.d ?? {};
  buffer.unshift({ at: Date.now(), cat, title: e.title ?? '', text: e.description ?? '' });
  if (buffer.length > BUF_MAX) buffer.length = BUF_MAX;
  const target = c.channelsByCat[cat] || c.channelId;
  if (!target) return;
  enqueue(target, embed.setTimestamp().setFooter({ text: `${CATS[cat].emoji} ${CATS[cat].label}` }));
}

const base = (title, color, desc) => new EmbedBuilder().setTitle(title).setColor(color).setDescription(cut(desc, 3900));

/** Szuka w dzienniku zdarzeń, kto wykonał akcję (wymaga uprawnienia „Wyświetlanie dziennika zdarzeń”). */
async function executor(type, targetId, extraChannelId = null) {
  await sleep(AUDIT_WAIT_MS);
  try {
    const logs = await guild().fetchAuditLogs({ type, limit: 8 });
    const e = logs.entries.find((x) => x.target?.id === targetId && Date.now() - x.createdTimestamp < 20_000 && (!extraChannelId || x.extra?.channel?.id === extraChannelId));
    return e ? { user: e.executor, reason: e.reason } : null;
  } catch {
    return null;
  }
}
const who = (ex) => (ex?.user ? usr(ex.user) : '*nie ustalono*');

function recentCase(userId, types, ms = 60_000) {
  try {
    return require('../moderation/moderation.js').data().cases.some((c) => c.userId === userId && types.includes(c.type) && Date.now() - c.createdAt < ms);
  } catch {
    return false;
  }
}

const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => console.warn('Logi serwerowe (zdarzenie):', short(e)));
const inGuild = (x) => (x?.guild?.id ?? x?.guildId) === gid;

// ---------- zdarzenia: wiadomości ----------
// Pamięć ostatnich wiadomości (tylko w RAM, znika po restarcie): dzięki niej pokazujemy treść usuniętej i edytowanej wiadomości.
const MSG_STORE = new Map();
const MSG_STORE_MAX = 20000;
const contentIntent = () => {
  try {
    return client.options.intents.has('MessageContent');
  } catch {
    return true;
  }
};
const attNames = (m) => [...(m.attachments?.values?.() ?? [])].map((a) => a.name).filter(Boolean);
function remember(m) {
  if (!inGuild(m) || !m.author) return;
  MSG_STORE.set(m.id, { content: m.content ?? '', authorId: m.author.id, bot: !!m.author.bot, files: attNames(m), at: m.createdTimestamp });
  if (MSG_STORE.size > MSG_STORE_MAX) MSG_STORE.delete(MSG_STORE.keys().next().value);
}
const codeBlock = (t, n = 1000) => '```\n' + String(t).replace(/```/g, '\u02cb\u02cb\u02cb').slice(0, n) + '\n```';
const NO_RECORD = '*niedostępna – wiadomość sprzed ostatniego uruchomienia bota*';
const NO_INTENT = '*niedostępna – włącz „Message Content Intent” (Developer Portal → Bot)*';
const authorText = (user, id) => (user ? usr(user) : id ? `<@${id}> (\`${id}\`)` : '*nieznany*');

async function onMessageDelete(m) {
  if (!inGuild(m)) return;
  const rec = MSG_STORE.get(m.id);
  MSG_STORE.delete(m.id);
  const authorId = m.author?.id ?? rec?.authorId ?? null;
  if ((m.author?.bot ?? rec?.bot) && cfg().ignoreBots) return;
  const content = String(m.content || rec?.content || '').trim();
  const files = rec?.files?.length ? rec.files : attNames(m);
  const ex = authorId ? await executor(AuditLogEvent.MessageDelete, authorId, m.channelId) : null;
  let text;
  if (content) text = `**Treść:**\n${codeBlock(content, 3500)}`;
  else if (!rec && m.partial) text = `**Treść:** ${NO_RECORD}`;
  else if (!contentIntent()) text = `**Treść:** ${NO_INTENT}`;
  else text = files.length ? '**Treść:** *(brak tekstu – tylko załączniki)*' : '**Treść:** *(pusta wiadomość – np. sam embed lub naklejka)*';
  const sentAt = m.createdTimestamp ?? rec?.at;
  const e = base('🗑️ Usunięto wiadomość', 0xed4245, text).addFields(
    { name: 'Autor', value: authorText(m.author, authorId), inline: true },
    { name: 'Kanał', value: `<#${m.channelId}>`, inline: true },
    { name: 'Usunął', value: ex ? who(ex) : authorId ? '*autor lub nie ustalono*' : '*nie ustalono*', inline: true },
    { name: 'Wysłano', value: sentAt ? ts(sentAt) : '—' },
  );
  if (files.length) e.addFields({ name: `Załączniki (${files.length})`, value: cut(files.join(', '), 300) });
  e.addFields({ name: 'ID wiadomości', value: `\`${m.id}\``, inline: true });
  emit('messages', e, { channelId: m.channelId, actor: m.author ?? (rec ? { bot: rec.bot } : null) });
}

async function onMessageUpdate(o, n) {
  if (!inGuild(n)) return;
  const rec = MSG_STORE.get(n.id);
  const before = rec ? rec.content : (o.content ?? null);
  if (rec && n.content != null) rec.content = n.content; // pamięć zawsze trzyma aktualną treść
  if (n.author?.bot && cfg().ignoreBots) return;
  if (!n.editedTimestamp || o.editedTimestamp === n.editedTimestamp) return; // inne zmiany (np. embed linku) pomijamy
  const none = !rec && !before ? NO_RECORD : contentIntent() ? '*(pusta)*' : NO_INTENT;
  const e = base('✏️ Edytowano wiadomość', 0xfee75c, `[Przejdź do wiadomości](${n.url})`).addFields(
    { name: 'Autor', value: authorText(n.author, rec?.authorId), inline: true },
    { name: 'Kanał', value: `<#${n.channelId}>`, inline: true },
    { name: 'Edytowano', value: ts(n.editedTimestamp), inline: true },
    { name: 'Przed', value: before ? codeBlock(before) : none },
    { name: 'Po', value: n.content ? codeBlock(n.content) : none },
  );
  emit('messages', e, { channelId: n.channelId, actor: n.author });
}

async function onBulkDelete(messages, channel) {
  if (channel?.guildId !== gid) return;
  const lines = [];
  for (const m of messages.values()) {
    const rec = MSG_STORE.get(m.id);
    MSG_STORE.delete(m.id);
    if (lines.length >= 10) continue;
    const id = m.author?.id ?? rec?.authorId;
    const t = String(m.content || rec?.content || '').replace(/\s+/g, ' ').slice(0, 90);
    lines.push(`${id ? `<@${id}>` : '?'}: ${t || '*(brak treści)*'}`);
  }
  const more = messages.size > lines.length ? `\n… i ${messages.size - lines.length} więcej` : '';
  emit('messages', base('🧹 Usunięto zbiorczo wiadomości', 0xed4245, `Liczba wiadomości: **${messages.size}**\nKanał: <#${channel.id}>\n\n${lines.join('\n')}${more}`), { channelId: channel.id });
}

// ---------- członkowie ----------
async function onMemberAdd(m) {
  if (m.guild.id !== gid) return;
  const age = Date.now() - m.user.createdTimestamp;
  const e = base('📥 Dołączył nowy członek', 0x57f287, usr(m.user)).addFields(
    { name: 'Konto założone', value: ts(m.user.createdTimestamp), inline: true },
    { name: 'Liczba członków', value: String(m.guild.memberCount), inline: true },
  );
  if (age < 7 * 86_400_000) e.addFields({ name: '⚠️ Nowe konto', value: `Ma mniej niż 7 dni (${Math.floor(age / 86_400_000)} d).` });
  emit('members', e, { actor: m.user });
}

async function onMemberRemove(m) {
  if (m.guild.id !== gid) return;
  const roles = m.roles?.cache?.filter((r) => r.id !== gid).map((r) => `<@&${r.id}>`) ?? [];
  const e = base('📤 Członek opuścił serwer', 0xed4245, usr(m.user ?? { id: m.id })).addFields(
    { name: 'Na serwerze od', value: m.joinedTimestamp ? ts(m.joinedTimestamp) : '*nieznane*', inline: true },
    { name: 'Role', value: roles.length ? cut(roles.slice(0, 20).join(' ')) : '—' },
  );
  emit('members', e, { actor: m.user });
}

async function onMemberUpdate(o, n) {
  if (n.guild.id !== gid || o.partial) return;
  if (o.nickname !== n.nickname) {
    emit('members', base('🏷️ Zmiana nicku', 0x5865f2, usr(n.user)).addFields({ name: 'Przed', value: cut(o.nickname ?? '—'), inline: true }, { name: 'Po', value: cut(n.nickname ?? '—'), inline: true }), { actor: n.user });
  }
  const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
  const removed = o.roles.cache.filter((r) => !n.roles.cache.has(r.id));
  if (added.size || removed.size) {
    const ex = await executor(AuditLogEvent.MemberRoleUpdate, n.id);
    const e = base('🎭 Zmiana ról członka', 0x5865f2, usr(n.user));
    if (added.size) e.addFields({ name: '➕ Dodano', value: added.map((r) => `<@&${r.id}>`).join(' ') });
    if (removed.size) e.addFields({ name: '➖ Odebrano', value: removed.map((r) => `<@&${r.id}>`).join(' ') });
    e.addFields({ name: 'Wykonał', value: who(ex) });
    emit('members', e, { actor: n.user });
  }
}

// ---------- role ----------
const permList = (list) => (list.length ? list.map((p) => `\`${p}\``).join(', ').slice(0, 900) : '—');

async function onRoleCreate(r) {
  if (r.guild.id !== gid) return;
  const ex = await executor(AuditLogEvent.RoleCreate, r.id);
  emit('roles', base('🆕 Utworzono rolę', 0x57f287, `<@&${r.id}> (\`${r.name}\`)`).addFields({ name: 'Utworzył', value: who(ex) }));
}
async function onRoleDelete(r) {
  if (r.guild.id !== gid) return;
  const ex = await executor(AuditLogEvent.RoleDelete, r.id);
  emit('roles', base('🗑️ Usunięto rolę', 0xed4245, `**${r.name}** (\`${r.id}\`)`).addFields({ name: 'Usunął', value: who(ex) }));
}
async function onRoleUpdate(o, n) {
  if (n.guild.id !== gid) return;
  const diff = [];
  if (o.name !== n.name) diff.push({ name: 'Nazwa', value: `${cut(o.name, 200)} → ${cut(n.name, 200)}` });
  if (o.color !== n.color) diff.push({ name: 'Kolor', value: `#${o.color.toString(16).padStart(6, '0')} → #${n.color.toString(16).padStart(6, '0')}` });
  if (o.hoist !== n.hoist) diff.push({ name: 'Wyświetlana osobno', value: `${o.hoist ? 'tak' : 'nie'} → ${n.hoist ? 'tak' : 'nie'}` });
  if (o.mentionable !== n.mentionable) diff.push({ name: 'Można wzmiankować', value: `${o.mentionable ? 'tak' : 'nie'} → ${n.mentionable ? 'tak' : 'nie'}` });
  const gained = o.permissions.missing(n.permissions);
  const lost = n.permissions.missing(o.permissions);
  if (gained.length) diff.push({ name: '➕ Nowe uprawnienia', value: permList(gained) });
  if (lost.length) diff.push({ name: '➖ Odebrane uprawnienia', value: permList(lost) });
  if (!diff.length) return; // np. sama zmiana kolejności ról
  const ex = await executor(AuditLogEvent.RoleUpdate, n.id);
  emit('roles', base('🛠️ Zmieniono rolę', 0xfee75c, `<@&${n.id}>`).addFields(...diff, { name: 'Zmienił', value: who(ex) }));
}

// ---------- kanały i wątki ----------
const chType = (c) => ChannelType[c.type] ?? String(c.type);

async function onChannelCreate(c) {
  if (c.guild?.id !== gid) return;
  const ex = await executor(AuditLogEvent.ChannelCreate, c.id);
  emit('channels', base('🆕 Utworzono kanał', 0x57f287, `<#${c.id}> (\`${c.name}\`)`).addFields({ name: 'Typ', value: String(chType(c)), inline: true }, { name: 'Utworzył', value: who(ex), inline: true }), { channelId: c.id });
}
async function onChannelDelete(c) {
  if (c.guild?.id !== gid) return;
  const ex = await executor(AuditLogEvent.ChannelDelete, c.id);
  emit('channels', base('🗑️ Usunięto kanał', 0xed4245, `**#${c.name}** (\`${c.id}\`)`).addFields({ name: 'Typ', value: String(chType(c)), inline: true }, { name: 'Usunął', value: who(ex), inline: true }), { channelId: c.id });
}
async function onChannelUpdate(o, n) {
  if (n.guild?.id !== gid) return;
  const diff = [];
  const cmp = (label, a, b) => {
    if ((a ?? null) !== (b ?? null)) diff.push({ name: label, value: `${cut(a ?? '—', 300)} → ${cut(b ?? '—', 300)}` });
  };
  cmp('Nazwa', o.name, n.name);
  cmp('Temat', o.topic, n.topic);
  cmp('NSFW', o.nsfw, n.nsfw);
  cmp('Tryb powolny (s)', o.rateLimitPerUser, n.rateLimitPerUser);
  cmp('Kategoria', o.parentId ? `<#${o.parentId}>` : null, n.parentId ? `<#${n.parentId}>` : null);
  cmp('Limit użytkowników', o.userLimit, n.userLimit);
  cmp('Bitrate', o.bitrate, n.bitrate);
  const ow = (c) => [...(c.permissionOverwrites?.cache?.values() ?? [])].map((x) => `${x.id}:${x.allow.bitfield}:${x.deny.bitfield}`).sort().join('|');
  if (ow(o) !== ow(n)) diff.push({ name: 'Uprawnienia kanału', value: `zmieniono nadpisania uprawnień (${o.permissionOverwrites?.cache?.size ?? 0} → ${n.permissionOverwrites?.cache?.size ?? 0})` });
  if (!diff.length) return;
  const ex = await executor(AuditLogEvent.ChannelUpdate, n.id);
  emit('channels', base('🛠️ Zmieniono kanał', 0xfee75c, `<#${n.id}>`).addFields(...diff, { name: 'Zmienił', value: who(ex) }), { channelId: n.id });
}
async function onThreadCreate(t, isNew) {
  if (t.guildId !== gid || !isNew) return;
  emit('channels', base('🧵 Utworzono wątek', 0x57f287, `<#${t.id}> w <#${t.parentId}>`), { channelId: t.parentId });
}
async function onThreadDelete(t) {
  if (t.guildId !== gid) return;
  emit('channels', base('🧵 Usunięto wątek', 0xed4245, `**${t.name}** w <#${t.parentId}>`), { channelId: t.parentId });
}

// ---------- serwer, bany ----------
async function onGuildUpdate(o, n) {
  if (n.id !== gid) return;
  const diff = [];
  const cmp = (label, a, b) => {
    if ((a ?? null) !== (b ?? null)) diff.push({ name: label, value: `${cut(a ?? '—', 300)} → ${cut(b ?? '—', 300)}` });
  };
  cmp('Nazwa', o.name, n.name);
  cmp('Ikona', o.icon, n.icon ? '(zmieniona)' : '—');
  cmp('Poziom weryfikacji', o.verificationLevel, n.verificationLevel);
  cmp('Kanał AFK', o.afkChannelId ? `<#${o.afkChannelId}>` : null, n.afkChannelId ? `<#${n.afkChannelId}>` : null);
  cmp('Link vanity', o.vanityURLCode, n.vanityURLCode);
  cmp('Właściciel', o.ownerId ? `<@${o.ownerId}>` : null, n.ownerId ? `<@${n.ownerId}>` : null);
  if (!diff.length) return;
  const ex = await executor(AuditLogEvent.GuildUpdate, n.id);
  emit('server', base('🏠 Zmieniono ustawienia serwera', 0xfee75c, '').addFields(...diff, { name: 'Zmienił', value: who(ex) }));
}

async function onBanAdd(b) {
  if (b.guild.id !== gid) return;
  await sleep(Number(process.env.LOGS_BAN_WAIT_MS ?? 6000)); // dajemy czas modułowi moderacji na zapisanie własnej sprawy
  if (recentCase(b.user.id, ['ban', 'tempban'])) return;
  const ex = await executor(AuditLogEvent.MemberBanAdd, b.user.id);
  emit('moderation', base('🔨 Ban (poza botem)', 0xed4245, usr(b.user)).addFields({ name: 'Zbanował', value: who(ex), inline: true }, { name: 'Powód', value: cut(b.reason ?? ex?.reason ?? '—', 500), inline: true }), { actor: b.user });
}
async function onBanRemove(b) {
  if (b.guild.id !== gid) return;
  await sleep(Number(process.env.LOGS_BAN_WAIT_MS ?? 3000));
  if (recentCase(b.user.id, ['unban'])) return;
  const ex = await executor(AuditLogEvent.MemberBanRemove, b.user.id);
  emit('moderation', base('🔓 Odbanowano (poza botem)', 0x57f287, usr(b.user)).addFields({ name: 'Odbanował', value: who(ex) }), { actor: b.user });
}

// ---------- głosowe ----------
async function onVoice(o, n) {
  if ((n.guild ?? o.guild)?.id !== gid) return;
  const member = n.member ?? o.member;
  if (!member) return;
  const user = member.user;
  if (o.channelId === n.channelId) return; // mute/deaf itp. pomijamy
  let e;
  if (!o.channelId) e = base('🔊 Wejście na kanał głosowy', 0x57f287, `${usr(user)}\nKanał: <#${n.channelId}>`);
  else if (!n.channelId) e = base('🔇 Wyjście z kanału głosowego', 0xed4245, `${usr(user)}\nKanał: <#${o.channelId}>`);
  else e = base('🔀 Zmiana kanału głosowego', 0x5865f2, `${usr(user)}\n<#${o.channelId}> → <#${n.channelId}>`);
  emit('voice', e, { channelId: n.channelId ?? o.channelId, actor: user });
}

async function sendTest(by) {
  const c = cfg();
  const target = c.channelId || Object.values(c.channelsByCat).find(Boolean);
  if (!target) return { ok: false, msg: 'Najpierw ustaw kanał logów.' };
  try {
    const ch = await client.channels.fetch(target);
    await ch.send({ embeds: [base('🧪 Test logów serwerowych', 0xfee75c, `Testowy wpis z panelu (${by}).`).setTimestamp()] });
    return { ok: true, msg: 'Testowy log wysłany.' };
  } catch (err) {
    return { ok: false, msg: `Nie udało się wysłać: ${short(err)}` };
  }
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
  const on = (ev, fn) => client.on(ev, safe(fn));
  on(Events.MessageCreate, remember);
  on(Events.MessageDelete, onMessageDelete);
  on(Events.MessageUpdate, onMessageUpdate);
  on(Events.MessageBulkDelete, onBulkDelete);
  on(Events.GuildMemberAdd, onMemberAdd);
  on(Events.GuildMemberRemove, onMemberRemove);
  on(Events.GuildMemberUpdate, onMemberUpdate);
  on(Events.GuildRoleCreate, onRoleCreate);
  on(Events.GuildRoleDelete, onRoleDelete);
  on(Events.GuildRoleUpdate, onRoleUpdate);
  on(Events.ChannelCreate, onChannelCreate);
  on(Events.ChannelDelete, onChannelDelete);
  on(Events.ChannelUpdate, onChannelUpdate);
  on(Events.ThreadCreate, onThreadCreate);
  on(Events.ThreadDelete, onThreadDelete);
  on(Events.GuildUpdate, onGuildUpdate);
  on(Events.GuildBanAdd, onBanAdd);
  on(Events.GuildBanRemove, onBanRemove);
  on(Events.VoiceStateUpdate, onVoice);
}

module.exports = { start, cfg, CATS, DEFAULTS, buffer, sendTest };
