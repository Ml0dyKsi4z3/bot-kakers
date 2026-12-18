// Bot Discord: skrzynka dla nowych członków + Invite Tracker + panel admina (konta, personalizacja) w przeglądarce.
const fs = require('node:fs');
const path = require('node:path');

// ---------- mini-loader pliku .env (bez dodatkowych paczek) ----------
(function loadEnvFile() {
  const file = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
})();

// ---------- walidacja konfiguracji ----------
const token = process.env.DISCORD_TOKEN;
const guildId = process.env.GUILD_ID ?? '';
const adminPassword = process.env.ADMIN_PASSWORD ?? '';
const problems = [];
if (!token) problems.push('Brak DISCORD_TOKEN.');
if (!/^[0-9]{15,22}$/.test(guildId)) problems.push('GUILD_ID musi być ID serwera (same cyfry).');
if (adminPassword.length < 8) problems.push('ADMIN_PASSWORD musi mieć co najmniej 8 znaków.');
if (problems.length) {
  console.error('❌ Błędna konfiguracja (.env):\n - ' + problems.join('\n - '));
  process.exit(1);
}

let djs;
try {
  djs = require('discord.js');
} catch {
  console.error('❌ Brak paczki discord.js – uruchom najpierw: npm install');
  process.exit(1);
}
const {
  Client,
  GatewayIntentBits,
  Events,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  SlashCommandBuilder,
  InteractionContextType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = djs;

const db = require('./core/db.js');
const { attemptClaim } = require('./economy/claim.js');
const { normalizeTradeLink } = require('./core/trade.js');
const { startWeb } = require('./panel/web.js');
const { createTracker } = require('./discord/invites.js');
const giveaways = require('./economy/giveaways.js');
const dminbox = require('./panel/dminbox.js');

// Invite Tracker wymaga uprzywilejowanego intentu „Server Members Intent” (Developer Portal → Bot).
// Nie chcesz go? Ustaw w .env: INVITE_TRACKER=0 – bot wystartuje jak wcześniej, bez śledzenia zaproszeń.
const trackInvites = process.env.INVITE_TRACKER !== '0';
const intents = [GatewayIntentBits.Guilds];
if (trackInvites) intents.push(GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildMembers);
// Serverkit (logi, levele, powitania): dodatkowe intenty. Uprzywilejowany jest tylko „Server Members” (włączony już dla Invite Trackera).
intents.push(GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildModeration);
// Komendy z prefiksem „3” (np. 3lvl, 3ban) czytają treść wiadomości: włącz „Message Content Intent” w Developer Portal → Bot.
if (process.env.PREFIX_COMMANDS !== '0') intents.push(GatewayIntentBits.MessageContent);
// Skrzynka DM w panelu (dminbox.js): potrzebne wiadomości prywatne i ich treść (Message Content Intent).
intents.push(GatewayIntentBits.DirectMessages);
const client = new Client({ intents: [...new Set(intents)], partials: [djs.Partials.Message, djs.Partials.Channel] });
const tracker = trackInvites ? createTracker({ client, guildId, db }) : null;
if (tracker) tracker.attach();
const getGuild = () => client.guilds.cache.get(guildId) ?? null;

// ---------- publiczny embed z przyciskiem ----------
const renderText = (text, s) => text.replaceAll('{chance}', String(s.chance)).replaceAll('{days}', String(s.newMemberDays));

function publicMessage() {
  const s = db.settings(guildId);
  const pool = db.pool(guildId);
  const embed = new EmbedBuilder()
    .setTitle(renderText(s.embed.title, s).slice(0, 256))
    .setDescription(renderText(s.embed.description, s).slice(0, 4000))
    .setColor(s.embed.color)
    .setFooter({ text: `Tylko dla osób, które dołączyły do serwera w ciągu ostatnich ${s.newMemberDays} dni` });
  if (pool.limited) {
    embed.addFields({
      name: '📦 Pozostała pula',
      value: pool.empty ? '**Pula wyczerpana**' : `**${pool.remaining}** z ${pool.limit} skrzynek`,
    });
  }
  const button = new ButtonBuilder()
    .setCustomId('crate:claim')
    .setLabel(s.embed.buttonLabel)
    .setEmoji('🎁')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(!s.enabled || pool.empty);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

async function sendEmbed(channelId) {
  const guild = getGuild();
  if (!guild) throw new Error('Bot nie jest na tym serwerze (sprawdź GUILD_ID i zaproszenie).');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) throw new Error('Nie znaleziono kanału tekstowego.');
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const perms = channel.permissionsFor(me);
  const missing = ['ViewChannel', 'SendMessages', 'EmbedLinks'].filter((p) => !perms?.has(p));
  if (missing.length) throw new Error(`bot nie ma uprawnień na tym kanale: ${missing.join(', ')}`);

  const s = db.settings(guildId);
  if (s.panelMessage) {
    // usuń poprzedni embed, żeby nie było dwóch aktywnych
    try {
      const oldChannel = await client.channels.fetch(s.panelMessage.channelId);
      const oldMessage = await oldChannel.messages.fetch(s.panelMessage.messageId);
      await oldMessage.delete();
    } catch {
      /* stara wiadomość już nie istnieje – ok */
    }
  }
  const message = await channel.send(publicMessage());
  s.panelMessage = { channelId: channel.id, messageId: message.id };
  db.save();
}

async function sendCustomEmbed(channelId, data) {
  const guild = getGuild();
  if (!guild) throw new Error('Bot nie jest na tym serwerze (sprawdź GUILD_ID i zaproszenie).');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.send) throw new Error('Nie znaleziono kanału tekstowego.');
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const perms = channel.permissionsFor(me);
  const missing = ['ViewChannel', 'SendMessages', 'EmbedLinks'].filter((perm) => !perms?.has(perm));
  if (missing.length) throw new Error(`bot nie ma uprawnień na tym kanale: ${missing.join(', ')}`);

  const embed = new EmbedBuilder().setColor(data.color);
  if (data.title) embed.setTitle(data.title);
  if (data.description) embed.setDescription(data.description);
  if (data.url) embed.setURL(data.url);
  if (data.author) embed.setAuthor({ name: data.author });
  if (data.footer) embed.setFooter({ text: data.footer });
  if (data.imageUrl) embed.setImage(data.imageUrl);
  if (data.thumbnailUrl) embed.setThumbnail(data.thumbnailUrl);
  if (data.fields.length) embed.addFields(data.fields);
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function refreshPublic() {
  const s = db.settings(guildId);
  if (!s.panelMessage) return;
  const channel = await client.channels.fetch(s.panelMessage.channelId);
  const message = await channel.messages.fetch(s.panelMessage.messageId);
  await message.edit(publicMessage());
}

// Po wygranej odświeżamy embed z pulą, ale z opóźnieniem 3 s i łącząc kilka wygranych naraz
// w jedną edycję (Discord ogranicza liczbę edycji wiadomości).
let refreshTimer = null;
function scheduleRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    refreshPublic().catch((err) => console.warn('Nie udało się odświeżyć embeda z pulą:', err.message));
  }, 3000);
}

