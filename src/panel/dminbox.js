// dminbox.js: skrzynka wiadomości prywatnych (DM) w panelu — widać, co użytkownicy piszą botowi na priv,
// i można odpisywać w imieniu bota. Wiadomości przychodzą tylko z DM: w Developer Portal → Bot
// musi być włączony „Message Content Intent” (inaczej treść wiadomości będzie pusta).
// Linki (także sam link bez tekstu i link z okienka „Podaj trade link”) trafiają do sekcji „Linki”.
const { Events } = require('discord.js');
const db = require('../core/db.js');
const { normalizeTradeLink } = require('../core/trade.js');

let client = null;
let guildId = null;

const ID_RE = /^\d{15,22}$/;
const LIMIT_CONVOS = 300; // ile rozmów trzymamy w db.json
const LIMIT_MESSAGES = 250; // ile wiadomości w jednej rozmowie
const LIMIT_TEXT = 2000; // maks. długość wiadomości (limit Discorda)
const LIMIT_LINKS = 50; // ile linków trzymamy w jednej rozmowie
const LINK_RE = /https?:\/\/[^\s<>"'`]+/gi;

/** Rejestruje nasłuch DM (wołane raz z index.js po zalogowaniu). */
function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
  client.on(Events.MessageCreate, onMessage);
}

/** Wyciąga z tekstu wszystkie linki (bez duplikatów, bez końcowej kropki/przecinka). */
function linksOf(text) {
  const found = String(text ?? '').match(LINK_RE) ?? [];
  return [...new Set(found.map((l) => l.replace(/[.,;:!?)\]]+$/, '')))].slice(0, 10);
}

const box = (gid) => {
  const g = db.guild(gid);
  if (!g.dms || typeof g.dms !== 'object') g.dms = {};
  if (!g.dms.users || typeof g.dms.users !== 'object') g.dms.users = {};
  return g.dms.users;
};

const avatarOf = (u) => (u?.displayAvatarURL ? u.displayAvatarURL({ size: 64, extension: 'png' }) : null);

/** Najstarsze rozmowy usuwamy, żeby db.json nie rosło bez końca. */
function prune(users) {
  const ids = Object.keys(users);
  if (ids.length <= LIMIT_CONVOS) return;
  ids.sort((a, b) => (users[b].lastAt ?? 0) - (users[a].lastAt ?? 0));
  for (const id of ids.slice(LIMIT_CONVOS)) delete users[id];
}

/** Dopisuje wiadomość do rozmowy (od użytkownika albo od bota) i zapisuje bazę. */
function addMessage(gid, userId, username, avatar, text, fromBot, extra = {}) {
  if (!gid || !userId) return;
  const users = box(gid);
  const c = (users[userId] ??= { id: userId, username: username || userId, messages: [], unread: 0, lastAt: 0 });
  c.username = username || c.username;
  if (avatar) c.avatar = avatar;
  const msg = { at: Date.now(), bot: !!fromBot, text: String(text ?? '').slice(0, LIMIT_TEXT) };
  const links = Array.isArray(extra.links) ? extra.links.filter(Boolean).slice(0, 10) : linksOf(text);
  if (links.length) msg.links = links;
  if (extra.kind) msg.kind = String(extra.kind).slice(0, 24);
  if (extra.noContent) msg.noContent = true;
  c.messages.push(msg);
  if (c.messages.length > LIMIT_MESSAGES) c.messages.splice(0, c.messages.length - LIMIT_MESSAGES);
  if (links.length) {
    c.links = [...new Set([...(Array.isArray(c.links) ? c.links : []), ...links])].slice(-LIMIT_LINKS);
    c.lastLink = links[links.length - 1];
    c.lastLinkAt = Date.now();
  }
  c.lastAt = Date.now();
  if (!fromBot) c.unread = Math.min(9999, (c.unread ?? 0) + 1);
  prune(users);
  db.save();
}

/**
 * Link ze Steam wysłany zwykłą wiadomością na priv zapisujemy graczowi od razu —
 * bot „widzi” go nawet wtedy, gdy nikt nie kliknął przycisku „Podaj trade link”.
 */
