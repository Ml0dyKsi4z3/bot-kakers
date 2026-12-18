// Motywy świąt i rocznic: Walentynki, Wielkanoc, 3 Maja, Halloween, 11 Listopada, urodziny Herbatnika (10.01) i własne święta.
// Użycie (po wgraniu holidays.js obok index.js):  node patch-holidays.js && docker compose up -d --build
// Wymaga wcześniejszego patcha motywu noworocznego (newyear.js). Zmienia xmas.js i newyear.js (kopie: *.hol.bak).
const fs = require('node:fs');
const PLAN = [
  { file: 'xmas.js', edits: [
 {
  "marker": "require('./holidays').pick(",
  "anchor": "    if (!isActive(c) || typeof html !== 'string' || !html.includes('</head>')) return html;",
  "text": "    if (typeof html !== 'string' || !html.includes('</head>')) return html;\n    // motywy świąt i rocznic (Walentynki, Wielkanoc, 3 Maja, Halloween, urodziny Herbatnika...) – gdy nie trwa motyw świąteczny/noworoczny albo wymuszono motyw\n    const hol = require('./holidays').pick(c, isActive(c));\n    if (hol) return require('./holidays').inject(html, hol, c);\n    if (!isActive(c)) return html;"
 }
] },
  { file: 'newyear.js', edits: [
 {
  "marker": "require('./holidays').section(",
  "anchor": "<div style=\"margin-top:16px\"><button>Zapisz motyw</button></div></form>",
  "text": "${require('./holidays').section(x, esc)}\n    <div style=\"margin-top:16px\"><button>Zapisz motyw</button></div></form>"
 },
 {
  "marker": "require('./holidays').saveExtra(",
  "anchor": "  db.save();\n}\n\nfunction message(form) {",
  "text": "  require('./holidays').saveExtra(form, x);\n  db.save();\n}\n\nfunction message(form) {"
 }
] },
];
if (!fs.existsSync('holidays.js')) {
  console.error('❌ Brak pliku holidays.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
for (const f of ['xmas.js', 'newyear.js']) {
  if (!fs.existsSync(f)) {
    console.error(`❌ Brak pliku ${f}. Najpierw wgraj motyw noworoczny (patch-newyear.js).`);
    process.exit(1);
  }
}
const results = [];
for (const { file, edits } of PLAN) {
  const raw = fs.readFileSync(file, 'utf8');
  const crlf = raw.includes('\r\n');
  let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
  let done = 0;
  for (const { marker, anchor, text } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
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
  fs.copyFileSync(file, `${file}.hol.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.hol.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build. Ustawienia: panel → Wygląd → Motyw sezonowy → „Święta i rocznice”.');
