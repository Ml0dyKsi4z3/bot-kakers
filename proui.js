// PROUI_V3
// proui.js: wygląd panelu: STAŁA lista kategorii po lewej (nie chowa się, nie wysuwa, nie przykleja), pasek górny z okruszkami,
// spójne karty, formularze, tabele i przełączniki. Nakładka na gotowy HTML (bez skryptów, zgodna z CSP).
// Układ nie dodaje opakowań wokół treści, więc końcówka „</main></body></html>” zostaje – inne moduły dalej mogą dopisywać karty przed nią.
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
/** Uruchamia obsługę żądania z zapamiętaną ścieżką (do podświetlania aktywnej strony w menu). */
function run(rawUrl, fn) {
  let path = '/';
  try { path = new URL(rawUrl, 'http://x').pathname; } catch { /* zostaje „/” */ }
  return als.run({ path }, fn);
}
const currentPath = () => als.getStore()?.path ?? null;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const ROLE = { admin: 'Administrator', mod: 'Moderator' };
const PICTO = /^(\p{Extended_Pictographic}\uFE0F?)\s*([\s\S]*)$/u;

const CSS = `
:root{--sw:260px}
*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--text) 22%,transparent) transparent}
body{font:14.5px/1.55 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;letter-spacing:.005em}
::selection{background:color-mix(in srgb,var(--accent) 45%,transparent)}
a{text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:3px}
h2{font-size:15px;font-weight:650;letter-spacing:.01em}
.card h2{display:flex;align-items:center;gap:10px}
.card h2::before{content:"";flex:none;width:4px;height:16px;border-radius:2px;background:var(--accent)}
.card{box-shadow:0 1px 0 color-mix(in srgb,#fff 5%,transparent) inset,0 12px 30px -20px rgba(0,0,0,.7);transition:border-color .15s}
.card:hover{border-color:color-mix(in srgb,var(--line) 70%,var(--accent))}
main{gap:18px}
label{font-size:13px;font-weight:600;margin:16px 0 6px}
.hint{font-size:12.5px;line-height:1.45}
input[type=text],input[type=number],input[type=password],select,textarea{background:color-mix(in srgb,var(--bg) 72%,var(--card));transition:border-color .15s,box-shadow .15s;min-height:40px}
input[type=text]:hover,input[type=number]:hover,input[type=password]:hover,select:hover,textarea:hover{border-color:color-mix(in srgb,var(--line) 60%,var(--muted))}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 28%,transparent)}
input::placeholder,textarea::placeholder{color:color-mix(in srgb,var(--muted) 70%,transparent)}
button{transition:transform .12s,filter .15s,box-shadow .15s;background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 88%,#fff),var(--accent));box-shadow:0 1px 0 color-mix(in srgb,#fff 22%,transparent) inset,0 6px 14px -8px var(--accent)}
button:hover{filter:brightness(1.08)}
button:active{transform:translateY(1px)}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button.danger{background:linear-gradient(180deg,color-mix(in srgb,var(--err) 88%,#fff),var(--err));box-shadow:0 6px 14px -8px var(--err)}
button.small{background:color-mix(in srgb,var(--text) 8%,transparent);color:var(--text);border:1px solid var(--line);box-shadow:none;font-weight:600}
button.small:hover{background:color-mix(in srgb,var(--text) 14%,transparent)}
button.small.danger{background:color-mix(in srgb,var(--err) 16%,transparent);color:var(--err);border-color:color-mix(in srgb,var(--err) 40%,var(--line))}
.check input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:38px;height:22px;margin:0;border-radius:99px;background:color-mix(in srgb,var(--text) 18%,var(--line));position:relative;cursor:pointer;transition:background .2s}
.check input[type=checkbox]::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.check input[type=checkbox]:checked{background:var(--accent)}
.check input[type=checkbox]:checked::after{transform:translateX(16px)}
.check input[type=checkbox]:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.stat{background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 8%,var(--bg)),var(--bg));padding:14px 16px}
.stat b{font-size:26px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.2}
.scroll{border:1px solid var(--line);border-radius:10px}
table{font-variant-numeric:tabular-nums}
th{background:color-mix(in srgb,var(--text) 4%,transparent);text-transform:uppercase;font-size:11.5px;letter-spacing:.06em;white-space:nowrap}
th,td{padding:10px 12px}
tbody tr{transition:background .12s}
tbody tr:hover{background:color-mix(in srgb,var(--text) 4%,transparent)}
tbody tr:last-child td{border-bottom:0}
.flash{display:flex;gap:10px;align-items:flex-start;border-left-width:4px;box-shadow:0 10px 24px -18px rgba(0,0,0,.7)}
.flash::before{flex:none;font-weight:800;line-height:1.5}
.flash.ok::before{content:"✓";color:var(--ok)}
.flash.err::before{content:"⚠";color:var(--err)}
code{border:1px solid var(--line)}
hr{border:0;border-top:1px solid var(--line);margin:18px 0}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

const SHELL_CSS = `
[id]{scroll-margin-top:84px}
body{display:grid;grid-template-columns:var(--sw) minmax(0,1fr);grid-template-rows:auto 1fr;min-height:100vh;align-content:start}
body>:not(.side):not(.topbar):not(main){grid-column:1/-1;grid-row:1}
.side{grid-column:1;grid-row:2;position:sticky;top:0;align-self:start;display:flex;flex-direction:column;height:100vh;overflow:hidden;background:linear-gradient(180deg,color-mix(in srgb,var(--card) 97%,transparent),color-mix(in srgb,var(--bg) 96%,var(--card)));border-right:1px solid var(--line);box-shadow:1px 0 0 color-mix(in srgb,#fff 3%,transparent) inset}
.side .brand{display:block;padding:0;border:0!important;background:none!important}
.side .brand a{display:flex;gap:12px;align-items:center;padding:18px 18px 16px;border-bottom:1px solid var(--line);color:var(--text);text-decoration:none}
.side .logo{flex:none;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:21px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 40%,#000));box-shadow:0 10px 22px -10px var(--accent),0 1px 0 color-mix(in srgb,#fff 25%,transparent) inset}
.side .brand h1{font-size:14px;line-height:1.28;font-weight:700;letter-spacing:.01em}
.side .brand h1::before,.side .brand h1::after{content:none!important}
.sn{display:block;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:8px 10px 14px}
.sg{margin:2px 0}
.sl{list-style:none;display:flex;align-items:center;gap:9px;padding:8px 10px;margin:2px 0;border-radius:9px;font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:700;cursor:pointer;user-select:none;transition:background .13s,color .13s}
.sl::-webkit-details-marker,.sl::marker{display:none;content:""}
.sl:hover{background:color-mix(in srgb,var(--text) 6%,transparent);color:var(--text)}
.sl i{font-style:normal;font-size:14px;letter-spacing:0}
.slt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl .chev{flex:none;width:16px;height:16px;display:grid;place-items:center;transition:transform .16s}
.sl .chev::before{content:"";width:6px;height:6px;border-right:1.7px solid currentColor;border-bottom:1.7px solid currentColor;transform:rotate(45deg);margin-top:-3px}
.sg[open]>.sl{color:var(--text)}
.sg[open]>.sl .chev{transform:rotate(180deg)}
.sgl{display:block;margin:2px 0 6px;padding:0 0 0 13px;border-left:1px solid color-mix(in srgb,var(--line) 90%,transparent)}
.ssub{padding:10px 10px 3px;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);opacity:.85;font-weight:700}
.it{position:relative;display:flex;align-items:center;gap:10px;padding:6px 10px;margin:1px 0;border-radius:8px;color:var(--muted);font-size:13.5px;transition:background .12s,color .12s;text-decoration:none}
.it:hover{background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text);text-decoration:none}
.it.on{background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 24%,transparent),color-mix(in srgb,var(--accent) 6%,transparent));color:var(--text);font-weight:600;box-shadow:0 1px 0 color-mix(in srgb,#fff 6%,transparent) inset}
.it.on::before{content:"";position:absolute;left:-14px;top:7px;bottom:7px;width:3px;border-radius:0 3px 3px 0;background:var(--accent);box-shadow:0 0 12px color-mix(in srgb,var(--accent) 70%,transparent)}
.it.top{font-weight:600;font-size:14px;padding:8px 10px;margin-top:6px}
.it.top i{font-style:normal;width:20px;text-align:center}
.foot{margin-top:auto;display:flex;gap:10px;align-items:center;padding:12px;border-top:1px solid var(--line);background:color-mix(in srgb,var(--bg) 55%,transparent)}
.foot .me{flex:1;min-width:0;display:flex;gap:10px;align-items:center;color:var(--text);text-decoration:none;padding:6px;border-radius:10px}
.foot .me:hover{background:color-mix(in srgb,var(--text) 7%,transparent);text-decoration:none}
.ava{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:14px;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 45%,#000))}
.foot .nm{min-width:0;line-height:1.25}
.foot .nm b{display:block;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.foot .nm small{color:var(--muted);font-size:12px}
.foot form{margin:0}
.foot .lg{padding:8px 10px;font-size:15px;line-height:1;background:color-mix(in srgb,var(--text) 8%,transparent);color:var(--text);border:1px solid var(--line);box-shadow:none}
.foot .lg:hover{background:color-mix(in srgb,var(--err) 22%,transparent);color:var(--err)}
.topbar{grid-column:2;grid-row:2;position:sticky;top:0;z-index:50;align-self:start;height:60px;display:flex;align-items:center;gap:12px;padding:0 28px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 76%,transparent);-webkit-backdrop-filter:saturate(1.4) blur(14px);backdrop-filter:saturate(1.4) blur(14px)}
.crumb{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;color:var(--muted);white-space:nowrap;overflow:hidden}
.crumb b{color:var(--text);font-weight:650;overflow:hidden;text-overflow:ellipsis}
.crumb .sep{opacity:.5}
.topbar .sp{flex:1}
.chip{display:flex;align-items:center;gap:8px;padding:4px 12px 4px 5px;border:1px solid var(--line);border-radius:99px;color:var(--text);font-size:13px;text-decoration:none;background:color-mix(in srgb,var(--card) 70%,transparent)}
.chip:hover{border-color:var(--accent);text-decoration:none}
.chip .ava{width:26px;height:26px;font-size:12px}
.chip em{font-style:normal;color:var(--muted);font-size:12px}
body>main{grid-column:2;grid-row:2;align-self:start;margin:60px auto 0;padding:26px 28px 48px;width:100%;min-width:0}
body>main>*{min-width:0}
@media (max-width:900px){
body{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto 1fr}
.side{grid-column:1;grid-row:2;position:static;height:auto;max-height:min(52vh,460px);overflow:hidden;border-right:0;border-bottom:1px solid var(--line)}
.topbar{grid-column:1;grid-row:3;position:static;padding:0 14px}
body>main{grid-column:1;grid-row:4;margin:0;padding:16px 14px 40px}
.chip em{display:none}
.sn{display:block;flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 12px}
.sg{margin:4px 0}
.sl{width:100%;padding:9px 10px}
.sgl{padding-left:10px}
.it{padding:7px 10px}
.it.on::before{left:-11px}
.foot{padding:10px 12px}
}
@media print{.side,.topbar{display:none}body{display:block}body>main{margin:0}}`;

const LOGIN_CSS = `
body{background-image:radial-gradient(900px 420px at 50% -8%,color-mix(in srgb,var(--accent) 24%,transparent),transparent)}
body>header{justify-content:center;border:0!important;background:transparent!important;padding:44px 16px 0}
body>header h1{font-size:22px;letter-spacing:.01em}
.login{margin:5vh auto 0;max-width:380px;padding:26px;box-shadow:0 24px 60px -28px rgba(0,0,0,.85)}
.login h2{margin-bottom:6px}`;

function initial(text) {
  const t = String(text ?? '').trim();
  return t ? [...t][0].toUpperCase() : '?';
}

/** Sekcje menu z danych panelpro; z „Ustawień” bierzemy tylko część „Panel” (reszta to duplikaty skrzynek i konto). */
function sections(model, session) {
  const admin = session.role === 'admin';
  const out = [];
  for (const g of model.groups ?? []) {
    const m = String(g.label).match(PICTO);
    out.push({ icon: m ? m[1] : '', label: m ? m[2] : g.label, links: g.links.filter((l) => Array.isArray(l) || l.heading) });
  }
  const panel = [];
  let cur = null;
  for (const l of model.settings?.links ?? []) {
    if (l.heading) { cur = l.heading; continue; }
    if (cur === 'Panel' && Array.isArray(l)) panel.push(l);
  }
  if (admin && panel.length) out.push({ icon: '⚙️', label: 'Panel', links: panel });
  if (admin) out.push({ icon: '🎄', label: 'Motywy sezonowe', links: [['/customize#sezonowe', 'Motywy i święta']] });
  return out;
}

function menu(model, session, path) {
  const all = sections(model, session);
  let best = null;
  const hit = (href) => (href === '/' ? path === '/' : path === href || path?.startsWith(`${href}/`));
  for (const s of all) for (const l of s.links) if (Array.isArray(l) && path && hit(l[0]) && (!best || l[0].length > best.href.length)) best = { href: l[0], label: l[1], group: s.label };
  const on = (l) => best?.href === l[0];
  const link = (l) => `<a class="it${on(l) ? ' on' : ''}" href="${esc(l[0])}"${on(l) ? ' aria-current="page"' : ''}>${esc(l[1])}</a>`;
  // grupa jest rozwinięta, gdy zawiera aktualną stronę; bez trafienia otwieramy pierwszą kategorię
  const opened = (s, i) => (best ? s.links.some((l) => Array.isArray(l) && on(l)) : i === 0);
  const html = all
    .map((s, i) => {
      if (s.links.length === 1 && Array.isArray(s.links[0])) {
        const l = s.links[0];
        return `<a class="it top${on(l) ? ' on' : ''}" href="${esc(l[0])}"${on(l) ? ' aria-current="page"' : ''}><i>${esc(s.icon)}</i>${esc(s.label)}</a>`;
      }
      const open = opened(s, i);
      return `<details class="sg"${open ? ' open' : ''}><summary class="sl"><i>${esc(s.icon)}</i><span class="slt">${esc(s.label)}</span><span class="chev" aria-hidden="true"></span></summary><div class="sgl">${s.links.map((l) => (Array.isArray(l) ? link(l) : `<div class="ssub">${esc(l.heading)}</div>`)).join('')}</div></details>`;
    })
    .join('');
  return { html, best };
}

/** Przebudowuje stronę na układ ze stałą listą kategorii po lewej. Dla niezalogowanych dodaje tylko wspólne style i ekran logowania. */
function apply(html, session, model = {}) {
  if (typeof html !== 'string' || !html.includes('</head>')) return html;
  if (!session) return html.replace('</head>', () => `<style id="proui">${CSS}${LOGIN_CSS}</style></head>`);
  const m = html.match(/^([\s\S]*?<body[^>]*>)\s*<header[^>]*>([\s\S]*?)<\/header>\s*<main>([\s\S]*)<\/main>(<\/body>[\s\S]*)$/);
  if (!m) return html;
  const [, head, headerInner, mainInner, tail] = m;
  const h1 = headerInner.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const brandText = (h1 ? h1[1] : 'Panel').replace(/<[^>]+>/g, '').trim();
  const first = brandText.match(PICTO);
  const logo = first ? first[1] : initial(brandText);
  const title = (head.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').split(' · ')[0];
  const { html: nav, best } = menu(model, session, currentPath());
  const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
  const crumb = best ? `${best.group === best.label ? '' : `<span>${esc(best.group)}</span><span class="sep">/</span>`}<b>${esc(best.label)}</b>` : `<b>${esc(title || 'Panel')}</b>`;
  const role = ROLE[session.role] ?? session.role ?? '';
  const shell = `<aside class="side"><header class="brand"><a href="/dashboard"><span class="logo">${esc(logo)}</span><h1>${esc(brandText.replace(first ? first[1] : '', '').trim() || brandText)}</h1></a></header>
<nav class="sn" aria-label="Menu główne">${nav}</nav>
<div class="foot"><a class="me" href="/me" title="Moje konto i tło"><span class="ava">${esc(initial(session.user))}</span><span class="nm"><b>${esc(session.user)}</b><small>${esc(role)}</small></span></a>
<form method="post" action="/logout">${csrf}<button class="lg" title="Wyloguj" aria-label="Wyloguj">⏻</button></form></div></aside>
<div class="topbar"><div class="crumb">${crumb}</div><span class="sp"></span><a class="chip" href="/me"><span class="ava">${esc(initial(session.user))}</span>${esc(session.user)} <em>${esc(role)}</em></a></div>
<main>${mainInner}</main>`;
  return `${head.replace(/<\/head>/, () => `<style id="proui">${CSS}${SHELL_CSS}</style></head>`)}${shell}${tail}`;
}

module.exports = { apply, run, currentPath };
