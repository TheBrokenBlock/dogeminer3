# Dogeminer 2 — Self-Host

A complete, offline-capable mirror of Dogeminer 2 (game version **2.16.0**, per
`public/play/version.json`), mirrored from the official second address
**play.dogeminer3.com** (dogeminer2.com itself returns a Cloudflare bot
challenge — 403 `Cf-Mitigated: challenge` — to automated clients).
Reworked so it runs with **no dependency on either origin domain**, sign-in is
**optional**, and cloud saves are handled by a small self-hosted
username/password system instead of the original Google Drive sign-in.

> This is the developer's game (by rkn). This project is a personal self-host
> mirror; all game code/assets belong to their respective owners.

## Run locally (zero dependencies)

```bash
node server.js          # Node >= 18, built-ins only
# open http://localhost:8080        (landing)
# open http://localhost:8080/play/ (the game)
```

## Play straight from disk — no server (file://)

Open **`public/play/file.html`** in your browser (double-click it, or drag it
into a browser window). That page is a generated file:// variant of the game
(see "How file:// mode works" below): the whole game — graphics, music/sfx,
saves, the account section — runs from the local files with no server and no
internet. The regular `public/play/index.html` will *not* work from disk
(browsers block ES-module scripts from `file://`); use `file.html`.

Notes:

- Your progress lives in the browser's `file://` storage, which is a
  *different* store from the `http://localhost` / hosted one. Use the
  **Export / Import** buttons in the account section to move a save between
  them (or between browsers/computers).
- Anything that works from disk also works when hosted, but not vice versa —
  server mode keeps using the original module build, untouched.

## Structure

```
public/                 Static site root (= EdgeOne output directory)
  index.html            Landing (account section injected at the bottom)
  play/index.html       The game, server mode (account section below the game window)
  play/file.html        The game, file:// mode (GENERATED from play/index.html)
  privacy/index.html
  assets/               Hashed JS/CSS/audio/font bundles (Vite output, preserved)
  assets/play-file-bundle.js   All game JS chunks bundled into ONE classic script (file://)
  assets/dm2-file-shim.js      fetch/XHR shim that serves local resources in file:// mode
  assets/dm2-file-data.js      Base64 of the resources the game fetches (sprites, fonts…)
  play/img/...          Backgrounds incl. seasonal (easter/halloween/xmas/winter/titan/moon/jupiter)
  play/img/sprites/     Sprite atlases (.webp + .webp.json) incl. xmas/easter/halloween
  play/dogesans-numbers.fnt + dogesans-numbers_0.png   Bitmap font for in-game numbers
  manifest.json, icons, feed.xml (local stub), dm2-sync.js (account/save-sync client)
save-editor.html        Standalone save editor (project root — open it from disk)
server.js               Local server: static + API (same contract as EdgeOne functions)
api-core.js             Local auth core (scrypt passwords, sessions, file JSON DB)
node-functions/api/     EdgeOne Node Functions (onRequest handlers, ESM)
  auth/signup.js  auth/login.js  auth/logout.js  auth/me.js  save.js  patreon.js (stub)  _lib.js
edgeone.json            EdgeOne Pages config (outputDirectory: public)
tools/mirror.py, mirror2.py, offlineify.py   The mirroring / rewriting scripts used
tools/build-file-mode.js   Regenerates the file:// artifacts (bundle, data, file.html)
mirror-log.json         Every URL tried, status and bytes
data/db.json            Local user DB (created at runtime; NOT in the zip)
```

## How file:// mode works

Browsers block three things the game relies on from `file://`: ES-module
scripts, `fetch()`/XHR to local files, and (in Chrome) `file://` stylesheets
and fonts. `tools/build-file-mode.js` builds around all of them without
touching server mode:

- **One classic script:** the game's whole module graph (entry chunk + Pixi +
  vendor + every dynamic import, including the dev-panel `category-*.js`
  chunks) is bundled with esbuild into `assets/play-file-bundle.js`
  (format=iife). Two patches are applied to temporary copies only:
  `import.meta.url` → the bundle's own URL (asset URLs keep resolving to
  `assets/`), and Pixi's texture loader `preferWorkers` → off (its blob-URL
  worker can't fetch `file://` images; the direct fetch→`createImageBitmap`
  path is used instead). In `file.html` the bundle loads with `defer`, so it
  executes after parsing — the same timing the module script had.
- **Asset shim:** `dm2-file-shim.js` (active only under `file:`) answers the
  game's `fetch()`/XHR calls from `dm2-file-data.js`, which inlines the
  resources the game fetches at runtime: sprite atlases + textures, background
  images, the numbers bitmap font (+ its page texture), the DogeSans webfont,
  `version.json`, and the drill audio (which the game decodes via XHR +
  WebAudio). The big music/sfx audiosprites are *not* inlined: Howler's XHR
  fails on `file://` and Howler then automatically falls back to HTML5
  `<audio>`, which can play `file://` media — so audio still works.
