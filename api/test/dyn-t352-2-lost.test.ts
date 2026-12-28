import { isDeepStrictEqual } from "node:util";
import { describe, it } from "vitest";
import { editor, type Obj } from "./helpers/t41-stage";
import { phone } from "./helpers/dyn-t226-page";
import { answers, check, dot, gone, line, pressAndHear, settle, stands } from "./helpers/dyn-t247-pieces";
import { Row } from "./helpers/dyn-t309-table";
import { canvas, findRow, positions, saveRow } from "./helpers/dyn-t331-pieces";
import { alone, beside, pictureOf, press, rename, same, sections } from "./helpers/dyn-t352-pieces";

const lostWords="Save not confirmed. Try again.";
const refused="Not saved. Try again.";
const changed="Changed in another window. Copy your change, reload, then save again.";

function markSecondText(body:Obj) {
  const second=body.content_json.components[3];
  check(second.look?.slot?.["place.row"]===undefined,"second Text starts unmarked",second);
  second.look??={};
  second.look.slot??={};
  second.look.slot["place.row"]="own";
}

async function other(r:Row, first:Obj, words:boolean, own=false) {
  const p=await editor(r.w.s,r.size);
  const window=new Row(r.w,r.part,r.setting,r.f,p);
  try {
    window.body=await r.f.read();
    if(own) {
      // “No” is already selected, so seed its explicit value before opening the editor.
      markSecondText(window.body);
      await window.seed(window.body);
      if(!words) return r.f.read();
    }
    window.replies=await answers(r.w.s,p,window.mine);
    p.setDefaultTimeout(20000);
    await p.goto(r.f.edit,{waitUntil:"domcontentloaded",timeout:20000});
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await settle(p);
    if(words) {
      await p.locator('[data-outline-qid="'+first.question_id+'"] [data-outline-row]:visible').first().click();
      const entry=p.locator('[data-insp-entry="part-text"]:visible');
      const tab=entry.locator('[data-insp-tab-btn="Content"]:visible');
      if(await tab.getAttribute("aria-selected")!=="true") await tab.click();
      await settle(p);
      const boxes=entry.locator('input:visible,textarea:visible,[contenteditable=true]:visible');
      const values=await boxes.evaluateAll((es:any[])=>es.map(e=>e.value??e.innerText.trim()));
      const i=values.indexOf(first.props.text);
      check(i>=0,"first Text content",{values,entry:await entry.innerText()});
      await boxes.nth(i).fill("Ocean");
      await p.keyboard.press("Tab");
      check(!await dot(p,true,20000),"second person's edit",await entry.innerText());
    } else await beside(window,first,"Yes");
    const stored=await saveRow(window,"in another window");
    const c=stored.content_json.components[1];
    check(words?c.props.text==="Ocean":!alone(c),"second person's change stored",stored);
    return stored;
  } catch(error) {
    await pictureOf(window,"second-window");
    throw error;
  } finally { await p.context().close(); }
}

async function offline(r:Row) {
  const {p}=r;
  let cut=0;
  const target=(url:URL)=>r.mine("PATCH",url.pathname);
  await p.route(target,route=>{
    if(route.request().method()==="PATCH") cut++;
    return route.abort("internetdisconnected");
  });
  try {
    await r.saveButton.click();
    const confirm=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
    const lost=line(p,lostWords);
    await confirm.or(lost).first().waitFor();
    if(await confirm.count()) await confirm.click();
    const message=await stands(lost,20000);
    check(!message && cut===1,"no answer and no write",{message,cut});
  } finally { await p.unroute(target); }
}

// T331 LOST. Watch for a conflict even if the editor clears it before the check.
async function lose(r:Row) {
  const {p,replies}=r, lost=line(p,lostWords);
  await p.evaluate(()=>{
    const w=globalThis as any;
    const watch=new w.MutationObserver(()=>{
      if(w.document.body.innerText.includes("Changed in another window")) w.t352Conflict=true;
    });
    watch.observe(w.document.body,{childList:true,subtree:true,characterData:true,attributes:true});
  });
  const conflict=()=>p.evaluate("!!window.t352Conflict || document.body.innerText.includes('Changed in another window')");
  const n=replies.asked.length;
  replies.way="lost";
  let message=await pressAndHear(p,r.saveButton,r.mine,lost);
  if(message) message=await stands(lost,15000);
  const first=await r.f.read(), request=replies.asked[n];
  check(!message && replies.asked.length===n+1 && request?.way==="lost" && request.status===200 && !await conflict(),
    "lost answer after stored Save",{message,request});
  return {first,conflict,attempts:n+1};
}

