// Wygląd panelu (wersja 3): STAŁA lista kategorii po lewej (bez chowania, wysuwania i przyklejania), pasek górny z okruszkami, spójne karty/formularze/tabele.
// Zachowuje poprawki z wersji 2: karty „Motywy sezonowe” na stronie Wygląd, wyłączenie starego uitheme.js i zdublowanego linku w nagłówku.
// Użycie (wgraj NOWY proui.js, nadpisując stary):  node patch-proui.js && docker compose up -d --build
// Zmienia panelpro.js (menu) i web.js. Kopie: *.ui.bak (jeśli już istnieją – zostają). Dane i db.json bez zmian.
const fs = require('node:fs');
const PLAN = {
 "panelpro.js": [
  {
   "required": true,
   "marker": "require('./proui').apply(",
   "anchor": "return require('./xmas').inject(decorateBase(html, session));",
   "text": "let out = decorateBase(html, session);\n  try {\n    // nowy układ: stała lista kategorii po lewej, pasek górny, spójne style (proui.js); w razie błędu zostaje stare menu\n    const admin = session?.role === 'admin';\n    out = require('./proui').apply(out, session, { groups: groups(admin), settings: session ? settingsGroup(admin, session) : null });\n  } catch (err) {\n    console.warn('proui: błąd układu, zostaje stare menu:', err.message);\n  }\n  return require('./xmas').inject(out);"
  }
 ],
 "web.js": [
  {
   "required": false,
   "label": "podświetlanie aktywnej strony w menu",
   "marker": "require('./proui').run(",
   "anchor": "await handle(req, res);",
   "text": "await require('./proui').run(req.url, () => handle(req, res)); // zapamiętuje ścieżkę do podświetlania aktywnej strony w menu"
  },
  {
   "required": false,
   "label": "wyłączenie starego uitheme (kolidował z nowym wyglądem)",
   "marker": "!body.includes('id=\"ui-pro\"') && !body.includes('id=\"proui\"')",
   "anchor": "!body.includes('id=\"ui-pro\"')",
   "text": "!body.includes('id=\"ui-pro\"') && !body.includes('id=\"proui\"')"
  },
  {
   "required": false,
   "label": "wyłączenie starego linku w nagłówku (nowy układ ma własny)",
   "marker": "!body.includes('brand-link') && !body.includes('id=\"proui\"')",
   "anchor": "!body.includes('brand-link')) {",
   "text": "!body.includes('brand-link') && !body.includes('id=\"proui\"')) {"
  },
  {
   "required": false,
   "label": "kotwica „Motywy sezonowe” na stronie Wygląd",
   "marker": "id=\"sezonowe\"",
   "anchor": "() => pp.customizeExtra(session) + '</main></body></html>'",
   "text": "() => pp.customizeExtra(session).replace('action=\"/customize/xmas\"', 'id=\"sezonowe\" action=\"/customize/xmas\"') + '</main></body></html>'"
  }
 ]
};
if (!fs.existsSync('proui.js') || !fs.readFileSync('proui.js', 'utf8').includes('PROUI_V3')) {
  console.error('❌ Brak NOWEGO proui.js (wersja 3) w tym folderze – wrzuć go obok index.js, nadpisując stary, i uruchom ponownie.');
  process.exit(1);
}
const results = [];
for (const [file, edits] of Object.entries(PLAN)) {
  if (!fs.existsSync(file)) { console.error(`❌ Brak pliku ${file}.`); process.exit(1); }
  const raw = fs.readFileSync(file, 'utf8');
  const crlf = raw.includes('\r\n');
  let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
  let done = 0;
  for (const { marker, anchor, text, required, label } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      if (!required) { console.warn(`⚠️ ${file}: pominąłem „${label}” (nie znalazłem fragmentu) – reszta działa.`); continue; }
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi aktualny ${file}.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  results.push([file, crlf ? src.replace(/\n/g, '\r\n') : src, done]);
}
for (const [file, src, done] of results) {
  if (!fs.existsSync(`${file}.ui.bak`)) fs.copyFileSync(file, `${file}.ui.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done})`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
console.log('Cofnięcie: cp panelpro.js.ui.bak panelpro.js && cp web.js.ui.bak web.js (potem restart).');
