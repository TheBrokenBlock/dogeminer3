#!/usr/bin/env node
/* Build the TRUE single-file Dogeminer 2: public/download/dogeminer2-local.html
   Run from the project root:  node tools/build-single-file.js
   (Run tools/build-file-mode.js first — this builds on play/file.html.)

   Everything the multi-file file:// mode spreads across sibling files is
   inlined into ONE .html that runs from file:// with NO sibling files:
   - the file-mode data map, EXTENDED to every asset the game can request
     (all music/sfx audiosprites in both formats, all images, fonts, JSON) —
     multi-file mode leaves the big audiosprites as sibling files and lets
     Howler fall back to HTML5 audio; here they are in the map, so the shim's
     XHR interception serves them to the WebAudio path instead;
   - the file shim, with its path matcher extended by a basename fallback
     (resource URLs in a lone file resolve against the file's own folder,
     which no longer mirrors the public/ layout);
   - a DOM-media patch: <img>/<audio>/<source> src assignments that point at
     (now missing) sibling files are swapped for blob URLs from the data map,
     and FontFace constructor sources are rewritten the same way (Pixi's
     webfont loader loads the DogeSans woff2 via FontFace — without this it
     404s next to a lone .html and the game's asset loader dies at 1/10);
   - the game bundle, with __DM2_META_URL__ pointed at a VIRTUAL chunk URL
     (<folder>/assets/doge-virtual-chunk.js) so the chunks' import.meta.url
     relative resolution keeps producing .../assets/... and .../play/...
     paths that the shim's suffix matcher recognises;
   - dm2-sync.js (remote accounts + auto-save) inlined.
   The bundle is wrapped in a function and invoked at the end of <body>,
   reproducing the original module/defer timing (DOM fully parsed). */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const OUT = path.join(PUBLIC, 'download', 'dogeminer2-local.html');

function mustReplace(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error('expected exactly 1 occurrence of ' + label + ', found ' + n);
  return s.split(from).join(to);
}
function inlineSafe(js, label) {
  if (js.includes('</script')) throw new Error(label + ' contains </script — cannot inline safely');
  return js;
}

/* ---------- 1. extended data map ---------- */
const MIME = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.json': 'application/json', '.webm': 'audio/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.fnt': 'text/xml', '.mp4': 'video/mp4' };
function include(rel) {
  const ext = path.extname(rel).toLowerCase();
  if (!MIME[ext]) return false;
  if (rel.startsWith('play/')) return true;
  if (rel.startsWith('assets/')) return true;
  return false;
}
function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name), rel = base ? base + '/' + name : name;
    if (fs.statSync(p).isDirectory()) walk(p, rel, out);
    else if (include(rel)) out[rel] = [MIME[path.extname(rel).toLowerCase()], fs.readFileSync(p).toString('base64')];
  }
  return out;
}
const data = walk(PUBLIC, '', {});
const dataJson = JSON.stringify(data);
console.log('single-file data map:', Object.keys(data).length, 'files,', (dataJson.length / 1048576).toFixed(1), 'MB as JSON');

/* ---------- 2. sources ---------- */
let html = fs.readFileSync(path.join(PUBLIC, 'play', 'file.html'), 'utf8');
let shim = fs.readFileSync(path.join(PUBLIC, 'assets', 'dm2-file-shim.js'), 'utf8');
let bundle = fs.readFileSync(path.join(PUBLIC, 'assets', 'play-file-bundle.js'), 'utf8');
const sync = fs.readFileSync(path.join(PUBLIC, 'dm2-sync.js'), 'utf8');

/* Shim: basename fallback in entryFor (single-file paths lose the layout). */
shim = mustReplace(shim,
  "    for (var i = 0; i < KEYS.length; i++) {\n      if (path.slice(-(KEYS[i].length + 1)) === '/' + KEYS[i]) return DATA[KEYS[i]];\n    }\n    return null;",
  "    for (var i = 0; i < KEYS.length; i++) {\n      if (path.slice(-(KEYS[i].length + 1)) === '/' + KEYS[i]) return DATA[KEYS[i]];\n    }\n    // single-file build: resource URLs resolve against the lone file's own\n    // folder, so fall back to a basename match (asset basenames are hashed\n    // and unique).\n    var base = path.split('/').pop();\n    for (var j = 0; j < KEYS.length; j++) { if (KEYS[j].split('/').pop() === base) return DATA[KEYS[j]]; }\n    return null;",
  'shim entryFor patch');

/* Bundle: virtual chunk URL so import.meta.url-style resolution keeps the
   .../assets/... and .../play/... shapes the shim matches on. */