async function retry(r:Row,wanted:Obj,conflict:()=>Promise<unknown>,another:boolean) {
  const {p,replies}=r, n=replies.asked.length;
  const saved=line(p,"Saved."), error=line(p,changed);
  await r.saveButton.click();
  const confirm=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
  await confirm.or(saved).or(error).first().waitFor();
  if(await confirm.count()) await confirm.click();
  const heard=await stands(saved.or(error),20000);
  const second=await r.f.read(), attempts=replies.asked.slice(n);
  const message=await saved.or(error).allInnerTexts();
  check(!heard && (another ? await error.count()===1 && attempts.length===1 && attempts[0]!.status>=400 :
    await saved.count()===1 && !await conflict() && attempts.length<=1 && attempts.every(a=>a.status===200))
    && isDeepStrictEqual(wanted,second),"retry "+(another?"refused, other change intact":"confirmed the same store without conflict"),
    {heard,message,status:attempts.map(a=>a.status),wanted,second});
  const remains=await gone(line(p,lostWords).or(line(p,refused)),5000), mark=await dot(p,another,6000);
  check(!remains && !mark,"editor after second press",{remains,mark,message});
}

const cases=[
  [1,"middle Yes","TET","123"],[2,"reload and rename","TET","123"],
  [3,"Keep on phones","TET","123"],[3,"Email first","ETT","122"],[3,"Email last","TTE","112"],
  [3,"first Text No","TET","122"],[4,"other words","TET","123"],[4,"other Beside","TET","123"],
  [7,"own only","TET","123"],[7,"own and a word","TET","123"],
  [5,"refused","TET","123"],[6,"no answer","TET","123"]
] as const;

