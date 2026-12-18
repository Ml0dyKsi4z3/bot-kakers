// patch-dm.js: instaluje skrzynkę wiadomości prywatnych (DM) w panelu — na TYM serwerze, w folderze bota.
// Użycie:  cd /home/container  &&  node patch-dm.js  &&  docker compose up -d --build   (Pterodactyl: Restart)
// Wymaga wgranych obok: dminbox.js, dashboard.js, web.js, index.js, panelpro.js. Kopie zapasowe: *.dm.bak
const fs = require('node:fs');

const TEXT = {
  "webRequire": "\n  const dm = require('./dminbox').web({ page, esc, fmtDate, gid });",
  "webGet": "    if (method === 'GET' && path === '/dm') {\n      const dmFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      return send(res, 200, dm.get(session, dmFlash, url)); // skrzynka wiadomości prywatnych + pisanie jako bot\n    }\n",
  "webPost": "    if (path === '/dm/send') {\n      const r = await dm.post(form, session); // wyślij DM jako bot / oznacz przeczytane / usuń rozmowę\n      return back(res, r.to, r.ok, r.msg, r.query);\n    }\n",
  "webNav": "<a href=\"/dm\">💬 DM</a>",
  "webNavFull": "<a href=\"/invites\">Zaproszenia</a><a href=\"/dm\">💬 DM</a>$",
  "idxRequire": "const dminbox = require('./dminbox');\n",
  "idxIntent": "// Skrzynka DM w panelu (dminbox.js): potrzebne wiadomości prywatne i ich treść (Message Content Intent).\nintents.push(GatewayIntentBits.DirectMessages);\n",
  "idxPartials": "partials: [djs.Partials.Message, djs.Partials.Channel] });",
  "idxStart": "  dminbox.start({ client, guildId });\n",
  "ppMenu": "    { label: '💬 DM', links: [['/dm', 'Wiadomości prywatne']] },\n",
  "dashData": "\n    // wiadomości prywatne (DM) – skrzynka panelu\n    const dms = Object.values(g.dms?.users ?? {})\n      .map((c) => ({ id: c.id, username: c.username ?? c.id, unread: c.unread ?? 0, lastAt: c.lastAt ?? 0, last: Array.isArray(c.messages) && c.messages.length ? c.messages[c.messages.length - 1] : null }))\n      .sort((a, b) => b.lastAt - a.lastAt);\n\n",
  "dashReturn": "cards, dms, days, series, alerts, now };",
  "dashQuick": "      ['/dm', `💬 DM${d.dms.reduce((n, c) => n + c.unread, 0) ? ` (${d.dms.reduce((n, c) => n + c.unread, 0)} nowe)` : ''}`],\n",
  "dashCard": "<section class=\"card\"><h2>💬 Wiadomości prywatne (DM)</h2>\n          ${d.dms.length\n            ? `<div class=\"stats\"><div class=\"stat\"><b>${d.dms.length}</b><span>rozmów</span></div><div class=\"stat\"><b>${d.dms.reduce((n, c) => n + c.unread, 0)}</b><span>nieprzeczytanych</span></div></div>\n          <table class=\"mini\"><tbody>${d.dms.slice(0, 5).map((c) => `<tr><td><b><a href=\"/dm?user=${encodeURIComponent(c.id)}\">${esc(c.username)}</a></b>${c.unread ? ` <span style=\"display:inline-block;min-width:20px;padding:1px 6px;border-radius:99px;font-size:11px;font-weight:700;color:#fff;background:var(--err)\">${c.unread}</span>` : ''}</td><td class=\"muted\">${esc(String(c.last?.text ?? '').replace(/\\s+/g, ' ').slice(0, 46))}</td><td class=\"muted\">${c.lastAt ? esc(fmtDate(c.lastAt)) : ''}</td></tr>`).join('')}</tbody></table>`\n            : '<p class=\"muted\">Nikt jeszcze nie napisał botowi na priv – wiadomości pojawią się tutaj same.</p>'}\n          <div class=\"actions\"><a href=\"/dm\"><button type=\"button\" class=\"small\">Otwórz skrzynkę DM</button></a></div>\n          <p class=\"muted\">W skrzynce wybierzesz rozmowę, przeczytasz treść i odpowiesz z konta bota.</p></section>\n\n        "
};

