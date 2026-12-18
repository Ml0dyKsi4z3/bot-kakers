// levelpreset.js: gotowe ustawienia systemu leveli „jednym kliknięciem” + import własnego pliku JSON w panelu.
// Import tworzy brakujące role-nagrody (po nazwie), ustawia krzywą XP, nagrody, głosowe, ogłoszenia i rangę 100+.
const db = require('../core/db.js');
const levels = require('./levels.js');

let client = null;
let gid = null;
const guild = () => client?.guilds.cache.get(gid) ?? null;
const short = (e) => String(e?.message ?? e).slice(0, 140);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_JSON = 30_000;

/** Wbudowany preset „Herbatnik” (ten sam co w pliku herbatnik-levele.json). */
const BUILTIN = {
  "nazwa": "Herbatnik – standardowy system leveli",
  "wersja": 1,
  "enabled": true,
  "curve": {
    "a": 0.3,
    "b": 8,
    "c": 100
  },
  "xp": {
    "min": 15,
    "max": 25,
    "cooldownSec": 60
  },
  "voice": {
    "enabled": true,
    "perMinute": 5,
    "minUsers": 2,
    "countMuted": false
  },
  "announce": {
    "mode": "channel",
    "message": "🍪 {user} awansował na poziom **{level}**! Tak trzymać!"
  },
  "stackRewards": false,
  "rewards": [
    {
      "level": 1,
      "name": "🍪 Okruszek",
      "color": "#c9a27a",
      "hoist": false
    },
    {
      "level": 5,
      "name": "🍪 Kruchy Herbatnik",
      "color": "#d4a76a",
      "hoist": false
    },
    {
      "level": 10,
      "name": "☕ Miłośnik Herbatki",
      "color": "#b9824a",
      "hoist": false
    },
    {
      "level": 15,
      "name": "🫖 Parzący Herbatę",
      "color": "#4caf8a",
      "hoist": false
    },
    {
      "level": 20,
      "name": "🍯 Miodowy Herbatnik",
      "color": "#e0a72f",
      "hoist": false
    },
    {
      "level": 30,
      "name": "🧁 Mistrz Wypieków",
      "color": "#e57fb0",
      "hoist": false
    },
    {
      "level": 40,
      "name": "🍫 Czekoladowy Herbatnik",
      "color": "#8b5a3c",
      "hoist": false
    },
    {
      "level": 50,
      "name": "👑 Herbatnikowy Szlachcic",
      "color": "#9b59b6",
      "hoist": true
    },
    {
      "level": 60,
      "name": "🔥 Złoty Herbatnik",
      "color": "#f39c12",
      "hoist": true
    },
    {
      "level": 75,
      "name": "💎 Diamentowy Herbatnik",
      "color": "#3fc1e8",
      "hoist": true
    }
  ],
  "milestone": {
    "enabled": true,
    "level": 100,
    "name": "🏆 Legenda Herbatników",
    "color": "#f1c40f",
    "hoist": true,
    "announce": true
  }
};

const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isName = (v) => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 100;

