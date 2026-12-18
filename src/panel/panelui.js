// panelui.js: wygląd panelu napisany od zera — design system + nowy układ strony.
// Nakładka na gotowy HTML: bez skryptów, zgodna z CSP (style-src 'unsafe-inline').
// Wyłączenie: PANEL_UI=classic w .env → zostaje wygląd bazowy z web.js.
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
/** Uruchamia obsługę żądania z zapamiętaną ścieżką (podświetlanie aktywnej pozycji menu). */
function run(rawUrl, fn) {
  let path = '/';
  try { path = new URL(rawUrl, 'http://x').pathname; } catch { /* zostaje „/” */ }
  return als.run({ path }, fn);
}
const currentPath = () => als.getStore()?.path ?? null;
const classic = () => process.env.PANEL_UI === 'classic';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const ROLE = { admin: 'Administrator', mod: 'Moderator' };
const PICTO = /^(\p{Extended_Pictographic}\uFE0F?)\s*([\s\S]*)$/u;
const initial = (t) => {
  const s = String(t ?? '').trim();
  return s ? [...s][0].toUpperCase() : '?';
};
const px = (v, def, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.min(hi, Math.max(lo, Math.round(n))) : def;
};

// ---------- palety ----------
function palette(theme, accent) {
  const light = theme === 'light';
  const amoled = theme === 'amoled';
  const t = light
    ? {
        scheme: 'light', bg: '#f4f5f9', card: '#ffffff', card2: '#ffffff',
        line: '#e3e6ee', line2: '#cfd5e2', text: '#12161f', muted: '#5e6678',
        shadow: '0 1px 2px rgba(16,24,40,.05),0 20px 44px -30px rgba(16,24,40,.28)',
        ring: '0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)',
        glow: '0 16px 34px -20px color-mix(in srgb,var(--accent) 48%,transparent)',
        hair: 'rgba(16,24,40,.06)', accent2: '#0ea5e9', ok: '#15803d', err: '#c01d3d',
      }
    : amoled
      ? {
          scheme: 'dark', bg: '#000000', card: '#070709', card2: '#0b0b0e',
          line: '#1b1b20', line2: '#26262d', text: '#f1f3f8', muted: '#8a90a2',
          shadow: '0 1px 0 rgba(255,255,255,.03) inset,0 26px 50px -32px #000',
          ring: '0 0 0 3px color-mix(in srgb,var(--accent) 26%,transparent)',
          glow: '0 18px 40px -20px color-mix(in srgb,var(--accent) 65%,transparent)',
          hair: 'rgba(255,255,255,.05)', accent2: '#22d3ee', ok: '#2fd073', err: '#ff5470',
        }
      : {
          scheme: 'dark', bg: '#08090d', card: '#0f1117', card2: '#14161d',
          line: '#1e222b', line2: '#2a2f3a', text: '#edf0f7', muted: '#8b93a7',
          shadow: '0 1px 0 rgba(255,255,255,.04) inset,0 26px 52px -32px rgba(0,0,0,.95)',
          ring: '0 0 0 3px color-mix(in srgb,var(--accent) 24%,transparent)',
          glow: '0 18px 40px -18px color-mix(in srgb,var(--accent) 55%,transparent)',
          hair: 'rgba(255,255,255,.06)', accent2: '#22d3ee', ok: '#2fd073', err: '#ff5470',
        };
  return `color-scheme:${t.scheme};--bg:${t.bg};--card:${t.card};--card2:${t.card2};--line:${t.line};--line2:${t.line2};--text:${t.text};--muted:${t.muted};--accent:${accent};--accent2:${t.accent2};--ok:${t.ok};--err:${t.err};--shadow:${t.shadow};--ring:${t.ring};--glow:${t.glow};--hair:${t.hair}`;
}

