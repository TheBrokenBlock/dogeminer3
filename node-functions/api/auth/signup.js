import { loadDB, saveDB, hashPassword, validCreds, newSession, json, sessionCookie } from '../_lib.js';
export async function onRequestPost(context) {
  const { username, password } = await context.request.json().catch(() => ({}));
  if (!validCreds(username, password)) return json({ error: 'Username 3-32 chars (letters, numbers, _.-) and password 6+ chars required.' }, 400);
  const db = await loadDB(context.env);
  if (db.users[username]) return json({ error: 'Username already taken.' }, 409);
  const { salt, hash } = hashPassword(password);
  db.users[username] = { salt, hash, save: null, created: Date.now() };
  const token = newSession(db, username);
  await saveDB(context.env, db);
  return json({ username }, 201, { 'Set-Cookie': sessionCookie(token) });
}
