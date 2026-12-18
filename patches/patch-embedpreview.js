// Podgląd embeda na żywo w edytorze (Nowy embed / Edycja): pokazuje kolor, tytuł, opis, autora, stopkę, obraz, miniaturę i pola.
// Użycie (wgraj embedpreview.js obok index.js):  node patch-embedpreview.js && docker compose up -d --build
// Zmienia panelpro.js (edytor embeda). Kopia: panelpro.js.ebp.bak. Dane i db.json bez zmian.
// Ważne: panel ma CSP bez JavaScriptu, więc podgląd odświeża się po kliknięciu „Podgląd” (bez zapisu) albo po zapisaniu – nie przy każdym znaku.
const fs = require('node:fs');
const EDITS = [
 {
  "required": true,
  "label": "podgląd w edytorze",
  "marker": "require('./embedpreview').card(",
  "anchor": "      `<form class=\"card\" method=\"post\" action=\"/embeds/save\">${csrf}${rec ? `<input type=\"hidden\" name=\"id\" value=\"${esc(rec.id)}\">` : ''}\n        <h2>${rec ? `Edycja: ${esc(rec.name)}` : 'Nowy embed'}</h2>",
  "text": "      `<div class=\"eb\"><div class=\"eb-form\"><form class=\"card\" method=\"post\" action=\"/embeds/save\">${csrf}${rec ? `<input type=\"hidden\" name=\"id\" value=\"${esc(rec.id)}\">` : ''}\n        <h2>${rec ? `Edycja: ${esc(rec.name)}` : 'Nowy embed'}</h2>"
 },
 {
  "required": true,
  "label": "zamknięcie formularza i podgląd",
  "marker": "require('./embedpreview').card(previewData)",
  "anchor": "</form>${sentBlock}`",
  "text": "</form>${sentBlock}</div>${require('./embedpreview').card(previewData)}</div>`"
 },
 {
  "required": true,
  "label": "dane do podglądu",
  "marker": "const previewData = ",
  "anchor": "  async function renderForm(session, flash, rec) {\n    const csrf = csrfOf(session);",
  "text": "  async function renderForm(session, flash, rec, previewOverride) {\n    const csrf = csrfOf(session);\n    const previewData = previewOverride ?? {\n      title: rec?.data?.title ?? '', description: rec?.data?.description ?? '', color: rec ? hex(rec.data.color) : '#5865f2',\n      url: rec?.data?.url ?? '', author: rec?.data?.author ?? '', footer: rec?.data?.footer ?? '',\n      imageUrl: rec?.data?.imageUrl ?? '', thumbnailUrl: rec?.data?.thumbnailUrl ?? '',\n      fields: (rec?.data?.fields ?? []).map((f) => ({ name: f.name, value: f.value, inline: f.inline })),\n    };"
 },
 {
  "required": true,
  "label": "trasa podglądu (odświeżenie bez zapisu)",
  "marker": "if (path === '/embeds/preview') {",
  "anchor": "  async function get(path, url, session, flash) {\n    if (path === '/embeds') return renderList(session, flash, url);",
  "text": "  async function get(path, url, session, flash) {\n    if (path === '/embeds') return renderList(session, flash, url);\n    if (path === '/embeds/preview') {\n      const q = url.searchParams;\n      const previewData = {\n        title: q.get('title') ?? '', description: q.get('description') ?? '', color: /^#[0-9a-f]{6}$/i.test(q.get('color') ?? '') ? q.get('color') : '#5865f2',\n        url: q.get('url') ?? '', author: q.get('author') ?? '', footer: q.get('footer') ?? '',\n        imageUrl: q.get('imageUrl') ?? '', thumbnailUrl: q.get('thumbnailUrl') ?? '',\n        fields: (q.get('fields') ?? '').split('\\n').map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split('|').map((x) => x.trim()); return { name: p[0] ?? '', value: p.slice(1).join(' | '), inline: /inline$/i.test(p[p.length - 1] ?? '') }; }),\n      };\n      return renderForm(session, flash, null, previewData);\n    }"
 },
 {
  "required": true,
  "label": "przycisk odświeżenia podglądu",
  "marker": "formaction=\"/embeds/preview\"",
  "anchor": "        <div style=\"margin-top:20px\"><button>${rec ? 'Zapisz zmiany' : 'Zapisz embed'}</button> <a href=\"/embeds\">← wróć do listy</a></div>",
  "text": "        <div style=\"margin-top:20px\"><button>${rec ? 'Zapisz zmiany' : 'Zapisz embed'}</button> <button type=\"submit\" formmethod=\"get\" formaction=\"/embeds/preview\" formtarget=\"_self\">👁️ Odśwież podgląd</button> <a href=\"/embeds\">← wróć do listy</a></div>"
 }
];
if (!fs.existsSync('embedpreview.js')) {
  console.error('❌ Brak pliku embedpreview.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const raw = fs.readFileSync('panelpro.js', 'utf8');
const crlf = raw.includes('\r\n');
let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
let done = 0;
for (const { marker, anchor, text, label } of EDITS) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ panelpro.js: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono. Wklej mi aktualny panelpro.js.`);
    process.exit(1);
  }
  src = src.split(anchor).join(text);
  done++;
}
if (!done) { console.log('- panelpro.js: już załatany, pomijam'); }
else {
  fs.copyFileSync('panelpro.js', 'panelpro.js.ebp.bak');
  fs.writeFileSync('panelpro.js', crlf ? src.replace(/\n/g, '\r\n') : src);
  console.log(`✅ panelpro.js załatany (kroków: ${done}, kopia: panelpro.js.ebp.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