bundle = mustReplace(bundle,
  'var __DM2_META_URL__=(document.currentScript&&document.currentScript.src)||location.href;',
  'var __DM2_META_URL__=location.href.replace(/[^\\/]*$/, "") + "assets/doge-virtual-chunk.js";',
  'bundle banner patch');

/* MOD (single-file only, requested by Cayden 2026-12-08): dual wielding.
   Vanilla Vm2 (the pickaxe pair-finder) only pairs a pickaxe with a twin of
   itself. From timeline 3 on, ANY spare pickaxe counts as the off-hand pick
   (equipped staff still excluded; the ascended staff already returns null
   above). The discovery flag + announcement popup live in modPatch below. */
bundle = mustReplace(bundle,
  'const o10 = t32.findIndex((e73, t33) => t33 !== n8 && e73 && String(e73[0]) === String(i8));',
  'const o10 = t32.findIndex((e73, t33) => t33 !== n8 && e73 && (String(e73[0]) === String(i8) || (e72?.timeline >= 3 && "staff" !== i8)));',
  'Vm2 timeline-3 dual wield patch');

/* MOD (single-file only): Mystery Box cooldown is a flat 3 minutes.
   Vanilla sets mb = Vf2 + 3e4*mbnum on every open (Vf2 = 12e5 = 20 min, plus
   30 s per box in the streak) and mb = Vf2 when the streak resets. mb is a
   millisecond countdown to the next box. 18e4 ms = 3 min. The 2X streak
   counter (mbnum) is untouched. A cooldown already in progress is clamped
   to 3 min by modPatch below. */
bundle = mustReplace(bundle,
  '$n3.mb = Vf2 + 3e4 * $n3.mbnum, $n3.mbnum > 10 && ($n3.mbnum = 0, $n3.mb = Vf2)',
  '$n3.mb = 18e4, $n3.mbnum > 10 && ($n3.mbnum = 0, $n3.mb = 18e4)',
  'mystery box 3-minute cooldown patch');
/* …and the same for a brand-new save's starting cooldown (default 9e5 = 15 min). */
bundle = mustReplace(bundle,
  'mb: 9e5, mbad: 0',
  'mb: 18e4, mbad: 0',
  'mystery box new-save cooldown patch');

/* DOM-media patch: swap sibling-file srcs on img/audio/source elements for
   blob URLs built from the data map (the files do not exist next to a lone
   .html). fetch/XHR are already covered by the shim. */
const mediaPatch = `
/* single-file build: DOM media src interception (see tools/build-single-file.js) */
(function () {
  if (location.protocol !== 'file:') return;
  var DATA = window.__DM2_FILE_DATA__ || {};
  var KEYS = Object.keys(DATA);
  var cache = {};
  function b64ToBytes(b64) { var bin = atob(b64), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function entryFor(urlStr) {
    var path; try { path = decodeURIComponent(new URL(urlStr, location.href).pathname); } catch (e) { return null; }
    for (var i = 0; i < KEYS.length; i++) { if (path.slice(-(KEYS[i].length + 1)) === '/' + KEYS[i]) return DATA[KEYS[i]]; }
    var base = path.split('/').pop();
    for (var j = 0; j < KEYS.length; j++) { if (KEYS[j].split('/').pop() === base) return DATA[KEYS[j]]; }
    return null;
  }
  function swap(value) {
    if (typeof value !== 'string' || !value || value.indexOf('data:') === 0 || value.indexOf('blob:') === 0 || /^https?:/i.test(value)) return value;
    var abs; try { abs = new URL(value, location.href); } catch (e) { return value; }
    if (abs.protocol !== 'file:') return value;
    var entry = entryFor(value);
    if (!entry) return value;
    if (!cache[entry[1]]) cache[entry[1]] = URL.createObjectURL(new Blob([b64ToBytes(entry[1])], { type: entry[0] }));
    return cache[entry[1]];
  }
  [window.HTMLImageElement, window.HTMLAudioElement, window.HTMLVideoElement, window.HTMLSourceElement].forEach(function (Ctor) {
    if (!Ctor) return;
    var proto = Ctor.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'src');
    if (desc && desc.set) Object.defineProperty(proto, 'src', { configurable: true, enumerable: desc.enumerable, get: desc.get, set: function (v) { desc.set.call(this, swap(v)); } });
    var origSet = proto.setAttribute;
    if (origSet) proto.setAttribute = function (name, value) { if (String(name).toLowerCase() === 'src') value = swap(value); return origSet.call(this, name, value); };
  });
  /* FontFace loads bypass fetch/XHR AND the DOM src patch: Pixi's webfont
     loader does new FontFace(family, "url('<file>/assets/<font>.woff2')") and
     awaits load() — for a lone .html that file does not exist, load() rejects,
     and the game's asset loader dies on the loading screen. Rewrite any
     url(...) in the FontFace source through the same swap() so the font is
     served from the data map as a blob URL. */
  if (window.FontFace) {
    var OrigFontFace = window.FontFace;
    var PatchedFontFace = function (family, source, descriptors) {
      if (typeof source === 'string') {
        source = source.replace(/url\\(\\s*(['\"]?)([^)'\"]+)\\1\\s*\\)/g, function (m, q, u) { return 'url(' + q + swap(u) + q + ')'; });
      }
      return new OrigFontFace(family, source, descriptors);
    };
    PatchedFontFace.prototype = OrigFontFace.prototype;
    window.FontFace = PatchedFontFace;
  }
})();
`;