// ---------- CSS ----------
const CSS = `
/* ===== fundament ===== */
*,*::before,*::after{box-sizing:border-box}
:root{--r:16px;--sw:284px;--tb:66px;--w:1120px;--grad:linear-gradient(135deg,var(--accent),var(--accent2))}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;color:var(--text);font:15px/1.55 Inter,"SF Pro Text",-apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,Roboto,sans-serif;letter-spacing:.004em;-webkit-font-smoothing:antialiased;min-height:100vh}
::selection{background:color-mix(in srgb,var(--accent) 45%,transparent)}
:focus-visible{outline:2px solid color-mix(in srgb,var(--accent) 75%,#fff);outline-offset:2px;border-radius:8px}
*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted) 45%,transparent) transparent}
::-webkit-scrollbar{width:11px;height:11px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{border-radius:99px;border:3px solid transparent;background:color-mix(in srgb,var(--muted) 40%,transparent);background-clip:content-box}
::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--muted) 65%,transparent);background-clip:content-box}
a{color:color-mix(in srgb,var(--accent) 72%,var(--text));text-decoration:none}
a:hover{color:var(--text);text-decoration:underline;text-underline-offset:3px}
hr{border:0;border-top:1px solid var(--line);margin:20px 0}
code{border:1px solid var(--line);background:color-mix(in srgb,var(--text) 6%,transparent);padding:1px 6px;border-radius:6px;font:12.5px/1.6 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.muted{color:var(--muted)}
.break{word-break:break-all}
h1,h2,h3,h4{margin:0;font-weight:650;letter-spacing:-.01em}
h2{font-size:16px}

/* ===== układ aplikacji ===== */
body.app{display:grid;grid-template-columns:var(--sw) minmax(0,1fr);grid-template-rows:var(--tb) minmax(0,1fr);min-height:100vh}
body.app::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(1200px 520px at 88% -12%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 62%),radial-gradient(900px 480px at -12% 112%,color-mix(in srgb,var(--accent2) 9%,transparent),transparent 58%)}

/* ===== sidebar ===== */
.side{grid-column:1;grid-row:1/-1;position:sticky;top:0;align-self:start;height:100vh;display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--line);background:linear-gradient(180deg,color-mix(in srgb,var(--card2) 94%,transparent),color-mix(in srgb,var(--bg) 92%,var(--card)));-webkit-backdrop-filter:saturate(1.4) blur(20px);backdrop-filter:saturate(1.4) blur(20px)}
.side .brand a{display:flex;align-items:center;gap:12px;padding:19px 18px 17px;color:var(--text);text-decoration:none;border-bottom:1px solid var(--line)}
.side .brand a:hover{text-decoration:none}
.side .logo{flex:none;width:40px;height:40px;border-radius:13px;display:grid;place-items:center;font:800 19px/1 Inter,system-ui,sans-serif;color:#fff;background:var(--grad);box-shadow:0 14px 28px -14px color-mix(in srgb,var(--accent) 90%,transparent),0 1px 0 rgba(255,255,255,.3) inset}
.side .bt{min-width:0}
.side .bt b{display:block;font-size:14px;font-weight:700;line-height:1.25;letter-spacing:.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side .bt small{display:block;margin-top:3px;font-size:10.5px;font-weight:650;letter-spacing:.13em;text-transform:uppercase;color:var(--muted)}
.sn{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px 12px 18px}
.sg{margin:0 0 3px}
.sl{list-style:none;display:flex;align-items:center;gap:10px;padding:8px 10px;margin:3px 0 2px;border-radius:10px;font-size:10.5px;font-weight:750;letter-spacing:.13em;text-transform:uppercase;color:var(--muted);cursor:pointer;user-select:none;transition:background .14s,color .14s}
.sl::-webkit-details-marker,.sl::marker{display:none;content:""}
.sl:hover{background:color-mix(in srgb,var(--text) 6%,transparent);color:var(--text)}
.sl i{font-style:normal;font-size:13px;letter-spacing:0;line-height:1}
.slt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl .chev{flex:none;width:16px;height:16px;display:grid;place-items:center;transition:transform .18s}
.sl .chev::before{content:"";width:6px;height:6px;border-right:1.8px solid currentColor;border-bottom:1.8px solid currentColor;transform:rotate(45deg);margin-top:-3px;opacity:.75}
.sg[open]>.sl{color:var(--text)}
.sg[open]>.sl .chev{transform:rotate(180deg)}
.sgl{display:block;margin:0 0 6px;padding:2px 0 2px 12px;border-left:1px solid color-mix(in srgb,var(--line) 92%,transparent)}
.ssub{padding:12px 10px 3px;font-size:10px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);opacity:.85}
.ssub:first-child{padding-top:4px}
.it{position:relative;display:flex;align-items:center;gap:10px;padding:7px 10px;margin:1px 0;border-radius:9px;color:var(--muted);font-size:13.5px;font-weight:500;transition:background .13s,color .13s;text-decoration:none}
.it:hover{background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text);text-decoration:none}
.it.on{color:var(--text);font-weight:650;background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 26%,transparent),color-mix(in srgb,var(--accent) 5%,transparent));box-shadow:0 1px 0 color-mix(in srgb,var(--hair) 100%,transparent) inset}
.it.on::before{content:"";position:absolute;left:-12px;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--grad);box-shadow:0 0 14px color-mix(in srgb,var(--accent) 80%,transparent)}
.it.top{font-size:13.5px;font-weight:600;padding:9px 10px;margin:2px 0}
.it.top i{flex:none;width:20px;text-align:center;font-style:normal;font-size:14px}
.foot{margin-top:auto;display:flex;align-items:center;gap:8px;padding:12px;border-top:1px solid var(--line);background:color-mix(in srgb,var(--bg) 55%,transparent)}
.foot .me{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:7px 8px;border-radius:11px;color:var(--text);text-decoration:none;transition:background .14s}
.foot .me:hover{background:color-mix(in srgb,var(--text) 7%,transparent);text-decoration:none}
.ava{flex:none;width:34px;height:34px;border-radius:11px;display:grid;place-items:center;font-size:13.5px;font-weight:750;color:#fff;background:var(--grad);box-shadow:0 8px 18px -10px color-mix(in srgb,var(--accent) 85%,transparent)}
.foot .nm{min-width:0;line-height:1.25}
.foot .nm b{display:block;font-size:13.5px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.foot .nm small{display:block;font-size:11.5px;color:var(--muted)}
.foot form{margin:0}
.foot .lg{display:grid;place-items:center;width:38px;height:38px;padding:0;font-size:15px;line-height:1;color:var(--muted);background:color-mix(in srgb,var(--text) 6%,transparent);border:1px solid var(--line);box-shadow:none;border-radius:11px}
.foot .lg:hover{color:var(--err);border-color:color-mix(in srgb,var(--err) 45%,var(--line));background:color-mix(in srgb,var(--err) 14%,transparent);filter:none;transform:none}

/* ===== topbar ===== */
.topbar{grid-column:2;grid-row:1;position:sticky;top:0;z-index:40;display:flex;align-items:center;gap:14px;padding:0 28px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 76%,transparent);-webkit-backdrop-filter:saturate(1.5) blur(18px);backdrop-filter:saturate(1.5) blur(18px)}
.crumb{display:flex;align-items:center;gap:9px;min-width:0;font-size:13.5px;color:var(--muted);white-space:nowrap;overflow:hidden}
.crumb b{color:var(--text);font-weight:650;overflow:hidden;text-overflow:ellipsis}
.crumb .sep{opacity:.45}
.tb-r{margin-left:auto;display:flex;align-items:center;gap:10px}
.chip{display:flex;align-items:center;gap:9px;padding:5px 13px 5px 6px;border:1px solid var(--line);border-radius:99px;font-size:13px;color:var(--text);background:color-mix(in srgb,var(--card) 72%,transparent);transition:border-color .14s,background .14s}
.chip:hover{border-color:color-mix(in srgb,var(--accent) 55%,var(--line));text-decoration:none}
.chip .ava{width:26px;height:26px;border-radius:9px;font-size:11.5px;box-shadow:none}
.chip em{font-style:normal;font-size:11.5px;color:var(--muted)}

/* ===== treść ===== */
main{grid-column:2;grid-row:2;width:100%;max-width:var(--w);margin:0 auto;padding:30px 28px 64px;display:flex;flex-direction:column;gap:18px;min-width:0;animation:panelIn .34s ease both}
main>*{min-width:0}
.phead{padding:4px 2px 6px}
.phead .eyebrow{display:inline-flex;align-items:center;gap:7px;font-size:10.5px;font-weight:750;letter-spacing:.17em;text-transform:uppercase;color:color-mix(in srgb,var(--accent) 65%,var(--muted))}
.phead .eyebrow::before{content:"";width:6px;height:6px;border-radius:2px;background:var(--grad);box-shadow:0 0 10px color-mix(in srgb,var(--accent) 80%,transparent)}
.phead .ptitle{margin:9px 0 0;font-size:27px;line-height:1.16;font-weight:750;letter-spacing:-.025em;background:linear-gradient(115deg,var(--text),color-mix(in srgb,var(--text) 62%,var(--muted)));-webkit-background-clip:text;background-clip:text;color:transparent}

/* ===== karty ===== */
.card{position:relative;margin:0;padding:22px;border:1px solid var(--line);border-radius:var(--r);background:linear-gradient(180deg,color-mix(in srgb,var(--card2) var(--cardalpha,100%),transparent),color-mix(in srgb,var(--card) var(--cardalpha,100%),transparent));box-shadow:var(--shadow);transition:border-color .18s,box-shadow .18s,transform .18s}
.card::after{content:"";position:absolute;inset:0 0 auto;height:1px;border-radius:var(--r) var(--r) 0 0;background:linear-gradient(90deg,transparent,var(--hair),transparent);pointer-events:none}
.card:hover{border-color:color-mix(in srgb,var(--line) 55%,var(--accent) 22%);box-shadow:var(--shadow),0 0 0 1px color-mix(in srgb,var(--accent) 8%,transparent)}
.card h2{display:flex;align-items:center;gap:11px;margin:0 0 16px;font-size:15.5px;font-weight:650}
.card h2::before{content:"";flex:none;width:3px;height:17px;border-radius:3px;background:var(--grad);box-shadow:0 0 12px color-mix(in srgb,var(--accent) 60%,transparent)}
.card h2 a{color:inherit}
.card p.muted{margin-top:-6px}

/* ===== statystyki ===== */
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(172px,1fr));gap:12px}
.stat{position:relative;overflow:hidden;padding:15px 16px 14px;border:1px solid var(--line);border-radius:calc(var(--r) - 5px);background:linear-gradient(158deg,color-mix(in srgb,var(--accent) 11%,var(--card2)),var(--card));transition:transform .16s,border-color .16s,box-shadow .16s}
.stat:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent) 38%,var(--line));box-shadow:0 18px 32px -24px color-mix(in srgb,var(--accent) 70%,transparent)}
.stat::after{content:"";position:absolute;right:-36px;top:-46px;width:118px;height:118px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 26%,transparent),transparent 68%);pointer-events:none}
.stat b{position:relative;display:block;font-size:25px;font-weight:750;line-height:1.22;letter-spacing:-.03em;font-variant-numeric:tabular-nums;background:linear-gradient(118deg,var(--text) 30%,color-mix(in srgb,var(--accent) 60%,var(--text)));-webkit-background-clip:text;background-clip:text;color:transparent}
.stat b a{color:inherit;-webkit-text-fill-color:currentColor}
.stat span{display:block;margin-top:6px;font-size:12px;color:var(--muted);line-height:1.4}

/* ===== formularze ===== */
label{display:block;margin:16px 0 7px;font-size:12.5px;font-weight:650;letter-spacing:.01em;color:color-mix(in srgb,var(--text) 88%,var(--muted))}
.hint{display:block;margin-top:6px;font-size:12px;line-height:1.5;font-weight:400;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:0 16px}
.row{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}
.row>div{flex:1;min-width:160px}
.actions{display:flex;gap:6px;flex-wrap:wrap}
.actions form{margin:0}
input[type=text],input[type=number],input[type=password],input[type=email],input[type=url],input[type=search],select,textarea{width:100%;min-height:42px;padding:10px 13px;border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--bg) 62%,var(--card));color:var(--text);font:inherit;transition:border-color .16s,box-shadow .16s,background .16s}
input[type=text]:hover,input[type=number]:hover,input[type=password]:hover,input[type=email]:hover,input[type=url]:hover,select:hover,textarea:hover{border-color:var(--line2);background:color-mix(in srgb,var(--bg) 45%,var(--card))}
input[type=text]:focus,input[type=number]:focus,input[type=password]:focus,input[type=email]:focus,input[type=url]:focus,select:focus,textarea:focus{outline:0;border-color:color-mix(in srgb,var(--accent) 80%,var(--line));box-shadow:var(--ring);background:color-mix(in srgb,var(--bg) 40%,var(--card))}
input::placeholder,textarea::placeholder{color:color-mix(in srgb,var(--muted) 72%,transparent)}
textarea{min-height:112px;line-height:1.58;resize:vertical}
select:not([multiple]){-webkit-appearance:none;appearance:none;padding-right:38px;background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);background-position:calc(100% - 20px) 52%,calc(100% - 15px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat}
select[multiple]{padding:6px;min-height:132px}
input[type=color]{width:58px;height:42px;padding:3px;border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--bg) 62%,var(--card));cursor:pointer}
input[type=file]{width:100%;font:inherit;color:var(--muted);padding:8px 0}
input[type=file]::file-selector-button{margin-right:12px;padding:8px 15px;border:1px solid var(--line);border-radius:9px;background:color-mix(in srgb,var(--text) 6%,transparent);color:var(--text);font:inherit;font-weight:600;cursor:pointer;transition:border-color .14s,background .14s}
input[type=file]::file-selector-button:hover{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,transparent)}

/* przełączniki */
.check{display:flex;align-items:center;gap:11px;margin:16px 0 0;font-size:13.5px;font-weight:550;cursor:pointer;user-select:none}
.check input[type=checkbox]{-webkit-appearance:none;appearance:none;flex:none;width:42px;height:24px;margin:0;padding:0;border:1px solid var(--line2);border-radius:99px;background:color-mix(in srgb,var(--muted) 30%,transparent);position:relative;cursor:pointer;transition:background .18s,border-color .18s}
.check input[type=checkbox]::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.45);transition:transform .18s}
.check input[type=checkbox]:checked{background:var(--grad);border-color:color-mix(in srgb,var(--accent) 65%,#fff)}
.check input[type=checkbox]:checked::after{transform:translateX(18px)}
.check input[type=checkbox]:disabled{opacity:.5;cursor:not-allowed}

/* ===== przyciski ===== */
button{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:9px 18px;border:1px solid transparent;border-radius:10px;font:inherit;font-weight:650;font-size:13.5px;letter-spacing:.005em;color:#fff;background:var(--grad);box-shadow:0 1px 0 rgba(255,255,255,.22) inset,var(--glow);cursor:pointer;transition:filter .14s,transform .12s,box-shadow .14s,border-color .14s,background .14s}
button:hover{filter:brightness(1.08);transform:translateY(-1px)}
button:active{transform:none;filter:brightness(.96)}
button:disabled{opacity:.5;cursor:not-allowed;transform:none;filter:none}
button.link{padding:0;border:0;background:none;box-shadow:none;color:inherit;font:inherit;font-weight:inherit;transform:none}
button.link:hover{filter:none;text-decoration:underline;text-underline-offset:3px;transform:none}
button.small{padding:5px 12px;border:1px solid var(--line);font-size:12.5px;font-weight:600;color:var(--text);background:color-mix(in srgb,var(--text) 6%,transparent);box-shadow:none}
button.small:hover{border-color:color-mix(in srgb,var(--accent) 55%,var(--line));background:color-mix(in srgb,var(--accent) 12%,transparent);transform:none;filter:none}
button.danger{background:linear-gradient(180deg,color-mix(in srgb,var(--err) 88%,#fff),var(--err));box-shadow:0 1px 0 rgba(255,255,255,.2) inset,0 12px 26px -16px color-mix(in srgb,var(--err) 80%,transparent)}
button.small.danger{color:var(--err);border-color:color-mix(in srgb,var(--err) 42%,var(--line));background:color-mix(in srgb,var(--err) 12%,transparent);box-shadow:none}
button.small.danger:hover{color:#fff;border-color:var(--err);background:var(--err)}

/* ===== komunikaty ===== */
.flash{display:flex;align-items:flex-start;gap:11px;padding:13px 16px;border:1px solid;border-radius:12px;font-size:13.5px;font-weight:550;line-height:1.45;box-shadow:var(--shadow);animation:panelIn .3s ease both}
.flash::before{flex:none;font-weight:800;line-height:1.4}
.flash.ok{color:color-mix(in srgb,var(--ok) 72%,var(--text));border-color:color-mix(in srgb,var(--ok) 40%,var(--line));background:color-mix(in srgb,var(--ok) 13%,var(--card))}
.flash.ok::before{content:"✓";color:var(--ok)}
.flash.err{color:color-mix(in srgb,var(--err) 74%,var(--text));border-color:color-mix(in srgb,var(--err) 40%,var(--line));background:color-mix(in srgb,var(--err) 13%,var(--card))}
.flash.err::before{content:"!";color:var(--err)}

/* ===== tabele ===== */
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:calc(var(--r) - 5px);background:color-mix(in srgb,var(--card) 70%,transparent)}
table{width:100%;border-collapse:separate;border-spacing:0;font-size:13.5px;font-variant-numeric:tabular-nums}
th{position:relative;text-align:left;padding:11px 14px;font-size:10.5px;font-weight:750;letter-spacing:.11em;text-transform:uppercase;color:var(--muted);background:color-mix(in srgb,var(--text) 4%,transparent);border-bottom:1px solid var(--line);white-space:nowrap}
td{text-align:left;padding:11px 14px;border-bottom:1px solid color-mix(in srgb,var(--line) 72%,transparent);vertical-align:middle}
tbody tr{transition:background .12s}
tbody tr:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
tbody tr:last-child td{border-bottom:0}

/* ===== szczegóły ===== */
details>summary{cursor:pointer;font-weight:600;color:var(--muted);padding:6px 0;transition:color .14s}
details>summary:hover{color:var(--text)}
details[open]>summary{color:var(--text)}

/* ===== ekran logowania ===== */
body.auth{display:grid;place-items:center;min-height:100vh;padding:36px 18px;background-image:radial-gradient(900px 460px at 50% -12%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 62%),radial-gradient(700px 400px at 92% 108%,color-mix(in srgb,var(--accent2) 10%,transparent),transparent 60%)}
.auth-box{width:100%;max-width:420px;animation:panelIn .4s ease both}
.auth-brand{display:flex;align-items:center;gap:13px;margin:0 0 20px;padding:0 4px}
.auth-brand .logo{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font:800 21px/1 Inter,system-ui,sans-serif;color:#fff;background:var(--grad);box-shadow:0 18px 36px -18px color-mix(in srgb,var(--accent) 90%,transparent),0 1px 0 rgba(255,255,255,.3) inset}
.auth-brand b{display:block;font-size:15px;font-weight:700;line-height:1.3}
.auth-brand span{display:block;margin-top:3px;font-size:10.5px;font-weight:650;letter-spacing:.13em;text-transform:uppercase;color:var(--muted)}
body.auth main{display:block;padding:0;margin:0;max-width:none;animation:none}
body.auth .login{margin:0;max-width:none;padding:26px;box-shadow:0 30px 70px -34px rgba(0,0,0,.9)}
body.auth .login h2{justify-content:flex-start;font-size:20px;margin:0 0 4px}
body.auth .login h2::before{display:none}
body.auth .login button[type=submit],body.auth .login>button{width:100%;margin-top:20px;padding:11px 18px;font-size:14px}
.auth-foot{margin:18px 0 0;text-align:center;font-size:11.5px;color:var(--muted)}

/* ===== animacje i media ===== */
@keyframes panelIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (max-width:1020px){
  body.app{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto minmax(0,1fr)}
  .side{grid-column:1;grid-row:2;position:static;height:auto;max-height:min(54vh,470px);border-right:0;border-bottom:1px solid var(--line)}
  .topbar{grid-column:1;grid-row:3;position:static;padding:0 16px}
  main{grid-column:1;grid-row:4;padding:20px 16px 48px}
  .chip em{display:none}
  .phead .ptitle{font-size:23px}
}
@media (max-width:640px){
  .stats{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}
  .card{padding:17px}
  .phead .ptitle{font-size:21px}
  .chip{padding:4px 6px}
  .chip .ava{margin-right:0}
  .crumb{font-size:12.5px}
}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
@media print{.side,.topbar{display:none}body.app{display:block}main{max-width:none;padding:0;margin:0}}
`;

