import { loadDB, getCookie, sessionUser, json } from '../_lib.js';
export async function onRequestGet(context) {
  const db = await loadDB(context.env);
  return json({ username: sessionUser(db, getCookie(context.request, 'dm2sess')) });
}