function saveTradeLinkFromDm(user, tradeLink) {
  const u = db.guild(guildId).users[user.id];
  if (!u || !((u.wins ?? 0) > 0 || (u.crates ?? 0) > 0)) return false;
  if (u.tradeLink === tradeLink) return false;
  u.username = user.username;
  u.tradeLink = tradeLink;
  u.tradeLinkAt = Date.now();
  db.save();
  console.log(`[DM] trade link od ${user.username} (${user.id}) zapisany`);
  return true;
}

/** Wiadomość prywatna od użytkownika → zapis w panelu. */
function onMessage(msg) {
  try {
    if (!msg?.author || msg.author.bot) return;
    if (!msg.channel?.isDMBased?.()) return; // tylko priv, nie kanały serwera
    const files = [...(msg.attachments?.values?.() ?? [])].map((a) => a.name || 'plik').slice(0, 6);
    const raw = String(msg.content ?? '').trim();
    // Sam link też jest wiadomością: Discord przysyła podgląd w embedzie, nawet gdy treść jest pusta.
    const embedLinks = [...(msg.embeds ?? [])]
      .map((e) => e?.url || e?.image?.url || e?.thumbnail?.url)
      .filter(Boolean);
    const links = linksOf([raw, ...embedLinks].join(' '));
    const text =
      raw ||
      (embedLinks.length ? `🔗 ${embedLinks[0]}` : '') ||
      (files.length ? `📎 ${files.join(', ')}` : '') ||
      '💬 wiadomość bez treści (włącz „Message Content Intent” w Developer Portal → Bot, żeby widzieć tekst DM)';
    const tradeLink = links.map((l) => normalizeTradeLink(l)).find(Boolean) ?? null;
    if (tradeLink) saveTradeLinkFromDm(msg.author, tradeLink);
    addMessage(guildId, msg.author.id, msg.author.username, avatarOf(msg.author), text, false, {
      links,
      kind: tradeLink ? 'trade' : undefined,
      noContent: !raw,
    });
  } catch (err) {
    console.warn('DM: nie udało się zapisać wiadomości:', err.message);
  }
}

/** Zapisuje w skrzynce DM link podany w okienku „Podaj trade link”. */
function recordTradeLink(user, link) {
  try {
    if (!guildId || !user?.id) return;
    const norm = normalizeTradeLink(link) || String(link ?? '').trim();
    if (!norm) return;
    addMessage(guildId, user.id, user.username, avatarOf(user), `🔗 Trade link z okienka „Podaj trade link”:\n${norm}`, false, {
      links: [norm],
      kind: 'trade',
    });
  } catch (err) {
    console.warn('DM: nie udało się zapisać trade linku:', err.message);
  }
}

/** Wysyła DM w imieniu bota i zapisuje ją w skrzynce panelu. */
async function sendAsBot(userId, text) {
  if (!client) throw new Error('Bot jeszcze nie wystartował.');
  const user = await client.users.fetch(userId).catch(() => null);
  if (!user) throw new Error('Nie znaleziono użytkownika o tym ID.');
  await user.send({ content: String(text).slice(0, LIMIT_TEXT), allowedMentions: { parse: [] } });
  addMessage(guildId, user.id, user.username, avatarOf(user), text, true);
  return user;
}

