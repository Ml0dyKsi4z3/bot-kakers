// Zmienia nazwę w górnym pasku panelu i w tytule karty na „Herbatniki Panel Serwer Discord”.
// Użycie (w folderze z botem):  node patch-brand.js && docker compose up -d --build
// Wymaga wcześniejszej łatki panelpro. Kopia: web.js.brand.bak
const fs = require('node:fs');
const FILE = 'web.js';
const edits = [
 {
  "marker": "function rebrand(html)",
  "anchor": "function page(title, content, opts = {}) {",
  "text": "const PANEL_BRAND = 'Herbatniki Panel Serwer Discord';\n\n/** Podmienia nazwę w górnym pasku (h1) i w tytule karty przeglądarki. */\nfunction rebrand(html) {\n  return html\n    .replace(/(<header[\\s\\S]*?)<h1([^>]*)>[\\s\\S]*?<\\/h1>/, (m, a, b) => `${a}<h1${b}>${PANEL_BRAND}</h1>`)\n    .replace(/<title>([^<]*?) · [^<]*<\\/title>/, (m, a) => `<title>${a} · ${PANEL_BRAND}</title>`);\n}\n\n",
  "mode": "before"
 },
 {
  "marker": "return rebrand(require('./panelpro')",
  "anchor": "return require('./panelpro').decorate(pageBase(title, content, opts), opts.session);",
  "text": "return rebrand(require('./panelpro').decorate(pageBase(title, content, opts), opts.session));",
  "mode": "replace"
 }
];
let src = fs.readFileSync(FILE, 'utf8');
const crlf = src.includes('\r\n');
if (crlf) src = src.replace(/\r\n/g, '\n');
let done = 0;
for (const { marker, anchor, text, mode } of edits) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ Nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
    process.exit(1);
  }
  src = src.split(anchor).join(mode === 'before' ? text + anchor : text);
  done++;
}
if (!done) { console.log('- web.js już załatany, pomijam'); process.exit(0); }
if (crlf) src = src.replace(/\n/g, '\r\n');
fs.copyFileSync(FILE, FILE + '.brand.bak');
fs.writeFileSync(FILE, src);
console.log(`✅ web.js załatany (kroków: ${done}, kopia: ${FILE}.brand.bak). Zrestartuj: docker compose up -d --build`);