async function sendLog(embed) {
  const { logChannelId } = db.settings(guildId);
  if (!logChannelId) return;
  try {
    const channel = await client.channels.fetch(logChannelId);
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn('Nie udało się wysłać logu:', err.message);
  }
}

// ---------- trade link zwycięzcy ----------
const TRADE_EXAMPLE = 'https://steamcommunity.com/tradeoffer/new/?partner=...&token=...';

const tradeRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('crate:trade').setLabel('Podaj trade link').setEmoji('🔗').setStyle(ButtonStyle.Success),
  );

/** Wysyła zwycięzcy DM z prośbą o trade link. Zwraca 'off' | 'sent' | 'failed'. */
async function sendTradeDm(user) {
  if (!db.settings(guildId).tradeLinkDm) return 'off';
  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle('🎁 Wygrałeś skrzynkę!')
    .setDescription(
      `Wygrałeś skrzynkę na serwerze **${getGuild()?.name ?? 'Discord'}**. Żeby odebrać nagrodę, podaj swój **Steam trade link**.\n\n` +
        '1. Kliknij przycisk poniżej.\n' +
        '2. Wklej link w okienku. Znajdziesz go na Steam: Ekwipunek → Oferty wymiany → „Kto może wysyłać mi oferty wymiany?” → Trade URL.\n\n' +
        'Link posłuży **tylko** do wysłania Ci nagrody. Nigdy nie podawaj nikomu hasła do Steam ani kodów Steam Guard – bot ich nie potrzebuje.',
    )
    .setFooter({ text: 'Wiadomość automatyczna od bota serwera.' });
  try {
    await user.send({ embeds: [embed], components: [tradeRow()] });
    return 'sent';
  } catch (err) {
    console.warn(`Nie udało się wysłać DM do ${user.id} (zablokowane wiadomości prywatne?):`, err.message);
    return 'failed';
  }
}

