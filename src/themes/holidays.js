// holidays.js: motywy świąt i rocznic (Walentynki, Wielkanoc, 3 Maja, Halloween, 11 Listopada, urodziny Herbatnika...) – czysty CSS, bez skryptów.
// Podpina się pod xmas.js: motyw świąteczny/noworoczny ma pierwszeństwo, w pozostałe dni działa kalendarz świąt (lub wymuszony motyw).
const TZ = process.env.TZ || 'Europe/Warsaw';
const DAY = 86_400_000;
const COUNT = { low: 30, mid: 60, high: 100, storm: 170 };
const SPEED = { slow: 1.5, normal: 1, fast: 0.65 };

const ymd = (y, m, d) => Date.UTC(y, m - 1, d);
const dayNum = (dayMs) => Math.round(dayMs / DAY);
const daysPl = (n) => (Math.abs(n) === 1 ? 'dzień' : 'dni');

/** Niedziela Wielkanocna (kalendarz gregoriański) jako UTC-północ. */
function easter(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}

// Palety: bg, card, line, text, muted, accent (przyciski i akcenty), a2 (drugi kolor banera i paska)
const P = {
  red: { bg: '#14080c', card: '#1f0d13', line: '#4a1c28', text: '#fbf3f4', muted: '#c9a3aa', accent: '#dc143c', a2: '#ffffff' },
  pink: { bg: '#1a0a14', card: '#26101e', line: '#5a2342', text: '#fff1f7', muted: '#d6a5bd', accent: '#ff4d8d', a2: '#ffb3d1' },
  purple: { bg: '#140c22', card: '#1d1233', line: '#41306b', text: '#f6f1ff', muted: '#b9a9dc', accent: '#a56bff', a2: '#ff9ad5' },
  spring: { bg: '#0d1a12', card: '#14261b', line: '#2f5a3c', text: '#f4fbe9', muted: '#a9c7a0', accent: '#8fd14f', a2: '#ffe066' },
  orange: { bg: '#0d0a14', card: '#17101f', line: '#3b2a4d', text: '#fff4e8', muted: '#c4a98f', accent: '#ff7a1a', a2: '#a56bff' },
  candle: { bg: '#0a0a0c', card: '#131316', line: '#2c2a26', text: '#f3ece0', muted: '#a69d8e', accent: '#e8a23a', a2: '#fff1c9' },
  rose: { bg: '#190d12', card: '#25131b', line: '#573040', text: '#fff2f5', muted: '#d3a8b5', accent: '#e8708f', a2: '#ffd1dc' },
  blue: { bg: '#0a1220', card: '#101c33', line: '#26406e', text: '#eef4ff', muted: '#a3b7d9', accent: '#4d94ff', a2: '#9fd0ff' },
  party: { bg: '#0c1020', card: '#141a33', line: '#2f3b73', text: '#f5f7ff', muted: '#aab4dc', accent: '#ff5d73', a2: '#ffd23f' },
  cookie: { bg: '#150e08', card: '#21160c', line: '#5a3d1f', text: '#fff6e8', muted: '#d1b896', accent: '#e0a72f', a2: '#ffe3a3' },
  donut: { bg: '#1a0e12', card: '#27141b', line: '#5e3342', text: '#fff3ee', muted: '#d7b0b3', accent: '#ff7eb6', a2: '#ffd9a0' },
  gold: { bg: '#14110a', card: '#201a0e', line: '#524319', text: '#fff9e6', muted: '#cdbf8f', accent: '#e3b43c', a2: '#fff3b0' },
};

const pl = (n) => `${n} ${daysPl(n)}`;