/** Sprawdza preset i zwraca znormalizowaną kopię albo { error }. */
function validate(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { error: 'Plik musi być obiektem JSON.' };
  const out = {};
  if (p.enabled !== undefined) out.enabled = p.enabled !== false;
  if (p.curve !== undefined) {
    const k = p.curve;
    if (!isNum(k?.a, 0, 50) || !isNum(k?.b, 0, 1000) || !isNum(k?.c, 10, 100000)) return { error: 'curve: a 0–50, b 0–1000, c 10–100000 (XP na poziom = a·n² + b·n + c).' };
    out.curve = { a: k.a, b: k.b, c: k.c };
  }
  if (p.xp !== undefined) {
    const x = p.xp;
    if (!isInt(x?.min, 0, 1000) || !isInt(x?.max, 0, 1000) || x.min > x.max || !isInt(x?.cooldownSec, 0, 3600)) return { error: 'xp: min ≤ max (0–1000) i cooldownSec 0–3600.' };
    out.xp = { min: x.min, max: x.max, cooldownSec: x.cooldownSec };
  }
  if (p.voice !== undefined) {
    const v = p.voice;
    if (!isInt(v?.perMinute, 0, 500) || !isInt(v?.minUsers, 1, 20)) return { error: 'voice: perMinute 0–500, minUsers 1–20.' };
    out.voice = { enabled: v.enabled !== false, perMinute: v.perMinute, minUsers: v.minUsers, countMuted: v.countMuted === true };
  }
  if (p.announce !== undefined) {
    const a = p.announce;
    if (!['channel', 'fixed', 'dm', 'off'].includes(a?.mode) || typeof a?.message !== 'string' || !a.message.trim() || a.message.length > 500) return { error: 'announce: mode (channel/fixed/dm/off) i message 1–500 znaków.' };
    out.announce = { mode: a.mode, message: a.message.trim() };
  }
  if (p.stackRewards !== undefined) out.stackRewards = p.stackRewards === true;
  if (p.rewards !== undefined) {
    if (!Array.isArray(p.rewards) || p.rewards.length > 25) return { error: 'rewards: lista do 25 pozycji.' };
    const seen = new Set();
    out.rewards = [];
    for (const [i, r] of p.rewards.entries()) {
      if (!isInt(r?.level, 1, 1000) || !isName(r?.name) || (r.color !== undefined && !HEX.test(r.color))) return { error: `rewards[${i}]: level 1–1000, name 1–100 znaków, color #rrggbb.` };
      if (seen.has(r.level)) return { error: `rewards: poziom ${r.level} występuje dwa razy.` };
      seen.add(r.level);
      out.rewards.push({ level: r.level, name: r.name.trim(), color: r.color ?? '#99aab5', hoist: r.hoist === true });
    }
    out.rewards.sort((a, b) => a.level - b.level);
  }
  if (p.milestone !== undefined) {
    const m = p.milestone;
    if (!isInt(m?.level, 1, 1000) || !isName(m?.name) || (m.color !== undefined && !HEX.test(m.color))) return { error: 'milestone: level 1–1000, name 1–100 znaków, color #rrggbb.' };
    out.milestone = { enabled: m.enabled !== false, level: m.level, name: m.name.trim(), color: m.color ?? '#f1c40f', hoist: m.hoist !== false, announce: m.announce !== false };
  }
  return { value: out };
}

async function ensureRoles(rewards) {
  const g = guild();
  if (!g) throw new Error('Bota nie ma na serwerze.');
  await g.roles.fetch().catch(() => {});
  let created = 0;
  const ids = [];
  for (const r of rewards) {
    let role = g.roles.cache.find((x) => x.name.toLowerCase() === r.name.toLowerCase() && !x.managed);
    if (!role) {
      role = await g.roles.create({ name: r.name, color: parseInt(r.color.slice(1), 16), hoist: r.hoist, mentionable: false, reason: 'Preset systemu leveli' });
      created++;
      await sleep(600); // łagodnie dla limitów Discorda
    }
    ids.push(role.id);
  }
  return { ids, created };
}

/** Stosuje preset. Zwraca { ok, msg }. */
async function applyPreset(raw, { sync = true } = {}) {
  const v = validate(raw);
  if (v.error) return { ok: false, msg: v.error };
  const p = v.value;
  let roleInfo = { ids: [], created: 0 };
  try {
    if (p.rewards?.length) roleInfo = await ensureRoles(p.rewards);
  } catch (err) {
    return { ok: false, msg: `Nie udało się utworzyć ról (bot potrzebuje „Zarządzanie rolami”): ${short(err)}. Ustawienia nie zostały zmienione.` };
  }
  const s = db.settings(gid);
  s.levelsBackup = structuredClone(levels.cfg()); // do cofnięcia
  const c = levels.cfg();
  if (p.enabled !== undefined) c.enabled = p.enabled;
  if (p.curve) c.curve = p.curve;
  if (p.xp) Object.assign(c, { xpMin: p.xp.min, xpMax: p.xp.max, cooldown: p.xp.cooldownSec });
  if (p.voice) c.voice = { ...c.voice, ...p.voice };
  if (p.announce) c.announce = { ...c.announce, mode: p.announce.mode, message: p.announce.message };
  if (p.stackRewards !== undefined) c.stackRewards = p.stackRewards;
  if (p.rewards) c.rewards = p.rewards.map((r, i) => ({ level: r.level, roleId: roleInfo.ids[i] }));
  if (p.milestone) c.milestone = { ...(c.milestone ?? {}), ...p.milestone, roleId: null, lastError: null };
  levels.resetCurve();
  db.save();
  if (sync) {
    levels.syncAll().then((r) => console.log(`[levele] preset: role nałożone (${r.done} osób, zmian: ${r.changed})`)).catch((e) => console.warn('[levele] preset sync:', short(e)));
    try {
      require('./levelcard.js').scan().catch(() => {});
    } catch {
      /* brak modułu karty */
    }
  }
  return { ok: true, msg: `Preset zastosowany. Utworzono ról: ${roleInfo.created}, nagród: ${p.rewards?.length ?? 0}.${sync ? ' Role są nakładane w tle.' : ''}` };
}

