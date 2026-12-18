// newyear.js: motyw noworoczny (obok świątecznego z xmas.js) – czysty CSS, bez skryptów (panel ma CSP bez JS).
// Konfetti, sztuczne ognie, złoto-granatowa paleta, girlanda z gwiazd, baner i odliczanie do północy na żywo.
// xmas.js deleguje tu: wybór motywu (ręczny lub według dat), wstrzykiwanie, kartę ustawień i zapis.
const db = require('../core/db.js');

const TZ = process.env.TZ || 'Europe/Warsaw';
const GID = () => process.env.GUILD_ID ?? '';
const NY_DEFAULTS = { theme: 'auto', ny_confetti: true, ny_garland: true, ny_palette: true, ny_emoji: true, ny_fireworks: true, ny_banner: true, ny_countdown: true };
const COUNT = { low: 30, mid: 60, high: 100, storm: 170 };
const SPEED = { slow: 1.5, normal: 1, fast: 0.65 };
const THEMES = ['auto', 'xmas', 'newyear'];

const cfg = (c) => ({ ...NY_DEFAULTS, ...c });

function dateParts(now = new Date()) {
  const [y, m, d] = now.toLocaleDateString('sv-SE', { timeZone: TZ }).split('-').map(Number);
  return { y, m, d };
}

/** Który motyw jest teraz używany: „auto” = świąteczny do 25 XII, noworoczny od 26 XII do 6 I. */
function themeNow(c, now = new Date()) {
  const t = c?.theme ?? 'auto';
  if (t === 'xmas' || t === 'newyear') return t;
  const { m, d } = dateParts(now);
  return (m === 12 && d >= 26) || (m === 1 && d <= 6) ? 'newyear' : 'xmas';
}

const tzOffsetMs = (at) => Date.parse(`${at.toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T')}Z`) - Math.floor(at.getTime() / 1000) * 1000;

