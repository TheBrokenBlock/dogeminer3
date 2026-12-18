/* Dogeminer 2 self-host mods (added 2026-12-08 at Cayden's request).
   Applies to BOTH the hosted site and the single-file build:
   - Mystery Box cooldown is capped at 3 minutes: any in-progress cooldown
     longer than that is clamped (the bundle itself sets exactly 3 minutes
     on open — see the mb patches in assets/play-*.js).
   - Reaching timeline 3 unlocks dual wielding: this script sets the
     dualWieldDiscovered flag and shows a one-time popup announcing it.
     The pairing rule itself is the game's own, unchanged (corrected
     2026-12-08 at Cayden's direction): you still need two of the SAME
     pickaxe — equip one, keep its twin in your inventory.
   Polls the live player object the game exposes as dogeminer.player. */
(function () {
  var announced = false;
  function showPopup() {
    var wrap = document.createElement('div');
    wrap.setAttribute('style', 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:sans-serif;');
    var card = document.createElement('div');
    card.setAttribute('style', 'background:#fff9ce;color:#333;border:3px solid #8a6d3b;border-radius:14px;max-width:430px;padding:22px 26px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);');
    card.innerHTML = '<div style="font-size:22px;font-weight:800;margin-bottom:8px">⚔️ Dual Wielding Unlocked!</div>' +
      '<div style="font-size:15px;line-height:1.45">You reached <b>Timeline 3</b> — dual wielding is now unlocked for good.<br><br>' +
      'Dual wielding works when you own <b>two of the same pickaxe</b>: equip one and keep its twin in your inventory, and the second pickaxe will strike along with the first.</div>';
    var btn = document.createElement('button');
    btn.textContent = 'Much wow!';
    btn.setAttribute('style', 'margin-top:16px;padding:9px 22px;border-radius:8px;border:2px solid #8a6d3b;background:#ffe9a8;color:#333;font-weight:700;font-size:15px;cursor:pointer;');
    btn.addEventListener('click', function () { wrap.remove(); });
    wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.remove(); });
    card.appendChild(btn);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }
  setInterval(function () {
    var p = window.dogeminer && window.dogeminer.player;
    if (!p) return;
    if (typeof p.mb === 'number' && p.mb > 180000) p.mb = 180000;
    if (!announced && typeof p.timeline === 'number' && p.timeline >= 3 && !p.dualWieldDiscovered) {
      p.dualWieldDiscovered = true;
      announced = true;
      showPopup();
    }
  }, 2000);
})();

/* ===== DM2DevPreset (Cayden, 2026-12-17) =====
   Hidden small circle, bottom-right corner. Hold 15s -> loads an in-memory
   TEST PRESET (timeline 5, full Super Fortune, generous progress) into the
   live player object. After activation, clicking the circle opens a dev
   panel to edit preset stats live.
   SAFETY: activation is one-way until page reload. Before mutating the
   player it (1) sets dogeminer.game.dontsave and re-asserts it on an
   interval, (2) blocks localStorage setItem/removeItem/clear for every
   save key, (3) blocks fetch PUT/POST to /api/save, and (4) sets
   window.__dm2DevPresetActive, which dm2-sync.js checks to disable
   autosave, account sync, and save import/export. The real save in
   localStorage is snapshotted and verified unchanged; it is never written. */
