// dashboard.js: główny dashboard panelu (/dashboard) – przegląd wszystkich modułów bota na jednej stronie.
const db = require('../core/db.js');

let client = null;
let guildId = null;
let mod = null;
try {
  mod = require('../moderation/moderation.js');
} catch {
  /* moduł moderacji niezainstalowany – sekcja zostanie pominięta */
}

const TZ = process.env.TZ || 'Europe/Warsaw';
const DAY = 86_400_000;
const seen = new Set(); // sesje, które już zostały przekierowane na dashboard po zalogowaniu

function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
}

/** Pierwsze wejście danej sesji na „/” (zaraz po zalogowaniu) → true, potem false. */
function firstVisit(key) {
  if (!key || seen.has(key)) return false;
  if (seen.size > 2000) seen.clear();
  seen.add(key);
  return true;
}

const fmtUp = (ms) => {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} godz` : h ? `${h} godz ${m} min` : `${m} min`;
};
const fmtLeft = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} godz` : h ? `${h} godz ${m} min` : `${m} min`;
};
const dayKey = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: TZ });

/** Giveaway nie mają stałego, znanego klucza w bazie – szukamy obiektu, którego wartości wyglądają jak giveaway. */
function findGiveaways(g) {
  for (const v of Object.values(g)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const vals = Object.values(v);
    if (vals.length && vals.every((x) => x && typeof x === 'object' && typeof x.status === 'string' && ('endsAt' in x || 'embed' in x))) return vals;
  }
  return [];
}
/** Giftcardy: tablica obiektów ze statusem available / assigned / sent. */
function findCards(g) {
  for (const v of Object.values(g)) {
    if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object' && ['available', 'assigned', 'sent'].includes(x.status))) return v;
  }
  return null;
}

