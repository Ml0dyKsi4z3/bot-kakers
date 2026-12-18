// dclogin: logowanie przez Discord (OAuth2)
const fs=require('node:fs');
const EDITS=[
 {
  "marker": "if (path === '/auth/discord')",
  "anchor": "    if (path === '/login') {",
  "text": "    if (path === '/auth/discord') {\n      const dc = require('./dclogin');\n      if (!dc.enabled()) return send(res, 501, 'Logowanie przez Discord nie jest skonfigurowane.', { 'Content-Type': 'text/plain' });\n      const state = crypto.randomBytes(16).toString('hex');\n      return redirect(res, dc.authUrl(state));\n    }\n    if (path === '/auth/discord/callback') {\n      const dc = require('./dclogin');\n      if (!dc.enabled()) return send(res, 501, 'Logowanie przez Discord nie jest skonfigurowane.', { 'Content-Type': 'text/plain' });\n      const code = url.searchParams.get('code');\n      if (!code) return send(res, 400, 'Brak kodu od Discorda.', { 'Content-Type': 'text/plain' });\n      const u = await dc.exchange(code).catch(() => null);\n      if (!u) return send(res, 401, 'Nie udało się zalogować przez Discord.', { 'Content-Type': 'text/plain' });\n      const accounts = require('./accounts');\n      let acct = accounts.verifyByDiscordId ? accounts.verifyByDiscordId(gid, u.id) : null;\n      if (!acct) {\n        const name = `dc_${u.id}`;\n        accounts.create(gid, name, crypto.randomBytes(24).toString('hex'), 'mod');\n        acct = accounts.verify(gid, name, crypto.randomBytes(24).toString('hex'));\n      }\n      const sid = crypto.randomBytes(32).toString('hex');\n      sessions.set(sid, { csrf: crypto.randomBytes(24).toString('hex'), expires: Date.now() + SESSION_TTL_MS, user: acct.name, role: acct.role });\n      console.log(`[panel] zalogowano przez Discord: ${u.username} (${u.id})`);\n      return redirect(res, '/', { 'Set-Cookie': cookie(sid, SESSION_TTL_MS / 1000) });\n    }\n    if (path === '/login') {"
 }
];
const file='web.js';const bak=file+'.dclogin.bak';
const raw=fs.readFileSync(file,'utf8');const crlf=raw.includes('\r\n');let s=crlf?raw.replace(/\r\n/g,'\n'):raw;let done=0;
for(const e of EDITS){if(s.includes(e.marker))continue;if(s.split(e.anchor).length!==2){console.error('Nie znalazłem fragmentu w '+file+': '+e.anchor.slice(0,60));process.exit(1);}s=s.split(e.anchor).join(e.text);done++;}
if(!done)console.log('- już załatane, pomijam');else{fs.copyFileSync(file,bak);fs.writeFileSync(file,crlf?s.replace(/\n/g,'\r\n'):s);console.log('✅ '+file+' załatany (kroków: '+done+', kopia: '+bak+')');}
console.log('Gotowe. Restart: docker compose up -d --build');
