// Poprawki giveaways.js: (1) naprawa „ZAKOŃCZONY” na nowym embedzie, (2) zaznaczanie i masowe usuwanie giveaway.
// Użycie (w folderze z botem):  node patch-giveaway-fix.js && docker compose up -d --build
// Można uruchamiać wielokrotnie – zrobione kroki są pomijane. Kopia: giveaways.js.fix.bak
const fs = require('node:fs');
const FILE = 'giveaways.js';
const steps = [
 {
  "marker": "gw.status !== 'scheduled'; //",
  "anchor": "const ended = gw.status !== 'running';",
  "text": "const ended = gw.status !== 'running' && gw.status !== 'scheduled'; // nowy embed (jeszcze „scheduled”) nie jest zakończony",
  "mode": "replace"
 },
 {
  "marker": "po restarcie odśwież embedy",
  "anchor": "const all = Object.values(gws());",
  "text": "\n  // po restarcie odśwież embedy trwających giveaway (naprawia te wysłane z błędem „ZAKOŃCZONY”)\n  (async () => {\n    for (const g of all.filter((x) => x.status === 'running' && x.messageId)) {\n      await refresh(g).catch(() => {});\n      await sleep(1500);\n    }\n  })();",
  "mode": "after"
 },
 {
  "marker": "async function bulkDelete(",
  "anchor": "function remove(id) {",
  "text": "/** Usuwa wiele giveaway naraz. Trwające i zaplanowane są najpierw anulowane; niewysłane kody wracają do puli. */\nasync function bulkDelete(ids) {\n  let n = 0;\n  for (const id of ids) {\n    const gw = gws()[id];\n    if (!gw) continue;\n    if (gw.status === 'running' || gw.status === 'scheduled') await cancel(id);\n    for (const r of gw.result ?? []) {\n      const c = r.codeId ? cards().find((x) => x.id === r.codeId) : null;\n      if (c && c.status === 'assigned') {\n        c.status = 'available';\n        c.userId = null;\n        c.giveawayId = null;\n      }\n    }\n    delete gws()[id];\n    n++;\n  }\n  db.save();\n  return n;\n}\n\n",
  "mode": "before"
 },
 {
  "marker": "selectAll = false",
  "anchor": "async function renderGiveaways(session, flash) {",
  "text": "async function renderGiveaways(session, flash, selectAll = false) {",
  "mode": "replace"
 },
 {
  "marker": "searchParams.get('all') === '1'",
  "anchor": "if (path === '/giveaways') return renderGiveaways(session, flash);",
  "text": "if (path === '/giveaways') return renderGiveaways(session, flash, url.searchParams.get('all') === '1');",
  "mode": "replace"
 },
 {
  "marker": "id=\"bulkform\"",
  "anchor": "<div class=\"scroll\"><table><thead><tr><th>Giveaway</th><th>Status</th><th>Termin</th>",
  "text": "<form id=\"bulkform\" method=\"post\" action=\"/giveaways/bulk\">${csrf}\n          <div class=\"actions\" style=\"margin:8px 0 12px\">\n            <a href=\"/giveaways?all=1\"><button type=\"button\" class=\"small\">Zaznacz wszystko</button></a>\n            <a href=\"/giveaways\"><button type=\"button\" class=\"small\">Odznacz</button></a>\n            <button class=\"small danger\" name=\"op\" value=\"delete_selected\">Usuń zaznaczone</button>\n            <button class=\"small\" name=\"op\" value=\"cancel_selected\">Anuluj zaznaczone</button>\n            <button class=\"small danger\" name=\"op\" value=\"delete_ended\">Usuń wszystkie zakończone</button>\n            <button class=\"small danger\" name=\"op\" value=\"delete_all\">Usuń WSZYSTKIE</button>\n            <label class=\"check\" style=\"margin:0\"><input type=\"checkbox\" name=\"confirm\" value=\"1\"> Potwierdzam (wymagane przy usuwaniu)</label>\n          </div>\n        </form>\n        <div class=\"scroll\"><table><thead><tr><th></th><th>Giveaway</th><th>Status</th><th>Termin</th>",
  "mode": "replace"
 },
 {
  "marker": "form=\"bulkform\"",
  "anchor": "return `<tr><td><b>${esc(g.embed.title)}</b><div><code>${esc(g.id)}</code></div></td>",
  "text": "return `<tr><td><input type=\"checkbox\" form=\"bulkform\" name=\"ids\" value=\"${esc(g.id)}\"${selectAll ? ' checked' : ''}></td><td><b>${esc(g.embed.title)}</b><div><code>${esc(g.id)}</code></div></td>",
  "mode": "replace"
 },
 {
  "marker": "colspan=\"7\" class=\"muted\">Brak giveaway",
  "anchor": "<td colspan=\"6\" class=\"muted\">Brak giveaway.",
  "text": "<td colspan=\"7\" class=\"muted\">Brak giveaway.",
  "mode": "replace"
 },
 {
  "marker": "case '/giveaways/bulk'",
  "anchor": "case '/giveaways/launch':",
  "text": "case '/giveaways/bulk': {\n        const op = str('op');\n        if (op !== 'cancel_selected' && form.get('confirm') !== '1') return bad('Zaznacz „Potwierdzam”, żeby usunąć.');\n        const all = Object.values(gws());\n        let targets;\n        if (op === 'delete_all') targets = all;\n        else if (op === 'delete_ended') targets = all.filter((g) => g.status !== 'running' && g.status !== 'scheduled');\n        else if (op === 'delete_selected' || op === 'cancel_selected') {\n          const ids = new Set(form.getAll('ids'));\n          targets = all.filter((g) => ids.has(g.id));\n          if (!targets.length) return bad('Nic nie zaznaczono.');\n        } else return bad('Nieznana akcja.');\n        if (op === 'cancel_selected') {\n          let n = 0;\n          for (const g of targets) if (await cancel(g.id)) n++;\n          return ok(`Anulowano: ${n}.`);\n        }\n        const n = await bulkDelete(targets.map((g) => g.id));\n        console.log(`[panel] usunięto giveaway: ${n}`);\n        return ok(`Usunięto giveaway: ${n}.`);\n      }\n      case '/giveaways/launch':",
  "mode": "replace"
 }
];

let src = fs.readFileSync(FILE, 'utf8');
const crlf = src.includes('\r\n');
if (crlf) src = src.replace(/\r\n/g, '\n');
let done = 0;
for (const { marker, anchor, text, mode } of steps) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error('❌ Nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ' + anchor.slice(0, 90) + '\nNic nie zmieniono.');
    process.exit(1);
  }
  src = src.split(anchor).join(mode === 'after' ? anchor + text : mode === 'before' ? text + anchor : text);
  done++;
}
if (!done) {
  console.log('- giveaways.js już zawiera wszystkie poprawki');
  process.exit(0);
}
if (crlf) src = src.replace(/\n/g, '\r\n');
fs.copyFileSync(FILE, FILE + '.fix.bak');
fs.writeFileSync(FILE, src);
console.log(`✅ giveaways.js poprawiony (kroków: ${done}, kopia: giveaways.js.fix.bak). Zrestartuj bota: docker compose up -d --build`);
