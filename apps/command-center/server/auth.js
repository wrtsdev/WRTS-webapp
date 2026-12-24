import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { one, rows, pool, tx, audit, HttpError } from './db.js';
import { config } from './config.js';

const scrypt = promisify(crypto.scrypt);
const N = 32768, R = 8, P = 3;
const opts = { N, r: R, p: P, maxmem: 96 * 1024 * 1024 };
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
const COOKIE = config.production ? '__Host-wrts_cc' : 'wrts_cc';
const HOURS = 12;

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}:${(await scrypt(pw, salt, 64, opts)).toString('base64')}`;
}
async function verify(pw, stored) {
  const [salt, hash] = stored.split(':').map((s) => Buffer.from(s, 'base64'));
  return crypto.timingSafeEqual(await scrypt(pw, salt, 64, opts), hash);
}
const dummy = hashPassword(token()); // a promise: Hostinger loads the app with require(), which forbids top-level await

export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 12) throw new HttpError(422, 'Use a password of at least 12 characters');
  if (pw.length > 200) throw new HttpError(422, 'Use a password of 200 characters or fewer');
  if (new Set(pw).size < 5) throw new HttpError(422, 'Use a less repetitive password');
}

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}
const cookieOpts = { httpOnly: true, secure: config.production, sameSite: 'strict', path: '/' };

export async function startSession(res, userId) {
  const t = token();
  await pool.query('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  await pool.query('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)', [sha(t), userId, HOURS]);
  res.cookie(COOKIE, t, { ...cookieOpts, maxAge: HOURS * 3600e3 });
}
export async function endSession(req, res) {
  const t = readCookie(req);
  if (t) await pool.query('DELETE FROM sessions WHERE id_hash = ?', [sha(t)]);
  res.clearCookie(COOKIE, cookieOpts);
}

export async function requireUser(req, res, next) {
  const t = readCookie(req);
  // Signed out after 2 idle hours or 12 hours in total.
  const u = t && await one(
    `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND s.last_seen_at > UTC_TIMESTAMP() - INTERVAL 2 HOUR AND u.is_active = 1`, [sha(t)]);
  if (!u) throw new HttpError(401, 'Sign in to continue');
  await pool.query('UPDATE sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id_hash = ? AND last_seen_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE', [sha(t)]);
  req.user = u;
  req.actor = { type: 'user', id: u.id, name: u.name, role: u.role, ip: req.ip };
  next();
}
export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, `Only ${roles.length > 1 ? 'an owner or operator' : 'the owner'} can do this`);
  next();
};

// Browser writes must come from this site: header forces a CORS preflight, Origin is checked as well.
export function sameSite(req, res, next) {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  const origin = req.get('origin');
  const expected = config.origin || `${req.protocol}://${req.get('host')}`;
  if (req.get('x-wrts-request') !== '1' || (origin && origin !== expected)) throw new HttpError(403, 'This request did not come from the Command Center');
  next();
}

export async function login(req, res) {
  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string' || password.length > 200) throw new HttpError(422, 'Enter your email and password');
  const u = await one('SELECT *, locked_until > UTC_TIMESTAMP() AS locked FROM users WHERE email = ?', [email.trim().toLowerCase()]);
  const usable = u?.password_hash && u.is_active && !u.locked;
  const ok = await verify(password, u?.password_hash || await dummy);
  if (!usable || !ok) {
    if (usable) {
      await pool.query(`UPDATE users SET locked_until = IF(failed_logins + 1 >= 8, UTC_TIMESTAMP() + INTERVAL 15 MINUTE, NULL),
        failed_logins = IF(failed_logins + 1 >= 8, 0, failed_logins + 1) WHERE id = ?`, [u.id]);
    }
    await audit({ type: 'user', id: u?.id ?? '', name: u?.name ?? 'Unknown', ip: req.ip }, 'failed sign-in', 'users', u?.id ?? null);
    throw new HttpError(401, 'That email and password do not match, or the account is locked for 15 minutes after repeated attempts');
  }
  await pool.query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?', [u.id]);
  const old = readCookie(req);
  if (old) await pool.query('DELETE FROM sessions WHERE id_hash = ?', [sha(old)]);
  await startSession(res, u.id);
  await audit({ type: 'user', id: u.id, name: u.name, ip: req.ip }, 'signed in', 'users', u.id);
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role });
}

export const needsSetup = async () => !(await one('SELECT id FROM users LIMIT 1'));

