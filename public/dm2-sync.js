/* Dogeminer 2 self-host: optional account + save sync, plus save export/import.
   Sign-in is NOT required to play. The game saves locally in localStorage
   under these keys (found in the game bundles — see README):
     dogeminer2020 (full game, current), dogeminer2017 (legacy),
     dogeminer_demo2020, dogeminer_demo_full2020, dm2SteamSaveSlot (slot selector)
   Values are the game's own LZString-compressed save strings — we sync them verbatim.

   Two backends behind one UI, chosen by how the page was opened:
   - http(s)://  -> the server API (server.js / EdgeOne functions): accounts on
     the server, passwords scrypt-hashed there, saves stored server-side.
   - file://     -> a LOCAL account system in this browser only (dm2-local
     backend below): passwords are never stored — a PBKDF2 verifier is kept —
     and the account's save is stored AES-GCM-ENCRYPTED in localStorage, with
     the key derived from the password via WebCrypto. The key is never stored,
     so after a page reload the account is "locked" until the password is
     entered again (see the unlock row). Nothing about the game changes.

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
    locked: false,
    me: function () { return serverApi('/api/auth/me'); },
    login: function (u, p) { return serverApi('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }); },
    signup: function (u, p) { return serverApi('/api/auth/signup', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }); },
    logout: function () { return serverApi('/api/auth/logout', { method: 'POST', body: '{}' }); },
    unlock: function () { return Promise.reject(new Error('Not locked.')); },
    getSave: function () { return serverApi('/api/save'); },
    putSave: function (save) { return serverApi('/api/save', { method: 'PUT', body: JSON.stringify(save) }); }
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
  var backend = FILE_MODE ? localBackend : serverBackend;

  /* ================= shared UI flow ================= */
  function refresh() {
    return backend.me().then(function (me) {
      var signed = !!me.username;
      show($('dm2-signedout'), !signed); show($('dm2-signedin'), signed);
      show($('dm2-unlock-row'), signed && FILE_MODE && backend.locked);
      if (signed) {
        $('dm2-username').textContent = me.username;
        if (FILE_MODE && backend.locked) setStatus('Signed in as ' + me.username + ' — save sync is locked until you enter your password again (it is never stored).');
        else if (FILE_MODE && mem.decryptError) setStatus('Signed in as ' + me.username + '. Warning: your stored account save could not be decrypted; it has been left untouched.');
        else setStatus('Signed in as ' + me.username + '.' + (FILE_MODE ? ' (On-device account: save is stored encrypted in this browser.)' : ''));
      } else setStatus('Not signed in. The game plays and saves locally just fine.' + (FILE_MODE ? ' (Offline file mode: accounts live only in this browser, saves encrypted.)' : ''));
      return signed;
    }).catch(function () { setStatus('Account system not reachable — playing locally only.'); });
  }

  function checkConflict() {
    var local = localSave();
    return backend.getSave().then(function (res) {
      var cloud = res.save;
      show($('dm2-conflict'), false); show($('dm2-loadcloud'), false); show($('dm2-uploadlocal'), false);
      var label = FILE_MODE ? 'account' : 'cloud';
      if (local && cloud && !sameSave(local, cloud)) { show($('dm2-conflict'), true); setStatus('You have a local save AND a different ' + label + ' save. Choose which one to keep — nothing is overwritten until you pick.'); }
      else if (!local && cloud) { show($('dm2-loadcloud'), true); setStatus('No local save here, but an ' + label + ' save exists.'); }
      else if (local && !cloud) { show($('dm2-uploadlocal'), true); setStatus('You have a local save that is not in your ' + label + ' save yet.'); }
      else if (local && cloud) setStatus('Local and ' + label + ' saves match. You are synced.');
      else setStatus('No saves yet — play a little and your progress will be saved locally.');
    }).catch(function (e) {
      show($('dm2-conflict'), false); show($('dm2-loadcloud'), false); show($('dm2-uploadlocal'), false);
      if (e && e.message === '__locked__') { show($('dm2-unlock-row'), true); setStatus('Save sync is locked — enter your password to unlock it (your password is never stored; it re-derives the encryption key).'); }
    });
  }

  /* ================= export / import (both modes) ================= */
  function exportSave() {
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
      backend.putSave(local).then(function () { setStatus(FILE_MODE ? 'Local save stored — your account save now matches this browser.' : 'Local save uploaded — cloud overwritten with your current save.'); return checkConflict(); })
        .catch(function (e) { setStatus('Save failed: ' + (e.message === '__locked__' ? 'account is locked — unlock it first.' : e.message)); });
    });
    $('dm2-keep-cloud').addEventListener('click', function () {
      backend.getSave().then(function (res) { if (res.save) { applySave(res.save); setStatus((FILE_MODE ? 'Account' : 'Cloud') + ' save applied — reloading the game…'); setTimeout(function () { location.reload(); }, 600); } })
        .catch(function (e) { setStatus('Load failed: ' + (e.message === '__locked__' ? 'account is locked — unlock it first.' : e.message)); });
    });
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
    overlay.setAttribute('style', 'display:none;position:fixed;inset:0;z-index:90000;background:rgba(24,18,6,.62);overflow-y:auto;padding:28px 10px;box-sizing:border-box');
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '\u2715 Close';
    closeBtn.setAttribute('style', 'position:fixed;top:12px;right:14px;z-index:90001;padding:8px 14px;border-radius:8px;border:2px solid #8a6d3b;background:#fff9ce;color:#333;font-family:sans-serif;cursor:pointer');
    overlay.appendChild(closeBtn);
    document.body.appendChild(overlay);
    var hosted = false, dismissed = false;
    function hostInSettings() {
      if (hosted) return; hosted = true;
      section.setAttribute('style', homeStyle + ';margin:0 auto;box-shadow:0 10px 40px rgba(0,0,0,.5)');
      overlay.appendChild(section);
      overlay.style.display = 'block';
      overlay.scrollTop = 0;
    }
    function unhost() {
      if (!hosted) return; hosted = false;
      section.setAttribute('style', homeStyle);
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
