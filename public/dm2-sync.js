/* Dogeminer 2 self-host: optional account + save sync, plus save export/import.
   Sign-in is NOT required to play. The game saves locally in localStorage
   under these keys (found in the game bundles — see README):
     dogeminer2020 (full game, current), dogeminer2017 (legacy),
     dogeminer_demo2020, dogeminer_demo_full2020, dm2SteamSaveSlot (slot selector)
   Values are the game's own LZString-compressed save strings — we sync them verbatim.

   Backends behind one UI, chosen by how the page was opened:
   - http(s)://  -> the server API (server.js / EdgeOne functions): accounts on
     the server, passwords scrypt-hashed there, saves stored server-side.
   - file://     -> FIRST tries the REMOTE account server (the same API over
     https, Bearer-token auth — file:// pages cannot use its cookies): the
     Render origin, falling back to the Cloud Run proxy of it. Sessions
     survive reloads because the token is kept in localStorage. If neither
     remote is reachable, it falls back to a LOCAL account system in this
     browser only (dm2-local backend below): passwords are never stored — a
     PBKDF2 verifier is kept — and the account's save is stored
     AES-GCM-ENCRYPTED in localStorage, with the key derived from the password
     via WebCrypto. The key is never stored, so after a page reload the
     account is "locked" until the password is entered again (see the unlock
     row). Nothing about the game changes.

   Auto-save: while signed in (any backend), the current local save is pushed
   to the account/cloud automatically — every 30s when it changed, and on
   pagehide / tab-hidden — but only once the sign-in conflict (if any) has
   been resolved by the user, so it can never silently overwrite anything.

   In both modes the conflict flow is identical and nothing is ever
   auto-overwritten: if the browser save and the account save differ, the user
   picks which one to keep.

   Where the UI lives: the section starts below the game (fallback home).
   The game's Settings tab (tab id 99) is rendered inside the game canvas
   (Pixi) — it has no DOM — so when the game's own tab state
   (dogeminer.tabs.getCurrentTab()) reports Settings is active, this script
   MOVES the same #dm2-account node into a DOM overlay panel presented over
   the game, and moves it back when another tab is chosen. Moving (never
   cloning) means all listeners wired once by ID keep working in both
   places, and if the game API is unavailable the section just stays below
   the game. */
