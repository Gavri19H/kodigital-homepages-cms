import subprocess,os,sys,re,signal
n=int(sys.argv[1]); job="?"
T16="test/dyn-t16-save-stores-the-press.test.ts"; T19="test/dyn-t19-funnel-page-stores-the-press.test.ts"; B5="test/dyn-look-b5-typed-title.test.ts"; B3="test/dyn-look-b3-loading-bar-editor.test.ts"
ST="src/admin/leadgen/ui-section-studio.ts"; FU="src/admin/leadgen/quotes-tabs/funnel.ts"; FL="src/admin/leadgen/inspector/widgets/flow-settings.ts"
LEFT="      markDirty();\n      return false;\n    });\n  });"
ROUTE='  await page.route("**/*", async (route: Route) => {\n    const r = route.request(), u = new URL(r.url()), method = r.method();\n'
BODY="Buffer.from(await res.arrayBuffer())"
FLICK=('await page.addInitScript(SAMPLER);','await page.addInitScript(SAMPLER); await page.addInitScript(`if (window === top) setInterval(() => { if (!document.body) return; let e = document.getElementById("flick"); if (!e) { e = document.createElement("p"); e.id = "flick"; document.body.append(e); } e.textContent = "went wrong " + Date.now(); }, 700)`);')
ROW7='    const seen = t.seen.length;\n    c.ok("the live question did not come", await press(t));'
M={
 "no-saved":(ST,"=== String(state.public_id)) feedback('Saved.');","=== String(state.public_id)) feedback('');"),
 "wrongly-clean":(ST,LEFT,"      return true;\n    });\n  });"),
 "early-0":(ST,LEFT,LEFT.replace("markDirty();","markDirty(); setTimeout(function () { feedback('Saved.'); }, 0);")),
 "early-1500":(ST,LEFT,LEFT.replace("markDirty();","markDirty(); setTimeout(function () { feedback('Saved.'); }, 1500);")),
 "late-typing-goes-along":(ST,"saveOwners({ except: ['section'], press: ownersPress })","saveOwners({ except: ['section'] })"),
 "no-dot":(ST,"        dirty = !off;","        dirty = false;"),
 "dot-never-lit":(ST,"el.setAttribute('data-dirty', dirty ? 'true' : 'false');","el.setAttribute('data-dirty', 'false');"),
 "early-visible":(ST,LEFT,LEFT.replace("markDirty();","markDirty(); setTimeout(function () { var line = document.getElementById('lg-section-error'); line.textContent = 'Saved.'; line.hidden = false; }, 1500);")),
 "row7-waits":(T16,ROW7,ROW7.replace("await press(t)","await pressAndWaitForSaved(t)")),
 "t19-slow":(T19,'    const res = t.refuse && --t.refuse','    await new Promise(k => setTimeout(k, 800));\n    const res = t.refuse && --t.refuse'),
 "diag":(B5,'    const shown = async () => [','    const diag = () => page.evaluate(`JSON.stringify({ entries: [...document.querySelectorAll("[data-insp-entry]")].filter(e => e.checkVisibility()).map(e => e.getAttribute("data-insp-entry")), tabs: [...document.querySelectorAll("[data-insp-tab-btn]")].filter(e => e.checkVisibility()).map(e => e.getAttribute("data-insp-tab-btn") + "/" + (e.getAttribute("aria-selected") || e.getAttribute("aria-pressed") || e.className)), labels: document.querySelectorAll("input[data-choice-field=label]").length, picked: [...document.querySelectorAll("[data-outline-row][aria-selected=true],[data-outline-row][aria-current=true],[data-outline-row].is-selected")].map(e => e.textContent.trim().slice(0, 40)) })`);\n    const shown = async () => { if (!await labels().nth(0).isVisible()) { console.log("DIAG now " + await diag()); await page.waitForTimeout(6000); console.log("DIAG 6 s later " + await diag()); } return [await labels().nth(0).inputValue({ timeout: 5000 }), await labels().nth(1).inputValue({ timeout: 5000 })]; }; const shownOld = async () => ['),
 "t19-tell":(T19,'"what the page says", t.says.at(-1)?.saved, "Saved.");','"what the page says", t.says.at(-1)?.saved, "Saved."); console.log("DIAG " + JSON.stringify(t.says.slice(says).map(x => [x.sent, x.saved, x.all.length])));'),
 "watch":(B5,'    page = await context.newPage();','    page = await context.newPage();\n    await page.addInitScript(WATCH);'),
 "watch0":(B5,'const isDeep','const isDeep'),
 "watch-steps":(B5,'      const there = async () => { await open(); const now = await size().inputValue(); await tab("Content"); return now; };','      const mark = (m: string) => page.evaluate(`window.__w && window.__w.push([Math.round(performance.now()), "STEP ${m}"])`);\n      const there = async () => { await mark("there open"); await open(); await mark("there read"); const now = await size().inputValue(); await mark("there content"); await tab("Content"); await mark("there done"); return now; };'),
 "watch-tell":(B5,'    const shown = async () => [','    const shown = async () => { if (!await labels().nth(0).isVisible()) { console.log("DIAG " + await page.evaluate("JSON.stringify(window.__w.slice(-45))")); throw new Error("the tab is not Content"); } return [await labels().nth(0).inputValue({ timeout: 5000 }), await labels().nth(1).inputValue({ timeout: 5000 })]; }; const shownOld = async () => ['),
 "answer-500":(B5,'return route.fallback();\n      });\n      return { go,','return route.fallback();\n      });\n      if (mine.toString().includes("changes")) await page.route(url, async route => { if (mine(route.request().method(), JSON.parse(route.request().postData() || "{}"))) { held++; await page.evaluate("window.__w && window.__w.push([Math.round(performance.now()), \'STEP plan held\'])").catch(() => {}); return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "server away" }) }); } return route.fallback(); });\n      return { go,'),
 "undo-a-letter":("src/admin/leadgen/ui-section-studio.ts","if (typing !== null && typing === lastPushFocus","if (false && typing !== null && typing === lastPushFocus"),
 "give-up-3s":("src/admin/leadgen/looks-copy/studio.ts","win.AbortSignal?.timeout?.(15000)","win.AbortSignal?.timeout?.(3000)"),
 "give-up-120s":("src/admin/leadgen/looks-copy/studio.ts","win.AbortSignal?.timeout?.(15000)","win.AbortSignal?.timeout?.(120000)"),
 "hold-mark":(B5,'held++; await gate; }','held++; if (mine.toString().includes("changes")) await page.evaluate("window.__w && window.__w.push([Math.round(performance.now()), \'STEP plan held\'])").catch(() => {}); await gate; }'),
 "screen-left-out":(FL,"optional(row, 'back', view.value === 'chosen' && view.chosen.value);","optional(row, 'back', false);"),
 "newline-lost":(ST,"if (body.subheadline_text === '') body.subheadline_text = null;","if (body.subheadline_text === '') body.subheadline_text = null; if (body.headline_text) body.headline_text = body.headline_text.split(String.fromCharCode(10)).join(' ');"),
 "name-lost":(ST,"        visit(node.children, remember);","        if (!remember && node.props && node.props.dyn) delete node.props.dyn.name;\n        visit(node.children, remember);"),
 "amp-decoded":(B5,BODY,'Buffer.from(req.method() === "GET" ? String(Buffer.from(await res.arrayBuffer())).replace(/&amp;amp;/g, "&amp;").replace(/\\\\u0026amp;/g, "\\\\u0026") : new Uint8Array(await res.arrayBuffer()))'),
 "height-6-on-reopening":(B3,BODY,'Buffer.from(req.method() === "GET" ? String(Buffer.from(await res.arrayBuffer())).replace(/(height_px\\\\*":\\s*)8/g, (_: string, a: string) => a + "6") : new Uint8Array(await res.arrayBuffer()))'),
 "t19-early":(FU,"      saveBtn.disabled = true;\n      var warned = 0;","      saveBtn.disabled = true;\n      byId('lg-quote-ok').textContent = 'Saved.'; byId('lg-quote-ok').hidden = false;\n      var warned = 0;"),
 "t19-no-saved":(FU,"' : 'Saved.');\n        // 05 5.2","' : 'Stored.');\n        // 05 5.2"),
 "restless16":(T16,)+FLICK, "restless19":(T19,)+FLICK,
 "hold":(T16,ROUTE,ROUTE+'    if (t.loads && r.isNavigationRequest() && r.frame() === page.mainFrame()) await new Promise(k => setTimeout(k, 3500));\n'),
}
def out(*a): print("R",job,*a,flush=True)
def show(tag,txt):
    txt=re.sub(r"\x1b\[[0-9;]*m","",txt)
    for l in txt.splitlines():
        if re.match(r"\s*[✓×] test/",l): out(tag,l.strip()[:1]+" "+l.split(" > ",1)[-1][:150])
        elif re.match(r"\s*→",l) or re.match(r"\s*(Tests|Test Files)  ",l): out(tag,l.strip()[:600])
        elif re.match(r"T1[69] row .*WRONG",l): out(tag,"WHY",l.split(" | ")[0],"||",l.split(" || ",1)[-1][:900])
        elif "DIAG" in l: out(tag,l.strip()[:9000])
        elif re.search(r"Error: ",l) and "stderr" not in l: out(tag,"E",l.strip()[:300])