const PLAN = [
  { file: 'web.js', edits: [
    { marker: "require('./dminbox').web(", anchor: "const wn = require('./winners').web({ page, esc, options, fmtDate, ctx, gid });", text: TEXT.webRequire, mode: 'after' },
    { marker: 'dm.get(session, dmFlash, url)', anchor: "if (method === 'GET' && path === '/vanity') {", text: TEXT.webGet, mode: 'before' },
    { marker: 'dm.post(form, session)', anchor: "if (path.startsWith('/inviteguard/')) {", text: TEXT.webPost, mode: 'before' },
    { marker: '<a href="/dm">💬 DM</a>', anchor: '<a href="/invites">Zaproszenia</a>$', text: TEXT.webNavFull, mode: 'replace' },
  ] },
  { file: 'index.js', edits: [
    { marker: "require('./dminbox');", anchor: "const giveaways = require('./giveaways');", text: TEXT.idxRequire, mode: 'after' },
    { marker: 'GatewayIntentBits.DirectMessages', anchor: "if (process.env.PREFIX_COMMANDS !== '0') intents.push(GatewayIntentBits.MessageContent);", text: TEXT.idxIntent, mode: 'after' },
    { marker: 'djs.Partials.Channel', anchor: 'partials: [djs.Partials.Message] });', text: TEXT.idxPartials, mode: 'replace' },
    { marker: 'dminbox.start({ client, guildId });', anchor: 'giveaways.start({ client, guildId });', text: TEXT.idxStart, mode: 'after' },
  ] },
  { file: 'panelpro.js', edits: [
    { marker: '💬 DM', anchor: "{ label: '🃏 Karta użytkownika', links: [['/card', 'Osoby, które zapraszały'], ['/card/user', 'Karta użytkownika']] },", text: TEXT.ppMenu, mode: 'after' },
  ] },
  { file: 'dashboard.js', edits: [
    { marker: 'const dms = Object.values(g.dms?.users ?? {})', anchor: 'const members = Object.values(inv.members ?? {});', text: TEXT.dashData, mode: 'after' },
    { marker: 'cards, dms, days', anchor: 'cards, days, series, alerts, now };', text: TEXT.dashReturn, mode: 'replace' },
    { marker: 'nowe)', anchor: "['/invites', '📨 Zaproszenia'],", text: TEXT.dashQuick, mode: 'before' },
    { marker: 'Wiadomości prywatne (DM)</h2>', anchor: '<section class="card"><h2>🎉 Giveaway</h2>', text: TEXT.dashCard, mode: 'before' },
  ] },
];

const NEEDED = ['dminbox.js', 'dashboard.js', 'web.js', 'index.js', 'panelpro.js'];
const missing = NEEDED.filter((f) => !fs.existsSync(f));
if (missing.length) {
  console.error('❌ Brakuje plików w TYM folderze: ' + missing.join(', '));
  console.error('   Wgraj je tutaj (obok index.js) i uruchom ponownie. Folder: ' + __dirname);
  process.exit(1);
}

const LF = String.fromCharCode(10);
const CRLF = String.fromCharCode(13, 10);
const results = [];
for (const { file, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  const crlf = src.indexOf(CRLF) >= 0;
  if (crlf) src = src.split(CRLF).join(LF);
  let done = 0;
  let skipped = 0;
  for (const { marker, anchor, text, mode } of edits) {
    if (src.includes(marker)) { skipped++; continue; }
    if (src.split(anchor).length !== 2) {
      console.error('❌ ' + file + ': nie znalazłem DOKŁADNIE jednego fragmentu:');
      console.error('   ' + anchor.slice(0, 110));
      console.error('   Nic nie zmieniono w tym pliku. Folder: ' + __dirname);
      process.exit(1);
    }
    src = src.split(anchor).join(mode === 'after' ? anchor + text : mode === 'before' ? text + anchor : text);
    done++;
  }
  if (!done) { console.log('- ' + file + ': już załatany, pomijam'); continue; }
  if (crlf) src = src.split(LF).join(CRLF);
  results.push([file, src, done, skipped]);
}
for (const [file, src, done, skipped] of results) {
  fs.copyFileSync(file, file + '.dm.bak');
  fs.writeFileSync(file, src);
  console.log('✅ ' + file + ' załatany (kroków: ' + done + ', pominięto: ' + skipped + ', kopia: ' + file + '.dm.bak)');
}
console.log(LF + 'Gotowe. Teraz: node dm-check.js  →  potem restart bota (docker compose up -d --build / Pterodactyl: Restart) i Ctrl+F5.');