/** Lista świąt. main(y) = dzień główny, before/after = okno w dniach, text(off) = napis na banerze. */
const HOLIDAYS = [
  { id: 'babcia', name: 'Dzień Babci i Dziadka', main: (y) => ymd(y, 1, 21), before: 0, after: 1, pal: P.rose, head: ['👵', '👴'], fall: ['🌸', '💐', '🍪', '❤️'], text: (o) => (o === 0 ? '👵 Wszystkiego najlepszego z okazji Dnia Babci! 💐' : '👴 Wszystkiego najlepszego z okazji Dnia Dziadka! 🍪') },
  { id: 'tlusty', name: 'Tłusty Czwartek', main: (y) => easter(y) - 52 * DAY, before: 0, after: 0, pal: P.donut, head: ['🍩', '🍩'], fall: ['🍩', '🥯', '🍪'], text: () => '🍩 Tłusty Czwartek – smacznego pączka! 🍩' },
  { id: 'walentynki', name: 'Walentynki', main: (y) => ymd(y, 2, 14), before: 0, after: 0, pal: P.pink, head: ['💘', '💘'], fall: ['❤️', '💖', '💕', '🌹'], text: () => '💘 Wesołych Walentynek! 💘' },
  { id: 'kobiet', name: 'Dzień Kobiet', main: (y) => ymd(y, 3, 8), before: 0, after: 0, pal: P.purple, head: ['🌷', '🌷'], fall: ['🌷', '🌸', '💜'], text: () => '🌷 Wszystkiego najlepszego z okazji Dnia Kobiet! 🌷' },
  { id: 'aprilis', name: 'Prima Aprilis', main: (y) => ymd(y, 4, 1), before: 0, after: 0, pal: P.party, head: ['🤡', '🃏'], fall: ['🃏', '🎭', '🤡', '🎈'], text: () => '🤡 Prima Aprilis – nie wierz we wszystko, co czytasz! 🃏' },
  { id: 'wielkanoc', name: 'Wielkanoc', main: (y) => easter(y), before: 7, after: 1, pal: P.spring, head: ['🐣', '🌷'], fall: ['🥚', '🐣', '🐰', '🌷', '🌼'], text: (o) => (o < 0 ? `🐣 Do Wielkanocy zostało ${pl(-o)} – czas na koszyczek! 🥚` : o === 0 ? '🐣 Wesołych Świąt Wielkanocnych! 🐰' : '💦 Śmigus-dyngus! Mokrego, wesołego Lanego Poniedziałku! 💦') },
  { id: 'majowka', name: 'Majówka i 3 Maja', main: (y) => ymd(y, 5, 3), before: 2, after: 0, pal: P.red, head: ['🇵🇱', '🇵🇱'], fall: ['🇵🇱', '❤️', '🤍'], flag: true, text: (o) => (o === -2 ? '☀️ Wesołej majówki! ☀️' : o === -1 ? '🇵🇱 Dzień Flagi Rzeczypospolitej Polskiej 🇵🇱' : '🇵🇱 Wszystkiego dobrego w Święto Konstytucji 3 Maja! 🇵🇱') },
  { id: 'matki', name: 'Dzień Matki', main: (y) => ymd(y, 5, 26), before: 0, after: 0, pal: P.rose, head: ['💐', '💐'], fall: ['💐', '🌸', '❤️', '🌷'], text: () => '💐 Wszystkiego najlepszego z okazji Dnia Matki! 💐' },
  { id: 'dziecka', name: 'Dzień Dziecka', main: (y) => ymd(y, 6, 1), before: 0, after: 0, pal: P.party, head: ['🎈', '🧸'], fall: ['🎈', '🧸', '🍭', '⭐'], rise: true, text: () => '🎈 Wszystkiego najlepszego z okazji Dnia Dziecka! 🧸' },
  { id: 'bozecialo', name: 'Boże Ciało', main: (y) => easter(y) + 60 * DAY, before: 0, after: 0, pal: P.gold, head: ['✝️', '🌸'], fall: ['🌸', '🌼', '🤍'], text: () => '✝️ Błogosławionego Święta Bożego Ciała 🌸' },
  { id: 'ojca', name: 'Dzień Ojca', main: (y) => ymd(y, 6, 23), before: 0, after: 0, pal: P.blue, head: ['👔', '👔'], fall: ['👔', '⚽', '🔧', '⭐'], text: () => '👔 Wszystkiego najlepszego z okazji Dnia Ojca! 👔' },
  { id: 'wojsko', name: 'Święto Wojska Polskiego', main: (y) => ymd(y, 8, 15), before: 0, after: 0, pal: P.red, head: ['🇵🇱', '🇵🇱'], fall: ['🇵🇱', '🤍', '❤️'], flag: true, text: () => '🇵🇱 Święto Wojska Polskiego – dziękujemy żołnierzom! 🇵🇱' },
  { id: 'nauczyciela', name: 'Dzień Edukacji Narodowej', main: (y) => ymd(y, 10, 14), before: 0, after: 0, pal: P.blue, head: ['📚', '🍎'], fall: ['📚', '🍎', '✏️'], text: () => '📚 Dzień Edukacji Narodowej – dziękujemy nauczycielom! 🍎' },
  { id: 'halloween', name: 'Halloween', main: (y) => ymd(y, 10, 31), before: 0, after: 0, pal: P.orange, head: ['🎃', '🦇'], fall: ['🎃', '🦇', '👻', '🕸️'], text: () => '🎃 Happy Halloween! Strach się bać… 👻' },
  { id: 'zaduszki', name: 'Wszystkich Świętych i Zaduszki', main: (y) => ymd(y, 11, 1), before: 0, after: 1, pal: P.candle, head: ['🕯️', '🕯️'], fall: ['🕯️', '✨'], rise: true, calm: true, text: () => '🕯️ Wszystkich Świętych – pamiętamy o tych, którzy odeszli 🕯️' },
  { id: 'niepodleglosc', name: 'Narodowe Święto Niepodległości', main: (y) => ymd(y, 11, 11), before: 1, after: 0, pal: P.red, head: ['🇵🇱', '🇵🇱'], fall: ['🇵🇱', '❤️', '🤍'], flag: true, text: (o) => (o < 0 ? '🇵🇱 Jutro Narodowe Święto Niepodległości 🇵🇱' : '🇵🇱 Wszystkiego dobrego w Narodowe Święto Niepodległości! 🇵🇱') },
];

