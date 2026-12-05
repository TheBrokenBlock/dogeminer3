/* Dogeminer 2 self-host — file:// mode shim.
   Loaded ONLY by play/file.html (the file:// variant of the play page), before
   the bundled game. When the game runs from file:// URLs the browser blocks
   fetch()/XMLHttpRequest to local files, and Pixi's asset loader needs both.
   This shim serves the game's local resources (spritesheet JSONs, textures,
   background images, drill audio) from data inlined by dm2-file-data.js
   (window.__DM2_FILE_DATA__), so the game loads exactly as it does over HTTP.

   It only activates when location.protocol === 'file:'. Anything not in the
   inlined data map is passed through to the native fetch/XHR untouched —
   notably the big music/sfx audiosprites: Howler's XHR fails on file:// and
   Howler then automatically falls back to HTML5 <audio>, which CAN play
   file:// media. */
(function () {
  if (location.protocol !== 'file:') return;
  var DATA = window.__DM2_FILE_DATA__ || {};
  var KEYS = Object.keys(DATA).sort(function (a, b) { return b.length - a.length; });
  var blobCache = {};

  function b64ToBytes(b64) {
    var bin = atob(b64), len = bin.length, out = new Uint8Array(len);
    for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function entryFor(urlStr) {
    var path;
    try { path = decodeURIComponent(new URL(urlStr, location.href).pathname); } catch (e) { return null; }
    for (var i = 0; i < KEYS.length; i++) {
      if (path.slice(-(KEYS[i].length + 1)) === '/' + KEYS[i]) return DATA[KEYS[i]];
    }
    return null;
  }
  function blobFor(entry) {
    var mime = entry[0], b64 = entry[1];
    if (!blobCache[b64]) blobCache[b64] = new Blob([b64ToBytes(b64)], { type: mime });
    return blobCache[b64];
  }
  function textFor(entry) {
    return new Blob([b64ToBytes(entry[1])]).text();
  }

  /* ---------------- fetch ---------------- */
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var urlStr = typeof input === 'string' ? input : (input && input.url) || String(input);
    var abs; try { abs = new URL(urlStr, location.href); } catch (e) { abs = null; }
    if (abs && abs.protocol === 'file:') {
      if (abs.pathname.indexOf('/api/patreon') !== -1) {
        // Mirror server.js's offline Patreon stub.
        return Promise.resolve(new Response(JSON.stringify({ error: 'patreon_unavailable_offline' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (abs.pathname.indexOf('/api/') !== -1) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
      }
      var entry = entryFor(urlStr);
      if (entry) return Promise.resolve(new Response(blobFor(entry), { status: 200, headers: { 'Content-Type': entry[0] } }));
      if (abs.pathname.slice(-13) === '/updates.json' || abs.pathname === 'updates.json') {
        // Doesn't exist upstream or on the server either (404 there) — mirror that.
        return Promise.resolve(new Response('Not Found', { status: 404, statusText: 'Not Found' }));
      }
      // Fall through to native fetch (will fail for file:// like the browser
      // would without this shim — e.g. Howler-independent external checks).
    }
    if (nativeFetch) return nativeFetch(input, init);
    return Promise.reject(new Error('fetch unavailable'));
  };

  /* ---------------- XMLHttpRequest ----------------
     Only requests whose URL is in the data map are served locally (the drill
     audio loader uses XHR + decodeAudioData). Everything else is forwarded to
     a real native XHR, byte-for-byte, so Howler's file:// error → HTML5-audio
     fallback keeps working exactly as designed. */
  var NativeXHR = window.XMLHttpRequest;
  function DM2XHR() {
    var real = new NativeXHR();
    var fake = null; // {entry, listeners, ...} once a mapped URL is opened
    var method = 'GET', url = '';
    var handlers = {};
    function fire(type) {
      var ev = { type: type, target: proxy, currentTarget: proxy };
      var list = (handlers[type] || []).slice();
      for (var i = 0; i < list.length; i++) { try { list[i].call(proxy, ev); } catch (e) {} }
      var prop = proxy['on' + type];
      if (typeof prop === 'function') { try { prop.call(proxy, ev); } catch (e) {} }
    }
    var proxy = {
      readyState: 0, status: 0, statusText: '', response: null, responseText: '', responseURL: '',
      responseType: '', timeout: 0, withCredentials: false, upload: real.upload,
      onreadystatechange: null, onload: null, onerror: null, onloadstart: null, onloadend: null, onprogress: null, onabort: null, ontimeout: null,
      open: function (m, u) {
        method = m; url = String(u);
        var entry = entryFor(url);
        if (entry) {
          fake = { entry: entry };
          proxy.readyState = 1; proxy.responseURL = url;
        } else {
          fake = null;
          real.open.apply(real, arguments);
        }
      },
      setRequestHeader: function () { if (!fake) real.setRequestHeader.apply(real, arguments); },
      getResponseHeader: function (name) {
        if (fake) return name.toLowerCase() === 'content-type' ? fake.entry[0] : null;
        return real.getResponseHeader.apply(real, arguments);
      },
      getAllResponseHeaders: function () {
        if (fake) return 'content-type: ' + fake.entry[0] + '\r\n';
        return real.getAllResponseHeaders.apply(real, arguments);
      },
      overrideMimeType: function () { if (!fake) real.overrideMimeType.apply(real, arguments); },
      addEventListener: function (type, fn) {
        if (fake || true) { (handlers[type] = handlers[type] || []).push(fn); }
        if (!fake) real.addEventListener.apply(real, arguments);
      },
      removeEventListener: function (type, fn) {
        var l = handlers[type] || []; var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
        if (!fake) real.removeEventListener.apply(real, arguments);
      },
      abort: function () { if (!fake) real.abort.apply(real, arguments); },
      send: function () {
        if (!fake) { real.send.apply(real, arguments); return; }
        var entry = fake.entry;
        setTimeout(function () {
          proxy.readyState = 4; proxy.status = 200; proxy.statusText = 'OK';
          var blob = blobFor(entry);
          var done = function () { fire('readystatechange'); fire('load'); fire('loadend'); };
          if (proxy.responseType === 'arraybuffer') {
            blob.arrayBuffer().then(function (buf) { proxy.response = buf; done(); }, function () { fire('error'); fire('loadend'); });
          } else if (proxy.responseType === 'blob') {
            proxy.response = blob; done();
          } else if (proxy.responseType === 'json') {
            textFor(entry).then(function (t) { try { proxy.response = JSON.parse(t); } catch (e) { proxy.response = null; } proxy.responseText = t; done(); }, function () { fire('error'); fire('loadend'); });
          } else {
            textFor(entry).then(function (t) { proxy.response = t; proxy.responseText = t; done(); }, function () { fire('error'); fire('loadend'); });
          }
        }, 0);
      }
    };
    // Forward on* handler assignments and responseType etc. to the real XHR
    // when not faked: simplest is to also mirror property sets via a Proxy.
    return new Proxy(proxy, {
      set: function (t, prop, value) {
        t[prop] = value;
        if (!fake && typeof prop === 'string' && (prop.indexOf('on') === 0 || prop === 'responseType' || prop === 'timeout' || prop === 'withCredentials')) {
          try { real[prop] = value; } catch ( e ) {}
        }
        return true;
      },
      get: function (t, prop) {
        if (!fake && !(prop in t)) return real[prop];
        if (!fake && (prop === 'readyState' || prop === 'status' || prop === 'statusText' || prop === 'response' || prop === 'responseText' || prop === 'responseURL')) return real[prop];
        return t[prop];
      }
    });
  }
  DM2XHR.UNSENT = 0; DM2XHR.OPENED = 1; DM2XHR.HEADERS_RECEIVED = 2; DM2XHR.LOADING = 3; DM2XHR.DONE = 4;
  window.XMLHttpRequest = DM2XHR;
})();
