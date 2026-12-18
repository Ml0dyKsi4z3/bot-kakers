// recover-boxes.js: odzyskuje dane SKRZYNEK z kanału logów (np. 855455441538383882) i wpisuje je z powrotem
// do data/db.json — wygrane (wins), próby (attempts), ekwipunek (crates), trade linki i nazwy graczy.
//
// Bot zapisuje w kanale logów embed z każdą próbą:
//   „🎁 Wypadła skrzynka” / „❌ Brak skrzynki” → opis: <@ID> (`nazwa`, `ID`)
//   „🔗 Podano trade link”                    → opis: <@ID> (`nazwa`, `ID`) podał trade link…
// Ten skrypt czyta CAŁĄ historię tego kanału i odtwarza z niej bazę po przeprowadzce na inną maszynę.
//
// Bez żadnych paczek (discord.js nie jest potrzebny) — czyta .env i używa Discord REST API.
//
// Użycie (w folderze bota, w kontenerze — tam jest wolumen z data/db.json):
//   docker compose stop bot
//   docker compose run --rm --no-deps bot node scripts/recover-boxes.js            # tylko raport (nic nie zmienia)
//   docker compose run --rm --no-deps bot node scripts/recover-boxes.js --apply    # wpisuje do data/db.json
//   docker compose up -d
//
// Opcje:
//   --apply          zapisz odzyskane dane do data/db.json (najpierw robi kopię .recover-*.bak)
//   --log-channel    ustaw settings.logChannelId na ten kanał (jeśli logi mają tam wracać)
//   --pool-given     ustaw poolGiven = liczba wygranych (tylko gdy settings.poolLimit jest ustawione)
//   --dry            sam raport (domyślnie, nawet z --apply możesz dodać --dry, żeby najpierw zobaczyć)
//   --keep-attempts  nie ruszaj prób graczom, którzy się powtarzają (domyślnie dostają attempts = 1)
//   --skip-days …    opcjonalnie: dni, których losowań nie liczyć (domyślnie liczy WSZYSTKIE)
//
// Domyślnie skrypt liczy wszystkie wiadomości, a przy zapisie graczom, którzy w logach
// mają więcej niż jedno losowanie („powtarzają się”), ustawia attempts = 1 — próba jest
// ZUŻYTA, więc bot (attempts >= maxAttempts) nie pozwoli im losować ponownie.
//
// Inne kanały / test lokalny:
//   RECOVER_CHANNEL_ID=123…                 inny kanał
//   RECOVER_SKIP_DAYS=2026-12-06,…          to samo co --skip-days
//   RECOVER_FIXTURE=plik.json               zamiast Discorda czyta wiadomości z pliku (do testów)
const fs = require('node:fs');
const path = require('node:path');

// ---------- .env (ten sam mini-loader co w index.js) ----------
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

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const CHANNEL_ID =
  process.env.RECOVER_CHANNEL_ID || argv.find((a) => /^\d{15,22}$/.test(a)) || '855455441538383882';
const TOKEN = process.env.DISCORD_TOKEN ?? '';
const GUILD_ID = process.env.GUILD_ID ?? '';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const APPLY = has('--apply') && !has('--dry');
const SET_LOG = has('--log-channel');
const POOL_GIVEN = has('--pool-given');
const FIXTURE = process.env.RECOVER_FIXTURE || '';
const MAX_MESSAGES = Math.max(100, Number(process.env.RECOVER_MAX || 200000));
const TZ = process.env.TZ || 'Europe/Warsaw'; // ten sam dzień co reszta bota (dashboard/levels)

