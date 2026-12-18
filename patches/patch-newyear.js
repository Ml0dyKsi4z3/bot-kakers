// Motyw noworoczny obok świątecznego: konfetti, sztuczne ognie, złoto-granatowa paleta, girlanda z gwiazd, baner i odliczanie do północy.
// Użycie (po wgraniu newyear.js obok index.js):  node patch-newyear.js && docker compose up -d --build
// Zmienia tylko xmas.js (kopia: xmas.js.ny.bak). Ustawienia: panel → Wygląd → „Motyw sezonowy”.
const fs = require('node:fs');
const EDITS = [
 {
  "marker": "return ny.inject(html, c);",
  "anchor": "    const { css, markup } = build(c);",
  "text": "    const ny = require('./newyear'); // motyw noworoczny (wybór ręczny lub według dat)\n    if (ny.themeNow(c) === 'newyear') return ny.inject(html, c);\n    const { css, markup } = build(c);"
 },
 {
  "marker": "function cardClassic(",
  "anchor": "function card(session, esc) {",
  "text": "function card(session, esc) {\n  const c = conf();\n  return require('./newyear').card(session, esc, c, isActive(c));\n}\n\nfunction cardClassic(session, esc) {"
 },
 {
  "marker": "function saveClassic(",
  "anchor": "function save(form) {",
  "text": "function save(form) {\n  const r = saveClassic(form);\n  require('./newyear').saveExtra(form);\n  if (r.ok) r.msg = require('./newyear').message(form);\n  return r;\n}\n\nfunction saveClassic(form) {"
 }
];
if (!fs.existsSync('newyear.js')) {
  console.error('❌ Brak pliku newyear.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
if (!fs.existsSync('xmas.js')) {
  console.error('❌ Brak pliku xmas.js (motyw świąteczny) w tym folderze.');
  process.exit(1);
}
const raw = fs.readFileSync('xmas.js', 'utf8');
const crlf = raw.includes('\r\n');
let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
let done = 0;
for (const { marker, anchor, text } of EDITS) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ xmas.js: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi aktualny xmas.js.`);
    process.exit(1);
  }
  src = src.split(anchor).join(text);
  done++;
}
if (!done) {
  console.log('- xmas.js: już załatany, pomijam');
} else {
  fs.copyFileSync('xmas.js', 'xmas.js.ny.bak');
  fs.writeFileSync('xmas.js', crlf ? src.replace(/\n/g, '\r\n') : src);
  console.log(`✅ xmas.js załatany (kroków: ${done}, kopia: xmas.js.ny.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
