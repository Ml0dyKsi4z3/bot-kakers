// Logi: pokazywanie treści usuniętych, edytowanych i zbiorczo kasowanych wiadomości.
// Użycie (w folderze z botem):  node patch-logcontent.js && docker compose up -d --build
// Wymaga włączonego „Message Content Intent” (Developer Portal → Bot). Kopie: *.content.bak
const fs = require('node:fs');
const PLAN = [
  { file: 'serverlogs.js', edits: [
 {
  "replaceBetween": [
   "async function onMessageDelete(m) {",
   "// ---------- członkowie ----------"
  ],
  "marker": "const MSG_STORE = new Map();",
  "text": "// Pamięć ostatnich wiadomości (tylko w RAM, znika po restarcie): dzięki niej pokazujemy treść usuniętej i edytowanej wiadomości.\nconst MSG_STORE = new Map();\nconst MSG_STORE_MAX = 20000;\nconst contentIntent = () => {\n  try {\n    return client.options.intents.has('MessageContent');\n  } catch {\n    return true;\n  }\n};\nconst attNames = (m) => [...(m.attachments?.values?.() ?? [])].map((a) => a.name).filter(Boolean);\nfunction remember(m) {\n  if (!inGuild(m) || !m.author) return;\n  MSG_STORE.set(m.id, { content: m.content ?? '', authorId: m.author.id, bot: !!m.author.bot, files: attNames(m), at: m.createdTimestamp });\n  if (MSG_STORE.size > MSG_STORE_MAX) MSG_STORE.delete(MSG_STORE.keys().next().value);\n}\nconst codeBlock = (t, n = 1000) => '```\\n' + String(t).replace(/```/g, '\\u02cb\\u02cb\\u02cb').slice(0, n) + '\\n```';\nconst NO_RECORD = '*niedostępna – wiadomość sprzed ostatniego uruchomienia bota*';\nconst NO_INTENT = '*niedostępna – włącz „Message Content Intent” (Developer Portal → Bot)*';\nconst authorText = (user, id) => (user ? usr(user) : id ? `<@${id}> (\\`${id}\\`)` : '*nieznany*');\n\nasync function onMessageDelete(m) {\n  if (!inGuild(m)) return;\n  const rec = MSG_STORE.get(m.id);\n  MSG_STORE.delete(m.id);\n  const authorId = m.author?.id ?? rec?.authorId ?? null;\n  if ((m.author?.bot ?? rec?.bot) && cfg().ignoreBots) return;\n  const content = String(m.content || rec?.content || '').trim();\n  const files = rec?.files?.length ? rec.files : attNames(m);\n  const ex = authorId ? await executor(AuditLogEvent.MessageDelete, authorId, m.channelId) : null;\n  let text;\n  if (content) text = `**Treść:**\\n${codeBlock(content, 3500)}`;\n  else if (!rec && m.partial) text = `**Treść:** ${NO_RECORD}`;\n  else if (!contentIntent()) text = `**Treść:** ${NO_INTENT}`;\n  else text = files.length ? '**Treść:** *(brak tekstu – tylko załączniki)*' : '**Treść:** *(pusta wiadomość – np. sam embed lub naklejka)*';\n  const sentAt = m.createdTimestamp ?? rec?.at;\n  const e = base('🗑️ Usunięto wiadomość', 0xed4245, text).addFields(\n    { name: 'Autor', value: authorText(m.author, authorId), inline: true },\n    { name: 'Kanał', value: `<#${m.channelId}>`, inline: true },\n    { name: 'Usunął', value: ex ? who(ex) : authorId ? '*autor lub nie ustalono*' : '*nie ustalono*', inline: true },\n    { name: 'Wysłano', value: sentAt ? ts(sentAt) : '—' },\n  );\n  if (files.length) e.addFields({ name: `Załączniki (${files.length})`, value: cut(files.join(', '), 300) });\n  e.addFields({ name: 'ID wiadomości', value: `\\`${m.id}\\``, inline: true });\n  emit('messages', e, { channelId: m.channelId, actor: m.author ?? (rec ? { bot: rec.bot } : null) });\n}\n\nasync function onMessageUpdate(o, n) {\n  if (!inGuild(n)) return;\n  const rec = MSG_STORE.get(n.id);\n  const before = rec ? rec.content : (o.content ?? null);\n  if (rec && n.content != null) rec.content = n.content; // pamięć zawsze trzyma aktualną treść\n  if (n.author?.bot && cfg().ignoreBots) return;\n  if (!n.editedTimestamp || o.editedTimestamp === n.editedTimestamp) return; // inne zmiany (np. embed linku) pomijamy\n  const none = !rec && !before ? NO_RECORD : contentIntent() ? '*(pusta)*' : NO_INTENT;\n  const e = base('✏️ Edytowano wiadomość', 0xfee75c, `[Przejdź do wiadomości](${n.url})`).addFields(\n    { name: 'Autor', value: authorText(n.author, rec?.authorId), inline: true },\n    { name: 'Kanał', value: `<#${n.channelId}>`, inline: true },\n    { name: 'Edytowano', value: ts(n.editedTimestamp), inline: true },\n    { name: 'Przed', value: before ? codeBlock(before) : none },\n    { name: 'Po', value: n.content ? codeBlock(n.content) : none },\n  );\n  emit('messages', e, { channelId: n.channelId, actor: n.author });\n}\n\nasync function onBulkDelete(messages, channel) {\n  if (channel?.guildId !== gid) return;\n  const lines = [];\n  for (const m of messages.values()) {\n    const rec = MSG_STORE.get(m.id);\n    MSG_STORE.delete(m.id);\n    if (lines.length >= 10) continue;\n    const id = m.author?.id ?? rec?.authorId;\n    const t = String(m.content || rec?.content || '').replace(/\\s+/g, ' ').slice(0, 90);\n    lines.push(`${id ? `<@${id}>` : '?'}: ${t || '*(brak treści)*'}`);\n  }\n  const more = messages.size > lines.length ? `\\n… i ${messages.size - lines.length} więcej` : '';\n  emit('messages', base('🧹 Usunięto zbiorczo wiadomości', 0xed4245, `Liczba wiadomości: **${messages.size}**\\nKanał: <#${channel.id}>\\n\\n${lines.join('\\n')}${more}`), { channelId: channel.id });\n}\n\n"
 },
 {
  "marker": "on(Events.MessageCreate, remember);",
  "anchor": "  on(Events.MessageDelete, onMessageDelete);",
  "text": "  on(Events.MessageCreate, remember);\n  on(Events.MessageDelete, onMessageDelete);"
 }
] },
  { file: 'kitpanel.js', edits: [
 {
  "optional": true,
  "marker": "jest pokazywana, jeśli bot ją zapamiętał",
  "anchor": "Treści edytowanych i usuniętych wiadomości nie da się odczytać bez uprzywilejowanego intentu „Message Content”.",
  "text": "Treść edytowanych i usuniętych wiadomości jest pokazywana, jeśli bot ją zapamiętał (wiadomości wysłane po ostatnim uruchomieniu bota; wymaga włączonego „Message Content Intent”)."
 }
] },
];
const results = [];
for (const { file, edits } of PLAN) {
  let src = fs.readFileSync(file, 'utf8');
  const crlf = src.includes('\r\n');
  if (crlf) src = src.replace(/\r\n/g, '\n');
  let done = 0;
  for (const e of edits) {
    if (src.includes(e.marker)) continue;
    if (e.replaceBetween) {
      const [a, b] = e.replaceBetween;
      const i = src.indexOf(a);
      const j = src.indexOf(b, i + 1);
      if (i === -1 || j === -1 || src.split(a).length !== 2) {
        console.error(`❌ ${file}: nie znalazłem bloku od „${a}” do „${b}”. Nic nie zmieniono.`);
        process.exit(1);
      }
      src = src.slice(0, i) + e.text + src.slice(j);
    } else {
      if (src.split(e.anchor).length !== 2) {
        if (e.optional) { console.warn(`⚠️ ${file}: pominąłem opcjonalną zmianę tekstu w panelu.`); continue; }
        console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${e.anchor.slice(0, 90)}\nNic nie zmieniono.`);
        process.exit(1);
      }
      src = src.split(e.anchor).join(e.text);
    }
    done++;
  }
  if (!done) { console.log(`- ${file}: już załatany, pomijam`); continue; }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  results.push([file, src, done]);
}
for (const [file, src, done] of results) {
  fs.copyFileSync(file, `${file}.content.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kroków: ${done}, kopia: ${file}.content.bak)`);
}
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