const BDAY = { id: 'bday', name: 'Urodziny Herbatnika', pal: P.cookie, head: ['🎂', '🍪'], fall: ['🍪', '🎈', '🎉', '🎂'], text: null };
const FIXED_IDS = [...HOLIDAYS.map((h) => h.id), 'bday'];

const DEFAULTS = { hol_auto: true, hol_off: [], hol_force: '', hol_bday: '01-10', hol_bday_text: '🎂 Wszystkiego najlepszego, Herbatniku! 🍪', hol_custom: [] };
const conf = (c) => ({ ...DEFAULTS, ...c, hol_off: Array.isArray(c?.hol_off) ? c.hol_off : [], hol_custom: Array.isArray(c?.hol_custom) ? c.hol_custom : [] });

function today(now = new Date()) {
  const [y, m, d] = now.toLocaleDateString('sv-SE', { timeZone: TZ }).split('-').map(Number);
  return { y, m, d, ms: ymd(y, m, d) };
}

const validMd = (s) => /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s ?? '');
const mdParts = (s) => s.split('-').map(Number);
const colorOk = (s) => /^#[0-9a-f]{6}$/i.test(s ?? '');

/** Paleta ciemna zbudowana z jednego koloru akcentu (dla własnych świąt). */
function paletteFrom(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const mix = (k, base) => `#${[r, g, b].map((v, i) => Math.round(base[i] + (v - base[i]) * k).toString(16).padStart(2, '0')).join('')}`;
  return { bg: mix(0.1, [8, 8, 14]), card: mix(0.16, [14, 14, 22]), line: mix(0.38, [30, 30, 44]), text: '#f6f4fa', muted: '#b5b0c4', accent: hex, a2: mix(0.45, [255, 255, 255]) };
}

/** Wszystkie święta (stałe + urodziny + własne) jako obiekty z oknem na dany rok. */
function allFor(y, c) {
  const x = conf(c);
  const list = HOLIDAYS.map((h) => ({ ...h, mainMs: h.main(y) }));
  const [bm, bd] = validMd(x.hol_bday) ? mdParts(x.hol_bday) : [1, 10];
  list.push({
    ...BDAY,
    mainMs: ymd(y, bm, bd),
    before: 3,
    after: 1,
    text: (o) => (o < 0 ? `🎂 Do urodzin Herbatnika zostało ${pl(-o)}! 🍪` : o === 0 ? x.hol_bday_text : '🍪 Dziękujemy, że świętujecie z nami! 🎉'),
  });
  for (const [i, e] of x.hol_custom.entries()) {
    if (!validMd(e?.md) || !e?.name) continue;
    const [m, d] = mdParts(e.md);
    list.push({ id: `c${i + 1}`, name: e.name, custom: true, mainMs: ymd(y, m, d), before: 0, after: Math.min(6, Math.max(0, (Number(e.days) || 1) - 1)), pal: paletteFrom(colorOk(e.color) ? e.color : '#5865f2'), head: [e.emoji || '🎉', e.emoji || '🎉'], fall: [e.emoji || '🎉', '✨'], text: () => e.text || e.name });
  }
  return list;
}

