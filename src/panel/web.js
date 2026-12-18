// Panel admina w przeglądarce. Wbudowany moduł http – zero zewnętrznych zależności.
// Moduł nie zna discord.js: wszystko, co dotyczy Discorda, dostaje przez obiekt `ctx`:
//   ctx.guildId
//   ctx.listChannels()        -> Promise<{id, name}[]>
//   ctx.listRoles()           -> Promise<{id, name}[]>
//   ctx.sendEmbed(channelId)  -> Promise<void>   (rzuca Error z komunikatem)
//   ctx.refreshPublic()       -> Promise<void>
//   ctx.resolveUsername(id)   -> Promise<string|null>
const http = require('node:http');
const crypto = require('node:crypto');
const db = require('../core/db.js');
const { isTradeLink } = require('../core/trade.js');
const accounts = require('./accounts.js');
const fs = require('node:fs');
const nodePath = require('node:path');
const BG_DIR = nodePath.join(process.env.DATA_DIR || nodePath.join(__dirname, '..', '..', 'data'), 'backgrounds'); // wgrane tła (w wolumenie)
const MAX_UPLOAD = 5 * 1024 * 1024;
const BG_FILE_RE = /^[a-f0-9]{24}\.(jpg|png|gif|webp)$/;
const BG_TYPES = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const TZ = process.env.TZ || 'Europe/Warsaw';

const sessions = new Map(); // sid -> { csrf, expires }
const failedLogins = new Map(); // ip -> { count, resetAt }

// ---------- pomocnicze ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

const fmtDate = (ts) =>
  ts
    ? new Date(ts).toLocaleString('pl-PL', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' })
    : '—';

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function readBody(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Zbyt duże żądanie'), { status: 413 }));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

const SEC_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

const BG_URL_RE = /^https?:\/\/[^\s"'()<>\\]{1,480}$/;
const validBgImage = (p) =>
  typeof p?.bgImage === 'string' && (BG_URL_RE.test(p.bgImage) || /^\/bg\/[a-f0-9]{24}\.(jpg|png|gif|webp)$/.test(p.bgImage)) ? p.bgImage : '';
function cspHeader() {
  const img = " img-src 'self' https: http:;";
  return "default-src 'none'; style-src 'unsafe-inline';" + img + " form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
}
function bgCss(p) {
  const image = validBgImage(p);
  const color = /^#[0-9a-f]{6}$/i.test(p.bgColor ?? '') ? p.bgColor : '';
  const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d));
  const dim = num(p.bgDim, 40, 0, 90) / 100;
  const opacity = num(p.cardOpacity, 90, 30, 100);
  let css = '';
  if (color) css += `body{background:${color}}`;
  if (image) {
    const shade = p.theme === 'light' ? '255,255,255' : '0,0,0';
    css += `body{background:linear-gradient(rgba(${shade},${dim}),rgba(${shade},${dim})),url("${image}") center/cover fixed no-repeat}`;
    if (opacity < 100) css += `body{--cardalpha:${opacity}%}`;
  }
  return css;
}

// Wygląd widziany przez konkretnego użytkownika: jego własne tło (jeśli ustawił) albo domyślne z ustawień panelu.
function effectivePanel(session) {
  const base = panelCfg();
  if (!GID || !session?.user) return base;
  const all = db.guild(GID).accounts;
  const pr = Object.hasOwn(all, session.user) ? all[session.user].prefs : null;
  if (!pr || pr.bgMode !== 'custom') return base;
  return { ...base, bgImage: pr.bgImage ?? '', bgColor: pr.bgColor ?? '', bgDim: pr.bgDim ?? 40, cardOpacity: pr.cardOpacity ?? 90 };
}

function faviconHref(p) {
  const f = p?.favicon;
  if (f?.mode === 'url' && typeof f.url === 'string' && BG_URL_RE.test(f.url)) return f.url;
  return '/favicon?v=' + (Number(f?.version) || 0);
}

function send(res, status, body, headers = {}) {
  // nagłówek strony (nazwa panelu) jest klikalny i prowadzi na Dashboard
  if (typeof body === 'string' && !body.includes('brand-link') && !body.includes('id="panelui"')) {
    const linked = body.replace(/(<header[\s\S]*?<h1[^>]*>)([\s\S]*?)(<\/h1>)/, (m, a, b, c) => `${a}<a class="brand-link" href="/dashboard" title="Przejdź do Dashboardu">${b}</a>${c}`);
    if (linked !== body) body = linked.replace('</head>', () => '<style>.brand-link{color:inherit;text-decoration:none}.brand-link:hover{opacity:.82;color:inherit}</style></head>');
  }
  // nowy wygląd panelu (panelui.js): doklejany do każdej strony HTML tuż przed </head>
  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id="panelui"')) {
    body = require('./panelui.js').inject(body, panelCfg());
  }
  // awaryjnie: pionowa lista kategorii, niezależnie od wersji menu (uiforce.js)
  if (typeof body === 'string' && body.includes('</head>') && !body.includes('id="ui-vert"')) {
    body = body.replace('</head>', () => `<style id="ui-vert">${require('./uiforce.js').css()}</style></head>`);
  }
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...SEC_HEADERS, 'Content-Security-Policy': cspHeader(), ...headers });
  res.end(body);
}

function redirect(res, location, headers = {}) {
  res.writeHead(303, { Location: location, ...SEC_HEADERS, ...headers });
  res.end();
}

/** Przekierowanie z komunikatem (flash) w query stringu – zawsze escapowany przy wyświetlaniu. */
function back(res, path, ok, text, extra = {}) {
  const p = new URLSearchParams(extra);
  p.set('ok', ok ? '1' : '0');
  p.set('msg', String(text).slice(0, 300));
  redirect(res, `${path}?${p}`);
}

// ---------- wygląd ----------
const CSS = `
:root{color-scheme:dark;--bg:#0f1115;--card:#171a21;--line:#272b35;--text:#e6e8ee;--muted:#8b93a7;--accent:#5865f2;--ok:#2ea043;--err:#e5484d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 24px;border-bottom:1px solid var(--line);background:var(--card)}
h1{font-size:18px;margin:0}
h2{font-size:16px;margin:0 0 14px}
nav{display:flex;gap:18px;align-items:center}
nav form{margin:0}
nav a,button.link{color:var(--muted);text-decoration:none;background:none;border:0;font:inherit;font-weight:400;cursor:pointer;padding:0}
nav a:hover,button.link:hover{color:var(--text);filter:none}
main{max-width:980px;margin:0 auto;padding:24px;display:grid;gap:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin:0}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.stat{background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.stat b{display:block;font-size:22px}
.stat span{color:var(--muted);font-size:13px}
label{display:block;font-weight:600;margin:14px 0 6px}
.hint{display:block;color:var(--muted);font-size:13px;font-weight:400;margin-top:4px}
input[type=text],input[type=number],input[type=password],select,textarea{width:100%;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:9px 11px;font:inherit}
textarea{resize:vertical}
input[type=color]{width:56px;height:38px;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:2px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 16px}
.check{display:flex;gap:10px;align-items:center;margin:14px 0 0;font-weight:600}
.check input{width:18px;height:18px}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer}
button:hover{filter:brightness(1.1)}
button.danger{background:var(--err)}
button.small{padding:4px 10px;font-size:13px;background:#2a2f3a}
.flash{padding:12px 16px;border-radius:10px;border:1px solid}
.flash.ok{border-color:var(--ok);background:#10231a}
.flash.err{border-color:var(--err);background:#2a1315}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
th{color:var(--muted);font-size:13px;font-weight:600}
.actions{display:flex;gap:6px;flex-wrap:wrap}
.actions form{margin:0}
.muted{color:var(--muted)}
.row{display:flex;gap:12px;align-items:end;flex-wrap:wrap}
.row>div{flex:1;min-width:150px}
.login{max-width:360px;margin:12vh auto}
code{background:var(--bg);padding:1px 6px;border-radius:6px;font-size:13px}
a{color:#8fa0ff}
.scroll{overflow-x:auto}
.break{word-break:break-all}
`;

let GID = null; // ustawiane w startWeb – potrzebne do odczytu personalizacji
const THEMES = {
  dark: '',
  light: ':root{color-scheme:light;--bg:#f4f5f8;--card:#fff;--line:#dde0e8;--text:#1c1f26;--muted:#5d6579}.flash.ok{background:#e6f6ec}.flash.err{background:#fdecee}button.small{background:#e6e8ef;color:#1c1f26}a{color:#3b4bd6}',
  amoled: ':root{--bg:#000;--card:#0a0a0a;--line:#1c1c1c}',
};
const panelCfg = () => (GID ? db.settings(GID).panel : db.DEFAULT_SETTINGS.panel);
function themeCss(p) {
  const accent = /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : '#5865f2';
  const radius = Math.min(24, Math.max(0, Number(p.radius) || 0));
  const width = Math.min(1600, Math.max(700, Number(p.width) || 980));
  return `${THEMES[p.theme] ?? ''}:root{--accent:${accent}}.card,.stat,.flash{border-radius:${radius}px}button,input,select,textarea{border-radius:${Math.min(radius, 10)}px}main{max-width:${width}px}${bgCss(p)}`;
}

const PANEL_BRAND = 'Herbatniki Panel Serwer Discord';

