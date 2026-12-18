// crates.js: nowa kategoria „Skrzynki” w panelu – przegląd, ustawienia i embed w osobnych, estetycznych podstronach.
// Samodzielny moduł: web.js woła web(), panelpro.js dostaje nowe menu (patch-crates.js). Stare adresy (/settings, /send-embed...) nadal działają.
const db = require('../core/db.js');
const { isTradeLink } = require('../core/trade.js');

const CSS = `<style>
.cx{display:grid;gap:18px}
.cx *{box-sizing:border-box}
.cx-tabs{display:flex;gap:4px;flex-wrap:wrap;padding:5px;background:var(--card);border:1px solid var(--line);border-radius:14px}
.cx-tabs a{padding:8px 14px;border-radius:10px;color:var(--muted);text-decoration:none;font-weight:600;font-size:14px;white-space:nowrap}
.cx-tabs a:hover{color:var(--text);background:var(--bg)}
.cx-tabs a.on{background:var(--accent);color:#fff}
.cx-hero{display:flex;gap:20px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:24px 26px;border-radius:16px;border:1px solid var(--line);background:var(--card);background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 24%,var(--card)),var(--card) 72%)}
.cx-hero .who{display:flex;gap:16px;align-items:center;min-width:0}
.cx-ic{flex:none;width:58px;height:58px;border-radius:16px;display:grid;place-items:center;font-size:30px;background:color-mix(in srgb,var(--accent) 22%,var(--bg));border:1px solid color-mix(in srgb,var(--accent) 40%,var(--line))}
.cx-hero .ht{font-size:22px;font-weight:800;margin:0 0 4px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.cx-hero p{margin:0;color:var(--muted);font-size:14px}
.cx-act{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cx-act form{margin:0}
.cx-btn{display:inline-flex;align-items:center;gap:7px;padding:9px 16px;border-radius:10px;background:var(--accent);color:#fff;font-weight:600;text-decoration:none;border:0;cursor:pointer;font:inherit;font-weight:600}
.cx-btn:hover{filter:brightness(1.1)}
.cx-btn.ghost{background:var(--bg);color:var(--text);border:1px solid var(--line)}
.cx-btn.danger{background:var(--err)}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 11px;border-radius:99px;font-size:12.5px;font-weight:700;border:1px solid}
.pill::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
.pill.on{color:#3ddc84;background:rgba(61,220,132,.1);border-color:rgba(61,220,132,.35)}
.pill.off{color:#ff6b6b;background:rgba(255,107,107,.1);border-color:rgba(255,107,107,.35)}
.pill.warn{color:#f5b942;background:rgba(245,185,66,.1);border-color:rgba(245,185,66,.35)}
.cx-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}
.kpi{display:flex;gap:14px;align-items:center;padding:16px 18px;border-radius:14px;background:var(--card);border:1px solid var(--line)}
.kpi>i{flex:none;font-style:normal;width:44px;height:44px;border-radius:12px;display:grid;place-items:center;font-size:21px;background:var(--bg);border:1px solid var(--line)}
.kpi b{display:block;font-size:24px;line-height:1.1;font-variant-numeric:tabular-nums}
.kpi span{color:var(--muted);font-size:13px}
.cx-card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px;min-width:0}
.cx-card h2{display:flex;align-items:center;gap:10px;font-size:16px;margin:0 0 4px}
.cx-card .sub{color:var(--muted);font-size:13px;margin:0 0 16px}
.cx-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:18px;align-items:start}
.bar{height:10px;border-radius:99px;background:var(--bg);overflow:hidden;border:1px solid var(--line)}
.bar>i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 55%,#fff))}
.big{font-size:30px;font-weight:800;font-variant-numeric:tabular-nums}
.rb{display:grid;grid-template-columns:minmax(110px,1.3fr) 2fr 48px;gap:12px;align-items:center;padding:7px 0;font-size:14px}
.rb .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb .v{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.medal{display:inline-block;width:22px;text-align:center}
.lst{display:grid;gap:2px}
.lst .it{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 12px;border-radius:10px}
.lst .it:nth-child(odd){background:var(--bg)}
.lst .it small{color:var(--muted);display:block}
.sw{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:13px 15px;border:1px solid var(--line);border-radius:12px;background:var(--bg);margin:12px 0 0;font-weight:600;cursor:pointer}
.sw small{display:block;color:var(--muted);font-weight:400;font-size:12.5px;margin-top:2px}
.sw input{-webkit-appearance:none;appearance:none;flex:none;width:46px;height:26px;border-radius:99px;background:#4b5163;position:relative;cursor:pointer;transition:background .2s;border:0;padding:0;margin:0}
.sw input::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .2s}
.sw input:checked{background:var(--ok)}
.sw input:checked::after{transform:translateX(20px)}
.sw input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.fld{margin-top:14px}
.fld label{margin:0 0 6px}
.inp{position:relative}
.inp .u{position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-weight:600;pointer-events:none}
.chip{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:99px;background:var(--bg);border:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.cx-save{position:sticky;bottom:14px;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 16px;border-radius:14px;background:var(--card);background:color-mix(in srgb,var(--card) 90%,transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid var(--line);box-shadow:0 10px 30px rgba(0,0,0,.25)}
.cx-save span{color:var(--muted);font-size:13px}
.danger-zone{border-color:color-mix(in srgb,var(--err) 45%,var(--line))}
.dc{background:#313338;border-radius:10px;padding:16px;color:#dbdee1;font-family:"gg sans","Segoe UI",system-ui,sans-serif;font-size:15px;line-height:1.4}
.dc .me{display:flex;gap:12px}
.dc .av{flex:none;width:40px;height:40px;border-radius:50%;background:#5865f2;display:grid;place-items:center;font-size:20px}
.dc .nm{font-weight:600;color:#fff}.dc .nm em{font-style:normal;background:#5865f2;color:#fff;border-radius:4px;font-size:10.5px;padding:1px 5px;margin-left:6px;vertical-align:middle}
.dc .emb{margin-top:6px;border-left:4px solid var(--c,#5865f2);background:#2b2d31;border-radius:4px;padding:10px 14px 12px;max-width:440px}
.dc .t{font-weight:700;color:#fff;margin-bottom:6px}
.dc .d{color:#dbdee1;font-size:14px;white-space:normal;word-break:break-word}
.dc .f{margin-top:8px;font-size:14px}.dc .f b{display:block;color:#fff;font-size:14px}
.dc .ft{margin-top:10px;color:#b5bac1;font-size:12px}
.dc .btn{display:inline-flex;gap:6px;align-items:center;margin-top:10px;background:#5865f2;color:#fff;padding:7px 16px;border-radius:4px;font-size:14px;font-weight:500}
.dc .btn.dis{opacity:.45}
.dc code{background:#1e1f22;padding:1px 4px;border-radius:4px;font-size:13px}
.sticky{position:sticky;top:12px}
.empty{color:var(--muted);padding:18px 4px}
@media(max-width:640px){.cx-hero{padding:18px}.rb{grid-template-columns:1fr 1fr 44px}.cx-tabs a{padding:8px 10px}}
</style>`;

