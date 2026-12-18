// Podłącza system Giveaway (giveaways.js) do index.js i web.js.
// Użycie (w folderze z botem, po wgraniu giveaways.js):  node patch-giveaway.js
// Robi kopie *.giveaway.bak. Jeśli czegoś nie znajdzie – niczego nie zmienia.
const fs = require('node:fs');

const PLAN = [
  { file: 'index.js', marker: 'giveaways.onButton', edits: [
 [
  "const { createTracker } = require('./invites');",
  "\nconst giveaways = require('./giveaways');",
  "after"
 ],
 [
  "if (i.guildId !== guildId) return;",
  "\n    if (i.isButton() && i.customId.startsWith('gw:')) return await giveaways.onButton(i);",
  "after"
 ],
 [
  "console.log(`✅ Zalogowano jako ${c.user.tag}`);",
  "\n  giveaways.start({ client, guildId });",
  "after"
 ]
] },
  { file: 'web.js', marker: "require('./giveaways').web(", edits: [
 [
  "'<a href=\"/customize\">Wygląd</a><a href=\"/accounts\">Konta</a>'",
  "'<a href=\"/customize\">Wygląd</a><a href=\"/accounts\">Konta</a><a href=\"/giveaways\">Giveaway</a><a href=\"/giftcards\">Giftcardy</a>'",
  "replace"
 ],
 [
  "GID = gid;",
  "\n  const gw = require('./giveaways').web({ page, esc, options, fmtDate, ctx, gid });",
  "after"
 ],
 [
  "if (path === '/me') return send(res, 200, renderMe(session, flash));",
  "\n      if (path === '/giveaways' || path === '/giveaways/view' || path === '/giftcards') {\n        if (session.role !== 'admin') return send(res, 403, page('Brak uprawnień', '<div class=\"card\">Ta strona jest tylko dla administratora.</div>', { session }));\n        const html = await gw.get(path, url, session, flash);\n        return send(res, html ? 200 : 404, html ?? page('404', '<div class=\"card\">Nie znaleziono giveaway.</div>', { session }));\n      }",
  "after"
 ],
 [
  "const dropSessions = (name) => {",
  "if (path.startsWith('/giveaways/') || path.startsWith('/giftcards/')) {\n      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');\n      const r = await gw.post(path, form);\n      if (r) return back(res, r.to, r.ok, r.msg);\n    }\n    ",
  "before"
 ]
] },
];

if (!fs.existsSync('giveaways.js')) {
  console.error('❌ Brak pliku giveaways.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}

const results = [];
for (const { file, marker, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  if (src.includes(marker)) {
    console.log(`- ${file}: już załatany, pomijam`);
    continue;
  }
  const crlf = src.includes('\r\n');
  if (crlf) src = src.replace(/\r\n/g, '\n');
  for (const [anchor, text, mode] of edits) {
    if (src.split(anchor).length !== 2) {
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(mode === 'after' ? anchor + text : mode === 'before' ? text + anchor : text);
  }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src]);
}
for (const [file, src] of results) {
  fs.copyFileSync(file, `${file}.giveaway.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kopia: ${file}.giveaway.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