/** Sekundy do najbliższej północy 1 stycznia (czas lokalny panelu). 0 = Nowy Rok już trwa (1–6 I). */
function secondsToNewYear(now = new Date()) {
  const { y, m } = dateParts(now);
  if (m === 1) return { rem: 0, year: y };
  const year = y + 1;
  const target = Date.UTC(year, 0, 1) - tzOffsetMs(new Date(Date.UTC(year, 0, 1)));
  return { rem: Math.max(0, Math.ceil((target - now.getTime()) / 1000)), year };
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
const COLORS = ['#ffd23f', '#f5f1e6', '#ff5d73', '#4da3ff', '#7cfc9a', '#ff9f43', '#c78bff'];

function buildStatic(c) {
  const x = cfg(c);
  const key = JSON.stringify([x.ny_confetti, x.ny_garland, x.ny_palette, x.ny_emoji, x.ny_fireworks, x.intensity, x.speed]);
  if (cache.has(key)) return cache.get(key);
  const r = rng(20270101);
  let css = `body{padding-top:${x.ny_garland ? 14 : 0}px}`;
  let markup = '';

  if (x.ny_palette) {
    css += `
:root{--bg:#070b1f;--card:#0e1531;--line:#2a3566;--text:#f5f1e6;--muted:#a8b0d0;--accent:#d4a72c;--ok:#2fa05a;--err:#e5484d}
header{border-bottom:3px solid transparent!important;border-image:linear-gradient(90deg,#8a6d1a,#f2d27a,#fff6d0,#f2d27a,#8a6d1a) 1!important;background-image:linear-gradient(90deg,rgba(212,167,44,.12),rgba(77,163,255,.1))}
button:not(.danger):not(.small){background:linear-gradient(180deg,#f6dc8c,#c9992a);color:#1b1500}
button.small{background:#18214a;color:#f5f1e6}
a{color:#f2d27a}
.stat{border-color:#34437f}
.stat b{color:#f2d27a}
.card{border-color:#2f3b73;box-shadow:0 0 0 1px rgba(212,167,44,.06),0 10px 30px -14px rgba(0,0,0,.6)}`;
  }
  if (x.ny_emoji) css += '\nh1::before{content:"🎆 "}\nh1::after{content:" 🥂"}';

  if (x.ny_confetti) {
    const n = COUNT[x.intensity] ?? COUNT.mid;
    const k = SPEED[x.speed] ?? 1;
    css += `
@keyframes nyfall{to{transform:translateY(108vh)}}
@keyframes nysway{0%,100%{translate:calc(var(--a)*-1) 0}50%{translate:var(--a) 0}}
@keyframes nyspin{to{rotate:var(--r)}}
.ny-conf{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:9999}
.ny-conf i{position:absolute;top:-14px;width:var(--w);height:var(--h);border-radius:var(--br);background:var(--c);opacity:.92;animation:nyfall var(--d) linear var(--dl) infinite,nysway var(--sd) ease-in-out var(--dl) infinite,nyspin var(--sp) linear infinite}`;
    const bits = [];
    for (let i = 0; i < n; i++) {
      const dur = (8 + r() * 9) * k;
      const w = 4 + r() * 5;
      const round = r() > 0.78;
      bits.push(`<i style="left:${(r() * 100).toFixed(1)}%;--w:${w.toFixed(1)}px;--h:${(round ? w : 2.5 + r() * 3).toFixed(1)}px;--br:${round ? '50%' : '1px'};--c:${COLORS[i % COLORS.length]};--d:${dur.toFixed(1)}s;--dl:-${(r() * dur).toFixed(1)}s;--a:${(10 + r() * 36).toFixed(0)}px;--sd:${(2.5 + r() * 3).toFixed(1)}s;--sp:${(1.6 + r() * 3).toFixed(1)}s;--r:${r() > 0.5 ? '' : '-'}${(360 + r() * 360).toFixed(0)}deg"></i>`);
    }
    markup += `<div class="ny-conf" aria-hidden="true">${bits.join('')}</div>`;
  }

  if (x.ny_fireworks) {
    css += `
@keyframes nyburst{0%{transform:scale(.04);opacity:0}8%{opacity:1}60%{opacity:1}100%{transform:scale(1);opacity:0}}
@keyframes nydrop{from{translate:0 0}to{translate:0 46px}}
.ny-fws{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:-1}
.ny-fw{position:absolute;width:3px;height:3px;border-radius:50%;opacity:0;animation:nyburst var(--d) cubic-bezier(.1,.7,.3,1) var(--dl) infinite,nydrop var(--d) ease-in var(--dl) infinite}
@media(max-width:720px){.ny-fw:nth-child(n+4){display:none}}`;
    const bursts = [];
    for (let b = 0; b < 7; b++) {
      const R = 80 + r() * 70;
      const c1 = COLORS[Math.floor(r() * COLORS.length)];
      const c2 = COLORS[Math.floor(r() * COLORS.length)];
      const sh = [];
      const N = 20;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        sh.push(`${(Math.cos(a) * R).toFixed(0)}px ${(Math.sin(a) * R).toFixed(0)}px 2px 1px ${c1}`);
        const a2 = a + Math.PI / N;
        sh.push(`${(Math.cos(a2) * R * 0.55).toFixed(0)}px ${(Math.sin(a2) * R * 0.55).toFixed(0)}px 2px 1px ${c2}`);
      }
      const dur = 5 + r() * 4;
      bursts.push(`<i class="ny-fw" style="left:${(8 + r() * 84).toFixed(0)}%;top:${(10 + r() * 50).toFixed(0)}%;--d:${dur.toFixed(1)}s;--dl:-${(r() * dur).toFixed(1)}s;box-shadow:${sh.join(',')}"></i>`);
    }
    markup += `<div class="ny-fws" aria-hidden="true">${bursts.join('')}</div>`;
  }

  if (x.ny_garland) {
    css += `
@keyframes nytwinkle{0%,100%{opacity:1;filter:brightness(1.3)}50%{opacity:.4;filter:brightness(.7)}}
.ny-garland{position:fixed;top:0;left:0;right:0;height:26px;pointer-events:none;z-index:9998;display:flex;justify-content:space-between;padding:0 6px;border-top:2px solid #5a4a14}
.ny-garland b{display:block;width:13px;height:13px;margin-top:3px;background:var(--c);clip-path:polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);filter:drop-shadow(0 0 4px var(--c));animation:nytwinkle var(--t) ease-in-out var(--w) infinite}
.ny-garland b:nth-child(even){margin-top:8px;width:9px;height:9px}`;
    const cols = ['#ffd23f', '#f5f1e6', '#f2d27a', '#4da3ff', '#ffb347'];
    const stars = [];
    for (let i = 0; i < 40; i++) stars.push(`<b style="--c:${cols[i % cols.length]};--t:${(1.1 + (i % 5) * 0.4).toFixed(2)}s;--w:-${((i * 0.41) % 3).toFixed(2)}s"></b>`);
    markup += `<div class="ny-garland" aria-hidden="true">${stars.join('')}</div>`;
  }
  css += '\n@media (prefers-reduced-motion:reduce){.ny-conf i,.ny-fw,.ny-garland b{animation:none!important}.ny-conf,.ny-fws{display:none}}\n@media print{.ny-conf,.ny-fws,.ny-garland,.ny-banner{display:none}}';
  const out = { css, markup };
  cache.set(key, out);
  return out;
}