/* MOD patch (single-file only, pairs with the bundle patches above):
   - clamps any in-progress Mystery Box cooldown to the new 3-minute cap;
   - the moment the player reaches timeline 3, sets dualWieldDiscovered and
     shows a one-time popup announcing the unlock (the actual any-spare-pick
     mechanic is the Vm2 bundle patch). Polls the live player object the
     game itself exposes as dogeminer.player. */
const modPatch = `
/* single-file build mods: timeline-3 dual-wield unlock + mystery box cap */
(function () {
  if (location.protocol !== 'file:') return;
  var announced = false;
  function showPopup() {
    var wrap = document.createElement('div');
    wrap.setAttribute('style', 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:sans-serif;');
    var card = document.createElement('div');
    card.setAttribute('style', 'background:#fff9ce;color:#333;border:3px solid #8a6d3b;border-radius:14px;max-width:430px;padding:22px 26px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);');
    card.innerHTML = '<div style="font-size:22px;font-weight:800;margin-bottom:8px">⚔️ Dual Wielding Unlocked!</div>' +
      '<div style="font-size:15px;line-height:1.45">You reached <b>Timeline 3</b> — dual wielding is now unlocked for good.<br><br>' +
      'From now on, <b>any spare pickaxe</b> in your inventory works in your off-hand. It no longer has to be a twin of the one you are holding — just equip a pickaxe and keep any other one in your inventory.</div>';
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
`;

/* ---------- 3. assemble ---------- */
/* FIRST drop references to sibling files that cannot work in a lone file
   (favicons, manifest, bg preload) and fix self-links. This line filter must
   run BEFORE any script inlining: the inlined data map is one giant line
   whose JSON legitimately contains strings like "bg1.jpg". */
html = html.split('\n').filter(l =>
  !l.includes('rel="apple-touch-icon"') && !l.includes('rel="icon"') && !l.includes('rel="shortcut icon"') &&
  !l.includes('rel="mask-icon"') && !l.includes('rel="manifest"') && !l.includes('bg1.jpg')
).join('\n');
html = html.split('href="file.html').join('href="dogeminer2-local.html');
html = html.split('href="../index.html"').join('href="https://dogeminer2-dm6l.onrender.com/"');

html = mustReplace(html, '<script src="../assets/dm2-file-data.js"></script>',
  '<script>window.__DM2_FILE_DATA__=' + dataJson + ';</script>', 'data script tag');
html = mustReplace(html, '<script src="../assets/dm2-file-shim.js"></script>',
  '<script>\n' + inlineSafe(shim, 'shim') + '\n</script>\n<script>\n' + mediaPatch + '\n</script>\n<script>\n' + modPatch + '\n</script>', 'shim script tag');
html = mustReplace(html, '<script defer src="../assets/play-file-bundle.js"></script>',
  '<script>window.__DM2_RUN_BUNDLE__=function(){\n' + inlineSafe(bundle, 'bundle') + '\n};</script>', 'bundle script tag');
html = mustReplace(html, '<script src="../dm2-sync.js"></script>',
  '<script>\n' + inlineSafe(sync, 'dm2-sync') + '\n</script>\n<script>if (window.__DM2_RUN_BUNDLE__) window.__DM2_RUN_BUNDLE__();</script>', 'dm2-sync script tag');

/* Loader spinner <object>: serve the SVG as a data URI. */
const svgName = fs.readdirSync(path.join(PUBLIC, 'assets')).find(f => /^dogeloader-.*\.svg$/.test(f));
const svgData = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(PUBLIC, 'assets', svgName)).toString('base64');
html = mustReplace(html, 'data="../assets/' + svgName + '"', 'data="' + svgData + '"', 'loader svg');

html = html.replace('<!doctype html>', '<!doctype html>\n<!-- GENERATED by tools/build-single-file.js — the ENTIRE Dogeminer 2 game in one file. Do not edit by hand. -->');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
const mb = fs.statSync(OUT).size / 1048576;
console.log('wrote', OUT);
console.log('single-file size:', mb.toFixed(1), 'MB');
if (mb > 95) console.log('WARNING: over ~95 MB — GitHub rejects files over 100 MB.');
