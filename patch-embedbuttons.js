// Przyciski w embed builderze: linki, nadawanie ról, odpowiedzi tekstowe i inne embedy z biblioteki.
// Użycie (po wgraniu embedbuttons.js obok index.js):  node patch-embedbuttons.js && docker compose up -d --build
// Zmienia web.js i index.js (kopie: *.ebtn.bak). Nie dotyka panelpro.js ani db.json.
const fs = require('node:fs');
const PLAN = [
  { file: 'web.js', edits: [
 {
  "marker": "require('./embedbuttons').web(",
  "anchor": "const pp = require('./panelpro').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "const pp = require('./panelpro').web({ page, esc, options, fmtDate, ctx, gid });\n  const eb = require('./embedbuttons').web({ esc, options, ctx, gid });"
 },
 {
  "marker": "eb.decorate(html, path, url, session)",
  "anchor": "const html = await pp.get(path, url, session, flash);",
  "text": "let html = await pp.get(path, url, session, flash);\n        if (html && (path === '/embeds/new' || path === '/embeds/edit')) html = await eb.decorate(html, path, url, session);"
 },
 {
  "marker": "eb.post(path, form, session,",
  "anchor": "const r = await pp.post(path, form);",
  "text": "const r = path.startsWith('/embeds/') ? await eb.post(path, form, session, (p, f) => pp.post(p, f)) : await pp.post(path, form);"
 }
] },
  { file: 'index.js', edits: [
 {
  "marker": "require('./embedbuttons').start(",
  "anchor": "require('./moderation').start({ client, guildId });",
  "text": "require('./moderation').start({ client, guildId });\n  require('./embedbuttons').start({ client, guildId });"
 }
] },
];
if (!fs.existsSync('embedbuttons.js')) {
  console.error('❌ Brak pliku embedbuttons.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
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
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi ten fragment z ${file}.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  results.push([file, crlf ? src.replace(/\n/g, '\r\n') : src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.ebtn.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.ebtn.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
