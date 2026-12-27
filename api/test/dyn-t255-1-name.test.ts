import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, next, openStage, words, type Page } from "./helpers/t39-stage";
import { EYES, WINTER, askDelete, enter, item, js, nameIt, openEdit, openMenu, remove, save, startWorld, until, type RuleBoard } from "./helpers/dyn-t128-page";
import { LINE, check, clear, output, priority, refused, requests, trial, withEvidence, type Place } from "./helpers/dyn-t228";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const board = '[data-insp-entry="fn-board"]';
const shared = '[data-sec-chip][data-chip-scope="shared"] .lg-sc-name';
const sections = ["Welcome", "Details", "Family budget", "Finish", "Extra", "Spare"];
const visible = (p: Page, css: string) => p.locator(css).filter({visible:true});
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for(const a of document.getAnimations()) if(a instanceof CSSTransition) a.finish();
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
})()`);

const longName = "Walk challenge for the whole family over the winter holidays";
async function stage(width: number, long = false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const ids: Record<string,string> = {};
    for (const [i, name] of sections.entries())
      ids[name] = await s.section(name, [words(name,i+1), next(i+1)], {activity:"Insurance", vertical:"Home"});
    const q = await s.send("POST", "/quotes", {quote_name:long ? longName : "Cover", funnel_name:long ? longName : "East", status:"draft", activity:"Insurance", verticals:["Home"]});
    const base = "/quotes/" + q.public_id, path = base + "/shared-page";
    if (!(await s.send("GET", path)).shared_page) await s.send("POST", path, {});
    const slots = (...names:string[]) => names.map(n => ({kind:"fixed", section_id:ids[n]}));
    await s.send("PUT", path, {slots:slots("Welcome")});
    await s.pages(q.funnels[0].variants[0].public_id, [ids.Details!, ids["Family budget"]!]);
    const west = await s.send("POST", base + "/funnels", {funnel_name:"West"});
    await s.pages(west.variants[0].public_id, [ids.Finish!]);
    const rule = await s.send("POST", base + "/routing-rules", {rule_name:WINTER, priority:1, feed_name:"winter",
      conditions_json:{groups:[{field:"utm_source", op:"eq", value:"facebook"}]}});
    const p = await s.open(width, width===390 ? 844 : 900);
    await p.addInitScript(EYES);
    p.setDefaultTimeout(5000);
    p.setDefaultNavigationTimeout(12000);
    const here = requests(p);
    const w: RuleBoard = {page:p, asked:p.asked, accept:true, names:()=>[WINTER,"Snow"]};
    const load = async (first:boolean) => {
      if (p.url() === "about:blank") await p.goto(EDITOR + "/admin/leadgen" + base + "/edit");
      else await p.reload();
      await visible(p, board + " [data-funnel-col]").first().waitFor({timeout:10000});
      if (first) {
        await visible(p, board + " [data-insp-tab-btn]").filter({hasText:/^\s*First page\s*$/}).click();
        await visible(p, shared).first().waitFor();
      } else await p.getByText(WINTER, {exact:false}).or(p.getByText("Snow", {exact:false})).filter({visible:true}).first().waitFor();
      await settle(p);
    };
    const read = async () => {
      const rules = s.db.prepare("SELECT * FROM leadgen_quote_routing_rules WHERE quote_id = ? ORDER BY id").all(q.id);
      const page = (await s.send("GET",path)).shared_page;
      return {rules, page};
    };
    const addSpare = () => s.send("PUT", path, {slots:slots("Welcome","Spare")});
    const change = (snow:boolean) => s.send("PATCH", "/routing-rules/" + rule.public_id, snow ? {rule_name:"Snow"} : {priority:5});
    return { s, p, w, width, here, ids, read, change, addSpare, load, close };
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof stage>>;

async function picker(v: Visit) {
  const {p, width} = v;
  const spot = visible(p, "[data-shared-page-card] .lg-page-num").first();
  if (width === 390) await spot.tap(); else await spot.hover();
  await settle(p);
  await visible(p,"[data-add-shared-section]").click();
  await visible(p,".lg-section-list-menu").getByText(/^Extra$/).first().waitFor();
  await settle(p);
}
async function add(v: Visit, name:string) {
  await picker(v);
  await visible(v.p,".lg-section-list-menu").getByText(name, {exact:true}).first().click();
}
async function drawn(v: Visit, want: string[]) {
  const seen = await until(v.p, () => visible(v.p, shared).allInnerTexts(), a => a.join() === want.join());
  check(seen.join() === want.join(), "First page redraw " + JSON.stringify(want), seen);
  await settle(v.p);
}
async function stored(v: Visit, name: string | null, rank: number, names = ["Welcome"]) {
  const {rules,page} = await v.read(), r = rules[0] as Record<string,unknown> | undefined;
  const slots = page.slots.map((slot: {kind:string; candidates:{section_id:string}[]}) =>
    slot.kind === "fixed" && slot.candidates.length === 1 ? slot.candidates[0]!.section_id : slot);
  check((name === null ? !rules.length : rules.length === 1 && r?.rule_name === name && r.priority === rank && r.status === "active" && r.feed_name === "winter") &&
    JSON.stringify(slots) === JSON.stringify(names.map(n => v.ids[n])), "store " + JSON.stringify({name,rank,names}), {rules,page});
}

type Timing = "FIRST" | "MEANWHILE" | "EXTRA LOOKUP";
interface Entry {
  label:string; place:Place; snow?:boolean;
  there(v: Visit):Promise<unknown>;
  press(v: Visit):Promise<unknown>;
  done(v: Visit):Promise<void>;
}
const PLACES: Entry[] = [
  {label:"a Priority / Priority", place:"edit", there:v=>v.change(false), press:v=>save(v.p), done:v=>stored(v,WINTER,3)},
  {label:"b Priority / name", place:"edit", snow:true, there:v=>v.change(true), press:v=>save(v.p), done:v=>stored(v,"Snow",3)},
  {label:"c Delete / Priority", place:"card", there:v=>v.change(false), press:v=>remove(v.w,WINTER), done:v=>stored(v,null,0)},
  {label:"d Extra / Spare", place:"first", there:v=>v.addSpare(), press:v=>add(v,"Extra"), done:v=>stored(v,WINTER,1,["Welcome","Spare","Extra"])},
];
async function race(v:Visit, entry:Entry, timing:Timing) {
  const {s,p,here} = v, {place,snow} = entry, first = place === "first";
  const open = async (name:string) => {
    await v.load(first);
    await clear(p);
    if (place === "edit") { await openEdit(v.w,name); await priority(p,3); }
    return (await output(p,place,name)).red;
  };
  const before = await open(WINTER);
  let snapshot = "", failure:unknown;
  const there = async () => {
    await entry.there(v);
    await stored(v,snow ? "Snow" : WINTER,first || snow ? 1 : 5,first ? ["Welcome","Spare"] : ["Welcome"]);
    snapshot = JSON.stringify(await v.read());
  };
  if (timing === "FIRST") await there();
  else {
    const trace: unknown[] = [];
    s.hook.gate = async ({method,path,sql,binds}) => {
      if (!/^(POST|PUT|DELETE|PATCH)$/.test(method) || !/\/(routing-rules|shared-page)\b/.test(path)) return;
      trace.push({sql,binds});
      if (timing === "EXTRA LOOKUP" ? !(/\bFROM\s+leadgen_sections\b/i.test(sql) && binds.includes(v.ids.Extra)) :
        !/^\s*(INSERT|UPDATE|REPLACE|DELETE)\b/i.test(sql)) return;
      s.hook.gate = null; // the stage's own send must run to completion before this statement
      try { await there(); } catch (e) { failure = e; throw e; }
    };
    try { await here.send(() => entry.press(v), true); }
    finally {
      if (failure) throw failure;
      check(snapshot, timing + " did not intercept here",trace);
    }
  }
  for (let attempt=1;attempt<=2;attempt++) {
    if (attempt === 2 || timing === "FIRST") await here.send(() => entry.press(v),true);
    const actual = await v.read();
    check(JSON.stringify(actual) === snapshot, "refusal changed there’s stored data on attempt " + attempt, actual);
    await refused(p, place, before, place === "edit" ? "3" : undefined);
    here.quiet();
  }
  here.resume();
  const fresh = await open(snow ? "Snow" : WINTER);
  await here.send(() => entry.press(v));
  await entry.done(v);
  if (first) await drawn(v,["Welcome","Spare","Extra"]);
  await clear(p,fresh);
}

for (const width of [390,1280]) describe(width + "px", () => {
  for (const entry of PLACES) {
    const times: Timing[] = ["FIRST","MEANWHILE"];
    if (entry.place === "first") times.push("EXTRA LOOKUP");
    for (const timing of times) it("T255.1 row 1 " + entry.label + " " + timing,trial,async () => {
      const v = await stage(width);
      try { await withEvidence(v.p,"places-" + entry.label[0] + "-" + timing.replace(" ","-"),() => race(v,entry,timing)); }
      finally { await v.close(); }
    });
  }
  it("T255.1 row 2 Extra then Spare in one window",trial, async () => {
    const v = await stage(width);
    try { await withEvidence(v.p,"places-alone",async () => {
      await v.load(true);
      const before = (await output(v.p,"first")).red, names = ["Welcome"];
      for (const name of ["Extra","Spare"]) {
        await v.here.send(() => add(v,name));
        names.push(name);
        await drawn(v,names);
        await stored(v,WINTER,1,names);
        await clear(v.p,before);
      }
    }); } finally { await v.close(); }
  });
});

// Used surfaces have pictures only. The Edit form is the only draft here.
// The board stores a pick immediately, and the task excludes new pages,
// new rules, lost replies and the shared page's engine refusal.
type Screen = "routing" | "rule-edit" | "first" | "picker" | "rule-menu";
const root = "[data-t228-root]";
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const tabs = ["Screens","Look","Logic","Data","Launch"];
const reset = (p:Page) => p.evaluate(`(() => {
  window.scrollTo(0,0);
  for(const e of T128.q("body *")) if(e.scrollTop || e.scrollLeft) e.scrollTo(0,0);
})()`);
const columns = "[data-shared-col],[data-funnel-col],.lg-board-right";
type CardSize = {bottom:number; height:number; scrollHeight:number; clientHeight:number};
const cardSizes = `T128.q("${columns}").map(e=>({
  bottom:T128.box(e).bottom, height:T128.box(e).height, scrollHeight:e.scrollHeight, clientHeight:e.clientHeight
}))`;

async function designVisit(width:number, screen:Screen, state:string) {
  const first = screen === "first" || screen === "picker";
  const v = first ? await stage(width,state==="long") : null;
  const w = v ? null : await startWorld(width,{none:state==="empty",many:screen==="routing" && !state,long:state==="long"});
  const p = v ? v.p : w!.page;
  const close = async () => v ? v.close() : w!.close();
  const names = w?.names() ?? [WINTER];
  let baseline:CardSize[] = [];
  try {
    if (v) await v.load(true);
    else await enter(w!);
    await reset(p);
    if (v) {
      await settle(p);
      baseline = await js<CardSize[]>(p,cardSizes);
      if (screen === "picker") await picker(v);
      if (state === "conflict") {
        await p.route("**/shared-page", route => route.request().method()==="GET" ? route.fallback() :
          route.fulfill({status:412,json:{error:"zebra"}}));
        await add(v,"Extra");
      }
    } else if (w) {
      if (screen === "rule-menu") {
        if (state === "delete") await askDelete(w,WINTER);
        else await openMenu(w,WINTER);
      } else if (screen === "rule-edit" || state === "saved") {
        await openEdit(w,names[0]);
        if (state && state !== "long") await nameIt(p,state === "local" ? "" : "Winter two");
        if (state === "local" || state === "server" || state === "conflict" || state === "sending" || state === "saved") {
          if (state === "server") w.answer = {as:"400",times:1};
          if (state === "conflict") await p.route("**/routing-rules/**", route => route.request().method()==="GET" ? route.fallback() :
            route.fulfill({status:412,json:{error:"zebra"}}));
          if (state === "sending") w.hold = true;
          await save(p);
          if (state === "sending") {
            check(await until(p,()=>w.held.length,Boolean), "waiting for held reply", w.writes);
            await nameIt(p,"Winter three");
          }
          if (state === "saved") {
            names.push("Winter two");
            await p.getByText(/Winter two/).filter({visible:true}).first().waitFor();
          }
        }
      } else if (state === "conflict") {
        await p.route("**/routing-rules/**", route => route.request().method()==="GET" ? route.fallback() :
          route.fulfill({status:412,json:{error:"zebra"}}));
        await item(w,"Enabled",WINTER);
      }
    }
    if (["local","server","conflict"].includes(state))
      await until(p, async () => (await output(p,"edit")).red.length, Boolean, 1600);
    if (screen !== "picker" && screen !== "rule-menu") {
      await reset(p);
      await js(p,`(() => {
        const t=T128, area=${screen==="first" ? 't.q(\''+board+'\')[0]' : screen==="routing"?"t.rail()":"t.panel()"};
        area?.setAttribute("data-t228-root","");
        for(const c of t.cards(${JSON.stringify(names)})) c.head.setAttribute("data-t228-word","");
        for(const e of t.ownLines(${JSON.stringify(names)})) e.setAttribute("data-t228-word","");
      })()`);
      if (screen==="routing" && width===390) await p.locator(root).evaluate((e:any)=>e.scrollIntoView({block:"start"}));
    }
    await settle(p);
    const slug = "screens-" + screen + (state ? "-" + state : "");
    await picture(p,slug);
    return {p,close,screen,state,slug,width,names,baseline};
  } catch (e) { await close(); throw e; }
}
type View = Awaited<ReturnType<typeof designVisit>>;

const region = (v:View):Region => ({
  root, tabs, tabsAt:".lg-qtabs .lg-qgroup", fits:v.screen==="rule-edit",
  content:"[data-t228-word],.lg-sc-name,[data-funnel-name],[role=alert],[data-qr-name]",
});

async function unique(p:Page) {
  const words = await visible(p,root+" :is([data-funnel-name], [data-sec-chip] .lg-sc-name, [data-add-rule], [data-add-funnel], [data-qr-name], [data-qr-save], [data-qr-match])").allInnerTexts();
  return [...twice(await labels(p,root)),...twice(words)];
}

// The shared judge sees an HTML button and the intrinsic width of a
// span. The painted control here is the entire card. Reconcile only
// those two diagnoses, and only after identifying the actual elements.
// own() measures their corners, clipping box and title independently.
async function measured(v: View) {
  const shared = await judge(v.p,region(v));
  const cards = await js<{onlyCards:boolean;cut:string[]}>(v.p,`(() => {
    const t=T128, area=document.querySelector("${root}");
    const nine=t.q("button,[role=button]",area).filter(e=>getComputedStyle(e).borderTopLeftRadius==="9px");
    const cut=t.q("[data-qr-name]",area).filter(e=>{
      const line=e.parentElement;
      return line.title===t.text(e) && getComputedStyle(line).textOverflow==="ellipsis" &&
        getComputedStyle(line).overflowX==="hidden" && line.scrollWidth>line.clientWidth+1;
    });
    return {onlyCards:nine.length>0 && nine.every(e=>e.matches("[data-qr-open]")),cut:cut.map(t.text)};
  })()`);
  const rest = shared.filter(f=>{
    if (f.rule==="Look" && f.says==="corner 9px instead of 7: button" && cards.onlyCards) return false;
    const edge = "stands past the edge: ";
    if (f.rule==="Phone and computer" && f.says.startsWith(edge) && cards.cut.some(n=>n.startsWith(f.says.slice(edge.length)))) return false;
    return true;
  });
  return [...rest,...await own(v),...await unique(v.p)];
}
// Locate the condition by its inputs, independently of the button caption.
const conditionRows = `
  const inputs=e=>t.q("select,input,textarea,[role=combobox]",e);
  const rows=new Set();
  for(const field of t.q("select",area)){
    for(let row=field.parentElement;row && row!==area;row=row.parentElement){
      if(inputs(row).length===3 && t.q("button",row).length){
        rows.add(row);break;
      }
    }
  }