function css(p = {}) {
  const theme = ['light', 'amoled'].includes(p?.theme) ? p.theme : 'dark';
  const accent = /^#[0-9a-f]{6}$/i.test(p?.accent ?? '') ? p.accent : '#7c5cff';
  const radius = px(p?.radius, 16, 0, 24);
  const width = px(p?.width, 1120, 700, 1600);
  return `:root{${palette(theme, accent)};--r:${radius}px;--w:${width}px}${CSS}`;
}

/** Dokleja style panelu tuż przed </head> (raz na stronę). */
function inject(html, p) {
  if (classic()) return html;
  if (typeof html !== 'string' || !html.includes('</head>') || html.includes('id="panelui"')) return html;
  return html.replace('</head>', () => `<style id="panelui">${css(p)}</style></head>`);
}

// ---------- menu ----------
/** Sekcje menu z danych panelpro; z „Ustawień” bierzemy tylko część „Panel” (reszta to duplikaty). */
function sections(model, session) {
  const admin = session.role === 'admin';
  const out = [];
  for (const g of model.groups ?? []) {
    const m = String(g.label).match(PICTO);
    out.push({ icon: m ? m[1] : '', label: m ? m[2] : g.label, links: (g.links ?? []).filter((l) => Array.isArray(l) || l.heading) });
  }
  const panel = [];
  let cur = null;
  for (const l of model.settings?.links ?? []) {
    if (l.heading) { cur = l.heading; continue; }
    if (cur === 'Panel' && Array.isArray(l)) panel.push(l);
  }
  if (admin && panel.length) out.push({ icon: '⚙️', label: 'Panel', links: panel });
  return out.filter((s) => s.links.length);
}

