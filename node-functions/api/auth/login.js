import { loadDB, saveDB, verifyPassword, newSession, json, sessionCookie } from '../_lib.js';
export async function onRequestPost(context) {
  const { username, password } = await context.request.json().catch(() => ({}));
  const db = await loadDB(context.env);
  const user = typeof username === 'string' && db.users[username];
  if (!user || typeof password !== 'string' || !verifyPassword(password, user)) return json({ error: 'Wrong username or password.' }, 401);
  const token = newSession(db, username);
  await saveDB(context.env, db);
  return json({ username }, 200, { 'Set-Cookie': sessionCookie(token) });
}
