// Link vanity (np. discord.gg/herbatnik): dodaje stronę „Link vanity” do panelu (śledzenie jest w nowym invites.js).
// Użycie (po podmianie invites.js i wgraniu vanity.js):  node patch-vanity.js && docker compose up -d --build
// Wymaga wcześniejszej łatki inviteguard. Kopie: *.vanity.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'web.js', edits: [
 {
  "marker": "require('./vanity').web(",
  "anchor": "const ig = require('./inviteguard').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const vn = require('./vanity').web({ page, esc, fmtDate, gid });",
  "mode": "after"
 },
 {
  "marker": "vn.get(session, vnFlash)",
  "anchor": "if (method === 'GET' && path === '/inviteguard') {",
  "text": "if (method === 'GET' && path === '/vanity') {\n      const vnFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      return send(res, 200, vn.get(session, vnFlash));\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "['/vanity', 'Link vanity']",
  "anchor": "['/inviteguard', 'Ochrona zaproszeń']",
  "text": "['/inviteguard', 'Ochrona zaproszeń'], ['/vanity', 'Link vanity']",
  "mode": "replace"
 }
] },
];
if (!fs.existsSync('vanity.js')) {
  console.error('❌ Brak pliku vanity.js w tym folderze – wrzuć go obok index.js.');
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
    src = src.split(anchor).join(mode === 'after' ? anchor + text : mode === 'before' ? text + anchor : text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.vanity.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.vanity.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
