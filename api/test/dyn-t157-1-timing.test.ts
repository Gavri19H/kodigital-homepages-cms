import { describe, expect, it } from "vitest";
import { API, button, editSection, go, openStage, seen, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { judge, labels, twice, picture, breakIt, noteBreak, type Region, type Finding } from "./helpers/cms-design";

const top = "[data-studio-topbar]", layers = ".studio-cell-library", panel = ".studio-cell-inspector";
const phone = "#lg-studio-canvas-frame", canvas = ".studio-cell-canvas";
const N = JSON.stringify;
const at = (p: Page | Locator, selector: string) => p.locator(selector).filter({ visible: true }).first();
const inspector = (p: Page) => at(p, panel);
const frames = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const js = <T>(p: Page, script: string) => p.evaluate(script) as Promise<T>;
const titleTiming = (p: Page) => at(inspector(p), '[data-part-start="title"]');
const parts = (p: Page) => inspector(p).locator("summary").filter({ visible: true, hasText: /^\s*Parts\s*$/i }).first();
const heads = (p: Page) => inspector(p).locator("[data-timing-part] > [role=button]").filter({ visible: true });
const order = ["Title", "Text", "Address", "Choice", "Button"];
const ids = ["title", "body", "address", "choice", "meadow", "harbour", "orchard", "valley", "card", "next"];
type Check = (ok: boolean, what: string, got: unknown) => void;

// T147's Lake and its City mapping. Store the extra parts and Shadow before opening Ten.
async function makeOffer(s: Stage, label: string, key: string) {
  const offer = await s.send("POST", "/offers", {
    offer_name: label, activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["default"], calls_provider_api: false,
    bid_source: "static", cap_enabled: false
  });
  await s.send("POST", "/offers/" + offer.id + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [{ path: "data." + key, name: key, type: "string", required: false, source: "answer", internal_field: key }] } },
  });
  const active = s.db.prepare("SELECT status,active_payload_schema_id FROM leadgen_offers WHERE id=?").get(offer.id);
  if (active.status !== "active" || !active.active_payload_schema_id) throw Error(label + " schema " + N(active));
  return Number(offer.id);
}
const card: Obj = {
  type: "CardPanel", question_id: "card",
  children: [{ type: "TextBlock", question_id: "inner", props: { role: "body", text: "Meadow" } }]
};
const shadowCard: Obj = {
  ...card,
  look: { info_card: { "box.shadow.x": 0, "box.shadow.y": 4, "box.shadow.blur": 8, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C0F" } },
  props: { shadow: "md" }
};
const longText = "Water runs down from the hills to the lake all year";
async function lake(s: Stage, ten: boolean, text: string) {
    await makeOffer(s, "Alpha", "city");
    await makeOffer(s, "Beta", "travel");
    const id = await s.section("Lake", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TextBlock", question_id: "body", props: { role: "body", text }, look: { body_text: { "place.above": "md", "place.below": "md" } } },
      { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "home", internal_field: "home", answer_type: "object", required: false, props: { label: "Home", fields: [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }] } },
      {
        type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel", answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }))
      },
      ...ten ? [...["Meadow", "Harbour", "Orchard", "Valley"].map(text => ({
        type: "TextBlock", question_id: text.toLowerCase(), props: { role: "body", text }
      })), card] : [],
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(id, q.public_id ?? q.quote.public_id);
    if (ten) {
      const path = API + "/sections/" + id;
      const now = await s.ask(path + "?look_view=1", { method: "GET" });
      const content = JSON.parse(s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id).content_json);
      content.components.splice(-2, 1, shadowCard);
      const res = await s.ask(path, { method: "PATCH", headers: { "content-type": "application/json", "if-match": now.headers.get("etag")! }, body: N({ content_json: content }) });
      if (!res.ok) throw Error("Shadow " + res.status + " " + await res.text());
    }
    return url;
}
async function save(p: Page) {
  await at(p, "#lg-section-save").click();
  await at(p, "[data-insp-save-status]:text-is('Saved.')").waitFor({ timeout: 10000 });
  await p.waitForLoadState("load");
  await at(p, "[data-outline-current-section]").waitFor();
  await frames(p);
}
async function mapCity(p: Page) {
  await at(p, '[data-outline-qid="address"] > [data-outline-row]').click();
  const entry = at(p, panel + ' [data-insp-entry="part-address"]');
  await entry.waitFor();
  const row = entry.locator('[data-inspector-map-offer][data-inspector-map-key="home_city"]').filter({ has: p.locator("span").filter({ hasText: /^Alpha$/ }) });
  for (const target of [entry.locator('[data-insp-control$="/where-the-answer-goes"]'), row]) {
    for (let i = 0; i < 6; i++) {
      const fold = at(target.first(), "xpath=ancestor::details[not(@open)]/summary");
      if (!await fold.isVisible()) break;
      await fold.click();
      await frames(p);
    }
  }
  const list = at(row, "select[data-inspector-quickmap]");
  if (await list.isVisible()) await list.selectOption("data.city");
  else await button(row, /city/i).click();
  await frames(p);
  await save(p);
  await p.reload();
}
async function timing(p: Page) {
  await at(p, "[data-outline-current-section]").click();
  const tab = at(p, panel + ' [data-insp-tab-btn="Timing"]');
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
  await button(inspector(p), "One after another").waitFor();
  await settle(p);
}
async function settle(p: Page) {
  await frames(p);
  await p.evaluate("document.fonts.ready.then(()=>true)");
  if (p.viewportSize()!.width === 390)
    await inspector(p).evaluate((e: any) => e.scrollIntoView({ block: "start", behavior: "instant" }));
  await frames(p);
}
async function sequence(p: Page) {
  await button(inspector(p), "One after another").click();
  await settle(p);
}
async function stored(p: Page) {
  await sequence(p);
  await save(p);
  await timing(p);
}
async function choose(p: Page, name: string, keyboard = false) {
  const row = heads(p).filter({ hasText: new RegExp("\\b" + name + "\\b", "i") }).first();
  const plain = inspector(p).getByText(new RegExp("^"+name+"\\s*·")).filter({visible:true}).first();
  if (await row.isVisible()) {
    if (keyboard) {
      await row.focus();
      await p.keyboard.press("Enter");
    } else await row.click();
  } else if (await plain.isVisible()) {
    if (keyboard) { await plain.focus(); await p.keyboard.press("Enter") }
    else await plain.click();
  }
  await settle(p);
}

// The panel may contain two independently scrolling lists. Only their viewports,
// never their offscreen children, count towards its height.
// T226.3 shows Starts as a list or a choice bar according to the available width.
const timingFields = 'select[data-timing-starts]:has(option:checked),[data-timing-starts] + [data-choice-bar] button[aria-pressed=true],[data-timing-wait] input';
const panelJS = `
  const root=document.querySelector("${panel}"), rect=e=>e.getBoundingClientRect(),
    visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>1 && rect(e).height>1,
    all=(s,where=root)=>[...where.querySelectorAll(s)].filter(visible),
    own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim(),
    clean=e=>(e.innerText??"").replace(/\\s+/g," ").trim(),
    scrolling=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1,
    rows=all("[data-timing-part] > [role=button]"),
    summary=all("summary").find(e=>/^Parts$/i.test(clean(e))),
    fold=summary?.closest("details"),
    moves=all("button",fold||root).filter(e=>/↓/.test(clean(e)));
  function moveRow(b){
    let a=b.parentElement;
    while(a!==root&&!/[a-z]/i.test(clean(a)))a=a.parentElement;
    return a;
  }
  function listOf(items){
    for(let a=items[0]?.parentElement;a&&a!==root;a=a.parentElement)
      if(a.contains(items.at(-1))&&scrolling(a))return a;
  }
  function whole(e,bounds){
    const r=rect(e);
    return r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1;
  }
`;
async function fit(p: Page, ten: boolean, open: boolean, selected: boolean, refused: boolean) {
  return js<string[]>(p, `(()=>{
    ${panelJS}
    const errors=[], fail=(what,data)=>errors.push(what+" "+JSON.stringify(data));
    const frame={left:0,right:innerWidth,top:0,bottom:innerHeight}, edge=rect(root);
    const lists=${ten}?[listOf(rows),listOf(moves)].filter(Boolean):[];
    const link=all("button,a,[role=button]").find(e=>/open full timing/i.test(clean(e)));
    function checkLink(){
      const bounds=rect(root);
      if(!link||!whole(link,frame)||!whole(link,bounds)||link.scrollWidth>link.clientWidth+1&&link.clientWidth>0){
        fail("Open full timing outside window or panel",{link:link&&rect(link),edge:bounds,frame,words:clean(root)});
        return;
      }
      const b=rect(link);
      for(const y of [b.top+2,b.top+b.height/2,b.bottom-2]){
        for(let x=b.left+3;x<b.right-3;x+=3){
          const hit=document.elementFromPoint(x,y);
          if(!link.contains(hit)){fail("Open full timing covered",{link:b,x,y,by:hit&&clean(hit)});return}
        }
      }
    }
    const words=clean(root);
    for(const title of ["Move on","Parts appear","Screen timeline"])if(!words.includes(title))fail("missing "+title,words);
    if(!${open}&&!whole(root,frame))fail("panel outside window",{edge,frame});
    for(const e of [root,...all("*")]){
      if(${open}){
        const b=rect(e), style=getComputedStyle(e);
        if(style.position==="fixed"&&!whole(e,frame))fail("outside window",[own(e),b]);
        if(b.left<Math.max(0,edge.left)-1||b.right>Math.min(innerWidth,edge.right)+1)
          fail("past panel sides",[clean(e),b,edge]);
        if(own(e)&&style.overflowX==="visible"&&!e.matches("option,select")){
          const range=document.createRange();
          for(const n of e.childNodes)if(n.nodeType===3&&n.data.trim()){
            range.selectNodeContents(n);
            for(const r of range.getClientRects())if(r.left<edge.left-1||r.right>edge.right+1)
              fail("words past panel sides",[own(e),r,edge]);
          }
        }
        continue;
      }
      if(lists.some(a=>a!==e&&a.contains(e)))continue;
      if(!lists.includes(e)&&scrolling(e)&&!e.matches("textarea,select"))fail("scroll outside lists",[e.className,e.scrollHeight,e.clientHeight]);
      if((own(e)||e.matches("button,select,input")||lists.includes(e))&&(!whole(e,frame)||!whole(e,edge)))fail("outside panel or window",[own(e),rect(e)]);
    }
    function six(items,name){
      const sc=listOf(items), shown=sc?items.filter(e=>whole(e,rect(sc))&&whole(e,frame)&&whole(e,edge)):[];
      if(items.length!==10||!sc||shown.length!==6)fail(name+" needs six of ten in a scrolling list",{items:items.map(clean),shown:shown.map(clean),height:sc?.clientHeight});
    }
    if(${ten}&&!${open})six(rows.map(e=>e.closest("[data-timing-part]")),"Screen timeline");
    if(${open}){
      const items=moves.map(moveRow), list=listOf(items);
      six(items,"Parts");
      if(list&&!fold?.contains(list))fail("Parts needs its own scrolling list",list.className);
      if(list&&(!whole(list,frame)||!whole(list,edge)))fail("Parts list outside window or panel",{list:rect(list),edge,frame});
      const positions=[];
      for(let a=link||root;a;a=a.parentElement){
        if(a===document.scrollingElement||scrolling(a))positions.push([a,a.scrollLeft,a.scrollTop]);
      }
      try {
        for(const [a] of positions)if(root.contains(a))a.scrollTo({top:a.scrollHeight,behavior:"instant"});
        root.scrollIntoView({block:"end",inline:"nearest",behavior:"instant"});
        checkLink();
      } finally {
        for(const [a,left,top] of positions)a.scrollTo({left,top,behavior:"instant"});
      }
    }else checkLink();
    if(${selected}){
      const start=all('[data-part-start="title"]')[0],sc=listOf(rows);
      const fields=all('${timingFields},[role=alert]').filter(e=>e.matches("button,select,input")||clean(e));
      if(!start||!rows[0]?.parentElement.contains(start)||fields.filter(e=>e.matches("button,select")).length!==1||fields.filter(e=>e.matches("input")).length!==1||
         (${refused}&&!fields.some(e=>clean(e).includes("Not changed. Try again."))))fail("Title Starts, Wait and feedback",clean(root));
      for(const e of fields)if(!start?.contains(e)||!whole(e,frame)||!whole(e,edge)||sc&&!whole(e,rect(sc)))fail("outside open row or clipped",[clean(e),rect(e)]);
    }
    return errors;
  })()`);
}

const region: Region = {
  root: panel, tabs: ["Content", "Timing", "Show when"], tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true
};
const barItems = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
async function layout(p: Page) {
  return js<Finding[]>(p, `(()=>{
    ${panelJS}
    const out=[],fail=(what,data)=>out.push({rule:"Layout",says:what+" "+JSON.stringify(data)});
    const bar=document.querySelector("${top}"), items=${N(barItems)}.map(s=>all(s,bar)[0]);
    const boxes=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
    if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))
      fail("Back, name, status, Checks, menu, Preview and Save in one row",items.map(e=>e&&[clean(e),rect(e)]));
    if(boxes.some((r,i)=>!r.width||!r.height||i&&
      (innerWidth===390?r.top<boxes[i-1].bottom-1:r.left<boxes[i-1].right-1))||
      innerWidth===1280&&(Math.abs(boxes[0].width-230)>1||Math.abs(boxes[2].width-270)>1))
      fail("Layers, canvas and settings",boxes);
    const frame=rect(document.querySelector("${phone}"));
    const devices=all('*',document.body).filter(e=>/^(Phone|Desktop)$/.test(own(e)));
    const picked=devices.filter(e=>[e,e.parentElement].some(x=>
      getComputedStyle(x).backgroundColor==="rgb(27, 58, 92)"||x.matches('[aria-pressed=true],[aria-selected=true]'))).map(own);
    if(frame.width<=0||frame.width>=frame.height||picked.includes("Desktop"))
      fail("opens on Phone",{frame,picked});
    return out;
  })()`);
}
async function canvasCheck(p: Page) {
  return js<Finding[]>(p, `(()=>{
    const frame=document.querySelector("${phone}"),d=frame?.contentDocument,out=[];
    const bad=says=>out.push({rule:"Canvas",says});
    if(!d?.body.innerText.includes("Lake")||!d.body.innerText.includes("Water")){bad("missing Lake or Water "+d?.body.innerText);return out;}
    const range=d.createRange(), walker=d.createTreeWalker(d.body,4);
    const names=[...d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility()&&e.innerText.trim());
    for(const name of names){
      if(!name.matches(":hover")&&!name.closest("[aria-selected=true]"))out.push({rule:"Canvas",says:"idle name "+name.innerText});
      const b=name.getBoundingClientRect();
      walker.currentNode=d.body;
      for(let n;n=walker.nextNode();){
        if(name.contains(n)||!n.data.trim()||!n.parentElement.checkVisibility())continue;
        range.selectNodeContents(n);
        for(const r of range.getClientRects())if(Math.min(b.right,r.right)-Math.max(b.left,r.left)>=1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>=1)
          bad("name "+name.innerText+" covers "+n.data.trim());
      }
    }
    return out;
  })()`);
}
async function once(p: Page) {
  const controls = await js<string[]>(p, `(()=>{
    ${panelJS}
    return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean);
  })()`);
  return [...twice(await labels(p, panel)), ...twice(controls)];
}
const probes = [
  ["Side panel", "extra tab", '<div data-insp-tab-btn role="tab">Surplus</div>'],
  ["Look", "magenta text", '<div style="color:#ff00ff!important">Ink</div>'],
  ["Words", "five word label", "<label>Choose when the title starts</label>"],
  ["Controls", "slider", '<input type="range" style="display:block!important">'],
  ["Phone and computer", "a control past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>']
];
async function prove(p: Page, screen: string, ten: boolean, open: boolean) {
  const add = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N('<div id="fault157">'+html+'</div>')})`;
  const remove = 'document.querySelector("#fault157").remove()';
  for (const [rule, what, html] of probes) {
    if (!await breakIt(p, region, rule!, screen+" "+what, add(html!), remove)) throw Error(screen+" missed "+rule+" "+what);
  }
  async function own(rule: string, what: string, check: () => Promise<Finding[]>, put: string, undo: string) {
    await settle(p);
    const old = (await check()).map(f=>f.says);
    await p.evaluate(put);
    await frames(p);
    const red = (await check()).find(f=>f.rule===rule && !old.includes(f.says) &&
      (rule!=="Canvas"||f.says.includes("covers Lake")) && (rule!=="Minimal"||f.says.includes("Past the bottom")));
    await p.evaluate(undo);
    await frames(p);
    if (!red) throw Error(screen+" missed "+rule+" "+what);
    noteBreak(rule, screen+" "+what, red.says);
  }
  await own("One place", "two Delay labels", ()=>once(p), add("<label>Delay</label><label>Delay</label>"), remove);
  await own("Layout", "Save missing", ()=>layout(p),
    'document.querySelector("#lg-section-save").style.setProperty("display","none","important")',
    'document.querySelector("#lg-section-save").style.removeProperty("display")');
  await own("Minimal", "a line below the window", async ()=>(await fit(p,ten,open,false,false)).map(says=>({rule:"Minimal",says})),
    add('<div style="position:fixed!important;top:110vh!important">Past the bottom</div>'),remove);
  const doc = `document.querySelector("${phone}").contentDocument`;
  await own("Canvas", "Title over Lake", ()=>canvasCheck(p), `(()=>{
    const d=${doc}, title=[...d.body.querySelectorAll("*")].find(e=>e.innerText?.trim()==="Lake"&&e.checkVisibility());
    const range=d.createRange();range.selectNodeContents(title);
    const b=range.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));
    e.id="fault157";e.setAttribute("data-lg-editor-only","");e.innerText="Title";
    e.style.cssText="position:fixed!important;z-index:2147483647!important;background:white!important;top:"+b.top+"px!important;left:"+(b.left+b.width/2-10)+"px!important";
  })()`, doc+'.getElementById("fault157").remove()');
}
const pictures = new Set([
  "timing-unsaved", "timing-gap", "timing-choice", "timing-together",
  "panel-section-timing", "panel-section-timing-title", "panel-section-timing-refused",
  "timing-ten", "timing-ten-refused", "timing-parts", "timing-parts-moved", "timing-long-open"
]);
async function design(p: Page, check: Check, screen: string, ten=false, open=false, selected=false, refused=false) {
  await expect.poll(() => p.evaluate(`document.querySelector("${phone}")?.contentDocument?.body?.innerText.includes("Water")`), { timeout: 6000 }).toBe(true);
  await settle(p);
  if (pictures.has(screen)) await picture(p,screen);
  const findings = [...await layout(p), ...await canvasCheck(p), ...await once(p),
    ...(await fit(p,ten,open,selected,refused)).map(says=>({rule:"Minimal",says})),
    ...await judge(p,{...region,fits:!ten}), ...await judge(p,{root:top}), ...await judge(p,{root:layers})];
  for (const rule of ["Layout","Side panel","One place","Words","Controls","Look","Canvas","Minimal","Phone and computer"]) {
    const got = findings.filter(f=>f.rule===rule && !(screen==="timing-long-open" && rule==="Words" &&
      f.says==="a hint on 2 lines: Text · Water runs down from the hills to the lake all year"));
    check(!got.length,`Design ${rule} ${screen} ${p.viewportSize()!.width}`,got);
  }
  if (screen==="panel-section-timing"||screen==="timing-parts") await prove(p,screen+" "+p.viewportSize()!.width,ten,open);
}

type Line = { text:string, times:number[], bar:number[], width:number, ink:string };
async function timeline(p: Page, check: Check, state: string, step: number) {
  const data = await js<{lines:Line[], words:string, scale:number, copies:string[] }>(p, `(()=>{
    ${panelJS}
    const words=clean(root).split("Screen timeline").slice(1).join(" Screen timeline ");
    const lines=rows.map(e=>{
      const row=e.closest("[data-timing-part]");
      const text=clean(row).split(/\\bstarts\\b/i)[0].trim();
      const times=[...text.matchAll(/(\\d+(?:\\.\\d+)?)\\s*s\\b/g)].map(m=>Number(m[1]));
      const candidates=all("*",row).filter(x=>!x.closest("svg,[data-part-start],[data-timing-starts],[data-timing-wait]")&&
        !clean(x)&&rect(x).height<=12&&getComputedStyle(x).backgroundColor!=="rgba(0, 0, 0, 0)");
      const bar=candidates.find(x=>!candidates.some(y=>x!==y&&x.contains(y)));
      if(!bar)return {text,times,bar:[],width:0,ink:""};
      const b=rect(bar),track=rect(bar.parentElement);
      return {text,times,bar:[b.left-track.left,b.right-track.left],width:track.width,ink:getComputedStyle(bar).backgroundColor};
    });
    const ticks=all("[data-timing-rows] footer span").map(clean).filter(t=>/^\\d+(?:\\.\\d+)?\\s*s$/.test(t));
    const scale=ticks.map(parseFloat);
    const copies=all("*").filter(e=>/^(Title|Text|Address|Choice|Button)\\b/.test(own(e))&&
      !e.closest("[data-timing-part],select")&&!moves.some(b=>moveRow(b).contains(e))&&!/^Button wait/i.test(own(e))).map(own);
    return {lines,words,scale:scale[0]===0 && scale[1]===scale[2]/2 ? scale[2] : null,copies};
  })()`);
  const { words, lines, scale, copies } = data;
  const content = ["Lake","Water","Home","Travel","Continue"];
  check(lines.length===5 && order.every((name,i)=>lines[i]?.text.includes(name)&&lines[i]?.text.includes(content[i]!))&&!copies.length,
    state+" one named bar per part",{words,copies,lines});
  const end = step ? step*4+.4 : 0;
  for (const [i, line] of lines.entries()) {
    const want = [step*i,step*i+(step ? .4 : 0)];
    const correct = line.times.length===2 && line.times.every((v,j)=>Math.abs(v-want[j]!)<.001);
    const placed = line.width>0 && line.bar.length===2 && (end ? (scale||end)>=end-.001&&line.bar.every((v,j)=>Math.abs(v-line.width*want[j]!/(scale||end))<=1) : line.bar[0]!<=1&&line.bar[1]!<=10);
    check(correct&&placed,state+" "+order[i]+" times and position",{want,line,scale});
  }
  return lines;
}
async function picked(p: Page, check: Check, name: string) {
  const result = await js<Obj>(p, `(()=>{
    ${panelJS}
    const marked=rows.filter(e=>[e,e.parentElement].some(x=>x.matches('[aria-selected=true],[aria-expanded=true],[aria-pressed=true],.active,.is-selected')||getComputedStyle(x).backgroundColor==="rgb(234, 240, 246)"));
    const fields=all("${timingFields}");
    return {marked:marked.map(clean),fields:fields.map(e=>e.closest("[data-timing-part]")?clean(e.closest("[data-timing-part]")):"outside row"),words:clean(root)};
  })()`);
  check(result.marked.length===1&&result.marked[0].includes(name)&&result.fields.length===2&&result.fields.every((s:string)=>s.includes(name)&&/\bstarts\b/i.test(s)&&/\bwait\b/i.test(s)),name+" alone marked and open",result);
}
async function longName(p: Page, check: Check, state: "closed"|"open"|"closed again") {
  const result=await js<{errors:string[],red?:string}>(p,`(()=>{
    ${panelJS}
    const expected=${N(longText)}, open=${state==="open"}, errors=[];
    const head=rows[1], name=head, row=head?.closest("[data-timing-part]");
    if(!name)return {errors:["Expected "+expected+" in the second timeline row, saw "+clean(root).split("Screen timeline").at(-1)]};
    const timeSpan=all(":scope > span:not([data-timing-track]):not([data-part-start])",row).find(e=>e!==name);
    function runs(box){
      const walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT), result=[];
      for(let n=walker.nextNode();n;n=walker.nextNode()){
        if(!n.data.trim()||n.parentElement.closest("svg")||!visible(n.parentElement))continue;
        const range=document.createRange();
        range.selectNodeContents(n);
        for(const b of range.getClientRects())if(b.width>0)result.push(b);
      }
      return result;
    }
    const sameLine=(a,b)=>Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1;
    const text=clean(name), title=name.title;
    const lines=runs(name), style=getComputedStyle(name);
    const times=timeSpan?runs(timeSpan):[], words=timeSpan?clean(timeSpan):"";
    const values=words.match(/\\d+(?:\\.\\d+)?\\s*s\\b/g);
    const bounds=rect(row), box=rect(name);
    if(!lines.length||!times.length||values?.length!==2||!times.every(t=>
      sameLine(t,lines[0])&&sameLine(t,times[0])&&t.left>=bounds.left-1&&t.right<=bounds.right+1&&
      t.top>=bounds.top-1&&t.bottom<=bounds.bottom+1&&!lines.some(r=>sameLine(t,r)&&
        Math.min(t.right,r.right,box.right)-Math.max(t.left,r.left,box.left)>=1)))
      errors.push("Times on first line "+JSON.stringify({words,values,bounds,box,lines,times}));
    if(!open){
      const dots=text.endsWith("…")||style.textOverflow==="ellipsis"&&/hidden|clip/.test(style.overflowX)&&name.scrollWidth>name.clientWidth;
      if(!dots||!title?.includes(expected)||!lines.length||lines.some(r=>!sameLine(r,lines[0]))||all("[data-part-start]",row).length)
        errors.push("Expected one line with ellipsis and full title "+JSON.stringify({text,title,lines,overflow:style.textOverflow,width:name.clientWidth,scroll:name.scrollWidth}));
      return {errors};
    }
    function clipped(){
      const ink=runs(name), bounds=rect(name);
      if(!text.includes(expected)||!ink.length||ink.some(r=>r.left<bounds.left-1||r.right>bounds.right+1||
        r.top<bounds.top-1||r.bottom>bounds.bottom+1)||
        name.scrollWidth>name.clientWidth+1||name.scrollHeight>name.clientHeight+1||!whole(name,rect(row)))
        return "Open name cut "+JSON.stringify({text,bounds,ink,times,width:name.scrollWidth,height:name.scrollHeight});
    }
    const problem=clipped();
    if(problem)errors.push(problem);
    const fields=all("${timingFields}",row), controls=all("[data-part-start]",row);
    if(fields.length!==2||[...controls,...fields].some(e=>rect(e).top<rect(name).bottom-1||!whole(e,rect(row))))
      errors.push("Starts and Wait below name "+JSON.stringify({words:clean(row),name:rect(name),fields:fields.map(rect)}));
    const old=name.getAttribute("style");
    try{
      for(const [key,value] of Object.entries({"transition":"none","white-space":"nowrap","overflow":"hidden","text-overflow":"ellipsis"}))
        name.style.setProperty(key,value,"important");
      return {errors,red:problem?undefined:clipped()};
    }finally{
      if(old===null)name.removeAttribute("style");else name.setAttribute("style",old);
    }
  })()`);
  check(!result.errors.length,"Design Phone and computer timing-long "+state+" "+p.viewportSize()!.width,result.errors);
  if(state==="open"){
    const what="timing-long-open "+p.viewportSize()!.width+" one line with hidden overflow";
    if(result.red)noteBreak("Phone and computer",what,result.red);
    else check(false,what+" did not prove clipping",result);
  }
}
async function partOrder(p: Page, check: Check, expected: string[], state: string) {
  const data = await js<{
    list: string[], outline: string[], open: boolean, visibleValley: boolean, arrows: string[][], order:string[]
  }>(p, `(()=>{
    ${panelJS}
    const items=moves.map(moveRow), sc=listOf(items);
    const valley=items.find(row=>/Valley/.test(clean(row)));
    const visibleValley=!!valley&&(!sc||whole(valley,rect(sc)))&&whole(valley,{top:0,left:0,right:innerWidth,bottom:innerHeight});
    const arrows=items.map(row=>all("button",row).map(clean));
    const layerRows=all('[data-outline-qid] > [data-outline-row]',document.querySelector("${layers}"));
    const order=layerRows.map(e=>e.parentElement.dataset.outlineQid).filter(id=>${N(ids)}.includes(id));
    const outline=${N(expected)}.map(id=>{
      const row=layerRows.find(e=>e.parentElement.dataset.outlineQid===id);
      return row?clean(row):"";
    });
    return {list:items.map(clean),order,outline,visibleValley,arrows,open:!!fold?.open};
  })()`);
  const norm = (s:string)=>s.replace(/^[^A-Za-z]*T\s+(?=T)/,"").replace(/[^A-Za-z]/g,"").toLowerCase();
  check(data.open&&data.arrows.length===10&&data.arrows.every(pair=>pair.join("")==="↑↓"),state+" Parts open with both arrows",data);
  if(state==="after ↓")check(data.visibleValley,"Valley in sight",data);
  check(N(data.order)===N(expected),state+" Layers order",{order:data.order,expected});
  check(data.list.length===10 && data.list.every((s,i)=>norm(s)===norm(data.outline[i]!)),state+" kinds and words in Layers order",data);
}
for (const width of [390,1280]) describe(`${width}px`,()=>{
  function row(title:string,ten:boolean,body:(p:Page,check:Check)=>Promise<void>, text="Water") {
    it(title, async()=>{
      const s=await openStage({ runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true });
      const errors:string[]=[];
      const check:Check=(ok,what,got)=>{if(!ok) errors.push(what+" saw "+N(got))};
      try {
        const url=await lake(s,ten,text);
        const p=await s.open(width,width===390?844:900);
        p.setDefaultTimeout(6000);
        p.setDefaultNavigationTimeout(15000);
        try {
          await go(p,url);
          await mapCity(p);
          await timing(p);
          await body(p,check);
        } catch(e) {
          errors.unshift(String(e)+" saw "+N({words:await seen(p),errors:p.said}));
          await picture(p,"stopped-"+title.split(" ").slice(0,3).join("-")+"-"+ten);
        }
        if(errors.length)throw Error(errors.join(" | "));
      } finally {await s.close()}
    },90000);
  }
  row("T157.1 row 2 All at once reference drawing and row controls",false,async(p,check)=>{
    await at(p,top).evaluate((e:any)=>e.scrollIntoView({block:"start",behavior:"instant"}));
    await picture(p,"save-bar");
    await design(p,check,"timing-initial");
    await timeline(p,check,"All at once",0);
    for(const name of ["Address","Choice"]){
      await choose(p,name,name==="Choice");
      await picked(p,check,name);
    }
  });
  row("T157.1 row 1 one timeline before Save and after reload",false,async(p,check)=>{
    const together=await timeline(p,check,"initial All at once",0);
    await sequence(p);
    await design(p,check,"timing-unsaved");
    const before=await timeline(p,check,"before Save",.8);
    check(together.length===5&&before.length===5&&before.every((line,i)=>line.ink===together[i]?.ink&&Math.abs(line.width-together[i]!.width)<=1),"same drawing as All at once",before);
    await save(p);
    await p.reload();
    await timing(p);
    await design(p,check,"timing-reloaded");
    await timeline(p,check,"after reload",.8);
    check(await button(inspector(p),"One after another").getAttribute("aria-pressed")==="true","stored sequence",await seen(inspector(p)));
  });
  row("T157.1 row 2 gap, mouse, Enter and All at once",false,async(p,check)=>{
    await stored(p);
    const gap=inspector(p).locator("select").filter({visible:true,has:p.locator("option").filter({hasText:/^0\.4\s*s$/})}).first();
    await gap.selectOption({label:"1 s"});
    await settle(p);
    check(await gap.evaluate((e:any)=>e.selectedOptions[0].text)==="1 s","Gap 1 s",await gap.inputValue());
    await design(p,check,"timing-gap");
    await timeline(p,check,"Gap 1",1.4);
    for(const name of ["Address","Choice"]){
      await choose(p,name,name==="Choice");
      await design(p,check,"timing-"+name.toLowerCase());
      await picked(p,check,name);
    }
    await button(inspector(p),"All at once").click();
    await settle(p);
    await design(p,check,"timing-together");
    await timeline(p,check,"All at once",0);
  });
  for(const ten of [false,true])row("T157.2 row 1 whole window "+(ten?"Ten":"Lake"),ten,async(p,check)=>{
    const screen=ten?"timing-ten":"panel-section-timing";
    await stored(p);
    await design(p,check,screen,ten);
    await choose(p,"Title");
    await design(p,check,screen+"-title",ten,false,true);
    if(!await titleTiming(p).isVisible()){
      check(false,"Title row must open",await seen(inspector(p)));
      // The earlier single-time list cannot open a part. Reach the same refusal
      // through T147's Animation shortcut so its fit is still measured.
      await at(p,'[data-outline-qid="title"] > [data-outline-row]').click();
      await at(inspector(p),'[data-insp-tab-btn="Animation"]').click();
      await at(inspector(p),"[data-part-timing]").click();
      await titleTiming(p).waitFor();
    }
    await at(titleTiming(p),"[data-timing-desktop]:enabled").click();
    const field=at(titleTiming(p),'[data-look-editing="motion.in.delay_ms@desktop"] input');
    await field.waitFor();
    let block=true;
    const edits:Obj[]=[];
    await p.route("**/*",async route=>{
      const r=route.request();
      if(r.method()==="POST"&&new URL(r.url()).pathname.endsWith("/looks/plan")){
        const data=r.postDataJSON();
        if(data.part?.questionId==="title"&&Object.keys(data.changes??{}).length){
          edits.push(data.changes);
          if(block)return route.fulfill({status:422,json:{code:"unknown",error:"zebra".repeat(40)}});
        }
      }
      await route.fallback();
    });
    await field.fill("1.4");
    await p.keyboard.press("Tab");
    const retry=button(inspector(p),"Retry");
    await retry.waitFor();
    await design(p,check,screen+"-refused",ten,false,true,true);
    const feedback=await seen(inspector(p));
    check(feedback.includes("Not changed. Try again.")&&!feedback.includes("zebra")&&await at(titleTiming(p),"[data-timing-wait] input").inputValue()==="1.4","refused Wait stays",feedback);
    block=false;
    await retry.click();
    await retry.waitFor({state:"hidden"});
    check(edits.length===2&&edits.every(e=>e["motion.in.delay_ms@desktop"]===1400&&e["motion.in.start@desktop"]==="delay"),"refused Wait retried",edits);
    await design(p,check,screen+"-retry",ten,false,true);
    await save(p);
    await timing(p);
    await choose(p,"Title");
    await design(p,check,screen+"-saved",ten,false,true);
    check(!await retry.isVisible()&&!(await seen(inspector(p))).includes("zebra"),"refusal cleared",await seen(inspector(p)));
  });
  row("T157.2 row 1 a long name in the open row",false,async(p,check)=>{
    await stored(p);
    await longName(p,check,"closed");
    await choose(p,"Text");
    await design(p,check,"timing-long-open");
    await picked(p,check,"Text");
    await longName(p,check,"open");
    await choose(p,"Title");
    await picked(p,check,"Title");
    await longName(p,check,"closed again");
  },longText);
  row("T157.2 row 2 Parts and Valley reorder survive reload",true,async(p,check)=>{
    await stored(p);
    const fold=parts(p);
    const wanted=[...ids];
    for(const state of ["before","reloaded"]){
      const closed=await js<boolean>(p,`(()=>{${panelJS}
        const controls=all("*").filter(e=>["Move on","Parts appear","Screen timeline"].includes(own(e)));
        const y=name=>controls.find(e=>own(e)===name)?.getBoundingClientRect().top;
        return !!fold&&!fold.open&&rect(summary).top>y("Move on")&&rect(summary).bottom<=y("Parts appear")+1})()`);
      check(closed,state+" Parts closed under Move on",await seen(inspector(p)));
      if(await fold.isVisible()&&!await fold.evaluate((e:any)=>e.closest("details").open))await fold.click();
      await settle(p);
      await design(p,check,state==="before"?"timing-parts":"timing-parts-reloaded",true,true);
      await partOrder(p,check,wanted,state);
      if(state==="reloaded")break;
      const downs=inspector(p).locator("button").filter({hasText:/↓/,visible:true});
      const index=await js<number>(p,`(()=>{${panelJS}
        return moves.findIndex(b=>/Valley/.test(clean(moveRow(b))))})()`);
      // The old list says only Text. Use its position from Layers to test the move there too.
      const down=downs.nth(index<0?wanted.indexOf("valley"):index);
      if(!await down.isVisible()){check(false,"Valley down",await seen(inspector(p)));return;}
      await down.scrollIntoViewIfNeeded();
      await down.click();
      await settle(p);
      wanted.splice(7,2,"card","valley");
      await design(p,check,"timing-parts-moved",true,true);
      await partOrder(p,check,wanted,"after ↓");
      await save(p);
      await p.reload();
      await timing(p);
    }
  });
});