/** Które święto jest dziś? Zwraca { h, off } albo null. forced – id wymuszonego motywu. */
function find(c, now = new Date(), { forced = true } = {}) {
  const x = conf(c);
  const t = today(now);
  const cand = [...allFor(t.y, x), ...allFor(t.y + 1, x), ...allFor(t.y - 1, x)];
  if (forced && x.hol_force) {
    const same = cand.filter((h) => h.id === x.hol_force);
    if (same.length) {
      const best = same.map((h) => ({ h, off: dayNum(t.ms - h.mainMs) })).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0];
      return { h: best.h, off: 0, forced: true }; // podgląd: pokazujemy tekst dnia głównego święta
    }
  }
  for (const h of cand) {
    if (x.hol_off.includes(h.id)) continue;
    const off = dayNum(t.ms - h.mainMs);
    if (off >= -h.before && off <= h.after) return { h, off };
  }
  return null;
}

/** Wywoływane z xmas.inject: zwraca święto do pokazania albo null (motyw świąteczny/noworoczny ma pierwszeństwo). */
function pick(c, xmasActive, now = new Date()) {
  const x = conf(c);
  const f = x.hol_force ? find(c, now) : null;
  if (f) return f;
  if (xmasActive || x.hol_auto === false) return null;
  return find(c, now, { forced: false });
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

const cache = new Map();
function build(h, c) {
  const x = conf(c);
  const key = JSON.stringify([h.id, h.pal, h.fall, h.rise, h.calm, h.flag, h.head, x.intensity, x.speed]);
  if (cache.has(key)) return cache.get(key);
  const p = h.pal;
  const dark = lum(p.accent) > 0.55 ? '#1b1500' : '#fff';
  const n = Math.round((COUNT[x.intensity] ?? 60) * (h.calm ? 0.25 : 0.4));
  const k = (SPEED[x.speed] ?? 1) * (h.calm ? 1.6 : 1);
  const r = rng(Array.from(h.id).reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  let css = `body{padding-top:${h.flag ? 6 : 0}px}
:root{--bg:${p.bg};--card:${p.card};--line:${p.line};--text:${p.text};--muted:${p.muted};--accent:${p.accent};--ok:#2fa05a;--err:#e5484d;--h1:${p.accent};--h2:${p.a2}}
header{border-bottom:3px solid transparent!important;border-image:linear-gradient(90deg,${p.accent},${p.a2},${p.accent}) 1!important;background-image:linear-gradient(90deg,${p.accent}22,${p.a2}14)}
button:not(.danger):not(.small){background:linear-gradient(180deg,${p.a2},${p.accent});color:${dark}}
button.small{background:${p.card};color:${p.text};border:1px solid ${p.line}}
a{color:${p.a2}}
.stat{border-color:${p.line}}
.stat b{color:${p.a2}}
.card{border-color:${p.line};box-shadow:0 10px 30px -14px rgba(0,0,0,.6)}
h1::before{content:"${h.head[0]} "}
h1::after{content:" ${h.head[1]}"}
.hl-banner{display:block;text-align:center;padding:16px 16px 9px;font-weight:800;letter-spacing:.3px}
.hl-gold{display:inline-block;font-size:17px;background:linear-gradient(90deg,var(--h1),var(--h2),var(--h1));background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:hlshine 5s linear infinite}
@keyframes hlshine{to{background-position:-200% 0}}`;
  let markup = '';
  if (h.flag) {
    css += '\n.hl-flag{position:fixed;top:0;left:0;right:0;height:6px;z-index:9998;pointer-events:none;background:linear-gradient(#fff 50%,#dc143c 50%)}';
    markup += '<div class="hl-flag" aria-hidden="true"></div>';
  }
  css += `
@keyframes hlfall{to{transform:translateY(108vh)}}
@keyframes hlrise{from{transform:translateY(0)}to{transform:translateY(-112vh)}}
@keyframes hlsway{0%,100%{translate:calc(var(--a)*-1) 0}50%{translate:var(--a) 0}}
.hl-fall{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:9997}
.hl-fall i{position:absolute;top:-34px;font-style:normal;font-size:var(--fs);line-height:1;opacity:var(--o);animation:hlfall var(--d) linear var(--dl) infinite,hlsway var(--sd) ease-in-out var(--dl) infinite}
.hl-fall.up i{top:auto;bottom:-40px;animation-name:hlrise,hlsway}`;
  const bits = [];
  for (let i = 0; i < n; i++) {
    const dur = (10 + r() * 10) * k;
    bits.push(`<i style="left:${(r() * 100).toFixed(1)}%;--fs:${(13 + r() * 14).toFixed(0)}px;--o:${(h.calm ? 0.45 + r() * 0.4 : 0.6 + r() * 0.4).toFixed(2)};--d:${dur.toFixed(1)}s;--dl:-${(r() * dur).toFixed(1)}s;--a:${(8 + r() * 30).toFixed(0)}px;--sd:${(3 + r() * 4).toFixed(1)}s">${h.fall[i % h.fall.length]}</i>`);
  }
  markup += `<div class="hl-fall${h.rise ? ' up' : ''}" aria-hidden="true">${bits.join('')}</div>`;
  css += '\n@media (prefers-reduced-motion:reduce){.hl-fall i,.hl-gold{animation:none!important}.hl-fall{display:none}}\n@media print{.hl-fall,.hl-flag,.hl-banner{display:none}}';
  const out = { css, markup };
  cache.set(key, out);
  return out;
}

/** Wstrzykuje motyw święta do gotowego HTML-a. */
function inject(html, found, c) {
  try {
    if (typeof html !== 'string' || !html.includes('</head>')) return html;
    const { h, off } = found;
    const { css, markup } = build(h, c);
    const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]);
    const banner = `<div class="hl-banner" role="status"><span class="hl-gold">${esc(h.text(off))}</span></div>`;
    return html.replace('</head>', () => `<style id="holiday-${esc(h.id)}">${css}</style></head>`).replace(/<body[^>]*>/, (m) => m + banner + markup);
  } catch (err) {
    console.warn('holidays: błąd motywu:', err.message);
    return html;
  }
}