- **Page fixes in `file.html`:** the play stylesheet is inlined and DogeSans
  is embedded as a `data:` URL (Chrome CORS-blocks both from `file://`), all
  paths are relative, the analytics beacon is disabled, and the loading
  spinner's SVG hook is null-guarded (an `<object>` SVG document is
  cross-origin from `file://`).
- Rebuild after editing `play/index.html` or the game chunks:
  `node tools/build-file-mode.js` (needs esbuild: `npm i -g esbuild` or it
  falls back to `npx esbuild`).

## Save export / import

The account section on the play page (both modes) has **Export save to a
file** / **Import save from a file** — but the transfer block is *hidden*
until you click the **doge logo at the bottom of the account section 10
times** (another 10 clicks hides it again; once unlocked it stays unlocked
in that browser). The logo is an inline `data:`-URI image (the game's own
icon artwork), so it always renders — no file path can break it:

- Export downloads a JSON file (`dogeminer2-save-YYYYMMDD-HHmmss.json`)
  containing all current local save keys plus metadata
  (`{app, kind: "dm2-save-export", version, exportedAt, keys}`).
- Import accepts such a file, validates it, asks for confirmation (it
  *replaces* this browser's local save; the account/cloud save is not
  touched), applies it and reloads the game.
- This is the bridge between the `file://` save store, the hosted one, and
  other browsers — and a good backup habit in general.

## Save editor (standalone)

**`save-editor.html`** (project root, next to this README) is a private,
fully self-contained tool — open it from disk; it makes no external requests.

