import json,subprocess,sys,threading,queue,re,os,time,tempfile
items=json.load(open('five.json'))[int(sys.argv[1])]; q=queue.Queue(); lock=threading.Lock(); t0=time.time()
for i in items: q.put(i)
def lane(n):
    while True:
        try: it=q.get_nowait()
        except queue.Empty: return
        if time.time()-t0>int(os.environ.get('MOST','3000')):
            with lock: print('SKIPPED|%s|%s|%s'%(it['file'],it['round'],len(it['cases'])),flush=True)
            continue
        want='^(?:'+'|'.join('(?: > | )'.join(re.escape(p).replace('/','\\/') for p in c.split(' > ')) for c in it['cases'])+')$'
        out=tempfile.mktemp(suffix='.json'); env=dict(os.environ)
        env.pop('LG_SHAKE',None)
        env['LG_PLANT']={1:'look',2:'store',3:'size',4:'sent'}[it['round']]
        if it['shake']: env['LG_SHAKE']=str(it['round']*17)
        r=subprocess.run(['npx','vitest','run',it['file'],'-t',want,'--no-file-parallelism','--reporter=default','--reporter=json','--outputFile.json='+out],env=env,capture_output=True,text=True)
        seen={}
        try:
            for f in json.load(open(out))['testResults']:
                for a in f['assertionResults']:
                    if a['status'] in('passed','failed'): seen[' > '.join(a['ancestorTitles']+[a['title']])]=(a['status'],(a.get('failureMessages') or [''])[0],a.get('duration'))
        except Exception as e:
            with lock: print('NOREPORT|%s|%s|%s'%(it['file'],it['round'],(r.stdout+r.stderr)[-900:].replace('\n',' / ')),flush=True)
        with lock:
            for c in it['cases']:
                s=seen.get(c)
                m=re.sub(r'\x1b\[[0-9;]*m','',s[1]).split('\n    at ')[0].replace('\n',' / ')[:700] if s and s[0]=='failed' else ''
                print('R|%s|%s|%s|%s|%s|%s|%s'%(it['file'],it['round'],'delay' if it['shake'] else 'plain',s[0] if s else 'NOTFOUND',int((s[2] or 0)/1000) if s else 0,c,m),flush=True)
T=[threading.Thread(target=lane,args=(n,)) for n in (0,1)]
[t.start() for t in T]; [t.join() for t in T]; print('DONE',round(time.time()-t0),'s')
