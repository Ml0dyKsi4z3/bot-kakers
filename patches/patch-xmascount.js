// Licznik do Wigilii u góry panelu (motyw świąteczny): tyka na żywo, o północy 24.12 zmienia się na „Dziś Wigilia!”, a od 25.12 na życzenia.
// Użycie (po wgraniu xmascount.js obok index.js):  node patch-xmascount.js && docker compose up -d --build
// Zmienia xmas.js (kopia: xmas.js.cd.bak). Jeśli masz motyw noworoczny, dodaje też przełącznik w panelu (Wygląd → Motyw sezonowy).
const fs = require('node:fs');
const PLAN = [
  { file: 'xmas.js', edits: [
 {
  "marker": "require('./xmascount').banner()",
  "anchor": "    return html.replace('</head>', () => `${css}</head>`).replace(/<body[^>]*>/, (m) => m + markup);",
  "text": "    const cd = c.xm_countdown === false ? { css: '', markup: '' } : require('./xmascount').banner(); // licznik do Wigilii\n    return html.replace('</head>', () => `${css}${cd.css ? `<style id=\"xmas-count\">${cd.css}</style>` : ''}</head>`).replace(/<body[^>]*>/, (m) => m + cd.markup + markup);"
 }
], required: true },
  { file: 'newyear.js', edits: [
 {
  "optional": true,
  "marker": "'xm_countdown'",
  "anchor": "${toggle('emoji', x.emoji, 'Ozdoby 🎄 ⛄ przy tytule')}",
  "text": "${toggle('emoji', x.emoji, 'Ozdoby 🎄 ⛄ przy tytule')}${toggle('xm_countdown', x.xm_countdown !== false, 'Licznik do Wigilii na górze (na żywo)')}"
 },
 {
  "optional": true,
  "marker": "x.xm_countdown =",
  "anchor": "  x.theme = THEMES.includes(form.get('theme')) ? form.get('theme') : 'auto';",
  "text": "  x.theme = THEMES.includes(form.get('theme')) ? form.get('theme') : 'auto';\n  x.xm_countdown = form.get('xm_countdown') === '1';"
 }
], required: false },
];
if (!fs.existsSync('xmascount.js')) {
  console.error('❌ Brak pliku xmascount.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const results = [];
for (const { file, edits, required } of PLAN) {
  if (!fs.existsSync(file)) {
    if (required) { console.error(`❌ Brak pliku ${file}.`); process.exit(1); }
    console.log(`- ${file}: brak pliku, pomijam przełącznik w panelu (licznik będzie zawsze włączony)`);
    continue;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const crlf = raw.includes('\r\n');
  let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
  let done = 0;
  for (const { marker, anchor, text, optional } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      if (optional) { console.warn(`⚠️ ${file}: pominąłem przełącznik w panelu (nie znalazłem fragmentu).`); continue; }
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi aktualny ${file}.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  results.push([file, crlf ? src.replace(/\n/g, '\r\n') : src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.cd.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.cd.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
