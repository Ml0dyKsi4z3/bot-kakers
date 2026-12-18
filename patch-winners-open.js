// Kliknięcie „Otwórz ofertę wymiany” automatycznie przenosi gracza do „Wysłane skrzynki”.
// Użycie (w folderze z botem):  node patch-winners-open.js && docker compose up -d --build
// Wymaga wcześniejszej łatki winners. Kopie: *.open.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'winners.js', edits: [
 {
  "marker": "/winners/open?id=",
  "anchor": "<a href=\"${esc(u.tradeLink)}\" target=\"_blank\" rel=\"noreferrer noopener\">Otwórz ofertę wymiany</a>",
  "text": "<a href=\"/winners/open?id=${esc(u.id)}&amp;t=${esc(session.csrf)}\" target=\"_blank\" rel=\"noreferrer noopener\">Otwórz ofertę wymiany</a>",
  "mode": "replace"
 },
 {
  "marker": "function open(url, session)",
  "anchor": "return { get, post };",
  "text": "/** Kliknięcie „Otwórz ofertę wymiany”: oznacza gracza jako „wysłane” i przekierowuje na jego trade link. */\n  function open(url, session) {\n    const given = Buffer.from(url.searchParams.get('t') ?? '');\n    const want = Buffer.from(session.csrf);\n    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return { msg: 'Nieprawidłowy token. Odśwież stronę i spróbuj ponownie.' };\n    const u = db.guild(guildId).users[url.searchParams.get('id') ?? ''];\n    if (!u || !isTradeLink(u.tradeLink)) return { msg: 'Ten gracz nie ma poprawnego trade linku.' };\n    if (!u.crateSent) {\n      Object.assign(u, { crateSent: true, crateSentAt: Date.now(), crateSentBy: `${session.user} · otworzył ofertę` });\n      db.save();\n      console.log(`[panel] ${session.user} otworzył ofertę ${u.username ?? ''} → skrzynka wysłana`);\n    }\n    return { location: u.tradeLink };\n  }\n\n  return { get, post, open };",
  "mode": "replace"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "wn.open(url, session)",
  "anchor": "if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {",
  "text": "if (method === 'GET' && path === '/winners/open') {\n      const r = wn.open(url, session);\n      if (r.location) return redirect(res, r.location); // tylko zwalidowany trade link steamcommunity.com\n      return back(res, '/winners', false, r.msg);\n    }\n    ",
  "mode": "before"
 }
] },
];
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
    src = src.split(anchor).join(mode === 'before' ? text + anchor : text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.open.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.open.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