function menu(model, session, path) {
  const all = sections(model, session);
  let best = null;
  const hit = (href) => (href === '/' ? path === '/' : path === href || path?.startsWith(`${href}/`));
  for (const s of all) for (const l of s.links) if (Array.isArray(l) && path && hit(l[0]) && (!best || l[0].length > best.href.length)) best = { href: l[0], label: l[1], group: s.label };
  const on = (l) => best?.href === l[0];
  const link = (l) => `<a class="it${on(l) ? ' on' : ''}" href="${esc(l[0])}"${on(l) ? ' aria-current="page"' : ''}>${esc(l[1])}</a>`;
  const opened = (s, i) => (best ? s.links.some((l) => Array.isArray(l) && on(l)) : i === 0);
  const html = all
    .map((s, i) => {
      if (s.links.length === 1 && Array.isArray(s.links[0])) {
        const l = s.links[0];
        return `<a class="it top${on(l) ? ' on' : ''}" href="${esc(l[0])}"${on(l) ? ' aria-current="page"' : ''}><i>${esc(s.icon)}</i>${esc(s.label)}</a>`;
      }
      const open = opened(s, i);
      return `<details class="sg"${open ? ' open' : ''}><summary class="sl"><i>${esc(s.icon)}</i><span class="slt">${esc(s.label)}</span><span class="chev" aria-hidden="true"></span></summary><div class="sgl">${s.links.map((l) => (Array.isArray(l) ? link(l) : `<div class="ssub">${esc(l.heading)}</div>`)).join('')}</div></details>`;
    })
    .join('');
  return { html, best };
}

