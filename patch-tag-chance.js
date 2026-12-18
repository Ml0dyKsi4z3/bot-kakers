// patch-tag-chance.js: gracz z ustawionym tagiem (tożsamością) tego serwera na profilu
// dostaje DODATKOWĄ szansę na skrzynkę (domyślnie +30%, do zmiany w panelu → Skrzynki → Ustawienia).
//
// Użycie (w folderze bota, na hoście; kod jest w obrazie, więc potem rebuild):
//   docker run --rm -v "$PWD:/w" -w /w node:22-alpine node patch-tag-chance.js
//   docker compose build bot && docker compose up -d
//
// Albo zwykłe: node patch-tag-chance.js   (jeśli masz Node na hoście)
//
// Skrypt jest idempotentny: drugie uruchomienie nic nie zmienia („już załatane”).
// Kopie zapasowe: *.tagchance.bak
const fs = require('node:fs');

const EDITS = [
  // ---------- db.js: nowe ustawienie ----------
  {
    file: 'db.js',
    marker: 'tagChance: 30',
    find: '  chance: 33, // w procentach, 0–100 (do 2 miejsc po przecinku)\n',
    replace:
      '  chance: 33, // w procentach, 0–100 (do 2 miejsc po przecinku)\n' +
      '  tagChance: 30, // dodatkowa szansa (%) dla osób z tagiem serwera na profilu (0 = bez bonusu)\n',
  },

  // ---------- claim.js: wykrywanie tagu ----------
  {
    file: 'claim.js',
    marker: 'function hasServerTag(',
    find:
      '/** Losuje true z prawdopodobieństwem `chancePercent` % (rozdzielczość 0,01%). */\n' +
      'function roll(chancePercent) {\n' +
      '  const threshold = Math.round(chancePercent * 100); // 33 → 3300 z 10000\n' +
      '  return crypto.randomInt(0, 10_000) < threshold;\n' +
      '}\n',
    replace:
      '/** Losuje true z prawdopodobieństwem `chancePercent` % (rozdzielczość 0,01%). */\n' +
      'function roll(chancePercent) {\n' +
      '  const threshold = Math.round(chancePercent * 100); // 33 → 3300 z 10000\n' +
      '  return crypto.randomInt(0, 10_000) < threshold;\n' +
      '}\n' +
      '\n' +
      '/** Czy gracz ma ustawiony tag (tożsamość) TEGO serwera na profilu. */\n' +
      'function hasServerTag(user, guildId) {\n' +
      '  const pg = user?.primaryGuild;\n' +
      '  if (!pg) return false;\n' +
      '  const id = pg.identityGuildId ?? pg.identity_guild_id ?? null;\n' +
      '  const on = pg.identityEnabled ?? pg.identity_enabled;\n' +
      '  return !!on && !!id && String(id) === String(guildId);\n' +
      '}\n',
  },
  {
    file: 'claim.js',
    marker: 'const tagBonus = hasServerTag(',
    find: '  // Od tego miejsca wszystko jest synchroniczne → brak wyścigów.\n',
    replace:
      '  // Tag serwera na profilu = dodatkowa szansa. W payloadzie interakcji tego pola bywa brak,\n' +
      '  // więc wtedy dociągamy świeży profil użytkownika (jedno zapytanie, tylko gdy trzeba).\n' +
      '  let tagUser = interaction.user;\n' +
      '  if (tagUser && typeof tagUser.primaryGuild === \'undefined\' && typeof tagUser.fetch === \'function\') {\n' +
      '    tagUser = await tagUser.fetch(true).catch(() => tagUser);\n' +
      '  }\n' +
      '  const tagBonus = hasServerTag(tagUser, guild.id) ? Math.min(100, Math.max(0, Number(s.tagChance) || 0)) : 0;\n' +
      '\n' +
      '  // Od tego miejsca wszystko jest synchroniczne → brak wyścigów.\n',
  },
  {
    file: 'claim.js',
    marker: 'const won = roll(chance);',
    find: '  const won = roll(s.chance);\n',
    replace:
      '  const chance = Math.min(100, Math.max(0, Number(s.chance) || 0) + tagBonus); // tag serwera dolicza swój bonus\n' +
      '  const won = roll(chance);\n',
  },
  {
    file: 'claim.js',
    marker: 'tagBonus,\n',
    find: '    chance: s.chance,\n',
    replace: '    chance,\n    tagBonus,\n',
  },
  {
    file: 'claim.js',
    marker: 'roll, hasServerTag }',
    find: 'module.exports = { attemptClaim, isNewMember, roll };\n',
    replace: 'module.exports = { attemptClaim, isNewMember, roll, hasServerTag };\n',
  },

  // ---------- index.js: pokaż bonus w odpowiedzi ----------
  {
    file: 'index.js',
    marker: 'za tag serwera',
    find:
      "        : `Szansa wynosiła ${res.chance}%.` + (res.attemptsLeft > 0 ? ` Pozostałe próby: **${res.attemptsLeft}**.` : '')) +\n",
    replace:
      '        : `Szansa wynosiła ${res.chance}%${res.tagBonus ? ` (w tym +${res.tagBonus}% za tag serwera 🏷️)` : \'\'}.` +\n' +
      "          (res.attemptsLeft > 0 ? ` Pozostałe próby: **${res.attemptsLeft}**.` : '')) +\n",
  },

  // ---------- crates.js (panel): pole w ustawieniach ----------
  {
    file: 'crates.js',
    marker: 'name="tagChance"',
    find:
      '          <div class="fld"><label for="chance">Szansa na skrzynkę</label><div class="inp"><input id="chance" type="text" inputmode="decimal" name="chance" value="${esc(s.chance)}" required${ro}><span class="u">%</span></div>\n' +
      '            <span class="chip">≈ 1 skrzynka na ${s.chance > 0 ? esc((100 / s.chance).toFixed(1)) : \'∞\'} prób</span></div>\n',
    replace:
      '          <div class="fld"><label for="chance">Szansa na skrzynkę</label><div class="inp"><input id="chance" type="text" inputmode="decimal" name="chance" value="${esc(s.chance)}" required${ro}><span class="u">%</span></div>\n' +
      '            <span class="chip">≈ 1 skrzynka na ${s.chance > 0 ? esc((100 / s.chance).toFixed(1)) : \'∞\'} prób</span></div>\n' +
      '          <div class="fld"><label for="tagchance">Szansa za tag serwera</label><div class="inp"><input id="tagchance" type="text" inputmode="decimal" name="tagChance" value="${esc(s.tagChance ?? 0)}" required${ro}><span class="u">%</span></div>\n' +
      '            <span class="hint">Dodatkowa szansa dla osób z ustawionym tagiem tego serwera (doliczana do szansy, maks. 100%). 0 = bez bonusu.</span></div>\n',
  },
  {
    file: 'crates.js',
    marker: 'Szansa za tag serwera: liczba 0–100',
    find: "        if (!Number.isFinite(chance) || chance < 0 || chance > 100) errors.push('Szansa: liczba 0–100.');\n",
    replace:
      "        if (!Number.isFinite(chance) || chance < 0 || chance > 100) errors.push('Szansa: liczba 0–100.');\n" +
      "        const tagChance = str('tagChance') === '' ? 0 : num('tagChance');\n" +
      "        if (!Number.isFinite(tagChance) || tagChance < 0 || tagChance > 100)\n" +
      "          errors.push('Szansa za tag serwera: liczba 0–100.');\n",
  },
  {
    file: 'crates.js',
    marker: 'tagChance: Math.round(',
    find: 'chance: Math.round(chance * 100) / 100, newMemberDays: days,',
    replace: 'chance: Math.round(chance * 100) / 100, tagChance: Math.round(tagChance * 100) / 100, newMemberDays: days,',
  },
  {
    file: 'crates.js',
    marker: 'tag serwera: <b>+',
    find:
      '`Szansa <b>${esc(s.chance)}%</b> · prób na osobę: <b>${esc(s.maxAttempts)}</b> · „nowy” = do <b>${esc(s.newMemberDays)}</b> dni na serwerze`',
    replace:
      '`Szansa <b>${esc(s.chance)}%</b>${s.tagChance ? ` · tag serwera: <b>+${esc(s.tagChance)}%</b>` : \'\'} · prób na osobę: <b>${esc(s.maxAttempts)}</b> · „nowy” = do <b>${esc(s.newMemberDays)}</b> dni na serwerze`',
  },
];

