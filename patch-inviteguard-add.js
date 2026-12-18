// Ręczne dodawanie osoby, która robiła puste zaproszenia (strona „Ochrona zaproszeń”).
// Użycie (w folderze z botem):  node patch-inviteguard-add.js && docker compose up -d --build
// Wymaga wcześniejszej łatki inviteguard. Kopia: inviteguard.js.add.bak
const fs = require('node:fs');
const FILE = 'inviteguard.js';
const edits = [
 {
  "marker": "<h2>Dodaj osobę ręcznie</h2>",
  "anchor": "<section class=\"card\"><h2>Podejrzani zapraszający</h2>",
  "text": "${admin ? `<section class=\"card\"><h2>Dodaj osobę ręcznie</h2>\n        <p class=\"muted\">Dla kogoś, kto robił puste zaproszenia, a bot tego nie wyłapał (np. przed wgraniem ochrony). Dostaje flagę „próbuje oszukać system”.</p>\n        <form method=\"post\" action=\"/inviteguard/add\">${csrf}\n          <div class=\"grid\">\n            <div><label for=\"au\">ID użytkownika (zapraszającego)</label><input id=\"au\" type=\"text\" name=\"userId\" inputmode=\"numeric\" pattern=\"[0-9]{15,22}\" required></div>\n            <div><label for=\"an\">Ile pustych zaproszeń</label><input id=\"an\" type=\"number\" name=\"count\" min=\"1\" max=\"1000\" value=\"1\" required></div>\n            <div><label for=\"ar\">Powód / notatka (opcjonalnie)</label><input id=\"ar\" type=\"text\" name=\"reason\" maxlength=\"100\"></div>\n          </div>\n          <label class=\"check\"><input type=\"checkbox\" name=\"subtract\" value=\"1\" checked> Odejmij te zaproszenia od liczonych (maks. tyle, ile ma dołączeń)</label>\n          <div style=\"margin-top:16px\"><button>Dodaj i oflaguj</button></div>\n        </form></section>` : ''}\n      <section class=\"card\"><h2>Podejrzani zapraszający</h2>",
  "mode": "replace"
 },
 {
  "marker": "(ręcznie)",
  "anchor": "🚩 <span class=\"muted\">${esc(fmtDate(r.flaggedAt))}</span>",
  "text": "🚩 <span class=\"muted\">${esc(fmtDate(r.flaggedAt))}</span>${r.manual ? ' <span class=\"muted\">(ręcznie)</span>' : ''}${r.reason ? `<div class=\"muted\">${esc(r.reason)}</div>` : ''}",
  "mode": "replace"
 },
 {
  "marker": "path === '/inviteguard/add'",
  "anchor": "if (path === '/inviteguard/clear') {",
  "text": "if (path === '/inviteguard/add') {\n      const id = str('userId');\n      const n = Number(str('count'));\n      const reason = str('reason').slice(0, 100);\n      if (!/^\\d{15,22}$/.test(id)) return bad('Podaj poprawne ID użytkownika Discord.');\n      if (!Number.isInteger(n) || n < 1 || n > 1000) return bad('Liczba pustych zaproszeń: 1–1000.');\n      const st = (db.guild(gid).invites ??= { inviters: {}, members: {} });\n      st.inviters ??= {};\n      let r = st.inviters[id];\n      if (!r) {\n        const name = await ctx.resolveUsername(id).catch(() => null);\n        r = st.inviters[id] = { username: name, joins: 0, left: 0, bonus: 0, fake: 0, flagged: false, flaggedAt: null };\n      }\n      let removed = 0;\n      if (form.get('subtract') === '1') {\n        removed = Math.min(n, Math.max(0, r.joins ?? 0));\n        r.joins = (r.joins ?? 0) - removed;\n      }\n      Object.assign(r, { fake: (r.fake ?? 0) + n, flagged: true, flaggedAt: Date.now(), manual: true, reason: reason || null });\n      db.save();\n      console.log(`[panel] ${session.user} ręcznie oflagował ${r.username ?? id} (+${n} pustych, odjęto ${removed})`);\n      return ok(`Dodano: ${r.username ?? id} (+${n} pustych${removed ? `, odjęto ${removed} liczonych zaproszeń` : ''}).`);\n    }\n    ",
  "mode": "before"
 },
 {
  "marker": "fake: 0, manual: false",
  "anchor": "Object.assign(r, { flagged: false, flaggedAt: null, fake: 0 });",
  "text": "Object.assign(r, { flagged: false, flaggedAt: null, fake: 0, manual: false, reason: null });",
  "mode": "replace"
 }
];
let src = fs.readFileSync(FILE, 'utf8');
const crlf = src.includes('\r\n');
if (crlf) src = src.replace(/\r\n/g, '\n');
let done = 0;
for (const { marker, anchor, text, mode } of edits) {
  if (src.includes(marker)) continue;
  if (src.split(anchor).length !== 2) {
    console.error(`❌ Nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
    process.exit(1);
  }
  src = src.split(anchor).join(mode === 'before' ? text + anchor : text);
  done++;
}
if (!done) { console.log('- inviteguard.js już załatany, pomijam'); process.exit(0); }
if (crlf) src = src.replace(/\n/g, '\r\n');
fs.copyFileSync(FILE, FILE + '.add.bak');
fs.writeFileSync(FILE, src);
console.log(`✅ inviteguard.js załatany (kroków: ${done}, kopia: ${FILE}.add.bak). Zrestartuj bota: docker compose up -d --build`);
