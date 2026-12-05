// Dogeminer 2 self-host local server — Node built-ins only, no dependencies.
// Serves the mirrored game from ./public and the auth/cloud-save API.
// Run: node server.js   (http://localhost:8080)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadDB, saveDB, hashPassword, verifyPassword, validCreds, newSession, sessionUser } = require('./api-core');

const PORT = process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.gif':'image/gif','.ico':'image/x-icon','.mp3':'audio/mpeg','.webm':'audio/webm','.ogg':'audio/ogg','.wav':'audio/wav','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.xml':'application/xml','.txt':'text/plain','.dat':'application/octet-stream' };

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); });
  return out;
}
function readBody(req) {
  return new Promise((res, rej) => { let b = ''; req.on('data', d => { b += d; if (b.length > 2e6) req.destroy(); }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch { rej(new Error('bad json')); } }); });
}
function json(res, code, obj, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(obj));
}
const cookieFor = token => `dm2sess=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;

async function api(req, res, url) {
  const db = loadDB();
  const cookies = parseCookies(req);
  const me = sessionUser(db, cookies.dm2sess);
  if (url.pathname === '/api/auth/signup' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    if (!validCreds(username, password)) return json(res, 400, { error: 'Username 3-32 chars (letters, numbers, _.-) and password 6+ chars required.' });
    if (db.users[username]) return json(res, 409, { error: 'Username already taken.' });
    const { salt, hash } = hashPassword(password);
    db.users[username] = { salt, hash, save: null, created: Date.now() };
    const token = newSession(db, username); saveDB(db);
    return json(res, 201, { username }, { 'Set-Cookie': cookieFor(token) });
  }
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    const user = typeof username === 'string' && db.users[username];
    if (!user || typeof password !== 'string' || !verifyPassword(password, user)) return json(res, 401, { error: 'Wrong username or password.' });
    const token = newSession(db, username); saveDB(db);
    return json(res, 200, { username }, { 'Set-Cookie': cookieFor(token) });
  }
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    if (cookies.dm2sess) delete db.sessions[cookies.dm2sess];
    saveDB(db);
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'dm2sess=; HttpOnly; Path=/; Max-Age=0' });
  }
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    return json(res, 200, { username: me || null });
  }
  if (url.pathname === '/api/save' && req.method === 'GET') {
    if (!me) return json(res, 401, { error: 'Not signed in.' });
    return json(res, 200, { save: db.users[me].save || null });
  }
  if (url.pathname === '/api/save' && req.method === 'PUT') {
    if (!me) return json(res, 401, { error: 'Not signed in.' });
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || !body.keys || typeof body.keys !== 'object') return json(res, 400, { error: 'Body must be {keys:{...}, updatedAt}' });
    db.users[me].save = { keys: body.keys, updatedAt: body.updatedAt || Date.now() };
    saveDB(db);
    return json(res, 200, { ok: true, updatedAt: db.users[me].save.updatedAt });
  }
  if (url.pathname.startsWith('/api/patreon')) {
    // Original Patreon OAuth backend lived on dogeminer2.com. Offline stub:
    // the game's patreon chunk treats a JSON response without tokens as "not logged in".
    return json(res, 200, { error: 'patreon_unavailable_offline' });
  }
  return json(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    let file = path.join(PUBLIC, p);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('forbidden'); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // SPA-ish fallback: extensionless paths fall back to root index
      if (!path.extname(p)) file = path.join(PUBLIC, 'index.html');
      else { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not Found'); }
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { json(res, 500, { error: String(e && e.message || e) }); }
});
server.listen(PORT, () => console.log(`Dogeminer 2 self-host on http://localhost:${PORT}`));
