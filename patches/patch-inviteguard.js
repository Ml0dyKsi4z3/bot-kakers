// Ochrona zaproszeń: podłącza stronę „Ochrona zaproszeń” do panelu (logika jest w nowym invites.js).
// Użycie (w folderze z botem, po podmianie invites.js i wgraniu inviteguard.js):
//   node patch-inviteguard.js && docker compose up -d --build
// Wymaga wcześniejszej łatki winners. Kopie: *.guard.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'web.js', edits: [
 {
  "marker": "require('./inviteguard').web(",
  "anchor": "const wn = require('./winners').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const ig = require('./inviteguard').web({ page, esc, options, fmtDate, ctx, gid });",
  "mode": "after"
 },
 {
  "marker": "ig.get(session, igFlash)",
  "anchor": "if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {",
  "text": "if (method === 'GET' && path === '/inviteguard') {\n      const igFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      return send(res, 200, await ig.get(session, igFlash));\n    }\n    ",
  "mode": "before"
 },
 {
  "marker": "ig.post(path, form, session)",
  "anchor": "if (path.startsWith('/winners/') || path.startsWith('/tests/')) {",
  "text": "if (path.startsWith('/inviteguard/')) {\n      const r = await ig.post(path, form, session);\n      if (r) return back(res, r.to, r.ok, r.msg);\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "['/inviteguard', 'Ochrona zaproszeń']",
  "anchor": "{ label: '📨 Zaproszenia', links: [['/invites', 'Zaproszenia']] },",
  "text": "{ label: '📨 Zaproszenia', links: [['/invites', 'Zaproszenia'], ['/inviteguard', 'Ochrona zaproszeń']] },",
  "mode": "replace"
 }
] },
];
if (!fs.existsSync('inviteguard.js')) {
  console.error('❌ Brak pliku inviteguard.js w tym folderze – wrzuć go obok index.js.');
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
  fs.copyFileSync(file, `${file}.guard.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.guard.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
