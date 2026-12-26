#!/usr/bin/env python3
# Saca de la app, del sitio y de las edge functions que tablas, columnas,
# onConflict y operaciones del cliente usa el codigo, y lo compara con las
# migraciones de este repo. Escribe qa/contract/contract.json, que
# gen_sql.py convierte en supabase/diagnostics/contract_check.sql.
#
# Uso (desde la raiz de yayika-app, con uri2203/yayika clonado al lado):
#   python3 qa/contract/scan.py supabase/migrations src supabase/functions ../yayika
import re,os,sys,glob,json
mig_dir=sys.argv[1]; roots=sys.argv[2:]
BASE=os.path.dirname(os.path.abspath('.'))
cols={}; uniq={}
def addcol(t,c): cols.setdefault(t,set()).add(c)
for f in sorted(glob.glob(mig_dir+'/*.sql')):
    if '000_drop' in f: continue
    s=open(f,encoding='utf8',errors='ignore').read()
    s=re.sub(r'--[^\n]*','',s)
    for m in re.finditer(r'create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?\s*\((.*?)\n\s*\)\s*;',s,re.S|re.I):
        t=m.group(1); body=m.group(2)
        depth=0;cur='';parts=[]
        for ch in body:
            if ch=='(':depth+=1
            if ch==')':depth-=1
            if ch==',' and depth==0: parts.append(cur);cur=''
            else: cur+=ch
        parts.append(cur)
        cols.setdefault(t,set())
        for p in parts:
            p=p.strip()
            if not p: continue
            w=re.split(r'[\s(]',p)[0].strip('"').lower()
            if w in('unique','primary','constraint','foreign','check','exclude'):
                if w=='unique' or w=='constraint' and 'unique' in p.lower():
                    mm=re.search(r'unique\s*\(([^)]*)\)',p,re.I)
                    if mm: uniq.setdefault(t,[]).append(tuple(x.strip().strip('"') for x in mm.group(1).split(',')))
                continue
            addcol(t,w)
            if re.search(r'\bunique\b',p,re.I) or re.search(r'primary key',p,re.I): uniq.setdefault(t,[]).append((w,))
    for m in re.finditer(r'alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)"?(.*?);',s,re.S|re.I):
        t=m.group(1)
        for c in re.finditer(r'add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?',m.group(2),re.I): addcol(t,c.group(1).lower())
        for c in re.finditer(r'unique\s*\(([^)]*)\)',m.group(2),re.I): uniq.setdefault(t,[]).append(tuple(x.strip().strip('"') for x in c.group(1).split(',')))
    for m in re.finditer(r'create\s+unique\s+index\s+(?:if\s+not\s+exists\s+)?\w+\s+on\s+(?:public\.)?(\w+)\s*(?:using\s+\w+\s*)?\(([^)]*)\)',s,re.I):
        uniq.setdefault(m.group(1),[]).append(tuple(x.strip().split()[0] for x in m.group(2).split(',')))
out=[]
contract={}
for root in roots:
  for f in glob.glob(root+'/**/*',recursive=True):
    if not re.search(r'\.(ts|tsx|js|mjs|html)$',f) or 'node_modules' in f or '/qa/' in f: continue
    s=open(f,encoding='utf8',errors='ignore').read()
    for m in re.finditer(r"\.from\(['\"](\w+)['\"]\)",s):
        t=m.group(1); chain=s[m.end():m.end()+900]
        nx=re.search(r"\.from\(|;\s*\n\s*(const|let|var|if|return|await)\b",chain)
        if nx: chain=chain[:nx.start()]
        line=s[:m.start()].count('\n')+1
        used=set(); notes=[]
        for c in re.finditer(r"\.(eq|neq|gte|lte|gt|lt|order|is|in|ilike|like|contains)\(\s*['\"](\w+)['\"]",chain): used.add(c.group(2))
        sel=re.search(r"\.select\(\s*['\"`]([^'\"`]*)['\"`]",chain)
        if sel and '*' not in sel.group(1) and '(' not in sel.group(1):
            for c in sel.group(1).split(','):
                c=c.strip().split(':')[-1].strip()
                if re.match(r'^\w+$',c): used.add(c)
        oc=re.search(r"onConflict\s*:\s*['\"]([^'\"]+)['\"]",chain)
        op=re.search(r"\.(insert|upsert|update)\(\s*(\[?\s*\{)",chain)
        if op:
            i=chain.find('{',op.start()); depth=0; j=i
            while j<len(chain):
                if chain[j]=='{':depth+=1
                elif chain[j]=='}':
                    depth-=1
                    if depth==0:break
                j+=1
            obj=chain[i+1:j]
            d=0;keys=[];k=''
            for seg in re.finditer(r"[{}\[\]()]|(?:^|,)\s*['\"]?(\w+)['\"]?\s*(?=[:,}]|$)",obj):
                g=seg.group(0)
                if g in '{[(': d+=1
                elif g in '}])': d-=1
                elif d==0 and seg.group(1): keys.append(seg.group(1))
            used|=set(keys)
        c=contract.setdefault(t,{'cols':{},'conflict':{},'delete':[],'ops':{}})
        src=f"{os.path.relpath(f,BASE)}:{line}"
        for u in used: c['cols'].setdefault(u,src)
        if re.search(r'\.delete\(',chain): c['delete'].append(src)
        if '/functions/' not in f:
            for o in re.findall(r'\.(select|insert|upsert|update|delete)\(',chain): c['ops'].setdefault(o,src)
        ocx=re.search(r"onConflict\s*:\s*['\"]([^'\"]+)['\"]",chain)
        if ocx: c['conflict'].setdefault(','.join(x.strip() for x in ocx.group(1).split(',')),src)
        if t not in cols:
            out.append((f,line,t,'TABLE NOT IN MIGRATIONS',sorted(used))); continue
        missing=sorted(u for u in used if u not in cols[t] and u not in ('id',))
        if missing: out.append((f,line,t,'cols not in migrations',missing))
        if oc:
            key=tuple(x.strip() for x in oc.group(1).split(','))
            if key not in uniq.get(t,[]) and set(key)!={'id'}: out.append((f,line,t,'onConflict not unique',[oc.group(1),str(uniq.get(t))]))
for o in out: print(f"{o[0]}:{o[1]} {o[2]} | {o[3]} | {o[4]}")

json.dump(contract,open(os.environ.get('CONTRACT_OUT','qa/contract/contract.json'),'w'),indent=1,sort_keys=True)