// ---------- układ ----------
const SPLIT = /^([\s\S]*?<body[^>]*>)\s*<header[^>]*>([\s\S]*?)<\/header>\s*<main>([\s\S]*)<\/main>(<\/body>[\s\S]*)$/;

function brandOf(headerInner) {
  const h1 = headerInner.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const text = (h1 ? h1[1] : 'Panel').replace(/<[^>]+>/g, '').trim();
  const first = text.match(PICTO);
  return { text, logo: (first ? first[1] : initial(text)) || initial(text), name: (first ? text.replace(first[1], '').trim() : text) || 'Panel' };
}

/** Ekran logowania: wyśrodkowana karta z marką, bez menu. */
function authLayout(html, session) {
  const m = html.match(/^([\s\S]*?<body[^>]*>)\s*(?:<header[^>]*>([\s\S]*?)<\/header>\s*)?<main>([\s\S]*)<\/main>(<\/body>[\s\S]*)$/);
  if (!m) return html;
  const [, head, headerInner = '', mainInner, tail] = m;
  const brand = brandOf(headerInner);
  return `${head.replace(/<body[^>]*>/, '<body class="auth">')}
<div class="auth-box"><div class="auth-brand"><span class="logo">${esc(brand.logo)}</span><div><b>${esc(brand.name)}</b><span>Panel serwera Discord</span></div></div>
<main>${mainInner}</main>
<p class="auth-foot">${esc(brand.name)} · panel administracyjny ${session ? '' : '· dostęp tylko dla uprawnionych'}</p></div>${tail}`;
}

