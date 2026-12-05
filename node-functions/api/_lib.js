// Shared lib for EdgeOne Node Functions — NOT a route (no onRequest export).
// Same API contract as the local server (../../server.js + ../../api-core.js).
// Storage adapter (first match wins):
//  1. EdgeOne KV binding: bind a KV namespace to the project in the console
//     with variable name `dm2_kv` (Project > KV Storage > Bind Namespace).
//     The DB JSON is stored under the key `dm2_db`. No env vars needed.
//  2. Env DM2_KV_REST_URL + DM2_KV_REST_TOKEN: whole DB JSON is stored at
//     `${DM2_KV_REST_URL}/dm2-db` via GET/PUT (any simple KV/REST store).
//  3. /tmp file (EPHEMERAL on serverless - fine for a smoke test, not durable).
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs';

const TMP = '/tmp/dm2-db.json';
let mem = null;

function kvBinding(env) {
  const candidates = [
    env && env.dm2_kv, env && env.DM2_KV,
    typeof globalThis !== 'undefined' && globalThis.dm2_kv,
    typeof globalThis !== 'undefined' && globalThis.DM2_KV,
  ];
  return candidates.find(k => k && typeof k.get === 'function' && typeof k.put === 'function') || null;
}
export async function loadDB(env) {
  const kv = kvBinding(env);
  if (kv) {
    try { const raw = await kv.get('dm2_db'); if (raw) { const j = typeof raw === 'string' ? JSON.parse(raw) : raw; if (j && j.users) return j; } } catch {}
    return { users: {}, sessions: {} };
  }
  if (env && env.DM2_KV_REST_URL) {
    try {
      const r = await fetch(env.DM2_KV_REST_URL + '/dm2-db', { headers: { Authorization: 'Bearer ' + (env.DM2_KV_REST_TOKEN || '') } });
      if (r.ok) { const j = await r.json(); if (j && j.users) return j; }
    } catch {}
    return { users: {}, sessions: {} };
  }
  if (mem) return mem;
  try { mem = JSON.parse(fs.readFileSync(TMP, 'utf8')); } catch { mem = { users: {}, sessions: {} }; }
  return mem;
}
export async function saveDB(env, db) {
  mem = db;
  const kv = kvBinding(env);
  if (kv) { await kv.put('dm2_db', JSON.stringify(db)); return; }
  if (env && env.DM2_KV_REST_URL) {
    await fetch(env.DM2_KV_REST_URL + '/dm2-db', { method: 'PUT', headers: { Authorization: 'Bearer ' + (env.DM2_KV_REST_TOKEN || ''), 'Content-Type': 'application/json' }, body: JSON.stringify(db) });
    return;
  }
  try { fs.writeFileSync(TMP, JSON.stringify(db)); } catch {}
}
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') };
}
export function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  try { return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex')); } catch { return false; }
}
export const validCreds = (u, p) => typeof u === 'string' && /^[A-Za-z0-9_.\-]{3,32}$/.test(u) && typeof p === 'string' && p.length >= 6 && p.length <= 200;
export function newSession(db, username) {
  const token = randomBytes(32).toString('hex');
  db.sessions[token] = { username, expires: Date.now() + 86400000 * 30 };
  return token;
}
export function sessionUser(db, token) {
  const s = token && db.sessions[token];
  if (!s || s.expires < Date.now()) return null;
  return s.username;
}
export function getCookie(request, name) {
  const c = request.headers.get('cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
export function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } });
}
export const sessionCookie = token => `dm2sess=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${86400 * 30}`;
