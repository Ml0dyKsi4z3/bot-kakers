// panelpro.js: grupowane menu panelu, biblioteka embedów (tworzenie, edycja, usuwanie, wysyłka) i zmiana ikony karty (favicon).
// Samodzielny moduł: index.js woła start(), web.js woła web() oraz decorate().
const crypto = require('node:crypto');
const fs = require('node:fs');
const nodePath = require('node:path');
const db = require('../core/db.js');
const { EmbedBuilder } = require('discord.js');

let client = null;
let guildId = null;

const DATA_DIR = process.env.DATA_DIR || nodePath.join(__dirname, '..', '..', 'data');
const ICON_DIR = nodePath.join(DATA_DIR, 'favicon');
const MAX_ICON = 512 * 1024;
const ICON_FILE_RE = /^icon-[a-f0-9]{16}\.(png|jpg|gif|webp|ico)$/;
const ICON_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon' };
const URL_RE = /^https?:\/\/[^\s"'()<>\\]{1,480}$/;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const newId = () => crypto.randomBytes(5).toString('hex');

function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
}

// =============== menu pogrupowane w kategorie ===============
const NAV_CSS = `
header{position:relative;z-index:100}
nav.ppv{display:flex;flex-direction:column;gap:1px;padding:6px 8px 8px;max-height:calc(100vh - 180px);overflow-y:auto}
nav.ppv .ppv-a,nav.ppv summary{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:9px;color:var(--muted);font-size:13.5px;font-weight:500;cursor:pointer;list-style:none;text-decoration:none}
nav.ppv summary::-webkit-details-marker,nav.ppv summary::marker{display:none;content:""}
nav.ppv .ppv-a:hover,nav.ppv summary:hover{background:color-mix(in srgb,var(--text) 8%,transparent);color:var(--text);text-decoration:none}
nav.ppv .ppv-a.top{font-weight:600}
nav.ppv i{font-style:normal;width:20px;flex:none;text-align:center}
nav.ppv .ppv-l{display:flex;flex-direction:column;gap:1px;margin:2px 0 6px;padding-left:12px;border-left:1px solid color-mix(in srgb,var(--line) 90%,transparent)}
nav.ppv .ppv-h{padding:8px 10px 2px;font-size:10.5px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);opacity:.9}
nav.ppv .ppv-l .ppv-a{font-size:13px;padding:6px 10px}
nav.ppv form{margin:0}
nav.ppv button.ppv-a{background:none;border:0;box-shadow:none;width:100%;text-align:left;font:inherit}
@media(max-width:1020px){nav.ppv{max-height:min(52vh,460px)}}`;

// Menu v2: Serwer (moderacja + levele/logi/powitania), Giwałeje, Embedy, Zaproszenia, Ustawienia (skrzynki + panel + konto).
const MENU_V2 = true;
const HEAD = (t) => ({ heading: t });

function groups(admin) {
  const server = [
    HEAD('Moderacja'),
    ['/mod', 'Przegląd'], ['/mod/cases', 'Sprawy'], ['/mod/users', 'Gracze'], ['/mod/active', 'Aktywne kary'], ['/mod/new', 'Nowa akcja'], ['/mod/settings', 'Ustawienia moderacji'],
  ];
  if (fs.existsSync(nodePath.join(__dirname, 'kitpanel.js'))) {
    server.push(HEAD('Społeczność'), ['/levels', 'Poziomy (levele)'], ['/levels/users', 'Gracze i XP'], ['/levels/settings', 'Ustawienia leveli'], ['/logs', 'Logi serwerowe'], ['/basics', 'Powitania i role']);
  }
  const g = [
    { label: '🏠 Dashboard', links: [['/dashboard', 'Dashboard']] },
    { label: '🎮 OGR', links: [['/ogr', 'Statystyki OGR']] },
    { label: '🎁 Skrzynki', links: [['/crates', 'Przegląd'], ['/crates/settings', 'Ustawienia skrzynek'], ['/crates/embed', 'Embed i wysyłka'], ['/winners', 'Do wysłania'], ['/winners/sent', 'Wysłane skrzynki'], ['/users', 'Gracze']] },
    { label: '📊 Serwer', links: server },
  ];
  if (admin) g.push({ label: '🎉 Giwałeje', links: [['/giveaways', 'Giveaway'], ['/giftcards', 'Giftcardy']] });
  g.push(
    { label: '🧩 Embedy', links: [['/embeds', 'Biblioteka embedów'], ['/embeds/new', 'Nowy embed']] },
    { label: '📨 Zaproszenia', links: [['/invites', 'Zaproszenia'], ['/invites/user', 'Kontrola zaproszeń'], ['/inviteguard', 'Ochrona zaproszeń'], ['/vanity', 'Link vanity']] },
    { label: '🃏 Karta użytkownika', links: [['/card', 'Osoby, które zapraszały'], ['/card/user', 'Karta użytkownika']] },
    { label: '💬 DM', links: [['/dm', 'Wiadomości prywatne']] },
  );
  return g;
}

