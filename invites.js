// Invite Tracker: sprawdza, z jakiego zaproszenia dołączył nowy członek (porównanie liczników użyć).
// Wymaga intentów GuildInvites + GuildMembers (Server Members Intent włączony w Developer Portal)
// oraz uprawnienia „Zarządzanie serwerem” (Manage Guild), żeby bot mógł czytać listę zaproszeń.
//
// Link vanity (np. discord.gg/herbatnik) nie jest na liście zaproszeń – śledzimy go osobno, porównując
// licznik użyć (guild.fetchVanityData) przed i po dołączeniu.
//
// Ochrona przed „pustymi” zaproszeniami: jeśli ktoś wejdzie i wyjdzie w ciągu `fakeMinutes` minut,
// zaproszenie NIE jest liczone (cofamy zaliczenie), zapraszający dostaje licznik „pustych”,
// a po `fakeFlagAt` pustych dostaje flagę „próbuje oszukać system” (powiadomienie + widok w panelu).
const { Events, EmbedBuilder, MessageFlags } = require('discord.js');

const FAKE_DEFAULTS = { fakeMinutes: 30, fakeFlagAt: 3, fakeAlerts: true };

function createTracker({ client, guildId, db }) {
  const cache = new Map(); // kod -> { uses, maxUses, inviterId, inviterName }
  let vanity = null; // { code, uses } albo null, gdy serwer nie ma linku vanity
  let vanityWarned = false;
  let queue = Promise.resolve(); // dołączenia przetwarzamy po kolei (bez wyścigów)

  const store = () => db.guild(guildId).invites;
  const cfg = () => db.settings(guildId).invites;
  const opt = (key) => cfg()?.[key] ?? FAKE_DEFAULTS[key];
  const getGuild = () => client.guilds.cache.get(guildId) ?? null;

  const effective = (r) => (r?.joins ?? 0) - (r?.left ?? 0) + (r?.bonus ?? 0);

  function inviterRec(id, name) {
    const r = (store().inviters[id] ??= { username: null, joins: 0, left: 0, bonus: 0, fake: 0, flagged: false, flaggedAt: null });
    if (name) r.username = name;
    return r;
  }

  const vanityRec = (code) => {
    const v = (store().vanity ??= { code: code ?? null, joins: 0, left: 0, fake: 0 });
    if (code) v.code = code;
    return v;
  };

  function remember(list) {
    cache.clear();
    for (const inv of list.values()) {
      cache.set(inv.code, {
        uses: inv.uses ?? 0,
        maxUses: inv.maxUses ?? 0,
        inviterId: inv.inviter?.id ?? null,
        inviterName: inv.inviter?.username ?? null,
      });
    }
  }

  /** Pobiera dane linku vanity. Zwraca { code, uses } albo null (brak vanity / brak uprawnień). */
  async function readVanity(guild) {
    try {
      const v = await guild.fetchVanityData();
      if (!v?.code) return null;
      return { code: v.code, uses: v.uses ?? 0 };
    } catch (err) {
      if (!vanityWarned) {
        vanityWarned = true;
        console.warn('Invite Tracker: brak danych linku vanity (serwer nie ma vanity URL albo brak uprawnienia Zarządzanie serwerem):', err.message);
      }
      return null;
    }
  }

  async function init() {
    const guild = getGuild();
    if (!guild) return;
    try {
      remember(await guild.invites.fetch());
      console.log(`🔗 Invite Tracker: zapamiętano ${cache.size} zaproszeń`);
    } catch (err) {
      console.warn('⚠️ Invite Tracker: brak dostępu do listy zaproszeń (potrzebne uprawnienie Zarządzanie serwerem):', err.message);
    }
    vanity = await readVanity(guild);
    if (vanity) {
      vanityRec(vanity.code);
      db.save();
      console.log(`🔗 Invite Tracker: link vanity discord.gg/${vanity.code} (użyć: ${vanity.uses})`);
    }
  }

  const render = (text, vars) => text.replace(/\{(user|inviter|code|count)\}/g, (_, k) => vars[k]);

  async function notify(member, src, count) {
    const { channelId, message } = cfg();
    if (!channelId) return;
    try {
      const channel = await client.channels.fetch(channelId);
      const text = render(message, {
        user: `<@${member.id}>`,
        inviter: src?.vanity ? `**discord.gg/${src.code}**` : src?.inviterId ? `<@${src.inviterId}>` : '*nieznany*',
        code: src?.code ?? '—',
        count: src?.inviterId || src?.vanity ? String(count) : '—',
      });
      await channel.send({
        embeds: [new EmbedBuilder().setColor(0x57f287).setTitle('📥 Nowy członek').setDescription(text.slice(0, 4000)).setTimestamp()],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      console.warn('Invite Tracker: nie udało się wysłać powiadomienia:', err.message);
    }
  }

  const fmtDuration = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

  /** Powiadomienie o pustym zaproszeniu (i o nowej fladze „próbuje oszukać system”). */
  async function alertFake({ userId, username, rec, inv, stayMs, newlyFlagged }) {
    const { channelId, alertChannelId } = cfg() ?? {};
    const target = alertChannelId || channelId;
    if (!target) return;
    try {
      const channel = await client.channels.fetch(target);
      const inviter = rec.vanity ? `**discord.gg/${rec.code ?? vanity?.code ?? '?'}**` : rec.inviterId ? `<@${rec.inviterId}>` : '*nieznany*';
      const embeds = [
        new EmbedBuilder()
          .setColor(0xfee75c)
          .setTitle('🚩 Puste zaproszenie – nie liczone')
          .setDescription(
            `<@${userId}> (\`${username ?? 'nieznany'}\`) wszedł i wyszedł po **${fmtDuration(stayMs)}**.\n` +
              `Zaproszenie od: ${inviter} – **nie zostało zaliczone**.` +
              (inv ? `\nPuste zaproszenia tej osoby: **${inv.fake ?? 0}**.` : '') +
              ((rec.fakeCount ?? 0) >= 2 ? `\nTo konto weszło i wyszło już **${rec.fakeCount}** razy.` : ''),
          )
          .setTimestamp(),
      ];
      if (newlyFlagged && inv) {
        embeds.push(
          new EmbedBuilder()
            .setColor(0xed4245)
            .setTitle('🚨 Podejrzenie oszustwa')
            .setDescription(`${inviter} ma już **${inv.fake}** pustych zaproszeń – ten użytkownik prawdopodobnie próbuje oszukać system.`)
            .setTimestamp(),
        );
      }
      await channel.send({ embeds, allowedMentions: { parse: [] } });
    } catch (err) {
      console.warn('Invite Tracker: nie udało się wysłać alertu o pustym zaproszeniu:', err.message);
    }
  }

  async function handleJoin(member) {
    const guild = member.guild;
    let fresh;
    try {
      fresh = await guild.invites.fetch();
    } catch (err) {
      console.warn('Invite Tracker: nie mogę pobrać zaproszeń:', err.message);
      return;
    }
    const van = await readVanity(guild);

    let src = null;
    const used = fresh.find((inv) => (inv.uses ?? 0) > (cache.get(inv.code)?.uses ?? 0));
    if (used) {
      src = { code: used.code, inviterId: used.inviter?.id ?? null, name: used.inviter?.username ?? null };
    } else if (van && vanity && van.uses > vanity.uses) {
      // licznik linku vanity (np. discord.gg/herbatnik) wzrósł → ktoś wszedł tym linkiem
      src = { code: van.code, inviterId: null, name: null, vanity: true };
    } else {
      // zaproszenie jednorazowe / z limitem znika po ostatnim użyciu – szukamy zaproszenia, które zniknęło
      const gone = [...cache.entries()].find(([code, c]) => !fresh.has(code) && c.maxUses > 0 && c.uses + 1 >= c.maxUses);
      if (gone) src = { code: gone[0], inviterId: gone[1].inviterId, name: gone[1].inviterName };
    }
    remember(fresh);
    if (van) vanity = van;

    if (!cfg().enabled || member.user.bot) return;

    const st = store();
    const prev = st.members[member.id];
    if (prev?.left && !prev.fake) {
      // powrót na serwer: cofamy poprzednie zaliczenie, żeby nie liczyć osoby dwa razy
      // (puste zaproszenia były już odjęte przy wyjściu, więc ich nie ruszamy)
      if (prev.vanity && st.vanity) {
        st.vanity.left = Math.max(0, st.vanity.left - 1);
        st.vanity.joins = Math.max(0, st.vanity.joins - 1);
      } else if (prev.inviterId && st.inviters[prev.inviterId]) {
        const pr = st.inviters[prev.inviterId];
        pr.left = Math.max(0, pr.left - 1);
        pr.joins = Math.max(0, pr.joins - 1);
      }
    }
    st.members[member.id] = {
      username: member.user.username,
      inviterId: src?.inviterId ?? null,
      code: src?.code ?? null,
      vanity: !!src?.vanity,
      joinedAt: Date.now(),
      left: false,
      leftAt: null,
      fake: false,
      fakeCount: prev?.fakeCount ?? 0,
    };
    let count = 0;
    if (src?.vanity) {
      const v = vanityRec(src.code);
      v.joins++;
      count = v.joins - v.left;
    } else if (src?.inviterId) {
      const r = inviterRec(src.inviterId, src.name);
      r.joins++;
      count = effective(r);
    }
    db.save();
    await notify(member, src, count);
  }

  async function handleLeave(member) {
    if (!cfg().enabled) return;
    const st = store();
    const rec = st.members[member.id];
    if (!rec || rec.left) return;
    const now = Date.now();
    rec.left = true;
    rec.leftAt = now;

    const minutes = Number(opt('fakeMinutes')) || 0;
    const stayMs = rec.joinedAt ? now - rec.joinedAt : Infinity;
    const quick = minutes > 0 && stayMs <= minutes * 60_000;
    const inv = rec.inviterId ? st.inviters[rec.inviterId] : null;
    const van = rec.vanity ? st.vanity : null;

    if (!quick) {
      rec.fake = false;
      if (van) van.left++;
      else if (inv) inv.left++;
      db.save();
      return;
    }

    // puste zaproszenie: nie liczymy go wcale (ani jako dołączenie, ani jako wyjście)
    rec.fake = true;
    rec.fakeCount = (rec.fakeCount ?? 0) + 1;
    let newlyFlagged = false;
    if (van) {
      van.joins = Math.max(0, van.joins - 1);
      van.fake = (van.fake ?? 0) + 1;
    } else if (inv) {
      inv.joins = Math.max(0, inv.joins - 1);
      inv.fake = (inv.fake ?? 0) + 1;
      const flagAt = Number(opt('fakeFlagAt')) || 0;
      if (flagAt > 0 && !inv.flagged && inv.fake >= flagAt) {
        inv.flagged = true;
        inv.flaggedAt = now;
        newlyFlagged = true;
      }
    }
    db.save();
    console.warn(`🚩 Invite Tracker: puste zaproszenie – ${rec.username ?? member.id} wyszedł po ${fmtDuration(stayMs)} (zapraszający: ${rec.vanity ? 'vanity' : (rec.inviterId ?? 'nieznany')})`);
    if (opt('fakeAlerts')) await alertFake({ userId: member.id, username: rec.username, rec, inv, stayMs, newlyFlagged });
  }

  function attach() {
    client.on(Events.InviteCreate, (inv) => {
      if (inv.guild?.id !== guildId) return;
      cache.set(inv.code, {
        uses: inv.uses ?? 0,
        maxUses: inv.maxUses ?? 0,
        inviterId: inv.inviter?.id ?? null,
        inviterName: inv.inviter?.username ?? null,
      });
    });
    // UWAGA: zaproszenia NIE usuwamy z cache w InviteDelete – potrzebujemy go do wykrycia zaproszeń jednorazowych.
    client.on(Events.GuildMemberAdd, (member) => {
      if (member.guild.id !== guildId) return;
      queue = queue.then(() => handleJoin(member)).catch((err) => console.error('Invite Tracker:', err));
    });
    client.on(Events.GuildMemberRemove, (member) => {
      if (member.guild.id !== guildId) return;
      queue = queue.then(() => handleLeave(member)).catch((err) => console.error('Invite Tracker:', err));
    });
  }

  async function showStats(i) {
    const target = i.options.getUser('uzytkownik') ?? i.user;
    const r = store().inviters[target.id];
    let text = r
      ? `📨 **${target.username}** – zaproszeń: **${effective(r)}** (dołączyło: ${r.joins}, wyszło: ${r.left}${r.bonus ? `, bonus: ${r.bonus}` : ''}${r.fake ? `, puste (nie liczone): ${r.fake}` : ''})`
      : `📨 **${target.username}** nikogo jeszcze nie zaprosił.`;
    if (r?.flagged) text += '\n🚩 Ten użytkownik próbuje oszukać system (wielokrotnie puste zaproszenia).';
    return i.reply({ content: text, flags: MessageFlags.Ephemeral });
  }

  return { attach, init, showStats, effective };
}

module.exports = { createTracker };
