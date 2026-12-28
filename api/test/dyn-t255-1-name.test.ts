import { afterAll, beforeAll, describe, it } from "vitest";
import { API } from "./helpers/t02-nothing-lost";
import { EDITOR, type Page } from "./helpers/t39-stage";
import { WINTER, js, until } from "./helpers/dyn-t128-page";
import { LINE, check, withEvidence } from "./helpers/dyn-t228";
import { answers, line, notWhole, settle, toTop, writes } from "./helpers/dyn-t255-pieces";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { UNSURE, board, visible, stage, type Visit, type Look, eyes, look, same, type Want, problems, stand, openName, typeOver, ground, type End, rename } from "./helpers/dyn-t255-page";

const trial = { timeout: 110_000 };

type Timing = "FIRST"|"MEANWHILE";
// Up to the first refusal: there has stored Snow, here is told.
async function firstRefusal(v: Visit, end: End, timing: Timing, name = "Autumn") {
  const {s,here} = v;
  await v.load();
  const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
  check(before.shown.west === "West" && before.shown.east === "East" && !before.lines, "the board as opened", before);
  let westRow = "", failure: unknown;
  const there = async () => {
    await v.there();
    check(v.row(v.west).funnel_name === "Snow", "there stored Snow", v.row(v.west));
    westRow = JSON.stringify(v.row(v.west));
  };
  if (timing === "FIRST") await there();
  else {
    const trace: string[] = [];
    s.hook.gate = async ({method,path,sql}) => {
      if (method !== "PATCH" || !path.includes("/funnels/" + v.west)) return;
      trace.push(sql);
      if (!/^\s*UPDATE\b/i.test(sql)) return;
      s.hook.gate = null; // the stage's own send must run to completion before this statement
      try { await there(); } catch (e) { failure = e; throw e; }
    };
    try { await here.send(() => rename(v,name,end), true); }
    finally {
      s.hook.gate = null;
      if (failure) throw failure;
      check(westRow, "MEANWHILE did not intercept here", trace);
    }
  }
  if (timing === "FIRST") await here.send(() => rename(v,name,end), true);
  const want: Want = {shown:name, stored:"Snow", line:LINE, before, westRow, eastRow};
  await stand(v,"first refusal",want);
  here.quiet();
  return want;
}
async function race(v: Visit, end: End, timing: Timing) {
  const {p,here} = v, want = await firstRefusal(v,end,timing), {before,eastRow} = want;
  await openName(v,"west");
  await ground(v);
  await p.waitForTimeout(500);
  here.quiet();
  await stand(v,"name clicked, then the grey ground",want);
  await here.send(async () => { await openName(v,"west"); await p.keyboard.press("Enter"); }, true);
  await stand(v,"name clicked, then Enter",want);
  await openName(v,"west");
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  here.quiet();
  await stand(v,"name clicked, then Escape",{...want, shown:"West", line:undefined});
  const after = await look(v);
  check(same(before.west,after.west,false) && !after.open.west, "West as opened after Escape", {before:before.west,after:after.west});
  here.resume();
  await v.load();
  await stand(v,"after the reload",{...want, shown:"Snow", line:undefined});
  await here.send(() => rename(v,"Autumn",end));
  await stand(v,"renamed after the reload",{shown:"Autumn", stored:"Autumn", before, eastRow});
  const other = writes(p).filter(w => w.method !== "PATCH" || !w.path.includes("/funnels/" + v.west));
  check(!other.length, "no other write was sent", other);
}
const run = async (width: number, name: string, body: (v: Visit) => Promise<void>) => {
  const v = await stage(width);
  try { await withEvidence(v.p, "name-" + name, () => body(v)); } finally { await v.close(); }
};
const mine = (v: Visit) => (method: string, path: string) => method === "PATCH" && path === API + "/funnels/" + v.west;