/** Jedno menu „Ustawienia”: skrzynki, ustawienia panelu (admin) i wszystko z profilu użytkownika. */
function settingsGroup(admin, session) {
  const links = [HEAD('Skrzynki'), ['/', 'Ustawienia skrzynek'], ['/winners', 'Do wysłania'], ['/winners/sent', 'Wysłane skrzynki'], ['/users', 'Gracze']];
  if (admin) links.push(HEAD('Panel'), ['/customize', 'Wygląd'], ['/tests', 'Testy bota'], ['/accounts', 'Konta']);
  links.push(HEAD(`Konto: ${session.user}`), ['/me', 'Moje konto i tło'], { logout: true });
  return { label: '⚙️ Ustawienia', links, right: true };
}

const MENU_CSS = `
nav.pp .ddm .ddh{padding:8px 10px 3px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);opacity:.85}
nav.pp .ddm .ddh:not(:first-child){border-top:1px solid var(--line);margin-top:4px;padding-top:10px}
nav.pp .ddm a{display:block}`;

/** Podmienia płaskie menu na pogrupowane (dropdowny bez JS). */
function decorate(html, session) {
  let out = decorateBase(html, session);
  try {
    // nowy układ: boczne menu, pasek górny, nowy wygląd (panelui.js); w razie błędu zostaje stare menu
    const admin = session?.role === 'admin';
    let panel = {};
    try {
      panel = (guildId && db.settings(guildId).panel) || {};
    } catch { /* domyślny wygląd */ }
    out = require('./panelui.js').apply(out, session, { groups: groups(admin), settings: session ? settingsGroup(admin, session) : null, panel });
  } catch (err) {
    console.warn('panelui: błąd układu, zostaje stare menu:', err.message);
  }
  return require('../themes/xmas.js').inject(out); // motyw świąteczny (jeśli włączony)
}

function decorateBase(html, session) {
  if (!session) return html;
  const admin = session.role === 'admin';
  const csrf = `<input type="hidden" name="csrf" value="${escHtml(session.csrf)}">`;
  const split = (label) => {
    const m = String(label).match(/^(\p{Extended_Pictographic}[\uFE0F]?)\s*(.*)$/u);
    return { icon: m ? m[1] : '', name: m ? m[2] : String(label) };
  };
  const renderLink = (l) => {
    if (Array.isArray(l)) return `<a class="ppv-a" href="${l[0]}">${escHtml(l[1])}</a>`;
    if (l.heading) return `<div class="ppv-h">${escHtml(l.heading)}</div>`;
    return `<form method="post" action="/logout">${csrf}<button class="ppv-a" type="submit">Wyloguj</button></form>`;
  };
  const render = (gr) => {
    const { icon, name } = split(gr.label);
    const one = gr.links.length === 1 && Array.isArray(gr.links[0]) ? gr.links[0] : null;
    if (one) return `<a class="ppv-a top" href="${one[0]}"><i>${escHtml(icon)}</i><span>${escHtml(one[1])}</span></a>`;
    return `<details class="ppg" open><summary><i>${escHtml(icon)}</i><span>${escHtml(name)}</span></summary><div class="ppv-l">${gr.links.map(renderLink).join('')}</div></details>`;
  };
  const items = [...groups(admin), settingsGroup(admin, session)].map(render).join('');
  const nav = `<nav class="ppv" aria-label="Menu główne">${items}</nav>`;
  return html
    .replace(/<form[^>]*action="\/custom-embed"[^>]*>[\s\S]*?<\/form>/, '')
    .replace(/<nav>[\s\S]*?<\/nav>/, () => nav)
    .replace('</head>', () => `<style>${NAV_CSS}${MENU_CSS}</style></head>`);
}

// =============== favicon ===============
const fav = () => {
  const s = db.settings(guildId);
  const p = (s.panel ??= {});
  p.favicon ??= { mode: 'emoji', emoji: '', url: '', file: null, version: 0 };
  return p.favicon;
};

