import subprocess,os,sys,re
n=int(sys.argv[1]); T="test/dyn-t16-save-stores-the-press.test.ts"; B="test/dyn-look-b5-typed-title.test.ts"
J=[("t16",p,q) for p in ["none","doc1500","doc3500","cpu8","frame"] for q in ["old","new"]]+[("title",dh,q) for dh in ["0/0","400/0","400/1500","0/1500"] for q in ["old","new"]]+[("load",x,"old") for x in "abcd"]
k,p,q=J[n]; env=dict(os.environ,Q=q)
def go(f,name,extra):
    r=subprocess.run(["npx","vitest","run",f,"-t",name],env=dict(env,**extra),text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT).stdout
    r=re.sub(r"\x1b\[[0-9;]*m","",r)
    for l in r.splitlines():
        if "PROBE " in l or re.search(r"^\s*[✓×] test/|→|Tests  ",l) or "set-up" in l: print("R",k,p,q,l[:3500],flush=True)
if k=="t16":
    for i in range(3): go(T,"row 3 like row 2",{"P":p})
elif k=="title":
    d,h=p.split("/")
    for i in range(5): go(B,"at 1280 a title with quotes",{"D":d,"H":h})
else:
    bg=[subprocess.Popen("while true; do npx vitest run test/dyn-t309-2d-beside-space.test.ts >/dev/null 2>&1; done",shell=True,preexec_fn=os.setsid) for _ in range(2)]
    for i in range(4):
        go(T,"row 3 like row 2",{"P":"none"}); go(B,"at 1280 a title with quotes",{})
    import signal
    for x in bg: os.killpg(x.pid,signal.SIGKILL)
