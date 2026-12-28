import { API, editSection, next, words, type Stage, type Tab } from "./t39-stage";
import { answers, at, check, fixture, line, lost, mark, openAt, otherWindow, ready, save, saved, settle, show, stands } from "./dyn-t359-a";
import { answer, CLASH, NO, stage } from "./dyn-t359-b";
import { offer } from "./dyn-t359-c";
import { picture } from "./cms-design";
import { it } from "vitest";

export async function travel(s: Stage, count = 3, title = "Lake") {
  const choice = {
    type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel",
    answer_type: "enum", required: false, props: { label: "Travel" },
    choices: ["Car", "Train", "Boat"].slice(0, count).map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }))
  };
  const q = await s.quote(title, [{ headline: "Lake", parts: [words("Water"), choice, next()] }]);
  const id = q.sections[0]!;
  return { id, url: editSection(id, q.id), path: API + "/sections/" + id };
}

export async function mapped(s: Stage) {
  const alpha = await offer(s), t = await fixture(s);
  await s.send("PATCH", "/sections/" + t.id, { answer_maps: [
    { question_id: "choice", offer_id: alpha, offer_payload_field_path: "data.city", provider_expected_type: "string", required_for_offer: false }
  ] });
  return t;
}

export async function add(p: Tab, kind: "card" | "button") {
  await at(p, '[data-rail-tab="add"]').click();
  const tile = p.locator('#lg-add-parts-panel [data-part-group] [data-part-id="part-' + kind + '"]');
  await show(p, tile); await tile.filter({ visible: true }).first().click();
  await at(p, '[data-insp-entry="part-' + kind + '"]').waitFor();
  const layers = at(p, '[data-rail-tab="layers"]');
  if (await layers.getAttribute("aria-selected") !== "true") await layers.click();
  await settle(p);
}

type Setup = (s: Stage) => ReturnType<typeof fixture>;
async function open(s: Stage, width: number, setup: Setup) {
  const { id, url, path } = await setup(s);
  const mine = (m: string, u: string) => m === "PATCH" && u === path;
  let a!: Awaited<ReturnType<typeof answers>>;
  // As in T359.1, the cut response here replaces the handler entirely.
  const cut = () => new Response("{", { status: 200, headers: {
    "content-type": "application/json", "content-length": "256", "x-test-cut": "1"
  } });
  const p = await openAt(s, url, width, ready, async q => { a = await answers(s, q, mine, cut); });
  const section = () => s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id);
  const parts = () => s.stored(id);
  const other = async (change: (q: Tab) => Promise<unknown>, after?: (q: Tab) => Promise<unknown>) =>
    otherWindow(s, url, width, ready, mine, async q => { await change(q); await mark(q); },
      async q => { await answer(q, mine); await after?.(q); });
  const lose = async (when: "before" | "after") => {
    await mark(p);
    a.way = when === "before" ? "refused" : "lost";
    await answer(p, mine, lost);
    check(a.asked.length === 1 && a.asked[0]?.match && a.asked[0].status === 200, "one conditional write", a.asked);
  };
  const confirm = async () => { await mark(p); await answer(p, mine); };
  return { s, id, p, url, a, mine, section, parts, other, lose, confirm };
}

export async function refresh(p: Tab) {
  await p.reload(); await at(p, ready).waitFor(); await settle(p); await mark(p, false);
}

export async function watchFeedback(p: Tab) {
  const messages: string[] = [];
  await p.exposeFunction("recordSectionLine", (text: string) => messages.push(text));
  await p.evaluate(`(() => {
    const root = document.querySelector("[data-section-feedback]");
    new MutationObserver(() => {
      const text = root.innerText.trim();
      if (text && root.checkVisibility()) window.recordSectionLine(text);
    }).observe(root, {attributes:true,childList:true,subtree:true,characterData:true});
  })()`);
  return messages;
}

export async function retry(p: Tab) {
  check(await save(p).isEnabled(), "Save available", await p.locator("body").innerText());
  await save(p).click();
  const problem = await stands(line(p, CLASH).or(line(p, saved)).or(line(p, NO)), 12000);
  return problem || (await at(p, "[data-section-feedback]").innerText()).trim();
}

