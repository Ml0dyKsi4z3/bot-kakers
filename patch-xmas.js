// Świąteczny motyw panelu (śnieg, lampki, kolory) + karta ustawień w „Wygląd”.
// Użycie (po wgraniu xmas.js obok index.js):  node patch-xmas.js && docker compose up -d --build
// Wymaga wcześniejszych łatek: panelpro i winners. Kopie: *.xmas.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'panelpro.js', edits: [
 {
  "marker": "function decorateBase(",
  "anchor": "function decorate(html, session) {",
  "text": "function decorate(html, session) {\n  return require('./xmas').inject(decorateBase(html, session)); // motyw świąteczny (jeśli włączony)\n}\n\nfunction decorateBase(html, session) {",
  "mode": "replace"
 },
 {
  "marker": "require('./xmas').card(",
  "anchor": "return { get, post, serveFavicon, uploadFavicon, customizeExtra };",
  "text": "return { get, post, serveFavicon, uploadFavicon, customizeExtra: (session) => customizeExtra(session) + require('./xmas').card(session, esc) };",
  "mode": "replace"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./xmas').save(form)",
  "anchor": "if (path.startsWith('/winners/') || path.startsWith('/tests/')) {",
  "text": "if (path === '/customize/xmas') {\n      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');\n      const r = require('./xmas').save(form);\n      return back(res, '/customize', r.ok, r.msg);\n    }\n    ",
  "mode": "before"
 }
] },
];
if (!fs.existsSync('xmas.js')) {
  console.error('❌ Brak pliku xmas.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const results = [];
for (const { file, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  const crlf = src.includes('\r\n');
  if (crlf) src = src.replace(/\r\n/g, '\n');
  let done = 0;
  for (const { marker, anchor, text, mode } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(mode === 'before' ? text + anchor : text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.xmas.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.xmas.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build. Włącz motyw w panelu: Ustawienia → Wygląd.');
