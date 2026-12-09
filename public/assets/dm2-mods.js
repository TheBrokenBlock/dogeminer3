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
