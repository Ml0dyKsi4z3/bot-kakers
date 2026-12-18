// Usuwa stary formularz „Stwórz własny embed” ze strony głównej (embedy są teraz w kategorii Embedy).
// Użycie (w folderze z botem):  node patch-remove-builder.js && docker compose up -d --build
const fs = require('node:fs');
const FILE = 'panelpro.js';
const MARKER = 'action="\\/custom-embed"';
const ANCHOR = "return html.replace(/<nav>[\\s\\S]*?<\\/nav>/, () => nav)";
const TEXT = "return html.replace(/<form[^>]*action=\"\\/custom-embed\"[^>]*>[\\s\\S]*?<\\/form>/, '').replace(/<nav>[\\s\\S]*?<\\/nav>/, () => nav)";

let src = fs.readFileSync(FILE, 'utf8');
if (src.includes(MARKER)) {
  console.log('- panelpro.js już załatany, pomijam');
  process.exit(0);
}
if (src.split(ANCHOR).length !== 2) {
  console.error('❌ Nie znalazłem w panelpro.js fragmentu funkcji decorate(). Nic nie zmieniono.');
  process.exit(1);
}
fs.copyFileSync(FILE, FILE + '.builder.bak');
fs.writeFileSync(FILE, src.split(ANCHOR).join(TEXT));
console.log('✅ Usunięto stary embed builder z głównego panelu (kopia: panelpro.js.builder.bak). Zrestartuj: docker compose up -d --build');
