// Główny dashboard (/dashboard): strona startowa po zalogowaniu + pozycja w menu.
// Użycie (po wgraniu dashboard.js obok index.js):  node patch-dashboard.js && docker compose up -d --build
// Wymaga wcześniejszych łatek: panelpro i winners. Kopie: *.dash.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "require('./dashboard').start(",
  "anchor": "require('./winners').start({ client, guildId });",
  "text": "\n  require('./dashboard').start({ client, guildId });",
  "mode": "after"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./dashboard').web(",
  "anchor": "const wn = require('./winners').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const dash = require('./dashboard').web({ page, esc, fmtDate, gid });",
  "mode": "after"
 },
 {
  "marker": "dash.get(session, dFlash)",
  "anchor": "if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {",
  "text": "if (method === 'GET' && path === '/' && !url.searchParams.has('msg') && dash.firstVisit(session.sid ?? session.csrf)) {\n      return redirect(res, '/dashboard'); // pierwsze wejście po zalogowaniu → dashboard\n    }\n    if (method === 'GET' && path === '/dashboard') {\n      const dFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      return send(res, 200, dash.get(session, dFlash));\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "label: '🏠 Dashboard'",
  "anchor": "{ label: '🎁 Skrzynki', links: [['/', 'Panel'],",
  "text": "{ label: '🏠 Dashboard', links: [['/dashboard', 'Dashboard']] },\n    { label: '🎁 Skrzynki', links: [['/', 'Ustawienia skrzynek'],",
  "mode": "replace"
 }
] },
];
if (!fs.existsSync('dashboard.js')) {
  console.error('❌ Brak pliku dashboard.js w tym folderze – wrzuć go obok index.js.');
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
  fs.copyFileSync(file, `${file}.dash.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.dash.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
