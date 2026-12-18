// Moderacja: podłącza moderation.js (komendy + logika) i modpanel.js (panel WWW) do bota.
// Użycie (po wgraniu moderation.js i modpanel.js obok index.js):
//   node patch-moderation.js && docker compose up -d --build
// Wymaga wcześniejszych łatek: panelpro i winners. Kopie: *.mod.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "require('./moderation').start(",
  "anchor": "require('./winners').start({ client, guildId });",
  "text": "\n  require('./moderation').start({ client, guildId });",
  "mode": "after"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./modpanel').web(",
  "anchor": "const wn = require('./winners').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const md = require('./modpanel').web({ page, esc, options, fmtDate, ctx, gid });",
  "mode": "after"
 },
 {
  "marker": "md.get(path, url, session, mdFlash)",
  "anchor": "if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {",
  "text": "if (method === 'GET' && (path === '/mod' || path.startsWith('/mod/'))) {\n      const mdFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      const r = await md.get(path, url, session, mdFlash);\n      if (r && r.csv) return send(res, 200, r.csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename=\"${r.filename}\"` });\n      return send(res, r ? 200 : 404, r ?? page('404', '<div class=\"card\">Nie znaleziono strony.</div>', { session }));\n    }\n    ",
  "mode": "before"
 },
 {
  "marker": "md.post(path, form, session)",
  "anchor": "if (path.startsWith('/winners/') || path.startsWith('/tests/')) {",
  "text": "if (path.startsWith('/mod/')) {\n      const r = await md.post(path, form, session);\n      if (r) {\n        const sep = r.to.includes('?') ? '&' : '?';\n        return redirect(res, `${r.to}${sep}${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);\n      }\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "label: '🛡️ Moderacja'",
  "anchor": "{ label: '🧩 Embedy',",
  "text": "{ label: '🛡️ Moderacja', links: [['/mod', 'Przegląd'], ['/mod/cases', 'Sprawy'], ['/mod/users', 'Gracze'], ['/mod/active', 'Aktywne kary'], ['/mod/new', 'Nowa akcja'], ['/mod/settings', 'Ustawienia moderacji']] },\n    { label: '🧩 Embedy',",
  "mode": "replace"
 }
] },
];
for (const f of ['moderation.js', 'modpanel.js']) {
  if (!fs.existsSync(f)) {
    console.error(`❌ Brak pliku ${f} w tym folderze – wrzuć go obok index.js.`);
    process.exit(1);
  }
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
  fs.copyFileSync(file, `${file}.mod.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.mod.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
