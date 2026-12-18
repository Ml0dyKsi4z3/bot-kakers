// Menu panelu: Dashboard na pierwszym miejscu + usunięcie sekcji „Skrzynki” z menu Ustawienia.
// Użycie (w folderze z botem):  node patch-menu.js && docker compose up -d --build
// Skrypt czyta TWÓJ prawdziwy panelpro.js, sam rozpoznaje jego budowę i niczego nie zapisze, jeśli wynik miałby błąd składni.
// Kopia: panelpro.js.menu.bak. Jeśli czegoś nie rozpozna, wypisze dokładnie, co mi wkleić.
const fs = require('node:fs');
const vm = require('node:vm');

const FILE = 'panelpro.js';
const raw = fs.readFileSync(FILE, 'utf8');
const crlf = raw.includes('\r\n');
let src = crlf ? raw.replace(/\r\n/g, '\n') : raw;
const log = [];
const problems = [];

// ---------- mini-parser: znajduje domknięcie nawiasu z uwzględnieniem tekstów ----------
function skipString(s, i) {
  const q = s[i];
  i++;
  while (i < s.length && s[i] !== q) {
    if (s[i] === '\\') i++;
    else if (q === '`' && s[i] === '$' && s[i + 1] === '{') i = matchClose(s, i + 1);
    i++;
  }
  return i;
}
function matchClose(s, open) {
  const pairs = { '[': ']', '{': '}', '(': ')' };
  const stack = [pairs[s[open]]];
  for (let i = open + 1; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') i = skipString(s, i);
    else if (c === '/' && s[i + 1] === '/') i = s.indexOf('\n', i) === -1 ? s.length : s.indexOf('\n', i);
    else if (c === '/' && s[i + 1] === '*') i = s.indexOf('*/', i) + 1;
    else if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return -1;
}
function splitTop(s) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') i = skipString(s, i);
    else if ('[{('.includes(c)) depth++;
    else if (']})'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      parts.push([start, i]);
      start = i + 1;
    }
  }
  if (s.slice(start).trim()) parts.push([start, s.length]);
  return parts;
}
const labelOf = (t) => (t.match(/label\s*:\s*(['"`])([\s\S]*?)\1/) ?? [])[2] ?? '';

// ---------- 1) znajdź listę grup w funkcji groups() ----------
const fn = src.search(/function\s+groups\s*\(/);
if (fn === -1) {
  console.error('❌ Nie znalazłem funkcji groups() w panelpro.js. Wklej mi początek menu (funkcje groups i decorateBase).');
  process.exit(1);
}
const firstLabel = src.indexOf('label', fn);
let arrOpen = -1;
{
  let depth = 0;
  const firstItem = src.lastIndexOf('{', firstLabel); // początek pierwszego obiektu grupy
  for (let i = firstItem - 1; i >= fn; i--) {
    if (src[i] === ']' || src[i] === '}') depth++;
    else if (src[i] === '{') depth--;
    else if (src[i] === '[') {
      if (depth === 0) {
        arrOpen = i;
        break;
      }
      depth--;
    }
  }
}
const arrClose = arrOpen === -1 ? -1 : matchClose(src, arrOpen);
if (arrOpen === -1 || arrClose === -1) {
  console.error('❌ Nie udało się wczytać listy grup menu. Wklej mi funkcję groups() z panelpro.js.');
  process.exit(1);
}
const inner = src.slice(arrOpen + 1, arrClose);
const spans = splitTop(inner);
let items = spans.map(([a, b]) => inner.slice(a, b).trim()).filter(Boolean);
const labels = items.map(labelOf);
console.log('Obecne grupy menu:', labels.map((l) => l || '(?)').join(' | '));

// ---------- 2) Dashboard na pierwsze miejsce ----------
const di = labels.findIndex((l) => /dashboard/i.test(l));
if (di === -1) problems.push('Nie ma grupy z nazwą „Dashboard” w tablicy groups().');
else if (di === 0) log.push('Dashboard już jest pierwszy.');
else {
  const [d] = items.splice(di, 1);
  items.unshift(d);
  log.push(`Dashboard przeniesiony z pozycji ${di + 1} na 1.`);
}

// ---------- 3) usuń „Skrzynki” z grupy Ustawienia ----------
const SKRZ_URLS = ['/', '/crates', '/crates/settings', '/crates/embed', '/winners', '/winners/sent', '/users'];

/** Czyści tekst jednej grupy menu ze Skrzynek. Zwraca { text, removed }. */
function cleanGroup(text) {
  let t = text;
  let removed = 0;
  // (a) zagnieżdżona sekcja { title|label: 'Skrzynki', ... }
  for (let guard = 0; guard < 5; guard++) {
    const m = [...t.matchAll(/(?:title|name|heading|section|label)\s*:\s*(['"`])[^'"`]*\bSkrzynki\1/gi)].find((x) => x.index > 0);
    if (!m) break;
    let open = -1;
    let depth = 0;
    for (let i = m.index; i >= 0; i--) {
      if (t[i] === '}' || t[i] === ']') depth++;
      else if (t[i] === '{' || t[i] === '[') {
        if (depth === 0) {
          open = i;
          break;
        }
        depth--;
      }
    }
    const close = open === -1 ? -1 : matchClose(t, open);
    if (open <= 0 || close === -1 || close >= t.length - 1) break; // to byłaby cała grupa – nie ruszamy
    const end = /^\s*,/.test(t.slice(close + 1)) ? close + 1 + t.slice(close + 1).indexOf(',') + 1 : close + 1;
    t = t.slice(0, open) + t.slice(end);
    removed++;
  }
  // (b) krotki ['/url', 'Nazwa', 'Skrzynki'] (nazwa sekcji jako 3. element)
  t = t.replace(/\[\s*(['"`])[^'"`]*\1\s*,\s*(['"`])[^'"`]*\2\s*,\s*(['"`])\s*[^'"`]*Skrzynki\s*\3\s*\]\s*,?/gi, () => {
    removed++;
    return '';
  });
  // (c) płaskie krotki ['/url', 'Nazwa'] z adresami skrzynek
  t = t.replace(/\[\s*(['"`])([^'"`]*)\1\s*,\s*(['"`])[^'"`]*\3\s*\]\s*,?/g, (m0, q, url) => {
    if (SKRZ_URLS.includes(url)) {
      removed++;
      return '';
    }
    return m0;
  });
  return { text: t, removed };
}

const si = items.findIndex((t) => /ustawienia/i.test(labelOf(t)) && !/skrzy/i.test(labelOf(t)));
let tailEdit = null; // gdy grupa Ustawienia jest dopisywana poza tablicą (np. g.push({...}))
if (si !== -1) {
  const r = cleanGroup(items[si]);
  if (r.removed) {
    items[si] = r.text;
    log.push(`Z grupy „${labelOf(r.text)}” usunięto elementów związanych ze Skrzynkami: ${r.removed}.`);
  } else problems.push('W grupie „Ustawienia” nie znalazłem sekcji ani linków Skrzynek w znanym mi zapisie.');
} else {
  const fnEnd = matchClose(src, src.indexOf('{', src.indexOf(')', fn)));
  const body = src.slice(arrClose + 1, fnEnd === -1 ? src.length : fnEnd);
  const m = body.match(/\{\s*label\s*:\s*(['"`])[^'"`]*Ustawienia[^'"`]*\1/);
  if (m) {
    const open = arrClose + 1 + m.index;
    const close = matchClose(src, open);
    const r = cleanGroup(src.slice(open, close + 1));
    if (r.removed) {
      tailEdit = { open, close, text: r.text };
      log.push(`Z grupy Ustawienia (dopisywanej w kodzie) usunięto elementów związanych ze Skrzynkami: ${r.removed}.`);
    } else problems.push('W grupie „Ustawienia” nie znalazłem sekcji ani linków Skrzynek w znanym mi zapisie.');
  } else problems.push('Nie znalazłem grupy „Ustawienia” w funkcji groups().');
}

// ---------- 4) zapis (tylko jeśli składnia pozostaje poprawna) ----------
const rebuilt = `\n    ${items.join(',\n    ')},\n  `;
let tail = src.slice(arrClose);
if (tailEdit) tail = src.slice(arrClose, tailEdit.open) + tailEdit.text + src.slice(tailEdit.close + 1);
const out = src.slice(0, arrOpen + 1) + rebuilt + tail;
const changed = out !== src;
if (changed) {
  try {
    new vm.Script(out.replace(/^#!.*\n/, ''), { filename: FILE });
  } catch (err) {
    console.error(`❌ Po zmianie plik miałby błąd składni (${err.message}). Nic nie zapisano. Wklej mi funkcję groups().`);
    process.exit(1);
  }
  fs.copyFileSync(FILE, `${FILE}.menu.bak`);
  fs.writeFileSync(FILE, crlf ? out.replace(/\n/g, '\r\n') : out);
  console.log('✅ panelpro.js zapisany (kopia: panelpro.js.menu.bak)');
}
for (const l of log) console.log('  •', l);
if (problems.length) {
  console.warn('\n⚠️ Nie wszystko udało się zrobić automatycznie:');
  for (const p of problems) console.warn('  •', p);
  const fnEnd2 = matchClose(src, src.indexOf('{', src.indexOf(')', fn)));
  const deco = src.search(/function\s+decorate(Base)?\s*\(/);
  console.warn('\nWklej mi poniższy fragment (między liniami):\n--------------------------------');
  console.warn(src.slice(fn, Math.min(fnEnd2 === -1 ? fn + 2500 : fnEnd2 + 1, fn + 3500)));
  if (deco !== -1) console.warn('\n' + src.slice(deco, deco + 2200));
  console.warn('--------------------------------');
}
if (!changed && !problems.length) console.log('Nic do zmiany – menu już wygląda tak, jak trzeba.');
console.log('Gotowe. Zrestartuj bota: docker compose up -d --build');
