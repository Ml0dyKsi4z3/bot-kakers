// futur: futurystyczny wygląd + tło + ekran logowania
const fs=require('node:fs');
const EDITS=[
 {
  "marker": "require('./futur').inject(",
  "anchor": "  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id=\"ui-pro\"')) {\n    body = body.replace('</head>', () => `${require('./uitheme').css()}</head>`);\n  }",
  "text": "  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id=\"futur\"')) {\n    body = require('./futur').inject(body, panelCfg());\n  }"
 },
 {
  "marker": "require('./futur').loginPage(",
  "anchor": "  function loginPage(error) {\n    return page(\n      'Logowanie',\n      `<form class=\"card login\" method=\"post\" action=\"/login\">",
  "text": "  function loginPage(error) {\n    const oauth = require('./dclogin').enabled() ? require('./dclogin').authUrl(crypto.randomBytes(16).toString('hex')) : '';\n    return page(\n      'Logowanie',\n      require('./futur').loginPage(error, oauth)"
 }
];
const file='web.js';const bak=file+'.futur.bak';
const raw=fs.readFileSync(file,'utf8');const crlf=raw.includes('\r\n');let s=crlf?raw.replace(/\r\n/g,'\n'):raw;let done=0;
for(const e of EDITS){if(s.includes(e.marker))continue;if(s.split(e.anchor).length!==2){console.error('Nie znalazłem fragmentu w '+file+': '+e.anchor.slice(0,60));process.exit(1);}s=s.split(e.anchor).join(e.text);done++;}
if(!done)console.log('- już załatane, pomijam');else{fs.copyFileSync(file,bak);fs.writeFileSync(file,crlf?s.replace(/\n/g,'\r\n'):s);console.log('✅ '+file+' załatany (kroków: '+done+', kopia: '+bak+')');}
console.log('Gotowe. Restart: docker compose up -d --build');