/** Podmienia nazwę w górnym pasku (h1) i w tytule karty przeglądarki. */
function rebrand(html) {
  return html
    .replace(/(<header[\s\S]*?)<h1([^>]*)>[\s\S]*?<\/h1>/, (m, a, b) => `${a}<h1${b}>${PANEL_BRAND}</h1>`)
    .replace(/<title>([^<]*?) · [^<]*<\/title>/, (m, a) => `<title>${a} · ${PANEL_BRAND}</title>`);
}

function page(title, content, opts = {}) {
  return rebrand(require('./panelpro.js').decorate(pageBase(title, content, opts), opts.session)); // menu w kategoriach
}

function pageBase(title, content, { session, flash, refresh } = {}) {
  const p = effectivePanel(session);
  const admin = session?.role === 'admin';
  const nav = session
    ? `<nav><a href="/">Panel</a><a href="/winners">Wygrani</a><a href="/users">Gracze</a><a href="/invites">Zaproszenia</a><a href="/dm">💬 DM</a>${
         admin ? '<a href="/customize">Wygląd</a><a href="/accounts">Konta</a><a href="/giveaways">Giveaway</a><a href="/giftcards">Giftcardy</a>' : ''
       }<a href="/me" title="Twoje konto">👤 ${esc(session.user)}</a>
       <form method="post" action="/logout"><input type="hidden" name="csrf" value="${esc(session.csrf)}"><button class="link">Wyloguj</button></form></nav>`
    : '';
  const flashHtml = flash ? `<div class="flash ${flash.ok ? 'ok' : 'err'}">${esc(flash.text)}</div>` : '';
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">${refresh ? `\n<meta http-equiv="refresh" content="${Number(refresh)}">` : ''}
<link rel="icon" href="${esc(faviconHref(p))}">
<title>${esc(title)} · ${esc(p.title)}</title><style>${CSS}${themeCss(p)}</style></head>
<body><header><h1>${esc(p.emoji)} ${esc(p.title)}</h1>${nav}</header><main>${flashHtml}${content}</main></body></html>`;
}

const options = (items, selected, emptyLabel, prefix = '') =>
  `<option value="">${esc(emptyLabel)}</option>` +
  items
    .map((i) => `<option value="${esc(i.id)}"${i.id === selected ? ' selected' : ''}>${esc(prefix + i.name)}</option>`)
    .join('') +
  (selected && !items.some((i) => i.id === selected)
    ? `<option value="${esc(selected)}" selected>(nieznane: ${esc(selected)})</option>`
    : '');

// ---------- serwer ----------
function startWeb(ctx, { password, port, host, secureCookie, trustProxy }) {
  const gid = ctx.guildId;
  GID = gid;
  const gw = require('../economy/giveaways.js').web({ page, esc, options, fmtDate, ctx, gid });
  const pp = require('./panelpro.js').web({ page, esc, options, fmtDate, ctx, gid });
  const eb = require('./embedbuttons.js').web({ esc, options, ctx, gid });
  const wn = require('../economy/winners.js').web({ page, esc, options, fmtDate, ctx, gid });
  const dash = require('./dashboard.js').web({ page, esc, fmtDate, gid });
  const md = require('../moderation/modpanel.js').web({ page, esc, options, fmtDate, ctx, gid });
  const crt = require('../economy/crates.js').web({ page, esc, options, fmtDate, ctx, gid });
  const kit = require('./kitpanel.js').web({ page, esc, options, fmtDate, ctx, gid });
  const ig = require('../discord/inviteguard.js').web({ page, esc, options, fmtDate, ctx, gid });
  const ic = require('../discord/invitecontrol.js').web({ page, esc, options, fmtDate, ctx, gid });
  const uc = require('./usercard.js').web({ page, esc, fmtDate, gid });
  const dm = require('./dminbox.js').web({ page, esc, fmtDate, gid });
  const vn = require('./vanity.js').web({ page, esc, fmtDate, gid });
  const ogr = require('./ogr.js').web({ page, esc, fmtDate, gid });
  if (accounts.bootstrap(gid, password)) console.log('[panel] utworzono konto „admin” (hasło z ADMIN_PASSWORD). Kolejne konta dodasz w panelu → Konta.');

  setInterval(() => {
    const now = Date.now();
    for (const [sid, s] of sessions) if (s.expires < now) sessions.delete(sid);
    for (const [ip, f] of failedLogins) if (f.resetAt < now) failedLogins.delete(ip);
  }, 10 * 60 * 1000).unref();

  function clientIp(req) {
    if (trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      if (fwd) return String(fwd).split(',').pop().trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  function getSession(req) {
    const sid = parseCookies(req.headers.cookie).sid;
    const s = sid && sessions.get(sid);
    if (!s) return null;
    if (s.expires < Date.now()) {
      sessions.delete(sid);
      return null;
    }
    return { sid, ...s };
  }

  const cookie = (value, maxAge) =>
    `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;

  // ----- strony -----
  function loginPage(error) {
    return page(
      'Logowanie',
      `<form class="card login" method="post" action="/login">
        <h2>Zaloguj się</h2>
        ${error ? `<div class="flash err">${esc(error)}</div>` : ''}
        <label for="username">Login</label>
        <input id="username" type="text" name="username" autocomplete="username" autofocus required>
        <label for="password">Hasło</label>
        <input id="password" type="password" name="password" autocomplete="current-password" required>
        <div style="margin-top:16px"><button>Zaloguj</button></div>
      </form>`,
    );
  }

  async function renderDashboard(session, flash) {
    const s = db.settings(gid);
    const st = db.stats(gid);
    const [channels, roles] = await Promise.all([
      ctx.listChannels().catch(() => []),
      ctx.listRoles().catch(() => []),
    ]);
    const rate = st.attempts ? `${((st.wins / st.attempts) * 100).toFixed(1)}%` : '—';
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const color = `#${Number(s.embed.color).toString(16).padStart(6, '0')}`;
    const pool = db.pool(gid);
    const users = db.guild(gid).users;
    const winners = Object.values(users).filter((u) => (u.wins ?? 0) > 0 || u.tradeLink);
    const withLink = winners.filter((u) => isTradeLink(u.tradeLink)).length;
    const msgLink = s.panelMessage
      ? `<a target="_blank" rel="noreferrer noopener" href="https://discord.com/channels/${esc(gid)}/${esc(
          s.panelMessage.channelId,
        )}/${esc(s.panelMessage.messageId)}">otwórz wysłany embed w Discordzie</a>`
      : '<span class="muted">Embed nie został jeszcze wysłany.</span>';

    const topRows = st.top.length
      ? st.top
          .map(
            (t) =>
              `<tr><td>${esc(users[t.id]?.username ?? 'nieznany')} <span class="muted"><code>${esc(t.id)}</code></span></td><td>${t.crates}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="2" class="muted">Nikt jeszcze nie wylosował skrzynki.</td></tr>';

    return page(
      'Panel',
      `
      <section class="card"><h2>Statystyki</h2>
        <div class="stats">
          <div class="stat"><b>${st.players}</b><span>graczy, którzy kliknęli</span></div>
          <div class="stat"><b>${st.attempts}</b><span>prób łącznie</span></div>
          <div class="stat"><b>${st.wins}</b><span>wylosowanych skrzynek</span></div>
          <div class="stat"><b>${rate}</b><span>skuteczność (cel: ${esc(s.chance)}%)</span></div>
          <div class="stat"><b>${st.crates}</b><span>skrzynek w obiegu</span></div>
          <div class="stat"><b>${pool.limited ? `${pool.remaining} / ${pool.limit}` : '∞'}</b><span>pozostała pula${pool.limited ? '' : ' (bez limitu)'}</span></div>
          <div class="stat"><b><a href="/winners">${withLink} / ${winners.length}</a></b><span>wygranych podało trade link</span></div>
        </div>
      </section>

      <form class="card" method="post" action="/settings">${csrf}
        <h2>Ustawienia</h2>
        <label class="check"><input type="checkbox" name="enabled" value="1"${s.enabled ? ' checked' : ''}> Skrzynki włączone</label>
        <label class="check"><input type="checkbox" name="tradeLinkDm" value="1"${s.tradeLinkDm ? ' checked' : ''}> Wysyłaj zwycięzcom DM z prośbą o trade link</label>
        <div class="grid">
          <div><label for="chance">Szansa na skrzynkę (%)</label>
            <input id="chance" type="text" inputmode="decimal" name="chance" value="${esc(s.chance)}" required>
            <span class="hint">0–100, do 2 miejsc po przecinku.</span></div>
          <div><label for="days">Kto jest „nowy” (dni od dołączenia)</label>
            <input id="days" type="number" name="newMemberDays" min="1" max="3650" value="${esc(s.newMemberDays)}" required>
            <span class="hint">Klikać mogą tylko osoby, które dołączyły nie dawniej niż X dni temu.</span></div>
          <div><label for="attempts">Prób na osobę</label>
            <input id="attempts" type="number" name="maxAttempts" min="1" max="1000" value="${esc(s.maxAttempts)}" required>
            <span class="hint">Liczone na stałe (po ID konta).</span></div>
          <div><label for="pool">Pula skrzynek (łącznie)</label>
            <input id="pool" type="number" name="poolLimit" min="0" max="1000000" value="${esc(s.poolLimit ?? '')}" placeholder="bez limitu">
            <span class="hint">Puste = bez limitu. Wylosowano z puli: ${pool.given}, zostało: ${pool.limited ? pool.remaining : '∞'}. Skrzynki dodane ręcznie w panelu nie zmniejszają puli.</span>
            <label class="check"><input type="checkbox" name="resetPool" value="1"> Wyzeruj licznik puli (zacznij od nowa)</label></div>
        </div>
        <div class="grid">
          <div><label for="log">Kanał logów</label>
            <select id="log" name="logChannelId">${options(channels, s.logChannelId, '— brak logów —', '#')}</select></div>
          <div><label for="role">Rola za wylosowanie skrzynki</label>
            <select id="role" name="rewardRoleId">${options(roles, s.rewardRoleId, '— bez roli —', '@')}</select>
            <span class="hint">Rola bota musi być wyżej niż ta rola.</span></div>
        </div>

        <h2 style="margin-top:26px">Wygląd embeda</h2>
        <label for="title">Tytuł</label>
        <input id="title" type="text" name="title" maxlength="256" value="${esc(s.embed.title)}" required>
        <label for="description">Opis</label>
        <textarea id="description" name="description" rows="6" maxlength="3500" required>${esc(s.embed.description)}</textarea>
        <span class="hint">Możesz użyć <code>{chance}</code> (szansa) i <code>{days}</code> (liczba dni).</span>
        <div class="grid">
          <div><label for="btn">Napis na przycisku</label>
            <input id="btn" type="text" name="buttonLabel" maxlength="80" value="${esc(s.embed.buttonLabel)}" required></div>
          <div><label for="color">Kolor</label><input id="color" type="color" name="color" value="${esc(color)}"></div>
        </div>
        <div style="margin-top:20px"><button>Zapisz ustawienia</button></div>
      </form>

      <form class="card" method="post" action="/send-embed">${csrf}
        <h2>Wyślij embed na kanał</h2>
        <div class="row">
          <div><label for="ch">Kanał</label>
            <select id="ch" name="channelId" required>${options(channels, s.panelMessage?.channelId, '— wybierz kanał —', '#')}</select></div>
          <button>${s.panelMessage ? 'Wyślij ponownie (usuwa stary)' : 'Wyślij embed'}</button>
        </div>
        <p class="muted">${msgLink}</p>
      </form>

      <form class="card" method="post" action="/custom-embed">${csrf}
        <h2>Stwórz własny embed</h2>
        <p class="muted">Wyślij niezależny embed na dowolny kanał tekstowy. Nie zmienia on embeda ze skrzynkami.</p>
        <label for="customChannel">Kanał docelowy</label>
        <select id="customChannel" name="channelId" required>${options(channels, '', '— wybierz kanał —', '#')}</select>
        <label for="customTitle">Tytuł</label>
        <input id="customTitle" type="text" name="customTitle" maxlength="256" placeholder="Tytuł embeda">
        <label for="customDescription">Opis</label>
        <textarea id="customDescription" name="customDescription" rows="5" maxlength="4000" placeholder="Treść wiadomości..."></textarea>
        <div class="grid">
          <div><label for="customColor">Kolor</label><input id="customColor" type="color" name="customColor" value="#5865f2"></div>
          <div><label for="customAuthor">Autor (opcjonalnie)</label><input id="customAuthor" type="text" name="customAuthor" maxlength="256"></div>
          <div><label for="customFooter">Stopka (opcjonalnie)</label><input id="customFooter" type="text" name="customFooter" maxlength="2048"></div>
        </div>
        <label for="customUrl">Link tytułu (opcjonalnie)</label>
        <input id="customUrl" type="text" name="customUrl" placeholder="https://...">
        <div class="grid">
          <div><label for="customImage">Duży obraz (URL, opcjonalnie)</label><input id="customImage" type="text" name="customImage" placeholder="https://..."></div>
          <div><label for="customThumbnail">Miniatura (URL, opcjonalnie)</label><input id="customThumbnail" type="text" name="customThumbnail" placeholder="https://..."></div>
        </div>
        <label for="customFields">Pola (opcjonalnie)</label>
        <textarea id="customFields" name="customFields" rows="4" placeholder="Nazwa pola | jego treść&#10;Drugie pole | kolejna treść"></textarea>
        <span class="hint">Jedno pole w każdej linii, format: nazwa | treść. Maksymalnie 25 pól.</span>
        <div style="margin-top:16px"><button>Wyślij własny embed</button></div>
      </form>

      <section class="card"><h2>Top 10 – najwięcej skrzynek</h2>
        <div class="scroll"><table><thead><tr><th>Gracz</th><th>Skrzynki</th></tr></thead><tbody>${topRows}</tbody></table></div>
        <p><a href="/users">Zarządzaj wszystkimi graczami →</a></p>
      </section>`,
      { session, flash },
    );
  }

  function renderUsers(session, flash, url) {
    const q = (url.searchParams.get('q') ?? '').trim();
    const needle = q.toLowerCase();
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const all = Object.entries(db.guild(gid).users).map(([id, u]) => ({ id, ...u }));
    const rows = all
      .filter((r) => !needle || r.id.includes(needle) || (r.username ?? '').toLowerCase().includes(needle))
      .sort((a, b) => (b.lastAttemptAt ?? 0) - (a.lastAttemptAt ?? 0));
    const shown = rows.slice(0, 100);

    const rowAction = (id, op, label) =>
      `<form method="post" action="/users/action">${csrf}<input type="hidden" name="userId" value="${esc(id)}">` +
      `<input type="hidden" name="op" value="${op}"><input type="hidden" name="amount" value="1">` +
      `<input type="hidden" name="q" value="${esc(q)}"><button class="small">${label}</button></form>`;

    const body = shown.length
      ? shown
          .map(
            (r) => `<tr>
              <td><b>${esc(r.username ?? 'nieznany')}</b><div><code>${esc(r.id)}</code></div></td>
              <td>${r.attempts}</td><td>${r.wins}</td><td>${r.crates}</td><td>${esc(fmtDate(r.lastAttemptAt))}</td>
              <td><div class="actions">${rowAction(r.id, 'give', '+1 skrzynka')}${rowAction(r.id, 'take', '−1 skrzynka')}${rowAction(r.id, 'reset', 'Reset prób')}</div></td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="muted">Brak wyników.</td></tr>';

    return page(
      'Gracze',
      `
      <form class="card" method="get" action="/users">
        <div class="row">
          <div><label for="q">Szukaj (nazwa lub ID)</label><input id="q" type="text" name="q" value="${esc(q)}"></div>
          <button>Szukaj</button>
        </div>
      </form>

      <section class="card"><h2>Gracze (${rows.length}${rows.length > shown.length ? `, pokazano ${shown.length}` : ''})</h2>
        <div class="scroll"><table>
          <thead><tr><th>Gracz</th><th>Próby</th><th>Wygrane</th><th>Skrzynki</th><th>Ostatnia próba</th><th>Akcje</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
      </section>

      <form class="card" method="post" action="/users/action">${csrf}
        <h2>Akcja po ID użytkownika</h2>
        <div class="row">
          <div><label for="uid">ID użytkownika</label>
            <input id="uid" type="text" name="userId" inputmode="numeric" pattern="[0-9]{15,22}" required></div>
          <div><label for="op">Akcja</label>
            <select id="op" name="op">
              <option value="give">Dodaj skrzynki</option>
              <option value="take">Zabierz skrzynki</option>
              <option value="reset">Zresetuj próby</option>
              <option value="wipe">Usuń gracza z bazy</option>
            </select></div>
          <div><label for="amount">Ilość</label><input id="amount" type="number" name="amount" value="1" min="1" max="1000"></div>
          <button>Wykonaj</button>
        </div>
        <label class="check"><input type="checkbox" name="confirm" value="1"> Potwierdzam (wymagane przy usuwaniu)</label>
      </form>

      <form class="card" method="post" action="/reset-all">${csrf}
        <h2>Strefa ryzyka</h2>
        <p class="muted">Zeruje licznik prób wszystkim graczom (skrzynki i wygrane zostają) – wszyscy „nowi” mogą kliknąć jeszcze raz.</p>
        <label class="check"><input type="checkbox" name="confirm" value="1" required> Potwierdzam</label>
        <div style="margin-top:14px"><button class="danger">Zresetuj próby wszystkim</button></div>
      </form>`,
      { session, flash },
    );
  }

  function renderWinners(session, flash) {
    const winners = Object.entries(db.guild(gid).users)
      .map(([id, u]) => ({ id, ...u }))
      .filter((u) => (u.wins ?? 0) > 0 || u.tradeLink)
      .sort((a, b) => (b.tradeLinkAt ?? b.lastWinAt ?? 0) - (a.tradeLinkAt ?? a.lastWinAt ?? 0));
    const withLink = winners.filter((u) => isTradeLink(u.tradeLink)).length;

    const rows = winners.length
      ? winners
          .map((u) => {
            // Link robimy klikalnym tylko, jeśli to dokładnie prawidłowy trade link ze Steam.
            const link = isTradeLink(u.tradeLink)
              ? `<a href="${esc(u.tradeLink)}" target="_blank" rel="noreferrer noopener">Otwórz ofertę wymiany</a>` +
                `<div><code class="break">${esc(u.tradeLink)}</code></div>`
              : '<span class="muted">czeka na trade link…</span>';
            return `<tr>
              <td><b>${esc(u.username ?? 'nieznany')}</b><div><code>${esc(u.id)}</code></div></td>
              <td>${u.crates ?? 0}</td><td>${esc(fmtDate(u.lastWinAt))}</td>
              <td>${link}</td><td>${esc(fmtDate(u.tradeLinkAt))}</td>
            </tr>`;
          })
          .join('')
      : '<tr><td colspan="5" class="muted">Nikt jeszcze nie wygrał skrzynki.</td></tr>';

    return page(
      'Wygrani',
      `<section class="card"><h2>Wygrani i trade linki (${withLink} z ${winners.length} podało link)</h2>
        <p class="muted">Ta strona odświeża się sama co 10 sekund. Nowy trade link pojawi się tu zaraz po tym, jak gracz go poda.</p>
        <div class="scroll"><table>
          <thead><tr><th>Gracz</th><th>Skrzynki</th><th>Ostatnia wygrana</th><th>Trade link</th><th>Podano</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </section>`,
      { session, flash, refresh: 10 },
    );
  }

  // ----- Zaproszenia (Invite Tracker) -----
  async function renderInvites(session, flash) {
    const inv = db.guild(gid).invites;
    const cfg = db.settings(gid).invites;
    const admin = session.role === 'admin';
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const channels = await ctx.listChannels().catch(() => []);
    const eff = (r) => (r.joins ?? 0) - (r.left ?? 0) + (r.bonus ?? 0);
    const top = Object.entries(inv.inviters)
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => eff(b) - eff(a))
      .slice(0, 25);
    const members = Object.entries(inv.members).map(([id, m]) => ({ id, ...m }));
    const recent = members.sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0)).slice(0, 50);
    const totalJoins = members.length;
    const stillHere = members.filter((m) => !m.left).length;
    const unknown = members.filter((m) => !m.inviterId).length;
    const nameOf = (id) => (id ? esc(inv.inviters[id]?.username ?? 'nieznany') : '<span class="muted">nieznane</span>');

    const topRows = top.length
      ? top
          .map(
            (r, n) => `<tr><td>${n + 1}</td><td><b>${esc(r.username ?? 'nieznany')}</b><div><code>${esc(r.id)}</code></div></td>
              <td><b>${eff(r)}</b></td><td>${r.joins}</td><td>${r.left}</td><td>${r.bonus ?? 0}</td>
              <td>${admin ? `<a href="/invites/user?id=${esc(r.id)}"><button type="button" class="small">Kontrola</button></a>` : ''}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="muted">Brak danych – tracker zlicza zaproszenia od momentu włączenia.</td></tr>';
    const recentRows = recent.length
      ? recent
          .map(
            (m) => `<tr><td><b>${esc(m.username ?? 'nieznany')}</b><div><code>${esc(m.id)}</code></div></td>
              <td>${nameOf(m.inviterId)}</td><td>${m.code ? `<code>${esc(m.code)}</code>` : '—'}</td>
              <td>${esc(fmtDate(m.joinedAt))}</td><td>${m.left ? `wyszedł ${esc(fmtDate(m.leftAt))}` : 'na serwerze'}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="5" class="muted">Nikt jeszcze nie dołączył od uruchomienia trackera.</td></tr>';

    const settingsForm = admin
      ? `<form class="card" method="post" action="/invites/settings">${csrf}
        <h2>Ustawienia Invite Trackera</h2>
        <label class="check"><input type="checkbox" name="enabled" value="1"${cfg.enabled ? ' checked' : ''}> Śledzenie zaproszeń włączone</label>
        <label for="invch">Kanał powiadomień o dołączeniu</label>
        <select id="invch" name="channelId">${options(channels, cfg.channelId, '— bez powiadomień —', '#')}</select>
        <label for="invmsg">Treść powiadomienia</label>
        <textarea id="invmsg" name="message" rows="3" maxlength="500" required>${esc(cfg.message)}</textarea>
        <span class="hint">Zmienne: <code>{user}</code>, <code>{inviter}</code>, <code>{code}</code>, <code>{count}</code> (ile osób ma zapraszający).</span>
        <div style="margin-top:16px"><button>Zapisz</button></div>
      </form>`
      : '';

    return page(
      'Zaproszenia',
      `<section class="card"><h2>Invite Tracker</h2>
        <div class="stats">
          <div class="stat"><b>${totalJoins}</b><span>śledzonych dołączeń</span></div>
          <div class="stat"><b>${stillHere}</b><span>nadal na serwerze</span></div>
          <div class="stat"><b>${unknown}</b><span>z nieznanego źródła</span></div>
          <div class="stat"><b>${Object.keys(inv.inviters).length}</b><span>zapraszających</span></div>
        </div>
        <p class="muted">Liczba zaproszeń = dołączyli − wyszli + bonus. Dane zbierane są od chwili uruchomienia trackera. Wymaga włączonego „Server Members Intent” i uprawnienia „Zarządzanie serwerem”.</p>
        <div class="actions"><a href="/invites/user"><button type="button" class="small">🔧 Kontrola zaproszeń użytkownika</button></a><a href="/card"><button type="button" class="small">🃏 Karta użytkownika</button></a><a href="/inviteguard"><button type="button" class="small">🛡️ Ochrona zaproszeń</button></a></div>
      </section>
      ${settingsForm}
      <section class="card"><h2>Ranking zapraszających (top 25)</h2>
        <div class="scroll"><table><thead><tr><th>#</th><th>Użytkownik</th><th>Zaproszeń</th><th>Dołączyło</th><th>Wyszło</th><th>Bonus</th><th></th></tr></thead><tbody>${topRows}</tbody></table></div>
      </section>
      <section class="card"><h2>Ostatnie dołączenia</h2>
        <div class="scroll"><table><thead><tr><th>Nowy członek</th><th>Zaprosił</th><th>Kod</th><th>Kiedy</th><th>Status</th></tr></thead><tbody>${recentRows}</tbody></table></div>
      </section>`,
      { session, flash },
    );
  }

  // ----- personalizacja panelu -----
  function renderCustomize(session, flash) {
    return renderCustomizeBase(session, flash).replace('</main></body></html>', () => pp.customizeExtra(session).replace('action="/customize/xmas"', 'id="sezonowe" action="/customize/xmas"') + '</main></body></html>');
  }

  function renderCustomizeBase(session, flash) {
    const p = panelCfg();
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const opt = (v, label) => `<option value="${v}"${p.theme === v ? ' selected' : ''}>${label}</option>`;
    return page(
      'Wygląd panelu',
      `<form class="card" method="post" action="/customize">${csrf}
        <h2>Personalizacja panelu</h2>
        <div class="grid">
          <div><label for="ptitle">Nazwa panelu</label>
            <input id="ptitle" type="text" name="title" maxlength="40" value="${esc(p.title)}" required></div>
          <div><label for="pemoji">Emoji / ikonka</label>
            <input id="pemoji" type="text" name="emoji" maxlength="8" value="${esc(p.emoji)}"></div>
          <div><label for="paccent">Kolor akcentu</label>
            <input id="paccent" type="color" name="accent" value="${esc(p.accent)}"></div>
          <div><label for="ptheme">Motyw</label>
            <select id="ptheme" name="theme">${opt('dark', 'Ciemny')}${opt('amoled', 'AMOLED (czarny)')}${opt('light', 'Jasny')}</select></div>
          <div><label for="pradius">Zaokrąglenie rogów (px)</label>
            <input id="pradius" type="number" name="radius" min="0" max="24" value="${esc(p.radius)}" required></div>
          <div><label for="pwidth">Szerokość treści (px)</label>
            <input id="pwidth" type="number" name="width" min="700" max="1600" step="10" value="${esc(p.width)}" required>
            <span class="hint">700–1600.</span></div>
        </div>
        <h2 style="margin-top:26px">Tło panelu</h2>
        <label for="pbgimg">Obraz tła (link https://…)</label>
        <input id="pbgimg" type="text" name="bgImage" maxlength="500" placeholder="https://i.imgur.com/twoj-obrazek.jpg" value="${esc(p.bgImage ?? '')}">
        <span class="hint">Pusto = bez obrazka. Link musi prowadzić prosto do pliku (jpg / png / webp / gif).</span>
        <div class="grid">
          <div><label class="check"><input type="checkbox" name="useBgColor" value="1"${p.bgColor ? ' checked' : ''}> Własny kolor tła</label>
            <input type="color" name="bgColor" value="${esc(p.bgColor || '#0f1115')}"></div>
          <div><label for="pdim">Przyciemnienie obrazka (%)</label>
            <input id="pdim" type="number" name="bgDim" min="0" max="90" value="${esc(p.bgDim ?? 40)}" required></div>
          <div><label for="pcard">Krycie kart (%)</label>
            <input id="pcard" type="number" name="cardOpacity" min="30" max="100" value="${esc(p.cardOpacity ?? 90)}" required>
            <span class="hint">Mniej = bardziej przezroczyste karty (przy obrazku).</span></div>
        </div>
        <div style="margin-top:20px"><button>Zapisz wygląd</button></div>
      </form>`,
      { session, flash },
    );
  }

  // ----- konta -----
  function renderAccounts(session, flash) {
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const roleOpts = (cur) =>
      accounts.ROLES.map((r) => `<option value="${r}"${r === cur ? ' selected' : ''}>${r === 'admin' ? 'admin (wszystko)' : 'mod (bez ustawień i kont)'}</option>`).join('');
    const rows = accounts
      .list(gid)
      .map((a) => {
        const hid = (op) => `${csrf}<input type="hidden" name="username" value="${esc(a.name)}">`;
        return `<tr><td><b>${esc(a.name)}</b>${a.name === session.user ? ' <span class="muted">(Ty)</span>' : ''}</td>
          <td><form method="post" action="/accounts/role" class="row" style="align-items:center">${hid()}<select name="role" style="width:auto">${roleOpts(a.role)}</select><button class="small">Zmień</button></form></td>
          <td>${esc(fmtDate(a.lastLoginAt))}</td>
          <td><div class="actions">
            <form method="post" action="/accounts/password" class="row" style="align-items:center">${hid()}<input type="password" name="password" placeholder="nowe hasło" minlength="${accounts.MIN_PASSWORD}" style="width:150px" required><button class="small">Ustaw hasło</button></form>
            <form method="post" action="/accounts/delete">${hid()}<button class="small danger">Usuń</button></form>
          </div></td></tr>`;
      })
      .join('');
    return page(
      'Konta',
      `<section class="card"><h2>Konta w panelu</h2>
        <div class="scroll"><table><thead><tr><th>Login</th><th>Rola</th><th>Ostatnie logowanie</th><th>Akcje</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>
      <form class="card" method="post" action="/accounts/create">${csrf}
        <h2>Dodaj konto</h2>
        <div class="row">
          <div><label for="nu">Login</label><input id="nu" type="text" name="username" maxlength="24" required></div>
          <div><label for="np">Hasło (min. ${accounts.MIN_PASSWORD} znaków)</label><input id="np" type="password" name="password" minlength="${accounts.MIN_PASSWORD}" autocomplete="new-password" required></div>
          <div><label for="nr">Rola</label><select id="nr" name="role">${roleOpts('mod')}</select></div>
          <button>Utwórz</button>
        </div>
        <p class="muted">Admin ma pełny dostęp. Mod widzi graczy, zwycięzców i zaproszenia, może dodawać/zabierać skrzynki i wysyłać embedy, ale nie zmienia ustawień, wyglądu ani kont.</p>
      </form>`,
      { session, flash },
    );
  }

  const userPrefs = (name) => {
    const all = db.guild(gid).accounts;
    return Object.hasOwn(all, name) ? (all[name].prefs ??= {}) : null;
  };

  function unlinkBg(rel) {
    const name = String(rel ?? '').replace(/^\/bg\//, '');
    if (BG_FILE_RE.test(name)) fs.unlink(nodePath.join(BG_DIR, name), () => {});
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

  // typ pliku rozpoznajemy po zawartości (nie ufamy nazwie ani nagłówkowi)
  function sniff(b) {
    if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    const h = b.subarray(0, 6).toString('latin1');
    if (h === 'GIF87a' || h === 'GIF89a') return 'gif';
    if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    return null;
  }

  async function handleUpload(req, res, session, url) {
    if (!safeEqual(url.searchParams.get('csrf') ?? '', session.csrf)) {
      return send(res, 403, page('Błąd', '<div class="card">Nieprawidłowy token formularza. Odśwież stronę i spróbuj ponownie.</div>', { session }));
    }
    const m = (req.headers['content-type'] ?? '').match(/^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!m) return back(res, '/me', false, 'Nieprawidłowy formularz wysyłania pliku.');
    const buf = await readRaw(req, MAX_UPLOAD + 4096);
    if (!buf) return back(res, '/me', false, 'Plik jest za duży (maksymalnie 5 MB).');
    const data = parseFilePart(buf, m[1] ?? m[2]);
    if (!data || !data.length) return back(res, '/me', false, 'Nie wybrano pliku.');
    if (data.length > MAX_UPLOAD) return back(res, '/me', false, 'Plik jest za duży (maksymalnie 5 MB).');
    const ext = sniff(data);
    if (!ext) return back(res, '/me', false, 'To nie jest obraz. Dozwolone: JPG, PNG, WEBP, GIF.');
    const pr = userPrefs(session.user);
    if (!pr) return back(res, '/me', false, 'Nie znaleziono konta.');
    fs.mkdirSync(BG_DIR, { recursive: true });
    const file = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(nodePath.join(BG_DIR, file), data);
    unlinkBg(pr.bgImage);
    Object.assign(pr, { bgMode: 'custom', bgImage: `/bg/${file}`, bgColor: pr.bgColor ?? '', bgDim: pr.bgDim ?? 40, cardOpacity: pr.cardOpacity ?? 90 });
    db.save();
    console.log(`[panel] ${session.user} wgrał własne tło (${ext}, ${data.length} B)`);
    return back(res, '/me', true, 'Tło wgrane i ustawione.');
  }

  function serveBg(res, pathname) {
    const name = pathname.slice(4);
    const file = nodePath.join(BG_DIR, name);
    if (!BG_FILE_RE.test(name) || !fs.existsSync(file)) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': BG_TYPES[name.split('.').pop()], 'Cache-Control': 'private, max-age=86400' });
    fs.createReadStream(file).pipe(res);
  }

  function renderMeBg(session, flash) {
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    const pr = userPrefs(session.user) ?? {};
    const custom = pr.bgMode === 'custom';
    return page(
      'Moje konto',
      `<form class="card login" style="margin:0" method="post" action="/me/password">${csrf}
        <h2>Twoje konto: ${esc(session.user)} <span class="muted">(${esc(session.role)})</span></h2>
        <label for="cur">Obecne hasło</label><input id="cur" type="password" name="current" autocomplete="current-password" required>
        <label for="new">Nowe hasło (min. ${accounts.MIN_PASSWORD} znaków)</label><input id="new" type="password" name="password" minlength="${accounts.MIN_PASSWORD}" autocomplete="new-password" required>
        <div style="margin-top:16px"><button>Zmień hasło</button></div>
      </form>

      <form class="card" method="post" action="/me/background">${csrf}
        <h2>Moje tło panelu</h2>
        <p class="muted">Widzisz je tylko Ty. ${custom ? 'Używasz własnego tła.' : 'Teraz widzisz domyślne tło ustawione przez admina.'}</p>
        <label for="ubg">Obraz tła (link https://… albo wgrany plik)</label>
        <input id="ubg" type="text" name="bgImage" maxlength="500" placeholder="https://i.imgur.com/twoj-obrazek.jpg" value="${esc(pr.bgImage ?? '')}">
        <div class="grid">
          <div><label class="check"><input type="checkbox" name="useBgColor" value="1"${pr.bgColor ? ' checked' : ''}> Własny kolor tła</label>
            <input type="color" name="bgColor" value="${esc(pr.bgColor || '#0f1115')}"></div>
          <div><label for="udim">Przyciemnienie obrazka (%)</label>
            <input id="udim" type="number" name="bgDim" min="0" max="90" value="${esc(pr.bgDim ?? 40)}" required></div>
          <div><label for="ucard">Krycie kart (%)</label>
            <input id="ucard" type="number" name="cardOpacity" min="30" max="100" value="${esc(pr.cardOpacity ?? 90)}" required></div>
        </div>
        <div class="row" style="margin-top:20px">
          <button name="op" value="save">Zapisz moje tło</button>
          <button class="small" name="op" value="reset" formnovalidate>Wróć do domyślnego</button>
        </div>
      </form>

      <form class="card" method="post" action="/me/background-upload?csrf=${esc(session.csrf)}" enctype="multipart/form-data">
        <h2>Wgraj obrazek z komputera</h2>
        <input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" required>
        <span class="hint">JPG, PNG, WEBP lub GIF, maks. 5 MB. Plik zapisuje się na serwerze bota (w wolumenie z danymi).</span>
        <div style="margin-top:16px"><button>Wgraj i ustaw jako tło</button></div>
      </form>`,
      { session, flash },
    );
  }

  function renderMe(session, flash) {
    return renderMeBg(session, flash);
  }

  function renderMeOld(session, flash) {
    const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
    return page(
      'Moje konto',
      `<form class="card login" style="margin:0" method="post" action="/me/password">${csrf}
        <h2>Twoje konto: ${esc(session.user)} <span class="muted">(${esc(session.role)})</span></h2>
        <label for="cur">Obecne hasło</label><input id="cur" type="password" name="current" autocomplete="current-password" required>
        <label for="new">Nowe hasło (min. ${accounts.MIN_PASSWORD} znaków)</label><input id="new" type="password" name="password" minlength="${accounts.MIN_PASSWORD}" autocomplete="new-password" required>
        <div style="margin-top:16px"><button>Zmień hasło</button></div>
      </form>`,
      { session, flash },
    );
  }

  // ----- walidacja ustawień -----
  function parseSettings(form, channels, roles, current) {
    const errors = [];
    const str = (k) => (form.get(k) ?? '').trim();
    const num = (k) => (str(k) === '' ? NaN : Number(str(k).replace(',', '.')));

    const chance = num('chance');
    if (!Number.isFinite(chance) || chance < 0 || chance > 100) errors.push('Szansa musi być liczbą od 0 do 100.');
    const days = num('newMemberDays');
    if (!Number.isInteger(days) || days < 1 || days > 3650) errors.push('Liczba dni musi być całkowita (1–3650).');
    const attempts = num('maxAttempts');
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 1000) errors.push('Liczba prób musi być całkowita (1–1000).');

    const poolStr = str('poolLimit');
    let poolLimit = null; // puste pole = bez limitu
    if (poolStr !== '') {
      const n = Number(poolStr);
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) errors.push('Pula: zostaw puste (bez limitu) albo wpisz liczbę całkowitą 0–1 000 000.');
      else poolLimit = n;
    }

    const title = str('title');
    if (!title || title.length > 256) errors.push('Tytuł: 1–256 znaków.');
    const description = (form.get('description') ?? '').trim();
    if (!description || description.length > 3500) errors.push('Opis: 1–3500 znaków.');
    const buttonLabel = str('buttonLabel');
    if (!buttonLabel || buttonLabel.length > 80) errors.push('Napis na przycisku: 1–80 znaków.');
    const colorStr = str('color');
    if (!/^#[0-9a-f]{6}$/i.test(colorStr)) errors.push('Nieprawidłowy kolor.');

    const logChannelId = str('logChannelId') || null;
    if (logChannelId && logChannelId !== current.logChannelId && !channels.some((c) => c.id === logChannelId))
      errors.push('Nie ma takiego kanału logów.');
    const rewardRoleId = str('rewardRoleId') || null;
    if (rewardRoleId && rewardRoleId !== current.rewardRoleId && !roles.some((r) => r.id === rewardRoleId))
      errors.push('Nie ma takiej roli.');

    return {
      errors,
      value: {
        enabled: form.get('enabled') === '1',
        tradeLinkDm: form.get('tradeLinkDm') === '1',
        chance: Math.round(chance * 100) / 100,
        newMemberDays: days,
        maxAttempts: attempts,
        poolLimit,
        ...(form.get('resetPool') === '1' ? { poolGiven: 0 } : {}),
        logChannelId,
        rewardRoleId,
        embed: { title, description, buttonLabel, color: parseInt(colorStr.slice(1), 16) },
      },
    };
  }

  // ----- obsługa żądań -----
  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const method = req.method;

    if (path === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });

    if (path === '/auth/discord') {
      const dc = require('./dclogin.js');
      if (!dc.enabled()) return send(res, 501, 'Logowanie przez Discord nie jest skonfigurowane.', { 'Content-Type': 'text/plain' });
      const state = crypto.randomBytes(16).toString('hex');
      return redirect(res, dc.authUrl(state));
    }
    if (path === '/auth/discord/callback') {
      const dc = require('./dclogin.js');
      if (!dc.enabled()) return send(res, 501, 'Logowanie przez Discord nie jest skonfigurowane.', { 'Content-Type': 'text/plain' });
      const code = url.searchParams.get('code');
      if (!code) return send(res, 400, 'Brak kodu od Discorda.', { 'Content-Type': 'text/plain' });
      const u = await dc.exchange(code).catch(() => null);
      if (!u) return send(res, 401, 'Nie udało się zalogować przez Discord.', { 'Content-Type': 'text/plain' });
      // mapowanie Discord ID -> konto panelowe: jeśli nie ma, tworzymy z rolą mod
      const accounts = require('./accounts.js');
      let acct = accounts.verifyByDiscordId ? accounts.verifyByDiscordId(gid, u.id) : null;
      if (!acct) {
        const name = `dc_${u.id}`;
        accounts.create(gid, name, crypto.randomBytes(24).toString('hex'), 'mod');
        acct = accounts.verify(gid, name, crypto.randomBytes(24).toString('hex'));
      }
      const sid = crypto.randomBytes(32).toString('hex');
      sessions.set(sid, { csrf: crypto.randomBytes(24).toString('hex'), expires: Date.now() + SESSION_TTL_MS, user: acct.name, role: acct.role });
      console.log(`[panel] zalogowano przez Discord: ${u.username} (${u.id})`);
      return redirect(res, '/', { 'Set-Cookie': cookie(sid, SESSION_TTL_MS / 1000) });
    }
    if (path === '/login') {
      if (method === 'GET') return getSession(req) ? redirect(res, '/') : send(res, 200, loginPage());
      if (method === 'POST') {
        const ip = clientIp(req);
        const failed = failedLogins.get(ip);
        if (failed && failed.count >= MAX_FAILED_LOGINS && Date.now() < failed.resetAt) {
          return send(res, 429, loginPage('Za dużo nieudanych prób. Spróbuj za kilkanaście minut.'));
        }
        const form = await readBody(req);
        const acct = accounts.verify(gid, form.get('username') ?? '', form.get('password') ?? '');
        if (acct) {
          failedLogins.delete(ip);
          const sid = crypto.randomBytes(32).toString('hex');
          sessions.set(sid, { csrf: crypto.randomBytes(24).toString('hex'), expires: Date.now() + SESSION_TTL_MS, user: acct.name, role: acct.role });
          console.log(`[panel] zalogowano ${acct.name} (${ip})`);
          return redirect(res, '/', { 'Set-Cookie': cookie(sid, SESSION_TTL_MS / 1000) });
        }
        const f = failedLogins.get(ip);
        failedLogins.set(ip, {
          count: f && Date.now() < f.resetAt ? f.count + 1 : 1,
          resetAt: Date.now() + LOCKOUT_MS,
        });
        console.warn(`[panel] nieudane logowanie (${ip})`);
        await new Promise((r) => setTimeout(r, 600)); // spowalnia zgadywanie
        return send(res, 401, loginPage('Nieprawidłowe hasło.'));
      }
      return send(res, 405, 'Method Not Allowed', { 'Content-Type': 'text/plain' });
    }

    const session = getSession(req);
    if (path === '/favicon' || path === '/favicon.ico') return pp.serveFavicon(res, SEC_HEADERS); // ikona karty musi działać też na stronie logowania
    if (!session) return redirect(res, '/login');
    if (method === 'GET' && path === '/winners/open') {
      const r = wn.open(url, session);
      if (r.location) return redirect(res, r.location); // tylko zwalidowany trade link steamcommunity.com
      return back(res, '/winners', false, r.msg);
    }
    if (method === 'GET' && path === '/ogr') {
      const ogrFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      const r = await ogr.get(path, url, session, ogrFlash);
      return send(res, r ? 200 : 404, r ?? page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
    if (method === 'GET' && path === '/ogr') {
      const ogrFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      const r = await ogr.get(path, url, session, ogrFlash);
      return send(res, r ? 200 : 404, r ?? page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
    if (method === 'GET' && path === '/vanity') {
      const vnFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, vn.get(session, vnFlash));
    }
    if (method === 'GET' && path === '/inviteguard') {
      const igFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, await ig.get(session, igFlash));
    }
    if (method === 'GET' && path === '/invites/user') {
      const icFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, await ic.get(session, icFlash, url));
    }
    if (method === 'GET' && (path === '/card' || path === '/card/user')) {
      const ucFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, await uc.get(session, ucFlash, url));
    }
    if (method === 'GET' && path === '/dm') {
      const dmFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, dm.get(session, dmFlash, url)); // skrzynka wiadomości prywatnych + pisanie jako bot
    }
    if (method === 'GET' && (path === '/mod' || path.startsWith('/mod/'))) {
      const mdFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      const r = await md.get(path, url, session, mdFlash);
      if (r && r.csv) return send(res, 200, r.csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.filename}"` });
      return send(res, r ? 200 : 404, r ?? page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
    if (method === 'GET' && path === '/' && !url.searchParams.has('msg') && dash.firstVisit(session.sid ?? session.csrf)) {
      return redirect(res, '/dashboard'); // pierwsze wejście po zalogowaniu → dashboard
    }
    if (method === 'GET' && (path === '/logs' || path === '/levels' || path.startsWith('/levels/') || path === '/basics' || path === '/basics/panel')) {
      const kFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      const r = await kit.get(path, url, session, kFlash);
      if (r && r.csv) return send(res, 200, r.csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.filename}"` });
      return send(res, r ? 200 : 404, r ?? page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
    if (method === 'GET' && path === '/') return redirect(res, `/crates${url.search}`); // dawna strona „Ustawienia skrzynek” → nowa kategoria
    if (method === 'GET' && (path === '/crates' || path.startsWith('/crates/'))) {
      const cFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      const html = await crt.get(path, url, session, cFlash);
      return send(res, html ? 200 : 404, html ?? page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
    if (method === 'GET' && path === '/dashboard') {
      const dFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      return send(res, 200, dash.get(session, dFlash));
    }
    if (method === 'GET' && (path === '/winners' || path === '/winners/sent' || path === '/tests')) {
      const wFlash = url.searchParams.get('msg') ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') } : null;
      if (path === '/tests' && session.role !== 'admin') {
        return send(res, 403, page('Brak uprawnień', '<div class="card">Ta strona wymaga konta administratora.</div>', { session }));
      }
      return send(res, 200, await wn.get(path, url, session, wFlash));
    }

    if (method === 'GET') {
      const flash = url.searchParams.get('msg')
        ? { ok: url.searchParams.get('ok') === '1', text: url.searchParams.get('msg') }
        : null;
      if (path === '/') return send(res, 200, await renderDashboard(session, flash));
      if (path === '/users') return send(res, 200, renderUsers(session, flash, url));
      if (path === '/winners') return send(res, 200, renderWinners(session, flash));
      if (path.startsWith('/bg/')) return serveBg(res, path);
      if (path === '/invites') return send(res, 200, await renderInvites(session, flash));
      if (path === '/me') return send(res, 200, renderMe(session, flash));
      if (path === '/embeds' || path === '/embeds/new' || path === '/embeds/edit') {
        let html = await pp.get(path, url, session, flash);
        if (html && (path === '/embeds/new' || path === '/embeds/edit')) html = await eb.decorate(html, path, url, session);
        return send(res, html ? 200 : 404, html ?? page('404', '<div class="card">Nie znaleziono embeda.</div>', { session }));
      }
      if (path === '/giveaways' || path === '/giveaways/view' || path === '/giftcards') {
        if (session.role !== 'admin') return send(res, 403, page('Brak uprawnień', '<div class="card">Ta strona jest tylko dla administratora.</div>', { session }));
        const html = await gw.get(path, url, session, flash);
        return send(res, html ? 200 : 404, html ?? page('404', '<div class="card">Nie znaleziono giveaway.</div>', { session }));
      }
      if (path === '/customize' || path === '/accounts') {
        if (session.role !== 'admin') return send(res, 403, page('Brak uprawnień', '<div class="card">Ta strona jest tylko dla administratora.</div>', { session }));
        return send(res, 200, path === '/customize' ? renderCustomize(session, flash) : renderAccounts(session, flash));
      }
      return send(res, 404, page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }

    if (method !== 'POST') return send(res, 405, 'Method Not Allowed', { 'Content-Type': 'text/plain' });
    if (path === '/me/background-upload') return await handleUpload(req, res, session, url);
    if (path === '/customize/favicon-upload') {
      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');
      const r = await pp.uploadFavicon(req, url, session);
      return back(res, r.to, r.ok, r.msg);
    }

    const form = await readBody(req);
    if (!safeEqual(form.get('csrf') ?? '', session.csrf)) {
      return send(res, 403, page('Błąd', '<div class="card">Nieprawidłowy token formularza. Odśwież stronę i spróbuj ponownie.</div>', { session }));
    }

    const ADMIN_ONLY = new Set(['/settings', '/reset-all', '/customize', '/invites/settings', '/accounts/create', '/accounts/password', '/accounts/delete', '/accounts/role']);
    if ((ADMIN_ONLY.has(path) || (path === '/users/action' && form.get('op') === 'wipe')) && session.role !== 'admin') {
      return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');
    }
    if (path === '/dm/send') {
      const r = await dm.post(form, session); // wyślij DM jako bot / oznacz przeczytane / usuń rozmowę
      return back(res, r.to, r.ok, r.msg, r.query);
    }
    if (path.startsWith('/inviteguard/')) {
      const r = await ig.post(path, form, session);
      if (r) return back(res, r.to, r.ok, r.msg);
    }
    if (path === '/invites/user') {
      const r = await ic.post(path, form, session);
      if (r) {
        const qs = new URLSearchParams({ ...(r.query ?? {}), ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) });
        return redirect(res, `${r.to}?${qs}`);
      }
    }
    if (path === '/card/user') {
      const r = await uc.post(path, form, session);
      if (r) return back(res, r.to, r.ok, r.msg, r.query);
    }
    if (path.startsWith('/mod/')) {
      const r = await md.post(path, form, session);
      if (r) {
        const sep = r.to.includes('?') ? '&' : '?';
        return redirect(res, `${r.to}${sep}${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);
      }
    }
    if (path.startsWith('/logs/') || path.startsWith('/levels/') || path.startsWith('/basics/')) {
      const r = await kit.post(path, form, session);
      if (r) {
        const sep = r.to.includes('?') ? '&' : '?';
        return redirect(res, `${r.to}${sep}${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);
      }
    }
    if (path.startsWith('/crates/')) {
      const r = await crt.post(path, form, session);
      if (r) return redirect(res, `${r.to}?${new URLSearchParams({ ok: r.ok ? '1' : '0', msg: String(r.msg).slice(0, 300) })}`);
    }
    if (path === '/customize/xmas') {
      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');
      const r = require('../themes/xmas.js').save(form);
      return back(res, '/customize', r.ok, r.msg);
    }
    if (path.startsWith('/winners/') || path.startsWith('/tests/')) {
      const r = await wn.post(path, form, session);
      if (r) return back(res, r.to, r.ok, r.msg);
    }
    if (path.startsWith('/embeds/') || path === '/customize/favicon') {
      if (path === '/customize/favicon' && session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');
      const r = path.startsWith('/embeds/') ? await eb.post(path, form, session, (p, f) => pp.post(p, f)) : await pp.post(path, form);
      if (r) return back(res, r.to, r.ok, r.msg);
    }
    if (path.startsWith('/giveaways/') || path.startsWith('/giftcards/')) {
      if (session.role !== 'admin') return back(res, '/', false, 'Brak uprawnień – ta akcja wymaga konta administratora.');
      const r = await gw.post(path, form);
      if (r) return back(res, r.to, r.ok, r.msg);
    }
    const dropSessions = (name) => {
      for (const [sid, s] of sessions) if (s.user === name) sessions.delete(sid);
    };

    switch (path) {
      case '/logout':
        sessions.delete(session.sid);
        return redirect(res, '/login', { 'Set-Cookie': cookie('', 0) });

      case '/settings': {
        const s = db.settings(gid);
        const [channels, roles] = await Promise.all([
          ctx.listChannels().catch(() => []),
          ctx.listRoles().catch(() => []),
        ]);
        const { errors, value } = parseSettings(form, channels, roles, s);
        if (errors.length) return back(res, '/', false, errors.join(' '));
        // Limit ustawiany po raz pierwszy (był „bez limitu”) = pula startuje od zera,
        // wcześniejsze wygrane się do niej nie wliczają.
        if (s.poolLimit == null && value.poolLimit != null) value.poolGiven = 0;
        Object.assign(s, value);
        db.save();
        console.log('[panel] zapisano ustawienia');
        try {
          await ctx.refreshPublic();
        } catch (err) {
          return back(res, '/', true, `Zapisano, ale nie udało się odświeżyć embeda na Discordzie: ${err.message}`);
        }
        return back(res, '/', true, s.panelMessage ? 'Zapisano. Embed na Discordzie odświeżony.' : 'Zapisano ustawienia.');
      }

      case '/send-embed': {
        const channelId = (form.get('channelId') ?? '').trim();
        const channels = await ctx.listChannels().catch(() => []);
        if (!channels.some((c) => c.id === channelId)) return back(res, '/', false, 'Wybierz poprawny kanał.');
        try {
          await ctx.sendEmbed(channelId);
        } catch (err) {
          return back(res, '/', false, `Nie udało się wysłać embeda: ${err.message}`);
        }
        console.log(`[panel] wysłano embed na kanał ${channelId}`);
        return back(res, '/', true, 'Embed wysłany!');
      }

      case '/custom-embed': {
        const channelId = (form.get('channelId') ?? '').trim();
        const channels = await ctx.listChannels().catch(() => []);
        if (!channels.some((c) => c.id === channelId)) return back(res, '/', false, 'Wybierz poprawny kanał.');
        const title = (form.get('customTitle') ?? '').trim();
        const description = (form.get('customDescription') ?? '').trim();
        const author = (form.get('customAuthor') ?? '').trim();
        const footer = (form.get('customFooter') ?? '').trim();
        const colorText = (form.get('customColor') ?? '#5865f2').trim();
        const url = (form.get('customUrl') ?? '').trim();
        const imageUrl = (form.get('customImage') ?? '').trim();
        const thumbnailUrl = (form.get('customThumbnail') ?? '').trim();
        const validUrl = (value) => {
          if (!value) return true;
          try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
        };
        if (!title && !description) return back(res, '/', false, 'Wpisz przynajmniej tytuł albo opis embeda.');
        if (title.length > 256 || description.length > 4000 || author.length > 256 || footer.length > 2048)
          return back(res, '/', false, 'Przekroczono limit znaków jednego z pól.');
        if (!/^#[0-9a-f]{6}$/i.test(colorText)) return back(res, '/', false, 'Nieprawidłowy kolor embeda.');
        if (![url, imageUrl, thumbnailUrl].every(validUrl))
          return back(res, '/', false, 'Linki muszą być poprawnymi adresami HTTP lub HTTPS.');
        const rawFields = (form.get('customFields') ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (rawFields.length > 25) return back(res, '/', false, 'Embed może mieć maksymalnie 25 pól.');
        const fields = [];
        for (const line of rawFields) {
          const separator = line.indexOf('|');
          if (separator < 1) return back(res, '/', false, 'Każde pole musi mieć format: nazwa | treść.');
          const name = line.slice(0, separator).trim();
          const value = line.slice(separator + 1).trim();
          if (!name || !value || name.length > 256 || value.length > 1024)
            return back(res, '/', false, 'Nazwa pola (1–256) i treść (1–1024) są wymagane.');
          fields.push({ name, value, inline: false });
        }
        const total = title.length + description.length + author.length + footer.length +
          fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
        if (total > 6000) return back(res, '/', false, 'Łączna długość tekstu w embedzie nie może przekraczać 6000 znaków.');
        try {
          await ctx.sendCustomEmbed(channelId, {
            title, description, author, footer, url, imageUrl, thumbnailUrl,
            color: parseInt(colorText.slice(1), 16), fields,
          });
        } catch (err) {
          return back(res, '/', false, `Nie udało się wysłać embeda: ${err.message}`);
        }
        console.log(`[panel] wysłano własny embed na kanał ${channelId}`);
        return back(res, '/', true, 'Własny embed wysłany!');
      }

      case '/users/action': {
        const q = form.get('q') ?? '';
        const id = (form.get('userId') ?? '').trim();
        const op = form.get('op');
        const amount = Math.min(1000, Math.max(1, parseInt(form.get('amount') ?? '1', 10) || 1));
        const keep = q ? { q } : {};
        if (!/^[0-9]{15,22}$/.test(id)) return back(res, '/users', false, 'Nieprawidłowe ID użytkownika.', keep);

        const users = db.guild(gid).users;
        if (op === 'give') {
          const rec = db.user(gid, id);
          if (!rec.username) rec.username = await ctx.resolveUsername(id).catch(() => null);
          rec.crates += amount;
          db.save();
          console.log(`[panel] +${amount} skrzynek dla ${id}`);
          return back(res, '/users', true, `Dodano skrzynki: +${amount} (razem: ${rec.crates}).`, { q: q || id });
        }
        const rec = users[id];
        if (!rec) return back(res, '/users', false, 'Tego użytkownika nie ma w bazie.', keep);
        if (op === 'take') {
          rec.crates = Math.max(0, rec.crates - amount);
          db.save();
          console.log(`[panel] -${amount} skrzynek dla ${id}`);
          return back(res, '/users', true, `Zabrano skrzynki (zostało: ${rec.crates}).`, keep);
        }
        if (op === 'reset') {
          rec.attempts = 0;
          db.save();
          console.log(`[panel] reset prób dla ${id}`);
          return back(res, '/users', true, 'Próby wyzerowane.', keep);
        }
        if (op === 'wipe') {
          if (form.get('confirm') !== '1') return back(res, '/users', false, 'Zaznacz „Potwierdzam”, aby usunąć gracza.', keep);
          delete users[id];
          db.save();
          console.log(`[panel] usunięto gracza ${id}`);
          return back(res, '/users', true, 'Gracz usunięty z bazy.', keep);
        }
        return back(res, '/users', false, 'Nieznana akcja.', keep);
      }

      case '/reset-all': {
        if (form.get('confirm') !== '1') return back(res, '/users', false, 'Zaznacz „Potwierdzam”.');
        let n = 0;
        for (const u of Object.values(db.guild(gid).users)) {
          if (u.attempts) n++;
          u.attempts = 0;
        }
        db.save();
        console.log(`[panel] reset prób wszystkim (${n})`);
        return back(res, '/users', true, `Wyzerowano próby (${n} graczy).`);
      }

      case '/invites/settings': {
        const channels = await ctx.listChannels().catch(() => []);
        const s = db.settings(gid);
        const channelId = (form.get('channelId') ?? '').trim() || null;
        if (channelId && channelId !== s.invites.channelId && !channels.some((c) => c.id === channelId))
          return back(res, '/invites', false, 'Nie ma takiego kanału.');
        const message = (form.get('message') ?? '').trim();
        if (!message || message.length > 500) return back(res, '/invites', false, 'Treść powiadomienia: 1–500 znaków.');
        s.invites = { enabled: form.get('enabled') === '1', channelId, message };
        db.save();
        console.log('[panel] zapisano ustawienia Invite Trackera');
        return back(res, '/invites', true, 'Zapisano ustawienia zaproszeń.');
      }

      case '/customize': {
        const title = (form.get('title') ?? '').trim();
        const emoji = (form.get('emoji') ?? '').trim();
        const accent = (form.get('accent') ?? '').trim();
        const theme = form.get('theme') ?? '';
        const radius = Number(form.get('radius'));
        const width = Number(form.get('width'));
        if (!title || title.length > 40) return back(res, '/customize', false, 'Nazwa panelu: 1–40 znaków.');
        if ([...emoji].length > 8) return back(res, '/customize', false, 'Emoji: maksymalnie 8 znaków.');
        if (!/^#[0-9a-f]{6}$/i.test(accent)) return back(res, '/customize', false, 'Nieprawidłowy kolor.');
        if (!Object.hasOwn(THEMES, theme)) return back(res, '/customize', false, 'Nieznany motyw.');
        if (!Number.isInteger(radius) || radius < 0 || radius > 24) return back(res, '/customize', false, 'Zaokrąglenie: 0–24.');
        if (!Number.isInteger(width) || width < 700 || width > 1600) return back(res, '/customize', false, 'Szerokość: 700–1600.');
        const bgImage = (form.get('bgImage') ?? '').trim();
        if (bgImage && !BG_URL_RE.test(bgImage)) return back(res, '/customize', false, 'Link do tła musi zaczynać się od http(s):// i nie może mieć spacji, cudzysłowów ani nawiasów.');
        const bgColorRaw = (form.get('bgColor') ?? '').trim();
        if (form.get('useBgColor') === '1' && !/^#[0-9a-f]{6}$/i.test(bgColorRaw)) return back(res, '/customize', false, 'Nieprawidłowy kolor tła.');
        const bgColor = form.get('useBgColor') === '1' ? bgColorRaw : '';
        const bgDim = Number(form.get('bgDim'));
        const cardOpacity = Number(form.get('cardOpacity'));
        if (!Number.isInteger(bgDim) || bgDim < 0 || bgDim > 90) return back(res, '/customize', false, 'Przyciemnienie: 0–90.');
        if (!Number.isInteger(cardOpacity) || cardOpacity < 30 || cardOpacity > 100) return back(res, '/customize', false, 'Krycie kart: 30–100.');
        Object.assign(db.settings(gid).panel, { title, emoji, accent, theme, radius, width, bgImage, bgColor, bgDim, cardOpacity });
        db.save();
        console.log(`[panel] ${session.user} zmienił wygląd panelu`);
        return back(res, '/customize', true, 'Zapisano wygląd panelu.');
      }

      case '/accounts/create': {
        const err = accounts.create(gid, form.get('username'), form.get('password') ?? '', form.get('role'));
        if (err) return back(res, '/accounts', false, err);
        console.log(`[panel] ${session.user} utworzył konto ${form.get('username')}`);
        return back(res, '/accounts', true, 'Konto utworzone.');
      }

      case '/accounts/password': {
        const err = accounts.setPassword(gid, form.get('username'), form.get('password') ?? '');
        if (err) return back(res, '/accounts', false, err);
        const name = String(form.get('username')).trim().toLowerCase();
        if (name !== session.user) dropSessions(name);
        return back(res, '/accounts', true, 'Hasło zmienione.');
      }

      case '/accounts/role': {
        const name = String(form.get('username') ?? '').trim().toLowerCase();
        const err = accounts.setRole(gid, name, form.get('role'));
        if (err) return back(res, '/accounts', false, err);
        if (name === session.user) {
          // własna rola zmieniona – wymuś ponowne logowanie
          sessions.delete(session.sid);
          return redirect(res, '/login', { 'Set-Cookie': cookie('', 0) });
        }
        dropSessions(name);
        return back(res, '/accounts', true, 'Rola zmieniona (użytkownik zostanie wylogowany).');
      }

      case '/accounts/delete': {
        const name = String(form.get('username') ?? '').trim().toLowerCase();
        if (name === session.user) return back(res, '/accounts', false, 'Nie możesz usunąć własnego konta.');
        const err = accounts.remove(gid, name);
        if (err) return back(res, '/accounts', false, err);
        dropSessions(name);
        console.log(`[panel] ${session.user} usunął konto ${name}`);
        return back(res, '/accounts', true, 'Konto usunięte.');
      }

      case '/me/background': {
        const pr = userPrefs(session.user);
        if (!pr) return back(res, '/me', false, 'Nie znaleziono konta.');
        if (form.get('op') === 'reset') {
          unlinkBg(pr.bgImage);
          for (const k of Object.keys(pr)) delete pr[k];
          db.save();
          return back(res, '/me', true, 'Przywrócono domyślne tło.');
        }
        const img = (form.get('bgImage') ?? '').trim();
        const keepsUpload = img !== '' && img === pr.bgImage && img.startsWith('/bg/');
        if (img && !keepsUpload && !BG_URL_RE.test(img)) {
          return back(res, '/me', false, 'Link do tła musi zaczynać się od http(s):// i nie może mieć spacji, cudzysłowów ani nawiasów.');
        }
        const useColor = form.get('useBgColor') === '1';
        const colorRaw = (form.get('bgColor') ?? '').trim();
        if (useColor && !/^#[0-9a-f]{6}$/i.test(colorRaw)) return back(res, '/me', false, 'Nieprawidłowy kolor tła.');
        const dim = Number(form.get('bgDim'));
        const opacity = Number(form.get('cardOpacity'));
        if (!Number.isInteger(dim) || dim < 0 || dim > 90) return back(res, '/me', false, 'Przyciemnienie: 0–90.');
        if (!Number.isInteger(opacity) || opacity < 30 || opacity > 100) return back(res, '/me', false, 'Krycie kart: 30–100.');
        if (pr.bgImage && pr.bgImage !== img) unlinkBg(pr.bgImage);
        Object.assign(pr, { bgMode: 'custom', bgImage: img, bgColor: useColor ? colorRaw : '', bgDim: dim, cardOpacity: opacity });
        db.save();
        return back(res, '/me', true, 'Zapisano Twoje tło.');
      }

      case '/me/password': {
        if (!accounts.verify(gid, session.user, form.get('current') ?? '')) return back(res, '/me', false, 'Obecne hasło jest nieprawidłowe.');
        const err = accounts.setPassword(gid, session.user, form.get('password') ?? '');
        if (err) return back(res, '/me', false, err);
        for (const [sid, s] of sessions) if (s.user === session.user && sid !== session.sid) sessions.delete(sid);
        return back(res, '/me', true, 'Hasło zmienione.');
      }

      default:
        return send(res, 404, page('404', '<div class="card">Nie znaleziono strony.</div>', { session }));
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      await require('./panelui.js').run(req.url, () => handle(req, res)); // zapamiętuje ścieżkę do podświetlania aktywnej strony w menu
    } catch (err) {
      if (err.status === 413) console.warn(`[panel] odrzucono zbyt duże żądanie (${req.socket.remoteAddress})`);
      else console.error('[panel] błąd:', err);
      if (!res.headersSent) {
        send(res, err.status || 500, '<h1>Błąd serwera</h1>', { 'Content-Type': 'text/html; charset=utf-8' });
      } else res.end();
    }
  });
  server.on('error', (err) => console.error(`[panel] nie mogę wystartować na ${host}:${port}:`, err.message));
  server.listen(port, host, () => console.log(`🌐 Panel admina: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
  return server;
}

module.exports = { startWeb };