// Each fault is planted in the refused state, seen by the reader of row 1, taken out, and the page reads as before.
async function planted(v: Visit) {
  const {p,s,here} = v, want = await firstRefusal(v,"Enter","FIRST");
  const plant = async (what: string, message: RegExp, put: () => unknown, undo: () => unknown) => {
    const before = JSON.stringify((await problems(v,want)).saw);
    await put();
    try {
      const got = (await problems(v,want)).out;
      check(got.some(x => message.test(x)), "planted " + what + " wasn't seen", got);
    } finally { await undo(); }
    const now = await problems(v,want);
    check(!now.out.length && JSON.stringify(now.saw) === before, "the page reads as before after " + what, now);
  };
  await plant("Snow overwritten", /the store says Autumn/,
    () => { s.db.exec("SAVEPOINT t255"); s.db.prepare("UPDATE leadgen_funnels SET funnel_name = 'Autumn' WHERE public_id = ?").run(v.west); },
    () => s.db.exec("ROLLBACK TO t255; RELEASE t255"));
  const page = (code: string) => () => js(p, `(() => { ${eyes(v)} const line=t.at(LINE)[0]; ${code} })()`);
  const undo = () => js(p, "window.__t255undo()");
  await plant("LINE twice", /stands 2 times/, page(`const c=line.cloneNode(true);line.after(c);window.__t255undo=()=>c.remove();`), undo);
  await plant("LINE in East's column", /isn't in West's column/, page(`const home=document.createComment("t255");line.before(home);
    t.q("[data-page-card]",E)[0].before(line);window.__t255undo=()=>home.replaceWith(line);`), undo);
  await plant("the name put back", /shows West, not Autumn/, page(`const n=nameOf(W).e, box="value" in n, old=box?n.value:n.textContent;
    const set=x=>{if(box)n.value=x;else n.textContent=x};set("West");window.__t255undo=()=>set(old);`), undo);
  // Last: the counter keeps what it has heard.
  const url = "**" + API + "/funnels/" + v.west;
  await p.route(url, r => r.fulfill({status:412, json:{}}));
  await openName(v,"west");
  await ground(v);
  await p.evaluate(`fetch(${JSON.stringify(API + "/funnels/" + v.west)},{method:"PATCH",body:"{}"}).then(r=>r.status)`);
  let heard = "";
  try { here.quiet(); } catch (e) { heard = String(e); }
  check(/request after 412/.test(heard), "planted second request on the grey ground wasn't seen", heard);
}

for (const width of [390,1280]) describe(width + "px", () => {
  const at = "T255.1 row ";
  for (const [label,end] of [["(a)","Enter"],["(b)","ground"]] as const) for (const timing of ["FIRST","MEANWHILE"] as const)
    it(`${at}1 ${width} ${label} ${timing}: ${end === "Enter" ? "Enter" : "the grey ground"} over Snow`, trial,
      () => run(width, label[1] + "-" + timing, v => race(v,end,timing)));
  it(`${at}1 ${width} planted faults`, trial, () => run(width, "planted", planted));

  it(`${at}2 ${width} (c) Autumn then Winter in one window`, trial, () => run(width, "c", async v => {
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    for (const name of ["Autumn","Winter"]) {
      await v.here.send(() => rename(v,name));
      await stand(v,name + " stored here",{shown:name, stored:name, before, eastRow});
    }
  }));
  it(`${at}2 ${width} (c) fresh: Autumn here, Snow there, Winter here`, trial, () => run(width, "c-snow", async v => {
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    await v.here.send(() => rename(v,"Autumn"));
    await stand(v,"Autumn stored here",{shown:"Autumn", stored:"Autumn", before, eastRow});
    await v.there();
    const westRow = JSON.stringify(v.row(v.west));
    await v.here.send(() => rename(v,"Winter"), true);
    await stand(v,"Winter refused",{shown:"Winter", stored:"Snow", line:LINE, before, westRow, eastRow});
    v.here.quiet();
  }));
  it(`${at}2 ${width} (d) the answer is lost, then Winter`, trial, () => run(width, "d", async v => {
    const a = await answers(v.s,v.p,mine(v));
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    a.way = "lost";
    await rename(v,"Autumn");
    await stand(v,"after the lost answer",{shown:"Autumn", stored:"Autumn", line:UNSURE, before, eastRow});
    check(a.asked.length === 1, "one request before the next press", a.asked);
    await rename(v,"Winter");
    await until(v.p, () => a.asked, x => x.length >= 3 && x[2]!.status, 8000);
    await v.p.waitForTimeout(800);
    const [first,again,then] = a.asked;
    check(Number(a.asked.length) === 3 && again!.body === first!.body && again!.path === first!.path && again!.match === first!.match &&
      JSON.parse(then!.body).funnel_name === "Winter", "the identical first request, then Winter", a.asked);
    await stand(v,"Winter after the lost answer",{shown:"Winter", stored:"Winter", before, eastRow});
  }));
  for (const [end,moment] of [["Enter","before the answer"],["Escape","while the board is read again"]] as const)
    it(`${at}2 ${width} (e) East opened ${moment}, then ${end}`, trial, () => run(width, "e-" + end, async v => {
      const {p} = v, a = await answers(v.s,p,mine(v)), held: (() => void)[] = [];
      let hold = false;
      // The board may be read again from the page's own address, not only from the API: hold every read the page's script sends after the rename.
      await p.route(u => u.origin === EDITOR && !/\/preview\b/.test(u.pathname), async route => {
        const r = route.request();
        if (hold && a.asked.length && r.method() === "GET" && /^(fetch|xhr)$/.test(r.resourceType())) await new Promise<void>(done => held.push(done));
        await route.fallback();
      });
      await v.load();
      const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
      const heard = p.waitForResponse(r => mine(v)(r.request().method(), new URL(r.url()).pathname), {timeout:20000});
      if (end === "Enter") a.way = "late"; else hold = true;
      await rename(v,"Autumn");
      if (end === "Enter") {
        await until(p, () => a.asked, x => x[0]?.status, 5000);
        await typeOver(v,"east","Spring");
        a.release();
        await heard;
      } else {
        await heard;
        const reads = await until(p, () => held.length, Boolean, 3000);
        check(reads, "the board is being read again after the good answer", a.asked);
        await typeOver(v,"east","Spring");
        hold = false;
        held.splice(0).forEach(done => done());
      }
      await p.waitForTimeout(1200);
      await settle(p);
      const saw = await look(v);
      check(saw.open.east && saw.shown.east === "Spring", "Spring stays open as typed", saw);
      await stand(v,"West after the good answer",{shown:"Autumn", stored:"Autumn", before, eastRow, east:"open"});
      check(a.asked.length === 1 && a.asked[0]!.status === 200, "Autumn was sent once", a.asked);
      if (end === "Enter") {
        await v.hereEast.send(() => p.keyboard.press("Enter"));
        await stand(v,"East after Enter",{shown:"Autumn", stored:"Autumn", before, eastRow:JSON.stringify(v.row(v.east)), east:"any"});
        const now = await look(v);
        check(v.row(v.east).funnel_name === "Spring" && now.shown.east === "Spring", "Spring is stored and shown", [v.row(v.east).funnel_name,now.shown]);
      } else {
        await p.keyboard.press("Escape");
        await stand(v,"East as opened after Escape",{shown:"Autumn", stored:"Autumn", before, eastRow});
        await rename(v,"Winter");
        await stand(v,"Winter after Escape",{shown:"Winter", stored:"Winter", before, eastRow});
        check(Number(a.asked.length) === 2, "one request for Winter", a.asked);
      }
      const east = writes(p).filter(w => w.path.includes("/funnels/" + v.east));
      check(east.length === (end === "Enter" ? 1 : 0), "East's own requests", east);
    }));
});