/** Baner i odliczanie – zależą od aktualnego czasu, więc nie trafiają do cache. */
function buildDynamic(c, now) {
  const x = cfg(c);
  if (!x.ny_banner && !x.ny_countdown) return { css: '', markup: '' };
  const { rem, year } = secondsToNewYear(now);
  const happy = `🎉 Szczęśliwego Nowego Roku ${year}! 🎉`;
  let css = `
.ny-banner{display:grid;place-items:center;text-align:center;padding:16px 16px 9px;font-weight:800;letter-spacing:.3px}
.ny-banner>div{grid-area:1/1}
.ny-gold{background:linear-gradient(90deg,#c9992a,#fff6d0,#f2d27a,#c9992a);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:nyshine 5s linear infinite;font-size:17px}
.ny-pill{display:inline-block;margin-left:8px;padding:3px 12px;border-radius:99px;border:1px solid #6b5a1e;background:rgba(212,167,44,.12);color:#f2d27a;-webkit-text-fill-color:#f2d27a;font-variant-numeric:tabular-nums}
@keyframes nyshine{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.ny-gold{animation:none}}`;
  let inner = '';
  if (rem > 0) {
    const d = Math.floor(rem / 86400);
    const hh = String(Math.floor((rem % 86400) / 3600)).padStart(2, '0');
    const mm = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
    const ss = String(rem % 60).padStart(2, '0');
    const pre = x.ny_countdown
      ? `🎆 Do Nowego Roku ${year} zostało: <span class="ny-pill ny-cd"><span class="st">${d} d ${hh}:${mm}:${ss}</span><span class="live"></span></span>`
      : x.ny_banner
        ? `🎆 Zbliża się Nowy Rok ${year}! 🥂`
        : '';
    css += `
@property --nyt{syntax:'<integer>';inherits:false;initial-value:0}
@keyframes nytick{from{--nyt:${rem}}to{--nyt:0}}
@keyframes nyoff{from{opacity:1;visibility:visible}to{opacity:0;visibility:hidden}}
@keyframes nyon{from{opacity:0;visibility:hidden}to{opacity:1;visibility:visible}}
.ny-pre{animation:nyoff .01s linear ${rem}s forwards}
.ny-post{opacity:0;visibility:hidden;animation:nyon .01s linear ${rem}s forwards}
.ny-cd .live{display:none}
@supports (width:round(down,1px,1px)){
.ny-cd .st{display:none}
.ny-cd .live{display:inline;animation:nytick ${rem}s steps(${rem},end) forwards;counter-reset:d round(down,calc(var(--nyt)/86400),1) h round(down,calc(mod(var(--nyt),86400)/3600),1) m round(down,calc(mod(var(--nyt),3600)/60),1) s mod(var(--nyt),60)}
.ny-cd .live::before{content:counter(d) " d " counter(h,decimal-leading-zero) ":" counter(m,decimal-leading-zero) ":" counter(s,decimal-leading-zero)}
}
@media (prefers-reduced-motion:reduce){.ny-cd .st{display:inline!important}.ny-cd .live{display:none!important}.ny-pre{animation:none}.ny-post{display:none}}`;
    inner = `${pre ? `<div class="ny-pre ny-gold">${pre}</div>` : ''}${x.ny_banner ? `<div class="ny-post ny-gold">${happy}</div>` : ''}`;
  } else if (x.ny_banner) {
    inner = `<div class="ny-gold">${happy}</div>`;
  }
  if (!inner) return { css: '', markup: '' };
  return { css, markup: `<div class="ny-banner" role="status">${inner}</div>` };
}

/** Wstrzykuje motyw noworoczny do gotowego HTML-a strony. */
function inject(html, c, now = new Date()) {
  if (typeof html !== 'string' || !html.includes('</head>')) return html;
  const st = buildStatic(c);
  const dy = buildDynamic(c, now);
  return html.replace('</head>', () => `<style id="newyear">${st.css}${dy.css}</style></head>`).replace(/<body[^>]*>/, (m) => m + dy.markup + st.markup);
}