function web({ page, esc, fmtDate, gid }) {
  const initial = (t) => {
    const s = String(t ?? '').trim();
    return s ? [...s][0].toUpperCase() : '?';
  };

  const CSS = `<style>
.dm-search{display:flex;gap:8px;margin:0 0 14px}
.dm-search input{flex:1;min-width:0}
.dm-search button{flex:none}
.dm-l{display:flex;flex-direction:column;gap:10px;max-height:520px;overflow-y:auto;padding:6px 2px;margin:0 0 18px;scrollbar-width:thin}
.dm-m{max-width:min(680px,86%)}
.dm-m.out{align-self:flex-end;margin-left:auto}
.dm-b{padding:10px 14px;border:1px solid var(--line);border-radius:14px;background:color-mix(in srgb,var(--text) 7%,transparent);font-size:13.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
.dm-m.out .dm-b{border-color:transparent;background:var(--grad);color:#fff;box-shadow:0 14px 28px -18px color-mix(in srgb,var(--accent) 85%,transparent)}
.dm-t{margin-top:5px;font-size:10.5px;letter-spacing:.03em;color:var(--muted);text-align:right}
.dm-m.out .dm-t{color:rgba(255,255,255,.82)}
.dm-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 14px}
.dm-head img{width:42px;height:42px;border-radius:13px;object-fit:cover;border:1px solid var(--line)}
.dm-head .ava{width:42px;height:42px;border-radius:13px;font-size:15px}
.dm-head .dm-nm{min-width:0;line-height:1.3}
.dm-head .dm-nm b{display:block;font-size:15px;font-weight:700}
.dm-head .dm-nm code{font-size:11.5px}
.dm-head .actions{margin-left:auto}
.dm-head .actions form{margin:0}
.dm-unread{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 7px;border-radius:99px;font-size:11px;font-weight:750;color:#fff;background:var(--err);box-shadow:0 6px 14px -8px var(--err)}
.dm-tag{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:99px;font-size:10.5px;font-weight:750;color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,transparent);vertical-align:middle}
.dm-links{display:flex;flex-direction:column;gap:8px}
.dm-links .row{display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--text) 5%,transparent);font-size:12.5px;word-break:break-all}
.dm-links .row b{flex:none;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.dm-links a{color:var(--accent);text-decoration:none}
.dm-links a:hover{text-decoration:underline}
.dm-form textarea{min-height:86px}
</style>`;

  function avatar(c, size) {
    if (c.avatar) {
      return `<img src="${esc(c.avatar)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:${Math.round(size / 3)}px;object-fit:cover;vertical-align:middle">`;
    }
    return `<span class="ava" style="display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:${Math.round(size / 3)}px;font-size:${Math.round(size / 2.6)}px;vertical-align:middle">${esc(initial(c.username))}</span>`;
  }

  function get(session, flash, url) {
    const users = box(gid);
    const all = Object.values(users).sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
    const q = String(url?.searchParams?.get('q') ?? '').trim().toLowerCase();
    const list = q
      ? all.filter(
          (c) =>
            String(c.username ?? '').toLowerCase().includes(q) ||
            String(c.id).includes(q) ||
            (Array.isArray(c.links) && c.links.some((l) => String(l).toLowerCase().includes(q))),
        )
      : all;
    const view = String(url?.searchParams?.get('user') ?? '').trim();
    const cur = (view && users[view]) || null;
    if (cur && (cur.unread ?? 0) > 0) {
      cur.unread = 0; // otwarcie rozmowy = przeczytane
      db.save();
    }
    const unread = all.reduce((n, c) => n + (c.unread ?? 0), 0);
    const total = all.reduce((n, c) => n + (c.messages?.length ?? 0), 0);
    const linkCount = all.reduce((n, c) => n + (Array.isArray(c.links) ? c.links.length : 0), 0);
    const last = all[0]?.lastAt ?? 0;
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;

    const snippet = (c) => {
      const m = c.messages?.[c.messages.length - 1];
      if (!m) return '<span class="muted">—</span>';
      const raw = String(m.text ?? '').replace(/\s+/g, ' ').trim();
      return `${m.bot ? '🤖 ' : ''}${esc(raw.slice(0, 90))}${raw.length > 90 ? '…' : ''}`;
    };

    const rows = list.length
      ? list
          .map(
            (c) => `<tr${cur && cur.id === c.id ? ' style="background:color-mix(in srgb,var(--accent) 10%,transparent)"' : ''}>
<td><div style="display:flex;align-items:center;gap:9px">${avatar(c, 26)}<div style="min-width:0"><b>${esc(c.username ?? c.id)}</b>${Array.isArray(c.links) && c.links.length ? ` <span class="dm-tag">🔗 ${c.links.length}</span>` : ''}<div class="muted" style="font-size:11px"><code>${esc(c.id)}</code></div></div></div></td>
<td>${snippet(c)}</td>
<td>${esc(fmtDate(c.lastAt))}</td>
<td>${(c.unread ?? 0) > 0 ? `<span class="dm-unread">${c.unread}</span>` : '<span class="muted">—</span>'}</td>
<td style="text-align:right"><a href="/dm?user=${encodeURIComponent(c.id)}"><button type="button" class="small">Otwórz</button></a></td>
</tr>`,
          )
          .join('')
      : `<tr><td colspan="5" class="muted">${q ? 'Nic nie znaleziono.' : 'Jeszcze nikt nie napisał do bota na priv.'}</td></tr>`;

    const bubbles = cur
      ? cur.messages?.length
        ? `<div class="dm-l">${cur.messages
            .map(
              (m) => `<div class="dm-m${m.bot ? ' out' : ''}"><div class="dm-b">${esc(m.text)}<div class="dm-t">${m.bot ? '🤖 bot · ' : ''}${Array.isArray(m.links) && m.links.length ? '🔗 · ' : ''}${esc(fmtDate(m.at))}</div></div></div>`,
            )
            .join('')}</div>`
        : '<p class="muted">Brak wiadomości w tej rozmowie.</p>'
      : '';

    const linkRow = (l) => {
      const steam = normalizeTradeLink(l) === l;
      return `<div class="row"><b>${steam ? 'Steam' : 'link'}</b>${
        steam ? `<a href="${esc(l)}" target="_blank" rel="noreferrer noopener">${esc(l)}</a>` : `<code>${esc(l)}</code>`
      }</div>`;
    };

    const linksBlock =
      cur && Array.isArray(cur.links) && cur.links.length
        ? `<section class="card"><h2>🔗 Linki z tej rozmowy <span class="muted" style="font-weight:400;font-size:13px">(${cur.links.length})</span></h2>
<p class="muted">Wszystkie linki, które ${esc(cur.username ?? cur.id)} wysłał botowi na priv — także sam link bez tekstu i trade link z okienka. Trade linki ze Steam otworzysz klikając.</p>
<div class="dm-links">${cur.links
            .slice()
            .reverse()
            .map(linkRow)
            .join('')}</div></section>`
        : '';

    const thread = cur
      ? `<section class="card">
<div class="dm-head">${avatar(cur, 42)}<div class="dm-nm"><b>${esc(cur.username ?? cur.id)}</b><code>${esc(cur.id)}</code></div>
<div class="actions">
<form method="post" action="/dm/send">${csrf}<input type="hidden" name="op" value="read"><input type="hidden" name="user" value="${esc(cur.id)}"><button class="small" type="submit">✅ Przeczytane</button></form>
<form method="post" action="/dm/send">${csrf}<input type="hidden" name="op" value="delete"><input type="hidden" name="user" value="${esc(cur.id)}"><button class="small danger" type="submit">🗑 Usuń rozmowę</button></form>
<a href="/dm"><button type="button" class="small">✕ Zamknij</button></a>
</div></div>
${bubbles}
<form method="post" action="/dm/send" class="dm-form">${csrf}
<input type="hidden" name="op" value="send"><input type="hidden" name="user" value="${esc(cur.id)}">
<label for="dm-reply">Odpowiedz jako bot</label>
<textarea id="dm-reply" name="text" maxlength="${LIMIT_TEXT}" rows="3" placeholder="Napisz wiadomość od bota…" required></textarea>
<div class="actions"><button type="submit">📨 Wyślij DM</button></div>
</form></section>`
      : '';

    return page(
      'Wiadomości DM',
      `${CSS}
<div class="stats">
<div class="stat"><b>${all.length}</b><span>rozmowy na privie</span></div>
<div class="stat"><b>${unread}</b><span>nieprzeczytane wiadomości</span></div>
<div class="stat"><b>${total}</b><span>wiadomości łącznie</span></div>
<div class="stat"><b>${linkCount}</b><span>linków w rozmowach</span></div>
<div class="stat"><b>${last ? esc(fmtDate(last)) : '—'}</b><span>ostatnia wiadomość</span></div>
</div>
${thread}
${linksBlock}
<section class="card"><h2>💬 Co użytkownicy piszą na priv</h2>
<p class="muted">Kliknij „Otwórz”, żeby zobaczyć całą rozmowę i odpisać. Nowe wiadomości pojawiają się tutaj od razu po odświeżeniu strony. Rozmowy z linkami mają znaczek 🔗.</p>
<form class="dm-search" method="get" action="/dm"><input type="search" name="q" value="${esc(url?.searchParams?.get('q') ?? '')}" placeholder="Szukaj po nazwie, ID lub linku…"><button class="small" type="submit">Szukaj</button></form>
<div class="scroll"><table>
<thead><tr><th>Gracz</th><th>Ostatnia wiadomość</th><th>Kiedy</th><th>Nowe</th><th></th></tr></thead>
<tbody>${rows}</tbody>
</table></div></section>
<section class="card"><h2>✍️ Napisz jako bot</h2>
<p class="muted">Nowa wiadomość do dowolnego użytkownika — wystarczy jego ID (Discord: prawy klik na osobę → „Kopiuj ID użytkownika”).</p>
<form method="post" action="/dm/send" class="dm-form">${csrf}
<input type="hidden" name="op" value="send">
<label for="dm-user">ID użytkownika</label>
<input id="dm-user" type="text" name="user" inputmode="numeric" pattern="\\d{15,22}" placeholder="np. 123456789012345678" required>
<label for="dm-new">Treść wiadomości</label>
<textarea id="dm-new" name="text" maxlength="${LIMIT_TEXT}" rows="3" placeholder="Napisz wiadomość od bota…" required></textarea>
<div class="actions"><button type="submit">📨 Wyślij DM</button></div>
</form></section>
<p class="hint">Skrzynka łapie tylko wiadomości prywatne (DM). Bot nie odpowiada automatycznie — piszesz z panelu. Sam link, nawet bez tekstu, zapisze się jako wiadomość i trafi do sekcji „Linki”. Prawidłowy trade link ze Steam wysłany na priv zapisuje się graczowi od razu (zobaczysz go w „Wygrani”). Wiadomości powyżej 250 w jednej rozmowie są przycinane, a rozmowy nieaktywne od dawna znikają po przekroczeniu ${LIMIT_CONVOS}.</p>`,
      { session, flash },
    );
  }

  async function post(form, session) {
    const op = String(form.get('op') ?? 'send').trim();
    const userId = String(form.get('user') ?? '').trim();
    if (!ID_RE.test(userId)) return { to: '/dm', ok: false, msg: 'Podaj poprawne ID użytkownika (15–22 cyfry).' };
    const users = box(gid);

    if (op === 'read' || op === 'delete') {
      if (!users[userId]) return { to: '/dm', ok: false, msg: 'Nie ma takiej rozmowy.' };
      if (op === 'read') {
        users[userId].unread = 0;
        db.save();
        return { to: '/dm', ok: true, msg: 'Rozmowa oznaczona jako przeczytana.', query: { user: userId } };
      }
      delete users[userId];
      db.save();
      return { to: '/dm', ok: true, msg: 'Rozmowa usunięta z panelu (na Discordzie zostaje).' };
    }

    const text = String(form.get('text') ?? '').trim();
    if (!text) return { to: '/dm', ok: false, msg: 'Napisz treść wiadomości.', query: { user: userId } };
    if (text.length > LIMIT_TEXT)
      return { to: '/dm', ok: false, msg: `Za długa wiadomość (maks. ${LIMIT_TEXT} znaków).`, query: { user: userId } };
    try {
      await sendAsBot(userId, text);
      console.log(`[panel] ${session.user} wysłał DM do ${userId}`);
      return { to: '/dm', ok: true, msg: 'Wiadomość wysłana jako bot.', query: { user: userId } };
    } catch (err) {
      return {
        to: '/dm',
        ok: false,
        msg: `Nie udało się wysłać DM: ${String(err?.message ?? err).slice(0, 160)}`,
        query: { user: userId },
      };
    }
  }

  return { get, post };
}

module.exports = { start, web, sendAsBot, recordTradeLink, linksOf };
