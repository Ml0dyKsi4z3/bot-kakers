// uitheme.js: nowy, spójny wygląd całego panelu (nakładka CSS na istniejące strony – bez zmiany ich treści).
// Wyłączysz go bez kasowania plików: PANEL_UI=classic w .env (wraca dawny wygląd).
const CSS = `
:root{--shadow:0 1px 2px rgba(0,0,0,.18),0 12px 30px -14px rgba(0,0,0,.5);--glow:color-mix(in srgb,var(--accent) 38%,transparent)}
html{scroll-behavior:smooth}
*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted) 40%,transparent) transparent}
::selection{background:color-mix(in srgb,var(--accent) 40%,transparent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
body{-webkit-font-smoothing:antialiased;min-height:100vh}
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(900px 420px at 85% -8%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 70%),radial-gradient(700px 380px at -5% 105%,color-mix(in srgb,var(--accent) 9%,transparent),transparent 70%)}
a{color:color-mix(in srgb,var(--accent) 72%,var(--text));text-underline-offset:3px}
a:hover{color:var(--text)}

/* ---- pasek górny i menu ---- */
header{position:sticky;top:0;z-index:100;padding:6px 28px;min-height:62px;border-bottom:1px solid var(--line);background:var(--card);background:color-mix(in srgb,var(--card) 80%,transparent);-webkit-backdrop-filter:saturate(1.5) blur(16px);backdrop-filter:saturate(1.5) blur(16px)}
header h1{font-size:16px;font-weight:800;letter-spacing:.2px;display:flex;align-items:center;gap:10px}
nav.pp{gap:2px 4px}
nav.pp>a,nav.pp .dd>button{padding:8px 13px;border-radius:10px;font-weight:600;font-size:14px;color:var(--muted);transition:background .15s,color .15s;box-shadow:none;transform:none;background:none}
nav.pp>a:hover,nav.pp .dd:hover>button,nav.pp .dd:focus-within>button{background:color-mix(in srgb,var(--text) 9%,transparent);color:var(--text);transform:none;filter:none}
nav.pp .ddm{top:100%;margin-top:6px;min-width:230px;padding:8px;border-radius:14px;gap:2px;box-shadow:0 22px 50px -12px rgba(0,0,0,.6);animation:uipop .14s ease}
nav.pp .ddm::before{content:"";position:absolute;left:0;right:0;top:-10px;height:10px}
nav.pp .ddm a,nav.pp .ddm button.link{padding:9px 12px;border-radius:9px;font-size:14px;font-weight:500;color:var(--text);box-shadow:none;transform:none}
nav.pp .ddm a:hover,nav.pp .ddm button.link:hover{background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--text)}
@keyframes uipop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes uirise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}

/* ---- układ i karty ---- */
main{padding:30px 24px 70px;gap:20px;grid-template-columns:minmax(0,1fr);animation:uirise .28s ease both}
main>*{min-width:0}
.card{padding:22px;box-shadow:var(--shadow);background-image:linear-gradient(180deg,color-mix(in srgb,var(--text) 3.5%,transparent),transparent 45%)}
h2{font-size:16.5px;font-weight:700}
.card h2{display:flex;align-items:center;gap:10px;margin:0 0 16px}
.card h2::before{content:"";flex:none;width:4px;height:18px;border-radius:4px;background:linear-gradient(180deg,var(--accent),color-mix(in srgb,var(--accent) 45%,#fff))}
.card p.muted{margin-top:-6px}
.stat{padding:14px 16px;background:linear-gradient(145deg,color-mix(in srgb,var(--accent) 9%,var(--bg)),var(--bg));transition:transform .15s,border-color .15s}
.stat:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent) 45%,var(--line))}
.stat b{font-size:24px;font-weight:800;line-height:1.25;font-variant-numeric:tabular-nums}
.stat span{font-size:12.5px}
code{border:1px solid var(--line);padding:1px 6px}
details>summary{cursor:pointer;font-weight:600;color:var(--muted);padding:6px 0}
details[open]>summary{color:var(--text)}

/* ---- formularze ---- */
label{font-size:13.5px}
input[type=text],input[type=number],input[type=password],select,textarea{padding:10px 12px;transition:border-color .15s,box-shadow .15s}
input[type=text]:hover,input[type=number]:hover,input[type=password]:hover,select:hover,textarea:hover{border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}
input[type=text]:focus,input[type=number]:focus,input[type=password]:focus,select:focus,textarea:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 3px var(--glow)}
select:not([multiple]){-webkit-appearance:none;appearance:none;padding-right:36px;background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);background-position:calc(100% - 19px) 52%,calc(100% - 14px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat}
select[multiple]{padding:6px}
input[type=color]{cursor:pointer;padding:3px}
input[type=file]{color:var(--muted);font:inherit}
input[type=file]::file-selector-button{margin-right:12px;padding:7px 14px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:inherit;font-weight:600;cursor:pointer}
.check input[type=checkbox]{-webkit-appearance:none;appearance:none;flex:none;width:40px;height:22px;border-radius:99px;background:color-mix(in srgb,var(--muted) 45%,var(--bg));position:relative;cursor:pointer;transition:background .18s;border:0;padding:0;margin:0}
.check input[type=checkbox]::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .18s;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.check input[type=checkbox]:checked{background:var(--ok)}
.check input[type=checkbox]:checked::after{transform:translateX(18px)}
.check{cursor:pointer}

/* ---- przyciski ---- */
button{padding:9px 18px;background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 88%,#fff),var(--accent));box-shadow:0 1px 0 rgba(255,255,255,.18) inset,0 6px 16px -6px var(--glow);transition:transform .12s,filter .12s,box-shadow .12s,border-color .12s}
button:hover{filter:brightness(1.08);transform:translateY(-1px)}
button:active{transform:none;filter:brightness(.95)}
button:disabled{opacity:.5;cursor:not-allowed;transform:none;filter:none}
button.link{background:none;box-shadow:none;padding:0;transform:none}
button.small{padding:5px 12px;background:var(--bg);color:var(--text);border:1px solid var(--line);box-shadow:none}
button.small:hover{border-color:var(--accent);transform:none;filter:none}
button.danger{background:linear-gradient(180deg,color-mix(in srgb,var(--err) 88%,#fff),var(--err));box-shadow:0 1px 0 rgba(255,255,255,.15) inset,0 6px 16px -6px color-mix(in srgb,var(--err) 50%,transparent)}
button.small.danger{background:color-mix(in srgb,var(--err) 14%,var(--bg));color:var(--err);border:1px solid color-mix(in srgb,var(--err) 40%,var(--line));box-shadow:none}
button.small.danger:hover{background:var(--err);color:#fff;border-color:var(--err)}

/* ---- komunikaty ---- */
.flash{display:flex;gap:10px;align-items:center;border-left-width:4px;font-weight:500;box-shadow:var(--shadow);animation:uirise .25s ease both}
.flash.ok{border-color:color-mix(in srgb,var(--ok) 50%,var(--line));border-left-color:var(--ok);background:color-mix(in srgb,var(--ok) 13%,var(--card))}
.flash.err{border-color:color-mix(in srgb,var(--err) 50%,var(--line));border-left-color:var(--err);background:color-mix(in srgb,var(--err) 13%,var(--card))}
.flash.ok::before{content:"✅"}
.flash.err::before{content:"⚠️"}

/* ---- tabele ---- */
table{border-collapse:separate;border-spacing:0}
th{font-size:11.5px;text-transform:uppercase;letter-spacing:.07em;padding:11px 12px;background:color-mix(in srgb,var(--text) 4%,transparent)}
td{padding:11px 12px}
tbody tr{transition:background .12s}
tbody tr:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
tbody tr:last-child td{border-bottom:0}
.scroll{border:1px solid var(--line);border-radius:12px}

/* ---- logowanie ---- */
.login{max-width:400px;margin:13vh auto 0;padding:30px}
.login h2{justify-content:center;font-size:20px;margin-bottom:18px}
.login h2::before{display:none}

/* ---- telefon ---- */
@media(max-width:720px){
  header{padding:8px 14px}
  main{padding:18px 14px 50px}
  .card{padding:16px}
  nav.pp{width:100%}
  nav.pp .ddm,nav.pp .dd.right .ddm{position:fixed;left:12px;right:12px;top:auto;width:auto;min-width:0}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

function css() {
  if (process.env.PANEL_UI === 'classic') return '';
  return `<style id="ui-pro">${CSS}</style>`;
}

module.exports = { css };