- Open an export file (above) and pick a save key, or paste a raw
  `dogeminer2020` save string (e.g. from the game's own `.DOGE` download).
- It decompresses the save to editable JSON (the game stores saves as
  `LZString.compressToBase64(JSON)`; the editor vendors LZString 1.5.0,
  verified byte-identical to the implementation inside the game's bundles),
  pretty-prints it, and validates JSON live as you type.
- **Download new export file** re-compresses with the game's exact format and
  produces a file the play page's Import accepts; other keys from the opened
  export are carried over untouched. There's also a *Copy compressed string*
  button.
- ⚠ Invalid edits can corrupt a save. Keep an untouched backup export before
  importing an edited one.

## Deploy to EdgeOne yourself (not done for you)

1. Create an EdgeOne Pages project (direct-upload type) for this folder, or use
   the CLI: `npm i -g edgeone && edgeone login && edgeone pages deploy . -n dogeminer2-selfhost`
   (build output = `public`, functions are picked up from `node-functions/`).
2. **Storage on EdgeOne:** the functions store the whole user DB through the
   adapter in `node-functions/api/_lib.js`. By default it falls back to a
   `/tmp` file, which is **ephemeral** — fine for a smoke test, accounts/saves
   can vanish on cold start. For durable storage, EITHER:
   (a) **EdgeOne KV (recommended):** in the console create a KV namespace, then
       in the project go to KV Storage > Bind Namespace and set the variable
       name to exactly `dm2_kv`. No env vars needed — `_lib.js` detects the
       binding and stores the DB under key `dm2_db`. OR
   (b) set env vars `DM2_KV_REST_URL` / `DM2_KV_REST_TOKEN` pointing at any
       REST KV store (GET/PUT of one JSON document at `$DM2_KV_REST_URL/dm2-db`).
3. No other secrets/OAuth are needed.

## Auth + cloud save — how it works

- API (identical locally and on EdgeOne):
  `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`,
  `GET /api/auth/me`, `GET /api/save`, `PUT /api/save` (body `{keys, updatedAt}`).
- Passwords: `crypto.scrypt` with per-user random salt. Session: random token
  in an `httpOnly` cookie (`dm2sess`, 30 days).
- **Playing never requires sign-in.** The account section lives in two
  places (it is one DOM node that *moves* — never a copy): its home is
  *below* the game window on `/play/` (scroll down), and while the game's
  own **Settings tab** is open it is presented in a panel over the game.
  The Settings tab is rendered inside the game canvas (Pixi), so there is
  no DOM to inject into; `dm2-sync.js` instead watches the game's tab state
  (`dogeminer.tabs.getCurrentTab()` — Settings is tab 99) and moves the
  section into a DOM overlay while Settings is active, moving it back when
  another tab is chosen or the panel is closed (✕ / backdrop click). If
  the game API is unavailable, the section simply stays below the game —
  that is the fallback, and everything works from either location.
- **Save keys found in the game bundles** (`assets/play-*.js`, `assets/main-*.js`,
  `assets/download-save-*.js`):
  - `dogeminer2020` — current full-game save (LZString-compressed JSON string)
  - `dogeminer2017` — legacy key (read as fallback)
  - `dogeminer_demo2020`, `dogeminer_demo_full2020` — demo slots
  - `dm2SteamSaveSlot` — slot selector (Steam builds)
  - (Original cloud files were Google Drive appData: `dogeminer_save.dat`,
    `dogeminer_settings.dat` — replaced by this system.)
  `public/dm2-sync.js` syncs those keys verbatim.
- **Conflict rule:** after sign-in, if a local save and a *different* cloud save
  both exist, the UI shows two explicit choices — *Keep my current (local)
  save — overwrite cloud* / *Keep the cloud save — overwrite local & reload*.
  Nothing is ever auto-overwritten. Only-cloud → offer load; only-local → offer upload.
- **File:// mode accounts:** with no server, the same UI runs on a local
  backend in `dm2-sync.js`. Accounts live in the browser's localStorage
  (`dm2_local_accounts_v1`). Passwords are never stored in any form — only a
  PBKDF2-HMAC-SHA256 verifier (250k iterations, per-user salt). The account's
  save is stored **AES-GCM-encrypted** (WebCrypto), keyed by a key derived
  from the password; the verifier and the encryption key come from different
  halves of the derived bits, so the stored verifier can't decrypt anything.
  The session persists in localStorage until sign-out, but the key itself is
  never stored — after a page reload the account is *locked* and asks for the
  password again (the "Unlock save sync" row) before any save can be read or
  written. These accounts exist only in that browser's `file://` store; they
  are separate from server accounts.

## Offline-ification — what was changed

- All `https://play.dogeminer3.com/...` asset/page/icon/canonical URLs in the
  HTML → local root-relative paths. `/discord` (a redirect on their domain) →
  the real invite `https://discord.gg/dogeminer` found in the game bundle.
- Google sign-in `<meta>` tags removed.
- Both HTML entry points now force the game's own built-in **"unblocked host"
  mode** (`window.dogeIsUnblocked = true` for any host): the game's own code
  then skips Google Analytics, AdSense/ad breaks, Funding Choices and Google
  sign-in entirely. The game also disables its Google Drive cloud saves itself
  on non-official hosts.
- Landing blog feed `https://blog.dogeminer2.com/feed.xml` → local `/feed.xml`
  (empty RSS stub; the game/landing treats a missing feed as "no news").
- Patreon chunk's fallback backend `https://dogeminer2.com/api/patreon` →
  local `/api/patreon` stub (returns `{error:"patreon_unavailable_offline"}`;
  Patreon login/bonuses therefore don't work offline — everything else does).

### Remaining origin-domain references (all justified, none are game dependencies)

- `blog.dogeminer2.com` — outbound *links* to the dev blog, and a base-URL
  string in the bundle used only to build those links.
- `dogeminer2.com` (3 strings in the play bundle) — a console-logo message and
  two user-facing dialog texts telling players save-download only works on the
  original site; plus hostname-comparison strings (`dogeminer2.com`,
  `test.dogeminer2.com`) used for environment detection. No fetches.
- `dogeminer.se` — outbound link to Dogeminer 1 and its CTA page.
- Outbound community/store links left as-is: Steam, Patreon, Discord, Reddit,
  Twitter/X, YouTube.
- Google/Cloudflare script URLs still exist as *strings* inside the gated
  code paths described above; with unblocked mode forced they are never loaded.
  Cloudflare Web Analytics is additionally hard-skipped on localhost, but on a
  public EdgeOne domain it may load with the site's own beacon token — delete
  that `<script>` block in the HTML files if you want it gone.

## Mirror summary

- Source: `https://play.dogeminer3.com/` — pages `/`, `/play/`, `/privacy/`,
  `manifest.json`, `sitemap.xml`, `robots.txt`, all icons.
- 4 crawl/extraction passes (HTML/CSS refs → bundle string extraction →
  sprite-atlas `meta.image` targets → `new URL(...)` bundle assets).
  Log: 492 URLs tried, 131 returned 200 in the logged passes, plus targeted
  fetches (8 sprite `.webp` atlases, `safari-pinned-tab.svg`).
- **Final: 161 files, ~67 MB in `public/`** (141 files / ~52 MB as originally
  mirrored; +14 dev-panel category chunks found by bundle audit, +2 bitmap-font
  files — `play/dogesans-numbers.fnt` and its page texture
  `play/dogesans-numbers_0.png` — found by watching a real browser session's
  failed requests, +4 file:// mode artifacts). Every asset referenced by the
  bundles via `new URL(...)` (all mp3/webm audio incl. xmas sprites, font)
  verified present; every local `src`/`href` in the 3 HTML pages and every
  CSS `url()` verified to resolve (one inert exception: a
  `<%= htmlWebpackPlugin... %>` placeholder inside an HTML comment on the landing).
- Genuine upstream 404s (documented, not mirror bugs): legacy `/snd/*.mp3|webm`
  filenames (the current build serves audio as hashed `/assets/*` files, which
  are all mirrored), `/play/updates.json` and `/updates.json` (the game
  fetches `updates.json` optionally and handles its absence), root
  `/version.json` (exists at `/play/version.json`).

## Verified tests

Server mode:

- curl: 200 for `/`, `/play/`, `/privacy/`, main JS/CSS, a background jpg, a
  sprite webp, mp3 + webm audio, woff2 font, manifest, dm2-sync.js, feed.xml —
  re-run after the rework, including the new file:// artifacts.
- Auth flow: signup → `me` → save PUT → logout (save GET then 401) →
  wrong-password login 401 → login → save GET returned the identical data.
- Browser (headless Chromium 158): `/play/` boots the game from the original
  module chunks; account signup + save upload through the real UI/API pass.

File:// mode (headless Chromium 158, real `file://` page loads, no flags):

- `play/file.html` boots the game end-to-end: all assets load (10/10),
  title → intro → mining screen renders with correct textures and fonts,
  zero JS exceptions. Mining verified through the game's own logic
  (`dogeminer.rock.mineRock()` → coins/clicks increment, `game.started`
  flips) and the game writes its `dogeminer2020` save to localStorage.
  (Synthetic mouse clicks at estimated coordinates were unreliable at
  hitting the rock's swing hit-area in the software-rendered test browser —
  clicks demonstrably work elsewhere in the UI: tabs switch, dialogs open —
  so gameplay was verified through the game's API surface instead.)
- Accounts E2E through the real UI: signup → store save → reload → locked →
  wrong-password unlock rejected → unlock → conflict offered with *neither*
  side modified → keep-account restores the save (verified with a real game
  save: coins intact after a full reload + game load cycle) → export →
  import (replaces local save) → logout → wrong/correct password login.
  At-rest audit: localStorage contains only salt + PBKDF2 verifier +
  AES-GCM ciphertext — no password, no plaintext save.
- Save editor: 9/9 checks — zero external requests; paste-decompress,
  edit → download produces an import-format file with the edit applied and
  other keys untouched; invalid JSON is flagged and blocks download.
- LZString: the editor's vendored copy was cross-tested against the LZString
  extracted from the game's own bundle — byte-identical output for
  Base64/UTF16/URI-safe variants, cross-decompressing both ways.

## Known limitations

- Not deployed to EdgeOne (per your instruction) — config and functions are
  ready; the storage caveat above applies.
- File:// mode is verified in Chromium; other browsers weren't tested here.
  Firefox generally handles `file://` subresources more permissively, Safari
  is the strictest — if a browser blocks something, server mode is the
  fallback. In file mode the console shows a few harmless failed requests:
  the original module files get preloaded by the game's lazy-loader helper
  (they're already inlined in the bundle; the failures are ignored), and the
  game's external `dogeminer.se` CTA iframe needs internet.
- In file mode, music/sfx rely on Howler's automatic HTML5-audio fallback
  (see above); in the muted software-rendered test browser an "HTML5 Audio
  pool exhausted" warning could appear — on a real machine with sound this
  is the game's normal code path for file playback.
- Browser storage differs per origin: saves/accounts under `file://`,
  `http://localhost` and your hosted domain are three separate stores. Use
  Export/Import to move saves between them.
- Patreon bonuses/login and the original Google Drive cloud saves do not work
  in the self-host (by design — replaced by the local account system).
- Anything that exists *only* on dogeminer2.com and differs from the
  play.dogeminer3.com build could not be compared — that domain bot-challenges
  automated access. The mirrored build reports version 2.16.0.
- Seasonal content found in the bundles (xmas/easter/halloween backgrounds and
  sprite atlases, winter/moon/jupiter/titan backgrounds) is included; events
  are triggered by the game's own date logic.

## Deploy the origin on Render (for the EdgeOne proxy setup)

1. Push this folder to a GitHub repo (private is fine).
2. In Render: **New + → Blueprint**, select the repo — `render.yaml` in this
   folder configures everything (free web service, `node server.js`).
   (Or: New Web Service → connect the repo → it reads the start command from
   package.json automatically.)
3. When it's live you'll get a URL like `https://dogeminer2.onrender.com`.
   Test it directly first — the game should load and play.
4. On the EdgeOne proxy project, set the environment variable
   `ORIGIN_URL` to that Render URL (no trailing slash) and redeploy.
   At school, use the EdgeOne URL.

Notes: Render's free tier sleeps after ~15 min idle (first visit takes ~a
minute to wake), and its filesystem is ephemeral — accounts/cloud saves
stored on the origin reset when the service restarts. The game still plays
fine signed-out, and progress also lives in the browser's local storage.
