// Dodaje choinki (SVG z migającymi bombkami, gwiazdą i prezentami) do motywu świątecznego.
// Użycie (w folderze z botem):  node patch-xmas-tree.js && docker compose up -d --build
// Wymaga wcześniejszej łatki xmas. Kopia: xmas.js.tree.bak
const fs = require('node:fs');
const FILE = 'xmas.js';
const edits = [
 {
  "marker": "palette: true, emoji: true, tree: true",
  "anchor": "const DEFAULTS = { mode: 'off', snow: true, intensity: 'mid', speed: 'normal', lights: true, caps: true, palette: true, emoji: true };",
  "text": "const DEFAULTS = { mode: 'off', snow: true, intensity: 'mid', speed: 'normal', lights: true, caps: true, palette: true, emoji: true, tree: true };"
 },
 {
  "marker": "if (c.tree) {",
  "anchor": "  const out = { css: `<style id=\"xmas\">${css}</style>`, markup };",
  "text": "  if (c.tree) {\n    const orn = (x, y, col, i) => `<circle class=\"o\" cx=\"${x}\" cy=\"${y}\" r=\"3.4\" fill=\"${col}\" style=\"animation-delay:-${(i * 0.43).toFixed(2)}s\"/>`;\n    const ornaments = [[52, 58, '#ff3b4a'], [68, 66, '#4da3ff'], [40, 92, '#ffd23f'], [60, 86, '#ff3b4a'], [80, 94, '#3ddc84'], [30, 124, '#4da3ff'], [58, 112, '#ffd23f'], [88, 122, '#ff3b4a'], [72, 130, '#3ddc84'], [46, 132, '#ff8a3d']];\n    const tree = `<svg viewBox=\"0 0 120 172\" width=\"120\" height=\"172\" xmlns=\"http://www.w3.org/2000/svg\">\n<rect x=\"52\" y=\"132\" width=\"16\" height=\"22\" rx=\"2\" fill=\"#6b4226\"/>\n<polygon points=\"60,80 8,136 112,136\" fill=\"#1f7a49\"/>\n<polygon points=\"60,52 20,106 100,106\" fill=\"#278a4e\"/>\n<polygon points=\"60,28 30,76 90,76\" fill=\"#2fa05a\"/>\n<g fill=\"#fff\" opacity=\".92\"><ellipse cx=\"28\" cy=\"131\" rx=\"9\" ry=\"3.5\"/><ellipse cx=\"60\" cy=\"134\" rx=\"10\" ry=\"3.5\"/><ellipse cx=\"94\" cy=\"131\" rx=\"9\" ry=\"3.5\"/><ellipse cx=\"36\" cy=\"101\" rx=\"8\" ry=\"3\"/><ellipse cx=\"84\" cy=\"101\" rx=\"8\" ry=\"3\"/><ellipse cx=\"46\" cy=\"72\" rx=\"7\" ry=\"2.8\"/><ellipse cx=\"74\" cy=\"72\" rx=\"7\" ry=\"2.8\"/></g>\n<path d=\"M36 76 Q60 88 84 76 M26 106 Q60 122 94 106\" fill=\"none\" stroke=\"#ffd23f\" stroke-width=\"1.6\" stroke-dasharray=\"3 4\" opacity=\".85\"/>\n${ornaments.map(([x, y, col], i) => orn(x, y, col, i)).join('')}\n<polygon class=\"star\" points=\"60,8 63.5,18 74,18 65.5,24.5 68.8,34.5 60,28.4 51.2,34.5 54.5,24.5 46,18 56.5,18\" fill=\"#ffd23f\"/>\n<rect x=\"14\" y=\"150\" width=\"28\" height=\"20\" rx=\"2\" fill=\"#c62f3d\"/><rect x=\"26\" y=\"150\" width=\"4\" height=\"20\" fill=\"#fff\"/><rect x=\"14\" y=\"157\" width=\"28\" height=\"4\" fill=\"#fff\"/>\n<rect x=\"78\" y=\"153\" width=\"24\" height=\"17\" rx=\"2\" fill=\"#2f7fd6\"/><rect x=\"88\" y=\"153\" width=\"4\" height=\"17\" fill=\"#ffd23f\"/><rect x=\"78\" y=\"159\" width=\"24\" height=\"4\" fill=\"#ffd23f\"/>\n<rect x=\"46\" y=\"159\" width=\"20\" height=\"11\" rx=\"2\" fill=\"#ffd23f\"/><rect x=\"54\" y=\"159\" width=\"4\" height=\"11\" fill=\"#c62f3d\"/>\n</svg>`;\n    css += `\n@keyframes xmstar{0%,100%{filter:drop-shadow(0 0 3px #ffd23f)}50%{filter:drop-shadow(0 0 11px #fff2a8)}}\n.xm-tree{position:fixed;bottom:6px;right:12px;width:120px;height:172px;pointer-events:none;z-index:9996;display:none}\n.xm-tree.l{right:auto;left:10px;transform:scale(.72);transform-origin:bottom left}\n.xm-tree .o{animation:xmblink 1.6s ease-in-out infinite}\n.xm-tree .star{animation:xmstar 2.4s ease-in-out infinite}\n@media (min-width:1200px){.xm-tree{display:block}}\n@media (prefers-reduced-motion:reduce){.xm-tree .o,.xm-tree .star{animation:none}}\n@media print{.xm-tree{display:none}}`;\n    markup += `<div class=\"xm-tree\" aria-hidden=\"true\">${tree}</div><div class=\"xm-tree l\" aria-hidden=\"true\">${tree}</div>`;\n  }\n  const out = { css: `<style id=\"xmas\">${css}</style>`, markup };"
 },
 {
  "marker": "tree: form.get('tree') === '1',",
  "anchor": "    emoji: form.get('emoji') === '1',",
  "text": "    emoji: form.get('emoji') === '1',\n    tree: form.get('tree') === '1',"
 },
 {
  "marker": "name=\"tree\"",
  "anchor": "<label class=\"check\"><input type=\"checkbox\" name=\"emoji\" value=\"1\"${chk(c.emoji)}> Ozdoby 🎄 ⛄ przy tytule</label>",
  "text": "<label class=\"check\"><input type=\"checkbox\" name=\"emoji\" value=\"1\"${chk(c.emoji)}> Ozdoby 🎄 ⛄ przy tytule</label>\n    <label class=\"check\"><input type=\"checkbox\" name=\"tree\" value=\"1\"${chk(c.tree)}> Choinki z lampkami i prezentami w rogach ekranu (od szerokości 1200 px)</label>"
 }
];
let src = fs.readFileSync(FILE, 'utf8');
const crlf = src.includes('\r\n');
if (crlf) src = src.replace(/\r\n/g, '\n');
let done = 0;
for (const { marker, anchor, text } of edits) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ Nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
    process.exit(1);
  }
  src = src.split(anchor).join(text);
  done++;
}
if (!done) { console.log('- xmas.js już załatany, pomijam'); process.exit(0); }
if (crlf) src = src.replace(/\n/g, '\r\n');
fs.copyFileSync(FILE, FILE + '.tree.bak');
fs.writeFileSync(FILE, src);
console.log(`✅ xmas.js załatany (kroków: ${done}, kopia: ${FILE}.tree.bak). Zrestartuj: docker compose up -d --build, potem zapisz motyw w Wygląd (pole „Choinki”).`);