function serveFavicon(res, headers) {
  const f = fav();
  if (f.mode === 'upload' && f.file && ICON_FILE_RE.test(f.file)) {
    const file = nodePath.join(ICON_DIR, f.file);
    if (fs.existsSync(file)) {
      res.writeHead(200, { ...headers, 'Content-Type': ICON_TYPES[f.file.split('.').pop()], 'Cache-Control': 'public, max-age=3600' });
      return fs.createReadStream(file).pipe(res);
    }
  }
  const emoji = f.emoji || db.settings(guildId).panel?.emoji || '🎁';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="50" font-size="80" text-anchor="middle" dominant-baseline="central">${escHtml(emoji)}</text></svg>`;
  res.writeHead(200, { ...headers, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
  res.end(svg);
}

function sniffIcon(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  const h = b.subarray(0, 6).toString('latin1');
  if (h === 'GIF87a' || h === 'GIF89a') return 'gif';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (b.length > 6 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'ico';
  return null;
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let chunks = [];
    let big = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit * 4) return req.destroy();
      if (size > limit) {
        big = true;
        chunks = [];
      } else if (!big) chunks.push(c);
    });
    req.on('end', () => resolve(big ? null : Buffer.concat(chunks)));
    req.on('close', () => resolve(null));
    req.on('error', reject);
  });
}

function parseFilePart(buf, boundary) {
  const delim = Buffer.from('--' + boundary);
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    const next = buf.indexOf(delim, pos + delim.length);
    if (next === -1) break;
    const part = buf.subarray(pos + delim.length + 2, next - 2);
    const headEnd = part.indexOf('\r\n\r\n');
    if (headEnd !== -1) {
      const head = part.subarray(0, headEnd).toString('latin1');
      if (/name="file"/i.test(head) && /filename="/i.test(head)) return part.subarray(headEnd + 4);
    }
    pos = next;
  }
  return null;
}

/** Wgrywanie ikony karty (multipart). Zwraca { to, ok, msg }. */
async function uploadFavicon(req, url, session) {
  const fail = (msg) => ({ to: '/customize', ok: false, msg });
  const given = Buffer.from(url.searchParams.get('csrf') ?? '');
  const want = Buffer.from(session.csrf);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return fail('Nieprawidłowy token formularza. Odśwież stronę.');
  const m = (req.headers['content-type'] ?? '').match(/^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!m) return fail('Nieprawidłowy formularz wysyłania pliku.');
  const buf = await readRaw(req, MAX_ICON + 4096);
  if (!buf) return fail('Plik jest za duży (maksymalnie 512 KB).');
  const data = parseFilePart(buf, m[1] ?? m[2]);
  if (!data || !data.length) return fail('Nie wybrano pliku.');
  if (data.length > MAX_ICON) return fail('Plik jest za duży (maksymalnie 512 KB).');
  const ext = sniffIcon(data);
  if (!ext) return fail('Dozwolone: PNG, ICO, JPG, WEBP, GIF.');
  fs.mkdirSync(ICON_DIR, { recursive: true });
  const file = `icon-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.writeFileSync(nodePath.join(ICON_DIR, file), data);
  const f = fav();
  if (f.file && ICON_FILE_RE.test(f.file)) fs.unlink(nodePath.join(ICON_DIR, f.file), () => {});
  Object.assign(f, { mode: 'upload', file, version: (f.version || 0) + 1 });
  db.save();
  console.log(`[panel] ${session.user} wgrał nową ikonę karty (${ext}, ${data.length} B)`);
  return { to: '/customize', ok: true, msg: 'Ikona karty wgrana i ustawiona.' };
}

// =============== embedy: logika ===============
const embedStore = () => {
  const g = db.guild(guildId);
  g.embeds ??= {};
  return g.embeds;
};

