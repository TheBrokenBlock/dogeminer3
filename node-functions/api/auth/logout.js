import { loadDB, saveDB, getCookie, json } from '../_lib.js';
export async function onRequestPost(context) {
  const db = await loadDB(context.env);
  const t = getCookie(context.request, 'dm2sess');
  if (t) delete db.sessions[t];
  await saveDB(context.env, db);
  return json({ ok: true }, 200, { 'Set-Cookie': 'dm2sess=; HttpOnly; Path=/; Max-Age=0' });
}
