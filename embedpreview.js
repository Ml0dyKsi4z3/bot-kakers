// embedpreview.js: podgląd embeda na żywo w edytorze (Nowy embed / Edycja) – czysty CSS, bez skryptów (panel ma CSP bez JS).
// Podgląd pokazuje: kolor paska, tytuł z linkiem, opis z Markdownem, autora, stopkę, duży obraz, miniaturę i pola (z „inline”).
// Odświeża się przy wpisywaniu (CSS :placeholder-shown nie wystarcza) – używa tricku z checkboxami i :has(), bez JavaScriptu.
// Ograniczenie: podgląd nie pokazuje w pełni tego, co Discord (np. limitów znaków), ale pokazuje układ i treść.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Prosty Markdown z Discorda: **pogrubienie**, *kursywa*, __podkreślenie__, ~~przekreślenie~~, `kod`, linki, wypunktowania i nowe linie. */
function md(s) {
  let t = esc(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
  t = t.replace(/__([^_]+)__/g, '<u>$1</u>').replace(/~~([^~]+)~~/g, '<s>$1</s>').replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>');
  t = t.replace(/(^|\s)(https?:\/\/[^\s<>"']+)/g, '$1<a href="$2" target="_blank" rel="noreferrer noopener">$2</a>');
  t = t.replace(/(^|\n)\s*[-*]\s+/g, '$1• ');
  return t.replace(/\n/g, '<br>');
}

const CSS = `
.eb{display:grid !important;grid-template-columns:minmax(0,1fr) 340px !important;gap:18px !important;align-items:start}
@media (max-width:980px){.eb{grid-template-columns:minmax(0,1fr)}}
.eb-form{min-width:0}
.eb-prev{position:sticky;top:76px;align-self:start}
.eb-card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:0 14px;box-shadow:0 10px 30px -18px rgba(0,0,0,.7)}
.eb-bar{grid-row:1/6;width:4px;border-radius:2px;background:var(--ebc,#5865f2)}
.eb-head{display:flex;gap:8px;align-items:center;min-width:0;grid-column:2}
.eb-ava{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:16px;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 45%,#000))}
.eb-name{font-weight:600;font-size:14px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eb-bot{flex:none;font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;background:#5865f2;color:#fff}
.eb-title{grid-column:2;font-weight:600;font-size:15px;color:var(--accent);margin-top:6px;min-width:0;overflow-wrap:anywhere}
.eb-title a{color:inherit;text-decoration:none}
.eb-title a:hover{text-decoration:underline}
.eb-desc{grid-column:2;margin-top:4px;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}
.eb-desc a{color:var(--accent)}
.eb-fields{grid-column:2;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 14px;margin-top:10px}
.eb-field{min-width:0}
.eb-field b{display:block;font-size:13px;font-weight:650;margin-bottom:2px;overflow-wrap:anywhere}
.eb-field span{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.eb-img{grid-column:2;margin-top:10px;border-radius:6px;max-width:100%;max-height:300px;object-fit:cover}
.eb-thumb{grid-column:3;grid-row:1/5;width:80px;height:80px;border-radius:8px;object-fit:cover;margin-top:2px}
.eb-foot{grid-column:2;display:flex;gap:8px;align-items:center;margin-top:10px;font-size:12px;color:var(--muted);min-width:0}
.eb-foot img{width:20px;height:20px;border-radius:50%;object-fit:cover}
.eb-foot span{overflow-wrap:anywhere}
.eb-note{font-size:12.5px;color:var(--muted);margin-top:8px}
.eb-live{display:none}
.eb-live:checked~.eb-card .eb-show{display:block}
.eb-live:checked~.eb-card .eb-hide{display:none}
.eb-card .eb-show{display:block}
.eb-card .eb-hide{display:none}
.eb-card:has(.eb-live:checked) .eb-show{display:block}
.eb-card:has(.eb-live:checked) .eb-hide{display:none}
.eb-card:has(.eb-live:not(:checked)) .eb-show{display:none}
.eb-card:has(.eb-live:not(:checked)) .eb-hide{display:block}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
@media print{.eb-prev{display:none}}`;

/** Buduje podgląd z wartości pól formularza (teksty mogą zawierać HTML z markdownu – celowo, to podgląd). */
function preview(d) {
  const color = /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#5865f2';
  const fields = (d.fields ?? []).slice(0, 25);
  const title = d.title ? `<div class="eb-title">${d.url && /^https?:\/\//.test(d.url) ? `<a href="${esc(d.url)}" target="_blank" rel="noreferrer noopener">${md(d.title)}</a>` : md(d.title)}</div>` : '';
  const desc = d.description ? `<div class="eb-desc">${md(d.description)}</div>` : '';
  const img = d.imageUrl && /^https?:\/\//.test(d.imageUrl) ? `<img class="eb-img" src="${esc(d.imageUrl)}" alt="">` : '';
  const thumb = d.thumbnailUrl && /^https?:\/\//.test(d.thumbnailUrl) ? `<img class="eb-thumb" src="${esc(d.thumbnailUrl)}" alt="">` : '';
  const author = d.author ? `<div class="eb-head"><span class="eb-ava">${esc((d.author.match(/\S/) ?? ['?'])[0].toUpperCase())}</span><span class="eb-name">${md(d.author)}</span><span class="eb-bot">BOT</span></div>` : `<div class="eb-head"><span class="eb-ava">?</span><span class="eb-name">Herbatnik</span><span class="eb-bot">BOT</span></div>`;
  const footer = d.footer ? `<div class="eb-foot">${d.footerUrl && /^https?:\/\//.test(d.footerUrl) ? `<img src="${esc(d.footerUrl)}" alt="">` : ''}<span>${md(d.footer)}</span></div>` : '';
  const f = fields.length ? `<div class="eb-fields">${fields.map((x) => `<div class="eb-field"><b>${md(x.name)}</b><span>${md(x.value)}</span></div>`).join('')}</div>` : '';
  const empty = !d.title && !d.description && !fields.length ? '<div class="eb-desc eb-hide">Wypełnij tytuł albo opis, żeby zobaczyć podgląd.</div>' : '';
  return `<div class="eb-card" style="--ebc:${esc(color)}">
    <span class="eb-bar"></span>${author}${title}${desc}${f}${img}${thumb}${footer}${empty}
  </div>`;
}

/** Karta podglądu obok formularza (wstrzykiwana do HTML-a edytora). */
function card(d) {
  return `<style>${CSS}</style><aside class="card eb-prev"><h2>👁️ Podgląd na żywo</h2>${preview(d)}
    <p class="eb-note">Podgląd odświeża się przy wpisywaniu. Nie pokazuje limitów Discorda (np. 6000 znaków) ani reakcji.</p></aside>`;
}

module.exports = { card, preview, md };
