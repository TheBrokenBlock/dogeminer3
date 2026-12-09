// Dogeminer 2 self-host local server — Node built-ins only, no dependencies.
// Serves the mirrored game from ./public and the auth/cloud-save API.
// Run: node server.js   (http://localhost:8080)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadDB, saveDB, hashPassword, verifyPassword, validCreds, newSession, sessionUser, newToken, tokenUser, revokeToken, findUserKey } = require('./api-core');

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

/* CORS for cross-origin API clients: the file:// build (Origin: "null") and
   the Cloud Run proxy origin. The hosted site itself is same-origin and does
   not need CORS, but echoing an allowed Origin is harmless there. Anything
   else gets no CORS headers, so browsers keep it blocked. */
const CORS_ORIGINS = ['null', 'https://dm2proxy-786493551756.us-central1.run.app'];
function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  let ok = CORS_ORIGINS.includes(origin);
  if (!ok) { try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; } } // same-host (any scheme/port the server is reached on)
  if (!ok) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
function bearerOf(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

async function api(req, res, url) {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const cookies = parseCookies(req);
  const bearer = bearerOf(req);
  const reply = (code, obj, headers = {}) => json(res, code, obj, { ...cors, ...headers });
  /* CONCURRENCY RULE: the DB is loaded only AFTER the request body has been
     fully read, and load -> mutate -> save then runs with no awaits in
     between, so it is atomic against other requests. Loading first and
     awaiting the body afterwards (the old shape) let a slow auto-save PUT
     overwrite accounts and tokens created while its body was in flight —
     accounts "disappeared", passwords read as wrong, users got signed out. */
  const whoami = db => sessionUser(db, cookies.dm2sess) || tokenUser(db, bearer);
  if (url.pathname === '/api/auth/signup' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    if (!validCreds(username, password)) return reply(400, { error: 'Username 3-32 chars (letters, numbers, _.-) and password 6+ chars required.' });
    const db = loadDB();
    if (findUserKey(db, username)) return reply(409, { error: 'Username already taken.' });
    const { salt, hash } = hashPassword(password);
    db.users[username] = { salt, hash, save: null, created: Date.now() };
    const session = newSession(db, username);
    const token = newToken(db, username); saveDB(db);
    return reply(201, { username, token }, { 'Set-Cookie': cookieFor(session) });
  }
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    const db = loadDB();
    const key = findUserKey(db, username);
    const user = key && db.users[key];
    if (!user || typeof password !== 'string' || !verifyPassword(password, user)) return reply(401, { error: 'Wrong username or password.' });
    const session = newSession(db, key);
    const token = newToken(db, key); saveDB(db);
    return reply(200, { username: key, token }, { 'Set-Cookie': cookieFor(session) });
  }
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    const db = loadDB();
    if (cookies.dm2sess) delete db.sessions[cookies.dm2sess];
    revokeToken(db, bearer);
    saveDB(db);
    return reply(200, { ok: true }, { 'Set-Cookie': 'dm2sess=; HttpOnly; Path=/; Max-Age=0' });
  }
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    const db = loadDB();
    return reply(200, { username: whoami(db) || null });
  }
  if (url.pathname === '/api/save' && req.method === 'GET') {
    const db = loadDB();
    const me = whoami(db);
    if (!me || !db.users[me]) return reply(401, { error: 'Not signed in.' });
    return reply(200, { save: db.users[me].save || null });
  }
  if (url.pathname === '/api/save' && req.method === 'PUT') {
    const body = await readBody(req);
    const db = loadDB();
    const me = whoami(db);
    if (!me || !db.users[me]) return reply(401, { error: 'Not signed in.' });
    if (!body || typeof body !== 'object' || !body.keys || typeof body.keys !== 'object') return reply(400, { error: 'Body must be {keys:{...}, updatedAt}' });
    db.users[me].save = { keys: body.keys, updatedAt: body.updatedAt || Date.now() };
    saveDB(db);
    return reply(200, { ok: true, updatedAt: db.users[me].save.updatedAt });
  }
  if (url.pathname.startsWith('/api/patreon')) {
    // Original Patreon OAuth backend lived on dogeminer2.com. Offline stub:
    // the game's patreon chunk treats a JSON response without tokens as "not logged in".
    return reply(200, { error: 'patreon_unavailable_offline' });
  }
  return reply(404, { error: 'not found' });
}

/* The single-file download is stored in the repo as ~10 MB parts plus a
   manifest (GitHub's web-upload limit is 25 MB per file, the whole file is
   ~76 MB); this reassembles the parts on the fly so the download URL still
   serves one whole file. Returns false when no manifest exists so the
   caller falls through to the plain static file. When a manifest exists
   but a part is missing or the wrong size, it fails loudly instead of
   serving a corrupt download. */
const DOWNLOAD_DIR = path.join(PUBLIC, 'download');
function serveAssembledDownload(req, res) {
  const manifestPath = path.join(DOWNLOAD_DIR, 'dogeminer2-local.parts.json');
  if (!fs.existsSync(manifestPath)) return false;
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
  catch { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Download parts manifest is unreadable.'); return true; }
  const partPaths = [];
  for (const part of manifest.parts || []) {
    const pp = path.join(DOWNLOAD_DIR, part.name);
    if (!fs.existsSync(pp) || fs.statSync(pp).size !== part.size) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Download part missing or incomplete: ' + part.name);
      return true;
    }
    partPaths.push(pp);
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Content-Disposition': 'attachment; filename="dogeminer2-local.html"'
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  let i = 0;
  const next = () => {
    if (i >= partPaths.length) return res.end();
    const st = fs.createReadStream(partPaths[i++]);
    st.on('error', () => res.destroy());
    st.pipe(res, { end: false });
    st.on('end', next);
  };
  next();
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname === '/download/dogeminer2-local.html' && (req.method === 'GET' || req.method === 'HEAD') && serveAssembledDownload(req, res)) return;
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    let file = path.join(PUBLIC, p);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('forbidden'); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // SPA-ish fallback: extensionless paths fall back to root index
      if (!path.extname(p)) file = path.join(PUBLIC, 'index.html');
      else { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not Found'); }
    }
    const headers = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (p === '/download/dogeminer2-local.html') headers['Content-Disposition'] = 'attachment; filename="dogeminer2-local.html"';
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  } catch (e) { json(res, 500, { error: String(e && e.message || e) }); }
});
server.listen(PORT, () => console.log(`Dogeminer 2 self-host on http://localhost:${PORT}`));
