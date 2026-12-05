import { loadDB, saveDB, getCookie, sessionUser, json } from '../_lib.js';
async function me(context) { const db = await loadDB(context.env); return { db, user: sessionUser(db, getCookie(context.request, 'dm2sess')) }; }
export async function onRequestGet(context) {
  const { db, user } = await me(context);
  if (!user) return json({ error: 'Not signed in.' }, 401);
  return json({ save: db.users[user].save || null });
}
export async function onRequestPut(context) {
  const { db, user } = await me(context);
  if (!user) return json({ error: 'Not signed in.' }, 401);
  const body = await context.request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !body.keys || typeof body.keys !== 'object') return json({ error: 'Body must be {keys:{...}, updatedAt}' }, 400);
  db.users[user].save = { keys: body.keys, updatedAt: body.updatedAt || Date.now() };
  await saveDB(context.env, db);
  return json({ ok: true, updatedAt: db.users[user].save.updatedAt });
}
