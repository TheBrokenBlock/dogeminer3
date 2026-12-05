#!/usr/bin/env python3
import os, re, sys, json, urllib.request, urllib.parse, concurrent.futures, time
BASE="https://play.dogeminer3.com"
ROOT=os.path.expanduser("~/workspace/dogeminer2-selfhost/public")
LOG=os.path.expanduser("~/workspace/dogeminer2-selfhost/mirror-log.json")
UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
os.makedirs(ROOT,exist_ok=True)
seen={}  # path -> dict
queue=[]
def add(p):
    if not p: return
    p=p.strip().strip('"\'')
    if p.startswith('data:') or p.startswith('blob:') or p.startswith('mailto:') or p.startswith('#'): return
    # normalize to site path
    if p.startswith('https://play.dogeminer3.com'): p=p[len('https://play.dogeminer3.com'):]
    elif p.startswith('https://dogeminer2.com'): p=p[len('https://dogeminer2.com'):]
    elif p.startswith('http://') or p.startswith('https://'): return
    if p.startswith('./'): 
        # relative to root for landing, but /play assets also ./assets - handle by caller? simplify: treat as root relative if file at root; queue both variants handled in parse with base dir
        pass
    queue.append(p)

def local_path(urlpath):
    p=urllib.parse.unquote(urllib.parse.urlparse(urlpath).path)
    if p.endswith('/'): p+='index.html'
    if p=='/' or p=='': p='/index.html'
    return os.path.join(ROOT, p.lstrip('/'))

def fetch(path_with_base):
    # path_with_base is absolute site path starting /
    path=path_with_base
    if path in seen: return None
    url=BASE+path
    try:
        req=urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=30) as r:
            data=r.read(); status=r.status; ctype=r.headers.get('Content-Type','')
        lp=local_path(path)
        os.makedirs(os.path.dirname(lp), exist_ok=True)
        with open(lp,'wb') as f: f.write(data)
        seen[path]={'url':url,'status':status,'bytes':len(data),'ctype':ctype}
        return data, ctype, path
    except Exception as e:
        seen[path]={'url':url,'status':str(e),'bytes':0}
        return None

# seeds
seeds=['/','/play/','/privacy/','/manifest.json','/sitemap.xml','/robots.txt','/og-image.jpg','/favicon.ico',
'/icon-72x72.png','/icon-96x96.png','/icon-128x128.png','/icon-144x128.png','/icon-144x144.png','/icon-152x152.png','/icon-192x192.png','/icon-384x384.png','/icon-512x512.png']
# fix typo list
seeds=[s for s in seeds if s!='/icon-144x128.png']

EXT_RE=re.compile(r'(?:\./|/)?assets/[A-Za-z0-9._\-/]+?\.(?:js|css|png|webp|jpg|jpeg|svg|gif|mp3|ogg|wav|woff2?|ttf|json|ico)', re.I)
GENERIC_RE=re.compile(r'[A-Za-z0-9._\-/]+\.(?:png|webp|jpg|jpeg|svg|gif|mp3|ogg|wav|woff2?|json)', re.I)

passes=0
pending=list(seeds)
while pending and passes<8:
    passes+=1
    cur=list(dict.fromkeys(pending)); pending=[]
    results=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        for res in ex.map(fetch, cur):
            if res: results.append(res)
    newfound=set()
    for data,ctype,path in results:
        base_dir='/'+'/'.join(path.strip('/').split('/')[:-1])+'/' if '/' in path.strip('/') else '/'
        if path.endswith('/') or path.endswith('.html'): base_dir=path if path.endswith('/') else '/'+'/'.join(path.strip('/').split('/')[:-1])+'/'
        try: text=data.decode('utf-8',errors='ignore')
        except: continue
        # src/href
        for m in re.findall(r'(?:src|href)\s*=\s*["\']([^"\']+)["\']', text, re.I):
            if m.startswith('http') and 'dogeminer' not in m: continue
            abs_p=urllib.parse.urljoin(base_dir, m)
            if abs_p.startswith('/'): newfound.add(urllib.parse.urlparse(abs_p).path)
        # css url()
        for m in re.findall(r'url\(([^)]+)\)', text):
            m=m.strip('"\' ')
            if m.startswith('data:'): continue
            abs_p=urllib.parse.urljoin(base_dir, m)
            if abs_p.startswith('/'): newfound.add(urllib.parse.urlparse(abs_p).path)
        # assets/ strings anywhere (JS bundles)
        for m in EXT_RE.findall(text) if False else re.findall(r'[\"\']((?:\./|/)?assets/[^"\']+?\.(?:js|css|png|webp|jpg|jpeg|svg|gif|mp3|ogg|wav|woff2?|ttf|json|ico))[\"\']', text, re.I):
            abs_p=urllib.parse.urljoin(base_dir, m)
            newfound.add(urllib.parse.urlparse(abs_p).path)
        # bare asset filenames in JS (hashed names) -> try /assets/<name> and /play/assets/<name> and base/assets
        if path.endswith('.js'):
            for m in re.findall(r'([A-Za-z0-9_\-]+\.[a-f0-9]{6,}\.(?:png|webp|jpg|svg|mp3|ogg|woff2?|json))', text):
                newfound.add('/assets/'+m); newfound.add('/play/assets/'+m)
            for m in re.findall(r'([A-Za-z0-9_\-]+\.(?:png|webp|mp3|ogg))', text):
                # only plausible long names
                if len(m)>8: newfound.add('/assets/'+m)
    for p in newfound:
        if p not in seen: pending.append(p)
    print(f"pass {passes}: fetched {len(results)}, discovered {len(newfound)}, pending {len(pending)}, total seen {len(seen)}", flush=True)

with open(LOG,'w') as f: json.dump({'passes':passes,'entries':seen},f,indent=1)
ok=sum(1 for v in seen.values() if v['status']==200); total=sum(v['bytes'] for v in seen.values() if isinstance(v.get('bytes'),int))
print(f"DONE ok={ok} tried={len(seen)} bytes={total}")