export type Trial = Awaited<ReturnType<typeof open>>;
export function row(key: string, width: number, title: string, setup: Setup, run: (t: Trial) => Promise<void>) {
  it(key + " " + width + " " + title, async () => {
    const s = await stage();
    let t: Trial | undefined;
    try {
      t = await open(s, width, setup);
      await run(t);
      console.log("CASE " + key + " " + width + " RIGHT: " + title);
    } catch (error) {
      if (t) {
        t.a.release();
        await picture(t.p, key + "-failure");
        console.log(key, JSON.stringify({ asked: t.p.asked, errors: t.p.said, writes: t.a.asked.map(x => x.status) }));
      }
      console.log("CASE " + key + " " + width + " RED: " + String(error).replace(/\n/g, " "));
      throw error;
    } finally { await s.close(); }
  }, 120000);
}

// Save-bar measurements and planted faults from T359.2. Its test file also
// registers panel tests, so only the screen-specific pieces belong here.
import { judge, twice, breakIt, noteBreak, type Finding, type Region } from "./cms-design";
import { top, panel, visible, toTop, withoutMessages } from "./dyn-t359-b";
const N = JSON.stringify;
const rail=".studio-cell-library", canvas=".studio-cell-canvas", frame="#lg-studio-canvas-frame";
const tabs=["Content","Style","Animation","Show when"];
const bar:Region={root:top, fits:true, content:"#lg-section-name,[data-full-section-name]"};
const layers:Region={root:rail,content:"[data-outline-words]",tabs:["Layers","Add"],tabsAt:".studio-rail-tabs [role=tab]"};
const side:Region={root:panel,tabs,tabsAt:panel+" [data-insp-tab-btn]",panelSpacing:true};
const barWords=[".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]",".builder-context > summary","[data-preview-show]","#lg-section-save"];
async function structure(p:Tab,plant=false):Promise<Finding[]> {
  const out:Finding[]=[];
  const say=(rule:string,what:unknown)=>out.push({rule,says:N(what)});
  const w=p.viewportSize()!.width;
  const boxes=await Promise.all([rail,canvas,panel].map(sel=>visible(p,sel).first().boundingBox()));
  if(boxes.some((b,i)=>!b||i>0&&(w<900?b.y<boxes[i-1]!.y+boxes[i-1]!.height-1:b.x<boxes[i-1]!.x+boxes[i-1]!.width-1))||
     w===1280&&(Math.abs(boxes[0]!.width-230)>1||Math.abs(boxes[2]!.width-270)>1))say("Layout",boxes);
  if(!await visible(p,'[data-canvas-switch=mobile][aria-pressed=true]').count())say("Layout","Phone not selected");
  const heads=await p.locator(top).evaluate((e:any,all)=>all.map(sel=>{
    const el=e.querySelector(sel); if(!el?.checkVisibility())return null;
    const r=el.getBoundingClientRect();return {label:el.getAttribute("aria-label")||el.innerText,x:r.x,y:r.y+r.height/2,right:r.right};
  }),barWords);
  if(![/Back|Sections/i,/name/i,/Active/i,/Checks/i,/⋯|More/,/Preview/i,/Save/].every((r,i)=>heads[i]&&r.test(heads[i]!.label)))say("Layout",heads);
  if(heads.some((b,i)=>b&&(b.x<0||b.right>w+1||i>0&&heads[i-1]&&(b.x<heads[i-1]!.right+2||Math.abs(b.y-heads[i-1]!.y)>4))))say("Phone and computer",heads);
  const label=(await save(p).allInnerTexts()).join("").trim();
  if(label!=="Save")say("Clear","Save action labelled "+label);
  const funnel=await visible(p,top+' [role=tab]').allInnerTexts();
  if(funnel.length&&N(funnel)!==N(["Screens","Look","Logic","Data","Launch"]))say("Funnel editor",funnel);
  const keys=await visible(p,"#lg-section-name,#lg-section-save,[data-insp-control]").evaluateAll((els:any[])=>els.map(e=>e.dataset.inspControl||e.id));
  out.push(...twice(keys));
  const issue=await p.evaluate(`(()=>{
    const d=document.querySelector("${frame}")?.contentDocument;
    if(!d?.body.innerText.includes("Water"))return "Missing visitor text";
    const selector="[data-part-name],[data-canvas-label],.studio-part-name,[data-canvas-name],[data-part-tag],[data-canvas-tag],[data-part-chip],[data-container-chip],.studio-container-chip";
    const walk=d.createTreeWalker(d.body,4),rs=[],rng=d.createRange();
    for(let n;(n=walk.nextNode());)if(n.data.trim()&&!n.parentElement.closest(selector+",script,style")&&n.parentElement.checkVisibility()){
      rng.selectNodeContents(n);for(const r of rng.getClientRects())if(r.width>1)rs.push([r,n.data]);
    }
    for(const e of d.querySelectorAll("button,input,select,textarea"))if(e.checkVisibility())rs.push([e.getBoundingClientRect(),e.tagName]);
    let plant;
    if(${plant}){
      const [r]=rs.find(([,s])=>s.includes("Water"));plant=d.createElement("div");plant.dataset.canvasName="";plant.innerText="Cover";
      plant.style.cssText="position:fixed!important;left:"+r.left+"px!important;top:"+r.top+"px!important;z-index:99999!important";d.body.append(plant);
    }
    const bad=[];
    for(const tag of d.querySelectorAll(selector))if(tag.checkVisibility()){
      const t=tag.getBoundingClientRect(),hit=rs.find(([r])=>Math.min(r.right,t.right)-Math.max(r.left,t.left)>=1&&Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>=1);
      if(hit||!document.querySelector("[data-outline-selected]")&&!d.querySelector("[data-question-id]:hover"))bad.push([tag.innerText,hit||"nothing selected"]);
    }
    plant?.remove();return bad.length?bad:null;
  })()`);
  if(issue)say("Canvas",issue);
  return out;
}
const faults:Record<string,string>={
  Words:"<label>Choose another name right here</label>",
  Controls:"<input type=range>",
  Look:"<div style='color:#ff00ff!important'>Lake</div>",
  Minimal:"<div style='position:fixed!important;top:110vh!important'>Below</div>",
  "Phone and computer":"<div><button aria-pressed='false' style='display:block!important'>Up</button><button aria-pressed='true' style='display:block!important'>Down</button></div>",
  "Side panel":"<button role=tab data-insp-tab-btn='Extra'>Extra</button>"
};
async function breaks(p:Tab,title:string) {
  for(const [rule,html] of Object.entries(faults)){
    const region=rule==="Side panel"?side:bar;
    const put=`(()=>{const e=document.createElement("div");e.id="bad";e.style.cssText="position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important";e.innerHTML=${N(html)};document.querySelector("${region.root}").append(e)})()`;
    check(await breakIt(p,region,rule,title+" "+html,put,"document.querySelector('#bad')?.remove()"),"missed "+rule,html);
  }
  const before=await structure(p);
  for(const [rule,html] of [
    ["One place",'<div data-insp-control="duplicate">Name</div><div data-insp-control="duplicate">Again</div>'],
    ["Layout","hide Save"],["Canvas","cover Water"],["Clear","replace Save with ?"],["Funnel editor",'<button role="tab">Wrong</button>']
  ] as const){
    const undo=await save(p).elementHandle();check(undo,"Save control",title);
    const old=await undo.innerHTML(),css=await undo.getAttribute("style");
    try {
      if(rule==="Layout")await undo.evaluate((e:any)=>e.style.setProperty("display","none","important"));
      else if(rule==="Clear")await undo.evaluate((e:any)=>e.innerText="?");
      else if(rule!=="Canvas")await p.locator(top).evaluate((e:any,html)=>e.insertAdjacentHTML("beforeend",'<div id="bad">'+html+'</div>'),html);
      await settle(p);
      const now=await structure(p,rule==="Canvas");
      const red=now.find(x=>x.rule===rule&&!before.some(y=>y.rule===rule&&x.says===y.says));
      check(red,"missed "+rule,{before,now});noteBreak(rule,title+" "+html,red.says);
    } finally {
      await p.evaluate("document.querySelector('#bad')?.remove()");
      if(rule==="Clear")await undo.evaluate((e:any,o)=>e.innerHTML=o,old);
      if(rule==="Layout")await undo.evaluate((e:any,c)=>c===null?e.removeAttribute("style"):e.setAttribute("style",c),css);
      await settle(p);
    }
  }
}
export async function design(p: Tab, state: string, plant = false) {
  await toTop(save(p)); await p.mouse.move(0,0); await settle(p);
  await picture(p, state);
  const findings = [];
  // An open menu covers the layers behind it. Measure the foreground in that state.
  for (const region of state.endsWith("-menu") ? [bar] : [bar, layers, {root:"[data-section-feedback]"}, ...(plant ? [side] : [])])
    findings.push(...await judge(p, region));
  if (plant) {
    await p.frameLocator(frame).getByText("Water", {exact:true}).first().waitFor();
    findings.push(...await withoutMessages(p, () => structure(p)));
    await breaks(p, state);
  }
  return findings;
}