def cmd(f,t): return ["npx","vitest","run",f]+(["-t",t] if t else [])
def go(tag,f,t=None): show(tag,subprocess.run(cmd(f,t),text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT).stdout)
def fault(names,f,t,old=False,tag=None):
    if old: open(T16,"w").write(open("old-t16.ts").read())
    for x in names:
        p,a,b=M[x]; s=open(p).read()
        if s.count(a)!=1: out("PLANT-FAILED",x,s.count(a)); subprocess.run(["git","checkout","-q","--","src","test"]); return
        open(p,"w").write(s.replace(a,b))
    go((tag or "")+"+".join(names)+(" OLD-TEST" if old else ""),f,t); subprocess.run(["git","checkout","-q","--","src","test"])
FILL="while true; do npx vitest run test/dyn-t309-2d-beside-space.test.ts >/dev/null 2>&1; done"
def bg(c): return subprocess.Popen(c,shell=True,preexec_fn=os.setsid)
NOT="row 2: |row 3 like row 2|row 4: |row 5: |row 6: "
def busy(i):
    import threading
    def lane(parts,fill):
        for f,t in parts: go(f"busy{i}",f,t)
        if fill:
            p=bg(FILL); fills.append(p)
    fills=[]; done=[]
    a=threading.Thread(target=lane,args=([(T16,None)],False)); b=threading.Thread(target=lane,args=([(B5,"at 390"),(T19,None)],True)); c=threading.Thread(target=lane,args=([(B5,"at 1280"),(B3,None)],True))
    for x in (a,b,c): x.start()
    for x in (b,c,a): x.join()
    for p in fills: os.killpg(p.pid,signal.SIGKILL)