function undo() {
  const s = db.settings(gid);
  if (!s.levelsBackup) return { ok: false, msg: 'Brak kopii do cofnięcia.' };
  s.levels = s.levelsBackup;
  delete s.levelsBackup;
  levels.resetCurve();
  db.save();
  return { ok: true, msg: 'Przywrócono poprzednie ustawienia leveli (utworzone role zostają na serwerze).' };
}

async function handle(path, form) {
  const to = '/levels/settings';
  if (path === '/levels/preset/undo') return { to, ...undo() };
  if (form.get('confirm') !== '1') return { to, ok: false, msg: 'Zaznacz potwierdzenie, że ustawienia leveli mają zostać nadpisane.' };
  let raw;
  if (form.get('builtin') === '1') raw = BUILTIN;
  else {
    const text = (form.get('json') ?? '').trim();
    if (!text) return { to, ok: false, msg: 'Wklej zawartość pliku JSON albo użyj gotowego presetu.' };
    if (text.length > MAX_JSON) return { to, ok: false, msg: 'Plik jest za duży.' };
    try {
      raw = JSON.parse(text);
    } catch (err) {
      return { to, ok: false, msg: `To nie jest poprawny JSON: ${short(err)}` };
    }
  }
  const r = await applyPreset(raw, { sync: form.get('sync') === '1' });
  console.log(`[panel] preset leveli: ${r.msg}`);
  return { to, ...r };
}

function presetCard(session, esc) {
  const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
  const k = levels.cfg().curve ?? { a: 5, b: 50, c: 100 };
  const hasBackup = !!db.settings(gid).levelsBackup;
  return `<section class="card"><h2>📥 Gotowy preset / import</h2>
      <p class="muted">Jednym kliknięciem ustawia krzywą XP, nagrody-role (bot sam tworzy brakujące role po nazwie), XP głosowe, ogłoszenia i rangę ${esc(BUILTIN.milestone.level)}+. Obecna krzywa: <code>${esc(k.a)}·n² + ${esc(k.b)}·n + ${esc(k.c)}</code> XP na poziom.</p>
      <form method="post" action="/levels/preset">${csrf}<input type="hidden" name="builtin" value="1">
        <label class="check"><input type="checkbox" name="confirm" value="1"> Rozumiem: ustawienia leveli zostaną nadpisane, a bot utworzy role</label>
        <label class="check"><input type="checkbox" name="sync" value="1" checked> Po imporcie nałóż role według obecnych poziomów</label>
        <div style="margin-top:12px"><button>🍪 Wczytaj preset „Herbatnik”</button></div></form>
      <details style="margin-top:18px"><summary>Import własnego pliku JSON</summary>
        <form method="post" action="/levels/preset" style="margin-top:10px">${csrf}
          <label for="pjson">Zawartość pliku JSON</label><textarea id="pjson" name="json" rows="10" maxlength="${MAX_JSON}" placeholder='{ "curve": { "a": 0.3, "b": 8, "c": 100 }, "rewards": [ ... ] }'></textarea>
          <label class="check"><input type="checkbox" name="confirm" value="1"> Potwierdzam nadpisanie ustawień</label>
          <label class="check"><input type="checkbox" name="sync" value="1" checked> Nałóż role po imporcie</label>
          <div style="margin-top:12px"><button>Importuj</button></div></form></details>
      ${hasBackup ? `<form method="post" action="/levels/preset/undo" style="margin-top:14px">${csrf}<button class="small">↩️ Cofnij ostatni import</button><span class="hint">Przywraca ustawienia leveli sprzed importu. Role utworzone przez import zostają.</span></form>` : ''}</section>`;
}

function start(opts) {
  client = opts.client;
  gid = opts.guildId;
}

module.exports = { start, validate, applyPreset, undo, handle, presetCard, BUILTIN };