// The design of the refused board. Clear is a person's judgement; what a test can say of it: the sentence is seen.
const longName = "Walk challenge for the whole family over the winter holidays";
const root = "[data-t255-root]";
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Clear","Phone and computer"] as const;
type Rule = typeof rules[number];
async function designVisit(width: number, slug: string, name: string) {
  const v = await stage(width);
  try {
    await v.load();
    const before = await look(v);
    await v.there();
    await rename(v,name);
    await until(v.p, () => look(v), l => l.lines, 2500);
    await settle(v.p);
    // As it stands after the press: nobody has scrolled back.
    const said = line(v.p,LINE), sight = await said.count() === 1 ? await notWhole(said) : "LINE stands there " + await said.count() + " times";
    await picture(v.p,slug);
    await js(v.p, `(() => { const t=T128;document.querySelector('${board}').setAttribute("data-t255-root","");
      for(const c of t.cards([${JSON.stringify(WINTER)}])) c.head.setAttribute("data-t255-word","");
      for(const e of t.ownLines([${JSON.stringify(WINTER)}])) e.setAttribute("data-t255-word",""); })()`);
    await toTop(v.p.locator(root));
    return {...v, before, sight, slug, name};
  } catch (e) { await v.close(); throw e; }
}
type View = Awaited<ReturnType<typeof designVisit>>;
const region: Region = { root, tabs:["Screens","Look","Logic","Data","Launch"], tabsAt:".lg-qtabs .lg-qgroup",
  content:"[data-t255-word],.lg-sc-name,[data-funnel-name],[role=alert],[data-qr-name]" };
