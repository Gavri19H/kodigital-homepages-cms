#!/usr/bin/env python3
"""step.py <targets.json> <copy>: runs on a GitHub machine (or here). targets: {"steps":[sha...],"files":{file:[[id,[words of the case]],...]}}, steps[0] = live, last = the release.
Halves between the joins with the code AND the tests of that join; prints 'STEP<TAB>file<TAB>id<TAB>step red since<TAB>step before<TAB>what the step before said (green | no such case | broken)'."""
import json,os,re,subprocess,sys,time
D=json.load(open(sys.argv[1])); cp=os.path.abspath(sys.argv[2]); L=D['steps']; t0=time.time(); END=float(os.environ.get('STEP_MINUTES','40'))*60
git=lambda *a:subprocess.run(['git','-C',cp,*a],capture_output=True,text=True)
norm=lambda s:re.sub(r'\W+','',s or '').lower()
def go(c):
    if git('cat-file','-e',c+'^{tree}').returncode: git('fetch','-q','--depth=1','origin',c)
    git('checkout','-q','-f','--detach',c); return git('rev-parse','HEAD').stdout.strip()==c
def run(i,f,ts):
    if not go(L[i]): return {n:'broken' for n,_ in ts}
    if not os.path.exists(f'{cp}/api/{f}'): return {n:'no such case' for n,_ in ts}
    j=f'{cp}/.step.json'; os.path.exists(j) and os.remove(j)
    try: subprocess.run(['npx','vitest','run','--maxWorkers=1','--reporter=json','--outputFile='+j,'-t','('+'|'.join(re.escape(' '.join(w)) for _,w in ts)+')',f],cwd=cp+'/api',capture_output=True,timeout=420)
    except subprocess.TimeoutExpired: pass
    try: R=json.load(open(j))['testResults']
    except (OSError,ValueError): return {n:'broken' for n,_ in ts}
    A=[(norm(' '.join([*a['ancestorTitles'],a['title']])),a['status']) for t in R for a in t['assertionResults']]; bad=any(t['status']=='failed' and not t['assertionResults'] for t in R); o={}
    for n,w in ts:
        s=[v for x,v in A if x.endswith(norm(' '.join(w))) ]
        o[n]='broken' if bad else 'red' if 'failed' in s else 'green' if 'passed' in s else 'no such case'
    return o
for f,ts in D['files'].items():
    W={n:w for n,w in ts}; last=run(len(L)-1,f,ts); S={}; seen={}
    for n in W:
        if last[n]=='red': S[n]=[0,len(L)-1]
        else: print('STEP',f,n,'-','-','now: '+last[n],sep='\t',flush=True)
    while S and time.time()-t0<END:
        n0=next(iter(S)); m=sum(S[n0])//2; ns=[n for n,(a,b) in S.items() if a<m<b] or [n0]
        if S[n0][1]-S[n0][0]>1:
            r=run(m,f,[[n,W[n]] for n in ns])
            for n in ns: S[n][r[n]=='red']=m; seen[(n,m)]=r[n]
        for n in [n for n,(a,b) in S.items() if b-a<=1]: a,b=S.pop(n); print('STEP',f,n,L[b][:10],L[a][:10],seen.get((n,a),'live, not run'),sep='\t',flush=True)
    for n,(a,b) in S.items(): print('STEP',f,n,L[b][:10],L[a][:10],'time over, between these',sep='\t',flush=True)