// pliki muszą istnieć
const files = [...new Set(EDITS.map((e) => e.file))];
const missing = files.filter((f) => !fs.existsSync(f));
if (missing.length) {
  console.error(`❌ Brak plików w tym folderze: ${missing.join(', ')}`);
  console.error('   Uruchom patch w folderze bota (tam, gdzie index.js i docker-compose.yml).');
  process.exit(1);
}

const sources = new Map(); // file -> { src, crlf }
const touched = new Map(); // file -> ile zmian
const planned = []; // co robimy (najpierw sprawdzamy wszystko, potem zapisujemy)

for (const edit of EDITS) {
  if (!sources.has(edit.file)) {
    const raw = fs.readFileSync(edit.file, 'utf8');
    const crlf = raw.includes('\r\n');
    sources.set(edit.file, { src: crlf ? raw.replace(/\r\n/g, '\n') : raw, crlf });
  }
  const entry = sources.get(edit.file);
  if (entry.src.includes(edit.marker)) {
    console.log(`- ${edit.file}: już załatane (${edit.marker.replace(/\s+/g, ' ').slice(0, 45)}), pomijam`);
    continue;
  }
  const hits = entry.src.split(edit.find).length - 1;
  if (hits !== 1) {
    console.error(
      `❌ ${edit.file}: znalazłem ${hits} wystąpień fragmentu, a ma być dokładnie 1:\n` +
        `   ${edit.find.trim().split('\n')[0].slice(0, 110)}\n` +
        `   Nic nie zapisałem — wklej mi ten fragment z ${edit.file}, to dopasuję patch.`,
    );
    process.exit(1);
  }
  entry.src = entry.src.replace(edit.find, () => edit.replace);
  touched.set(edit.file, (touched.get(edit.file) ?? 0) + 1);
  planned.push(`${edit.file}: ${edit.find.trim().split('\n')[0].slice(0, 70)}`);
}

if (!touched.size) {
  console.log('✅ Wszystko już załatane — nic do roboty. Zrestartuj bota, jeśli jeszcze tego nie zrobiłeś.');
  process.exit(0);
}

for (const [file, count] of touched) {
  const entry = sources.get(file);
  const body = entry.crlf ? entry.src.replace(/\n/g, '\r\n') : entry.src;
  fs.copyFileSync(file, `${file}.tagchance.bak`);
  fs.writeFileSync(file, body);
  console.log(`✅ ${file} załatany (kroki: ${count}, kopia: ${file}.tagchance.bak)`);
}

console.log('\nZmiany:');
for (const line of planned) console.log('  • ' + line);
console.log('\nGotowe. Przebuduj bota: docker compose build bot && docker compose up -d');