async function unique(p: Page) {
  const names = await visible(p,root+" :is([data-funnel-name], [data-add-rule], [data-add-funnel], [data-qr-name])").allInnerTexts();
  return [...twice(await labels(p,root)),...twice(names)];
}
// Routing rules stand there untouched: only its card (9 px corners, a long name with an ellipsis) is left out, by its place.
async function measured(v: View) {
  const card = await js<{only:boolean;cut:string[]}>(v.p, `(() => { const t=T128,area=document.querySelector("${root}");
    const nine=t.q("button,[role=button]",area).filter(e=>getComputedStyle(e).borderTopLeftRadius==="9px");
    return {only:nine.length>0 && nine.every(e=>e.matches("[data-qr-open]")), cut:t.q("[data-qr-name]",area).filter(e=>e.parentElement.title===t.text(e)).map(t.text)}; })()`);
  const edge = "stands past the edge: ";
  const shared = (await judge(v.p,region)).filter(f => !(f.rule === "Look" && f.says === "corner 9px instead of 7: button" && card.only) &&
    !(f.rule === "Phone and computer" && f.says.startsWith(edge) && card.cut.some(n => n.startsWith(f.says.slice(edge.length)))));
  return [...shared,...await own(v),...await unique(v.p)];
}
async function own(v: View): Promise<Finding[]> {
  const now = await look(v), out: Finding[] = v.sight ? [{rule:"Clear", says:"after the press LINE isn't whole in sight: " + v.sight}] : [];
  if (!same(v.before.east,now.east,v.width===1280)) out.push({rule:"Minimal", says:"East's column moved: " + JSON.stringify([v.before.east,now.east])});
  if (now.shown.west !== v.name) out.push({rule:"Clear", says:"West's column shows " + now.shown.west});
  return [...out,...await js<Finding[]>(v.p, `(() => { ${eyes(v)}
    const out=[], say=(rule,says,got)=>out.push({rule,says:says+" — saw "+JSON.stringify(got)}), phone=innerWidth===390, css=getComputedStyle, box=t.box;
    const head=t.q(".lg-editor-head")[0], items=head?t.q("button,a,[role=button]",head):[];
    const top=[/back|quotes|‹/i,/preview|▶/i,/^publish$/i,/^save$/i].map(re=>items.find(e=>re.test(t.spoken(e))||re.test(e.innerText.trim())));
    if(top.some(e=>!e)) say("Funnel editor","expected Back, Preview, Publish, Save",items.map(t.spoken));
    const rail=t.rail(), order=[E,W,rail].map(e=>e&&box(e));
    if(order.some(b=>!b)) say("Minimal","East, West and Routing rules",order);
    else if(order.some((b,i)=>i && (phone ? b.top<order[i-1].bottom-1 : b.left<order[i-1].right-1))) say("Phone and computer","East, West, Routing rules in this order",order);
    for(const e of t.q("[data-default-chip],[data-theme-picker],[data-template-picker]",root)) {const s=css(e);
      if(s.fontSize!=="10.5px" || s.fontWeight!=="600" || s.padding!=="2px 8px") say("Look","round label",[t.own(e),s.fontSize,s.fontWeight,s.padding])}
    for(const e of t.q("[data-funnel-name],.lg-sc-name",root))
      if(e.scrollWidth>e.clientWidth+1 && (css(e).textOverflow!=="ellipsis" || !e.title.includes(t.text(e)))) say("Phone and computer","a cut name needs an ellipsis and its whole title",[t.text(e),e.title]);
    const hits=t.at(LINE), e=hits[0];
    if(hits.length!==1 || !W.contains(e)) {say("Words","expected LINE once in West's column",hits.length);say("Clear","nothing says why the name isn't stored",W.innerText);return out}
    const s=css(e), b=box(e), range=document.createRange();range.selectNodeContents(e);
    const rows=new Set([...range.getClientRects()].filter(r=>r.width>1).map(r=>Math.round(r.top))).size;
    const ink=[s.fontFamily,s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.backgroundImage];
    if(!/^["']?Inter/.test(s.fontFamily) || s.fontSize!=="11.5px" || s.fontWeight!=="600" || t.rgb(s.color)!=="#c0392b" || t.rgb(s.backgroundColor) || s.backgroundImage!=="none") say("Look","LINE's type, ink or ground",ink);
    if(rows<1 || rows>2 || e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1 || b.left<box(W).left || b.right>box(W).right || b.left<0 || b.right>innerWidth) say("Phone and computer","LINE whole on at most two lines",[rows,b]);
    if(!between(e)) say("Minimal","LINE between West's head and its first page",b);
    const near=t.q("*",W).filter(x=>!x.contains(e) && !e.contains(x) && (t.own(x) || x.matches("button,input,select,img,[data-page-card]"))).map(box);
    const over=near.filter(r=>r.top<b.bottom-1 && r.bottom>b.top+1 && r.left<b.right-1 && r.right>b.left+1), mid=(b.top+b.bottom)/2;
    const gaps=[b.top-Math.max(...near.filter(r=>(r.top+r.bottom)/2<mid).map(r=>r.bottom)), Math.min(...near.filter(r=>(r.top+r.bottom)/2>mid).map(r=>r.top))-b.bottom];
    if(over.length || gaps.some(g=>!(g>=2.5 && g<=16.5))) say("Minimal","LINE 3 to 16 px clear above and below",[gaps,over]);
    return out;
  })()`)];
}
const htmlPlants = {
  Words:["a four word label","<label>Four words on label</label>"], Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a slider","<input type='range'>"],
  "Phone and computer":["clipped words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
async function prove(v: View, rule: Rule) {
  const {p} = v, where = v.slug + " " + v.width;
  if (rule in htmlPlants) {
    const [what,html] = htmlPlants[rule as keyof typeof htmlPlants], before = JSON.stringify(await measured(v));
    const put = `(() => {const d=document.createElement("div");d.id="t255-fault";d.innerHTML=${JSON.stringify(html)};document.querySelector("${root}").prepend(d)})()`;
    check(await breakIt(p,region,rule,where+" "+what,put,'document.getElementById("t255-fault").remove()'),rule+" missed "+what,where);
    check(JSON.stringify(await measured(v)) === before, "the page reads as before after " + what, where);
  }
  const change = async (what: string, code: string) => {
    const read = async () => [...await own(v),...await unique(p)], before = await read();
    await js(p, `(() => { ${eyes(v)} const area=root,undo=[],line=t.at(LINE)[0];window.__t255restore=()=>undo.reverse().forEach(f=>f());
      const css=(e,k,x)=>{const old=e.getAttribute("style");undo.push(()=>old===null?e.removeAttribute("style"):e.setAttribute("style",old));
        e.style.setProperty("transition","none","important");e.style.setProperty(k,x,"important")};
      ${code} })()`);
    let red: Finding|undefined, got: Finding[] = [];
    try { await settle(p); got = await read(); red = got.find(f => f.rule === rule && !before.some(b => b.says === f.says)); }
    finally { await js(p,"window.__t255restore()"); await settle(p); }
    check(red, rule + " missed " + what, got);
    noteBreak(rule, where + " " + what, red.says);
    check(JSON.stringify(await read()) === JSON.stringify(before), "the page reads as before after " + what, where);
  };
  if (rule === "Funnel editor") await change("hide Publish",'css(t.press(/^Publish$/i,t.q(".lg-editor-head")[0])[0],"display","none")');
  if (rule === "One place") await change("two Priority labels",`for(let i=0;i<2;i++){const l=document.createElement("label");l.textContent="Extra priority";area.append(l);undo.push(()=>l.remove())}`);
  if (rule === "Minimal") await change("East 30 px lower",'css(E,"position","relative");css(E,"top","30px")');
  if (!(await look(v)).lines) return; // without LINE the rule is red already; nothing to break on it
  if (rule === "Words") await change("LINE reworded",'const n=line.firstChild,old=n.data;n.data="Conflict 412";undo.push(()=>{n.data=old})');
  if (rule === "Look") await change("blue LINE",'css(line,"color","blue")');
  if (rule === "Minimal") await change("LINE 32 px higher",'css(line,"position","relative");css(line,"top","-32px")');
  if (rule === "Clear") await change("LINE hidden",'css(line,"visibility","hidden")');
  if (rule === "Phone and computer") await change("LINE clipped",'css(line,"height","5px");css(line,"overflow","hidden")');
}
for (const width of [390,1280]) describe(width + "px", () => {
  describe("screens-funnel", () => {
    let v: View;
    beforeAll(async () => { v = await designVisit(width,"screens-funnel","Autumn"); }, 60_000);
    afterAll(async () => { await v?.close(); });
    for (const rule of rules) it("Design " + rule + " screens-funnel " + width, trial, async () => {
      const bad = (await measured(v)).filter(f => f.rule === rule);
      await prove(v,rule);
      check(!bad.length, rule + " screens-funnel " + width, bad);
    });
  });
  it("Design fullest " + width, trial, async () => {
    const v = await designVisit(width,"fullest",longName);
    try { const bad = await measured(v); check(!bad.length, "fullest " + width, bad); } finally { await v.close(); }
  });
});
