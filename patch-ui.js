// patch-ui.js: naprawia wygląd panelu — pionowa lista ROZWIJANYCH kategorii (nie poziomy pasek).
//   1) panelui.js: "\2713" w template stringu → "✓" (Node 22 nie przyjmuje ósemkowych escape'ów),
//   2) panelpro.js: stare poziome menu (nav.pp) → pionowa lista <details> (nav.ppv), także jako zapas.
// Użycie:  cd /root/desktop/KRAKERS && node patch-ui.js
// Kopie zapasowe: panelui.js.patchui.bak / panelpro.js.patchui.bak
const fs = require('node:fs');

const back = (file) => fs.copyFileSync(file, file + '.patchui.bak');

/* ===== 1) panelui.js: ósemkowe escape'y (np. \2713) → prawdziwe znaki ===== */
function fixPanelui() {
  const file = 'panelui.js';
  if (!fs.existsSync(file)) return '❌ brak panelui.js – wgraj go obok index.js';
  let src = fs.readFileSync(file, 'utf8');
  // CSS: „\2713” to hex U+2713 (✓), a JS czyta to jako niedozwolony escape ósemkowy.
  const hits = src.match(/\\[0-9a-fA-F]{4,6}/g) || [];
  if (!hits.length) return '- panelui.js: bez escape\'ów w stylach, pomijam';
  src = src.replace(/\\([0-9a-fA-F]{4,6})/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)));
  back(file);
  fs.writeFileSync(file, src);
  return `✅ panelui.js: zamieniono ${hits.length} escape(ów) ósemkowych na znaki (kopia: ${file}.patchui.bak)`;
}

/* ===== 2) panelpro.js: stare poziome nav.pp → pionowa lista <details> ===== */
const NAV_OLD_START = 'nav.pp{display:flex;gap:6px 16px;align-items:center;flex-wrap:wrap}';
const NAV_OLD_END = 'nav.pp .ddm form{margin:0}';
const NAV_NEW = [
  'nav.ppv{display:flex;flex-direction:column;gap:1px;padding:6px 8px 8px;max-height:calc(100vh - 180px);overflow-y:auto}',
  'nav.ppv .ppv-a,nav.ppv summary{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:9px;color:var(--muted);font-size:13.5px;font-weight:500;cursor:pointer;list-style:none;text-decoration:none}',
  'nav.ppv summary::-webkit-details-marker,nav.ppv summary::marker{display:none;content:""}',
  'nav.ppv .ppv-a:hover,nav.ppv summary:hover{background:color-mix(in srgb,var(--text) 8%,transparent);color:var(--text);text-decoration:none}',
  'nav.ppv .ppv-a.top{font-weight:600}',
  'nav.ppv i{font-style:normal;width:20px;flex:none;text-align:center}',
  'nav.ppv .ppv-l{display:flex;flex-direction:column;gap:1px;margin:2px 0 6px;padding-left:12px;border-left:1px solid color-mix(in srgb,var(--line) 90%,transparent)}',
  'nav.ppv .ppv-h{padding:8px 10px 2px;font-size:10.5px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);opacity:.9}',
  'nav.ppv .ppv-l .ppv-a{font-size:13px;padding:6px 10px}',
  'nav.ppv form{margin:0}',
  'nav.ppv button.ppv-a{background:none;border:0;box-shadow:none;width:100%;text-align:left;font:inherit}',
  '@media(max-width:1020px){nav.ppv{max-height:min(52vh,460px)}}',
].join('\n');

const REN_OLD_START = '  const renderLink = (l) => {';
const REN_OLD_END = '  const nav = `<nav class="pp">${items}</nav>`;';
const REN_NEW = [
  '  const split = (label) => {',
  '    const m = String(label).match(/^(\\p{Extended_Pictographic}[\\uFE0F]?)\\s*(.*)$/u);',
  "    return { icon: m ? m[1] : '', name: m ? m[2] : String(label) };",
  '  };',
  '  const renderLink = (l) => {',
  '    if (Array.isArray(l)) return `<a class="ppv-a" href="${l[0]}">${escHtml(l[1])}</a>`;',
  '    if (l.heading) return `<div class="ppv-h">${escHtml(l.heading)}</div>`;',
  '    return `<form method="post" action="/logout">${csrf}<button class="ppv-a" type="submit">Wyloguj</button></form>`;',
  '  };',
  '  const render = (gr) => {',
  '    const { icon, name } = split(gr.label);',
  '    const one = gr.links.length === 1 && Array.isArray(gr.links[0]) ? gr.links[0] : null;',
  '    if (one) return `<a class="ppv-a top" href="${one[0]}"><i>${escHtml(icon)}</i><span>${escHtml(one[1])}</span></a>`;',
  '    return `<details class="ppg" open><summary><i>${escHtml(icon)}</i><span>${escHtml(name)}</span></summary><div class="ppv-l">${gr.links.map(renderLink).join(\'\')}</div></details>`;',
  '  };',
  '  const items = [...groups(admin), settingsGroup(admin, session)].map(render).join(\'\');',
  '  const nav = `<nav class="ppv" aria-label="Menu główne">${items}</nav>`;',
].join('\n');