const validUrl = (v) => {
  if (!v) return true;
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

function parseEmbedForm(form) {
  const str = (k) => (form.get(k) ?? '').trim();
  const name = str('name');
  const title = str('title');
  const description = (form.get('description') ?? '').trim();
  const author = str('author');
  const footer = str('footer');
  const color = str('color') || '#5865f2';
  const url = str('url');
  const imageUrl = str('imageUrl');
  const thumbnailUrl = str('thumbnailUrl');
  if (!name || name.length > 60) return { error: 'Nazwa wewnętrzna: 1–60 znaków.' };
  if (!title && !description) return { error: 'Wpisz przynajmniej tytuł albo opis.' };
  if (title.length > 256 || description.length > 4000 || author.length > 256 || footer.length > 2048) return { error: 'Przekroczono limit znaków jednego z pól.' };
  if (!/^#[0-9a-f]{6}$/i.test(color)) return { error: 'Nieprawidłowy kolor.' };
  if (![url, imageUrl, thumbnailUrl].every(validUrl)) return { error: 'Linki muszą być poprawnymi adresami http(s).' };
  const lines = (form.get('fields') ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 25) return { error: 'Embed może mieć maksymalnie 25 pól.' };
  const fields = [];
  for (const line of lines) {
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 2 || !parts[0]) return { error: 'Każde pole musi mieć format: nazwa | treść  (opcjonalnie: | inline).' };
    let rest = parts.slice(1);
    let inline = false;
    if (rest.length >= 2 && rest[rest.length - 1].toLowerCase() === 'inline') {
      inline = true;
      rest = rest.slice(0, -1);
    }
    const value = rest.join('|').trim();
    if (!value || parts[0].length > 256 || value.length > 1024) return { error: 'Nazwa pola (1–256) i treść (1–1024) są wymagane.' };
    fields.push({ name: parts[0], value, inline });
  }
  const total = title.length + description.length + author.length + footer.length + fields.reduce((s, f) => s + f.name.length + f.value.length, 0);
  if (total > 6000) return { error: 'Łączna długość tekstu w embedzie nie może przekraczać 6000 znaków.' };
  return { name, data: { title, description, color: parseInt(color.slice(1), 16), url, author, footer, imageUrl, thumbnailUrl, fields } };
}

function toEmbed(d) {
  const e = new EmbedBuilder().setColor(d.color);
  if (d.title) e.setTitle(d.title);
  if (d.description) e.setDescription(d.description);
  if (d.url) e.setURL(d.url);
  if (d.author) e.setAuthor({ name: d.author });
  if (d.footer) e.setFooter({ text: d.footer });
  if (d.imageUrl) e.setImage(d.imageUrl);
  if (d.thumbnailUrl) e.setThumbnail(d.thumbnailUrl);
  if (d.fields?.length) e.addFields(d.fields);
  return e;
}

async function getChannel(channelId) {
  const guild = client?.guilds.cache.get(guildId);
  if (!guild) throw new Error('Bot nie jest na tym serwerze.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.send) throw new Error('Nie znaleziono kanału tekstowego.');
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const perms = channel.permissionsFor(me);
  const missing = ['ViewChannel', 'SendMessages', 'EmbedLinks'].filter((p) => !perms?.has(p));
  if (missing.length) throw new Error(`bot nie ma uprawnień na tym kanale: ${missing.join(', ')}`);
  return channel;
}

async function sendEmbedTo(rec, channelId) {
  const channel = await getChannel(channelId);
  const msg = await channel.send({ embeds: [toEmbed(rec.data)], allowedMentions: { parse: [] } });
  rec.sent.push({ channelId, messageId: msg.id, sentAt: Date.now() });
  db.save();
  return msg.id;
}

const gone = (err) => [10003, 10008].includes(err?.code); // nieznany kanał / wiadomość

/** Edytuje wszystkie wysłane kopie embeda. Zwraca { ok, fail, removed }. */
async function updateSent(rec) {
  let ok = 0;
  let fail = 0;
  let removed = 0;
  for (const s of [...rec.sent]) {
    try {
      const channel = await client.channels.fetch(s.channelId);
      const msg = await channel.messages.fetch(s.messageId);
      await msg.edit({ embeds: [toEmbed(rec.data)], allowedMentions: { parse: [] } });
      ok++;
    } catch (err) {
      if (gone(err)) {
        rec.sent = rec.sent.filter((x) => x !== s);
        removed++;
      } else fail++;
    }
  }
  db.save();
  return { ok, fail, removed };
}

/** Usuwa wiadomość z Discorda. Zwraca true, jeśli już jej nie ma. */
async function deleteMessage(s) {
  try {
    const channel = await client.channels.fetch(s.channelId);
    const msg = await channel.messages.fetch(s.messageId);
    await msg.delete();
    return true;
  } catch (err) {
    return gone(err);
  }
}

// =============== część dla panelu (web.js) ===============
function web({ page, esc, options, fmtDate, ctx, gid }) {
  guildId ??= gid;
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const msgLink = (s, n) => `<a target="_blank" rel="noreferrer noopener" href="https://discord.com/channels/${esc(guildId)}/${esc(s.channelId)}/${esc(s.messageId)}">#${n}</a>`;
  const hex = (c) => `#${Number(c).toString(16).padStart(6, '0')}`;

  function preview(d) {
    const desc = (d.description ?? '').slice(0, 140);
    return `<div style="border-left:4px solid ${esc(hex(d.color))};background:var(--bg);padding:8px 10px;border-radius:6px;max-width:340px">
      <b>${esc(d.title || '(bez tytułu)')}</b>${desc ? `<div class="muted">${esc(desc)}${(d.description ?? '').length > 140 ? '…' : ''}</div>` : ''}
      ${d.fields?.length ? `<div class="muted">pól: ${d.fields.length}</div>` : ''}${d.imageUrl ? '<div class="muted">🖼 ma obraz</div>' : ''}</div>`;
  }

  async function renderList(session, flash, url) {
    const csrf = csrfOf(session);
    const selectAll = url.searchParams.get('all') === '1';
    const channels = await ctx.listChannels().catch(() => []);
    const all = Object.values(embedStore()).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    const rows = all.length
      ? all
          .map(
            (r) => `<tr>
              <td><input type="checkbox" form="embbulk" name="ids" value="${esc(r.id)}"${selectAll ? ' checked' : ''}></td>
              <td><b>${esc(r.name)}</b><div class="muted">zmieniono: ${esc(fmtDate(r.updatedAt))}</div></td>
              <td>${preview(r.data)}</td>
              <td>${r.sent.length ? r.sent.map((s, i) => msgLink(s, i + 1)).join(' ') : '<span class="muted">nie wysłano</span>'}</td>
              <td><div class="actions">
                <a href="/embeds/edit?id=${esc(r.id)}"><button class="small" type="button">Edytuj</button></a>
                <form method="post" action="/embeds/send" class="row" style="align-items:center">${csrf}<input type="hidden" name="id" value="${esc(r.id)}">
                  <select name="channelId" style="width:150px" required>${options(channels, '', '— kanał —', '#')}</select><button class="small">Wyślij</button></form>
                <form method="post" action="/embeds/delete">${csrf}<input type="hidden" name="id" value="${esc(r.id)}"><label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> ok</label><button class="small danger">Usuń</button></form>
              </div></td></tr>`,
          )
          .join('')
      : '<tr><td colspan="5" class="muted">Brak embedów. Utwórz pierwszy przyciskiem „Nowy embed”.</td></tr>';
    return page(
      'Embedy',
      `<section class="card"><h2>Biblioteka embedów</h2>
        <p><a href="/embeds/new"><button type="button">➕ Nowy embed</button></a></p>
        <form id="embbulk" method="post" action="/embeds/bulk">${csrf}
          <div class="actions" style="margin:8px 0 12px">
            <a href="/embeds?all=1"><button type="button" class="small">Zaznacz wszystko</button></a>
            <a href="/embeds"><button type="button" class="small">Odznacz</button></a>
            <button class="small danger" name="op" value="delete_selected">Usuń zaznaczone</button>
            <button class="small danger" name="op" value="delete_all">Usuń WSZYSTKIE</button>
            <label class="check" style="margin:0"><input type="checkbox" name="deleteMessages" value="1"> usuń też wiadomości z Discorda</label>
            <label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1"> Potwierdzam</label>
          </div>
        </form>
        <div class="scroll"><table><thead><tr><th></th><th>Nazwa</th><th>Podgląd</th><th>Wysłane</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="muted">Usuwanie pojedynczego embeda: zaznacz „ok” przy wierszu. Wiadomości na Discordzie zostają, chyba że użyjesz zbiorczego usuwania z opcją „usuń też wiadomości” albo skasujesz je w edycji.</p>
      </section>`,
      { session, flash },
    );
  }

  async function renderForm(session, flash, rec, previewOverride) {
    const csrf = csrfOf(session);
    const previewData = previewOverride ?? {
      title: rec?.data?.title ?? '', description: rec?.data?.description ?? '', color: rec ? hex(rec.data.color) : '#5865f2',
      url: rec?.data?.url ?? '', author: rec?.data?.author ?? '', footer: rec?.data?.footer ?? '',
      imageUrl: rec?.data?.imageUrl ?? '', thumbnailUrl: rec?.data?.thumbnailUrl ?? '',
      fields: (rec?.data?.fields ?? []).map((f) => ({ name: f.name, value: f.value, inline: f.inline })),
    };
    const channels = await ctx.listChannels().catch(() => []);
    const d = rec?.data ?? { title: '', description: '', color: 0x5865f2, url: '', author: '', footer: '', imageUrl: '', thumbnailUrl: '', fields: [] };
    const fieldsText = (d.fields ?? []).map((f) => `${f.name} | ${f.value}${f.inline ? ' | inline' : ''}`).join('\n');
    const sentBlock = rec?.sent.length
      ? `<section class="card"><h2>Wysłane wiadomości</h2><div class="scroll"><table><thead><tr><th>Link</th><th>Wysłano</th><th></th></tr></thead><tbody>${rec.sent
          .map(
            (s, i) => `<tr><td>${msgLink(s, i + 1)}</td><td>${esc(fmtDate(s.sentAt))}</td>
              <td><form method="post" action="/embeds/unsend">${csrf}<input type="hidden" name="id" value="${esc(rec.id)}"><input type="hidden" name="messageId" value="${esc(s.messageId)}"><button class="small danger">Usuń z Discorda</button></form></td></tr>`,
          )
          .join('')}</tbody></table></div></section>`
      : '';
    return page(
      rec ? 'Edycja embeda' : 'Nowy embed',
      `<div class="eb"><div class="eb-form"><form class="card" method="post" action="/embeds/save">${csrf}${rec ? `<input type="hidden" name="id" value="${esc(rec.id)}">` : ''}
        <h2>${rec ? `Edycja: ${esc(rec.name)}` : 'Nowy embed'}</h2>
        <label for="ename">Nazwa wewnętrzna (widzisz ją tylko w panelu)</label>
        <input id="ename" type="text" name="name" maxlength="60" value="${esc(rec?.name ?? '')}" required>
        <label for="etitle">Tytuł</label><input id="etitle" type="text" name="title" maxlength="256" value="${esc(d.title)}">
        <label for="edesc">Opis</label><textarea id="edesc" name="description" rows="6" maxlength="4000">${esc(d.description)}</textarea>
        <div class="grid">
          <div><label for="ecolor">Kolor</label><input id="ecolor" type="color" name="color" value="${esc(hex(d.color))}"></div>
          <div><label for="eauthor">Autor</label><input id="eauthor" type="text" name="author" maxlength="256" value="${esc(d.author)}"></div>
          <div><label for="efooter">Stopka</label><input id="efooter" type="text" name="footer" maxlength="2048" value="${esc(d.footer)}"></div>
        </div>
        <label for="eurl">Link tytułu</label><input id="eurl" type="text" name="url" placeholder="https://..." value="${esc(d.url)}">
        <div class="grid">
          <div><label for="eimg">Duży obraz (URL)</label><input id="eimg" type="text" name="imageUrl" placeholder="https://..." value="${esc(d.imageUrl)}"></div>
          <div><label for="ethumb">Miniatura (URL)</label><input id="ethumb" type="text" name="thumbnailUrl" placeholder="https://..." value="${esc(d.thumbnailUrl)}"></div>
        </div>
        <label for="efields">Pola</label>
        <textarea id="efields" name="fields" rows="5" placeholder="Nazwa pola | jego treść&#10;Drugie pole | treść | inline">${esc(fieldsText)}</textarea>
        <span class="hint">Jedno pole w linii: nazwa | treść. Dopisz „| inline”, żeby pola stały obok siebie. Maks. 25 pól.</span>
        <div class="grid">
          ${rec?.sent.length ? '<div><label class="check"><input type="checkbox" name="updateSent" value="1" checked> Zaktualizuj też wysłane wiadomości na Discordzie</label></div>' : ''}
          <div><label for="esend">Wyślij po zapisaniu na kanał (opcjonalnie)</label><select id="esend" name="sendTo">${options(channels, '', '— nie wysyłaj —', '#')}</select></div>
        </div>
        <div style="margin-top:20px"><button>${rec ? 'Zapisz zmiany' : 'Zapisz embed'}</button> <button type="submit" formmethod="get" formaction="/embeds/preview" formtarget="_self">👁️ Odśwież podgląd</button> <a href="/embeds">← wróć do listy</a></div>
      </form>${sentBlock}</div>${require('./embedpreview.js').card(previewData)}</div>`,
      { session, flash },
    );
  }

  async function get(path, url, session, flash) {
    if (path === '/embeds') return renderList(session, flash, url);
    if (path === '/embeds/preview') {
      const q = url.searchParams;
      const previewData = {
        title: q.get('title') ?? '', description: q.get('description') ?? '', color: /^#[0-9a-f]{6}$/i.test(q.get('color') ?? '') ? q.get('color') : '#5865f2',
        url: q.get('url') ?? '', author: q.get('author') ?? '', footer: q.get('footer') ?? '',
        imageUrl: q.get('imageUrl') ?? '', thumbnailUrl: q.get('thumbnailUrl') ?? '',
        fields: (q.get('fields') ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split('|').map((x) => x.trim()); return { name: p[0] ?? '', value: p.slice(1).join(' | '), inline: /inline$/i.test(p[p.length - 1] ?? '') }; }),
      };
      return renderForm(session, flash, null, previewData);
    }
    if (path === '/embeds/new') return renderForm(session, flash, null);
    if (path === '/embeds/edit') {
      const rec = embedStore()[url.searchParams.get('id') ?? ''];
      return rec ? renderForm(session, flash, rec) : null;
    }
    return null;
  }

  async function deleteRecords(recs, withMessages) {
    let msgs = 0;
    for (const rec of recs) {
      if (withMessages) for (const s of rec.sent) if (await deleteMessage(s)) msgs++;
      delete embedStore()[rec.id];
    }
    db.save();
    return msgs;
  }

  async function post(path, form) {
    const str = (k) => (form.get(k) ?? '').trim();
    const bad = (msg, to = '/embeds') => ({ to, ok: false, msg });
    const ok = (msg, to = '/embeds') => ({ to, ok: true, msg });

    switch (path) {
      case '/customize/favicon': {
        const mode = str('mode');
        const emoji = str('emoji');
        const iconUrl = str('url');
        const f = fav();
        if (!['emoji', 'url', 'upload'].includes(mode)) return bad('Nieznane źródło ikony.', '/customize');
        if ([...emoji].length > 8) return bad('Emoji: maksymalnie 8 znaków.', '/customize');
        if (mode === 'url' && !URL_RE.test(iconUrl)) return bad('Link do ikony musi zaczynać się od http(s):// i nie może mieć spacji, cudzysłowów ani nawiasów.', '/customize');
        if (mode === 'upload' && !(f.file && fs.existsSync(nodePath.join(ICON_DIR, f.file)))) return bad('Najpierw wgraj plik z ikoną.', '/customize');
        Object.assign(f, { mode, emoji, url: iconUrl, version: (f.version || 0) + 1 });
        db.save();
        return ok('Zapisano ikonę karty. Odśwież stronę (Ctrl+F5), żeby ją zobaczyć.', '/customize');
      }
      case '/embeds/save': {
        const parsed = parseEmbedForm(form);
        const id = str('id');
        const back = id ? `/embeds/edit?id=${encodeURIComponent(id)}` : '/embeds/new';
        if (parsed.error) return bad(parsed.error, back);
        let rec = id ? embedStore()[id] : null;
        if (id && !rec) return bad('Nie znaleziono embeda.');
        if (!rec) {
          rec = { id: newId(), createdAt: Date.now(), sent: [] };
          embedStore()[rec.id] = rec;
        }
        rec.name = parsed.name;
        rec.data = parsed.data;
        rec.updatedAt = Date.now();
        db.save();
        const notes = ['Zapisano.'];
        if (id && form.get('updateSent') === '1' && rec.sent.length) {
          const r = await updateSent(rec);
          notes.push(`Zaktualizowano wiadomości: ${r.ok}${r.fail ? `, błędy: ${r.fail}` : ''}${r.removed ? `, nieistniejące pominięto: ${r.removed}` : ''}.`);
        }
        const sendTo = str('sendTo');
        if (sendTo) {
          const channels = await ctx.listChannels().catch(() => []);
          if (!channels.some((c) => c.id === sendTo)) notes.push('Nie wysłano: zły kanał.');
          else {
            try {
              await sendEmbedTo(rec, sendTo);
              notes.push('Wysłano na kanał.');
            } catch (err) {
              notes.push(`Nie udało się wysłać: ${err.message}`);
            }
          }
        }
        return ok(notes.join(' '), `/embeds/edit?id=${encodeURIComponent(rec.id)}`);
      }
      case '/embeds/send': {
        const rec = embedStore()[str('id')];
        if (!rec) return bad('Nie znaleziono embeda.');
        const channelId = str('channelId');
        const channels = await ctx.listChannels().catch(() => []);
        if (!channels.some((c) => c.id === channelId)) return bad('Wybierz poprawny kanał.');
        try {
          await sendEmbedTo(rec, channelId);
        } catch (err) {
          return bad(`Nie udało się wysłać: ${err.message}`);
        }
        return ok('Embed wysłany!');
      }
      case '/embeds/delete': {
        const rec = embedStore()[str('id')];
        if (!rec) return bad('Nie znaleziono embeda.');
        if (form.get('confirm') !== '1') return bad('Zaznacz „ok” przy wierszu, żeby usunąć embed.');
        await deleteRecords([rec], false);
        return ok('Embed usunięty z biblioteki (wiadomości na Discordzie zostały).');
      }
      case '/embeds/unsend': {
        const rec = embedStore()[str('id')];
        const back = `/embeds/edit?id=${encodeURIComponent(str('id'))}`;
        if (!rec) return bad('Nie znaleziono embeda.');
        const s = rec.sent.find((x) => x.messageId === str('messageId'));
        if (!s) return bad('Nie znaleziono wiadomości.', back);
        if (!(await deleteMessage(s))) return bad('Nie udało się usunąć wiadomości z Discorda (brak uprawnień?).', back);
        rec.sent = rec.sent.filter((x) => x !== s);
        db.save();
        return ok('Wiadomość usunięta z Discorda.', back);
      }
      case '/embeds/bulk': {
        const op = str('op');
        if (form.get('confirm') !== '1') return bad('Zaznacz „Potwierdzam”, żeby usunąć.');
        const all = Object.values(embedStore());
        let targets;
        if (op === 'delete_all') targets = all;
        else if (op === 'delete_selected') {
          const ids = new Set(form.getAll('ids'));
          targets = all.filter((r) => ids.has(r.id));
          if (!targets.length) return bad('Nic nie zaznaczono.');
        } else return bad('Nieznana akcja.');
        const msgs = await deleteRecords(targets, form.get('deleteMessages') === '1');
        console.log(`[panel] usunięto embedy: ${targets.length}`);
        return ok(`Usunięto embedów: ${targets.length}${form.get('deleteMessages') === '1' ? `, wiadomości z Discorda: ${msgs}` : ''}.`);
      }
      default:
        return null;
    }
  }

  /** Dodatkowe karty na stronie „Wygląd”: ikona karty w przeglądarce. */
  function customizeExtra(session) {
    const csrf = csrfOf(session);
    const f = fav();
    const sel = (v) => (f.mode === v ? ' selected' : '');
    const hasFile = f.file && fs.existsSync(nodePath.join(ICON_DIR, f.file));
    return `
      <form class="card" method="post" action="/customize/favicon">${csrf}
        <h2>Ikona karty w przeglądarce (favicon)</h2>
        <p class="muted">Aktualna: <img src="/favicon?v=${esc(f.version || 0)}" width="24" height="24" alt="" style="vertical-align:middle"></p>
        <div class="grid">
          <div><label for="fmode">Źródło ikony</label>
            <select id="fmode" name="mode">
              <option value="emoji"${sel('emoji')}>Emoji</option>
              <option value="url"${sel('url')}>Link do obrazka</option>
              ${hasFile ? `<option value="upload"${sel('upload')}>Wgrany plik</option>` : ''}
            </select></div>
          <div><label for="femoji">Emoji (puste = emoji z nagłówka panelu)</label>
            <input id="femoji" type="text" name="emoji" maxlength="8" value="${esc(f.emoji ?? '')}"></div>
          <div><label for="furl">Link do obrazka (tryb „Link”)</label>
            <input id="furl" type="text" name="url" placeholder="https://..." value="${esc(f.url ?? '')}"></div>
        </div>
        <div style="margin-top:16px"><button>Zapisz ikonę</button></div>
      </form>
      <form class="card" method="post" action="/customize/favicon-upload?csrf=${esc(session.csrf)}" enctype="multipart/form-data">
        <h2>Wgraj własną ikonę</h2>
        <input type="file" name="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/jpeg,image/webp,image/gif" required>
        <span class="hint">PNG, ICO, JPG, WEBP lub GIF, maks. 512 KB (najlepiej kwadratowy, np. 64×64). Plik zapisuje się na serwerze bota.</span>
        <div style="margin-top:16px"><button>Wgraj i ustaw</button></div>
      </form>`;
  }

  return { get, post, serveFavicon, uploadFavicon, customizeExtra: (session) => customizeExtra(session) + require('../themes/xmas.js').card(session, esc) };
}

module.exports = { start, web, decorate };