// ---------- panel ----------
const fmt = (ms) => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Najbliższe wystąpienie okna święta: { start, end } w UTC ms (dziś lub w przyszłości). */
function nextWindow(h, c, now = new Date()) {
  const t = today(now);
  for (const y of [t.y, t.y + 1]) {
    const hh = allFor(y, c).find((q) => q.id === h.id);
    if (!hh) continue;
    const start = hh.mainMs - hh.before * DAY;
    const end = hh.mainMs + hh.after * DAY;
    if (end >= t.ms) return { start, end, main: hh.mainMs };
  }
  return null;
}

function section(c, esc, now = new Date()) {
  const x = conf(c);
  const cur = pick(c, false, now);
  const t = today(now);
  const all = allFor(t.y, x).filter((h) => !h.custom);
  const upcoming = [...allFor(t.y, x), ...allFor(t.y + 1, x)]
    .map((h) => ({ h, w: nextWindow(h, x, now) }))
    .filter((q) => q.w && q.w.start > t.ms && !x.hol_off.includes(q.h.id))
    .sort((a, b) => a.w.start - b.w.start)[0];
  const rows = all
    .map((h) => {
      const w = nextWindow(h, x, now);
      const when = w ? (w.start === w.end ? fmt(w.start) : `${fmt(w.start)} – ${fmt(w.end)}`) : '—';
      const on = !x.hol_off.includes(h.id);
      return `<label class="check" style="margin:8px 0 0"><input type="checkbox" name="hol_on" value="${esc(h.id)}"${on ? ' checked' : ''}> <span>${esc(h.head[0])} ${esc(h.name)} <span class="muted" style="font-weight:400">· ${esc(when)}</span></span></label>`;
    })
    .join('');
  const custom = Array.from({ length: 5 }, (_, i) => x.hol_custom[i] ?? {});
  const cRows = custom
    .map((e, i) => `<div class="row" style="margin-top:8px"><div style="flex:2;min-width:150px"><input type="text" name="hc_name_${i}" maxlength="60" placeholder="Nazwa święta" value="${esc(e.name ?? '')}"></div>
      <div style="max-width:110px"><input type="text" name="hc_md_${i}" maxlength="5" placeholder="MM-DD" value="${esc(e.md ?? '')}"></div>
      <div style="max-width:70px"><input type="number" name="hc_days_${i}" min="1" max="7" placeholder="dni" value="${esc(e.days ?? '')}"></div>
      <div style="max-width:90px"><input type="text" name="hc_emoji_${i}" maxlength="8" placeholder="🎉" value="${esc(e.emoji ?? '')}"></div>
      <div style="max-width:70px"><input type="color" name="hc_color_${i}" value="${esc(e.color ?? '#5865f2')}"></div>
      <div style="flex:3;min-width:180px"><input type="text" name="hc_text_${i}" maxlength="120" placeholder="Tekst na banerze" value="${esc(e.text ?? '')}"></div></div>`)
    .join('');
  const options = [['', '— według kalendarza —'], ...allFor(t.y, x).map((h) => [h.id, `${h.head[0]} ${h.name}`])]
    .map(([v, l]) => `<option value="${esc(v)}"${x.hol_force === v ? ' selected' : ''}>${esc(l)}</option>`)
    .join('');
  return `<h2 style="margin-top:26px">🗓️ Święta i rocznice</h2>
    <p class="muted">Poza okresem świątecznym i noworocznym panel sam zmienia wygląd na święta z listy. ${cur ? `Teraz: <b>${esc(cur.h.head[0])} ${esc(cur.h.name)}</b>.` : upcoming ? `Najbliższe: <b>${esc(upcoming.h.head[0])} ${esc(upcoming.h.name)}</b> (${esc(fmt(upcoming.w.start))}).` : ''}</p>
    <label class="check"><input type="checkbox" name="hol_auto" value="1"${x.hol_auto !== false ? ' checked' : ''}> Włączaj motywy świąt automatycznie według kalendarza</label>
    <div class="grid"><div><label for="holforce">Wymuś motyw (podgląd lub własny wybór)</label><select id="holforce" name="hol_force">${options}</select><span class="hint">Wymuszony motyw działa niezależnie od daty i od trybu motywu świątecznego.</span></div></div>
    <label>Które święta mają być włączone</label>${rows}
    <h2 style="margin-top:22px">🎂 Urodziny Herbatnika</h2>
    <div class="grid"><div><label for="hbd">Data (MM-DD)</label><input id="hbd" type="text" name="hol_bday" maxlength="5" value="${esc(x.hol_bday)}"><span class="hint">Domyślnie 01-10. Motyw pojawia się 3 dni wcześniej (z odliczaniem) i dzień po.</span></div>
      <div><label for="hbt">Życzenia w dniu urodzin</label><input id="hbt" type="text" name="hol_bday_text" maxlength="120" value="${esc(x.hol_bday_text)}"></div></div>
    <h2 style="margin-top:22px">➕ Własne święta (maks. 5)</h2>
    <p class="muted" style="margin-top:-6px">Nazwa, data MM-DD, liczba dni, emoji, kolor i tekst baneru. Puste wiersze są pomijane.</p>${cRows}`;
}

