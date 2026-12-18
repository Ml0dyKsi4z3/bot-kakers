// Preset systemu leveli: krzywa XP + nagrody-role + import z panelu.
// Użycie (po wgraniu levelpreset.js obok index.js):  node patch-levelpreset.js && docker compose up -d --build
// Wymaga wcześniejszej łatki serverkit. Kopie: *.preset.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'levels.js', edits: [
 {
  "marker": "const resetCurve = ",
  "anchor": "const need = (n) => 5 * n * n + 50 * n + 100; // XP potrzebne, żeby przejść z poziomu n na n+1",
  "text": "// Krzywa XP: need(n) = a·n² + b·n + c (domyślnie 5·n² + 50·n + 100). Zmieniasz ją w panelu przez preset/import (settings.levels.curve).\nlet CURVE = null;\nconst resetCurve = () => {\n  CURVE = null;\n};\nconst need = (n) => {\n  CURVE ??= { a: 5, b: 50, c: 100, ...((gid && db.settings(gid)?.levels?.curve) || {}) };\n  return Math.max(1, Math.round(CURVE.a * n * n + CURVE.b * n + CURVE.c)); // XP potrzebne, żeby przejść z poziomu n na n+1\n};"
 },
 {
  "marker": "need, resetCurve,",
  "anchor": "levelFromXp, totalForLevel, need,",
  "text": "levelFromXp, totalForLevel, need, resetCurve,"
 }
] },
  { file: 'kitpanel.js', edits: [
 {
  "marker": "require('./levelpreset').presetCard(session, esc)",
  "anchor": "<section class=\"card\"><h2>📐 Tabela poziomów</h2>",
  "text": "${require('./levelpreset').presetCard(session, esc)}\n      <section class=\"card\"><h2>📐 Tabela poziomów</h2>"
 },
 {
  "marker": "case '/levels/preset':",
  "anchor": "      case '/levels/event': {",
  "text": "      case '/levels/preset':\n      case '/levels/preset/undo':\n        return await require('./levelpreset').handle(path, form);\n      case '/levels/event': {"
 },
 {
  "marker": "const k = levels.cfg().curve ?? { a: 5",
  "anchor": "Z poziomu n na n+1 potrzeba 5n² + 50n + 100 XP.",
  "text": "Z poziomu n na n+1 potrzeba ${(() => { const k = levels.cfg().curve ?? { a: 5, b: 50, c: 100 }; return `${k.a}n² + ${k.b}n + ${k.c}`; })()} XP."
 }
] },
  { file: 'serverkit.js', edits: [
 {
  "marker": "require('./levelpreset').start(opts)",
  "anchor": "  basics.start(opts);",
  "text": "  basics.start(opts);\n  require('./levelpreset').start(opts);"
 }
] },
];
if (!fs.existsSync('levelpreset.js')) {
  console.error('❌ Brak pliku levelpreset.js w tym folderze – wrzuć go obok index.js.');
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
  fs.copyFileSync(file, `${file}.preset.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.preset.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build. Potem: panel → Poziomy → Ustawienia leveli → „Gotowy preset”.');