/** Przycisk „Podaj trade link” (otwiera okienko) i wysłanie okienka. Działa w DM i na serwerze. */
async function handleTrade(i) {
  const flags = i.inGuild() ? MessageFlags.Ephemeral : undefined; // w DM nie ma wiadomości „ephemeral”
  const u = db.guild(guildId).users[i.user.id];
  if (!u || !(u.wins > 0 || u.crates > 0)) {
    return i.reply({ content: '🙅 Nie masz wygranej skrzynki, więc nie musisz podawać trade linku.', flags });
  }

  if (i.isButton()) {
    const input = new TextInputBuilder()
      .setCustomId('tradeLink')
      .setLabel('Twój Steam trade link')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder(TRADE_EXAMPLE)
      .setMaxLength(300)
      .setRequired(true);
    if (u.tradeLink) input.setValue(u.tradeLink);
    const modal = new ModalBuilder()
      .setCustomId('crate:trade:submit')
      .setTitle('Steam trade link')
      .addComponents(new ActionRowBuilder().addComponents(input));
    return i.showModal(modal);
  }

  const link = normalizeTradeLink(i.fields.getTextInputValue('tradeLink'));
  if (!link) {
    return i.reply({
      content: `❌ To nie wygląda jak trade link ze Steam. Powinien mieć postać:\n\`${TRADE_EXAMPLE}\`\nKliknij przycisk jeszcze raz i wklej cały link.`,
      flags,
    });
  }
  u.username = i.user.username;
  u.tradeLink = link;
  u.tradeLinkAt = Date.now();
  db.save();
  dminbox.recordTradeLink(i.user, link); // link widoczny w panelu → 💬 DM → „Linki”
  await i.reply({ content: '✅ Zapisałem Twój trade link. Nagroda zostanie wysłana na ten link.', flags });

  // W logu na Discordzie NIE ma samego linku – zobaczysz go tylko w panelu (strona „Wygrani”).
  await sendLog(
    new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('🔗 Podano trade link')
      .setDescription(`${i.user} (\`${i.user.username}\`, \`${i.user.id}\`) podał trade link. Zobacz go w panelu → Wygrani.`)
      .setTimestamp(),
  );
}

