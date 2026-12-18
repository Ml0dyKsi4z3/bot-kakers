// Podłącza panelpro.js: menu w kategoriach, biblioteka embedów (edycja/usuwanie), ikona karty w „Wygląd”.
// Użycie (w folderze z botem, po wgraniu panelpro.js):  node patch-panelpro.js && docker compose up -d --build
// Wymaga wcześniejszych łatek: giveaway, tło użytkownika i tło globalne. Kopie: *.panelpro.bak
const fs = require('node:fs');

const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "require('./panelpro').start(",
  "anchor": "giveaways.start({ client, guildId });",
  "text": "\n  require('./panelpro').start({ client, guildId });",
  "mode": "after"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./panelpro').web(",
  "anchor": "const gw = require('./giveaways').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const pp = require('./panelpro').web({ page, esc, options, fmtDate, ctx, gid });",
  "mode": "after"
 },
 {
  "marker": "pp.get(path, url, session, flash)",
  "anchor": "if (path === '/giveaways' || path === '/giveaways/view' || path === '/giftcards') {",
  "text": "if (path === '/embeds' || path === '/embeds/new' || path === '/embeds/edit') {\n        const html = await pp.get(path, url, session, flash);\n        return send(res, html ? 200 : 404, html ?? page('404', '<div class=\"card\">Nie znaleziono embeda.</div>', { session }));\n      }\n      ",
  "mode": "before"
 },
 {
  "marker": "pp.serveFavicon(",
  "anchor": "if (!session) return redirect(res, '/login');",
  "text": "if (path === '/favicon' || path === '/favicon.ico') return pp.serveFavicon(res, SEC_HEADERS); // ikona karty musi działać też na stronie logowania\n    ",
  "mode": "before"
 },
 {
  "marker": "pp.uploadFavicon(",
  "anchor": "if (path === '/me/background-upload') return await handleUpload(req, res, session, url);",
  "text": "\n    if (path === '/customize/favicon-upload') {\n      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');\n      const r = await pp.uploadFavicon(req, url, session);\n      return back(res, r.to, r.ok, r.msg);\n    }",
  "mode": "after"
 },
 {
  "marker": "pp.post(path, form)",
  "anchor": "if (path.startsWith('/giveaways/') || path.startsWith('/giftcards/')) {",
  "text": "if (path.startsWith('/embeds/') || path === '/customize/favicon') {\n      if (path === '/customize/favicon' && session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');\n      const r = await pp.post(path, form);\n      if (r) return back(res, r.to, r.ok, r.msg);\n    }\n    ",
  "mode": "before"
 },
 {
  "marker": "function pageBase(",
  "anchor": "function page(title, content, { session, flash, refresh } = {}) {",
  "text": "function page(title, content, opts = {}) {\n  return require('./panelpro').decorate(pageBase(title, content, opts), opts.session); // menu w kategoriach\n}\n\nfunction pageBase(title, content, { session, flash, refresh } = {}) {",
  "mode": "replace"
 },
 {
  "marker": "rel=\"icon\"",
  "anchor": "<title>${esc(title)} · ${esc(p.title)}</title>",
  "text": "<link rel=\"icon\" href=\"${esc(faviconHref(p))}\">\n<title>${esc(title)} · ${esc(p.title)}</title>",
  "mode": "replace"
 },
 {
  "marker": "function faviconHref(",
  "anchor": "function send(res, status, body, headers = {}) {",
  "text": "function faviconHref(p) {\n  const f = p?.favicon;\n  if (f?.mode === 'url' && typeof f.url === 'string' && BG_URL_RE.test(f.url)) return f.url;\n  return '/favicon?v=' + (Number(f?.version) || 0);\n}\n\n",
  "mode": "before"
 },
 {
  "marker": "function renderCustomizeBase(",
  "anchor": "function renderCustomize(session, flash) {",
  "text": "function renderCustomize(session, flash) {\n    return renderCustomizeBase(session, flash).replace('</main></body></html>', () => pp.customizeExtra(session) + '</main></body></html>');\n  }\n\n  function renderCustomizeBase(session, flash) {",
  "mode": "replace"
 }
] },
];

if (!fs.existsSync('panelpro.js')) {
  console.error('❌ Brak pliku panelpro.js w tym folderze – wrzuć go obok index.js.');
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
  fs.copyFileSync(file, `${file}.panelpro.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.panelpro.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
