// Shared auth + cloud-save core (used by server.js locally).
// Storage: file-based JSON DB. On EdgeOne, node-functions use their own
// adapter in node-functions/api/_lib.js (KV REST if configured, else /tmp file).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DM2_DB_PATH || path.join(__dirname, 'data', 'db.json');

function loadDB() {
  // Fall back to the .bak copy if the main file is missing/corrupt (e.g. the
  // process was stopped mid-write): losing every account to one bad write
  // is how "password is wrong" + "signed out" + "can re-register" happens.
  for (const p of [DB_PATH, DB_PATH + '.bak']) {
    try {
      const db = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (db && typeof db === 'object' && db.users) {
        if (!db.sessions) db.sessions = {};
        if (!db.tokens) db.tokens = {};
        return db;
      }
    } catch { /* try the next copy */ }
  }
  return { users: {}, sessions: {}, tokens: {} };
}
function saveDB(db) {
  // Atomic replace: write a temp file, rotate the current DB to .bak, then
  // rename the temp into place. A crash at any point leaves a readable DB.
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  try { if (fs.existsSync(DB_PATH)) fs.renameSync(DB_PATH, DB_PATH + '.bak'); } catch { /* keep going */ }
  fs.renameSync(tmp, DB_PATH);
}
// Usernames are case-insensitive: returns the stored key for a typed name,
// so "Cayden" and "cayden" are one account, never two.
function findUserKey(db, username) {
  if (typeof username !== 'string') return null;
  if (db.users[username]) return username;
  const lower = username.toLowerCase();
  for (const key of Object.keys(db.users)) if (key.toLowerCase() === lower) return key;
  return null;
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}
const USER_RE = /^[A-Za-z0-9_.\-]{3,32}$/;
function validCreds(u, p) {
  return typeof u === 'string' && USER_RE.test(u) && typeof p === 'string' && p.length >= 6 && p.length <= 200;
}
function newSession(db, username) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions[token] = { username, expires: Date.now() + 1000 * 60 * 60 * 24 * 30 };
  return token;
}
function sessionUser(db, token) {
  const s = token && db.sessions[token];
  if (!s) return null;
  if (s.expires < Date.now()) { delete db.sessions[token]; return null; }
  return s.username;
}
/* Bearer tokens for cross-origin clients (file:// pages send Origin: null and
   cannot use the session cookie). Only the SHA-256 hash of a token is stored,
   under db.tokens, so a leaked DB does not leak usable tokens. Existing DBs
   without a tokens map are migrated lazily (loadDB callers just see {}). */
function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function newToken(db, username) {
  if (!db.tokens) db.tokens = {};
  const token = crypto.randomBytes(32).toString('hex');
  db.tokens[hashToken(token)] = { username, expires: Date.now() + 1000 * 60 * 60 * 24 * 30 };
  return token;
}
function tokenUser(db, token) {
  if (!token || !db.tokens) return null;
  const key = hashToken(token);
  const t = db.tokens[key];
  if (!t) return null;
  if (t.expires < Date.now()) { delete db.tokens[key]; return null; }
  return t.username;
}
function revokeToken(db, token) {
  if (token && db.tokens) delete db.tokens[hashToken(token)];
}
module.exports = { loadDB, saveDB, hashPassword, verifyPassword, validCreds, newSession, sessionUser, newToken, tokenUser, revokeToken, findUserKey, DB_PATH };
