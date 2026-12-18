// xmascount.js: licznik do Wigilii u góry panelu (motyw świąteczny) – czysty CSS, tyka na żywo bez skryptów.
// Do północy 24 grudnia: odliczanie (dni, godziny, minuty, sekundy). 24.12: „Dziś Wigilia!”. Od 25.12: życzenia.
const TZ = process.env.TZ || 'Europe/Warsaw';
const DAY = 86400;

const parts = (now) => {
  const [y, m, d] = now.toLocaleDateString('sv-SE', { timeZone: TZ }).split('-').map(Number);
  return { y, m, d };
};
const tzOffsetMs = (at) => Date.parse(`${at.toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T')}Z`) - Math.floor(at.getTime() / 1000) * 1000;

/** Sekundy do północy 24 grudnia (czas lokalny). Ujemne = Wigilia już trwa lub minęła. */
function secondsToWigilia(now = new Date()) {
  const { y } = parts(now);
  const base = Date.UTC(y, 11, 24);
  const target = base - tzOffsetMs(new Date(base));
  return Math.ceil((target - now.getTime()) / 1000);
}

const CSS = `
.xc-banner{display:grid;place-items:center;text-align:center;padding:16px 16px 9px;font-weight:800;letter-spacing:.3px}
.xc-banner>div{grid-area:1/1}
.xc-gold{font-size:17px;background:linear-gradient(90deg,#ff6b78,#fff,#7fd9a2,#ff6b78);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:xcshine 6s linear infinite}
.xc-pill{display:inline-block;margin:0 6px;padding:3px 12px;border-radius:99px;border:1px solid #2f6a53;background:rgba(47,160,90,.16);color:#c8f5d8;-webkit-text-fill-color:#c8f5d8;font-variant-numeric:tabular-nums}
@keyframes xcshine{to{background-position:-200% 0}}
@keyframes xcoff{from{opacity:1;visibility:visible}to{opacity:0;visibility:hidden}}
@keyframes xcon{from{opacity:0;visibility:hidden}to{opacity:1;visibility:visible}}
.xc-hide{opacity:0;visibility:hidden}
@media (prefers-reduced-motion:reduce){.xc-gold{animation:none}}
@media print{.xc-banner{display:none}}`;

/** Zwraca { css, markup } – puste, gdy licznik nie ma sensu (styczeń). */
function banner(now = new Date()) {
  const { m } = parts(now);
  if (m === 1) return { css: '', markup: '' };
  const rem = secondsToWigilia(now);
  const A = (t, extra = '') => `<div class="xc-gold ${extra}">${t}</div>`;
  const tail = '🎁 Wesołych Świąt Bożego Narodzenia! 🎄';
  const eve = '🎄 Dziś Wigilia! Smacznego karpia i pierwszej gwiazdki ⭐';
  let css = CSS;
  let inner;
  if (rem > 0) {
    const d = Math.floor(rem / DAY);
    const hh = String(Math.floor((rem % DAY) / 3600)).padStart(2, '0');
    const mm = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
    const ss = String(rem % 60).padStart(2, '0');
    css += `
@property --xct{syntax:'<integer>';inherits:false;initial-value:0}
@keyframes xctick{from{--xct:${rem}}to{--xct:0}}
.xc-a{animation:xcshine 6s linear infinite,xcoff .01s linear ${rem}s forwards}
.xc-b{opacity:0;visibility:hidden;animation:xcshine 6s linear infinite,xcon .01s linear ${rem}s forwards,xcoff .01s linear ${rem + DAY}s forwards}
.xc-c{opacity:0;visibility:hidden;animation:xcshine 6s linear infinite,xcon .01s linear ${rem + DAY}s forwards}
.xc-cd .live{display:none}
@supports (width:round(down,1px,1px)){
.xc-cd .st{display:none}
.xc-cd .live{display:inline;animation:xctick ${rem}s steps(${rem},end) forwards;counter-reset:d round(down,calc(var(--xct)/86400),1) h round(down,calc(mod(var(--xct),86400)/3600),1) m round(down,calc(mod(var(--xct),3600)/60),1) s mod(var(--xct),60)}
.xc-cd .live::before{content:counter(d) " d " counter(h,decimal-leading-zero) ":" counter(m,decimal-leading-zero) ":" counter(s,decimal-leading-zero)}
}
@media (prefers-reduced-motion:reduce){.xc-cd .st{display:inline!important}.xc-cd .live{display:none!important}.xc-a{animation:none}.xc-b,.xc-c{display:none}}`;
    inner = `<div class="xc-gold xc-a">🎄 Do Wigilii zostało:<span class="xc-pill xc-cd"><span class="st">${d} d ${hh}:${mm}:${ss}</span><span class="live"></span></span>🎁</div><div class="xc-gold xc-b">${eve}</div><div class="xc-gold xc-c">${tail}</div>`;
  } else if (rem > -DAY) {
    const left = DAY + rem; // sekundy do północy 25.12
    css += `
.xc-b{animation:xcshine 6s linear infinite,xcoff .01s linear ${left}s forwards}
.xc-c{opacity:0;visibility:hidden;animation:xcshine 6s linear infinite,xcon .01s linear ${left}s forwards}
@media (prefers-reduced-motion:reduce){.xc-b{animation:none}.xc-c{display:none}}`;
    inner = `<div class="xc-gold xc-b">${eve}</div><div class="xc-gold xc-c">${tail}</div>`;
  } else {
    inner = A(tail);
  }
  return { css, markup: `<div class="xc-banner" role="status">${inner}</div>` };
}

module.exports = { banner, secondsToWigilia };
