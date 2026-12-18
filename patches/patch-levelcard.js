// Karta /3lvl + automatyczna ranga za wysoki poziom (domyślnie 100+).
// Użycie (po wgraniu levelcard.js obok index.js):  node patch-levelcard.js && docker compose up -d --build
// Wymaga wcześniejszej łatki serverkit. Kopie: *.card.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'serverkit.js', edits: [
 {
  "marker": "require('./levelcard').buildCommands()",
  "anchor": "return [...levels.buildCommands(), ...basics.buildCommands()];",
  "text": "return [...levels.buildCommands(), ...basics.buildCommands(), ...require('./levelcard').buildCommands()];"
 },
 {
  "marker": "require('./levelcard').start(opts)",
  "anchor": "  basics.start(opts);",
  "text": "  basics.start(opts);\n  require('./levelcard').start(opts);"
 }
] },
  { file: 'kitpanel.js', edits: [
 {
  "marker": "require('./levelcard').milestoneCard(session, esc)",
  "anchor": "<section class=\"card\"><h2>📐 Tabela poziomów</h2>",
  "text": "${require('./levelcard').milestoneCard(session, esc)}\n      <section class=\"card\"><h2>📐 Tabela poziomów</h2>"
 },
 {
  "marker": "case '/levels/milestone':",
  "anchor": "      case '/levels/event': {",
  "text": "      case '/levels/milestone':\n        return require('./levelcard').saveMilestone(form);\n      case '/levels/event': {"
 }
] },
];
if (!fs.existsSync('levelcard.js')) {
  console.error('❌ Brak pliku levelcard.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const results = [];
for (const { file, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  const crlf = src.includes('\r\n');
  if (crlf) src = src.replace(/\r\n/g, '\n');
  let done = 0;
  for (const { marker, anchor, text } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.card.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.card.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