/** Przebudowuje stronę na nowy układ (sidebar + pasek górny + nagłówek strony). */
function apply(html, session, model = {}) {
  if (classic()) return html;
  if (typeof html !== 'string' || !html.includes('</head>')) return html;
  const injected = inject(html, model.panel ?? {});
  if (!session) return authLayout(injected, session);
  const m = injected.match(SPLIT);
  if (!m) return injected;
  const [, head, headerInner, mainInner, tail] = m;
  const brand = brandOf(headerInner);
  const title = (head.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').split(' · ')[0] || 'Panel';
  const { html: nav, best } = menu(model, session, currentPath());
  const csrf = `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
  const crumb = best
    ? `${best.group === best.label ? '' : `<span>${esc(best.group)}</span><span class="sep">/</span>`}<b>${esc(best.label)}</b>`
    : `<b>${esc(title)}</b>`;
  const role = ROLE[session.role] ?? session.role ?? '';
  const shell = `<div class="side"><div class="brand"><a href="/dashboard"><span class="logo">${esc(brand.logo)}</span><span class="bt"><b>${esc(brand.name)}</b><small>Panel administracyjny</small></span></a></div>
<nav class="sn" aria-label="Menu główne">${nav}</nav>
<div class="foot"><a class="me" href="/me" title="Moje konto i tło"><span class="ava">${esc(initial(session.user))}</span><span class="nm"><b>${esc(session.user)}</b><small>${esc(role)}</small></span></a>
<form method="post" action="/logout">${csrf}<button class="lg" title="Wyloguj" aria-label="Wyloguj">&#9211;</button></form></div></div>
<div class="topbar"><div class="crumb">${crumb}</div><div class="tb-r"><a class="chip" href="/me"><span class="ava">${esc(initial(session.user))}</span>${esc(session.user)} <em>${esc(role)}</em></a></div></div>
<main><div class="phead"><span class="eyebrow">Panel administracyjny</span><h1 class="ptitle">${esc(title)}</h1></div>${mainInner}</main>`;
  return `${head.replace(/<body[^>]*>/, '<body class="app">')}${shell}${tail}`;
}

module.exports = { apply, inject, run, currentPath, css };