function saveExtra(form, target) {
  const enabled = new Set(form.getAll('hol_on'));
  target.hol_auto = form.get('hol_auto') === '1';
  target.hol_off = FIXED_IDS.filter((id) => !enabled.has(id));
  const force = form.get('hol_force') ?? '';
  const customOk = new Set(Array.from({ length: 5 }, (_, i) => `c${i + 1}`));
  target.hol_force = FIXED_IDS.includes(force) || customOk.has(force) ? force : '';
  const bday = (form.get('hol_bday') ?? '').trim();
  target.hol_bday = validMd(bday) ? bday : '01-10';
  target.hol_bday_text = (form.get('hol_bday_text') ?? '').trim().slice(0, 120) || DEFAULTS.hol_bday_text;
  const custom = [];
  for (let i = 0; i < 5; i++) {
    const name = (form.get(`hc_name_${i}`) ?? '').trim().slice(0, 60);
    const md = (form.get(`hc_md_${i}`) ?? '').trim();
    if (!name || !validMd(md)) continue;
    const days = Math.min(7, Math.max(1, parseInt(form.get(`hc_days_${i}`) ?? '1', 10) || 1));
    custom.push({ name, md, days, emoji: (form.get(`hc_emoji_${i}`) ?? '').trim().slice(0, 8), color: colorOk(form.get(`hc_color_${i}`)) ? form.get(`hc_color_${i}`) : '#5865f2', text: (form.get(`hc_text_${i}`) ?? '').trim().slice(0, 120) });
  }
  target.hol_custom = custom;
}

module.exports = { pick, inject, find, section, saveExtra, easter, HOLIDAYS, allFor, nextWindow };
