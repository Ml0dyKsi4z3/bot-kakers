// Serverkit: logi serwerowe + system leveli + powitania/autorole/role z przycisków + komendy ogólne.
// Użycie (po wgraniu plików modułów obok index.js):  node patch-serverkit.js && docker compose up -d --build
// Wymaga wcześniejszych łatek: panelpro, winners, dashboard i moderacja. Kopie: *.kit.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "GatewayIntentBits.GuildVoiceStates",
  "anchor": "const client = new Client({ intents });",
  "text": "// Serverkit (logi, levele, powitania): dodatkowe intenty. Uprzywilejowany jest tylko „Server Members” (włączony już dla Invite Trackera).\nintents.push(GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildModeration);\nconst client = new Client({ intents: [...new Set(intents)], partials: [djs.Partials.Message] });",
  "mode": "replace"
 },
 {
  "marker": "Nie udało się dołączyć komend modułu",
  "anchor": "client.once(Events.ClientReady, async (c) => {",
  "text": "// komendy z modułów (moderacja, levele, funkcje podstawowe) – jedna rejestracja razem z resztą,\n// dzięki temu bot nie przekracza dziennego limitu tworzenia komend przy każdym restarcie\nfor (const mk of [() => require('./moderation').buildCommands(), () => require('./serverkit').commands()]) {\n  try {\n    commands.push(...mk());\n  } catch (err) {\n    console.warn('Nie udało się dołączyć komend modułu:', err.message);\n  }\n}\n\nclient.once(Events.ClientReady, async (c) => {",
  "mode": "replace"
 },
 {
  "marker": "require('./serverkit').start(",
  "anchor": "require('./moderation').start({ client, guildId });",
  "text": "\n  require('./serverkit').start({ client, guildId });",
  "mode": "after"
 }
] },
  { file: 'moderation.js', edits: [
 {
  "marker": "DAY, MAX_TIMEOUT, buildCommands,",
  "anchor": "  start, cfg, data, META, DEFAULTS, CMD_PERMS, CMD_DESC, DAY, MAX_TIMEOUT,",
  "text": "  start, cfg, data, META, DEFAULTS, CMD_PERMS, CMD_DESC, DAY, MAX_TIMEOUT, buildCommands,",
  "mode": "replace"
 }
] },
  { file: 'web.js', edits: [
 {
  "marker": "require('./kitpanel').web(",
  "anchor": "const md = require('./modpanel').web({ page, esc, options, fmtDate, ctx, gid });",
  "text": "\n  const kit = require('./kitpanel').web({ page, esc, options, fmtDate, ctx, gid });",
  "mode": "after"
 },
 {
  "marker": "kit.get(path, url, session, kFlash)",
  "anchor": "if (method === 'GET' && path === '/dashboard') {",
  "text": "if (method === 'GET' && (path === '/logs' || path === '/levels' || path.startsWith('/levels/') || path === '/basics' || path === '/basics/panel')) {\n      const kFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      const r = await kit.get(path, url, session, kFlash);\n      if (r && r.csv) return send(res, 200, r.csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename=\"${r.filename}\"` });\n      return send(res, r ? 200 : 404, r ?? page('404', '<div class=\"card\">Nie znaleziono strony.</div>', { session }));\n    }\n    ",
  "mode": "before"
 },
 {
  "marker": "kit.post(path, form, session)",
  "anchor": "if (path === '/customize/xmas') {",
  "text": "if (path.startsWith('/logs/') || path.startsWith('/levels/') || path.startsWith('/basics/')) {\n      const r = await kit.post(path, form, session);\n      if (r) {\n        const sep = r.to.includes('?') ? '&' : '?';\n        return redirect(res, `${r.to}${sep}${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);\n      }\n    }\n    ",
  "mode": "before"
 }
] },
  { file: 'panelpro.js', edits: [
 {
  "marker": "label: '📊 Serwer'",
  "anchor": "{ label: '🧩 Embedy',",
  "text": "{ label: '📊 Serwer', links: [['/levels', 'Poziomy (levele)'], ['/levels/users', 'Gracze i XP'], ['/levels/settings', 'Ustawienia leveli'], ['/logs', 'Logi serwerowe'], ['/basics', 'Powitania i role']] },\n    { label: '🧩 Embedy',",
  "mode": "replace"
 }
] },
];
const NEEDED = ['serverkit.js', 'serverlogs.js', 'levels.js', 'basics.js', 'kitpanel.js', 'cmdreg.js'];
const missing = NEEDED.filter((f) => !fs.existsSync(f));
if (missing.length) {
  console.error(`❌ Brak plików obok index.js: ${missing.join(', ')}`);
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
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.kit.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.kit.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