// ---------- kliknięcie w przycisk ----------
async function handleClaim(i) {
  const res = await attemptClaim(i);
  const ephemeral = MessageFlags.Ephemeral;

  if (res.status === 'disabled') return i.reply({ content: '⛔ Skrzynki są teraz wyłączone.', flags: ephemeral });
  if (res.status === 'not_new') {
    return i.reply({
      content: `🔒 Ta skrzynka jest tylko dla nowych członków (osoby, które dołączyły w ciągu ostatnich **${res.days}** dni).`,
      flags: ephemeral,
    });
  }
  if (res.status === 'no_attempts') return i.reply({ content: '🙅 Już wykorzystałeś swoje próby.', flags: ephemeral });
  if (res.status === 'pool_empty') {
    return i.reply({ content: '📦 Pula skrzynek jest wyczerpana. Twoja próba nie została zużyta.', flags: ephemeral });
  }

  const won = res.status === 'won';
  const poolLine = res.pool.limited ? `\n📦 Pozostała pula: **${res.pool.remaining}** z ${res.pool.limit}.` : '';

  // Zwycięzca dostaje DM z prośbą o trade link. Jeśli DM jest zablokowane, przycisk trafia do tej odpowiedzi.
  let tradeLine = '';
  let components = [];
  if (won) {
    await i.deferReply({ flags: ephemeral }); // wysłanie DM może chwilę potrwać
    const dm = await sendTradeDm(i.user);
    if (dm === 'sent') {
      tradeLine = '\n📩 Wysłałem Ci wiadomość prywatną. Podaj w niej swój **Steam trade link**, żeby odebrać nagrodę.';
    } else if (dm === 'failed') {
      tradeLine = '\n⚠️ Nie mogę wysłać Ci wiadomości prywatnej (masz je zablokowane). Kliknij przycisk poniżej i podaj **Steam trade link**.';
      components = [tradeRow()];
    }
  }

  const embed = new EmbedBuilder()
    .setColor(won ? 0x57f287 : 0xed4245)
    .setTitle(won ? '🎉 Wypadła skrzynka!' : '😕 Tym razem się nie udało')
    .setDescription(
      (won
        ? `Gratulacje! Skrzynki w ekwipunku: **${res.crates}**.`
        : `Szansa wynosiła ${res.chance}%${res.tagBonus ? ` (w tym +${res.tagBonus}% za tag serwera 🏷️)` : ''}.` +
          (res.attemptsLeft > 0 ? ` Pozostałe próby: **${res.attemptsLeft}**.` : '')) +
        poolLine +
        tradeLine,
    );
  if (won) await i.editReply({ embeds: [embed], components });
  else await i.reply({ embeds: [embed], flags: ephemeral });

  if (won) {
    const { rewardRoleId } = db.settings(guildId);
    if (rewardRoleId) {
      await i.member.roles
        .add(rewardRoleId, 'Wylosowana skrzynka')
        .catch((err) => console.warn('Nie udało się nadać roli (rola bota musi być wyżej!):', err.message));
    }
  }
  await sendLog(
    new EmbedBuilder()
      .setColor(won ? 0x57f287 : 0x747f8d)
      .setTitle(won ? '🎁 Wypadła skrzynka' : '❌ Brak skrzynki')
      .setDescription(`${i.user} (\`${i.user.username}\`, \`${i.user.id}\`)`)
      .setTimestamp(),
  );

  if (won && res.pool.limited) {
    scheduleRefresh(); // pokaż nową wartość puli w embedzie na kanale
    if (res.pool.empty) {
      await sendLog(
        new EmbedBuilder()
          .setColor(0xfee75c)
          .setTitle('📦 Pula skrzynek wyczerpana')
          .setDescription(`Wszystkie ${res.pool.limit} skrzynek zostało wylosowanych. Przycisk na kanale jest wyłączony.`)
          .setTimestamp(),
      );
    }
  }
}

async function showInventory(i) {
  const s = db.settings(guildId);
  const u = db.user(guildId, i.user.id);
  const pool = db.pool(guildId);
  const poolText = pool.limited ? ` · pozostała pula: **${pool.remaining}** z ${pool.limit}` : '';
  return i.reply({
    content: `🎁 Skrzynki: **${u.crates}** · wykorzystane próby: **${u.attempts}/${s.maxAttempts}**${poolText}`,
    flags: MessageFlags.Ephemeral,
  });
}

