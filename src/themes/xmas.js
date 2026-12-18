// xmas.js: świąteczny motyw panelu (śnieg, lampki, kolory, czapki ze śniegu) – czysty CSS, bez skryptów (panel ma CSP bez JS).
const db = require('../core/db.js');

const GID = () => process.env.GUILD_ID ?? '';
const TZ = process.env.TZ || 'Europe/Warsaw';

const DEFAULTS = { mode: 'off', snow: true, intensity: 'mid', speed: 'normal', lights: true, caps: true, palette: true, emoji: true };
const COUNT = { low: 30, mid: 60, high: 100, storm: 170 };
const SPEED = { slow: 1.5, normal: 1, fast: 0.65 };

function conf() {
  const s = db.settings(GID());
  const p = (s.panel ??= {});
  return { ...DEFAULTS, ...(p.xmas ?? {}) };
}

/** Czy motyw jest teraz aktywny. „auto” = od 1 grudnia do 6 stycznia (czas Europe/Warsaw). */
function isActive(c = conf(), now = new Date()) {
  if (c.mode === 'on') return true;
  if (c.mode !== 'auto') return false;
  const [, m, d] = now.toLocaleDateString('sv-SE', { timeZone: TZ }).split('-').map(Number);
  return m === 12 || (m === 1 && d <= 6);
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

const cache = new Map();

function build(c) {
  const key = JSON.stringify(c);
  if (cache.has(key)) return cache.get(key);
  const r = rng(24122026);
  let css = `@keyframes xmfall{to{transform:translateY(108vh)}}
@keyframes xmsway{0%,100%{translate:calc(var(--a)*-1) 0}50%{translate:var(--a) 0}}
@keyframes xmblink{0%,100%{opacity:1;filter:brightness(1.25)}50%{opacity:.35;filter:brightness(.7)}}
body{padding-top:${c.lights ? 14 : 0}px}`;
  let markup = '';

  if (c.palette) {
    css += `
:root{--bg:#0a1713;--card:#10251d;--line:#24503f;--text:#f3f7f4;--muted:#a3bdb0;--accent:#c62f3d;--ok:#2fa05a;--err:#e5484d}
header{border-bottom:5px solid transparent!important;border-image:repeating-linear-gradient(135deg,#c62f3d 0 12px,#f4f4f4 12px 24px) 1!important;background-image:linear-gradient(90deg,rgba(198,47,61,.16),rgba(47,160,90,.16))}
button:not(.danger):not(.small){background:linear-gradient(180deg,#d63a48,#a8222f)}
button.small{background:#1d3f33}
a{color:#7fd9a2}
.stat{border-color:#2f6a53}`;
  }
  if (c.emoji) css += '\nh1::before{content:"🎄 "}\nh1::after{content:" ⛄"}';
  if (c.caps) {
    css += `
.card{position:relative}
.card::before{content:"";position:absolute;left:14px;right:14px;top:-6px;height:10px;border-radius:10px 10px 4px 4px;background:linear-gradient(#fff,#dfeaf7);box-shadow:0 0 8px rgba(255,255,255,.35)}
.card::after{content:"";position:absolute;left:22px;top:2px;width:10px;height:10px;border-radius:50%;background:#dfeaf7;box-shadow:34px 3px 0 -1px #fff,86px 1px 0 0 #dfeaf7,150px 3px 0 -1px #fff}`;
  }
  if (c.snow) {
    const n = COUNT[c.intensity] ?? COUNT.mid;
    const k = SPEED[c.speed] ?? 1;
    css += `
.xm-snow{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:9999}
.xm-snow i{position:absolute;top:-12px;width:var(--s);height:var(--s);border-radius:50%;background:#fff;opacity:var(--o);animation:xmfall var(--d) linear var(--dl) infinite,xmsway var(--sd) ease-in-out var(--dl) infinite}
.xm-snow i.g{box-shadow:0 0 5px 1px rgba(255,255,255,.7)}
.xm-ground{position:fixed;left:0;right:0;bottom:0;height:20px;pointer-events:none;z-index:9997;background:linear-gradient(to top,rgba(255,255,255,.95),rgba(255,255,255,0));border-radius:50% 50% 0 0/100% 100% 0 0}`;
    const flakes = [];
    for (let i = 0; i < n; i++) {
      const size = 2 + r() * 4 + (r() > 0.88 ? 3 : 0);
      const dur = (9 + r() * 11) * k;
      flakes.push(`<i${size > 5.5 ? ' class="g"' : ''} style="left:${(r() * 100).toFixed(1)}%;--s:${size.toFixed(1)}px;--d:${dur.toFixed(1)}s;--dl:-${(r() * dur).toFixed(1)}s;--o:${(0.4 + r() * 0.55).toFixed(2)};--a:${(8 + r() * 34).toFixed(0)}px;--sd:${(3 + r() * 4).toFixed(1)}s"></i>`);
    }
    markup += `<div class="xm-snow" aria-hidden="true">${flakes.join('')}</div><div class="xm-ground" aria-hidden="true"></div>`;
  }
  if (c.lights) {
    const colors = ['#ff3b4a', '#ffd23f', '#3ddc84', '#4da3ff', '#ff8a3d'];
    css += `
.xm-lights{position:fixed;top:0;left:0;right:0;height:26px;pointer-events:none;z-index:9998;display:flex;justify-content:space-between;padding:0 6px;border-top:2px solid #1c2b24}
.xm-lights b{display:block;width:9px;height:14px;margin-top:2px;border-radius:50% 50% 55% 55%;background:var(--c);box-shadow:0 0 10px 2px var(--c);animation:xmblink var(--t) ease-in-out var(--w) infinite}
.xm-lights b:nth-child(even){margin-top:6px}`;
    const count = 46;
    const bulbs = [];
    for (let i = 0; i < count; i++) bulbs.push(`<b style="--c:${colors[i % colors.length]};--t:${(1.2 + (i % 5) * 0.35).toFixed(2)}s;--w:-${((i * 0.37) % 3).toFixed(2)}s"></b>`);
    markup += `<div class="xm-lights" aria-hidden="true">${bulbs.join('')}</div>`;
  }
  css += '\n@media (prefers-reduced-motion:reduce){.xm-snow i,.xm-lights b{animation:none!important}.xm-snow{display:none}}\n@media print{.xm-snow,.xm-lights,.xm-ground{display:none}}';
  const out = { css: `<style id="xmas">${css}</style>`, markup };
  cache.set(key, out);
  return out;
}

/** Wstrzykuje motyw do gotowego HTML-a strony (jeśli aktywny). */
function inject(html) {
  try {
    const c = conf();
    if (typeof html !== 'string' || !html.includes('</head>')) return html;
    // motywy świąt i rocznic (Walentynki, Wielkanoc, 3 Maja, Halloween, urodziny Herbatnika...) – gdy nie trwa motyw świąteczny/noworoczny albo wymuszono motyw
    const hol = require('./holidays.js').pick(c, isActive(c));
    if (hol) return require('./holidays.js').inject(html, hol, c);
    if (!isActive(c)) return html;
    const ny = require('./newyear.js'); // motyw noworoczny (wybór ręczny lub według dat)
    if (ny.themeNow(c) === 'newyear') return ny.inject(html, c);
    const { css, markup } = build(c);
    const cd = c.xm_countdown === false ? { css: '', markup: '' } : require('./xmascount.js').banner(); // licznik do Wigilii
    return html.replace('</head>', () => `${css}${cd.css ? `<style id="xmas-count">${cd.css}</style>` : ''}</head>`).replace(/<body[^>]*>/, (m) => m + cd.markup + markup);
  } catch (err) {
    console.warn('xmas: błąd motywu:', err.message);
    return html;
  }
}

/** Karta ustawień na stronie „Wygląd”. */
function card(session, esc) {
  const c = conf();
  return require('./newyear.js').card(session, esc, c, isActive(c));
}

function cardClassic(session, esc) {
  const c = conf();
  const sel = (v, cur) => (v === cur ? ' selected' : '');
  const chk = (v) => (v ? ' checked' : '');
  const active = isActive(c);
  return `<form class="card" method="post" action="/customize/xmas"><input type="hidden" name="csrf" value="${esc(session.csrf)}">
    <h2>🎄 Motyw świąteczny</h2>
    <p class="muted">Status: <b>${active ? 'aktywny' : 'wyłączony'}</b>. Śnieg, lampki i świąteczne kolory dla całego panelu. Tryb „automatycznie” włącza go od 1 grudnia do 6 stycznia.</p>
    <div class="grid">
      <div><label for="xmode">Tryb</label><select id="xmode" name="mode">
        <option value="off"${sel('off', c.mode)}>Wyłączony</option><option value="on"${sel('on', c.mode)}>Włączony</option><option value="auto"${sel('auto', c.mode)}>Automatycznie (1 XII – 6 I)</option></select></div>
      <div><label for="xint">Ilość śniegu</label><select id="xint" name="intensity">
        <option value="low"${sel('low', c.intensity)}>Delikatny</option><option value="mid"${sel('mid', c.intensity)}>Średni</option><option value="high"${sel('high', c.intensity)}>Gęsty</option><option value="storm"${sel('storm', c.intensity)}>Zamieć</option></select></div>
      <div><label for="xspd">Prędkość opadania</label><select id="xspd" name="speed">
        <option value="slow"${sel('slow', c.speed)}>Wolna</option><option value="normal"${sel('normal', c.speed)}>Normalna</option><option value="fast"${sel('fast', c.speed)}>Szybka</option></select></div>
    </div>
    <label class="check"><input type="checkbox" name="snow" value="1"${chk(c.snow)}> Padający śnieg</label>
    <label class="check"><input type="checkbox" name="lights" value="1"${chk(c.lights)}> Migające lampki na górze</label>
    <label class="check"><input type="checkbox" name="caps" value="1"${chk(c.caps)}> Czapy ze śniegu na kartach</label>
    <label class="check"><input type="checkbox" name="palette" value="1"${chk(c.palette)}> Świąteczne kolory (zieleń, czerwień) i pasek „cukrowa laska”</label>
    <label class="check"><input type="checkbox" name="emoji" value="1"${chk(c.emoji)}> Ozdoby 🎄 ⛄ przy tytule</label>
    <span class="hint">Animacje wyłączają się same u osób, które mają w systemie włączone „ogranicz ruch”.</span>
    <div style="margin-top:16px"><button>Zapisz motyw</button></div></form>`;
}

function save(form) {
  const r = saveClassic(form);
  require('./newyear.js').saveExtra(form);
  if (r.ok) r.msg = require('./newyear.js').message(form);
  return r;
}

function saveClassic(form) {
  const pick = (k, allowed, d) => (allowed.includes(form.get(k)) ? form.get(k) : d);
  const next = {
    mode: pick('mode', ['off', 'on', 'auto'], 'off'),
    intensity: pick('intensity', Object.keys(COUNT), 'mid'),
    speed: pick('speed', Object.keys(SPEED), 'normal'),
    snow: form.get('snow') === '1',
    lights: form.get('lights') === '1',
    caps: form.get('caps') === '1',
    palette: form.get('palette') === '1',
    emoji: form.get('emoji') === '1',
  };
  const s = db.settings(GID());
  (s.panel ??= {}).xmas = next;
  db.save();
  return { ok: true, msg: next.mode === 'off' ? 'Motyw świąteczny wyłączony.' : `Zapisano motyw świąteczny (${next.mode === 'auto' ? 'automatycznie' : 'włączony'}). Odśwież stronę.` };
}

module.exports = { inject, card, save, isActive, conf };