function patchPanelpro() {
  const file = 'panelpro.js';
  if (!fs.existsSync(file)) return '❌ brak panelpro.js – wgraj go obok index.js';
  let src = fs.readFileSync(file, 'utf8');
  let done = 0;

  if (src.includes('nav.ppv{display:flex;flex-direction:column')) {
    done += 0;
  } else {
    const a = src.indexOf(NAV_OLD_START);
    const b = a < 0 ? -1 : src.indexOf(NAV_OLD_END, a);
    if (a < 0 || b < 0) return '❌ panelpro.js: nie znalazłem starego menu nav.pp (nic nie zmieniono)';
    src = src.slice(0, a) + NAV_NEW + src.slice(b + NAV_OLD_END.length);
    done++;
  }

  if (src.includes('const nav = `<nav class="ppv"')) {
    done += 0;
  } else {
    const a = src.indexOf(REN_OLD_START);
    const b = a < 0 ? -1 : src.indexOf(REN_OLD_END, a);
    if (a < 0 || b < 0) return '❌ panelpro.js: nie znalazłem starego renderu menu (nic nie zmieniono)';
    src = src.slice(0, a) + REN_NEW + src.slice(b + REN_OLD_END.length);
    done++;
  }

  if (!done) return '- panelpro.js: już pionowe menu, pomijam';
  back(file);
  fs.writeFileSync(file, src);
  return `✅ panelpro.js: pionowa lista rozwijanych kategorii (kroków: ${done}, kopia: ${file}.patchui.bak)`;
}

/* ===== 3) uiforce.js + web.js: pionowa lista kategorii niezależnie od wersji menu ===== */
const UIFORCE = [
  "// uiforce.js: awaryjnie wymusza PIONOWĄ listę kategorii w lewym pasku.",
  "// Doklejane do każdej strony przez web.js (send) – działa i przy nowym .sn, i przy starym nav.pp.",
  "const CSS = `",
  ".side nav,.sn,nav.pp{display:flex!important;flex-direction:column!important;align-items:stretch!important;flex-wrap:nowrap!important;gap:2px!important;margin:0!important}",
  ".side nav>a,.sn>a,.sn>details>summary,nav.pp>a,nav.pp .dd>button,nav.pp .dd>a{display:flex!important;align-items:center!important;gap:10px!important;width:100%!important;min-width:0!important;box-sizing:border-box!important;text-align:left!important}",
  "nav.pp .dd{position:static!important;display:block!important}",
  "nav.pp .dd .ddm{position:static!important;display:none!important;flex-direction:column!important;min-width:0!important;margin:2px 0 6px!important;padding:0 0 0 14px!important;background:none!important;border:0!important;box-shadow:none!important}",
  "nav.pp .dd:hover .ddm,nav.pp .dd:focus-within .ddm{display:flex!important}",
  "nav.pp .dd .ddm a,nav.pp .dd .ddm button.link{width:100%!important;text-align:left!important;white-space:normal!important}",
  ".side nav a,.side nav summary,nav.pp a,nav.pp button{overflow:hidden!important;text-overflow:ellipsis!important}",
  "`;",
  "function css() { return CSS; }",
  "module.exports = { css };",
].join('\n');

const WEB_ANCHOR = [
  "  // nowy wygląd panelu (panelui.js): doklejany do każdej strony HTML tuż przed </head>",
  "  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id=\"panelui\"')) {",
  "    body = require('./panelui').inject(body, panelCfg());",
  "  }",
].join('\n');
const WEB_ADD = [
  WEB_ANCHOR,
  "  // awaryjnie: pionowa lista kategorii, niezależnie od wersji menu (uiforce.js)",
  "  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id=\"ui-vert\"')) {",
  "    body = body.replace('</head>', () => `<style id=\"ui-vert\">${require('./uiforce').css()}</style></head>`);",
  "  }",
].join('\n');

function patchUiforce() {
  const out = [];
  if (fs.existsSync('uiforce.js') && fs.readFileSync('uiforce.js', 'utf8').includes('nav.pp')) {
    out.push('- uiforce.js: już jest, pomijam');
  } else {
    if (fs.existsSync('uiforce.js')) back('uiforce.js');
    fs.writeFileSync('uiforce.js', UIFORCE);
    out.push('✅ uiforce.js: pionowa lista kategorii (także stare nav.pp)');
  }

  const file = 'web.js';
  if (!fs.existsSync(file)) { out.push('❌ brak web.js'); return out.join('\n'); }
  let src = fs.readFileSync(file, 'utf8');
  if (src.includes('id="ui-vert"') || src.includes("id='ui-vert'")) {
    out.push('- web.js: już dokleja uiforce, pomijam');
  } else {
    const n = src.split(WEB_ANCHOR).length - 1;
    if (n !== 1) { out.push('❌ web.js: nie znalazłem send() (nic nie zmieniono)'); return out.join('\n'); }
    src = src.replace(WEB_ANCHOR, WEB_ADD);
    back(file);
    fs.writeFileSync(file, src);
    out.push('✅ web.js: dokleja uiforce do każdej strony');
  }
  return out.join('\n');
}

console.log(fixPanelui());
console.log(patchPanelpro());
console.log(patchUiforce());
console.log('\nGotowe. Sprawdź składnię: node --check panelui.js && node --check panelpro.js && node --check web.js && node --check uiforce.js');
console.log('Potem: node patch-dm.js  →  docker compose up -d --build  →  Ctrl+F5');
