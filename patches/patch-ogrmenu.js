// patch-ogrmenu.js: dodaje kategorię OGR w menu panelu.
const fs=require('node:fs');const EDITS=[
 {
  "marker": "/ogr",
  "anchor": "{ label: '🏠 Dashboard', links: [['/dashboard', 'Dashboard']] },",
  "text": "{ label: '🏠 Dashboard', links: [['/dashboard', 'Dashboard']] },\n    { label: '🎮 OGR', links: [['/ogr', 'Statystyki OGR']] },"
 }
];
const file='panelpro.js';const bak=file+'.ogrmenu.bak';
const raw=fs.readFileSync(file,'utf8');const crlf=raw.includes('\r\n');let s=crlf?raw.replace(/\r\n/g,'\n'):raw;let done=0;
for(const e of EDITS){if(s.includes(e.marker))continue;if(s.split(e.anchor).length!==2){console.error('Nie znalazłem fragmentu');process.exit(1);}s=s.split(e.anchor).join(e.text);done++;}
if(!done)console.log('- już załatane');else{fs.copyFileSync(file,bak);fs.writeFileSync(file,crlf?s.replace(/\n/g,'\r\n'):s);console.log('✅ menu dodane');}
