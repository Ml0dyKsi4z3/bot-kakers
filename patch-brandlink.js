// Klikalny nagłówek panelu: nazwa panelu w górnym pasku prowadzi na Dashboard.
// Użycie (w folderze z botem):  node patch-brandlink.js && docker compose up -d --build
// Zmienia tylko funkcję send() w web.js (kopia: web.js.brandlink.bak). Działa na każdej stronie panelu, także na logowaniu.
const fs = require('node:fs');
const EDITS = [
 {
  "marker": "brand-link",
  "anchor": "function send(res, status, body, headers = {}) {",
  "text": "function send(res, status, body, headers = {}) {\n  // nagłówek strony (nazwa panelu) jest klikalny i prowadzi na Dashboard\n  if (typeof body === 'string' && !body.includes('brand-link')) {\n    const linked = body.replace(/(<header[\\s\\S]*?<h1[^>]*>)([\\s\\S]*?)(<\\/h1>)/, (m, a, b, c) => `${a}<a class=\"brand-link\" href=\"/dashboard\" title=\"Przejdź do Dashboardu\">${b}</a>${c}`);\n    if (linked !== body) body = linked.replace('</head>', () => '<style>.brand-link{color:inherit;text-decoration:none}.brand-link:hover{opacity:.82;color:inherit}</style></head>');\n  }"
 }
];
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
  fs.copyFileSync('web.js', 'web.js.brandlink.bak');
  fs.writeFileSync('web.js', crlf ? src.replace(/\n/g, '\r\n') : src);
  console.log(`✅ web.js załatany (kopia: web.js.brandlink.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
