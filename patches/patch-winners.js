// Wygrani: „Do wysłania” / „Wysłane skrzynki”, cofanie wygranych + strona „Testy bota”.
// Użycie (w folderze z botem, po wgraniu winners.js):  node patch-winners.js && docker compose up -d --build
// Wymaga wcześniejszej łatki panelpro. Kopie: *.winners.bak
const fs = require('node:fs');

const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "require('./winners').start(",
  "anchor": "require('./panelpro').start({ client, guildId });",
  "text": "\n  require('./winners').start({ client, guildId });",
  "mode": "after"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./winners').web(",
  "anchor": "const pp = require('./panelpro').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const wn = require('./winners').web({ page, esc, options, fmtDate, ctx, gid });",
  "mode": "after"
 },
 {
  "marker": "wn.get(path, url, session, wFlash)",
  "anchor": "if (!session) return redirect(res, '/login');",
  "text": "\n    if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {\n      const wFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      if (path === '/tests' && session.role !== 'admin') {\n        return send(res, 403, page('Brak uprawnień', '<div class=\"card\">Ta strona wymaga konta administratora.</div>', { session }));\n      }\n      return send(res, 200, await wn.get(path, url, session, wFlash));\n    }",
  "mode": "after"
 },
 {
  "marker": "wn.post(path, form, session)",
  "anchor": "if (path.startsWith('/embeds/') || path === '/customize/favicon') {",
  "text": "if (path.startsWith('/winners/') || path.startsWith('/tests/')) {\n      const r = await wn.post(path, form, session);\n      if (r) return back(res, r.to, r.ok, r.msg);\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "['/winners/sent', 'Wysłane skrzynki']",
  "anchor": "['/winners', 'Wygrani']",
  "text": "['/winners', 'Do wysłania'], ['/winners/sent', 'Wysłane skrzynki']",
  "mode": "replace"
 },
 {
  "marker": "['/tests', 'Testy bota']",
  "anchor": "['/customize', 'Wygląd'], ['/accounts', 'Konta']",
  "text": "['/customize', 'Wygląd'], ['/tests', 'Testy bota'], ['/accounts', 'Konta']",
  "mode": "replace"
 }
] },
];

if (!fs.existsSync('winners.js')) {
  console.error('❌ Brak pliku winners.js w tym folderze – wrzuć go obok index.js.');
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
  if (!done) {
    console.log(`- ${file}: już załatany, pomijam`);
    continue;
  }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.winners.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.winners.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
