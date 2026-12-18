// Konta do panelu (login + hasło, role: admin / mod). Hasła: scrypt + sól, zapis w db.json.
const crypto = require('node:crypto');
const db = require('../core/db.js');

const NAME_RE = /^[a-z][a-z0-9_.-]{2,23}$/; // zaczyna się od litery (blokuje np. „__proto__”)
const ROLES = ['admin', 'mod'];
const MIN_PASSWORD = 8;
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');

const hashPassword = (password, salt) => crypto.scryptSync(String(password), salt, 64).toString('hex');
const accounts = (gid) => db.guild(gid).accounts;
const norm = (name) => String(name ?? '').trim().toLowerCase();
const adminCount = (gid) => Object.values(accounts(gid)).filter((a) => a.role === 'admin').length;

function create(gid, name, password, role) {
  name = norm(name);
  if (!NAME_RE.test(name)) return 'Login: 3–24 znaki, zaczyna się od litery, dozwolone a-z 0-9 _ . -';
  if (!ROLES.includes(role)) return 'Nieznana rola.';
  if (String(password).length < MIN_PASSWORD) return `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`;
  const all = accounts(gid);
  if (Object.hasOwn(all, name)) return 'Takie konto już istnieje.';
  const salt = crypto.randomBytes(16).toString('hex');
  all[name] = { role, salt, hash: hashPassword(password, salt), createdAt: Date.now(), lastLoginAt: null };
  db.save();
  return null;
}

/** Przy pierwszym starcie tworzy konto „admin” z hasłem z ADMIN_PASSWORD. */
function bootstrap(gid, password) {
  if (adminCount(gid) > 0) return false;
  const all = accounts(gid);
  if (Object.hasOwn(all, 'admin')) all.admin.role = 'admin';
  else create(gid, 'admin', password, 'admin');
  db.save();
  return true;
}

function verify(gid, name, password) {
  name = norm(name);
  const all = accounts(gid);
  const acc = Object.hasOwn(all, name) ? all[name] : null;
  const expected = Buffer.from(acc ? acc.hash : hashPassword('x', DUMMY_SALT), 'hex');
  const given = Buffer.from(hashPassword(password ?? '', acc ? acc.salt : DUMMY_SALT), 'hex');
  const ok = crypto.timingSafeEqual(expected, given);
  if (!acc || !ok) return null;
  acc.lastLoginAt = Date.now();
  db.save();
  return { name, role: acc.role };
}

function setPassword(gid, name, password) {
  name = norm(name);
  const all = accounts(gid);
  if (!Object.hasOwn(all, name)) return 'Nie ma takiego konta.';
  if (String(password).length < MIN_PASSWORD) return `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`;
  all[name].salt = crypto.randomBytes(16).toString('hex');
  all[name].hash = hashPassword(password, all[name].salt);
  db.save();
  return null;
}

function setRole(gid, name, role) {
  name = norm(name);
  const all = accounts(gid);
  if (!Object.hasOwn(all, name)) return 'Nie ma takiego konta.';
  if (!ROLES.includes(role)) return 'Nieznana rola.';
  if (all[name].role === 'admin' && role !== 'admin' && adminCount(gid) <= 1) return 'Nie możesz odebrać roli ostatniemu adminowi.';
  all[name].role = role;
  db.save();
  return null;
}

function remove(gid, name) {
  name = norm(name);
  const all = accounts(gid);
  if (!Object.hasOwn(all, name)) return 'Nie ma takiego konta.';
  if (all[name].role === 'admin' && adminCount(gid) <= 1) return 'Nie możesz usunąć ostatniego admina.';
  delete all[name];
  db.save();
  return null;
}

const list = (gid) => Object.entries(accounts(gid)).map(([name, a]) => ({ name, ...a, hash: undefined, salt: undefined }));

module.exports = { ROLES, MIN_PASSWORD, bootstrap, verify, create, setPassword, setRole, remove, list };
