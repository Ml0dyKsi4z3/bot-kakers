// Komendy z prefiksem „3”: 3lvl oraz moderacja (3ban, 3kick, 3warn, 3timeout...) obok komend slash.
// Użycie (po wgraniu prefix.js obok index.js):  node patch-prefix.js && docker compose up -d --build
// WAŻNE: najpierw włącz „Message Content Intent” w Discord Developer Portal → Bot. Wymaga łatek serverkit i moderacji.
const fs = require('node:fs');
const PLAN = [
  { file: 'index.js', edits: [
 {
  "marker": "GatewayIntentBits.MessageContent",
  "anchor": "intents.push(GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildModeration);",
  "text": "intents.push(GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildModeration);\n// Komendy z prefiksem „3” (np. 3lvl, 3ban) czytają treść wiadomości: włącz „Message Content Intent” w Developer Portal → Bot.\nif (process.env.PREFIX_COMMANDS !== '0') intents.push(GatewayIntentBits.MessageContent);"
 },
 {
  "marker": "require('./prefix').start(",
  "anchor": "require('./serverkit').start({ client, guildId });",
  "text": "require('./serverkit').start({ client, guildId });\n  require('./prefix').start({ client, guildId });"
 },
 {
  "marker": "Discord odrzucił intenty",
  "anchor": "client.login(token);",
  "text": "client.login(token).catch((err) => {\n  if (/disallowed intents/i.test(String(err?.message))) {\n    console.error('❌ Discord odrzucił intenty. Włącz „Message Content Intent” i „Server Members Intent” w Developer Portal → Bot, albo dopisz PREFIX_COMMANDS=0 do .env.');\n  } else {\n    console.error('❌ Logowanie nie powiodło się:', err?.message ?? err);\n  }\n  process.exit(1);\n});"
 }
] },
  { file: 'moderation.js', edits: [
 {
  "marker": "HANDLERS, allowedFor, replyResult,",
  "anchor": "  purge, slowmode, lockChannel, parseDuration, fmtDuration, expiryTick, fetchUser, guild, stamp,",
  "text": "  purge, slowmode, lockChannel, parseDuration, fmtDuration, expiryTick, fetchUser, guild, stamp,\n  HANDLERS, allowedFor, replyResult,"
 }
] },
];
if (!fs.existsSync('prefix.js')) {
  console.error('❌ Brak pliku prefix.js w tym folderze – wrzuć go obok index.js.');
  process.exit(1);
}
const results = [];
for (const { file, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  const crlf = src.includes('\r\n');
  if (crlf) src = src.replace(/\r\n/g, '\n');
  let done = 0;
  for (const { marker, anchor, text } of edits) {
    if (src.includes(marker)) continue;
    if (src.split(anchor).length !== 2) {
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(text);
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.prefix.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.prefix.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
