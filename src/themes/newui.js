// newui.js: nowoczesny wygląd panelu (glassmorphism), tło ze zdjęcia (wgrane w panelu), ekran logowania.
// Nakładka CSS na gotowy HTML (bez skryptów, zgodna z CSP). Nie zmienia logiki, tylko wygląd.
const CSS = `
:root{--glass:color-mix(in srgb,var(--card) 78%,transparent);--glass2:color-mix(in srgb,var(--card) 92%,transparent)}
body{background-image:linear-gradient(rgba(0,0,0,var(--dim,.35)),rgba(0,0,0,var(--dim,.35))),var(--bgimg,none);background-size:cover;background-position:center;background-attachment:fixed}
.card,.stat,.flash{background:var(--glass)!important;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid color-mix(in srgb,#fff 12%,var(--line));box-shadow:0 20px 50px -25px rgba(0,0,0,.8)}
.card:hover{border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}
button{background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 60%,#000));box-shadow:0 10px 24px -10px var(--accent)}
button:hover{filter:brightness(1.12)}
input,select,textarea{background:color-mix(in srgb,var(--bg) 70%,transparent)!important;backdrop-filter:blur(8px)}
.login{max-width:420px;padding:32px;border-radius:18px}
.login h2{font-size:22px;margin-bottom:4px}
.login .sub{color:var(--muted);font-size:13px;margin-bottom:18px}
.dcb{display:flex;gap:10px;align-items:center;justify-content:center;width:100%;padding:12px;border-radius:12px;background:#5865f2;color:#fff;font-weight:700;text-decoration:none;box-shadow:0 10px 24px -10px #5865f2}
.dcb:hover{filter:brightness(1.1);text-decoration:none}
.dcb svg{width:20px;height:20px;fill:#fff}
.divider{display:flex;align-items:center;gap:12px;margin:18px 0;color:var(--muted);font-size:12px}
.divider::before,.divider::after{content:"";flex:1;height:1px;background:var(--line)}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

/** Wstrzykuje CSS do HTML-a (wywoływane z web.js przed send). */
function inject(html, p) {
  if (typeof html !== 'string' || !html.includes('</head>')) return html;
  const img = p?.bgImage && /^https?:\/\//.test(p.bgImage) ? p.bgImage : '';
  const dim = (Number(p?.bgDim) || 40) / 100;
  const css = CSS.replace('--bgimg,none', img ? `url("${img}")` : 'none').replace('var(--dim,.35)', `var(--dim,${dim})`);
  return html.replace('</head>', () => `<style id="newui">${css}</style></head>`);
}

/** Ekran logowania: Discord + login/hasło. */
function loginPage(error, oauthUrl) {
  return `<form class="card login" method="post" action="/login">
    <h2>Herbatniki Panel</h2>
    <div class="sub">Zaloguj się, aby zarządzać serwerem.</div>
    ${error ? `<div class="flash err">${esc(error)}</div>` : ''}
    ${oauthUrl ? `<a class="dcb" href="${oauthUrl}"><svg viewBox="0 0 24 24"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.9 3l-.2.4a18 18 0 0 1 4 2 29 29 0 0 0-15.4 0 18 18 0 0 1 4-2L8.1 3a19.8 19.8 0 0 0-4.4 1.4C1.3 9 1 13.5 1.2 18a19.9 19.9 0 0 0 6 3l.5-.7a13 13 0 0 1-2-.9l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 .9l.5.7a19.9 19.9 0 0 0 6-3c.3-5-.6-9.5-2.9-13.6ZM8.7 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm6.6 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg> Zaloguj przez Discord</a><div class="divider">lub</div>` : ''}
    <label for="username">Login</label>
    <input id="username" type="text" name="username" autocomplete="username" required>
    <label for="password">Hasło</label>
    <input id="password" type="password" name="password" autocomplete="current-password" required>
    <div style="margin-top:16px"><button>Zaloguj</button></div>
  </form>`;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
module.exports = { inject, loginPage };