def f1(): fault(["no-saved"],T16,"row 2: |row 3 like row 2|row 5, one step|row 6: "); fault(["no-dot"],T16,"row 4: |row 5: |row 6: ")
def f2(): fault(["wrongly-clean"],T16,NOT); fault(["late-typing-goes-along"],T16,"row 1: |row 2: |row 3 like"); fault(["screen-left-out"],T16,"row 5, one step")
def f3(): fault(["wrongly-clean","hold"],T16,NOT); fault(["early-0"],T16,NOT)
def f4(): fault(["wrongly-clean","hold"],T16,NOT,True); fault(["early-1500"],T16,NOT)
def f5():
    fault(["t19-early"],T19,"row 8: "); fault(["t19-no-saved"],T19,"row 8: ")
    fault(["newline-lost"],B5,"a line break typed"); fault(["amp-decoded"],B5,"a title with quotes"); fault(["name-lost"],B5,"the first thing done after opening"); fault(["height-6-on-reopening"],B3,None)
    fault(["restless16"],T16,"row 5: "); fault(["restless19"],T19,"row 8: ")
    p=[bg(FILL),bg(FILL)]; fault(["wrongly-clean"],T16,NOT,tag="BUSY "); [os.killpg(x.pid,signal.SIGKILL) for x in p]
