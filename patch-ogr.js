// ogr: panel OGR ze statystykami
const fs=require('node:fs');
const EDITS=[
 {
  "marker": "require('./ogr').web(",
  "anchor": "  const vn = require('./vanity').web({ page, esc, fmtDate, gid });",
  "text": "  const vn = require('./vanity').web({ page, esc, fmtDate, gid });\n  const ogr = require('./ogr').web({ page, esc, fmtDate, gid });"
 },
 {
  "marker": "if (path === '/ogr')",
  "anchor": "    if (method === 'GET' && path === '/vanity') {",
  "text": "    if (method === 'GET' && path === '/ogr') {\n      const ogrFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;\n      const r = await ogr.get(path, url, session, ogrFlash);\n      return send(res, r ? 200 : 404, r ?? page('404', '<div class=\"card\">Nie znaleziono strony.</div>', { session }));\n    }\n    if (method === 'GET' && path === '/vanity') {"
 }
];
const file='web.js';const bak=file+'.ogr.bak';
const raw=fs.readFileSync(file,'utf8');const crlf=raw.includes('\r\n');let s=crlf?raw.replace(/\r\n/g,'\n'):raw;let done=0;
for(const e of EDITS){if(s.includes(e.marker))continue;if(s.split(e.anchor).length!==2){console.error('Nie znalazłem fragmentu w '+file+': '+e.anchor.slice(0,60));process.exit(1);}s=s.split(e.anchor).join(e.text);done++;}
if(!done)console.log('- już załatane, pomijam');else{fs.copyFileSync(file,bak);fs.writeFileSync(file,crlf?s.replace(/\n/g,'\r\n'):s);console.log('✅ '+file+' załatany (kroków: '+done+', kopia: '+bak+')');}
console.log('Gotowe. Restart: docker compose up -d --build');