client.on(Events.InteractionCreate, async (i) => {
  try {
    // Trade link działa też w wiadomościach prywatnych (wtedy i.guildId jest puste).
    const isTradeButton = i.isButton() && i.customId === 'crate:trade';
    const isTradeModal = i.isModalSubmit() && i.customId === 'crate:trade:submit';
    if ((isTradeButton || isTradeModal) && (!i.guildId || i.guildId === guildId)) return await handleTrade(i);

    if (i.guildId !== guildId) return;
    if (i.isButton() && i.customId.startsWith('gw:')) return await giveaways.onButton(i);
    if (i.isChatInputCommand() && i.commandName === 'skrzynki') return await showInventory(i);
    if (tracker && i.isChatInputCommand() && i.commandName === 'zaproszenia') return await tracker.showStats(i);
    if (i.isButton() && i.customId === 'crate:claim') return await handleClaim(i);
  } catch (err) {
    console.error('Błąd interakcji:', err);
    if (i.isRepliable()) {
      if (i.deferred && !i.replied) await i.editReply({ content: '❌ Coś poszło nie tak.' }).catch(() => {});
      else if (!i.replied && !i.deferred) {
        await i.reply({ content: '❌ Coś poszło nie tak.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
});

// ---------- start ----------
const commands = [
  new SlashCommandBuilder()
    .setName('skrzynki')
    .setDescription('Sprawdź swoje skrzynki i próby')
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
];

if (trackInvites) {
  commands.push(
    new SlashCommandBuilder()
      .setName('zaproszenia')
      .setDescription('Sprawdź, ile osób zaprosił użytkownik')
      .addUserOption((o) => o.setName('uzytkownik').setDescription('Kogo sprawdzić (domyślnie Ty)'))
      .setContexts(InteractionContextType.Guild)
      .toJSON(),
  );
}

// komendy z modułów (moderacja, levele, funkcje podstawowe) – jedna rejestracja razem z resztą,
// dzięki temu bot nie przekracza dziennego limitu tworzenia komend przy każdym restarcie
for (const mk of [() => require('./moderation/moderation.js').buildCommands(), () => require('./discord/serverkit.js').commands()]) {
  try {
    commands.push(...mk());
  } catch (err) {
    console.warn('Nie udało się dołączyć komend modułu:', err.message);
  }
}

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Zalogowano jako ${c.user.tag}`);
  giveaways.start({ client, guildId });
  dminbox.start({ client, guildId });
  require('./panel/panelpro.js').start({ client, guildId });
  require('./economy/winners.js').start({ client, guildId });
  require('./panel/dashboard.js').start({ client, guildId });
  require('./moderation/moderation.js').start({ client, guildId });
  require('./panel/embedbuttons.js').start({ client, guildId });
  require('./discord/serverkit.js').start({ client, guildId });
  require('./discord/prefix.js').start({ client, guildId });
  if (tracker) await tracker.init();
  if (!getGuild()) {
    console.warn('⚠️ Bota nie ma na serwerze o ID GUILD_ID – dodaj go linkiem z README.');
  } else {
    await c.application.commands
      .set(commands, guildId)
      .catch((err) => console.warn('Nie udało się zarejestrować komend:', err.message));
  }

  startWeb(
    {
      guildId,
      listChannels: async () => {
        const guild = getGuild();
        if (!guild) return [];
        const all = await guild.channels.fetch();
        return [...all.values()]
          .filter((ch) => ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((ch) => ({ id: ch.id, name: ch.name }));
      },
      listRoles: async () => {
        const guild = getGuild();
        if (!guild) return [];
        const all = await guild.roles.fetch();
        return [...all.values()]
          .filter((r) => r.id !== guild.id && !r.managed)
          .sort((a, b) => b.position - a.position)
          .map((r) => ({ id: r.id, name: r.name }));
      },
      sendEmbed,
      sendCustomEmbed,
      refreshPublic,
      resolveUsername: (id) => client.users.fetch(id).then((u) => u.username),
    },
    {
      password: adminPassword,
      port: Number(process.env.PORT) || 3000,
      host: process.env.HOST || '0.0.0.0',
      secureCookie: process.env.COOKIE_SECURE === '1',
      trustProxy: process.env.TRUST_PROXY === '1',
    },
  );
});

process.on('unhandledRejection', (err) => console.error('Nieobsłużony błąd:', err));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('Zamykanie…');
    db.save();
    client.destroy();
    process.exit(0);
  });
}

client.login(token).catch((err) => {
  if (/disallowed intents/i.test(String(err?.message))) {
    console.error('❌ Discord odrzucił intenty. Włącz „Message Content Intent” i „Server Members Intent” w Developer Portal → Bot, albo dopisz PREFIX_COMMANDS=0 do .env.');
  } else {
    console.error('❌ Logowanie nie powiodło się:', err?.message ?? err);
  }
  process.exit(1);
});
