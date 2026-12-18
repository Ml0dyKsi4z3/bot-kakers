// dm-check.js: sprawdza, czy w TYM folderze (na serwerze) leży wersja panelu ze skrzynką DM.
// Uruchom na serwerze w folderze bota:  node dm-check.js
const fs = require('node:fs');
const path = require('node:path');

const has = (file, needle) => {
  const p = path.join(__dirname, file);
  return fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes(needle);
};

console.log('Sprawdzam folder: ' + __dirname + '\n');

const checks = [
  ['dminbox.js istnieje', fs.existsSync(path.join(__dirname, 'dminbox.js'))],
  ['web.js ma trasę GET /dm', has('web.js', "path === '/dm'")],
  ['web.js ma trasę POST /dm/send', has('web.js', "path === '/dm/send'")],
  ['web.js podłącza dminbox', has('web.js', "require('./dminbox')")],
  ['index.js uruchamia dminbox', has('index.js', 'dminbox.start')],
  ['index.js ma intent DirectMessages', has('index.js', 'GatewayIntentBits.DirectMessages')],
  ['panelpro.js ma menu 💬 DM', has('panelpro.js', '💬 DM')],
  ['dashboard.js ma kafelek DM', has('dashboard.js', 'Wiadomości prywatne (DM)')],
];

let ok = 0;
for (const [name, pass] of checks) {
  console.log((pass ? 'OK    ' : 'BRAK  ') + name);
  if (pass) ok++;
}

const all = ok === checks.length;
console.log(`\n${ok}/${checks.length} — ${all ? 'panel MA DM: zrestartuj bota (docker compose up -d --build) i odśwież Ctrl+F5' : 'to NIE jest wersja z DM albo pliki wgrały się do złego folderu (np. do podfolderu KRAKERS/KRAKERS)'}`);
process.exitCode = all ? 0 : 1;