for(const width of [390,1280]) describe(width+"px",()=>{
  const section=sections(width);
  if(width===1280) for(const own of [true,false]) {
    const name=own?"own under a new pair":"a new pair alone";
    it("T352.2 more "+name,()=>section("lost-"+name,"HTETT",async(r,parts)=>{
      await beside(r,parts[1]!,"Yes");
      await beside(r,parts[2]!,"Yes");
      const joined=await saveRow(r,"first three joined");
      const ids=(body:Obj)=>body.content_json.components.map((c:Obj)=>c.question_id);
      await r.reload();
      const before=await canvas(r,width,"1112");
      await press(r,await findRow(r),before,"1234");
      await settle(r.p);
      await findRow(r,true);
      const {first,conflict,attempts}=await lose(r);
      check(isDeepStrictEqual(ids(first),ids(joined)) && first.content_json.components.slice(1,5).every(alone),
        "lost Save stored four separate parts",first);
      await beside(r,parts[3]!,"Yes");
      await canvas(r,width,"1233");
      check(r.replies.asked.length===attempts,"new pair still local",r.replies.asked);
      if(own) {
        const expected=structuredClone(first);
        markSecondText(expected);
        const theirs=await other(r,parts[1]!,false,true);
        check(isDeepStrictEqual(theirs,expected),"only second Text marked own",{theirs,expected});
        const bytes=()=>(r.w.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
          .get(r.f.id) as Obj).content_json;
        const stored=bytes();
        await retry(r,theirs,conflict,true);
        check(bytes()===stored,"refusal preserves exact stored content",theirs);
        return;
      }
      const {p}=r, success=line(p,"Saved."), error=line(p,changed);
      await r.saveButton.click();
      const confirm=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
      await confirm.or(success).or(error).first().waitFor();
      if(await confirm.count()) await confirm.click();
      const heard=await stands(success.or(error),20000);
      const saved=await r.f.read(), requests=r.replies.asked.slice(attempts);
      check(!heard && await success.count()===1 && !await error.count() &&
        requests.length<=2 && requests.every(a=>a.status===200),
        "new pair after lost answer",{heard,status:requests.map(a=>a.status)});
      const cs:Obj[]=saved.content_json.components;
      check(!await conflict() && isDeepStrictEqual(ids(saved),ids(first)) && cs.slice(1,3).every(alone),
        "first Text and Email alone, no conflict",saved);
      await r.reload();
      await findRow(r,true);
      await canvas(r,width,"1233");
      const visitor=await r.visit(width);
      check(positions(visitor,"1233") && !await line(r.p,changed).count(),"only last two paired",visitor);
    }),90000);
  }
  for(const [n,name,order,end] of cases) {
    const keep=name==="Keep on phones", choice=keep?name:"Yes", no=name==="first Text No";
    const stacked=width===390&&!keep, lines=stacked?"123":end;
    if(n===7 && width!==1280) continue;
    it((n===7?"T352.2 more ":"T352.2 line "+n+" ")+name,()=>section("lost-"+name,"H"+order,async(r,parts)=>{
      const {p,f,replies}=r;
      const members=parts.slice(1);
      // A reference pair for the two survivors, as in T331 pressed.
      const pair=end.startsWith("11")?0:end.indexOf("22");
      if(pair>=0) {
        await beside(r,members[pair]!,choice);
        await saveRow(r,"for reference pair");
        await r.reload();
      }
      const original=await r.visit(width);
      check(positions(original,lines),"starting visitor "+lines,original);
      for(let i=0;i<2;i++) if(i!==pair) await beside(r,members[i]!,choice);
      const joined=await saveRow(r,"after joining "+order);
      await r.reload();
      const full=stacked?"123":"111";
      const visitor=await r.visit(width);
      check(positions(visitor,full),"joined visitor "+full,visitor);
      const before=await canvas(r,width,full);
      if(no) await beside(r,members[0]!,"No");
      else {
        await press(r,await findRow(r),before,lines);
        await settle(p);
        await findRow(r,true);
      }
      await canvas(r,width,lines);
      if(n===1) await pictureOf(r,"T352.2");
      const left=(stored:Obj)=>{
        const cs:Obj[]=stored.content_json.components;
        check(isDeepStrictEqual(cs.map(c=>c.question_id),joined.content_json.components.map((c:Obj)=>c.question_id)) &&
          (pair<0?cs.slice(1,4).every(alone):alone(cs[no?1:order.indexOf("E")+1]!)),
          "stored parts in order without orphaned joins",cs);
      };
      if(n===5 || n===6) {
        if(n===5) {
          replies.way="refused";
          const message=await pressAndHear(p,r.saveButton,r.mine,line(p,refused));
          check(!message && replies.asked.at(-1)?.status===422 && !/x{10}/.test(await p.locator("body").innerText()),
            "server refusal without its private words",message);
        } else await offline(r);
        const actual=await f.read();
        check(isDeepStrictEqual(joined,actual) && !await dot(p,true,20000),"draft retained, nothing stored",actual);
        await findRow(r,true);
        await canvas(r,width,lines);
        left(await saveRow(r,"after "+name));
        const remains=await gone(line(p,lostWords).or(line(p,refused)));
        check(!remains && !await dot(p,false,20000),"confirmed after "+name,remains);
      } else {
        const {first,conflict,attempts}=await lose(r);
        left(first);
        const v=await r.visit(width);
        check(positions(v,lines),"visitor after lost answer "+lines,v);
        same(original,v,width);
        check(await line(p,lostWords).count()===1 && replies.asked.length===attempts,
          "unconfirmed until the second press",{requests:replies.asked,lines:await p.locator("#lg-section-error").allInnerTexts()});
        if(n===7) {
          const words=name==="own and a word", expected=structuredClone(first);
          markSecondText(expected);
          if(words) expected.content_json.components[1].props.text="Ocean";
          const theirs=await other(r,members[0]!,words,true);
          check(isDeepStrictEqual(theirs,expected),"only the second person's edits",{theirs,expected});
          const bytes=()=>(r.w.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
            .get(f.id) as Obj).content_json;
          const stored=bytes();
          await retry(r,theirs,conflict,words);
          check(bytes()===stored,"retry preserves the exact stored content",theirs);
          return;
        }
        if(n===4) {
          const words=name==="other words";
          const theirs=await other(r,members[0]!,words);
          await retry(r,theirs,conflict,true);
          await r.reload();
          const expected=words||stacked?"123":"112";
          await canvas(r,width,expected);
          const seen=await r.visit(width);
          check(positions(seen,expected),"second person's layout",seen);
          if(words) {
            await p.frameLocator(phone).getByText("Ocean",{exact:true}).first().waitFor();
            await line(r.visitors.get(width)!,"Ocean").first().waitFor({timeout:20000});
          }
          return;
        }
        await retry(r,first,conflict,false);
      }
      await r.reload();
      await findRow(r,!no);
      await canvas(r,width,lines);
      const seen=await r.visit(width);
      check(positions(seen,lines),"visitor after reload "+lines,seen);
      same(original,seen,width);
      if(n===2||keep) {
        const saved=await f.read(), renamed=await rename(r);
        check(isDeepStrictEqual(saved.content_json.components,renamed.content_json.components),
          "renaming leaves every component unchanged",{saved,renamed});
        await canvas(r,width,lines);
        same(original,await r.visit(width),width);
      }
    }),90000);
  }
});
