// Prosty magazyn danych w pliku JSON (bez natywnych zależności).
// Node jest jednowątkowy, a operacje sprawdź→zapisz są synchroniczne,
// więc nie ma wyścigów przy jednoczesnych kliknięciach.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_SETTINGS = {
  enabled: true,
  chance: 33, // w procentach, 0–100 (do 2 miejsc po przecinku)
  tagChance: 30, // dodatkowa szansa (%) dla osób z tagiem serwera na profilu (0 = bez bonusu)
  newMemberDays: 7, // „nowy” = dołączył nie dawniej niż X dni temu
  maxAttempts: 1, // ile razy jedna osoba może kliknąć (na zawsze)
  poolLimit: null, // łączna pula skrzynek do wylosowania; null = bez limitu
  poolGiven: 0, // ile skrzynek już wylosowano z puli (ręczne dodanie w panelu tego nie zwiększa)
  tradeLinkDm: true, // po wygranej wyślij zwycięzcy DM z prośbą o Steam trade link
  logChannelId: null,
  rewardRoleId: null,
  embed: {
    title: '🎁 Skrzynka dla nowych!',
    description:
      'Dołączyłeś niedawno? Kliknij przycisk poniżej i sprawdź, czy masz szczęście!\n\n' +
      'Szansa na skrzynkę: **{chance}%**',
    buttonLabel: 'Otwórz!',
    color: 0x5865f2,
  },
  panelMessage: null, // { channelId, messageId } – ostatnio wysłany embed
  panel: {
    // personalizacja wyglądu panelu w przeglądarce
    title: 'Skrzynki · panel admina',
    emoji: '🎁',
    accent: '#5865f2',
    theme: 'dark', // dark | light | amoled
    radius: 12, // zaokrąglenie kart (px)
    width: 980, // maksymalna szerokość treści (px)
    bgImage: '', // link do obrazka tła (http/https), puste = brak
    bgColor: '', // własny kolor tła (#rrggbb), puste = z motywu
    bgDim: 40, // przyciemnienie obrazka w % (0–90)
    cardOpacity: 90, // krycie kart w % przy obrazku tła (30–100)
  },
  invites: {
    // Invite Tracker
    enabled: true,
    channelId: null, // kanał z powiadomieniami o dołączeniach (null = brak)
    message: 'Użytkownik {user} dołączył. Zaprosił go {inviter} (kod `{code}`, zaproszeń: **{count}**).',
  },
};

let data = { guilds: {} };

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) return;
  try {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!data.guilds) data.guilds = {};
  } catch (err) {
    const backup = `${FILE}.corrupt-${Date.now()}`;
    fs.copyFileSync(FILE, backup);
    console.error(`Uszkodzony db.json – kopia w ${backup}, startuję z pustą bazą.`, err);
    data = { guilds: {} };
  }
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE); // atomowy zapis – plik nie zostanie „w połowie”
}

function guild(guildId) {
  const g = (data.guilds[guildId] ??= { settings: {}, users: {} });
  g.users ??= {};
  g.accounts ??= {}; // konta do panelu: { login: { role, salt, hash, createdAt, lastLoginAt } }
  g.invites ??= { inviters: {}, members: {} }; // dane Invite Trackera
  g.invites.inviters ??= {};
  g.invites.members ??= {};
  g.settings ??= {};
  // dopełnij brakujące klucze (np. po aktualizacji bota)
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in g.settings)) g.settings[key] = structuredClone(value);
  }
  g.settings.embed = { ...DEFAULT_SETTINGS.embed, ...g.settings.embed };
  g.settings.panel = { ...DEFAULT_SETTINGS.panel, ...g.settings.panel };
  g.settings.invites = { ...DEFAULT_SETTINGS.invites, ...g.settings.invites };
  return g;
}

const settings = (guildId) => guild(guildId).settings;

function user(guildId, userId) {
  return (guild(guildId).users[userId] ??= {
    username: null,
    attempts: 0,
    wins: 0,
    crates: 0,
    lastAttemptAt: null,
    lastWinAt: null,
    tradeLink: null,
    tradeLinkAt: null,
  });
}

function stats(guildId) {
  const users = Object.entries(guild(guildId).users);
  const triedUsers = users.filter(([, u]) => u.attempts > 0);
  const attempts = users.reduce((sum, [, u]) => sum + u.attempts, 0);
  const wins = users.reduce((sum, [, u]) => sum + u.wins, 0);
  const crates = users.reduce((sum, [, u]) => sum + u.crates, 0);
  const top = users
    .filter(([, u]) => u.crates > 0)
    .sort((a, b) => b[1].crates - a[1].crates)
    .slice(0, 10)
    .map(([id, u]) => ({ id, crates: u.crates }));
  return { players: triedUsers.length, attempts, wins, crates, top };
}

/** Stan puli skrzynek: { limited, limit, given, remaining, empty }. remaining = null, gdy bez limitu. */
function pool(guildId) {
  const s = settings(guildId);
  const limited = Number.isInteger(s.poolLimit) && s.poolLimit >= 0;
  const given = Number.isInteger(s.poolGiven) && s.poolGiven > 0 ? s.poolGiven : 0;
  const remaining = limited ? Math.max(0, s.poolLimit - given) : null;
  return { limited, limit: limited ? s.poolLimit : null, given, remaining, empty: limited && remaining === 0 };
}

load();

module.exports = { save, guild, settings, user, stats, pool, DEFAULT_SETTINGS };