(function () {
  var SAVE_KEYS = ['dogeminer2020', 'dogeminer2017', 'dogeminer_demo2020', 'dogeminer_demo_full2020', 'dm2SteamSaveSlot'];
  var FILE_MODE = location.protocol === 'file:';
  var $ = function (id) { return document.getElementById(id); };
  function localSave() {
    var keys = {}, any = false;
    SAVE_KEYS.forEach(function (k) { var v = null; try { v = localStorage.getItem(k); } catch (e) {} if (v !== null) { keys[k] = v; any = true; } });
    return any ? { keys: keys, updatedAt: Date.now() } : null;
  }
  function applySave(save) {
    if (window.__dm2DevPresetActive) { setStatus('Dev test preset is active — save import/sync is disabled until you reload.'); return; }
    SAVE_KEYS.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    Object.keys(save.keys || {}).forEach(function (k) { if (SAVE_KEYS.indexOf(k) !== -1) try { localStorage.setItem(k, save.keys[k]); } catch (e) {} });
  }
  function sameSave(a, b) { return JSON.stringify((a && a.keys) || null) === JSON.stringify((b && b.keys) || null); }
  function setStatus(msg) { var el = $('dm2-status'); if (el) el.textContent = msg; }
  function show(el, on) { if (el) el.style.display = on ? '' : 'none'; }

  /* ================= server backend (http/https) ================= */
  function serverApi(path, opts) {
    return fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' }, opts || {})).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; });
    });
  }
  var serverBackend = {
    kind: 'server', locked: false,
    me: function () { return serverApi('/api/auth/me'); },
    login: function (u, p) { return serverApi('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }); },
    signup: function (u, p) { return serverApi('/api/auth/signup', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }); },
    logout: function () { return serverApi('/api/auth/logout', { method: 'POST', body: '{}' }); },
    unlock: function () { return Promise.reject(new Error('Not locked.')); },
    getSave: function () { return serverApi('/api/save'); },
    putSave: function (save) { return serverApi('/api/save', { method: 'PUT', body: JSON.stringify(save) }); },
    putSaveFlush: function (save) { return serverApi('/api/save', { method: 'PUT', body: JSON.stringify(save), keepalive: true }); }
  };

  /* ================= remote backend (file:// -> https API) =================
     Same server API, reached cross-origin with a Bearer token (file:// pages
     send Origin: null and cannot rely on cookies). API base order: Render
     origin first, then the Cloud Run proxy of the same origin. A single base
     can be forced via localStorage dm2_api_base_override (used by tests).
     The token + username live in localStorage so the session restores after
     a reload with no password re-entry. */
  var LS_RTOKEN = 'dm2_remote_token_v1', LS_RUSER = 'dm2_remote_user_v1', LS_RBASE = 'dm2_api_base_v1', LS_ROVERRIDE = 'dm2_api_base_override';
  var DEFAULT_BASES = ['https://dogeminer2-dm6l.onrender.com', 'https://dm2proxy-786493551756.us-central1.run.app'];
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
  function apiBases() {
    var o = lsGet(LS_ROVERRIDE);
    if (o) return [o.replace(/\/+$/, '')];
    var list = DEFAULT_BASES.slice();
    var last = lsGet(LS_RBASE);
    if (last && list.indexOf(last) !== -1) list = [last].concat(list.filter(function (b) { return b !== last; }));
    return list;
  }
  function remoteFetch(base, path, opts, token) {
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    return fetch(base + path, Object.assign({ headers: headers, credentials: 'omit' }, opts || {})).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j; });
    });
  }
  var remoteBackend = {
    kind: 'remote', locked: false, base: null,
    token: function () { return lsGet(LS_RTOKEN); },
    probe: function () {
      var self = this;
      if (self.base) return Promise.resolve(true);
      var bases = apiBases();
      var i = 0;
      function next() {
        if (i >= bases.length) { self.base = null; return false; }
        var b = bases[i++];
        return remoteFetch(b, '/api/auth/me', { method: 'GET' }, self.token()).then(function () {
          self.base = b; lsSet(LS_RBASE, b); return true;
        }).catch(function () { return next(); });
      }
      return Promise.resolve().then(next);
    },
    api: function (path, opts) {
      var self = this;
      return self.probe().then(function (ok) {
        if (!ok) throw new Error('Account server unreachable.');
        return remoteFetch(self.base, path, opts, self.token());
      });
    },
    me: function () {
      var self = this;
      return self.probe().then(function (ok) {
        if (!ok) { var e = new Error('Account server unreachable.'); e.unreachable = true; throw e; }
        if (!self.token()) return { username: null };
        return remoteFetch(self.base, '/api/auth/me', { method: 'GET' }, self.token()).then(function (j) {
          if (!j.username) { lsSet(LS_RTOKEN, null); lsSet(LS_RUSER, null); }
          return j;
        });
      });
    },
    login: function (u, p) {
      var self = this;
      return self.api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }).then(function (j) {
        if (j.token) { lsSet(LS_RTOKEN, j.token); lsSet(LS_RUSER, j.username); }
        return j;
      });
    },
    signup: function (u, p) {
      var self = this;
      return self.api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }).then(function (j) {
        if (j.token) { lsSet(LS_RTOKEN, j.token); lsSet(LS_RUSER, j.username); }
        return j;
      });
    },
    logout: function () {
      var self = this, t = self.token();
      lsSet(LS_RTOKEN, null); lsSet(LS_RUSER, null);
      if (!t || !self.base) return Promise.resolve({ ok: true });
      return remoteFetch(self.base, '/api/auth/logout', { method: 'POST', body: '{}' }, t).catch(function () { return { ok: true }; });
    },
    unlock: function () { return Promise.reject(new Error('Not locked.')); },
    getSave: function () { return this.api('/api/save', { method: 'GET' }); },
    putSave: function (save) { return this.api('/api/save', { method: 'PUT', body: JSON.stringify(save) }); },
    putSaveFlush: function (save) {
      var self = this;
      if (!self.base || !self.token()) return self.putSave(save);
      return remoteFetch(self.base, '/api/save', { method: 'PUT', body: JSON.stringify(save), keepalive: true }, self.token());
    }
  };

  /* ================= local backend (file://) =================
     Accounts live in localStorage under dm2_local_accounts_v1:
       { username: { salt, verify, iter, save: null | {iv, ct, updatedAt}, created } }
     salt/iv/ct are base64; verify is base64(SHA-256(first half of the PBKDF2
     output)). The AES-GCM key comes from the second half of the PBKDF2
     output, so the stored verifier can never be used as the encryption key.
     The derived key and the decrypted save exist only in memory. */
  var LS_ACCOUNTS = 'dm2_local_accounts_v1', LS_SESSION = 'dm2_local_session_v1';
  var PBKDF2_ITER = 250000;
  var mem = { user: null, key: null, save: null, decryptError: false };
  function b64enc(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function b64dec(s) { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function loadAccounts() { try { return JSON.parse(localStorage.getItem(LS_ACCOUNTS) || '{}'); } catch (e) { return {}; } }
  function storeAccounts(a) { try { localStorage.setItem(LS_ACCOUNTS, JSON.stringify(a)); } catch (e) {} }
  function sessionUser() { try { return localStorage.getItem(LS_SESSION); } catch (e) { return null; } }
  function setSession(u) { try { if (u) localStorage.setItem(LS_SESSION, u); else localStorage.removeItem(LS_SESSION); } catch (e) {} }
  var USER_RE = /^[A-Za-z0-9_.\-]{3,32}$/;
  function validCreds(u, p) { return typeof u === 'string' && USER_RE.test(u) && typeof p === 'string' && p.length >= 6 && p.length <= 200; }
  function derive(password, saltBytes, iter) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']).then(function (base) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' }, base, 512);
    }).then(function (bits) {
      bits = new Uint8Array(bits);
      return crypto.subtle.digest('SHA-256', bits.slice(0, 32)).then(function (vh) {
        return crypto.subtle.importKey('raw', bits.slice(32, 64), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']).then(function (key) {
          return { verify: b64enc(vh), key: key };
        });
      });
    });
  }
  function constEq(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
  function decryptStoredSave(rec, key) {
    if (!rec.save) return Promise.resolve(null);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64dec(rec.save.iv) }, key, b64dec(rec.save.ct)).then(function (plain) {
      return JSON.parse(new TextDecoder().decode(plain));
    });
  }
  function adoptSession(username, key, save, decryptError) {
    mem.user = username; mem.key = key; mem.save = save; mem.decryptError = !!decryptError;
    setSession(username);
  }
  var localBackend = {
    kind: 'local',
    get locked() { return !!sessionUser() && !mem.key; },
    me: function () {
      var u = sessionUser();
      if (u && mem.user !== u) { mem.user = u; mem.key = null; mem.save = null; }
      return Promise.resolve({ username: u || null });
    },
    signup: function (u, p) {
      if (!validCreds(u, p)) return Promise.reject(new Error('Username 3-32 chars (letters, numbers, _.-) and password 6+ chars required.'));
      var accounts = loadAccounts();
      if (accounts[u]) return Promise.reject(new Error('Username already taken.'));
      var salt = crypto.getRandomValues(new Uint8Array(16));
      return derive(p, salt, PBKDF2_ITER).then(function (d) {
        accounts[u] = { salt: b64enc(salt), verify: d.verify, iter: PBKDF2_ITER, save: null, created: Date.now() };
        storeAccounts(accounts);
        adoptSession(u, d.key, null, false);
        return { username: u };
      });
    },
    login: function (u, p) {
      var accounts = loadAccounts(), rec = accounts[u];
      if (!rec) return Promise.reject(new Error('Wrong username or password.'));
      return derive(p, b64dec(rec.salt), rec.iter || PBKDF2_ITER).then(function (d) {
        if (!constEq(d.verify, rec.verify)) throw new Error('Wrong username or password.');
        return decryptStoredSave(rec, d.key).then(function (save) {
          adoptSession(u, d.key, save, false);
          return { username: u };
        }, function () {
          // Password is right but the stored ciphertext won't decrypt (corrupt
          // storage). Sign in anyway; the ciphertext is left untouched until
          // the user explicitly chooses "keep local" later.
          adoptSession(u, d.key, null, true);
          return { username: u };
        });
      });
    },
    unlock: function (p) {
      var u = sessionUser(), accounts = loadAccounts(), rec = u && accounts[u];
      if (!rec) return Promise.reject(new Error('No local account session to unlock.'));
      return derive(p, b64dec(rec.salt), rec.iter || PBKDF2_ITER).then(function (d) {
        if (!constEq(d.verify, rec.verify)) throw new Error('Wrong password.');
        return decryptStoredSave(rec, d.key).then(function (save) {
          adoptSession(u, d.key, save, false);
          return { username: u };
        }, function () {
          adoptSession(u, d.key, null, true);
          return { username: u };
        });
      });
    },
    logout: function () { mem = { user: null, key: null, save: null, decryptError: false }; setSession(null); return Promise.resolve({ ok: true }); },
    getSave: function () {
      if (!sessionUser()) return Promise.reject(new Error('Not signed in.'));
      if (!mem.key) return Promise.reject(new Error('__locked__'));
      return Promise.resolve({ save: mem.save });
    },
    putSave: function (save) {
      var u = sessionUser();
      if (!u) return Promise.reject(new Error('Not signed in.'));
      if (!mem.key) return Promise.reject(new Error('__locked__'));
      var iv = crypto.getRandomValues(new Uint8Array(12));
      var plain = new TextEncoder().encode(JSON.stringify(save));
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, mem.key, plain).then(function (ct) {
        var accounts = loadAccounts();
        if (!accounts[u]) throw new Error('Account record missing.');
        accounts[u].save = { iv: b64enc(iv), ct: b64enc(ct), updatedAt: save.updatedAt || Date.now() };
        storeAccounts(accounts);
        mem.save = save; mem.decryptError = false;
        return { ok: true, updatedAt: accounts[u].save.updatedAt };
      });
    }
  };
  /* File mode backend chooser: remote if reachable, else the local encrypted
     backend. Decided lazily on first use and kept for the page's lifetime —
     EXCEPT that a remote sign-in attempt that fails because the server is
     unreachable re-decides to local, so sign-in still works fully offline. */
  var activeFileBackend = null;
  function decideFileBackend() {
    if (activeFileBackend) return Promise.resolve(activeFileBackend);
    return remoteBackend.probe().then(function (ok) {
      activeFileBackend = ok ? remoteBackend : localBackend;
      return activeFileBackend;
    });
  }
  function delegate(method) {
    return function () {
      var args = arguments;
      return decideFileBackend().then(function (b) { return b[method].apply(b, args); });
    };
  }
  var fileBackend = {
    get kind() { return activeFileBackend ? activeFileBackend.kind : 'remote'; },
    get locked() { return activeFileBackend === localBackend && localBackend.locked; },
    get decryptError() { return activeFileBackend === localBackend && mem.decryptError; },
    me: delegate('me'),
    login: function (u, p) {
      return decideFileBackend().then(function (b) {
        return b.login(u, p).catch(function (e) {
          if (b === remoteBackend && e && (e.unreachable || e.message === 'Account server unreachable.')) {
            activeFileBackend = localBackend;
            return localBackend.login(u, p);
          }
          throw e;
        });
      });
    },
    signup: function (u, p) {
      return decideFileBackend().then(function (b) {
        return b.signup(u, p).catch(function (e) {
          if (b === remoteBackend && e && (e.unreachable || e.message === 'Account server unreachable.')) {
            activeFileBackend = localBackend;
            return localBackend.signup(u, p);
          }
          throw e;
        });
      });
    },
    logout: delegate('logout'),
    unlock: delegate('unlock'),
    getSave: delegate('getSave'),
    putSave: delegate('putSave'),
    putSaveFlush: function (save) {
      return decideFileBackend().then(function (b) { return (b.putSaveFlush || b.putSave).call(b, save); });
    }
  };
  var backend = FILE_MODE ? fileBackend : serverBackend;

  /* ================= auto-save =================
     Pushes the current local save to the signed-in account every 30s when it
     changed, and on pagehide / tab-hidden. Blocked while a sign-in conflict
     is unresolved (auto.conflict starts true and is only cleared by
     checkConflict / an explicit keep-choice), so it can never overwrite a
     save the user has not yet chosen between. */
  var auto = { timer: null, enabled: false, conflict: true, busy: false, lastPushed: null };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function autoStatus(msg) { var el = $('dm2-autosave'); if (el) el.textContent = msg; }
  function autoBaseline(save) { auto.lastPushed = save ? JSON.stringify(save.keys || null) : null; }
  function autoPush(flush) {
    if (window.__dm2DevPresetActive) return Promise.resolve(false);
    if (!auto.enabled || auto.conflict || auto.busy) return Promise.resolve(false);
    var local = localSave();
    if (!local) return Promise.resolve(false);
    var j = JSON.stringify(local.keys);
    if (j === auto.lastPushed) return Promise.resolve(false);
    auto.busy = true;
    var put = (flush && backend.putSaveFlush) ? backend.putSaveFlush(local) : backend.putSave(local);
    return put.then(function () {
      auto.lastPushed = j;
      var d = new Date();
      autoStatus('Auto-saved ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + (backend.kind === 'local' ? ' (on-device account).' : ' (cloud).'));
      return true;
    }).catch(function () { autoStatus('Auto-save failed — will retry.'); return false; })
      .then(function (r) { auto.busy = false; return r; });
  }
  function autoEnable() {
    auto.enabled = true;
    if (!auto.timer) auto.timer = setInterval(function () { autoPush(false); }, 30000);
  }
  function autoDisable() { auto.enabled = false; auto.lastPushed = null; autoStatus(''); }

  /* ================= shared UI flow ================= */
  function refresh() {
    return backend.me().then(function (me) {
      var signed = !!me.username;
      show($('dm2-signedout'), !signed); show($('dm2-signedin'), signed);
      show($('dm2-unlock-row'), signed && backend.kind === 'local' && backend.locked);
      if (signed) {
        $('dm2-username').textContent = me.username;
        if (backend.kind === 'local' && backend.locked) setStatus('Signed in as ' + me.username + ' — save sync is locked until you enter your password again (it is never stored).');
        else if (backend.kind === 'local' && backend.decryptError) setStatus('Signed in as ' + me.username + '. Warning: your stored account save could not be decrypted; it has been left untouched.');
        else setStatus('Signed in as ' + me.username + '.' + (backend.kind === 'local' ? ' (On-device account: save is stored encrypted in this browser.)' : backend.kind === 'remote' ? ' (Remote account: saves sync to the cloud account server.)' : ''));
        autoEnable();
      } else {
        setStatus('Not signed in. The game plays and saves locally just fine.' + (backend.kind === 'local' ? ' (Offline file mode: accounts live only in this browser, saves encrypted.)' : ''));
        autoDisable();
      }
      return signed;
    }).catch(function () { autoDisable(); setStatus('Account system not reachable — playing locally only.'); });
  }

  function checkConflict() {
    var local = localSave();
    return backend.getSave().then(function (res) {
      var cloud = res.save;
      show($('dm2-conflict'), false); show($('dm2-loadcloud'), false); show($('dm2-uploadlocal'), false);
      var label = backend.kind === 'local' ? 'account' : 'cloud';
      auto.conflict = !!(local && cloud && !sameSave(local, cloud));
      if (local && cloud && sameSave(local, cloud)) autoBaseline(local);
      if (local && cloud && !sameSave(local, cloud)) { show($('dm2-conflict'), true); setStatus('You have a local save AND a different ' + label + ' save. Choose which one to keep — nothing is overwritten until you pick.'); }
      else if (!local && cloud) { show($('dm2-loadcloud'), true); setStatus('No local save here, but an ' + label + ' save exists.'); }
      else if (local && !cloud) { show($('dm2-uploadlocal'), true); setStatus('You have a local save that is not in your ' + label + ' save yet. (Auto-save will upload it shortly.)'); }
      else if (local && cloud) setStatus('Local and ' + label + ' saves match. You are synced.');
      else setStatus('No saves yet — play a little and your progress will be saved locally.');
    }).catch(function (e) {
      show($('dm2-conflict'), false); show($('dm2-loadcloud'), false); show($('dm2-uploadlocal'), false);
      if (e && e.message === '__locked__') { auto.conflict = true; show($('dm2-unlock-row'), true); setStatus('Save sync is locked — enter your password to unlock it (your password is never stored; it re-derives the encryption key).'); }
    });
  }

  /* ================= export / import (both modes) ================= */
  function exportSave() {
    if (window.__dm2DevPresetActive) { setStatus('Dev test preset is active — save export is disabled until you reload.'); return; }
    var local = localSave();
    if (!local) { setStatus('No local save to export yet — play a little first.'); return; }
    var payload = { app: 'dogeminer2-selfhost', kind: 'dm2-save-export', version: 1, exportedAt: new Date().toISOString(), keys: local.keys };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    var d = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    a.href = URL.createObjectURL(blob);
    a.download = 'dogeminer2-save-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    setStatus('Save exported — keep the file somewhere safe. It contains your save in the game\u2019s own format.');
  }
  function importSaveFromFile(file) {
    if (window.__dm2DevPresetActive) { setStatus('Dev test preset is active — save import is disabled until you reload.'); return; }
    if (!file) return;
    file.text().then(function (text) {
      var obj;
      try { obj = JSON.parse(text); } catch (e) { setStatus('Import failed: that file is not valid JSON.'); return; }
      var keys = obj && obj.keys && typeof obj.keys === 'object' ? obj.keys : null;
      if (!keys) { setStatus('Import failed: that file is not a Dogeminer 2 save export (no "keys" found).'); return; }
      var picked = {}, found = 0;
      SAVE_KEYS.forEach(function (k) { if (typeof keys[k] === 'string') { picked[k] = keys[k]; found++; } });
      if (!found) { setStatus('Import failed: the file contains none of the game\u2019s save keys.'); return; }
      if (!window.confirm('Import this save file? It will REPLACE the save currently in this browser (' + found + ' save key' + (found === 1 ? '' : 's') + '), and the game will reload. Your account/cloud save is not touched.')) { setStatus('Import cancelled — nothing was changed.'); return; }
      applySave({ keys: picked });
      setStatus('Save imported — reloading the game…');
      setTimeout(function () { location.reload(); }, 600);
    }).catch(function (e) { setStatus('Import failed: ' + e.message); });
  }

  function wire() {
    if (!$('dm2-account')) return;
    $('dm2-login-btn').addEventListener('click', function () {
      backend.login($('dm2-user').value.trim(), $('dm2-pass').value)
        .then(function () { return refresh(); }).then(checkConflict)
        .catch(function (e) { setStatus('Sign-in failed: ' + e.message); });
    });
    $('dm2-signup-btn').addEventListener('click', function () {
      backend.signup($('dm2-user').value.trim(), $('dm2-pass').value)
        .then(function () { return refresh(); }).then(checkConflict)
        .catch(function (e) { setStatus('Sign-up failed: ' + e.message); });
    });
    $('dm2-logout-btn').addEventListener('click', function () {
      backend.logout().then(refresh).catch(function () {});
    });
    if ($('dm2-unlock-btn')) $('dm2-unlock-btn').addEventListener('click', function () {
      backend.unlock($('dm2-unlock-pass').value)
        .then(function () { return refresh(); }).then(checkConflict)
        .catch(function (e) { setStatus('Unlock failed: ' + e.message); });
    });
    $('dm2-keep-local').addEventListener('click', function () {
      var local = localSave(); if (!local) return;
      backend.putSave(local).then(function () { auto.conflict = false; autoBaseline(local); setStatus(backend.kind === 'local' ? 'Local save stored — your account save now matches this browser.' : 'Local save uploaded — cloud overwritten with your current save.'); return checkConflict(); })
        .catch(function (e) { setStatus('Save failed: ' + (e.message === '__locked__' ? 'account is locked — unlock it first.' : e.message)); });
    });
    $('dm2-keep-cloud').addEventListener('click', function () {
      backend.getSave().then(function (res) { if (res.save) { applySave(res.save); auto.conflict = false; autoBaseline(res.save); setStatus((backend.kind === 'local' ? 'Account' : 'Cloud') + ' save applied — reloading the game…'); setTimeout(function () { location.reload(); }, 600); } })
        .catch(function (e) { setStatus('Load failed: ' + (e.message === '__locked__' ? 'account is locked — unlock it first.' : e.message)); });
    });
    /* Auto-save status line (created here if the page HTML predates it) and
       flush hooks: push pending progress when the tab is hidden or closed. */
    if (!$('dm2-autosave')) {
      var asp = document.createElement('p');
      asp.id = 'dm2-autosave';
      asp.setAttribute('style', 'margin:6px 2px;font-size:.9em;color:#666');
      var si = $('dm2-signedin'); if (si) si.appendChild(asp);
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) autoPush(true); });
    window.addEventListener('pagehide', function () { autoPush(true); });
    $('dm2-loadcloud-btn').addEventListener('click', function () { $('dm2-keep-cloud').click(); });
    $('dm2-uploadlocal-btn').addEventListener('click', function () { $('dm2-keep-local').click(); });
    $('dm2-sync-btn').addEventListener('click', checkConflict);
    /* Save transfer stays hidden until the doge logo at the bottom of the
       account section is clicked 10 times. Unlock state is remembered in
       this browser; another 10 clicks hides it again. */
    var transferEl = $('dm2-transfer'), logoEl = $('dm2-doge-logo'), logoClicks = 0;
    function transferUnlocked() { try { return localStorage.getItem('dm2_transfer_unlocked') === '1'; } catch (e) { return false; } }
    function setTransfer(on) { if (transferEl) transferEl.style.display = on ? '' : 'none'; try { localStorage.setItem('dm2_transfer_unlocked', on ? '1' : '0'); } catch (e) {} }
    if (transferEl && transferUnlocked()) transferEl.style.display = '';
    if (logoEl) logoEl.addEventListener('click', function () {
      logoClicks++;
      if (logoClicks >= 10) { logoClicks = 0; var on = !(transferEl && transferEl.style.display !== 'none'); setTransfer(on); setStatus(on ? 'Save file transfer unlocked (10-click doge trick).' : 'Save file transfer hidden again.'); }
    });
    if ($('dm2-export-btn')) $('dm2-export-btn').addEventListener('click', exportSave);
    if ($('dm2-import-btn')) $('dm2-import-btn').addEventListener('click', function () { $('dm2-import-file').click(); });
    if ($('dm2-import-file')) $('dm2-import-file').addEventListener('change', function () {
      importSaveFromFile($('dm2-import-file').files && $('dm2-import-file').files[0]);
      $('dm2-import-file').value = '';
    });
    /* ================= Settings-tab host =================
       Watch the game's tab state; while Settings (id 99) is active, host
       the account section in an overlay panel over the game. The overlay's
       close button / backdrop click dismisses it for this Settings visit
       (it reopens next time Settings is entered). */
    var section = $('dm2-account');
    var homeParent = section.parentNode, homeNext = section.nextSibling;
    var homeStyle = section.getAttribute('style') || '';
    var overlay = document.createElement('div');
    overlay.id = 'dm2-settings-overlay';
    overlay.setAttribute('style', 'display:none;position:fixed;inset:0;width:100%;height:100dvh;z-index:2147483000;background:rgba(24,18,6,.62);overflow-y:auto;padding:28px 10px;box-sizing:border-box;-webkit-overflow-scrolling:touch');
    section.style.display = 'none';
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '\u2715 Close';
    closeBtn.setAttribute('style', 'position:fixed;top:12px;right:14px;z-index:2147483001;padding:8px 14px;border-radius:8px;border:2px solid #8a6d3b;background:#fff9ce;color:#333;font-family:sans-serif;cursor:pointer');
    overlay.appendChild(closeBtn);
    document.body.appendChild(overlay);
    var hosted = false, dismissed = false;
    function hostInSettings() {
      if (hosted) return; hosted = true;
      section.setAttribute('style', homeStyle + ';display:block;max-width:min(760px,94vw);margin:0 auto;box-shadow:0 10px 40px rgba(0,0,0,.5)');
      overlay.appendChild(section);
      overlay.style.display = 'block';
      overlay.scrollTop = 0;
    }
    function unhost() {
      if (!hosted) return; hosted = false;
      section.setAttribute('style', homeStyle + ';display:none');
      if (homeParent) { if (homeNext && homeNext.parentNode === homeParent) homeParent.insertBefore(section, homeNext); else homeParent.appendChild(section); }
      overlay.style.display = 'none';
    }
    closeBtn.addEventListener('click', function () { dismissed = true; unhost(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) { dismissed = true; unhost(); } });
    function gameTabId() {
      try {
        var t = window.dogeminer && window.dogeminer.tabs && window.dogeminer.tabs.getCurrentTab && window.dogeminer.tabs.getCurrentTab();
        if (t && typeof t === 'object') return (typeof t.id === 'number') ? t.id : null;
        return (typeof t === 'number' || typeof t === 'string') ? Number(t) : null;
      } catch (e) { return null; }
    }
    setInterval(function () {
      var id = gameTabId();
      if (id === 99) { if (!dismissed) hostInSettings(); }
      else if (id !== null) { dismissed = false; unhost(); }
    }, 400);

    refresh().then(function (signed) { if (signed) checkConflict(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