/** Lista dni (YYYY-MM-DD w strefie TZ), których losowań nie liczymy. */
function parseSkipDays() {
  const eq = argv.find((a) => a.startsWith('--skip-days='));
  const idx = argv.indexOf('--skip-days');
  const next = idx >= 0 ? argv[idx + 1] : undefined;
  const raw =
    (eq ? eq.slice('--skip-days='.length) : undefined) ??
    (next && !next.startsWith('-') ? next : undefined) ??
    process.env.RECOVER_SKIP_DAYS ??
    ''; // domyślnie: liczymy wszystkie wiadomości
  const out = new Set();
  for (const piece of String(raw).split(/[,;\s]+/)) {
    if (!piece) continue;
    if (/^(none|brak|off|0)$/i.test(piece)) continue; // „none” = nie pomijaj żadnego dnia
    let m = piece.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
      out.add(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
      continue;
    }
    m = piece.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (m) {
      out.add(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
      continue;
    }
    console.log(`⚠️ Nie rozumiem dnia „${piece}” (--skip-days) — podaj RRRR-MM-DD.`);
  }
  return out;
}
const SKIP_DAYS = parseSkipDays();
// Gracz, który w logach ma więcej niż jedno losowanie, dostaje przy zapisie attempts = 1 (próba zużyta).
const BLOCK_REPEAT_ATTEMPTS =
  !has('--keep-attempts') && !has('--no-zero-attempts') && !has('--no-block-attempts');
/** Dzień wiadomości w strefie TZ jako YYYY-MM-DD ('' gdy brak daty). */
const dayKey = (ms) => (ms ? new Date(ms).toLocaleDateString('sv-SE', { timeZone: TZ }) : '');
/** Data i godzina w tej samej strefie co pomijane dni (żeby raport i decyzja o dniu się zgadzały). */
const dateInTz = (ms) => (ms ? new Date(ms).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16) : '—');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ---------- Discord REST ----------
const API = 'https://discord.com/api/v10';
async function api(url) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(API + url, {
      headers: {
        Authorization: `Bot ${TOKEN}`,
        'User-Agent': 'DiscordBot (https://github.com/discordjs/discord.js, 14.16.3)',
      },
    });
    if (res.status === 429) {
      const info = await res.json().catch(() => ({}));
      const wait = Math.ceil((Number(info.retry_after) || 1) * 1000) + 300;
      console.log(`⏳ limit Discorda — czekam ${(wait / 1000).toFixed(1)} s…`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`Discord HTTP ${res.status} ${res.statusText}: ${body}`);
    }
    return res.json();
  }
  throw new Error('Discord ciągle odsyła 429 (rate limit) — spróbuj za minutę.');
}