// ---------- karta ustawień (cały formularz „Wygląd → Motyw sezonowy”) ----------
function card(session, esc, c, active) {
  const x = cfg(c);
  const sel = (v, cur) => (v === cur ? ' selected' : '');
  const chk = (v) => (v ? ' checked' : '');
  const now = themeNow(x);
  const status = active ? `aktywny: <b>${now === 'newyear' ? 'noworoczny 🎆' : 'świąteczny 🎄'}</b>` : '<b>wyłączony</b>';
  const toggle = (name, on, text) => `<label class="check"><input type="checkbox" name="${name}" value="1"${chk(on)}> ${text}</label>`;
  return `<form class="card" method="post" action="/customize/xmas"><input type="hidden" name="csrf" value="${esc(session.csrf)}">
    <h2>🎄🎆 Motyw sezonowy</h2>
    <p class="muted">Status: ${status}. Świąteczny i noworoczny motyw dla całego panelu – czysty CSS, działa bez skryptów.</p>
    <div class="grid">
      <div><label for="xmode">Tryb</label><select id="xmode" name="mode">
        <option value="off"${sel('off', x.mode)}>Wyłączony</option><option value="on"${sel('on', x.mode)}>Włączony</option><option value="auto"${sel('auto', x.mode)}>Automatycznie (1 XII – 6 I)</option></select></div>
      <div><label for="xtheme">Który motyw</label><select id="xtheme" name="theme">
        <option value="auto"${sel('auto', x.theme)}>Według dat (świąteczny do 25 XII, potem noworoczny)</option><option value="xmas"${sel('xmas', x.theme)}>Zawsze świąteczny 🎄</option><option value="newyear"${sel('newyear', x.theme)}>Zawsze noworoczny 🎆</option></select></div>
      <div><label for="xint">Ilość śniegu / konfetti</label><select id="xint" name="intensity">
        <option value="low"${sel('low', x.intensity)}>Delikatna</option><option value="mid"${sel('mid', x.intensity)}>Średnia</option><option value="high"${sel('high', x.intensity)}>Gęsta</option><option value="storm"${sel('storm', x.intensity)}>Zamieć</option></select></div>
      <div><label for="xspd">Prędkość opadania</label><select id="xspd" name="speed">
        <option value="slow"${sel('slow', x.speed)}>Wolna</option><option value="normal"${sel('normal', x.speed)}>Normalna</option><option value="fast"${sel('fast', x.speed)}>Szybka</option></select></div>
    </div>
    <h2 style="margin-top:24px">🎄 Świąteczny</h2>
    ${toggle('snow', x.snow, 'Padający śnieg')}${toggle('lights', x.lights, 'Migające lampki na górze')}${toggle('caps', x.caps, 'Czapy ze śniegu na kartach')}${toggle('palette', x.palette, 'Świąteczne kolory (zieleń, czerwień) i pasek „cukrowa laska”')}${toggle('emoji', x.emoji, 'Ozdoby 🎄 ⛄ przy tytule')}${toggle('xm_countdown', x.xm_countdown !== false, 'Licznik do Wigilii na górze (na żywo)')}
    <h2 style="margin-top:24px">🎆 Noworoczny</h2>
    ${toggle('ny_confetti', x.ny_confetti, 'Spadające konfetti')}${toggle('ny_fireworks', x.ny_fireworks, 'Sztuczne ognie w tle')}${toggle('ny_garland', x.ny_garland, 'Girlanda z gwiazd na górze')}${toggle('ny_palette', x.ny_palette, 'Złoto-granatowe kolory')}${toggle('ny_banner', x.ny_banner, 'Baner „Szczęśliwego Nowego Roku” na górze')}${toggle('ny_countdown', x.ny_countdown, 'Odliczanie do północy 1 stycznia (na żywo)')}${toggle('ny_emoji', x.ny_emoji, 'Ozdoby 🎆 🥂 przy tytule')}
    <span class="hint">Animacje wyłączają się same u osób, które mają w systemie włączone „ogranicz ruch”. Odliczanie na żywo wymaga nowszej przeglądarki (Chrome/Edge 125+, Firefox 118+, Safari 15.4+); w starszych pokazuje czas z chwili załadowania strony.</span>
    ${require('./holidays.js').section(x, esc)}
    <div style="margin-top:16px"><button>Zapisz motyw</button></div></form>`;
}

/** Zapisuje dodatkowe pola (wywoływane po zapisie ustawień świątecznych). */
function saveExtra(form) {
  const s = db.settings(GID());
  const x = ((s.panel ??= {}).xmas ??= {});
  x.theme = THEMES.includes(form.get('theme')) ? form.get('theme') : 'auto';
  x.xm_countdown = form.get('xm_countdown') === '1';
  for (const k of ['ny_confetti', 'ny_garland', 'ny_palette', 'ny_emoji', 'ny_fireworks', 'ny_banner', 'ny_countdown']) x[k] = form.get(k) === '1';
  require('./holidays.js').saveExtra(form, x);
  db.save();
}

function message(form) {
  const mode = form.get('mode');
  if (mode === 'off') return 'Motyw sezonowy wyłączony.';
  const t = form.get('theme');
  const name = t === 'xmas' ? 'świąteczny' : t === 'newyear' ? 'noworoczny' : 'według dat';
  return `Zapisano motyw sezonowy (${name}, ${mode === 'auto' ? 'automatycznie' : 'włączony'}). Odśwież stronę.`;
}

module.exports = { themeNow, inject, card, saveExtra, message, secondsToNewYear, NY_DEFAULTS };
