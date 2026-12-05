#!/usr/bin/env python3
"""Offline-ify the mirrored HTML/JS and inject the account section below the game.
Idempotent: safe to re-run. See README for the rationale per rewrite."""
import os, re
ROOT = os.path.expanduser("~/workspace/dogeminer2-selfhost/public")

SECTION = """
<!-- ===== Dogeminer 2 self-host account section (added) — below the game, scroll down ===== -->
<section id="dm2-account" style="max-width:760px;margin:48px auto;padding:20px;border:2px solid #8a6d3b;border-radius:12px;background:#fff9ce;color:#333;font-family:sans-serif">
  <h2 style="margin-top:0">Dogeminer 2 — Account &amp; Cloud Save (optional)</h2>
  <p>Signing in is <strong>not</strong> required. The game plays and saves in this browser either way.
     Sign in only if you want a cloud copy of your save. If you sign in after making progress and your
     local save differs from the cloud save, you will be asked which one to keep — nothing is overwritten automatically.</p>
  <p id="dm2-status">Checking sign-in status…</p>
  <div id="dm2-signedout">
    <input id="dm2-user" type="text" placeholder="Username" autocomplete="username" style="padding:8px;margin:2px">
    <input id="dm2-pass" type="password" placeholder="Password (6+ chars)" autocomplete="current-password" style="padding:8px;margin:2px">
    <button id="dm2-login-btn" style="padding:8px 14px;margin:2px">Sign in</button>
    <button id="dm2-signup-btn" style="padding:8px 14px;margin:2px">Create account</button>
  </div>
  <div id="dm2-signedin" style="display:none">
    <p>Signed in as <strong id="dm2-username"></strong>
      <button id="dm2-sync-btn" style="padding:6px 12px;margin:2px">Check save sync</button>
      <button id="dm2-logout-btn" style="padding:6px 12px;margin:2px">Sign out</button></p>
  </div>
  <div id="dm2-conflict" style="display:none;border:2px solid #b00;padding:12px;border-radius:8px;background:#fff">
    <p><strong>Save conflict:</strong> this browser's save and your cloud save are different. Which do you want to keep?</p>
    <button id="dm2-keep-local" style="padding:8px 14px;margin:2px">Keep my current (local) save — overwrite cloud</button>
    <button id="dm2-keep-cloud" style="padding:8px 14px;margin:2px">Keep the cloud save — overwrite local &amp; reload</button>
  </div>
  <div id="dm2-loadcloud" style="display:none">
    <button id="dm2-loadcloud-btn" style="padding:8px 14px">Load my cloud save into this browser</button>
  </div>
  <div id="dm2-uploadlocal" style="display:none">
    <button id="dm2-uploadlocal-btn" style="padding:8px 14px">Upload my local save to the cloud</button>
  </div>
  <!-- hidden helpers reused by the two offer buttons -->
  <button id="dm2-keep-local-dummy" style="display:none"></button>
</section>
<script src="/dm2-sync.js"></script>
<!-- ===== end self-host account section ===== -->
</body>"""

def process_html(path):
    t = open(path, encoding='utf-8', errors='ignore').read()
    orig = t
    # 1. Origin-domain asset/page URLs -> local root paths (icons, og-image, canonical, preloads)
    t = t.replace('https://play.dogeminer3.com/', '/')
    t = t.replace('https://play.dogeminer3.com', '')
    # /discord was a redirect on their domain -> point at the real community invite found in the game bundle
    t = t.replace('href="/discord"', 'href="https://discord.gg/dogeminer"')
    # 2. Remove Google sign-in meta (original Google Drive cloud save is replaced by dm2-sync)
    t = re.sub(r'<meta name="google-signin-[^>]*>\s*', '', t)
    t = re.sub(r'<meta name="google-signin-[^>]*/?>\s*', '', t)
    # 3. Force the game's own "unblocked host" mode (its code then skips GA/AdSense/Google sign-in entirely)
    t = t.replace("['play.dogeminer3.com'].indexOf(hostname) > -1", "['play.dogeminer3.com', hostname].indexOf(hostname) > -1")
    t = t.replace("['play.dogeminer3.com'].indexOf(window.location.hostname.toLowerCase()) > -1", "['play.dogeminer3.com', window.location.hostname.toLowerCase()].indexOf(window.location.hostname.toLowerCase()) > -1")
    t = t.replace("window.__dogeGeo=\"ROW\"", "window.__dogeGeo=\"ROW\"")  # unchanged, kept for clarity
    # 4. Inject account section below the game (before </body>), once
    if 'id="dm2-account"' not in t and '</body>' in t:
        t = t.replace('</body>', SECTION, 1)
    if t != orig:
        open(path, 'w', encoding='utf-8').write(t)
        print('rewrote', path)

for p in ['index.html', 'play/index.html', 'privacy/index.html']:
    fp = os.path.join(ROOT, p)
    if os.path.exists(fp): process_html(fp)

# 5. Landing blog feed -> local stub (game treats a failed feed as "no news")
main_js = os.path.join(ROOT, 'assets', 'main-DA5qZkXd.js')
t = open(main_js).read()
t2 = t.replace('https://blog.dogeminer2.com/feed.xml', '/feed.xml')
if t2 != t: open(main_js, 'w').write(t2); print('rewrote feed url in main js')

# 6. Patreon chunk: its fallback backend on dogeminer2.com -> local stub endpoint
for fn in os.listdir(os.path.join(ROOT, 'assets')):
    if fn.startswith('patreon-') and fn.endswith('.js'):
        fp = os.path.join(ROOT, 'assets', fn)
        t = open(fp).read(); t2 = t.replace('https://dogeminer2.com/api/patreon', '/api/patreon')
        if t2 != t: open(fp, 'w').write(t2); print('rewrote patreon api in', fn)

# Local empty RSS stub
open(os.path.join(ROOT, 'feed.xml'), 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Dogeminer 2 (offline)</title><link>/</link><description>Offline self-host: no news feed.</description></channel></rss>\n')
print('feed.xml stub written')
