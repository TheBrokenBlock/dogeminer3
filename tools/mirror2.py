#!/usr/bin/env python3
import os,re,json,urllib.request,urllib.parse,concurrent.futures
BASE="https://play.dogeminer3.com"
ROOT=os.path.expanduser("~/workspace/dogeminer2-selfhost/public")
LOG=os.path.expanduser("~/workspace/dogeminer2-selfhost/mirror-log.json")
UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
log=json.load(open(LOG)); seen=log['entries']
candidates=set()
# explicit guesses
for p in ['/safari-pinned-tab.svg','/play/version.json','/play/updates.json','/version.json','/updates.json','/assets/dogeloader-BXKlrpc-.svg','/discord','/play/img/patreon_authed.webp','/play/img/patreon_login.webp','/play/img/patreonicon.webp','/play/img/patreonicon_gray.webp','/play/img/santahat.png']:
    candidates.add(p)
# scan all local text files
for dirpath,_,files in os.walk(ROOT):
    for fn in files:
        fp=os.path.join(dirpath,fn)
        try: text=open(fp,encoding='utf-8',errors='ignore').read()
        except: continue
        # any quoted string ending in known ext, possibly relative
        for m in re.findall(r'["\']((?:\.{0,2}/)?[A-Za-z0-9_\-./]+\.(?:png|webp|jpg|jpeg|svg|gif|mp3|ogg|wav|webm|woff2?|ttf|json|css|js|ico)(?:\?v=[A-Za-z0-9]+)?)["\']', text):
            clean=m.split('?')[0]
            for base in ['/play/','/','/assets/']:
                abs_p=urllib.parse.urljoin(base, clean)
                candidates.add(urllib.parse.urlparse(abs_p).path)
        # sprite json may contain "image": "x.png" bare
        for m in re.findall(r'"(?:image|file)"\s*:\s*"([^"]+)"', text):
            for base in ['/play/img/sprites/','/play/img/','/play/']:
                candidates.add(urllib.parse.urlparse(urllib.parse.urljoin(base,m)).path)
candidates={c for c in candidates if c not in seen and not c.startswith('/data:')}
print(f"candidates {len(candidates)}")
def fetch(path):
    url=BASE+path
    try:
        req=urllib.request.Request(url,headers=UA)
        with urllib.request.urlopen(req,timeout=30) as r: data=r.read(); st=r.status; ct=r.headers.get('Content-Type','')
        lp=os.path.join(ROOT, path.lstrip('/'))
        if lp.endswith('/'): lp+='index.html'
        os.makedirs(os.path.dirname(lp),exist_ok=True)
        open(lp,'wb').write(data)
        return path,{'url':url,'status':st,'bytes':len(data),'ctype':ct}
    except Exception as e:
        return path,{'url':url,'status':str(e),'bytes':0}
new_ok=0
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
    for path,entry in ex.map(fetch, sorted(candidates)):
        seen[path]=entry
        if entry['status']==200: new_ok+=1
log['entries']=seen; log['passes']=log.get('passes',0)+1
json.dump(log,open(LOG,'w'),indent=1)
print(f"new ok {new_ok}")