function web({ page, esc, fmtDate, gid }) {
  guildId ??= gid;

  function collect() {
    const g = db.guild(guildId);
    const s = db.settings(guildId);
    const st = db.stats(guildId);
    const pool = db.pool(guildId);
    const now = Date.now();
    const guild = client?.guilds.cache.get(guildId) ?? null;

    // gracze / wygrani
    const users = Object.entries(g.users ?? {}).map(([id, u]) => ({ id, ...u }));
    const winners = users.filter((u) => (u.wins ?? 0) > 0 || (u.crates ?? 0) > 0);
    const pending = winners.filter((u) => !u.crateSent);
    const noLink = pending.filter((u) => !u.tradeLink);

    // zaproszenia
    const inv = g.invites ?? {};
    const inviters = Object.entries(inv.inviters ?? {}).map(([id, r]) => ({ id, ...r, eff: (r.joins ?? 0) - (r.left ?? 0) + (r.bonus ?? 0) }));
    const topInviters = inviters.filter((r) => r.eff > 0).sort((a, b) => b.eff - a.eff).slice(0, 5);
    const flagged = inviters.filter((r) => r.flagged);
    const fakeTotal = inviters.reduce((n, r) => n + (r.fake ?? 0), 0) + (inv.vanity?.fake ?? 0);
    const members = Object.values(inv.members ?? {});

    // wiadomości prywatne (DM) – skrzynka panelu
    const dms = Object.values(g.dms?.users ?? {})
      .map((c) => ({ id: c.id, username: c.username ?? c.id, unread: c.unread ?? 0, lastAt: c.lastAt ?? 0, last: Array.isArray(c.messages) && c.messages.length ? c.messages[c.messages.length - 1] : null }))
      .sort((a, b) => b.lastAt - a.lastAt);

    // moderacja
    const cases = mod ? mod.data().cases : [];
    const real = cases.filter((c) => !['unban', 'untimeout'].includes(c.type));
    const modStats = {
      d1: real.filter((c) => c.createdAt >= now - DAY).length,
      d7: real.filter((c) => c.createdAt >= now - 7 * DAY).length,
      bans: cases.filter((c) => c.active && ['ban', 'tempban'].includes(c.type)).length,
      timeouts: cases.filter((c) => c.active && c.type === 'timeout' && c.expiresAt > now).length,
      warns: cases.filter((c) => c.active && c.type === 'warn').length,
      expiring: cases.filter((c) => c.active && c.expiresAt && c.expiresAt > now && c.expiresAt < now + DAY),
      recent: [...cases].sort((a, b) => b.id - a.id).slice(0, 5),
    };

    // giveaway i giftcardy
    const gws = findGiveaways(g);
    const running = gws.filter((x) => x.status === 'running').sort((a, b) => (a.endsAt ?? 0) - (b.endsAt ?? 0));
    const scheduled = gws.filter((x) => x.status === 'scheduled');
    const cards = findCards(g);

    // wykres 14 dni
    const days = [];
    for (let i = 13; i >= 0; i--) days.push(dayKey(now - i * DAY));
    const series = { joins: {}, cases: {}, wins: {} };
    for (const k of Object.keys(series)) for (const d of days) series[k][d] = 0;
    const bump = (k, ts) => {
      if (!ts) return;
      const d = dayKey(ts);
      if (d in series[k]) series[k][d]++;
    };
    for (const m of members) bump('joins', m.joinedAt);
    for (const c of real) bump('cases', c.createdAt);
    for (const u of winners) bump('wins', u.lastWinAt);

    // alerty
    const alerts = [];
    if (pending.length) alerts.push({ level: 'warn', text: `${pending.length} ${pending.length === 1 ? 'osoba czeka' : 'osób czeka'} na wysłanie skrzynki${noLink.length ? ` (${noLink.length} bez trade linku)` : ''}`, href: '/winners' });
    if (flagged.length) alerts.push({ level: 'bad', text: `${flagged.length} ${flagged.length === 1 ? 'osoba oflagowana' : 'osób oflagowanych'} za puste zaproszenia`, href: '/inviteguard' });
    if (modStats.expiring.length) alerts.push({ level: 'info', text: `${modStats.expiring.length} kar wygasa w ciągu 24 godzin`, href: '/mod/active' });
    if (pool.limited && pool.empty) alerts.push({ level: 'bad', text: 'Pula skrzynek jest wyczerpana – przycisk na kanale jest wyłączony', href: '/' });
    else if (pool.limited && pool.limit > 0 && pool.remaining / pool.limit < 0.1) alerts.push({ level: 'warn', text: `Kończy się pula skrzynek (zostało ${pool.remaining} z ${pool.limit})`, href: '/' });
    if (!s.enabled) alerts.push({ level: 'warn', text: 'Skrzynki są wyłączone w ustawieniach', href: '/' });
    if (!s.logChannelId) alerts.push({ level: 'info', text: 'Nie ustawiono kanału logów skrzynek', href: '/' });
    if (mod && !mod.cfg().logChannelId) alerts.push({ level: 'info', text: 'Nie ustawiono kanału logów moderacji', href: '/mod/settings' });
    if (cards && cards.filter((c) => c.status === 'available').length === 0) alerts.push({ level: 'warn', text: 'Brak wolnych giftcardów w puli', href: '/giftcards' });
    const labels = { ManageGuild: 'Zarządzanie serwerem', ManageRoles: 'Zarządzanie rolami', BanMembers: 'Banowanie', KickMembers: 'Wyrzucanie', ModerateMembers: 'Timeout', ManageMessages: 'Zarządzanie wiadomościami', ManageChannels: 'Zarządzanie kanałami', ViewAuditLog: 'Dziennik zdarzeń' };
    const me = guild?.members.me;
    const missing = me ? Object.keys(labels).filter((p) => !me.permissions.has(p)).map((p) => labels[p]) : [];
    if (missing.length) alerts.push({ level: 'warn', text: `Bot nie ma uprawnień: ${missing.join(', ')}`, href: '/mod/settings' });
    if (!guild) alerts.unshift({ level: 'bad', text: 'Bot nie widzi serwera (sprawdź GUILD_ID i zaproszenie)', href: '/' });

    return { s, st, pool, guild, winners, pending, topInviters, flagged, fakeTotal, vanity: inv.vanity ?? null, modStats, running, scheduled, cards, dms, days, series, alerts, now };
  }

  function get(session, flash) {
    const d = collect();
    const admin = session.role === 'admin';
    const icon = { bad: '🔴', warn: '🟠', info: '🔵' };
    const maxBar = Math.max(1, ...Object.values(d.series).flatMap((o) => Object.values(o)));
    const up = client?.uptime ?? 0;
    const ping = client?.ws?.ping;
    const cardsByStatus = d.cards ? (st) => d.cards.filter((c) => c.status === st).length : null;
    const quick = [
      ['/mod/new', '🛡️ Nowa kara'],
      ['/winners', '📬 Do wysłania'],
      ['/giveaways', '🎉 Giveaway'],
      ['/embeds/new', '🧩 Nowy embed'],
      ['/mod/cases', '📋 Sprawy'],
      ['/dm', `💬 DM${d.dms.reduce((n, c) => n + c.unread, 0) ? ` (${d.dms.reduce((n, c) => n + c.unread, 0)} nowe)` : ''}`],
      ['/invites', '📨 Zaproszenia'],
      ...(admin ? [['/customize', '🎨 Wygląd'], ['/tests', '🧪 Testy bota']] : []),
    ];

    return page(
      'Dashboard',
      `<style>
.dash-top{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.dash-top h2{margin:0}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:var(--ok);box-shadow:0 0 8px var(--ok)}
.dot.off{background:var(--err);box-shadow:0 0 8px var(--err)}
.alert{display:flex;gap:10px;align-items:center;padding:9px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);margin:6px 0}
.alert a{margin-left:auto;white-space:nowrap}
.dgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:20px}
.dchart{display:flex;align-items:flex-end;gap:6px;height:140px;padding-top:6px}
.dchart .d{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:11px;color:var(--muted)}
.dchart .bars3{display:flex;align-items:flex-end;gap:2px;height:calc(100% - 16px);width:100%}
.dchart .bars3 i{flex:1;border-radius:3px 3px 0 0;min-height:2px}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:8px}
.legend span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;background:var(--c)}
.mini td,.mini th{padding:6px 6px}
</style>
      <section class="card"><div class="dash-top"><h2>🏠 Dashboard</h2>
        <span><span class="dot${d.guild ? '' : ' off'}"></span>${d.guild ? `<b>${esc(d.guild.name)}</b>` : 'bot offline'}</span>
        <span class="muted">${d.guild ? `${d.guild.memberCount} członków` : ''}${up ? ` · działa ${esc(fmtUp(up))}` : ''}${Number.isFinite(ping) && ping >= 0 ? ` · ping ${Math.round(ping)} ms` : ''}</span>
        <span class="muted" style="margin-left:auto">odświeża się co minutę · ${esc(fmtDate(d.now))}</span></div>
        <div class="actions" style="margin-top:14px">${quick.map(([h, t]) => `<a href="${h}"><button type="button" class="small">${t}</button></a>`).join('')}</div></section>

      <section class="card"><h2>🔔 Wymaga uwagi</h2>${
        d.alerts.length ? d.alerts.map((a) => `<div class="alert"><span>${icon[a.level]}</span><span>${esc(a.text)}</span><a href="${a.href}">Otwórz →</a></div>`).join('') : '<p class="muted">Wszystko w porządku – nic nie wymaga uwagi. ✅</p>'
      }</section>

      <section class="card"><h2>📈 Aktywność – ostatnie 14 dni</h2>
        <div class="dchart">${d.days.map((day) => `<div class="d" title="${esc(day)}: dołączenia ${d.series.joins[day]}, kary ${d.series.cases[day]}, wygrane ${d.series.wins[day]}"><div class="bars3">
          <i style="height:${Math.round((d.series.joins[day] / maxBar) * 100)}%;background:#5865f2"></i><i style="height:${Math.round((d.series.cases[day] / maxBar) * 100)}%;background:#ed4245"></i><i style="height:${Math.round((d.series.wins[day] / maxBar) * 100)}%;background:#57f287"></i></div>${esc(day.slice(8))}</div>`).join('')}</div>
        <div class="legend"><span style="--c:#5865f2">dołączenia (Invite Tracker)</span><span style="--c:#ed4245">kary</span><span style="--c:#57f287">ostatnie wygrane graczy</span></div></section>

      <div class="dgrid">
        <section class="card"><h2>🎁 Skrzynki</h2>
          <div class="stats"><div class="stat"><b>${d.st.players}</b><span>graczy</span></div><div class="stat"><b>${d.st.wins}</b><span>wygranych</span></div><div class="stat"><b>${d.pool.limited ? d.pool.remaining : '∞'}</b><span>pozostała pula</span></div><div class="stat"><b>${d.pending.length}</b><span>do wysłania</span></div></div>
          <p class="muted">Szansa ${esc(d.s.chance)}% · ${d.s.enabled ? 'włączone' : '<b>wyłączone</b>'} · wysłanych: ${d.winners.length - d.pending.length} z ${d.winners.length}</p>
          <div class="actions"><a href="/winners"><button type="button" class="small">Do wysłania</button></a><a href="/winners/sent"><button type="button" class="small">Wysłane</button></a><a href="/"><button type="button" class="small">Ustawienia skrzynek</button></a></div></section>

        <section class="card"><h2>💬 Wiadomości prywatne (DM)</h2>
          ${d.dms.length
            ? `<div class="stats"><div class="stat"><b>${d.dms.length}</b><span>rozmów</span></div><div class="stat"><b>${d.dms.reduce((n, c) => n + c.unread, 0)}</b><span>nieprzeczytanych</span></div></div>
          <table class="mini"><tbody>${d.dms.slice(0, 5).map((c) => `<tr><td><b><a href="/dm?user=${encodeURIComponent(c.id)}">${esc(c.username)}</a></b>${c.unread ? ` <span style="display:inline-block;min-width:20px;padding:1px 6px;border-radius:99px;font-size:11px;font-weight:700;color:#fff;background:var(--err)">${c.unread}</span>` : ''}</td><td class="muted">${esc(String(c.last?.text ?? '').replace(/\s+/g, ' ').slice(0, 46))}</td><td class="muted">${c.lastAt ? esc(fmtDate(c.lastAt)) : ''}</td></tr>`).join('')}</tbody></table>`
            : '<p class="muted">Nikt jeszcze nie napisał botowi na priv – wiadomości pojawią się tutaj same.</p>'}
          <div class="actions"><a href="/dm"><button type="button" class="small">Otwórz skrzynkę DM</button></a></div>
          <p class="muted">W skrzynce wybierzesz rozmowę, przeczytasz treść i odpowiesz z konta bota.</p></section>

        <section class="card"><h2>🎉 Giveaway</h2>
          ${d.running.length || d.scheduled.length ? `<p class="muted">Trwa: <b>${d.running.length}</b> · zaplanowane: <b>${d.scheduled.length}</b></p>` : '<p class="muted">Brak trwających i zaplanowanych giveaway.</p>'}
          ${d.running.slice(0, 4).map((g) => `<div class="alert"><span>🎁</span><span><b>${esc(g.embed?.title ?? 'Giveaway')}</b><div class="muted">kończy się za ${esc(fmtLeft((g.endsAt ?? 0) - d.now))} · uczestników: ${Array.isArray(g.entries) ? g.entries.length : (g.entries ? Object.keys(g.entries).length : 0)}</div></span></div>`).join('')}
          ${cardsByStatus ? `<p class="muted">Giftcardy: wolne <b>${cardsByStatus('available')}</b> · przypisane ${cardsByStatus('assigned')} · wysłane ${cardsByStatus('sent')}</p>` : ''}
          ${admin ? '<div class="actions"><a href="/giveaways"><button type="button" class="small">Giveaway</button></a><a href="/giftcards"><button type="button" class="small">Giftcardy</button></a></div>' : ''}</section>

        <section class="card"><h2>📨 Zaproszenia</h2>
          ${d.topInviters.length ? `<table class="mini"><tbody>${d.topInviters.map((r, i) => `<tr><td>${i + 1}.</td><td><b>${esc(r.username ?? r.id)}</b>${r.flagged ? ' 🚩' : ''}</td><td>${r.eff}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Brak danych o zaproszeniach.</p>'}
          <p class="muted">Puste (nie liczone): <b>${d.fakeTotal}</b> · oflagowani: <b>${d.flagged.length}</b>${d.vanity ? ` · <a href="/vanity">discord.gg/${esc(d.vanity.code ?? '')}</a>: ${(d.vanity.joins ?? 0) - (d.vanity.left ?? 0)}` : ''}</p>
          <div class="actions"><a href="/invites"><button type="button" class="small">Zaproszenia</button></a><a href="/inviteguard"><button type="button" class="small">Ochrona</button></a></div></section>

        ${mod ? `<section class="card"><h2>🛡️ Moderacja</h2>
          <div class="stats"><div class="stat"><b>${d.modStats.d1}</b><span>kar w 24 h</span></div><div class="stat"><b>${d.modStats.d7}</b><span>kar w 7 dni</span></div><div class="stat"><b>${d.modStats.bans}</b><span>aktywnych banów</span></div><div class="stat"><b>${d.modStats.timeouts}</b><span>timeoutów</span></div></div>
          ${d.modStats.recent.length ? `<table class="mini"><tbody>${d.modStats.recent.map((c) => `<tr><td><a href="/mod/case?id=${c.id}">#${c.id}</a></td><td>${mod.META[c.type].emoji}</td><td>${esc(c.username ?? c.userId)}</td><td class="muted">${esc(String(c.reason).slice(0, 28))}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Brak spraw.</p>'}
          <div class="actions"><a href="/mod"><button type="button" class="small">Przegląd</button></a><a href="/mod/new"><button type="button" class="small">Nowa akcja</button></a></div></section>` : ''}
      </div>`,
      { session, flash, refresh: 60 },
    );
  }

  return { get, firstVisit };
}

module.exports = { start, web, firstVisit };
