// Nowa kategoria „Skrzynki” w panelu: przegląd, ustawienia i embed w osobnych, estetycznych podstronach.
// Użycie (po wgraniu crates.js obok index.js):  node patch-crates.js && docker compose up -d --build
// Wersja 2: menu w panelpro.js jest podmieniane odporniej (działa niezależnie od tego, jakie pozycje miało dotąd menu Skrzynki).
// Stare adresy działają dalej (strona główna „/” przekierowuje na /crates). Kopie: *.crates.bak
const fs = require('node:fs');

const GROUP = "{ label: '🎁 Skrzynki', links: [['/crates', 'Przegląd'], ['/crates/settings', 'Ustawienia skrzynek'], ['/crates/embed', 'Embed i wysyłka'], ['/winners', 'Do wysłania'], ['/winners/sent', 'Wysłane skrzynki'], ['/users', 'Gracze']] }";
const WEB_EDITS = [
 {
  "marker": "require('./crates').web(",
  "anchor": "const md = require('./modpanel').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "const md = require('./modpanel').web({ page, esc, options, fmtDate, ctx, gid });\n  const crt = require('./crates').web({ page, esc, options, fmtDate, ctx, gid });"
 },
 {
  "marker": "crt.get(path, url, session, cFlash)",
  "anchor": "if (method === 'GET' && path === '/dashboard') {",
  "text": "if (method === 'GET' && path === '/') return redirect(res, `/crates${url.search}`); // dawna strona „Ustawienia skrzynek” → nowa kategoria\n    if (method === 'GET' && (path === '/crates' || path.startsWith('/crates/'))) {\n      const cFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      const html = await crt.get(path, url, session, cFlash);\n      return send(res, html ? 200 : 404, html ?? page('404', '<div class=\"card\">Nie znaleziono strony.</div>', { session }));\n    }\n    if (method === 'GET' && path === '/dashboard') {"
 },
 {
  "marker": "crt.post(path, form, session)",
  "anchor": "if (path === '/customize/xmas') {",
  "text": "if (path.startsWith('/crates/')) {\n      const r = await crt.post(path, form, session);\n      if (r) return redirect(res, `${r.to}?${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);\n    }\n    if (path === '/customize/xmas') {"
 }
];

if (!fs.existsSync('crates.js')) {
  console.error('❌ Brak pliku crates.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}

const read = (file) => {
  const raw = fs.readFileSync(file, 'utf8');
  const crlf = raw.includes('\r\n');
  return { src: crlf ? raw.replace(/\r\n/g, '\n') : raw, crlf, raw };
};
const results = [];

// ---- web.js: kotwice tekstowe ----
{
  const f = read('web.js');
  let src = f.src;
  let done = 0;
  for (const { marker, anchor, text } of WEB_EDITS) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      console.error(`❌ web.js: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (done) results.push(['web.js', f.crlf ? src.replace(/\n/g, '\r\n') : src, done]);
  else console.log('- web.js: już załatany, pomijam');
}

// ---- panelpro.js: podmiana całej grupy menu „Skrzynki” (regex), z awaryjnym dopisaniem ----
{
  const f = read('panelpro.js');
  let src = f.src;
  if (src.includes("['/crates', 'Przegląd']")) {
    console.log('- panelpro.js: już załatany, pomijam');
  } else {
    const re = /\{\s*label:\s*'[^']*Skrzynki'\s*,\s*links:\s*\[(?:\s*\[[^\[\]]*\]\s*,?)*\s*\]\s*\}/g;
    const found = src.match(re) ?? [];
    if (found.length === 1) {
      src = src.replace(re, () => GROUP);
    } else if (found.length === 0) {
      const anchor = 'const g = [';
      if (src.split(anchor).length !== 2) {
        console.error('❌ panelpro.js: nie znalazłem grupy menu „Skrzynki” ani listy `const g = [`. Wklej mi funkcję groups() z panelpro.js. Nic nie zmieniono.');
        process.exit(1);
      }
      console.warn('⚠️ panelpro.js: nie było grupy „Skrzynki” – dopisuję nową na początku menu.');
      src = src.replace(anchor, () => `${anchor}\n    ${GROUP},`);
    } else {
      console.error(`❌ panelpro.js: znalazłem ${found.length} grupy „Skrzynki” – nie wiem, którą zamienić. Nic nie zmieniono.`);
      process.exit(1);
    }
    results.push(['panelpro.js', f.crlf ? src.replace(/\n/g, '\r\n') : src, 1]);
  }
}

for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.crates.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.crates.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
