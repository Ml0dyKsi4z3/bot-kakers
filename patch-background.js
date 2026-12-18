// Dodaje do panelu opcję tła (obraz z linku, kolor, przyciemnienie, krycie kart).
// Użycie: w folderze z botem:  node patch-background.js
// Robi kopie web.js.bak i db.js.bak. Jeśli czegoś nie znajdzie – niczego nie zmienia.
const fs = require('node:fs');

function patch(file, marker, edits) {
  let src = fs.readFileSync(file, 'utf8');
  if (src.includes(marker)) {
    console.log(`- ${file}: już załatany, pomijam`);
    return;
  }
  for (const [anchor, replacement, mode] of edits) {
    if (src.split(anchor).length !== 2) {
      console.error(`❌ ${file}: nie znalazłem (albo jest więcej niż 1) fragmentu:\n   ${anchor.slice(0, 90)}\nNic nie zmieniono.`);
      process.exit(1);
    }
    src = src.split(anchor).join(mode === 'after' ? anchor + replacement : mode === 'before' ? replacement + anchor : replacement);
  }
  fs.copyFileSync(file, `${file}.bak`);
  fs.writeFileSync(file, src);
  console.log(`✅ ${file} załatany (kopia: ${file}.bak)`);
}

// ---------- db.js ----------
patch('db.js', 'cardOpacity: 90, //', [
  ['    width: 980, // maksymalna szerokość treści (px)', `
    bgImage: '', // link do obrazka tła (http/https), puste = brak
    bgColor: '', // własny kolor tła (#rrggbb), puste = z motywu
    bgDim: 40, // przyciemnienie obrazka w % (0–90)
    cardOpacity: 90, // krycie kart w % przy obrazku tła (30–100)`, 'after'],
]);

// ---------- web.js ----------
const helpers = `const BG_URL_RE = /^https?:\\/\\/[^\\s"'()<>\\\\]{1,480}$/;
const validBgImage = (p) => (typeof p?.bgImage === 'string' && BG_URL_RE.test(p.bgImage) ? p.bgImage : '');
function cspHeader() {
  const img = GID && validBgImage(panelCfg()) ? " img-src https: http:;" : '';
  return "default-src 'none'; style-src 'unsafe-inline';" + img + " form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
}
function bgCss(p) {
  const image = validBgImage(p);
  const color = /^#[0-9a-f]{6}$/i.test(p.bgColor ?? '') ? p.bgColor : '';
  const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d));
  const dim = num(p.bgDim, 40, 0, 90) / 100;
  const opacity = num(p.cardOpacity, 90, 30, 100);
  let css = '';
  if (color) css += \`body{background:\${color}}\`;
  if (image) {
    const shade = p.theme === 'light' ? '255,255,255' : '0,0,0';
    css += \`body{background:linear-gradient(rgba(\${shade},\${dim}),rgba(\${shade},\${dim})),url("\${image}") center/cover fixed no-repeat}\`;
    if (opacity < 100) css += \`header,.card{background:color-mix(in srgb,var(--card) \${opacity}%,transparent);backdrop-filter:blur(8px)}\`;
  }
  return css;
}

`;

const formFields = `<h2 style="margin-top:26px">Tło panelu</h2>
        <label for="pbgimg">Obraz tła (link https://…)</label>
        <input id="pbgimg" type="text" name="bgImage" maxlength="500" placeholder="https://i.imgur.com/twoj-obrazek.jpg" value="\${esc(p.bgImage ?? '')}">
        <span class="hint">Pusto = bez obrazka. Link musi prowadzić prosto do pliku (jpg / png / webp / gif).</span>
        <div class="grid">
          <div><label class="check"><input type="checkbox" name="useBgColor" value="1"\${p.bgColor ? ' checked' : ''}> Własny kolor tła</label>
            <input type="color" name="bgColor" value="\${esc(p.bgColor || '#0f1115')}"></div>
          <div><label for="pdim">Przyciemnienie obrazka (%)</label>
            <input id="pdim" type="number" name="bgDim" min="0" max="90" value="\${esc(p.bgDim ?? 40)}" required></div>
          <div><label for="pcard">Krycie kart (%)</label>
            <input id="pcard" type="number" name="cardOpacity" min="30" max="100" value="\${esc(p.cardOpacity ?? 90)}" required>
            <span class="hint">Mniej = bardziej przezroczyste karty (przy obrazku).</span></div>
        </div>
        `;

const saveCode = `const bgImage = (form.get('bgImage') ?? '').trim();
        if (bgImage && !BG_URL_RE.test(bgImage)) return back(res, '/customize', false, 'Link do tła musi zaczynać się od http(s):// i nie może mieć spacji, cudzysłowów ani nawiasów.');
        const bgColorRaw = (form.get('bgColor') ?? '').trim();
        if (form.get('useBgColor') === '1' && !/^#[0-9a-f]{6}$/i.test(bgColorRaw)) return back(res, '/customize', false, 'Nieprawidłowy kolor tła.');
        const bgColor = form.get('useBgColor') === '1' ? bgColorRaw : '';
        const bgDim = Number(form.get('bgDim'));
        const cardOpacity = Number(form.get('cardOpacity'));
        if (!Number.isInteger(bgDim) || bgDim < 0 || bgDim > 90) return back(res, '/customize', false, 'Przyciemnienie: 0–90.');
        if (!Number.isInteger(cardOpacity) || cardOpacity < 30 || cardOpacity > 100) return back(res, '/customize', false, 'Krycie kart: 30–100.');
        Object.assign(db.settings(gid).panel, { title, emoji, accent, theme, radius, width, bgImage, bgColor, bgDim, cardOpacity });`;

patch('web.js', 'function bgCss(', [
  ['function send(res, status, body, headers = {}) {', helpers, 'before'],
  ["res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...SEC_HEADERS, ...headers });",
   "res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...SEC_HEADERS, 'Content-Security-Policy': cspHeader(), ...headers });"],
  ['main{max-width:${width}px}`;', 'main{max-width:${width}px}${bgCss(p)}`;'],
  ['<div style="margin-top:20px"><button>Zapisz wygląd</button></div>', formFields, 'before'],
  ['Object.assign(db.settings(gid).panel, { title, emoji, accent, theme, radius, width });', saveCode],
]);
console.log('Gotowe. Zrestartuj bota.');
