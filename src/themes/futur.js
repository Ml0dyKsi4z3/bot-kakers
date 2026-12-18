// futur.js: futurystyczny wygląd panelu (glassmorphism + neon), tło ze zdjęcia (wgrane w panelu), ekran logowania.
// Nakładka CSS na gotowy HTML (bez skryptów, zgodna z CSP). Nie zmienia logiki, tylko wygląd.
const CSS = `
:root{--neon:color-mix(in srgb,var(--accent) 60%,#000)}
body{background-image:linear-gradient(rgba(0,0,0,var(--dim,.45)),rgba(0,0,0,var(--dim,.45))),var(--bgimg,none);background-size:cover;background-position:center;background-attachment:fixed}
.card,.stat,.flash{background:color-mix(in srgb,var(--card) 72%,transparent)!important;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid color-mix(in srgb,var(--accent) 35%,var(--line));box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 20%,transparent),0 30px 60px -30px rgba(0,0,0,.9)}
.card:hover{border-color:var(--accent);box-shadow:0 0 24px -6px var(--accent),0 30px 60px -30px rgba(0,0,0,.9)}
button{background:linear-gradient(135deg,var(--accent),var(--neon));box-shadow:0 0 18px -4px var(--accent),0 10px 24px -10px var(--accent)}
button:hover{filter:brightness(1.15)}
input,select,textarea{background:color-mix(in srgb,var(--bg) 65%,transparent)!important;backdrop-filter:blur(10px);border:1px solid color-mix(in srgb,var(--accent) 25%,var(--line))}
input:focus,select:focus,textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 30%,transparent)}
.login{max-width:440px;padding:36px;border-radius:20px}
.login h2{font-size:24px;margin-bottom:6px;letter-spacing:.02em}
.login .sub{color:var(--muted);font-size:13px;margin-bottom:20px}
.dcb{display:flex;gap:10px;align-items:center;justify-content:center;width:100%;padding:14px;border-radius:14px;background:#5865f2;color:#fff;font-weight:700;text-decoration:none;box-shadow:0 0 20px -4px #5865f2}
.dcb:hover{filter:brightness(1.12);text-decoration:none}
.dcb svg{width:22px;height:22px;fill:#fff}
.divider{display:flex;align-items:center;gap:12px;margin:20px 0;color:var(--muted);font-size:12px}
.divider::before,.divider::after{content:"";flex:1;height:1px;background:var(--line)}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

function inject(html,p){
  if(typeof html!=='string'||!html.includes('</head>'))return html;
  const img=p?.bgImage&&/^https?:\/\//.test(p.bgImage)?p.bgImage:'';
  const dim=(Number(p?.bgDim)||45)/100;
  const css=CSS.replace('--bgimg,none',img?`url("${img}")`:'none').replace('var(--dim,.45)',`var(--dim,${dim})`);
  return html.replace('</head>',()=>`<style id="futur">${css}</style></head>`);
}

function loginPage(error,oauthUrl){
  return `<form class="card login" method="post" action="/login">
    <h2>Herbatniki Panel</h2>
    <div class="sub">Zaloguj się, aby zarządzać serwerem.</div>
    ${error?`<div class="flash err">${esc(error)}</div>`:''}
    ${oauthUrl?`<a class="dcb" href="${oauthUrl}"><svg viewBox="0 0 24 24"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.9 3l-.2.4a18 18 0 0 1 4 2 29 29 0 0 0-15.4 0 18 18 0 0 1 4-2L8.1 3a19.8 19.8 0 0 0-4.4 1.4C1.3 9 1 13.5 1.2 18a19.9 19.9 0 0 0 6 3l.5-.7a13 13 0 0 1-2-.9l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 .9l.5.7a19.9 19.9 0 0 0 6-3c.3-5-.6-9.5-2.9-13.6ZM8.7 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm6.6 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg> Zaloguj przez Discord</a><div class="divider">lub</div>`:''}
    <label for="username">Login</label>
    <input id="username" type="text" name="username" autocomplete="username" required>
    <label for="password">Hasło</label>
    <input id="password" type="password" name="password" autocomplete="current-password" required>
    <div style="margin-top:16px"><button>Zaloguj</button></div>
  </form>`;
}

module.exports={inject,loginPage};