def slow(names,t):
    p=[bg(FILL),bg(FILL)]; fault(names,T16,t,tag="BUSY "); [os.killpg(x.pid,signal.SIGKILL) for x in p]
def undo(old):
    p=[bg(FILL),bg(FILL)]
    if old: subprocess.run(["git","checkout","-q","HEAD~1","--","src","test"],check=True)
    q,a,b=M["diag"]; t=open(q).read(); assert t.count(a)==1; open(q,"w").write(t.replace(a,b))
    for _ in range(4): go("BUSY "+("version of the full run" if old else "new version"),B5,"Undo once takes back")
    [os.killpg(x.pid,signal.SIGKILL) for x in p]
def seven():
    p=[bg(FILL),bg(FILL)]
    for _ in range(5): fault(["row7-waits"],T16,"row 7: ",tag="BUSY ")
    [os.killpg(x.pid,signal.SIGKILL) for x in p]
def nine():
    for _ in range(2): fault(["t19-tell","t19-early"],T19,"row 8: ")
    for f in (["t19-tell","t19-early"],["t19-tell","t19-early"],["t19-tell","t19-early","t19-slow"],["t19-tell"]):
        subprocess.run(["git","checkout","-q","HEAD~1","--",T19],check=True)
        for x in f:
            p,a,b=M[x]; t=open(p).read(); assert t.count(a)==1,x; open(p,"w").write(t.replace(a,b))
        go("OLD T19 "+"+".join(f),T19,"row 8: "); subprocess.run(["git","reset","-q","--hard"])
WATCH=r"""const WATCH = `(() => { if (window !== top) return; const w = window.__w = []; const t = () => Math.round(performance.now());
 const n = e => !e || !e.tagName ? String(e && e.nodeName) : e.tagName + (e.id ? "#" + e.id : "") + ["data-insp-tab-btn","data-insp-tab","data-insp-entry","data-insp-control","data-look-key","data-studio-act","data-choice-field"].map(a => e.hasAttribute(a) ? "[" + a.slice(5) + "=" + e.getAttribute(a) + "]" : "").join("") + "." + String(e.className).slice(0, 30);
 for (const k of ["pointerdown","mousedown","mouseup","click","blur"]) window.addEventListener(k, e => { const b = document.querySelector('[data-insp-entry="part-choice"] [data-insp-tab-btn="Content"]'), r = b && b.getBoundingClientRect(); w.push([t(), k + (e.isTrusted ? "" : "(code)"), n(e.target), Math.round(e.clientX) + "," + Math.round(e.clientY), r ? "Content at " + [r.left, r.top, r.right, r.bottom].map(Math.round) : ""]); }, true);
 const set = Element.prototype.setAttribute; Element.prototype.setAttribute = function (a, v) { if (a === "aria-selected" && this.hasAttribute("data-insp-tab-btn") && v === "true" && this.getAttribute(a) !== "true") w.push([t(), "SELECTED " + this.getAttribute("data-insp-tab-btn"), String(new Error().stack).split("\\n").slice(2, 7).map(x => x.trim().slice(0, 90)).join(" < ")]); return set.call(this, a, v); };
})()`;
"""
def watch():
    p=[bg(FILL),bg(FILL)]
    for x in ("watch","watch-steps","watch-tell"):
        q,a,b=M[x]; t=open(q).read(); assert t.count(a)==1,x; open(q,"w").write(t.replace(a,b))
    t=open(B5).read(); k=t.index("describe"); k=t.rfind("\n",0,k)+1; open(B5,"w").write(t[:k]+WATCH+t[k:])
    for _ in range(5): go("BUSY watch",B5,"Undo once takes back")
    [os.killpg(x.pid,signal.SIGKILL) for x in p]
def swap(what,*paths):
    p=[bg(FILL),bg(FILL)]
    if paths: subprocess.run(["git","checkout","-q","HEAD~1","--",*paths],check=True)
    q,a,b=M["diag"]; t=open(q).read(); assert t.count(a)==1; open(q,"w").write(t.replace(a,b))
    for _ in range(4): go("BUSY "+what,B5,"Undo once takes back")
    [os.killpg(x.pid,signal.SIGKILL) for x in p]
