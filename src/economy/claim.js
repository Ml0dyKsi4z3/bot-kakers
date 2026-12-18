// Cała logika „kto może kliknąć i czy wypadła skrzynka”, bez zależności od discord.js
// (dzięki temu da się ją testować osobno).
const crypto = require('node:crypto');
const db = require('../core/db.js');

const DAY_MS = 86_400_000;

function isNewMember(member, days) {
  if (!member?.joinedTimestamp) return false;
  return Date.now() - member.joinedTimestamp <= days * DAY_MS;
}

/** Losuje true z prawdopodobieństwem `chancePercent` % (rozdzielczość 0,01%). */
function roll(chancePercent) {
  const threshold = Math.round(chancePercent * 100); // 33 → 3300 z 10000
  return crypto.randomInt(0, 10_000) < threshold;
}

/** Czy gracz ma ustawiony tag (tożsamość) TEGO serwera na profilu. */
function hasServerTag(user, guildId) {
  const pg = user?.primaryGuild;
  if (!pg) return false;
  const id = pg.identityGuildId ?? pg.identity_guild_id ?? null;
  const on = pg.identityEnabled ?? pg.identity_enabled;
  return !!on && !!id && String(id) === String(guildId);
}

/**
 * Próba otwarcia skrzynki.
 * @param {{guild: any, user: {id: string}, member: any}} interaction
 * @returns {Promise<{status: 'disabled'|'not_new'|'no_attempts'|'pool_empty'|'won'|'lost', [k: string]: any}>}
 */
async function attemptClaim(interaction) {
  const { guild } = interaction;
  const s = db.settings(guild.id);
  if (!s.enabled) return { status: 'disabled' };

  let member = interaction.member;
  if (!member?.joinedTimestamp) {
    member = await guild.members.fetch(interaction.user.id).catch(() => null);
  }
  if (!isNewMember(member, s.newMemberDays)) {
    return { status: 'not_new', days: s.newMemberDays };
  }

  // Tag serwera na profilu = dodatkowa szansa. W payloadzie interakcji tego pola bywa brak,
  // więc wtedy dociągamy świeży profil użytkownika (jedno zapytanie, tylko gdy trzeba).
  let tagUser = interaction.user;
  if (tagUser && typeof tagUser.primaryGuild === 'undefined' && typeof tagUser.fetch === 'function') {
    tagUser = await tagUser.fetch(true).catch(() => tagUser);
  }
  const tagBonus = hasServerTag(tagUser, guild.id) ? Math.min(100, Math.max(0, Number(s.tagChance) || 0)) : 0;

  // Od tego miejsca wszystko jest synchroniczne → brak wyścigów.
  const u = db.user(guild.id, interaction.user.id);
  u.username = interaction.user.username; // żeby panel WWW pokazywał nazwy
  if (u.attempts >= s.maxAttempts) {
    db.save();
    return { status: 'no_attempts' };
  }

  // Pula wyczerpana: nie losujemy i NIE zużywamy próby gracza (może spróbować, gdy pulę zwiększysz).
  if (db.pool(guild.id).empty) {
    db.save();
    return { status: 'pool_empty' };
  }

  const chance = Math.min(100, Math.max(0, Number(s.chance) || 0) + tagBonus); // tag serwera dolicza swój bonus
  const won = roll(chance);
  u.attempts += 1;
  u.lastAttemptAt = Date.now();
  if (won) {
    u.wins += 1;
    u.crates += 1;
    u.lastWinAt = Date.now();
    s.poolGiven = (Number.isInteger(s.poolGiven) ? s.poolGiven : 0) + 1;
  }
  db.save();

  return {
    status: won ? 'won' : 'lost',
    crates: u.crates,
    attemptsLeft: Math.max(0, s.maxAttempts - u.attempts),
    chance,
    tagBonus,
    pool: db.pool(guild.id),
  };
}

module.exports = { attemptClaim, isNewMember, roll, hasServerTag };