const TABS = [['/crates', 'Przegląd'], ['/crates/settings', 'Ustawienia'], ['/crates/embed', 'Embed i wysyłka'], ['/winners', 'Do wysłania'], ['/winners/sent', 'Wysłane'], ['/users', 'Gracze']];

function web({ page, esc, options, fmtDate, ctx, gid }) {
  const n = (v) => Number(v ?? 0).toLocaleString('pl-PL');
  const csrfOf = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
  const isAdmin = (s) => s.role === 'admin';
  const hexOf = (c) => `#${Number(c).toString(16).padStart(6, '0')}`;
  const ago = (ts) => {
    if (!ts) return '—';
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'przed chwilą';
    if (m < 60) return `${m} min temu`;
    if (m < 1440) return `${Math.floor(m / 60)} godz. temu`;
    return `${Math.floor(m / 1440)} d temu`;
  };
  const lists = async () => {
    const [channels, roles] = await Promise.all([ctx.listChannels().catch(() => []), ctx.listRoles().catch(() => [])]);
    return { channels, roles };
  };
  const tabs = (path) => `<nav class="cx-tabs" aria-label="Skrzynki">${TABS.map(([h, t]) => `<a href="${h}"${h === path ? ' class="on"' : ''}>${t}</a>`).join('')}</nav>`;
  const winnersOf = () => Object.entries(db.guild(gid).users).map(([id, u]) => ({ id, ...u })).filter((u) => (u.wins ?? 0) > 0 || u.tradeLink);

  function hero(s, session, sub) {
    const on = s.enabled;
    return `<div class="cx-hero"><div class="who"><div class="cx-ic">🎁</div><div><div class="ht">Skrzynki <span class="pill ${on ? 'on' : 'off'}">${on ? 'Włączone' : 'Wyłączone'}</span></div><p>${sub}</p></div></div>
      <div class="cx-act">${isAdmin(session) ? `<form method="post" action="/crates/toggle">${csrfOf(session)}<button class="cx-btn ghost">${on ? '⏸️ Wyłącz' : '▶️ Włącz'}</button></form>` : ''}<a class="cx-btn ghost" href="/crates/settings">⚙️ Ustawienia</a><a class="cx-btn" href="/crates/embed">📣 Embed</a></div></div>`;
  }

  // =================== PRZEGLĄD ===================
  async function overview(session, flash) {
    const s = db.settings(gid);
    const st = db.stats(gid);
    const pool = db.pool(gid);
    const users = db.guild(gid).users;
    const winners = winnersOf();
    const withLink = winners.filter((u) => isTradeLink(u.tradeLink)).length;
    const waiting = winners.filter((u) => (u.wins ?? 0) > 0 && !isTradeLink(u.tradeLink)).length;
    const rate = st.attempts ? (st.wins / st.attempts) * 100 : null;
    const winnerCount = Object.values(users).filter((u) => (u.wins ?? 0) > 0).length;
    const maxTop = Math.max(1, ...st.top.map((t) => t.crates));
    const medals = ['🥇', '🥈', '🥉'];
    const top = st.top.length
      ? st.top.map((t, i) => `<div class="rb"><div class="n"><span class="medal">${medals[i] ?? i + 1 + '.'}</span> ${esc(users[t.id]?.username ?? 'nieznany')}</div><div class="bar"><i style="width:${Math.round((t.crates / maxTop) * 100)}%"></i></div><div class="v">${t.crates}</div></div>`).join('')
      : '<div class="empty">Nikt jeszcze nie wylosował skrzynki.</div>';
    const recent = winners.filter((u) => u.lastWinAt).sort((a, b) => b.lastWinAt - a.lastWinAt).slice(0, 8);
    const recentHtml = recent.length
      ? recent.map((u) => `<div class="it"><div><b>${esc(u.username ?? 'nieznany')}</b><small>${esc(ago(u.lastWinAt))} · skrzynek: ${esc(u.crates ?? 0)}</small></div>${isTradeLink(u.tradeLink) ? '<span class="pill on">trade link</span>' : '<span class="pill warn">czeka</span>'}</div>`).join('')
      : '<div class="empty">Brak wygranych.</div>';
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const poolPct = pool.limited && pool.limit ? Math.round((pool.given / pool.limit) * 100) : 0;
    const msg = s.panelMessage
      ? `<a class="cx-btn ghost" target="_blank" rel="noreferrer noopener" href="https://discord.com/channels/${esc(gid)}/${esc(s.panelMessage.channelId)}/${esc(s.panelMessage.messageId)}">↗ Otwórz w Discordzie</a>`
      : '<span class="pill warn">nie wysłano</span>';
    return page(
      'Skrzynki',
      `${CSS}<div class="cx">${tabs('/crates')}
      ${hero(s, session, `Szansa <b>${esc(s.chance)}%</b>${s.tagChance ? ` · tag serwera: <b>+${esc(s.tagChance)}%</b>` : ''} · prób na osobę: <b>${esc(s.maxAttempts)}</b> · „nowy” = do <b>${esc(s.newMemberDays)}</b> dni na serwerze`)}
      <div class="cx-kpis">
        <div class="kpi"><i>👥</i><div><b>${n(st.players)}</b><span>graczy, którzy kliknęli</span></div></div>
        <div class="kpi"><i>🎯</i><div><b>${n(st.attempts)}</b><span>prób łącznie</span></div></div>
        <div class="kpi"><i>🎁</i><div><b>${n(st.wins)}</b><span>wylosowanych skrzynek</span></div></div>
        <div class="kpi"><i>📈</i><div><b>${rate === null ? '—' : `${rate.toFixed(1)}%`}</b><span>skuteczność (cel ${esc(s.chance)}%)</span></div></div>
        <div class="kpi"><i>📦</i><div><b>${n(st.crates)}</b><span>skrzynek w obiegu</span></div></div>
        <div class="kpi"><i>🔗</i><div><b>${withLink}<small style="font-size:15px;color:var(--muted)"> / ${winners.length}</small></b><span>podało trade link${waiting ? ` · <a href="/winners">${waiting} czeka</a>` : ''}</span></div></div>
      </div>
      <div class="cx-2">
        <section class="cx-card"><h2>📦 Pula skrzynek</h2><p class="sub">${pool.limited ? 'Ile skrzynek zostało do rozdania.' : 'Pula bez limitu – możesz ją ustawić w ustawieniach.'}</p>
          ${pool.limited ? `<div class="big">${n(pool.remaining)} <span class="muted" style="font-size:16px;font-weight:600">/ ${n(pool.limit)}</span></div><div class="bar" style="margin:12px 0 8px"><i style="width:${poolPct}%"></i></div><span class="muted">Rozdano ${n(pool.given)} (${poolPct}%)${pool.empty ? ' · <b>pula wyczerpana</b>' : ''}</span>` : '<div class="big">∞</div><span class="muted">Brak limitu.</span>'}</section>
        <section class="cx-card"><h2>🧭 Ścieżka gracza</h2><p class="sub">Od pierwszego kliknięcia do odebrania nagrody.</p>
          <div class="rb"><div class="n">Klikli</div><div class="bar"><i style="width:100%"></i></div><div class="v">${n(st.players)}</div></div>
          <div class="rb"><div class="n">Wygrali</div><div class="bar"><i style="width:${pct(winnerCount, st.players)}%"></i></div><div class="v">${pct(winnerCount, st.players)}%</div></div>
          <div class="rb"><div class="n">Podali link</div><div class="bar"><i style="width:${pct(withLink, winners.length)}%"></i></div><div class="v">${pct(withLink, winners.length)}%</div></div></section>
      </div>
      <div class="cx-2">
        <section class="cx-card"><h2>🏆 Top 10</h2><p class="sub">Najwięcej skrzynek w ekwipunku.</p>${top}</section>
        <section class="cx-card"><h2>🕒 Ostatnie wygrane</h2><p class="sub">Osiem najnowszych. <a href="/winners">Zobacz wszystkich →</a></p><div class="lst">${recentHtml}</div></section>
      </div>
      <section class="cx-card"><h2>📣 Embed na Discordzie</h2><p class="sub">Publiczna wiadomość z przyciskiem do otwierania skrzynek.</p><div class="cx-act">${msg}<a class="cx-btn ghost" href="/crates/embed">Zmień wygląd i wyślij</a></div></section>
      </div>`,
      { session, flash },
    );
  }

  // =================== USTAWIENIA ===================
  async function settingsPage(session, flash) {
    const s = db.settings(gid);
    const pool = db.pool(gid);
    const { channels, roles } = await lists();
    const csrf = csrfOf(session);
    const ro = isAdmin(session) ? '' : ' disabled';
    const chk = (v) => (v ? ' checked' : '');
    return page(
      'Ustawienia skrzynek',
      `${CSS}<div class="cx">${tabs('/crates/settings')}
      ${hero(s, session, 'Zasady losowania, pula i powiadomienia.')}
      <form method="post" action="/crates/settings" class="cx" style="gap:18px">${csrf}
      <div class="cx-2">
        <section class="cx-card"><h2>🎲 Zasady losowania</h2><p class="sub">Kto i z jakimi szansami może wylosować skrzynkę.</p>
          <label class="sw"><span>Skrzynki włączone<small>Wyłączone = przycisk na kanale nie działa.</small></span><input type="checkbox" name="enabled" value="1"${chk(s.enabled)}${ro}></label>
          <div class="fld"><label for="chance">Szansa na skrzynkę</label><div class="inp"><input id="chance" type="text" inputmode="decimal" name="chance" value="${esc(s.chance)}" required${ro}><span class="u">%</span></div>
            <span class="chip">≈ 1 skrzynka na ${s.chance > 0 ? esc((100 / s.chance).toFixed(1)) : '∞'} prób</span></div>
          <div class="fld"><label for="tagchance">Szansa za tag serwera</label><div class="inp"><input id="tagchance" type="text" inputmode="decimal" name="tagChance" value="${esc(s.tagChance ?? 0)}" required${ro}><span class="u">%</span></div>
            <span class="hint">Dodatkowa szansa dla osób z ustawionym tagiem tego serwera (doliczana do szansy, maks. 100%). 0 = bez bonusu.</span></div>
          <div class="fld"><label for="days">Kto jest „nowy”</label><div class="inp"><input id="days" type="number" name="newMemberDays" min="1" max="3650" value="${esc(s.newMemberDays)}" required${ro}><span class="u">dni</span></div><span class="hint">Klikać mogą osoby, które dołączyły nie dawniej niż tyle dni temu.</span></div>
          <div class="fld"><label for="attempts">Prób na osobę</label><input id="attempts" type="number" name="maxAttempts" min="1" max="1000" value="${esc(s.maxAttempts)}" required${ro}><span class="hint">Liczone na stałe, po ID konta.</span></div></section>
        <section class="cx-card"><h2>📦 Pula</h2><p class="sub">Ogranicz łączną liczbę skrzynek do rozdania.</p>
          <div class="fld" style="margin-top:0"><label for="pool">Łącznie skrzynek</label><input id="pool" type="number" name="poolLimit" min="0" max="1000000" value="${esc(s.poolLimit ?? '')}" placeholder="bez limitu"${ro}><span class="hint">Puste = bez limitu.</span></div>
          <span class="chip">Wylosowano z puli: ${n(pool.given)} · zostało: ${pool.limited ? n(pool.remaining) : '∞'}</span>
          <label class="sw"><span>Wyzeruj licznik puli<small>Zacznij liczyć od nowa przy zapisie.</small></span><input type="checkbox" name="resetPool" value="1"${ro}></label>
          <p class="muted" style="font-size:12.5px;margin:12px 0 0">Skrzynki dodane ręcznie w panelu nie zmniejszają puli.</p></section>
      </div>
      <section class="cx-card"><h2>🔔 Powiadomienia i nagrody</h2><p class="sub">Co dzieje się po wygranej.</p>
        <label class="sw"><span>DM z prośbą o trade link<small>Zwycięzca dostaje prywatną wiadomość z przyciskiem do podania linku.</small></span><input type="checkbox" name="tradeLinkDm" value="1"${chk(s.tradeLinkDm)}${ro}></label>
        <div class="cx-2" style="margin-top:6px"><div class="fld"><label for="log">Kanał logów</label><select id="log" name="logChannelId"${ro}>${options(channels, s.logChannelId, '— brak logów —', '#')}</select></div>
        <div class="fld"><label for="role">Rola za wylosowanie skrzynki</label><select id="role" name="rewardRoleId"${ro}>${options(roles, s.rewardRoleId, '— bez roli —', '@')}</select><span class="hint">Rola bota musi być wyżej niż ta rola.</span></div></div></section>
      ${isAdmin(session) ? '<div class="cx-save"><span>Zmiany odświeżą też embed na Discordzie.</span><button class="cx-btn">💾 Zapisz ustawienia</button></div>' : '<p class="muted">Zmiany ustawień: tylko administrator.</p>'}
      </form>
      ${isAdmin(session) ? `<section class="cx-card danger-zone"><h2>⚠️ Strefa ryzyka</h2><p class="sub">Zeruje licznik prób wszystkim graczom. Skrzynki i wygrane zostają, a wszyscy nowi mogą kliknąć jeszcze raz.</p>
        <form method="post" action="/crates/reset-attempts" class="cx-act">${csrf}<label class="check" style="margin:0"><input type="checkbox" name="confirm" value="1" required> Potwierdzam</label><button class="cx-btn danger">Zresetuj próby wszystkim</button></form></section>` : ''}
      </div>`,
      { session, flash },
    );
  }

  // =================== EMBED ===================
  const md = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>');

  async function embedPage(session, flash) {
    const s = db.settings(gid);
    const pool = db.pool(gid);
    const { channels } = await lists();
    const csrf = csrfOf(session);
    const color = hexOf(s.embed.color);
    const fill = (t) => String(t).replaceAll('{chance}', String(s.chance)).replaceAll('{days}', String(s.newMemberDays));
    const ro = isAdmin(session) ? '' : ' disabled';
    const link = s.panelMessage ? `<a target="_blank" rel="noreferrer noopener" href="https://discord.com/channels/${esc(gid)}/${esc(s.panelMessage.channelId)}/${esc(s.panelMessage.messageId)}">otwórz wysłany embed w Discordzie ↗</a>` : '<span class="muted">Embed nie został jeszcze wysłany.</span>';
    return page(
      'Embed skrzynek',
      `${CSS}<div class="cx">${tabs('/crates/embed')}
      ${hero(s, session, 'Wygląd publicznego embeda i wysyłka na kanał.')}
      <div class="cx-2">
        <form class="cx-card" method="post" action="/crates/embed">${csrf}<h2>🎨 Wygląd</h2><p class="sub">Podgląd po prawej pokazuje zapisane ustawienia.</p>
          <div class="fld" style="margin-top:0"><label for="title">Tytuł</label><input id="title" type="text" name="title" maxlength="256" value="${esc(s.embed.title)}" required${ro}></div>
          <div class="fld"><label for="description">Opis</label><textarea id="description" name="description" rows="7" maxlength="3500" required${ro}>${esc(s.embed.description)}</textarea><span class="hint">Zmienne: <code>{chance}</code> – szansa, <code>{days}</code> – liczba dni. Pogrubienie: <code>**tekst**</code>.</span></div>
          <div class="cx-2" style="gap:14px"><div class="fld"><label for="btn">Napis na przycisku</label><input id="btn" type="text" name="buttonLabel" maxlength="80" value="${esc(s.embed.buttonLabel)}" required${ro}></div>
          <div class="fld"><label for="color">Kolor</label><input id="color" type="color" name="color" value="${esc(color)}"${ro}></div></div>
          ${isAdmin(session) ? '<div class="cx-save" style="position:static;margin-top:18px;box-shadow:none"><span>Zapis odświeży wiadomość na Discordzie.</span><button class="cx-btn">💾 Zapisz wygląd</button></div>' : '<p class="muted">Zmiany wyglądu: tylko administrator.</p>'}</form>
        <section class="cx-card sticky"><h2>👁️ Podgląd</h2><p class="sub">Tak wygląda wiadomość na kanale.</p>
          <div class="dc"><div class="me"><div class="av">🤖</div><div style="min-width:0"><div class="nm">Krakers<em>BOT</em></div>
            <div class="emb" style="--c:${esc(color)}"><div class="t">${md(fill(s.embed.title))}</div><div class="d">${md(fill(s.embed.description))}</div>
              ${pool.limited ? `<div class="f"><b>📦 Pozostała pula</b>${pool.empty ? '<b>Pula wyczerpana</b>' : `<b>${esc(pool.remaining)}</b> z ${esc(pool.limit)} skrzynek`}</div>` : ''}
              <div class="ft">Tylko dla osób, które dołączyły do serwera w ciągu ostatnich ${esc(s.newMemberDays)} dni</div></div>
            <div class="btn${!s.enabled || pool.empty ? ' dis' : ''}">🎁 ${esc(s.embed.buttonLabel)}</div></div></div></div></section>
      </div>
      <form class="cx-card" method="post" action="/crates/send">${csrf}<h2>📣 Wyślij na kanał</h2><p class="sub">Wysłanie ponownie usuwa poprzednią wiadomość, żeby nie było dwóch aktywnych. ${link}</p>
        <div class="cx-act" style="align-items:flex-end"><div style="flex:1;min-width:220px"><label for="ch">Kanał</label><select id="ch" name="channelId" required>${options(channels, s.panelMessage?.channelId, '— wybierz kanał —', '#')}</select></div>
        <button class="cx-btn">${s.panelMessage ? '🔁 Wyślij ponownie' : '📣 Wyślij embed'}</button></div></form>
      </div>`,
      { session, flash },
    );
  }

  async function get(path, url, session, flash) {
    if (path === '/crates') return overview(session, flash);
    if (path === '/crates/settings') return settingsPage(session, flash);
    if (path === '/crates/embed') return embedPage(session, flash);
    return null;
  }

  // =================== AKCJE ===================
  async function refresh() {
    try {
      await ctx.refreshPublic();
      return db.settings(gid).panelMessage ? ' Embed na Discordzie odświeżony.' : '';
    } catch (err) {
      return ` (nie udało się odświeżyć embeda: ${String(err.message).slice(0, 80)})`;
    }
  }

  async function post(path, form, session) {
    const str = (k) => (form.get(k) ?? '').trim();
    const bad = (msg, to) => ({ to, ok: false, msg });
    const ok = (msg, to) => ({ to, ok: true, msg });
    const s = db.settings(gid);
    if (path !== '/crates/send' && !isAdmin(session)) return bad('Ta akcja wymaga konta administratora.', '/crates');

    switch (path) {
      case '/crates/toggle': {
        s.enabled = !s.enabled;
        db.save();
        console.log(`[panel] ${session.user}: skrzynki ${s.enabled ? 'włączone' : 'wyłączone'}`);
        return ok(`Skrzynki ${s.enabled ? 'włączone' : 'wyłączone'}.${await refresh()}`, '/crates');
      }
      case '/crates/settings': {
        const { channels, roles } = await lists();
        const errors = [];
        const num = (k) => (str(k) === '' ? NaN : Number(str(k).replace(',', '.')));
        const chance = num('chance');
        if (!Number.isFinite(chance) || chance < 0 || chance > 100) errors.push('Szansa: liczba 0–100.');
        const tagChance = str('tagChance') === '' ? 0 : num('tagChance');
        if (!Number.isFinite(tagChance) || tagChance < 0 || tagChance > 100)
          errors.push('Szansa za tag serwera: liczba 0–100.');
        const days = num('newMemberDays');
        if (!Number.isInteger(days) || days < 1 || days > 3650) errors.push('Dni: liczba całkowita 1–3650.');
        const attempts = num('maxAttempts');
        if (!Number.isInteger(attempts) || attempts < 1 || attempts > 1000) errors.push('Próby: liczba całkowita 1–1000.');
        let poolLimit = null;
        if (str('poolLimit') !== '') {
          const p = Number(str('poolLimit'));
          if (!Number.isInteger(p) || p < 0 || p > 1_000_000) errors.push('Pula: puste albo liczba całkowita 0–1 000 000.');
          else poolLimit = p;
        }
        const logChannelId = str('logChannelId') || null;
        if (logChannelId && logChannelId !== s.logChannelId && !channels.some((c) => c.id === logChannelId)) errors.push('Nie ma takiego kanału logów.');
        const rewardRoleId = str('rewardRoleId') || null;
        if (rewardRoleId && rewardRoleId !== s.rewardRoleId && !roles.some((r) => r.id === rewardRoleId)) errors.push('Nie ma takiej roli.');
        if (errors.length) return bad(errors.join(' '), '/crates/settings');
        const value = { enabled: form.get('enabled') === '1', tradeLinkDm: form.get('tradeLinkDm') === '1', chance: Math.round(chance * 100) / 100, tagChance: Math.round(tagChance * 100) / 100, newMemberDays: days, maxAttempts: attempts, poolLimit, logChannelId, rewardRoleId };
        if (form.get('resetPool') === '1') value.poolGiven = 0;
        if (s.poolLimit == null && poolLimit != null) value.poolGiven = 0; // nowy limit startuje od zera
        Object.assign(s, value);
        db.save();
        console.log(`[panel] ${session.user} zapisał ustawienia skrzynek`);
        return ok(`Zapisano ustawienia.${await refresh()}`, '/crates/settings');
      }
      case '/crates/embed': {
        const title = str('title');
        const description = (form.get('description') ?? '').trim();
        const buttonLabel = str('buttonLabel');
        const color = str('color');
        if (!title || title.length > 256) return bad('Tytuł: 1–256 znaków.', '/crates/embed');
        if (!description || description.length > 3500) return bad('Opis: 1–3500 znaków.', '/crates/embed');
        if (!buttonLabel || buttonLabel.length > 80) return bad('Napis na przycisku: 1–80 znaków.', '/crates/embed');
        if (!/^#[0-9a-f]{6}$/i.test(color)) return bad('Nieprawidłowy kolor.', '/crates/embed');
        s.embed = { ...s.embed, title, description, buttonLabel, color: parseInt(color.slice(1), 16) };
        db.save();
        return ok(`Zapisano wygląd embeda.${await refresh()}`, '/crates/embed');
      }
      case '/crates/send': {
        const channelId = str('channelId');
        const { channels } = await lists();
        if (!channels.some((c) => c.id === channelId)) return bad('Wybierz poprawny kanał.', '/crates/embed');
        try {
          await ctx.sendEmbed(channelId);
        } catch (err) {
          return bad(`Nie udało się wysłać embeda: ${err.message}`, '/crates/embed');
        }
        console.log(`[panel] ${session.user} wysłał embed skrzynek na kanał ${channelId}`);
        return ok('Embed wysłany!', '/crates/embed');
      }
      case '/crates/reset-attempts': {
        if (form.get('confirm') !== '1') return bad('Zaznacz „Potwierdzam”.', '/crates/settings');
        let count = 0;
        for (const u of Object.values(db.guild(gid).users)) {
          if (u.attempts) count++;
          u.attempts = 0;
        }
        db.save();
        console.log(`[panel] ${session.user} zresetował próby (${count})`);
        return ok(`Wyzerowano próby (${count} graczy).`, '/crates/settings');
      }
      default:
        return null;
    }
  }

  return { get, post };
}

module.exports = { web };