def onoff(what,old,limit,busy,n,pause=0):
    p=[bg(FILL),bg(FILL)] if busy else []
    if old: subprocess.run(["git","checkout","-q","HEAD~1","--","src","test"],check=True)
    for x in ([limit] if limit else [])+["watch","watch-steps","watch-tell","hold-mark"]:
        q,a,b=M[x]; t=open(q).read(); assert t.count(a)==1,(x,t.count(a)); open(q,"w").write(t.replace(a,b))
    t=open(B5).read(); k=t.index("describe"); k=t.rfind("\n",0,k)+1; t=t[:k]+WATCH+t[k:]
    if pause: assert t.count("      const mark = (m")==1; t=t.replace("      const mark = (m","      await page.waitForTimeout(%d);\n      const mark = (m"%pause)
    open(B5,"w").write(t)
    for _ in range(n): go(("BUSY " if busy else "IDLE ")+what+" "+(limit or "give-up-15s")+" pause %d"%pause,B5,"Undo once takes back")
    subprocess.run(["git","reset","-q","--hard"],check=True)
    [os.killpg(x.pid,signal.SIGKILL) for x in p]
PERSON=r"""    it("PERSON MODE_", async () => {
      let asked = 0; const quiet = "MODE_" === "hang" ? 17_000 : 2_000;
      await page.route("**/looks/plan", async route => {
        if (!JSON.parse(route.request().postData() || "{}").changes) return route.fallback();
        asked++;
        if ("MODE_" === "hang") { await new Promise(done => setTimeout(done, 100_000)); return route.abort().catch(() => {}); }
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "away" }) });
      });
      const note = async (what: string) => console.log("DIAG2 " + what + ": " + await page.evaluate(`(() => { const p = document.querySelector('[data-insp-entry="part-choice"]'); return "tab " + (p.querySelector('[data-insp-tab-btn][aria-selected="true"]') || {}).textContent + ", says: " + [...p.querySelectorAll('[role=status],[role=alert]')].filter(e => e.checkVisibility()).map(e => e.textContent.trim()).filter(Boolean).join(" / "); })()`) + ", asked " + asked);
      await value("27"); await expect.poll(() => asked).toBeGreaterThan(0);
      await page.waitForTimeout(quiet); await note("value given up");
      await tab("Content"); await page.waitForTimeout(3000); await note("Content pressed, 3 s on");
      await label(0, "Orange juice"); await label(1, "Apple juice");
      await page.waitForTimeout(quiet); await note("two labels typed");
      for (const what of ["undo", "redo", "undo", "redo"]) { await tab("Content"); await act(what); await page.waitForTimeout(4000); await note(what); }
      await tab("Content"); await page.waitForTimeout(quiet); await note("nothing done");
    }, 400_000);

"""
def person(mode,n):
    t=open(B5).read(); a='    it("Undo once takes back the last label only'; assert t.count(a)==1
    open(B5,"w").write(t.replace(a,PERSON.replace("MODE_",mode)+a))
    for _ in range(n): go("PERSON "+mode,B5,"PERSON")
ALL="answers beside a value of Different here"
def fixed(what,old,plants,busy,n,t):
    p=[bg(FILL),bg(FILL)] if busy else []
    if old: open(B5,"w").write(open("old-b5.ts").read())
    for x in plants:
        q,a,b=M[x]; u=open(q).read(); assert u.count(a)==1,(x,u.count(a)); open(q,"w").write(u.replace(a,b))
    for _ in range(n): go(("BUSY " if busy else "IDLE ")+what+" "+"+".join(plants),B5,t)
    [os.killpg(x.pid,signal.SIGKILL) for x in p]; subprocess.run(["git","reset","-q","--hard"],check=True)
ONE="Undo once takes back"
JOBS=[("f",lambda:fixed("repaired",False,[],True,3,ALL))]*8+[
 ("f",lambda:(fixed("before",True,["give-up-3s"],False,3,ONE),fixed("repaired",False,["give-up-3s"],False,3,ALL))),
 ("f",lambda:(fixed("repaired",False,["undo-a-letter"],False,1,ONE),fixed("repaired",False,[],False,1,None)))]
if __name__=="__main__":
    job,fn=JOBS[n]; fn()
