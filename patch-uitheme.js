// Nowy wygląd całego panelu (spójny z kategorią „Skrzynki”): pasek górny, menu, karty, formularze, przyciski, tabele, komunikaty, logowanie.
// Wersja 2: patch zmienia tylko web.js (jedna funkcja send), więc nie zależy od zawartości panelpro.js.
// Użycie (po wgraniu uitheme.js obok index.js):  node patch-uitheme.js && docker compose up -d --build
// Powrót do starego wyglądu bez kasowania plików: dopisz do .env linię PANEL_UI=classic. Kopia: web.js.ui.bak
const fs = require('node:fs');
const EDITS = [
 {
  "marker": "id=\"ui-pro\"",
  "anchor": "function send(res, status, body, headers = {}) {",
  "text": "function send(res, status, body, headers = {}) {\n  // nowy wygląd panelu (uitheme.js): doklejany do każdej strony HTML tuż przed </head>\n  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id=\"ui-pro\"')) {\n    body = body.replace('</head>', () => `${require('./uitheme').css()}</head>`);\n  }"
 }
];
if (!fs.existsSync('uitheme.js')) {
  console.error('❌ Brak pliku uitheme.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const raw = fs.readFileSync('web.js', 'utf8');
const crlf = raw.includes('\r\n');
let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
let done = 0;
for (const { marker, anchor, text } of EDITS) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ web.js: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi funkcję send() z web.js.`);
    process.exit(1);
  }
  src = src.split(anchor).join(text);
  done++;
}
if (!done) {
  console.log('- web.js: już załatany, pomijam');
} else {
  fs.copyFileSync('web.js', 'web.js.ui.bak');
  fs.writeFileSync('web.js', crlf ? src.replace(/\n/g, '\r\n') : src);
  console.log(`✅ web.js załatany (kroków: ${done}, kopia: web.js.ui.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