`;
const own = (v:View) => js<Finding[]>(v.p,`(() => {
  const result=[], say=(rule,says,got)=>result.push({rule,says:says+" — saw "+JSON.stringify(got)});
  const t=T128, box=t.box, style=getComputedStyle, screen=${JSON.stringify(v.screen)}, state=${JSON.stringify(v.state)};
  const area=document.querySelector("${root}"), names=${JSON.stringify(v.names)}, phone=innerWidth===390;
  const head=t.q(".lg-editor-head")[0], actions=[/back|quotes|‹/i,/preview|▶/i,/^publish$/i,/^save$/i];
  const items=head?t.q("button,a,[role=button]",head):[], controls=actions.map(re=>items.find(e=>re.test(t.spoken(e)) || re.test(e.innerText.trim())));
  if (controls.some(e=>!e)) say("Funnel editor","expected Back, Preview, Publish, Save",items.map(t.spoken));
  else {
    const mid=controls.map(e=>box(e).top+box(e).height/2);
    if(Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","top buttons on different lines",mid);
  }
  if(!area?.checkVisibility()) {say("Minimal","missing screen",document.body.innerText);return result;}
  const red=t.at(${JSON.stringify(LINE)}), cols=t.q("[data-funnel-col]"), rail=t.rail();
  const corners=e=>["TopLeft","TopRight","BottomLeft","BottomRight"].map(k=>style(e)["border"+k+"Radius"]);
  const within=(b,a)=>b.top>=a.top-1 && b.bottom<=a.bottom+1 && b.left>=a.left-1 && b.right<=a.right+1;
  if(screen!=="rule-edit") for(const card of t.q("[data-qr-open]",area)){
    if(corners(card).some(x=>x!=="9px")) say("Look","rule card corners",corners(card));
    const n=t.q("[data-qr-name]",card)[0], line=n?.parentElement;
    if(line && line.scrollWidth>line.clientWidth+1 && (line.title!==t.text(n) ||
      style(line).textOverflow!=="ellipsis" || style(line).overflowX==="visible" || !within(box(line),box(card))))
      say("Phone and computer","cut rule name needs ellipsis inside card and full title",[t.text(n),line.title,box(line)]);
  }
  if(screen==="routing"){
    const cards=t.read(names), on=cards.filter(c=>c.state==="On").length;
    if(cards.length!==names.length-(state==="saved"?1:0) || (!state && on!==5) ||
      cards.some(c=>!c.state || !c.line || !/\\d/.test(c.says) || (c.cut && !c.title.includes(c.name))))
      say("Minimal","priority, name, state, condition and action on each rule",cards);
    if(!state && (box(area).height>innerHeight || !phone && box(area).bottom>innerHeight+1))
      say("Minimal","seven rules do not fit", [box(area),scrollY,area.scrollTop]);
  }
  if(screen==="rule-edit") {
    let shade=area.parentElement;
    while(shade && !t.rgb(style(shade).backgroundColor)) shade=shade.parentElement;
    if(!shade || style(shade).backgroundColor!=="rgba(26, 31, 54, 0.42)") say("Look","shade behind Edit",shade && style(shade).backgroundColor);
    const fields=[t.field(/^Rule name/)?.value,t.q('[data-qr-modal-priority]',area)[0]?.value,t.bar().map(b=>b.name),t.readConditions(),t.actions().tag];
    if(fields[0]==null || !fields[1] || fields[2].length!==2 || !fields[3].length || fields[4]?.value!=="winter")
      say("Minimal","Rule name, Priority, Match, condition and stored action",fields);
    if((state==="typed" && fields[0]!=="Winter two") || (state==="sending" && fields[0]!=="Winter three"))
      say("Minimal","draft not visible",fields);
    const refusal=state==="local"?"Enter a rule name.":state==="server"?"Not saved. Try again.":"";
    if(refusal && (!t.q("*",area).some(e=>t.own(e)===refusal && t.rgb(style(e).color)==="#c0392b") || /zebra/.test(area.innerText)))
      say("Words","expected "+refusal,area.innerText);
    ${conditionRows}
    if(!rows.size || rows.size!==fields[3].length){
      const seen=t.q("select,input,button",area).map(e=>[e.tagName,e.className,t.own(e),e.parentElement.className]);
      say("Words","expected a Remove button per condition",seen);
      say("Phone and computer","expected field, comparison, value and Remove together",seen);
    }
    for(const row of rows){
      const buttons=t.q("button",row), remove=buttons[0];
      if(buttons.length!==1 || remove.innerText.trim()!=="Remove")
        say("Words","condition button must say Remove",buttons.map(b=>b.innerText));
      const s=style(remove), ink=[s.fontFamily,s.fontSize,s.fontWeight,s.color,s.backgroundColor];
      if(!/^["']?Inter["']?(,|$)/.test(s.fontFamily) || s.fontSize!=="11.5px" || s.fontWeight!=="600" ||
        t.rgb(s.color)!=="#c0392b" || t.rgb(s.backgroundColor) || s.backgroundImage!=="none")
        say("Words","Remove in Inter 11.5 px 600 red without ground",ink);
      let group=row;
      while(group!==area && !t.rgb(style(group).backgroundColor)) group=group.parentElement;
      const parts=[...inputs(row),remove].map(box), bounds=box(group), b=box(remove);
      const lines=[];
      for(const part of [...parts].sort((a,b)=>a.top-b.top)){
        if(!lines.length || part.top>=lines.at(-1)) lines.push(part.bottom);
        else lines[lines.length-1]=Math.min(lines.at(-1),part.bottom);
      }
      if(t.rgb(style(group).backgroundColor)!=="#f7f9fc" || parts.some(p=>!within(p,bounds)) || lines.length!==(phone?2:1))
        say("Phone and computer","condition in one light box on "+(phone?"two lines":"one line"),
          {lines:lines.length,ground:style(group).backgroundColor,bounds,parts});
      const peers=[...inputs(group),...t.q("button",group).filter(e=>e!==remove)];
      const gaps=peers.map(box).map(p=>Math.max(b.left-p.right,p.left-b.right,b.top-p.bottom,p.top-b.bottom));
      const range=document.createRange(); range.selectNodeContents(remove);
      const text=[...range.getClientRects()].filter(r=>r.width>0);
      if(gaps.some(g=>g<3) || !text.length || text.some(r=>!within(r,b)) ||
        remove.scrollWidth>remove.clientWidth+1 || remove.scrollHeight>remove.clientHeight+1 ||
        !within(b,box(area)) || b.left<0 || b.top<0 || b.right>innerWidth || b.bottom>innerHeight ||
        [b.left+4,b.right-4,(b.left+b.right)/2].some(x=>[b.top+3,b.bottom-3,(b.top+b.bottom)/2].some(y=>!remove.contains(document.elementFromPoint(x,y)))))
        say("Phone and computer","Remove whole and clear of neighbouring controls",{gaps,b,text});
    }
  }
  if(screen==="first"){
    const chip=t.q('${shared}',area)[0];
    if(!chip || cols.length<2 || !rail) say("Minimal","shared page, funnels and Routing rules",area.innerText);
    else {
      if(phone){
        const sharedCard=t.q("[data-shared-col]",area), add=t.q("[data-add-funnel]",area);
        const boxes=[...sharedCard,...red,...cols,...add,rail].map(e=>{
          const {top,bottom}=box(e);return {top,bottom};
        });
        if(sharedCard.length!==1 || add.length!==1 || red.length!==(state==="conflict"?1:0) ||
          boxes.some((b,i)=>i && b.top<boxes[i-1].bottom))
          say("Phone and computer","expected shared page, LINE if refused, funnels, + Funnel, Routing rules in order",
            {shared:sharedCard.length,lines:red.length,add:add.length,boxes});
      } else {
        const boxes=[chip,...cols,rail].map(box);
        if(boxes.some((b,i)=>i && b.left<boxes[i-1].right-1))
          say("Phone and computer","shared page, funnels, rules out of order",boxes);
      }
      if(state==="conflict"){
        const before=${JSON.stringify(v.baseline)}, after=${cardSizes}, ends=after.map(c=>c.bottom);
        const saw={before,after,scrollY,scrollTop:area.scrollTop};
        if(after.length!==before.length || after.length!==cols.length+2)
          say("Minimal","expected the same shared page, funnels and Routing rules with LINE",saw);
        else if(phone){
          if(after.some((c,i)=>c.height>before[i].height+1))
            say("Minimal","cards grew with LINE",after.map((c,i)=>[before[i].height,c.height]));
        } else {
          if(Math.max(...ends)-Math.min(...ends)>1) say("Minimal","card bottoms more than 1 px apart with LINE",saw);
          if(after.some((c,i)=>c.bottom>before[i].bottom+23)) say("Minimal","card bottom over 23 px lower with LINE",saw);
          if(after.some((c,i)=>c.scrollHeight>c.clientHeight && before[i].scrollHeight<=before[i].clientHeight))
            say("Minimal","card started scrolling with LINE",saw);
        }
      }
    }
    for(const e of [...t.q("*",area),...t.q(".lg-editor-title",head)]) {
      const s=style(e);
      if(e.matches("[data-default-chip],[data-ab-badge],[data-theme-picker],[data-template-picker]") &&
        (s.fontSize!=="10.5px" || s.fontWeight!=="600" || s.padding!=="2px 8px"))
        say("Look","round label", [t.own(e),s.fontSize,s.fontWeight,s.padding]);
      if(e.matches(".lg-editor-title,.lg-sc-name,[data-funnel-name]") && e.scrollWidth>e.clientWidth+1 &&
        (s.textOverflow!=="ellipsis" || !e.title.includes(t.text(e)))) say("Phone and computer","cut name needs ellipsis and title",[t.text(e),e.title]);
    }
  }
  if(state==="conflict"){
    if(red.length!==1 || !area.contains(red[0])) say("Words","expected LINE once inside this screen",area.innerText);
    else {
      const e=red[0], b=box(e), s=style(e), range=document.createRange(); range.selectNodeContents(e);
      const rows=new Set([...range.getClientRects()].filter(r=>r.width>1).map(r=>Math.round(r.top))).size;
      const got=[s.fontFamily,s.fontSize,s.fontWeight,s.color,s.backgroundColor,rows,b];
      if(!/Inter/.test(s.fontFamily) || s.fontSize!=="11.5px" || s.fontWeight!=="600" || t.rgb(s.color)!=="#c0392b" || t.rgb(s.backgroundColor))
        say("Look","LINE ink, type or ground",got);
      if((screen==="routing"?rows!==2:rows<1 || rows>(phone?2:1)) || !within(b,box(area)) || e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1)
        say("Phone and computer","LINE rows or clipping",got);
      if(screen==="routing"){
        const c=t.card(names[0],names), above=c && t.q("*",c).filter(x=>t.own(x).includes("→") || /→/.test(x.innerText) && !x.contains(e)).pop();
        const gap=above && b.top-box(above).bottom;
        if(!c?.contains(e) || !within(b,box(c)) || gap==null || gap<3 || gap>16) say("Minimal","LINE below summary in card",[gap,b,c && box(c)]);
      } else if(screen==="rule-edit"){
        const actions=t.press(/^(Save rule|Cancel)$/,area);
        if(actions.length!==2 || actions.some(x=>box(x).bottom>b.top+1)) say("Minimal","LINE below Cancel and Save rule",[b,actions.map(box)]);
      } else {
        // The line precedes the funnels. Shared first page is above
        // that line on a phone and alongside it on a computer.
        const gaps=[Math.min(...cols.map(x=>box(x).top))-b.bottom];
        const shared=t.q("[data-shared-col]")[0];
        if(phone && shared) gaps.push(b.top-box(shared).bottom);
        if(gaps.some(g=>g<3 || g>16) || b.top<0 || b.bottom>innerHeight)
          say("Minimal","LINE in sight above funnels",[gaps,b,scrollY,area.scrollTop]);
      }
    }
  }
  return result;
})()`);

const plants = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a slider","<input type='range'>"],
  "Phone and computer":["clipped words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
async function prove(v:View, rule:Rule) {
  const {p,slug,width,screen,state} = v, where = slug + " " + width;
  if(rule in plants) {
    const [what,html] = plants[rule as keyof typeof plants];
    const put = `(() => {const d=document.createElement("div");d.id="t228-fault";d.innerHTML=${JSON.stringify(html)};document.querySelector("${root}").prepend(d)})()`;
    check(await breakIt(p,region(v),rule,where+" "+what,put,'document.getElementById("t228-fault").remove()'),rule+" missed "+what,where);
  }
  const change = async (why:string,code:string) => {
    const measure = () => rule==="One place" ? unique(p) : own(v);
    const before = (await measure()).map(f=>f.says);
    await js(p,`(() => {
      const t=T128,area=document.querySelector("${root}"), undo=[];
      window.restore228=()=>undo.reverse().forEach(f=>f());
      const css=(e,k,value)=>{const old=e.getAttribute("style");undo.push(()=>old===null?e.removeAttribute("style"):e.setAttribute("style",old));
        e.style.setProperty("transition","none","important");e.style.setProperty(k,value,"important")};
      ${code}
    })()`);
    try {
      await settle(p);
      const got = await measure(), red = got.find(f=>f.rule===rule && !before.includes(f.says));
      check(red,rule+" missed "+why,got);
      noteBreak(rule,where+" "+why,red.says);
    } finally { await js(p,"restore228()"); await settle(p); }
  };
  if(rule==="Funnel editor") await change("hide Publish", 'css(t.press(/^Publish$/i,t.q(".lg-editor-head")[0])[0],"display","none")');
  if(rule==="One place") await change("two Priority labels",`for(let i=0;i<2;i++){
    const l=document.createElement("label");l.textContent="Extra priority";area.append(l);undo.push(()=>l.remove())}`);
  if(rule==="Minimal") {
    if(screen==="routing") {
      if(state==="empty") await change("hide the rules area",'css(area,"display","none")');
      else await change("hide a rule card",`css(t.cards(${JSON.stringify(v.names)})[0].e,"display","none")`);
    } else if(screen==="first") await change("hide shared page",`css(t.q('${shared}')[0],"display","none")`);
    else await change("hide Priority",'css(t.field(/^Priority/),"display","none")');
  }
  if(state==="conflict" && await js(p,`T128.at(${JSON.stringify(LINE)}).length===1`)) {
    const line = `const line=t.at(${JSON.stringify(LINE)})[0];`;
    if(rule==="Look") await change("blue refusal",line+'css(line,"color","blue")');
    if(rule==="Minimal") await change("move refusal over neighbouring controls",line+
      'css(line,"position","relative");css(line,"top","-32px")');
    if(rule==="Phone and computer") await change("clip refusal",line+
      'css(line,"height","5px");css(line,"overflow","hidden")');
  }
  if(rule==="Look" && screen==="first")
    await change("oversized round label",'css(t.q("[data-default-chip]",area)[0],"font-size","20px")');
  if(screen==="first" && rule==="Minimal" && width===1280 && state==="conflict")
    await change("one funnel 30 px lower",'const e=t.q("[data-funnel-col]",area)[0];css(e,"position","relative");css(e,"top","30px")');
  if(screen==="first" && rule==="Phone and computer" && width===390)
    await change("+ Funnel 20 px into Routing rules",'const e=t.q("[data-add-funnel]",area)[0];css(e,"position","relative");css(e,"top","20px")');
  if(rule==="Look" && screen==="rule-edit")
    await change("opaque shade",'css(area.parentElement,"background","black")');
  if(rule==="Words" && screen==="rule-edit")
    await change("a cross instead of Remove",`${conditionRows}
      const row=[...rows][0];
      if(row){
        const button=t.q("button",row)[0], children=[...button.childNodes];
        undo.push(()=>button.replaceChildren(...children));
        button.textContent=button.innerText==="×"?"✕":"×";
      }`);
  if(rule==="Look" && screen!=="rule-edit" && state!=="empty")
    await change("square rule card",'css(t.q("[data-qr-open]",area)[0],"border-radius","0")');
  if(rule==="Phone and computer" && screen==="routing" && state==="long")
    await change("clip long name without ellipsis",'css(t.q("[data-qr-name]",area)[0].parentElement,"text-overflow","clip")');
}

for (const width of [390,1280]) describe(width+"px",()=>{
  const views: [Screen,string[]][] = [
    ["routing",["","empty","long","conflict","saved"]],
    ["rule-edit",["","typed","local","server","sending","conflict"]],
    ["first",["","long","conflict"]], ["rule-menu",["","delete"]], ["picker",[""]],
  ];
  for(const [screen,states] of views) for(const state of states) {
    const name = "screens-"+screen+(state?"-"+state:"")+" "+width;
    if(screen==="picker" || screen==="rule-menu") {
      it("Used "+name,trial,async()=>{const v=await designVisit(width,screen,state); await v.close();});
      continue;
    }
    describe(name,()=>{
      let v: View;
      beforeAll(async()=>{v=await designVisit(width,screen,state);},45000);
      afterAll(async()=>{await v?.close();});
      for(const rule of rules) it("Design "+rule+" "+name,trial,async()=>{
        const found=await measured(v);
        const bad=found.filter(f=>f.rule===rule || f.rule==="Clear");
        await prove(v,rule);
        check(!bad.length,rule+" "+name,bad);
      });
    });
  }
});