(function () {
  var SAVE_KEYS = ['dogeminer2020', 'dogeminer2017', 'dogeminer_demo2020', 'dogeminer_demo_full2020', 'dm2SteamSaveSlot', 'dm2_local_accounts_v1'];
  var HOLD_MS = 15000;
  var active = false, snapshot = null, holdTimer = null, holdStart = 0, raf = null;

  function player() { return window.dogeminer && window.dogeminer.player; }
  function refreshGame() {
    try { window.dogeminer.helperfunctions.invalidatePersecCache(); } catch (e) {}
    try { window.dogeminer.helperfunctions.setPersec(true); } catch (e) {}
    try { window.dogeminer.shop && window.dogeminer.shop.updateAllHelpers && window.dogeminer.shop.updateAllHelpers(); } catch (e) {}
    try { window.dogeminer.upgrades && window.dogeminer.upgrades.refreshDpsPreviews && window.dogeminer.upgrades.refreshDpsPreviews(); } catch (e) {}
  }
  function snapshotSaves() {
    var s = {};
    SAVE_KEYS.forEach(function (k) { try { s[k] = localStorage.getItem(k); } catch (e) { s[k] = null; } });
    return s;
  }
  function savesUnchanged() {
    if (!snapshot) return true;
    return SAVE_KEYS.every(function (k) {
      var v = null; try { v = localStorage.getItem(k); } catch (e) {}
      return v === snapshot[k];
    });
  }
  function lockSaves() {
    window.__dm2DevPresetActive = true;
    snapshot = snapshotSaves();
    var proto = window.Storage && window.Storage.prototype;
    if (proto && !proto.__dm2DevLocked) {
      var origSet = proto.setItem, origRemove = proto.removeItem, origClear = proto.clear;
      proto.setItem = function (k, v) {
        if (window.__dm2DevPresetActive && SAVE_KEYS.indexOf(String(k)) !== -1) return;
        return origSet.call(this, k, v);
      };
      proto.removeItem = function (k) {
        if (window.__dm2DevPresetActive && SAVE_KEYS.indexOf(String(k)) !== -1) return;
        return origRemove.call(this, k);
      };
      proto.clear = function () {
        if (window.__dm2DevPresetActive) return;
        return origClear.call(this);
      };
      proto.__dm2DevLocked = true;
    }
    if (window.fetch && !window.fetch.__dm2DevLocked) {
      var origFetch = window.fetch;
      var wrapped = function (input, opts) {
        try {
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          var method = ((opts && opts.method) || (input && input.method) || 'GET').toUpperCase();
          if (window.__dm2DevPresetActive && method !== 'GET' && /\/api\/save(\?|$)/.test(url)) {
            return Promise.reject(new Error('DM2 dev preset: save sync disabled until reload'));
          }
        } catch (e) {}
        return origFetch.apply(this, arguments);
      };
      wrapped.__dm2DevLocked = true;
      window.fetch = wrapped;
    }
    function assertDontSave() {
      try { if (window.dogeminer && window.dogeminer.game) window.dogeminer.game.dontsave = true; } catch (e) {}
    }
    assertDontSave();
    setInterval(assertDontSave, 250);
  }

  var HELPER_ROSTER = [[1,1,0],[2,1,1],[3,1,2],[4,1,3],[6,1,4],[12,1,5],[5,2,0],[7,2,1],[8,2,2],[10,2,3],[19,2,4],[25,2,5],[11,3,0],[13,3,1],[14,3,2],[15,3,3],[16,3,4],[20,3,5],[21,4,0],[22,4,1],[29,4,2],[27,4,3],[30,4,4],[24,4,5],[35,5,0],[31,5,1],[32,5,2],[33,5,3],[18,5,4],[34,5,5]];
  function applyPreset() {
    var p = player();
    if (!p) return false;
    p.timeline = 5;
    p.coins = 1e15; p.alltimecoins = 1e15;
    p.diamonds = 100000; p.alltimediamonds = 100000;
    p.level = 5; p.maxlevel = 5;
    p.unlocked = p.unlocked || {};
    p.unlocked.locations = [1, 2, 3, 4, 5];
    p.unlocked.upgradeslots = [1, 1, 1];
    p.unlocked.prestige = true;
    p.visited = { locations: [1, 2, 3, 4, 5] };
    p.known = { locations: [1, 2, 3, 4, 5] };
    p.helpers = HELPER_ROSTER.map(function (h) { return [h[0], 25, 3, h[1], h[2]]; });
    p.helpersunlocked = HELPER_ROSTER.map(function (h) { return h[0]; });
    p.helperpositions = [];
    var pick = function () { return ['6', [['click', 100000], ['crit', 50], ['wow', 100], ['luck', 100], ['loot', 100]]]; };
    p.pickaxes = [pick(), pick()];
    p.equipped = p.equipped || {}; p.equipped.pick = 0;
    p.dualWieldDiscovered = true;
    p.fortunes = [
      ['super1', [['crit', 1500], ['income', 500], ['wow', 500], ['luck', 500], ['loot', 500], ['karma', 100000]]],
      ['flight', [['rockets', 80]]],
      ['diawow', [['wow', 8508]]],
      ['dialuck', [['luck', 8508]]],
      ['dialoot', [['loot', 8508]]]
    ];
    p.mbautoopen = true; p.mbautoequip = true; p.searchinstant = true;
    p.mbfound = true; p.mb = 0; p.mbnum = 0;
    p.done = p.done || {}; p.done.inventory = true; p.done.loctabs = true;
    p.found = p.found || {}; p.found.tmap = true; p.found.drawing = true; p.found.bp = true;
    p.new = { pickaxes: 0, fortunes: 0 };
    refreshGame();
    return true;
  }

  /* ---- UI: hidden circle + dev panel ---- */
  /* Circle lives INSIDE the settings overlay (created by dm2-sync.js), so
     it is only present while the Settings tab overlay is open. The outer
     div is a 56px invisible touch target; the visible dot is 16px. */
  var circle = document.createElement('div');
  circle.id = 'dm2-dev-circle';
  circle.title = '';
  circle.setAttribute('style', 'position:fixed;right:2px;bottom:2px;width:56px;height:56px;z-index:2147483002;cursor:default;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none;');
  var dot = document.createElement('div');
  dot.id = 'dm2-dev-dot';
  dot.setAttribute('style', 'position:absolute;right:10px;bottom:10px;width:16px;height:16px;border-radius:50%;background:rgba(255,233,168,.28);border:1px solid rgba(138,109,59,.35);pointer-events:none;');
  circle.appendChild(dot);
  var panel = document.createElement('div');
  panel.id = 'dm2-dev-panel';
  panel.setAttribute('style', 'display:none;position:fixed;right:10px;bottom:64px;width:270px;max-width:92vw;background:#fff9ce;color:#333;border:3px solid #8a6d3b;border-radius:12px;padding:14px 16px;z-index:2147483002;font-family:sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.5);');
  function field(label, id) {
    return '<label style="display:block;margin:7px 0;font-size:13px;font-weight:700">' + label +
      '<input id="' + id + '" type="number" step="any" style="display:block;width:100%;box-sizing:border-box;margin-top:2px;padding:7px;border:2px solid #8a6d3b;border-radius:7px;font-size:14px"></label>';
  }
  panel.innerHTML = '<div style="font-size:17px;font-weight:800">🛠️ Dev Test Preset</div>' +
    '<div id="dm2-dev-status" style="font-size:12px;margin:4px 0 8px;line-height:1.4"></div>' +
    field('Coins', 'dm2-dev-coins') + field('Diamonds', 'dm2-dev-diamonds') +
    field('Timeline', 'dm2-dev-timeline') + field('Super Fortune crit %', 'dm2-dev-crit') +
    field('Super Fortune income %', 'dm2-dev-income') + field('Pickaxe click stat', 'dm2-dev-click') +
    field('Helpers of each type', 'dm2-dev-helpers') +
    '<button id="dm2-dev-apply" style="margin-top:9px;padding:8px 16px;border-radius:8px;border:2px solid #8a6d3b;background:#ffe9a8;font-weight:800;cursor:pointer">Apply live</button> ' +
    '<button id="dm2-dev-reload" style="margin-top:9px;padding:8px 16px;border-radius:8px;border:2px solid #8a6d3b;background:#fff;font-weight:700;cursor:pointer">Exit (reload)</button>';
  function superStat(name) {
    var p = player(); if (!p) return null;
    for (var i = 0; i < p.fortunes.length; i++) if (p.fortunes[i][0] === 'super1') {
      var attrs = p.fortunes[i][1];
      for (var j = 0; j < attrs.length; j++) if (attrs[j][0] === name) return attrs[j];
      var entry = [name, 0]; attrs.push(entry); return entry;
    }
    return null;
  }
  function fillPanel() {
    var p = player(); if (!p) return;
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.value = v; };
    set('dm2-dev-coins', p.coins); set('dm2-dev-diamonds', p.diamonds);
    set('dm2-dev-timeline', p.timeline);
    var c = superStat('crit'), inc = superStat('income');
    set('dm2-dev-crit', c ? c[1] : 0); set('dm2-dev-income', inc ? inc[1] : 0);
    var click = 0, attrs = (p.pickaxes[p.equipped.pick] || [])[1] || [];
    attrs.forEach(function (a) { if (a[0] === 'click') click = a[1]; });
    set('dm2-dev-click', click);
    set('dm2-dev-helpers', p.helpers.length ? p.helpers[0][1] : 0);
    var st = document.getElementById('dm2-dev-status');
    if (st) st.textContent = 'Preset session only — real save is locked and ' +
      (savesUnchanged() ? 'verified unchanged.' : 'WARNING: changed!') +
      ' Nothing here can be saved or imported until you reload.';
  }
  function applyPanel() {
    if (!active) return;
    var p = player(); if (!p) return;
    var num = function (id) { var v = parseFloat(document.getElementById(id).value); return isFinite(v) ? v : null; };
    var v;
    if ((v = num('dm2-dev-coins')) !== null) p.coins = v;
    if ((v = num('dm2-dev-diamonds')) !== null) p.diamonds = v;
    if ((v = num('dm2-dev-timeline')) !== null) p.timeline = Math.max(1, Math.round(v));
    if ((v = num('dm2-dev-crit')) !== null) { var c = superStat('crit'); if (c) c[1] = v; }
    if ((v = num('dm2-dev-income')) !== null) { var inc = superStat('income'); if (inc) inc[1] = v; }
    if ((v = num('dm2-dev-click')) !== null) {
      p.pickaxes.forEach(function (pk) { pk[1].forEach(function (a) { if (a[0] === 'click') a[1] = v; }); });
    }
    if ((v = num('dm2-dev-helpers')) !== null) p.helpers.forEach(function (h) { h[1] = Math.max(0, Math.round(v)); });
    refreshGame(); fillPanel();
  }
  function activate() {
    if (active) return;
    if (!player()) return;
    lockSaves();
    if (!applyPreset()) return;
    active = true;
    dot.style.background = 'rgba(255,180,0,.85)';
    dot.style.borderColor = '#8a6d3b';
    fillPanel();
    panel.style.display = 'block';
  }
  function cancelHold() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    if (!active) dot.style.background = 'rgba(255,233,168,.28)';
  }
  var holding = false, suppressClickUntil = 0;
  function startHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (active || holding) return;
    holding = true;
    try { if (e && e.pointerId !== undefined && circle.setPointerCapture) circle.setPointerCapture(e.pointerId); } catch (err) {}
    holdStart = Date.now();
    var tick = function () {
      if (!holding) return;
      var pct = Math.min(100, (Date.now() - holdStart) / HOLD_MS * 100);
      dot.style.background = 'conic-gradient(rgba(255,180,0,.95) ' + pct + '%, rgba(255,233,168,.28) ' + pct + '%)';
      if (pct < 100) raf = requestAnimationFrame(tick);
    };
    tick();
    holdTimer = setTimeout(function () {
      holding = false; suppressClickUntil = Date.now() + 1000;
      cancelHold(); activate();
    }, HOLD_MS);
  }
  function endHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!holding) return;
    holding = false;
    if (!active) cancelHold();
  }
  circle.addEventListener('pointerdown', startHold);
  circle.addEventListener('touchstart', startHold, { passive: false });
  ['pointerup', 'pointercancel'].forEach(function (ev) { circle.addEventListener(ev, endHold); });
  ['touchend', 'touchcancel'].forEach(function (ev) { circle.addEventListener(ev, endHold, { passive: false }); });
  circle.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  circle.addEventListener('click', function () {
    if (!active || Date.now() < suppressClickUntil) return;
    fillPanel();
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  });
  function mount() {
    var host = document.getElementById('dm2-settings-overlay');
    if (!host) { setTimeout(mount, 200); return; }
    host.appendChild(circle);
    host.appendChild(panel);
    document.getElementById('dm2-dev-apply').addEventListener('click', applyPanel);
    document.getElementById('dm2-dev-reload').addEventListener('click', function () { location.reload(); });
    panel.querySelectorAll('input').forEach(function (el) {
      el.addEventListener('change', applyPanel);
    });
  }
  mount();
  window.__dm2DevPreset = { activate: activate, isActive: function () { return active; }, savesUnchanged: savesUnchanged };
})();