const cleanEmail = (e) => {
  if (typeof e !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()) || e.length > 190) throw new HttpError(422, 'Enter a valid email address');
  return e.trim().toLowerCase();
};
const cleanName = (n) => {
  if (typeof n !== 'string' || !n.trim() || n.length > 120) throw new HttpError(422, 'Enter a name');
  return n.trim();
};

export async function setup(req, res) {
  const given = Buffer.from(sha(String(req.body.setup_token || '')));
  if (config.setupToken.length < 24 || !crypto.timingSafeEqual(given, Buffer.from(sha(config.setupToken)))) throw new HttpError(403, 'That setup code is not right. It is the SETUP_TOKEN value in your hosting settings, at least 24 characters.');
  const email = cleanEmail(req.body.email); const name = cleanName(req.body.name);
  checkPassword(req.body.password);
  const hash = await hashPassword(req.body.password);
  const id = await tx(async (conn) => {
    // Locks the seeded agents row so two simultaneous setups cannot both succeed.
    await conn.query('SELECT id FROM agents ORDER BY id LIMIT 1 FOR UPDATE');
    if (await one('SELECT id FROM users LIMIT 1 FOR UPDATE', [], conn)) throw new HttpError(409, 'Setup is already complete. Sign in instead.');
    const [r] = await conn.query("INSERT INTO users (email, name, role, password_hash) VALUES (?,?,'owner',?)", [email, name, hash]);
    await audit({ type: 'user', id: r.insertId, name, ip: req.ip }, 'created owner account', 'users', r.insertId, null, conn);
    return r.insertId;
  });
  await startSession(res, id);
  res.status(201).json({ id, name, email, role: 'owner' });
}

export async function issueLink(userId) {
  const t = token();
  await pool.query('UPDATE users SET link_hash = ?, link_expires = UTC_TIMESTAMP() + INTERVAL 48 HOUR WHERE id = ?', [sha(t), userId]);
  return `${config.origin}/#/set-password/${t}`;
}
export async function setPassword(req, res) {
  checkPassword(req.body.password);
  const hash = await hashPassword(req.body.password);
  const u = await tx(async (conn) => {
    const x = await one('SELECT id, name, email, role FROM users WHERE link_hash = ? AND link_expires > UTC_TIMESTAMP() AND is_active = 1 FOR UPDATE', [sha(String(req.body.token || ''))], conn);
    if (!x) throw new HttpError(410, 'This link has expired or was already used. Ask the owner for a new one.');
    await conn.query('UPDATE users SET password_hash = ?, link_hash = NULL, link_expires = NULL, failed_logins = 0, locked_until = NULL WHERE id = ?', [hash, x.id]);
    await conn.query('DELETE FROM sessions WHERE user_id = ?', [x.id]);
    await audit({ type: 'user', id: x.id, name: x.name, ip: req.ip }, 'set password', 'users', x.id, null, conn);
    return x;
  });
  await startSession(res, u.id);
  res.json(u);
}

export const listUsers = () => rows('SELECT id, name, email, role, is_active, last_login_at, password_hash IS NOT NULL AS has_password FROM users ORDER BY id');
const roles = ['owner', 'operator', 'viewer'];
export async function createUser(b, actor) {
  if (!roles.includes(b.role)) throw new HttpError(422, 'Choose a role');
  try {
    const [r] = await pool.query('INSERT INTO users (email, name, role) VALUES (?,?,?)', [cleanEmail(b.email), cleanName(b.name), b.role]);
    await audit(actor, 'added user', 'users', r.insertId, { role: b.role });
    return { id: r.insertId, link: await issueLink(r.insertId) };
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Someone with this email already has an account');
    throw e;
  }
}
export async function updateUser(id, b, actor) {
  await tx(async (conn) => {
    const all = await rows('SELECT id, role, is_active FROM users FOR UPDATE', [], conn);
    const u = all.find((x) => x.id === Number(id));
    if (!u) throw new HttpError(404, 'This user does not exist');
    const role = b.role ?? u.role; const active = b.is_active === undefined ? u.is_active : b.is_active ? 1 : 0;
    if (!roles.includes(role)) throw new HttpError(422, 'Choose a role');
    if (!all.some((x) => (x.id === u.id ? role === 'owner' && active : x.role === 'owner' && x.is_active))) throw new HttpError(409, 'There must always be at least one active owner');
    await conn.query('UPDATE users SET role = ?, is_active = ? WHERE id = ?', [role, active, u.id]);
    if (!active) await conn.query('DELETE FROM sessions WHERE user_id = ?', [u.id]);
    await audit(actor, 'changed user access', 'users', u.id, { role, active: Boolean(active) }, conn);
  });
}