/** Czyta całą historię kanału (od najstarszej wiadomości) — 100 na raz, z przerwami na limit. */
async function fetchMessages() {
  if (FIXTURE) {
    console.log(`📂 Test: czytam wiadomości z pliku ${FIXTURE}`);
    return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  }
  if (!TOKEN) throw new Error('Brak DISCORD_TOKEN w .env — skrypt musi widzieć token bota.');
  const all = [];
  let before = null;
  for (;;) {
    if (all.length >= MAX_MESSAGES) {
      console.log(`\n⚠️ Osiągnięto limit ${MAX_MESSAGES} wiadomości — starsze pomijam (RECOVER_MAX).`);
      break;
    }
    const batch = await api(`/channels/${CHANNEL_ID}/messages?limit=100${before ? `&before=${before}` : ''}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    before = batch[batch.length - 1].id;
    process.stdout.write(`\r📥 pobrano ${all.length} wiadomości…`);
    if (batch.length < 100) break;
    await sleep(1100); // GET messages: ~5 zapytań / 5 s na kanał
  }
  if (all.length) process.stdout.write('\n');
  return all.reverse(); // najstarsze → najnowsze
}

// ---------- rozpoznawanie logów ----------
const ID_RE = /(?:\b|_)(\d{15,22})(?:\b|_)/;
const NAME_ID_RE = /`([^`\n]{1,80})`\s*[,·]?\s*`?(\d{15,22})`?/;

const KIND_RE = [
  ['win', /wypad(?:ła|la)\s+skrzynk/i],
  ['lose', /brak\s+skrzynki/i],
  ['trade', /podano\s+trade\s*link/i],
  ['pool', /pula\s+skrzynek\s+wyczerpana/i],
];

/** Zwraca { kind, userId, username, text } albo null, gdy wiadomość nie jest logiem skrzynki. */
function parseMessage(msg) {
  const embeds = Array.isArray(msg.embeds) ? msg.embeds : [];
  const parts = [];
  for (const e of embeds) {
    if (!e) continue;
    parts.push(String(e.title ?? ''), String(e.description ?? ''));
    for (const f of Array.isArray(e.fields) ? e.fields : []) parts.push(String(f?.name ?? ''), String(f?.value ?? ''));
    if (e.author?.name) parts.push(String(e.author.name));
    if (e.footer?.text) parts.push(String(e.footer.text));
  }
  if (msg.content) parts.push(String(msg.content));
  const hay = parts.filter(Boolean).join('\n');
  if (!hay) return null;

  let kind = null;
  for (const [name, re] of KIND_RE) {
    if (re.test(hay)) {
      kind = name;
      break;
    }
  }
  if (!kind) return null;

  const named = hay.match(NAME_ID_RE);
  const mention = hay.match(/<@!?(\d{15,22})>/);
  const loose = hay.match(ID_RE);
  const userId = named?.[2] || mention?.[1] || loose?.[1] || null;
  if (!userId) return { kind: `${kind}:bez-id`, userId: null, username: null, text: hay.slice(0, 160) };

  const username =
    (named?.[1] || '').trim() ||
    (embeds.find((e) => e?.author?.name)?.author?.name ?? '').trim() ||
    (embeds.find((e) => e?.footer?.text)?.footer?.text ?? '').trim() ||
    null;

  return { kind, userId, username: username || null, text: hay.slice(0, 160) };
}

/** Krótki opis wiadomości do raportu (żeby było widać, co jest w kanale, gdy wzór nie pasuje). */
function sampleOf(msg) {
  const e = (Array.isArray(msg?.embeds) ? msg.embeds : []).find(Boolean);
  const text = [e?.title, e?.description, msg?.content].filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim();
  return (text || '(wiadomość bez treści)').slice(0, 150);
}

// ---------- raport ----------
function aggregate(messages) {
  const users = new Map();
  const counts = { win: 0, lose: 0, trade: 0, pool: 0, unknown: 0, skipped: 0 };
  const skipByDay = {};
  const unknown = [];
  const samples = [];
  let firstAt = 0;
  let lastAt = 0;

  for (const msg of messages) {
    const at = Date.parse(msg?.timestamp ?? '') || Number(BigInt(String(msg?.id ?? 0)) >> 22n) + 1420070400000 || 0;
    if (at) {
      if (!firstAt || at < firstAt) firstAt = at;
      if (at > lastAt) lastAt = at;
    }
    const ev = parseMessage(msg);
    if (!ev) {
      counts.unknown++;
      if (unknown.length < 5) unknown.push(sampleOf(msg));
      continue;
    }
    if (!ev.userId) {
      counts.unknown++;
      if (unknown.length < 5) unknown.push(`${ev.kind}: ${ev.text}`);
      continue;
    }
    // losowania z pominiętych dni nie wchodzą do wygranych ani prób
    if (ev.kind === 'win' || ev.kind === 'lose') {
      const day = dayKey(at);
      if (day && SKIP_DAYS.has(day)) {
        counts.skipped++;
        const s = (skipByDay[day] ??= { win: 0, lose: 0 });
        if (ev.kind === 'win') s.win++;
        else s.lose++;
        continue;
      }
    }

    const u = users.get(ev.userId) ?? {
      id: ev.userId,
      username: null,
      wins: 0,
      attempts: 0,
      lastWinAt: 0,
      lastAttemptAt: 0,
      tradeLinkAt: 0,
      firstAt: 0,
    };
    if (ev.username && !u.username) u.username = ev.username;
    if (at && (!u.firstAt || at < u.firstAt)) u.firstAt = at;

    if (ev.kind === 'win') {
      u.wins++;
      counts.win++;
      if (at > u.lastWinAt) u.lastWinAt = at;
    } else if (ev.kind === 'lose') {
      u.attempts++;
      counts.lose++;
      if (at > u.lastAttemptAt) u.lastAttemptAt = at;
    } else if (ev.kind === 'trade') {
      counts.trade++;
      if (at > u.tradeLinkAt) u.tradeLinkAt = at;
    } else if (ev.kind === 'pool') {
      counts.pool++;
    }
    users.set(u.id, u);
    if (samples.length < 5) samples.push(`${dateInTz(at)} · ${ev.kind} · ${u.username ?? '?'} (${u.id})`);
  }

  // każda próba (wygrana albo przegrana) to jedno kliknięcie
  for (const u of users.values()) u.attempts += u.wins;

  return {
    users: [...users.values()].sort((a, b) => b.wins - a.wins || b.attempts - a.attempts),
    counts,
    skipByDay,
    skipDays: [...SKIP_DAYS].sort(),
    unknown,
    samples,
    messageCount: messages.length,
    firstAt,
    lastAt,
  };
}

function showReport(rep) {
  const date = dateInTz;
  console.log(
    `\n📊 Kanał ${CHANNEL_ID}: ${rep.messageCount} wiadomości (${date(rep.firstAt)} → ${date(rep.lastAt)}, czasy: ${TZ})`,
  );
  console.log(
    `   rozpoznane: ${rep.counts.win} wygranych · ${rep.counts.lose} przegranych prób · ` +
      `${rep.counts.trade} trade linków · ${rep.counts.pool} „pula wyczerpana” · nierozpoznane: ${rep.counts.unknown}`,
  );
  if (rep.skipDays.length) {
    const parts = rep.skipDays.map((d) => {
      const s = rep.skipByDay[d] ?? { win: 0, lose: 0 };
      return `${d}: ${s.win} wygranych / ${s.lose} przegranych`;
    });
    console.log(`   ⏭ pominięte dni (${TZ}): ${parts.join(' · ')} — razem ${rep.counts.skipped} losowań`);
  }
  if (!rep.users.length) {
    console.log('\n❌ Nie znalazłem żadnego logu skrzynki w tym kanale.');
    if (rep.unknown.length) {
      console.log('   Pierwsze nieznane wiadomości (wyślij mi je, to dopasuję wzór):');
      for (const s of rep.unknown) console.log('   • ' + s);
    }
    console.log('   Sprawdź, czy to na pewno kanał logów skrzynek (panel → Skrzynki → Kanał logów).');
    return;
  }
  console.log(`\n👥 Gracze do odzyskania: ${rep.users.length}`);
  console.log('   ' + 'ID'.padEnd(20) + 'nazwa'.padEnd(22) + 'wygrane'.padStart(8) + 'próby'.padStart(7) + '  ostatnia wygrana');
  for (const u of rep.users.slice(0, 30)) {
    console.log(
      '   ' +
        u.id.padEnd(20) +
        String(u.username ?? '—').slice(0, 20).padEnd(22) +
        String(u.wins).padStart(8) +
        String(u.attempts).padStart(7) +
        '  ' +
        date(u.lastWinAt),
    );
  }
  if (rep.users.length > 30) console.log(`   … i ${rep.users.length - 30} więcej (pełna lista w pliku JSON)`);
  if (BLOCK_REPEAT_ATTEMPTS) {
    const repeats = rep.users.filter((u) => u.attempts > 1).length;
    console.log(
      `\n   🚫 przy zapisie attempts = 1 dostanie ${repeats} graczy ` +
        `(powtarzają się w logach, czyli mają >1 losowanie) — próba zużyta, nie mogą losować.`,
    );
  }
  if (rep.samples.length) {
    console.log('\n   Przykłady odczytu:');
    for (const s of rep.samples) console.log('   • ' + s);
  }
}

// ---------- zapis do db.json ----------
function applyToDb(rep) {
  if (!fs.existsSync(DB_FILE)) throw new Error(`Nie ma ${DB_FILE} — zły folder albo wolumen? DATA_DIR=${DATA_DIR}`);
  if (!/^\d{15,22}$/.test(GUILD_ID)) throw new Error('Brak poprawnego GUILD_ID w .env.');

  const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  data.guilds ??= {};
  const g = (data.guilds[GUILD_ID] ??= { settings: {}, users: {} });
  g.settings ??= {};
  g.users ??= {};

  let added = 0;
  let updated = 0;
  for (const r of rep.users) {
    const existed = !!g.users[r.id];
    const u = (g.users[r.id] ??= {
      username: null,
      attempts: 0,
      wins: 0,
      crates: 0,
      lastAttemptAt: null,
      lastWinAt: null,
      tradeLink: null,
      tradeLinkAt: null,
    });
    if (!u.username && r.username) u.username = r.username;
    // max(), a nie „+=”: dzięki temu można bezpiecznie uruchomić skrypt kilka razy
    u.wins = Math.max(num(u.wins), r.wins);
    u.crates = Math.max(num(u.crates), r.wins); // nie wiadomo, ile skrzynek już wydano — oddajemy liczbę wygranych
    // gracz, który w logach się powtarza (>1 losowanie), ma próbę ZUŻYTĄ (attempts = 1), czyli
    // bot nie pozwoli mu losować ponownie; pozostali zachowują swoje próby (max, żeby kilka
    // uruchomień nic nie psuło)
    u.attempts = BLOCK_REPEAT_ATTEMPTS && r.attempts > 1 ? 1 : Math.max(num(u.attempts), r.attempts);
    if (r.lastWinAt) u.lastWinAt = Math.max(num(u.lastWinAt), r.lastWinAt);
    if (r.lastAttemptAt) u.lastAttemptAt = Math.max(num(u.lastAttemptAt), r.lastAttemptAt);
    if (r.tradeLinkAt) u.tradeLinkAt = Math.max(num(u.tradeLinkAt), r.tradeLinkAt);
    if (existed) updated++;
    else added++;
  }

  const totalWins = rep.users.reduce((n, u) => n + u.wins, 0);
  const blocked = rep.users.filter((r) => BLOCK_REPEAT_ATTEMPTS && r.attempts > 1).length;
  if (SET_LOG) g.settings.logChannelId = CHANNEL_ID;
  if (POOL_GIVEN && Number.isInteger(g.settings.poolLimit)) {
    g.settings.poolGiven = Math.max(num(g.settings.poolGiven), totalWins);
  }
  g.recovered ??= {};
  g.recovered[CHANNEL_ID] = {
    at: Date.now(),
    messages: rep.messageCount,
    users: rep.users.length,
    wins: totalWins,
    attempts: rep.users.reduce((n, u) => n + u.attempts, 0),
    skipDays: rep.skipDays,
    skipped: rep.counts.skipped,
    attemptsBlocked: blocked,
  };

  const backup = `${DB_FILE}.recover-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
  fs.copyFileSync(DB_FILE, backup);
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE);

  console.log(`\n💾 Zapisane do ${DB_FILE}`);
  console.log(`   nowych graczy: ${added} · zaktualizowanych: ${updated} · wygranych łącznie: ${totalWins}`);
  if (BLOCK_REPEAT_ATTEMPTS)
    console.log(`   🚫 zablokowani — attempts = 1 (gracze z >1 losowaniem): ${blocked}`);
  if (SET_LOG) console.log(`   settings.logChannelId = ${CHANNEL_ID}`);
  if (POOL_GIVEN) console.log(`   settings.poolGiven = ${g.settings.poolGiven}`);
  console.log(`   kopia zapasowa: ${path.basename(backup)}`);
}

// ---------- start ----------
(async () => {
  console.log(`🔎 Odzyskiwanie skrzynek z kanału ${CHANNEL_ID}`);
  console.log(`   folder danych: ${DATA_DIR}${APPLY ? ' (tryb ZAPISU)' : ' (tylko raport — dodaj --apply, żeby zapisać)'}`);
  console.log(`   pomijane dni: ${SKIP_DAYS.size ? [...SKIP_DAYS].sort().join(', ') : 'brak (liczę wszystko)'}`);

  const messages = await fetchMessages();
  const rep = aggregate(messages);
  showReport(rep);

  const dump = path.join(DATA_DIR, 'recover-boxes.json');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      dump,
      JSON.stringify(
        {
          channelId: CHANNEL_ID,
          scannedAt: Date.now(),
          messageCount: rep.messageCount,
          skipDays: rep.skipDays,
          skipByDay: rep.skipByDay,
          counts: rep.counts,
          users: rep.users,
        },
        null,
        2,
      ),
    );
    console.log(`\n📝 Pełny raport: ${dump}`);
  } catch (err) {
    console.log(`\n⚠️ Nie udało się zapisać raportu JSON: ${err.message}`);
  }

  if (!APPLY) {
    if (rep.users.length) console.log('\nNic nie zmieniłem. Żeby wpisać to do bazy: ten sam skrypt z --apply');
    process.exitCode = rep.users.length ? 0 : 1;
    return;
  }
  if (!rep.users.length) {
    console.log('\nNic do zapisania.');
    process.exitCode = 1;
    return;
  }
  applyToDb(rep);
  console.log('\n✅ Gotowe. Zrestartuj bota: docker compose up -d  (lub docker restart crate-bot)');
})().catch((err) => {
  console.error('\n❌ ' + (err?.message ?? err));
  if (/401|403/.test(String(err?.message))) {
    console.error('   401 = zły token; 403 = bot nie ma dostępu do tego kanału (musi być na serwerze i mieć „View Channel”/„Read Message History”).');
  }
  process.exitCode = 1;
});
