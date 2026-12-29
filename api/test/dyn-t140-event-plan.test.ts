import { beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { EDITOR, openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import type { Locator, Page } from "playwright";
import { judge } from "./helpers/dyn-data-design";
import { edgeFaults, snap } from "./helpers/dyn-t227-page";
import { toTop } from "./helpers/dyn-t308-pieces";
import { breakIt, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const widths = [390, 1280] as const;
const rules = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Screen = "data-grid" | "data-cell" | "data-shop";
type Rule = typeof rules[number];

function check(ok: unknown, message: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(message + " — " + JSON.stringify(seen));
}
async function once(item: Locator, what: string) {
  const count = await item.count();
  check(count === 1, "Expected one visible " + what, {count, texts: await item.allInnerTexts()});
}
const shown = (area: Page | Locator, css: string) => area.locator(css).filter({visible:true});
const words = (area: Page | Locator, text: string | RegExp) => area.getByText(text, {exact:true}).filter({visible:true});
const button = (area: Page | Locator, text: string | RegExp) =>
  shown(area, "button, a, [role=button], summary, [role=tab]").filter({
    hasText:typeof text==="string"?new RegExp("^\\s*"+text.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$"):text,
  });
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");

for (const width of widths) describe(width + "px", () => {
  const row = (name: string, run: (s: Session) => Promise<void>) =>
    it(name, async () => {
      const s = await fresh(width);
      try { await run(s); } finally { await s.close(); }
    }, 45_000);

  row("T140.1 row 1 — one table and Copy plan", async ({p}) => {
    const area = plan(p);
    await once(shown(area, "table,[role=table]"), "table");
    const matrix = await readTable(p);
    check(matrix.white, "Expected a white table", matrix);
    check(matrix.heads.length === 3 && matrix.heads.includes("pine") && matrix.heads.includes("shop"), "Connection columns", matrix);
    check(matrix.rows.length === 31, "One row per moment", matrix);
    await checkCrossings(p, matrix, false);
    const old = await button(area, /^(Grid|Cell|Copy)$/i).allInnerTexts();
    check(!old.length, "Old navigation remains", old);
    await button(area, "Copy plan").click();
    await copyOpened(p);
  });

  row("T140.1 row 2 — all legacy moments, events and 62 add buttons reachable", async ({p, legacy}) => {
    const old = await legacy();
    const matrix = await readTable(p);
    const matched = matrix.rows.map(r => matchMoment(r, old));
    check(old.length === 31 && new Set(old.map(m => m.id)).size === 31 &&
      matched.length === 31 && matched.every(Boolean) && new Set(matched).size === 31,
      "Missing, repeated or unknown moments", {old, matched, matrix});
    await checkCrossings(p, matrix, true);
  });

  row("T140.2 row 1 — double click opens one inline event and its filters", async ({p}) => {
    await event(p, "Start").dblclick();
    await frame(p);
    await once(nameBox(p), "Event name");
    await once(button(p,"Save cell"), "open event editor");
    await inline(p);
    const cell = editor(p);
    await settingsOnce(cell, ["Event name", "Send as"]);
    await picked(cell, "Event");
    const values = await shown(cell, "input,textarea").evaluateAll(es => es.map((e:any) => e.value));
    for (const value of ["Colour", "Gold"]) check(values.filter(v => v === value).length === 1, "Missing or repeated " + value, values);
    for (const text of ["+ Add field", "Remove", "Cancel", "Save cell"]) await once(button(cell, text), text);
    await closed(cell, "Only when");
    await openFieldOptions(cell);
    await settingsOnce(cell, ["source", "changes", "group", "skip when empty", "field removal"]);
    await onlyWhen(cell).click();
    await settingsOnce(cell, ["Event name", "Send as", "frequency", "Welcome", "Details", "First purchase only", "Plan purchases only", "Only new accounts"]);
  });

  row("T140.2 row 2 — Cancel restores Start without writing", async s => {
    const {p}=s;
    await rename(p);
    await button(editor(p), "Cancel").click();
    await event(p, "Start").click();
    const name = await nameBox(p).inputValue();
    check(name === "Start" && s.writes.length===0, "Cancel must discard Begin", {name,writes:s.writes});
  });

  row("T140.2 row 3 — one stored Begin, Next survives filter and late reply", async s => {
    const {p, stored, read} = s;
    await rename(p);
    await button(editor(p), "Save cell").click();
    await event(p, "Begin").waitFor();
    await frame(p);
    check(!s.writes.length, "Save cell wrote to server", s.writes);
    const hold = await holdSave(s);
    try {
      await save(p).dblclick();
      await hold.stored();
      check(Number(s.writes.length) === 1 && s.writes[0]!.includes('"Begin"'), "Expected one write with Begin", s.writes);
      await event(p, "Begin").click();
      await nameBox(p).fill("Next");
      await sendingOnly(p);
      const matrix = await readTable(p);
      check(matrix.rows.length === 2 && hasMoment(matrix, "Funnel started") && hasMoment(matrix, "Purchase"), "Filter for moments that send", matrix);
      await draft(p, "Next", true);
      await hold.release();
      await draft(p, "Next", true);
      await button(editor(p), "Cancel").click();
      await event(p, "Begin").waitFor();
      await draft(p, null, false);
      await reload(p);
      await event(p, "Begin").waitFor();
      const actual = await read();
      const expected = replaceStart(stored);
      check(Number(s.writes.length) === 1 && equal(expected, actual), "Only the name may change", {stored, expected, actual, writes:s.writes});
    } finally { await hold.release(); }
  });

  row("T140.2 row 4 — browser Back distinguishes open from edits, Cancel clears guard", async s => {
    const {p} = s;
    const failures:string[]=[];
    for (const change of ["none","name","add","remove"]) try {
      await fromList(s);
      await event(p, "Start").click();
      const before = await fields(editor(p));
      if (change === "name") await nameBox(p).fill("Begin");
      if (change === "add") await button(editor(p), /^\+?\s*Add field$/i).click();
      if (change === "remove") await removeField(editor(p));
      if (change !== "none") {
        await back(s, true);
        const after = await fields(editor(p));
        const name = await nameBox(p).inputValue();
        check(name === (change === "name" ? "Begin" : "Start") &&
          after.length === before.length + (change === "add" ? 1 : change === "remove" ? -1 : 0) &&
          after.includes("Colour") === (change !== "remove"), "Back lost " + change, {name,before,after});
        await button(editor(p), "Cancel").click();
      }
      await back(s, false);
    } catch (error) {
      failures.push(change+" — "+String(error));
      p.removeAllListeners("dialog");
      p.on("dialog",d=>{ void d.accept().catch(()=>{}); });
    }
    check(!failures.length && !s.writes.length, "Back or Cancel", {failures,writes:s.writes});
  });

  row("T140 repair row 3 — editing Next clears Saved", async ({p}) => {
    await saveBegin(p);
    await prove(p,"Phone and computer","Saved below Save",()=>savedBesideSave(p),saved(p),
      {position:"relative",top:"50px"});
    await event(p,"Begin").click();
    await nameBox(p).fill("Next");
    await saved(p).waitFor({state:"hidden",timeout:1200}).catch(()=>{});
    await frame(p);
    const cleared=async()=>check(!await status(p).filter({hasText:/\bSaved\b/i}).count(),
      "Saved still shown after editing Next",await footer(p));
    await insertedFault(p,save(p),'<span data-l11-status>Saved.</span>',"Words","stale Saved after Next",cleared);
  });

  if (width===1280) row("T140 repair row 4 — late Save leaves Unsaved changes", async s => {
    const {p}=s;
    await lateSave(s,async release=>{
      // Record the foot across the reply, including a transient Saved.
      await p.evaluate(`(() => {
        const read = () => [...document.querySelectorAll('[data-l11-status]')]
          .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).map(e=>e.innerText.trim()).join(" ");
        window.t140History = [read()];
        window.t140Observer = new MutationObserver(()=>{
          const value=read();
          if(value!==window.t140History.at(-1)) window.t140History.push(value);
        });
        window.t140Observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true});
      })()`);
      await release();
      await status(p).filter({hasText:/^\s*Unsaved changes\.?\s*$/}).waitFor({timeout:2000}).catch(()=>{});
      await draft(p,"Later",true);
      const unsaved=async()=>{
        const history=await p.evaluate<string[]>("window.t140History");
        check(!history.some(t=>/\bSaved\b/i.test(t)) && /^Unsaved changes\.?$/.test(history.at(-1)??"") &&
          s.writes.length===2,"Expected only Unsaved changes after reply",{history,writes:s.writes});
      };
      await unsaved();
      await replaceWords(status(p),"Saved.","Words","late Saved over a newer draft",unsaved);
      await p.evaluate("window.t140Observer.disconnect()");
    });
  });

  if (width===1280) row("T140 repair row 5 — removing Pine discards the open draft", async ({p}) => {
    await rename(p);
    await shown(p,'[data-insp-screen="scr-connections"]').click();
    const pine=shown(p,"[data-l11-edit]").filter({has:words(p,"Pine")});
    await pine.click();
    await shown(p,"[data-l11-editor] [data-l11-remove]").click();
    const confirm=shown(p,"dialog[open], [role=dialog]").filter({hasText:/Pine/i});
    await button(confirm,"Remove").click();
    await pine.waitFor({state:"hidden"});
    await showGrid(p);
    await insertedFault(p,save(p),'<input name="event" value="Begin">',"One place","orphaned Pine draft",async()=>{
      const heads=(await readTable(p)).heads;
      const page=await p.locator("body").innerText();
      const values=await shown(p,"input, textarea, select").evaluateAll(es=>es.map((e:any)=>e.value));
      const opened=await nameBox(p).count()+await button(plan(p),"Save cell").count();
      check(equal(heads,["moment","shop"]) && !opened && !/\bBegin\b/i.test([page,...values].join(" ")),
        "Removed Pine left a draft or editor",{heads,opened,page,values});
    });
  });

  row("T140 repair row 6 — purple when beside Start alone", async ({p}) => {
    await event(p,"Start").click();
    const cell=editor(p);
    await onlyWhen(cell).click();
    const first=shown(cell,"[name=first_purchase_only]").or(cell.getByRole("switch",{name:"First purchase only"}));
    if (await first.count()) await first.click();
    else await words(cell,"First purchase only").click();
    await button(cell,"Save cell").click();
    await nameBox(p).waitFor({state:"hidden"});
    await frame(p);
    await picture(p,"data-grid-when");
    await prove(p,"Look","magenta when beside Start",()=>whenMark(p),words(grid(p),/^when$/i),
      {color:"#ff00ff"});
    await insertedFault(p,event(p,"Red"),"<span>when</span>","One place","when beside Red",()=>whenMark(p));
  });

  row("T140 repair row 7 — 40-letter column title and unchanged height", async ({p}) => {
    const baseline=await headerHeight(p);
    await shown(p,'[data-insp-screen="scr-connections"]').click();
    await shown(p,"[data-l11-edit]").filter({has:words(p,"Shop")}).click();
    const settings=shown(p,"[data-l11-editor]");
    await shown(settings,"input[name=name]").fill(longConnection);
    await button(settings,"Done").click();
    await settings.waitFor({state:"hidden"});
    await showGrid(p);
    const region=await markRegion(p,"data-grid");
    await picture(p,"data-grid-long");
    const issues=await design(p,region,"data-grid","-long");
    await prove(p,"Look","thick line between moments",async()=>{
      const faults=await gridLines(p);
      check(!faults.length,"Moment table lines",faults);
    },shown(shown(momentTable(p),"tbody tr[data-l11-moment]").nth(1),"td").first(),
      {"box-shadow":"inset 0 3px #EEF1F6"});
    const head=await longHeader(p,baseline);
    if((await head.textContent())?.trim()===longConnection)
      await prove(p,"Phone and computer","column without ellipsis",()=>longHeader(p,baseline),head,{"text-overflow":"clip"});
    else await replaceWords(head,"WWW","Phone and computer","column without ellipsis",()=>longHeader(p,baseline));
    await prove(p,"Phone and computer","missing full title",()=>longHeader(p,baseline),
      head.locator("xpath=ancestor-or-self::*[@title][1]"),{},"title");
    await prove(p,"Phone and computer","tall column heading",()=>longHeader(p,baseline),
      head.locator("xpath=ancestor-or-self::*[self::th or @role='columnheader'][1]"),{"padding-top":"80px"});
    check(!issues.length,"Design data-grid-long",issues);
  });

  row("T140 repair row 8 — empty event refusal aligned below Event name", async ({p}) => {
    await event(p,"Start").click();
    await nameBox(p).fill("");
    await button(editor(p),"Save cell").click();
    const alert=shown(editor(p),"[role=alert]").filter({hasText:/\S/});
    await alert.first().waitFor({timeout:1800}).catch(()=>{});
    await frame(p);
    await prove(p,"Look","refusal shifted right",()=>refusal(p,alert),alert,{position:"relative",left:"25px"});
    await prove(p,"Look","refusal too far below",()=>refusal(p,alert),alert,{position:"relative",top:"30px"});
  });

  row("T140 repair row 9 — Design data-grid-menu "+width, async ({p}) => {
    await columnMenu(p);
  });

  if (width===390) row("T140 repair row 10a — Names in reports", async ({p}) => {
    const reports=button(plan(p),/^Names in reports/i);
    await reports.click();
    await frame(p);
    const empty=words(plan(p),"No questions yet.");
    await prove(p,"Words","wrapped No questions yet.",()=>singleLine(empty),empty,
      {display:"block",width:"24px","max-width":"24px","white-space":"normal","overflow-wrap":"anywhere"});
  });
  if (width===390) row("T140 repair row 10b — Colour changes", async ({p}) => {
    await event(p,"Start").click();
    const cell=editor(p);
    await once(fieldNames(cell),"Colour field");
    check(equal(await fields(cell),["Colour"]),"Expected Colour",await fields(cell));
    const more=button(cell,/^\s*More\b/i);
    await once(more,"Colour's More");
    await more.click();
    const change=shown(cell,'select[name=change]').or(cell.getByRole("combobox",{name:/^Changes?$/i})).filter({visible:true});
    await once(change,"Change list");
    await changeOptions(change);
    await replaceWords(change.locator("option").filter({hasText:/^After first word$/}),"After the first word",
      "Words","old Change option",()=>changeOptions(change));
  });

  row("T140 repair row 11 — Design Phone and computer data-grid "+width+" — decision 27", async ({p}) => {
    const pine=await findOne(pineName(p),"Pine heading name",headers(p));
    await prove(p,"Phone and computer","Pine heading moved down 4px",()=>headingLine(p),pine,
      {position:"relative",top:"4px"});
  });

  if(width===1280) row("T140 repair row 12 — decision 30, Cancel clears the last edit after a late Save", async s=>{
    const {p}=s;
    await lateSave(s,async release=>{
      await release();
      await draft(p,"Later",true);
      await button(editor(p),"Cancel").click();
      await draft(p,null,false);
      await once(event(p,"Next"),"stored Next after Cancel");
      await once(save(p),"Connectors Save");
      const foot=(await status(p).allInnerTexts()).join(" ").trim();
      const off=await save(p).isDisabled();
      check((!foot || /^Saved\.?$/.test(foot)) && off && s.writes.length===2,
        "Cancel must leave Save off and the foot empty or Saved",{foot,off,writes:s.writes});
    });
  });

  if(width===1280) row("T140 repair row 13 — decision 31, Save settings stores Begin while Later stays unsaved", async s=>{
    const {p}=s;
    await rename(p);
    await button(editor(p),"Save cell").click();
    await event(p,"Begin").waitFor();
    await frame(p);
    check(s.writes.length===0,"Save cell wrote before Save settings",s.writes);
    const settings=await findOne(p.getByRole("button",{name:/\bSave settings\b/i})
      .or(button(p,/^\s*Save settings\b/i)).or(shown(p,'[title="Save settings" i]')).filter({visible:true}),
      "Save settings above the table",shown(p,'button,a,[role=button],input[type=button]'));
    const hold=await holdSave(s);
    try {
      await settings.click();
      await hold.stored();
      await event(p,"Begin").click();
      await nameBox(p).fill("Later");
      await draft(p,"Later",true);
      await hold.release();
      await draft(p,"Later",true);
      const alerts=await shown(p,"[role=alert]").allInnerTexts();
      const foot=await status(p).allInnerTexts();
      const actual=await s.read(),expected=replaceStart(s.stored);
      const puts=writesIn(p).filter(w=>w.method==="PUT" && connectors.test(w.path));
      check(!alerts.length && /^Unsaved changes\.?$/.test(foot.join(" ").trim()) &&
        puts.length===1 && puts[0]!.body.includes('"Begin"') && equal(actual,expected),
        "Save settings must store Begin once and leave Later unsaved without a refusal",
        {alerts,foot,actual,expected,writes:s.writes});
    } finally {await hold.release();}
  });

  if(width===1280) row("T140 repair row 14 — decision 32, Sending only drops Answer after Cancel", async ({p})=>{
    await addAtAnswer(p,"pine");
    await sendingOnly(p);
    await once(button(editor(p),"Cancel"),"Cancel for the new Answer event");
    await button(editor(p),"Cancel").click();
    await frame(p);
    const table=await readTable(p);
    check(!await nameBox(p).count() && !hasMoment(table,"Answer") && table.rows.length===2 &&
      hasMoment(table,"Funnel started") && hasMoment(table,"Purchase"),
      "Sending only must drop the cancelled Answer and retain both sending moments",table);
  });

  if(width===1280) row("T140 repair row 15 — decision 33, Shop Field names and Item ID value", async s=>{
    const {p}=s;
    await addAtAnswer(p,"shop");
    const cell=editor(p);
    await button(cell,"+ Add field").click();
    await frame(p);
    const lists=shown(cell,"select");
    const named=shown(cell,"select[name=field_name]").or(cell.getByRole("combobox",{name:/^Field$/i})).filter({visible:true});
    const field=await findOne(await named.count()?named:lists.filter({has:p.locator('option[value="transaction_id"]')}),
      "Shop Field list",lists);
    await shopFields(field);
    await replaceWords(field.locator('option[value="items[0].item_id"]'),"items[0].item_id",
      "Words","raw Item ID in the Shop Field list",()=>shopFields(field));
    const actual=await s.read();
    check(!s.writes.length && equal(actual,s.stored),"Adding a Shop field wrote the plan",{writes:s.writes,actual,stored:s.stored});
  });

  for (const screen of ["data-grid","data-cell","data-shop"] as const) describe(screen, () => {
    const findings: Finding[] = [];
    // One visit per group. Record each state before any fault is planted in it.
    beforeAll(async () => {
      const s = await fresh(width);
      try {
        await states(s, screen, async (suffix = "") => {
          const key = screen + suffix;
          const region = await markRegion(s.p, screen);
          try { await picture(s.p, key); }
          catch (error) { findings.push({rule:"Look", says:key + " " + String(error)}); }
          const measure = () => design(s.p, region, screen, suffix);
          const base = await measure();
          if(screen==="data-grid") base.push(...await gridLines(s.p));
          for (const f of base) findings.push({...f, says:key + " " + f.says});
          for (const rule of rules) {
            if (!await plant(s.p, region, screen, rule, key + " " + width, measure, base))
              findings.push({rule, says:key + " missed its planted fault"});
          }
          if(screen==="data-grid" && suffix==="-reports")
            findings.push(...await reportsBreaks(s.p,measure,width));
        });
      } catch(error) {
        findings.push({rule:"Controls",says:"Could not exercise all states — "+String(error)});
      } finally { await s.close(); }
    }, 75_000);
    for (const rule of rules) it("Design " + rule + " " + screen + " " + width, () => {
      const red = findings.filter(f => f.rule === rule);
      check(!red.length, rule + " " + screen, red);
    });
  });
});

const longConnection="W".repeat(40);

async function lateSave(s:Session,inspect:(release:()=>Promise<void>)=>Promise<void>) {
  const {p}=s;
  await saveBegin(p);
  await event(p,"Begin").click();
  await nameBox(p).fill("Next");
  await button(editor(p),"Save cell").click();
  await event(p,"Next").waitFor();
  const hold=await holdSave(s,"Next");
  try {
    await save(p).click();
    await hold.stored();
    await event(p,"Next").click();
    await nameBox(p).fill("Later");
    await draft(p,"Later",true);
    await inspect(hold.release);
  } finally {await hold.release();}
}

async function addAtAnswer(p:Page,connection:"pine"|"shop") {
  const table=await readTable(p);
  const row=table.rows.find(r=>isMoment(r,"Answer")),col=table.heads.indexOf(connection);
  check(row && col>0,"Missing Answer crossing for "+connection,table);
  const cell=crossing(p,row,col);
  const add=await findOne(button(cell,"+"),"Answer + under "+connection,cell);
  await add.click();
  await nameBox(p).waitFor();
}

async function shopFields(field:Locator) {
  const options=await field.evaluate((e:any)=>[...e.options].filter(o=>!o.hidden && !o.closest("optgroup[hidden]"))
    .map(o=>({name:String(o.label).trim(),value:String(o.value),disabled:o.matches(":disabled")})));
  const names=options.map(o=>o.name.toLowerCase());
  const required=["Items","Item ID","Item name","Item price","Item quantity","Email"];
  check(new Set(names).size===names.length && names.every(t=>!/[\[\]._]/.test(t)) &&
    !names.includes("user id") && options.every(o=>o.value!=="user_data.user_id") &&
    required.every(t=>options.some(o=>!o.disabled && o.name===t)) &&
    options.find(o=>o.name==="Item ID")?.value==="items[0].item_id",
    "Words needs unique Shop Field names without User ID or user_data.user_id and Item ID mapped to items[0].item_id",options);
}

async function footer(p:Page) {
  return {status:await status(p).allInnerTexts(),save:await save(p).boundingBox(),foot:await status(p).first().boundingBox({timeout:500}).catch(()=>null)};
}
async function saveBegin(p:Tab) {
  await rename(p);
  await button(editor(p),"Save cell").click();
  await event(p,"Begin").waitFor();
  await commitPlan(p,0);
  await savedBesideSave(p);
}
async function savedBesideSave(p:Page) {
  const seen=await footer(p);
  const {save,foot}=seen;
  check(save && foot && seen.status.length===1 && /^Saved\.?$/.test(seen.status[0]!.trim()) &&
    foot.x+foot.width<=save.x+1 && Math.min(foot.y+foot.height,save.y+save.height)>Math.max(foot.y,save.y),
    "Expected Saved at the foot beside Save",seen);
}

// Keep a handle while breaking the real element. The fault can invalidate its
// locator (or change which nodes are visible). Always put it back afterwards.
async function prove(p:Page,rule:Rule,what:string,measure:()=>Promise<unknown>,item:Locator,
  styles:Record<string,string>,attribute?:string) {
  await measure();
  await once(item,what);
  const handle=await item.elementHandle();
  check(handle,"Missing fault target",what);
  const key=attribute??"style", old=await handle.getAttribute(key);
  try {
    if(attribute) await handle.evaluate((e:any,key)=>e.removeAttribute(key),key);
    else await handle.evaluate((e:any,values)=>{
      e.style.setProperty("transition","none","important");
      for(const [name,value] of Object.entries(values)) e.style.setProperty(name,value,"important");
    },styles);
    await frame(p);
    await redOnFault(p,rule,what,measure);
  } finally {
    await handle.evaluate((e:any,{key,old})=>old===null?e.removeAttribute(key):e.setAttribute(key,old),{key,old});
    await handle.dispose();
    await frame(p);
  }
}
async function redOnFault(p:Page,rule:Rule,what:string,measure:()=>Promise<unknown>) {
  try { await measure(); }
  catch(error) {
    if(!(error instanceof Error) || !error.message.includes(" — ")) throw error;
    noteBreak(rule,"T140 "+p.viewportSize()!.width+" "+what,error.message);
    return;
  }
  throw new Error(rule+" missed planted fault — "+JSON.stringify(what));
}
async function insertedFault(p:Page,at:Locator,html:string,rule:Rule,what:string,measure:()=>Promise<unknown>) {
  await measure();
  await at.evaluate((e:any,html)=>e.insertAdjacentHTML("afterend",html),'<div data-t140-added>'+html+'</div>');
  try {
    await frame(p);
    await redOnFault(p,rule,what,measure);
  } finally {
    await p.evaluate("document.querySelector('[data-t140-added]').remove()");
  }
}
async function replaceWords(item:Locator,value:string,rule:Rule,what:string,measure:()=>Promise<unknown>) {
  const handle=await item.elementHandle();
  check(handle,"Missing fault target",what);
  const original=await handle.textContent();
  try {
    await handle.evaluate((e:any,t)=>{e.textContent=t;},value);
    await redOnFault(item.page(),rule,what,measure);
  } finally {
    await handle.evaluate((e:any,t)=>{e.textContent=t;},original);
    await handle.dispose();
  }
}

async function whenMark(p:Page) {
  const result=await grid(p).evaluate((table:any)=>{
    const win=globalThis as any;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1;
    const elements=[...table.querySelectorAll("*")].filter(visible);
    const marks=elements.filter(e=>e.innerText?.trim().toLowerCase()==="when" &&
      ![...e.children].some((child:any)=>child.innerText?.trim().toLowerCase()==="when"));
    const label=(e:any)=>e.innerText.trim().replace(/\s*when$/i,"");
    const events=elements.filter(e=>e.matches("button,a,[role=button]") && /^(Start|Red)$/.test(label(e)));
    return {events:events.map(e=>e.innerText),marks:marks.map(e=>{
      const cell=e.closest("td,[role=cell]");
      const box=e.getBoundingClientRect().toJSON(), x=box.left+box.width/2, y=box.top+box.height/2;
      const top=win.document.elementFromPoint(x,y);
      const near=events.filter(a=>cell?.contains(a)).map(a=>({name:label(a),box:a.getBoundingClientRect().toJSON()}));
      return {near,box,ink:win.getComputedStyle(e).color,ground:win.getComputedStyle(e).backgroundColor,
        inSight:!!top && (e.contains(top)||top.contains(e))};
    })};
  });
  const mark=result.marks[0], start=mark?.near[0];
  check(result.events.some(t=>/^Red\b/.test(t)) && result.marks.length===1 && mark?.inSight &&
    start && /^Start\b/.test(start.name) && Math.min(start.box.bottom,mark.box.bottom)>Math.max(start.box.top,mark.box.top) &&
    mark.ink==="rgb(91, 63, 214)" && mark.ground==="rgb(239, 234, 255)",
    "Expected a purple when (#5B3FD6 on #EFEAFF) in sight beside Start alone",result);
}

const headers=(p:Page)=>shown(grid(p),"thead th,th[scope=col],[role=columnheader]");
async function headingLine(p:Page) {
  // A cell or a flex wrapper can be centred even when its text isn't.
  const seen=await headers(p).evaluateAll(es=>es.map((head:any)=>{
    const doc=head.ownerDocument, walker=doc.createTreeWalker(head,4);
    const words:{text:string;middle:number}[]=[];
    for(let node;node=walker.nextNode();) {
      const text=node.data.trim().toUpperCase();
      if(!/^(MOMENT|PINE|SHOP)$/.test(text) || node.parentElement.closest("[role=menu]")) continue;
      let owner=node.parentElement;
      while(doc.defaultView.getComputedStyle(owner).display==="contents") owner=owner.parentElement;
      if(!owner.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      const range=doc.createRange();
      range.selectNodeContents(node);
      for(const r of range.getClientRects()) if(r.width && r.height)
        words.push({text,middle:(r.top+r.bottom)/2});
    }
    return {heading:head.innerText,words};
  }));
  const labels=seen.flatMap(h=>h.words), y=labels.map(w=>w.middle);
  check(seen.length===3 && seen.every(h=>h.words.length===1) &&
    equal(labels.map(w=>w.text).sort(),["MOMENT","PINE","SHOP"]) && Math.max(...y)-Math.min(...y)<=1,
    "Phone and computer needs Moment, Pine and Shop text centres within 1px",seen);
}
async function headerHeight(p:Page) {
  const heads=await headers(p).evaluateAll(es=>es.map((e:any)=>({text:e.innerText,height:e.getBoundingClientRect().height})));
  check(heads.length===3,"Expected all three column heads",heads);
  return Math.max(...heads.map(h=>h.height));
}
async function longHeader(p:Page,baseline:number) {
  const height=await headerHeight(p);
  const column=headers(p).last();
  const seen=await column.evaluate((head:any,full)=>{
    const win=globalThis as any;
    const parts=[head,...head.querySelectorAll("*")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const name=parts.reverse().find(e=>/^W+(?:…|\.{3})?$/.test(e.textContent.trim()))??head;
    const style=win.getComputedStyle(name), text=name.textContent.trim();
    const title=name.closest("[title]");
    const clipped=name.scrollWidth>name.clientWidth+1 && name.clientWidth>1 && style.textOverflow==="ellipsis" &&
      /hidden|clip/.test(style.overflowX) && style.whiteSpace==="nowrap";
    return {text,title:head.contains(title)?title.title:"",width:name.clientWidth,needed:name.scrollWidth,
      overflow:style.overflowX,dots:style.textOverflow,wrap:style.whiteSpace,
      shortened:text===full?clipped:/^W+…$/.test(text)&&text.length<=full.length};
  },longConnection);
  check(seen.shortened && seen.title===longConnection && height<baseline+1,
    "Expected …, full title and unchanged header height",{seen,height,baseline});
  return words(column,/^W+(?:…|\.{3})?$/);
}
async function refusal(p:Page,alert:Locator) {
  await once(alert,"Event name refusal");
  const field=await nameBox(p).boundingBox();
  const line=await alert.evaluate((e:any)=>{
    const range=e.ownerDocument.createRange();
    range.selectNodeContents(e);
    return {left:range.getBoundingClientRect().left,box:e.getBoundingClientRect().toJSON(),text:e.innerText};
  });
  const gap=field && line.box.top-field.y-field.height;
  check(field && gap!==null && gap>=-0.99 && gap<=12 && Math.abs(line.left-field.x)<1,
    "Refusal must align within 12px below Event name",{field,line,gap});
}
async function singleLine(item:Locator) {
  await once(item,"No questions yet.");
  const lines=await item.evaluate((e:any)=>{
    const range=e.ownerDocument.createRange();
    range.selectNodeContents(e);
    return [...new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)))];
  });
  check(lines.length===1,"No questions yet. must fit one line",lines);
}
async function changeOptions(change:Locator) {
  const options=await change.evaluate((e:any)=>[...e.options].filter(o=>!o.hidden&&!o.disabled).map(o=>String(o.text).trim()));
  check(options.filter(t=>t==="After first word").length===1 &&
    !options.some(t=>/^(?:After the first word|Visitor['’]s unit)$/i.test(t)),
    "Colour needs After first word once, without After the first word or Visitor's unit",options);
}

async function findOne(matches:Locator,what:string,candidates:Locator) {
  const count=await matches.count();
  if(count!==1) check(false,"Expected one visible "+what,{
    count,candidates:await candidates.evaluateAll(es=>es.map((e:any)=>({html:e.outerHTML,value:e.value})))
  });
  return matches;
}
const pineName=(p:Page)=>words(headers(p),/^Pine$/i);
async function columnMenu(p:Page) {
  const name=await findOne(pineName(p),"Pine heading name",headers(p));
  const pine=name.locator("xpath=ancestor::*[self::th or @role='columnheader'][1]");
  const buttons=shown(pine,'summary, button, [role=button], input[type=button]');
  const dots=buttons.filter({hasText:/^\s*(?:⋯|…|\.{3})\s*$/});
  const trigger=await findOne(await dots.count()?dots:buttons,"Pine column menu button",pine);
  await trigger.click();
  await frame(p);
  const choices='input[type=button],input[type=submit],button,a,[role=menuitem]';
  const popups=shown(p,'.builder-pop,[role=menu],.menu,:popover-open');
  const fallback=shown(pine,"details[open] > :not(summary), [class*='pop']:not(button,summary)");
  const standard=popups.filter({has:shown(p,choices)});
  const menus=await standard.count()?standard:fallback.filter({has:shown(p,choices)});
  const local=menus.and(pine.locator("*"));
  const menu=await findOne(await local.count()?local:menus,"open Pine menu",pine.or(popups).or(shown(p,"input[type=button]")));
  await menu.evaluate((e:any)=>e.setAttribute("data-t140-menu",""));
  const region={root:"[data-t140-menu]",menu:true};
  await picture(p,"data-grid-menu");
  const entries=shown(menu,choices);
  const titles=()=>entries.evaluateAll(es=>es.map((e:any)=>String(e.matches("input")?e.value:e.innerText).trim()));
  const measure=async()=>[...twice(await labels(p,region.root)),...twice(await titles())];
  const issues=await judge(p,region);
  issues.push(...await measure());
  // Also reject an empty menu choice.
  const menuWords=async()=>{
    const actions=await titles();
    check(actions.length && actions.every(t=>{
      const count=t.split(/\s+/).filter(word=>/[\p{L}\p{N}]/u.test(word)).length;
      return count>=1 && count<=3;
    }),"Words needs one to three words per Pine menu choice",actions);
  };
  const inputs=shown(menu,"input[type=button]");
  if(await inputs.count()) await prove(p,"Words","empty Pine menu choice",menuWords,inputs.first(),{},"value");
  else await menuWords();
  const menuBox=async()=>{
    const actions=await titles();
    const seen=await menu.evaluate((e:any)=>{
      const win=globalThis as any, box=e.getBoundingClientRect().toJSON(), style=win.getComputedStyle(e);
      return {box,width:win.innerWidth,height:win.innerHeight,ink:style.borderTopColor,line:style.borderTopWidth,
        radius:style.borderTopLeftRadius,background:style.backgroundColor,shadow:style.boxShadow};
    });
    const {box}=seen;
    check(actions.length && actions.every(Boolean) && box.left>=-1 && box.top>=-1 &&
      box.right<=seen.width+1 && box.bottom<=seen.height+1,"Pine menu must be in sight",{actions,seen});
    check(seen.ink==="rgb(214, 221, 232)" && seen.line==="1px" && seen.radius==="8px" &&
      seen.background==="rgb(255, 255, 255)" && seen.shadow!=="none","Pine menu border, corners, ground and shadow",{actions,seen});
  };
  for(const rule of ["Words","Look","Controls","Phone and computer","One place"] as const) {
    if(!await plant(p,region,"data-grid",rule,"data-grid-menu "+p.viewportSize()!.width,measure,issues))
      issues.push({rule,says:"menu missed planted fault "+JSON.stringify(await titles())});
  }
  await prove(p,"Look","square menu",menuBox,menu,{"border-radius":"0"});
  await prove(p,"Minimal","menu outside window",menuBox,menu,{transform:"translateX(200vw)"});
  check(!issues.length,"Design data-grid-menu",issues);
}

async function reportsBreaks(p:Page,measure:()=>Promise<Finding[]>,width:number) {
  const faults:Finding[]=[];
  const table=momentTable(p);
  await once(table,"Moment table with reports open");
  await table.evaluate((e:any)=>{
    e.insertAdjacentHTML("afterend",'<table data-t140-extra><thead><tr><th>Moment</th></tr></thead></table>');
    const cell=e.querySelector('tbody tr[data-l11-moment] > :first-child, tbody tr > [scope=row]') ??
      e.querySelector('tbody tr > :first-child');
    cell.insertAdjacentHTML("beforeend",'<div data-t140-extra class="hint" style="display:block!important;white-space:pre!important">First hint line\nsecond hint line</div>');
  });
  try {
    await frame(p);
    const findings=await measure();
    for(const [rule,what,pattern] of [
      ["Words","two-line hint under moment",/a hint on 2 lines: First hint line second hint line/],
      ["Minimal","second Moment table",/moments and connections.*"tables":2/],
    ] as const) {
      const red=findings.find(f=>f.rule===rule && pattern.test(f.says));
      if(red)noteBreak(rule,"data-grid-reports "+width+" "+what,red.says);
      else faults.push({rule,says:"Missed "+what+" — "+JSON.stringify(findings)});
    }
  } finally {
    await p.evaluate("document.querySelectorAll('[data-t140-extra]').forEach(e=>e.remove())");
    await frame(p);
  }
  return faults;
}

// Only the first painted name in a moment's own first cell can qualify.
// If a hint elsewhere has the same words, retain the shared finding.
async function momentNames(p:Page) {
  return plan(p).evaluate((root:any)=>{
    const names=new Set<string>(), other=new Set<string>();
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const first=new Set<any>();
    for(const table of root.querySelectorAll("table,[role=table]")){
      if(!visible(table)||!/^Moment\b/i.test(table.querySelector("thead th,th[scope=col],[role=columnheader]")?.innerText.trim())) continue;
      for(const row of table.querySelectorAll("tbody tr,[role=row]")) {
        if(!visible(row)||row.children.length<2)continue;
        const cell=row.firstElementChild;
        const label=[cell,...cell.querySelectorAll("*")].find(e=>visible(e) &&
          !e.closest("button,select,svg,.hint,.form-hint,[data-design=hint]") &&
          [...e.childNodes].some(n=>n.nodeType===3 && /[\p{L}\p{N}]/u.test(n.data)));
        if(label)first.add(label);
      }
    }
    for(const e of root.querySelectorAll("*")) {
      if(!visible(e))continue;
      const text=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim().replace(/\s+/g," ");
      if(text) (first.has(e)?names:other).add(text);
    }
    return [...names].filter(t=>!other.has(t));
  });
}

// T227's pixel reader works on a viewport. Read every divider, including the
// group row, with enough overlap to clear the sticky headings on each scroll.
async function gridLines(p:Page):Promise<Finding[]> {
  const table=momentTable(p);
  await once(table,"Moment table");
  await toTop(table);
  const scroll=async (x:number,y:number)=>table.evaluate((t:any,[left,top])=>{
    t.parentElement.scrollTo({left,top,behavior:"instant"});
  },[x,y]);
  const faults:string[]=[];
  try {
    const {wide,high,step}=await table.evaluate((t:any)=>{
      const b=t.parentElement, top=b.getBoundingClientRect().top+b.clientTop;
      const height=Math.min(b.clientHeight,t.ownerDocument.defaultView.innerHeight-top);
      return {wide:b.scrollWidth-b.clientWidth,high:b.scrollHeight-b.clientHeight,
        step:height-t.tHead.getBoundingClientRect().height-12};
    });
    if(step<1) return [{rule:"Look",says:"No room for moment rows "+JSON.stringify({wide,high,step})}];
    for(const x of wide>0?[0,wide]:[0]) {
      const read=new Set<number>();
      for(let y=0;;y=Math.min(high,y+step)) {
        await scroll(x,y);
        const img=await snap(p);
        const g=await table.evaluate((t:any)=>{
          const b=t.parentElement, r=b.getBoundingClientRect(), box=t.getBoundingClientRect();
          const rows=Array.from(t.querySelectorAll("tbody tr")).filter((e:any)=>e.checkVisibility())
            .map((e:any)=>({bottom:e.getBoundingClientRect().bottom,name:e.cells[0].innerText.trim()}));
          return {left:Math.max(box.left,r.left+b.clientLeft,0),right:Math.min(box.right,r.left+b.clientLeft+b.clientWidth),
            bottom:r.top+b.clientTop+b.clientHeight,under:t.tHead.rows[0].cells[0].getBoundingClientRect().bottom,
            at:[b.scrollLeft,b.scrollTop],rows};
        });
        const right=Math.min(g.right,img.w), bottom=Math.min(g.bottom,img.h);
        if(y===0) {
          // The headline rule has its own ink. A second, body-coloured line
          // immediately below it is a fault too.
          const heading=[228,232,239], label="under headings at "+g.at;
          const ink=edgeFaults(img,label,g.under,g.left,right,[heading]);
          faults.push(...(ink.length?ink:edgeFaults(img,label,g.under,g.left,right,[heading,[238,241,246]])));
        }
        for(const [i,row] of g.rows.entries()) {
          if(row.bottom<g.under+4 || row.bottom>bottom-1) continue;
          read.add(i);
          faults.push(...edgeFaults(img,row.name+" at "+g.at,row.bottom,g.left,right));
        }
        if(y===high) {
          const missed=g.rows.filter((_,i)=>!read.has(i));
          if(!read.size || missed.length) faults.push("Unread lines at "+g.at+" "+JSON.stringify(missed));
          break;
        }
      }
    }
  } finally { await scroll(0,0); await frame(p); }
  return faults.map(says=>({rule:"Look",says}));
}

// These checks are specific to the two Event plan surfaces. The shared judge
// also measures the tabs, controls, table alignment, type, overflow and overlap.
async function design(p: Page, region: Region, screen: Screen, suffix: string) {
  const found = await judge(p, region);
  if (screen==="data-grid") {
    // Decision 23 applies only to the row name itself. Keep the helper's
    // typography, paragraph and hint checks, including hints in the same cell.
    const names=await momentNames(p);
    for(let i=found.length-1;i>=0;i--) {
      const finding=found[i]!;
      const hint=/^a hint on \d+ lines: (.+)$/.exec(finding.says);
      if(finding.rule==="Words" && hint && names.includes(hint[1]!)) found.splice(i,1);
    }
  }
  found.push(...await judge(p, {root:"[data-t140-bar]"}));
  found.push(...await judge(p, {root:".lg-qtabs"}));
  const scope = region.root;
  const names = await labels(p, scope);
  found.push(...twice(names));
  // Two differently labelled controls writing one field are still a duplicate.
  const owners = await shown(p,scope+" :is(input,select,textarea)[name]").evaluateAll(es=>
    es.map((e:any)=>e.type==="checkbox" ? e.name+" "+e.value : e.name));
  found.push(...twice(owners));
  const more = await p.evaluate<Finding[]>(String.raw`(() => {
    const root = document.querySelector('${scope}');
    const bar = document.querySelector('[data-t140-bar]');
    const out = [], say = (rule,says,seen) => out.push({rule,says:says+' '+JSON.stringify(seen)});
    const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const all = (r,s) => [...r.querySelectorAll(s)].filter(visible);
    const text = e => (e.innerText || "").trim().replace(/\s+/g,' ');
    const box = e => e.getBoundingClientRect();
    const style = e => getComputedStyle(e);
    const actions = all(bar,'a,button,[role=button]').map(e=>[text(e),e.getAttribute('aria-label'),e.title].filter(Boolean).join(' '));
    for(const word of [/Back|‹|Quotes|Funnels/i,/Preview/i,/Publish/i,/Save/i])
      if(!actions.some(t=>word.test(t))) say('Funnel editor','missing '+word,actions);
    const tops = all(bar,'a,button,[role=button],summary').map(e=>box(e).top+box(e).height/2);
    if(Math.max(...tops)-Math.min(...tops)>4) say('Phone and computer','bar splits',tops);
    const primary=all(root,'button').filter(e=>style(e).backgroundColor==='rgb(27, 58, 92)' &&
      !e.matches('[aria-pressed=true],[aria-checked=true],[role=tab]'));
    for(const e of primary) {
      if(/^(Remove|Cancel|Reset|[▸▾])/.test(text(e)) || primary.some(other=>other!==e && e.parentNode===other.parentNode))
        say('Controls','unexpected main action',primary.map(text));
    }
    const identify = (e) => [text(e),e.getAttribute('aria-label')].join(' ').trim();
    const controls = all(root,'input,select,textarea,button,[role=switch],summary');
    const fits = e => {
      const b=box(e);
      if(b.top < -1 || b.bottom>innerHeight+1 || b.left < -1 || b.right>innerWidth+1) return false;
      for(let a=e.parentElement;a;a=a.parentElement) {
        const r=box(a);
        if(/auto|scroll|hidden|clip/.test(style(a).overflowY) && (b.top<r.top-1 || b.bottom>r.bottom+1)) return false;
      }
      return true;
    };
    const one = (pattern) => {
      const items=controls.filter(e=>pattern.test(text(e)));
      if(items.length!==1 || (!['-when','-field'].includes(state) && !fits(items[0]))) say('Minimal','need '+pattern+' in sight',items.map(box));
      return items[0];
    };
    const folded = (name) => {
      const f = controls.find(e=>text(e).startsWith(name));
      if(!f || (f.closest('details') ? f.closest('details').open : f.getAttribute('aria-expanded')!=='false'))
        say('Minimal','need closed '+name, f && text(f));
      return f;
    };
    const screen='${screen}', state='${suffix}';
    for(const e of all(root,'select')) if(!e.selectedOptions[0]?.text.trim()) say('Controls','blank list',e.name);
    if(screen==='data-grid') {
      const headers='thead th,th[scope=col],[role=columnheader]';
      const tables=all(root,'table,[role=table]').filter(t=>{
        const first=all(t,headers)[0];
        return first && /^Moment\b/i.test(text(first));
      });
      const heads=tables.flatMap(t=>all(t,headers));
      const rows=tables.flatMap(t=>all(t,'tbody tr,[role=row]')).filter(e=>all(e,':scope > td,:scope > [role=cell]').length>=2);
      if(tables.length!==1 || heads.length<3 || !rows.length || !fits(heads[0]) || !fits(rows[0].children[0]))
        say('Minimal','moments and connections on opening', {tables:tables.length,heads:heads.map(text),first:rows[0]&&box(rows[0])});
      const fold=state==='-reports'?controls.find(e=>text(e).startsWith('Names in reports')):folded('Names in reports');
      if(state==='-reports' && !fold?.closest('details')?.open && fold?.getAttribute('aria-expanded')!=='true')
        say('Controls','Names in reports did not open',fold && text(fold));
      if(fold && tables[0] && !(tables[0].compareDocumentPosition(fold)&4)) say('Minimal','Names in reports must follow the table',text(fold));
      const points=rows.map(e=>text(e.children[0]));
      for(const e of all(root,"[data-t140-own]")) {
        const owner=e.closest('[title]');
        const title=e.closest(headers)?.contains(owner) ? owner.title : e.title;
        if(e.scrollWidth>e.clientWidth+1 && (style(e).textOverflow!=="ellipsis" || title.trim()!==e.textContent.trim()))
          say("Phone and computer","long name must end with … and have full title",[text(e),title]);
      }
      if(new Set(points).size!==points.length) say('One place','repeated moments',points);
      const action=controls.filter(e=>text(e)==='Copy plan');
      if(action.length!==1) say('Controls','Copy plan buttons',action.map(identify));
      if(tables.length===1) {
        let card=tables[0];
        while(card && !(style(card).backgroundColor==='rgb(255, 255, 255)' &&
          style(card).borderTopColor==='rgb(225, 230, 238)' && style(card).borderTopWidth==='1px' &&
          style(card).borderTopLeftRadius==='9px' && style(card).padding==='10px 12px')) card=card.parentElement;
        if(!card) say('Look','missing white table card',tables[0].className);
        for(const e of [...heads,...rows.flatMap(r=>all(r,':scope > td,:scope > th,:scope > [role=cell]'))]) {
          const h=heads.includes(e), s=style(e);
          if(h ? (s.fontSize!=='9.5px'||s.fontWeight!=='700'||s.textTransform!=='uppercase'||Math.abs(parseFloat(s.letterSpacing)-.665)>.05||
            s.color!=='rgb(138, 147, 163)'||s.padding!=='5px 6px') :
            (s.fontSize!=='11.5px'||!['400','600'].includes(s.fontWeight)||s.padding!=='6px'||
             s.color!=='rgb(26, 31, 54)')) {
            say('Look','table '+(h?'head':'cell'),[text(e),s.fontSize,s.fontWeight,s.color,s.padding,s.letterSpacing]);break;
          }
        }
      }
    } else if(screen==='data-cell') {
      if(!state.includes('when')) folded('Only when');
      if(state==='-invalid'){
        const lines=all(root,'[role=alert]').filter(e=>text(e));
        if(!lines.length || lines.some(e=>text(e).split(/\s+/).length>12))say('Words','invalid cell refusal',lines.map(text));
        for(const e of lines) {
          const s=style(e);
          if(s.fontWeight!=='600' || s.fontSize!=='11.5px' || s.color!=='rgb(192, 57, 43)' ||
             !['transparent','rgba(0, 0, 0, 0)'].includes(s.backgroundColor))say('Look','cell refusal style',[text(e),s.fontSize,s.fontWeight,s.color,s.backgroundColor]);
        }
      }
      const cancel=one(/^Cancel$/), save=one(/^Save cell$/), remove=state==='-empty'?null:one(/^Remove$/);
      one(/^\+ Add field$/);
      if(cancel && save && remove) {
        const [a,b,c]=[remove,cancel,save].map(box);
        if(a.right>b.left || b.right>c.left || Math.max(a.top,b.top,c.top)-Math.min(a.top,b.top,c.top)>4 ||
          c.right < box(root).right-32 || a.left > box(root).left+32) say('Phone and computer','Remove left, Cancel and Save cell right',[a,b,c,box(root)]);
        if(style(remove).color!=='rgb(192, 57, 43)') say('Look','Remove ink',style(remove).color);
      }
      for(const e of controls.filter(e=>['Start','Begin','Next','Colour','Gold'].includes(e.value)))
        if(!['-when','-field'].includes(state) && !fits(e)) say('Minimal','common field out of sight',[e.value,box(e)]);
      if(![root,...all(root,'*')].some(e=>style(e).backgroundColor==='rgb(247, 249, 252)') &&
         ![root.parentElement,root.parentElement.parentElement].some(e=>style(e).backgroundColor==='rgb(247, 249, 252)'))
        say('Look','missing pale event box',style(root).backgroundColor);
    } else {
      const link=all(root,'a,button,[role=button]').find(e=>/event plan/i.test(identify(e)));
      if(!link || !fits(link) || !/(?:labels?\D*\d+|\d+\s*labels?)/i.test(text(root)))
        say('Minimal','label count and Event plan link',text(root));
    }
    return out;
  })()`);
  return found.concat(more);
}

async function plant(p:Page, region:Region, screen:Screen, rule:Rule, key:string,
  measure:()=>Promise<Finding[]>, base:Finding[]) {
  const add = (html:string) => "document.querySelector(" + JSON.stringify(region.root) +
    ").insertAdjacentHTML('afterbegin',"+ JSON.stringify('<div data-t140-fault>'+html+'</div>') + ")";
  const undo = "document.querySelector('[data-t140-fault]').remove()";
  const faults = {
    Words: ["long label","<label>A label with five words</label>"],
    Controls: ["range slider","<input type=range>"],
    Look: ["wrong ink","<div style='color:#ff00ff!important'>Ink</div>"],
  };
  if (rule==="Phone and computer") return breakIt(p,region,rule,key+" page wider than window",
    "document.body.insertAdjacentHTML('beforeend', '<div data-t140-fault style=\"position:absolute!important;left:0!important;top:0!important;width:300vw!important;height:4px!important\">Wide</div>')",undo);
  if (rule in faults) {
    const [what,html] = faults[rule as keyof typeof faults];
    return breakIt(p,region,rule,key+" "+what,add(html!),undo);
  }
  const what = rule==="One place" ? "duplicate setting" : rule==="Funnel editor" ? "sixth tab" : "hide a common setting";
  // Hold the actual element. The locator will no longer match after hiding it.
  const item = screen==="data-cell"?button(editor(p),"Save cell"):screen==="data-shop"?shown(p,"[data-l11-labels]"):
    momentTable(p);
  const target = rule==="Minimal"?await item.elementHandle():null;
  const style = await target?.getAttribute("style");
  if (rule==="One place") await p.evaluate(add("<label>Event source</label><label>Event source</label>"));
  else if (rule==="Funnel editor") await p.evaluate("document.querySelector("+JSON.stringify(region.tabsAt)+").insertAdjacentHTML('afterend','<div role=tab data-t140-fault>Extra</div>')");
  else await target!.evaluate((e:any)=>e.style.setProperty("display","none","important"));
  try {
    await frame(p);
    const red=(await measure()).find(f=>f.rule===rule && !base.some(b=>b.rule===rule&&b.says===f.says));
    if (red) noteBreak(rule,key+" "+what,red.says);
    return !!red;
  } finally {
    if (target) {
      await target.evaluate((e:any,prior)=>prior==null?e.removeAttribute("style"):e.setAttribute("style",prior),style);
      await target.dispose();
    } else await p.evaluate(undo);
    await frame(p);
  }
}

const list = EDITOR + "/admin/leadgen/quotes";
const connectors = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
const areaSelector = '.lg-qpanel[data-panel="dyn-connectors"]';
const plan = (p: Page) => shown(p, areaSelector);
const momentTable=(p:Page)=>shown(plan(p),"table,[role=table]").filter({
  has:shown(p,"thead th,th[scope=col],[role=columnheader]").filter({hasText:/^\s*Moment\b/i})
});
const save = (p: Page) => shown(p, "[data-l11-save]");
const status = (p: Page) => shown(p, "[data-l11-status]");
const grid = (p:Page) => shown(plan(p), "table,[role=table]").filter({has:p.locator("tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)")});
const event = (p:Page, name:string) => button(grid(p), name);
const editor = (p:Page) => button(p,"Save cell").locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
const nameBox = (p:Page) => shown(p, 'input[name=event]').or(p.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true});
const onlyWhen = (cell: Locator) => shown(cell,"summary,button,[aria-expanded]").filter({hasText:/^Only when\b/i});
const fieldNames = (cell: Locator) => shown(cell,'[name=field_name]').or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true});
const fields = (cell:Locator) => fieldNames(cell).evaluateAll(es => es.map((e:any) => String(e.value)));
const rename = async (p:Page) => { await event(p,"Start").click(); await nameBox(p).fill("Begin"); };
const saved = (p:Page) => status(p).filter({hasText:/^\s*Saved\.?\s*$/i});
const putReply = (p:Page) => p.waitForResponse(r=>connectors.test(new URL(r.url()).pathname) && r.request().method()==="PUT",{timeout:10_000});

async function data(p:Page) {
  const tab = shown(p,'[data-insp-screen="scr-event-plan"]');
  for(let i=0;i<4 && !await tab.count();i++) {
    await openPlace(p,"dyn-connectors");
    await tab.waitFor({timeout:600}).catch(()=>{});
  }
  await tab.waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
}
async function showGrid(p:Page) {
  // A two-column list on the Connections screen isn't the Moment table.
  if (!await momentTable(p).count()) await shown(p,'[data-insp-screen="scr-event-plan"]').click();
  await momentTable(p).waitFor();
  await grid(p).waitFor();
  await frame(p);
}
async function reload(p:Page) {
  await p.reload({waitUntil:"load"});
  await data(p);
  await showGrid(p);
}
function writesIn(p:Tab) {
  return p.sent.filter(w=>!/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
}
async function commitPlan(p:Tab, start:number) {
  await frame(p);
  check(writesIn(p).length===start, "Done or Save cell wrote before Save", writesIn(p));
  const [answer] = await Promise.all([putReply(p),save(p).click()]);
  check(answer.ok(), "Connectors Save failed", [answer.status(),await answer.text()]);
  await saved(p).waitFor();
  await frame(p);
  check(writesIn(p).length===start+1, "Expected just one Save", writesIn(p));
}
async function addConnection(p:Tab, kind:string, name:string) {
  const n = writesIn(p).length;
  await shown(p,"[data-l11-add]").click();
  await button(shown(p,"[data-l11-picker]"),kind).click();
  const settings = shown(p,"[data-l11-editor]");
  await settings.locator("input[name=name]").fill(name);
  if (kind==="Google Ads") await settings.locator("input[name=tag_id]").fill("AW-123456");
  await button(settings,"Done").click();
  await settings.waitFor({state:"hidden"});
  await commitPlan(p,n);
}

// Short fixed choices may be either a bar or a visible list. Never pick through the hidden select.
async function choice(cell:Locator, name:RegExp) {
  const pick = button(cell,name);
  if (await pick.count()) return pick.click();
  const opts = shown(cell,"select").filter({has:cell.page().locator("option").filter({hasText:name})});
  await once(opts,"list offering "+name);
  const opt = opts.locator("option").filter({hasText:name});
  await opts.selectOption({index:await opt.evaluate((e:any)=>e.index)});
}
async function picked(cell:Locator, label:string) {
  const read = await shown(cell,"select,button[aria-pressed=true],[role=radio][aria-checked=true]")
    .evaluateAll(es=>es.map((e:any)=> (e.selectedOptions?.[0]?.text ?? e.innerText).trim()));
  check(read.filter(t=>t===label).length===1,"Expected "+label+" picked once",read);
}
async function addEvent(p:Tab, name:string) {
  const n = writesIn(p).length, pine = name==="Start";
  const table=await readTable(p);
  const row=table.rows.find(r=>isMoment(r,pine?"Funnel started":"Purchase"));
  const column=table.heads.indexOf(pine?"pine":"shop");
  check(row && column>0,"Set-up crossing missing",table);
  await button(crossing(p,row,column),"+").click();
  const cell=editor(p);
  await nameBox(p).fill(name);
  if(pine) await choice(cell,/^Event$/i);
  await button(cell,/^\+?\s*Add field$/i).click();
  if(pine) await fieldNames(cell).fill("Colour");
  else await choice(cell,/^transaction[ _]id$/i);
  if (!await shown(cell,'select[name=source_kind],button').filter({hasText:/Fixed value/i}).count())
    await openFieldOptions(cell);
  await choice(cell,/^Fixed value$/i);
  await shown(cell,"input[name=fixed]").or(cell.getByRole("textbox",{name:/^Fixed value$/i})).fill(pine?"Gold":"Order1");
  await button(cell,"Save cell").click();
  await event(p,name).waitFor();
  await commitPlan(p,n);
}

type Plan = {moment:string; cells: {event:string;fields:{name:string;source:{const?:string}}[];op?:string;connector_id:string}[]}[];
function replaceStart(stored:Plan) {
  const copy=structuredClone(stored);
  const cells=copy.filter(r=>r.moment==="quote_started").flatMap(r=>r.cells).filter(c=>c.event==="Start");
  check(cells.length===1,"Expected one stored Start",stored);
  cells[0]!.event="Begin";
  return copy;
}
type Session = {
  stage:Stage; p:Tab; edit:string; stored:Plan; read():Promise<Plan>; readonly writes:string[];
  legacy():Promise<Moment[]>; close():Promise<void>;
};
async function fresh(width:number):Promise<Session> {
  const stage = await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
  const open=()=>stage.open(width,width===390?844:900);
  try {
    const section=(name:string)=>stage.section(name,[
      {type:"QuestionHeadline", question_id:"title",props:{text:name}},
      {type:"TextBlock",question_id:"line",props:{role:"body",text:name+" text"}},
      {type:"ContinueButton",question_id:"go",props:{label:"Continue"}},
    ],{vertical:"life"});
    const welcome=await section("Welcome"), details=await section("Details");
    const quote=await stage.send("POST","/quotes",{quote_name:"Spring",activity:"quote_funnel",verticals:["life"],status:"draft"});
    const id=quote.public_id, variant=quote.funnels[0].variants[0].public_id;
    const shared="/quotes/"+id+"/shared-page";
    if(!(await stage.send("GET",shared)).shared_page) await stage.send("POST",shared,{});
    await stage.send("PUT",shared,{slots:[{kind:"fixed",section_id:welcome}]});
    await stage.pages(variant,[details]);
    const edit=list+"/"+id+"/edit";
    const read=async ():Promise<Plan> => (await stage.send("GET","/dyn/l11/quotes/"+id+"/connectors")).plan;
    const p=await open();
    await p.goto(edit);
    await data(p);
    await addConnection(p,"Amplitude","Pine");
    await addConnection(p,"Google Ads","Shop");
    await showGrid(p);
    check(!(await read()).some(r=>r.cells.length),"Unexpected default events",await read());
    for(const name of ["Start","Red","Blue"]) await addEvent(p,name);
    p.sent.length=0;
    await reload(p);
    const stored=await read();
    const cells=stored.flatMap(r=>r.cells);
    check(cells.length===3 && cells.every(c=>c.fields.length===1 && (c.event==="Start"?
      c.op==="event" && c.fields[0]!.name==="Colour" && c.fields[0]!.source.const==="Gold":
      ["Red","Blue"].includes(c.event) && c.fields[0]!.name==="transaction_id" && c.fields[0]!.source.const==="Order1")),
      "Unexpected stored fixture",stored);
    return {stage,p,edit,stored,read,
      get writes(){return writesIn(p).map(w=>w.method+" "+w.path+" "+w.body);},
      async legacy(){
        const old=await open();
        try {
          await old.goto(edit+"?inspector=1#tab=dyn-connectors");
          await grid(old).waitFor();
          return (await readTable(old)).rows;
        } finally {await old.context().close();}
      },
      async close(){
        await stage.close();
        check(!stage.partner.length,"Unexpected partner request",stage.partner.map(line=>line.split(" ")[0]));
      }
    };
  } catch(e) {await stage.close();throw e;}
}

type Moment = {id:string;name:string;index:number;cells:{events:string[];plus:number}[]};
type Matrix = {heads:string[];rows:Moment[];white:boolean;wide:number;blocked:string[]};
const isMoment = (r:Moment, label:string) => r.name.toLowerCase()===label.toLowerCase();
const hasMoment = (m:Matrix,label:string) => m.rows.some(r=>isMoment(r,label));
function matchMoment(r:Moment,old:Moment[]) {
  const same=old.find(o=>isMoment(o,r.name));
  if(same) return !r.id || same.id===r.id ? same.id : "";
  // Shorter headings may still identify the same moment by the row key.
  const source=old.find(o=>o.id===r.id);
  return source && r.name && r.name.length<source.name.length ? source.id : "";
}
const crossing=(p:Page,row:Moment,col:number)=>shown(grid(p),"tr,[role=row]").nth(row.index)
  .locator(":scope > :is(th,td,[role=cell],[role=rowheader])").filter({visible:true}).nth(col);

async function readTable(p:Page, reach=false):Promise<Matrix> {
  return grid(p).evaluate((table:any,probe)=>{
    const win=globalThis as any, doc=win.document;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1;
    const all=(e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(visible);
    const cells=(r:any)=>all(r,":scope > :is(th,td,[role=columnheader],[role=rowheader],[role=cell])");
    const rows=all(table,"tr,[role=row]");
    const head=rows.find(r=>r.closest("thead") || r.querySelector("[role=columnheader]")) ?? rows[0];
    const label=(e:any)=>{
      const walker=doc.createTreeWalker(e,4), texts:string[]=[];
      for(let t;t=walker.nextNode();) {
        if(!visible(t.parentElement)||t.parentElement.closest("input,select,svg,[role=switch]")) continue;
        const v=t.textContent.trim();
        if (/[\p{L}\p{N}]/u.test(v) && !/^(Row|Column) (on|off)$/i.test(v)) texts.push(v);
      }
      return texts[0]??"";
    };
    const blocked:string[]=[];
    const test=(e:any,where:string)=>{
      if(!probe)return;
      e.scrollIntoView({block:"center",inline:"center",behavior:"instant"});
      const b=e.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
      const top=doc.elementFromPoint(x,y);
      if(!e.contains(top)||e.disabled||e.getAttribute("aria-disabled")==="true")
        blocked.push(where+" covered or disabled: "+(top?.outerHTML??"outside").slice(0,140));
    };
    const heads=cells(head).map(e=>{test(e,label(e));return label(e).toLowerCase();});
    const moments:Moment[]=[];
    rows.forEach((r,index)=>{
      const entries=cells(r);
      if(r===head || entries.length<2 || entries[0].colSpan>1)return;
      const name=label(entries[0]);
      test(entries[0],name);
      moments.push({index,name,id:r.getAttribute("data-l11-moment")||r.getAttribute("data-moment")||"",
        cells:entries.slice(1).map((td,i)=>{
          const buttons=all(td,"button,a,[role=button]").filter(e=>!e.closest("[role=menu]"));
          const names=buttons.map(e=>String(e.innerText).trim());
          buttons.forEach((e,j)=>test(e,[name,heads[i+1],names[j]].join(" / ")));
          return {plus:names.filter(x=>x==="+").length,events:names.filter(t=>/^(Start|Red|Blue)$/.test(t))};
        })});
    });
    let white=false;
    for(let e=table;e;e=e.parentElement){
      const bg=win.getComputedStyle(e).backgroundColor;
      if(bg!=="rgba(0, 0, 0, 0)") {white=bg==="rgb(255, 255, 255)";break;}
    }
    return {heads,rows:moments,white,wide:doc.documentElement.scrollWidth-win.innerWidth,blocked};
  },reach);
}
async function checkCrossings(p:Page,table:Matrix,reach:boolean) {
  const m=reach?await readTable(p,true):table;
  check(m.heads.length===3 && m.heads.includes("pine") && m.heads.includes("shop") &&
    hasMoment(m,"Funnel started") && hasMoment(m,"Purchase"),"Missing headings",m);
  const bad=m.rows.filter(row=>row.cells.length!==2 || row.cells.some((cell,i)=>{
    const expected=isMoment(row,"Funnel started") && m.heads[i+1]==="pine"?["Start"]:
      isMoment(row,"Purchase") && m.heads[i+1]==="shop"?["Blue","Red"]:[];
    return (!expected.length || reach) && cell.plus!==1 || !equal([...cell.events].sort(),expected);
  }));
  check(!bad.length && !m.blocked.length && m.wide<=1,"Crossings, reach or page width",{bad,table:m});
}

async function inline(p:Page) {
  const matrix=await readTable(p);
  const start=matrix.rows.find(r=>isMoment(r,"Funnel started"));
  check(start,"No Funnel started row",matrix);
  const next=matrix.rows.find(r=>r.index>start.index);
  const row=shown(grid(p),"tr,[role=row]");
  const a=await row.nth(start.index).boundingBox(), b=await editor(p).boundingBox();
  const c=next && await row.nth(next.index).boundingBox();
  check(a && b && c && b.y>=a.y+a.height-1 && b.y+b.height<=c.y+1 &&
    !await editor(p).evaluate((e:any)=>!!e.closest("dialog[open],[role=dialog]")),
    "Expected one editor between the moment and its neighbour",{a,b,c});
}
async function copyOpened(p:Page) {
  await shown(p,'[data-l11-copy],dialog[open],[role=dialog]').filter({hasText:/copy/i}).first().waitFor();
}
async function closed(cell:Locator, label:string) {
  const f=onlyWhen(cell);
  await once(f,label);
  const open=await f.evaluate((e:any)=> e.closest("details")?.open ?? e.getAttribute("aria-expanded")!=="false");
  check(!open && !await shown(cell,"[name=how_often],[name=first_purchase_only]").count(),label+" should start closed",await cell.innerText());
}
async function openFieldOptions(cell:Locator) {
  const more=shown(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  for(let i=0;i<6 && await more.count();i++) await more.first().click();
}
async function removeField(cell:Locator) {
  await openFieldOptions(cell);
  const remove=shown(cell,"[data-l11-remove-field]").or(button(cell,/^Remove field$/i))
    .or(shown(cell,'[aria-label*="Remove field" i]'));
  await remove.click();
}
async function settingsOnce(cell:Locator, expected:string[]) {
  const drawn=await cell.evaluate((root:any)=>{
    const win=globalThis as any;
    const labels:string[]=[];
    const walk=win.document.createTreeWalker(root,4);
    for(let t;t=walk.nextNode();) {
      const parent=t.parentElement;
      if(parent.closest("select,option,script,style,svg,textarea"))continue;
      const range=win.document.createRange();range.selectNodeContents(t);
      let target=parent;
      while(win.getComputedStyle(target).display==="contents")target=target.parentElement;
      if(!target.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !range.getBoundingClientRect().width)continue;
      const text=t.textContent.trim().replace(/\s+/g," ");
      if(text)labels.push(text);
    }
    return labels;
  });
  const names:Record<string,RegExp>={
    source:/^(?:Field )?source$/i, group:/^(?:Field )?group$/i, frequency:/^(How often|Frequency)$/i,changes:/^Changes?$/i, "skip when empty":/^Skip (?:the event )?(?:if|when) empty$/i,
    "field removal":/^Remove field$/i,
  };
  const missing=expected.filter(label=>drawn.filter(t=>(names[label]??new RegExp("^"+label+"$","i")).test(t)).length!==1);
  if(missing.includes("field removal") && await shown(cell,"[data-l11-remove-field],[aria-label*='Remove field' i]").count()===1 &&
    !drawn.some(t=>names["field removal"]!.test(t))) missing.splice(missing.indexOf("field removal"),1);
  const controls=await shown(cell,"input,select,textarea,[role=switch],button[aria-pressed=true]").evaluateAll(es=>es.map((e:any)=>({
    name:e.name, id:e.id, label:e.getAttribute("aria-label"), type:e.type, value:e.value
  })));
  const repeated=twice(controls.filter(c=>c.name && c.type!=="checkbox").map(c=>c.name));
  check(!missing.length && !repeated.length,"Missing or repeated settings",{missing,repeated,drawn,controls});
}
async function sendingOnly(p:Page) {
  const label=/^(?:(?:Only )?(?:moments that |that )?send(?:s|ing)?(?: only)?|With events|Active moments|Only active|Sent moments)$/i;
  const filter=shown(plan(p),'button[data-l11-show="sending"]');
  if(await filter.count()) await filter.click({timeout:2500});
  else await choice(plan(p),label);
  await frame(p);
}
async function draft(p:Page,name:string|null,dirty:boolean) {
  await frame(p);
  const names=await nameBox(p).evaluateAll(es=>es.map((e:any)=>e.value));
  await p.locator(".lg-editor-head .studio-unsaved").waitFor({state:dirty?"visible":"hidden",timeout:2500}).catch(()=>{});
  const dots=await shown(p,".lg-editor-head .studio-unsaved").evaluateAll(es=>es.map((e:any)=>
    [(globalThis as any).getComputedStyle(e).backgroundColor,e.offsetWidth,e.offsetHeight]));
  check(equal(names,name?[name]:[]) && (dirty?dots.length===1 && dots[0]![0]==="rgb(196, 122, 0)":!dots.length),
    "Expected draft "+name+" and dirty="+dirty,{names,dots});
}


// The router has finished its PUT. Keep its real answer out of the page until
// the second draft has been observed. Never wait through the 15 s Save timeout.
async function holdSave(s:Session,name="Begin") {
  const {stage,p}=s;
  let notify!:()=>void, resume!:()=>void;
  const wrote=new Promise<void>(resolve=>{notify=resolve;});
  const paused=new Promise<void>(resolve=>{resume=resolve;});
  let arrived=false, released=false, expired=false;
  let limit:ReturnType<typeof setTimeout>|undefined;
  stage.hook.beforeReply=async write=>{
    if(write.method!=="PUT" || !connectors.test(write.path) || arrived)return;
    arrived=true;
    limit=setTimeout(()=>{expired=true;resume();},12_000);
    notify();
    await paused;
  };
  return {
    async stored(){
      let timer:ReturnType<typeof setTimeout>|undefined;
      try { await Promise.race([wrote,new Promise<void>((_,reject)=>{
        timer=setTimeout(()=>reject(new Error("No PUT reached the handler "+JSON.stringify(s.writes))),8000);
      })]); } finally {clearTimeout(timer);}
      const got=await s.read();
      const expected=replaceStart(s.stored);
      expected.flatMap(r=>r.cells).find(c=>c.event==="Begin")!.event=name;
      check(equal(got,expected),name+" not stored before reply",{got,expected});
    },
    async release(){
      if(released)return;
      released=true;
      clearTimeout(limit);
      delete stage.hook.beforeReply;
      const reply=arrived && !expired ? putReply(p) : undefined;
      resume();
      check(!expired,"Save gate expired before release",s.writes);
      if(reply) {
        const answer=await reply;
        check(answer.ok(),"Connectors Save failed",answer.status());
        await answer.finished();
        await frame(p);
      }
    },
  };
}
async function fromList({p,edit}:Session) {
  if(p.url()!==list) await p.goto(list);
  const link=shown(p,'a[href="'+new URL(edit).pathname+'"]');
  await Promise.all([p.waitForURL(u=>u.pathname===new URL(edit).pathname,{waitUntil:"load"}),link.click()]);
  await data(p);
  await showGrid(p);
}
async function back({p}:Session,stay:boolean) {
  const questions:string[]=[];
  p.removeAllListeners("dialog");
  p.on("dialog",d=>{
    questions.push(d.type());
    void (stay?d.dismiss():d.accept()).catch(()=>{});
  });
  const result=await p.goBack({waitUntil:"load",timeout:5000}).then(()=>"loaded",e=>String(e));
  await frame(p);
  const left=new URL(p.url()).pathname===new URL(list).pathname;
  check(stay?(!left && questions.length===1 && questions[0]==="beforeunload"):left && questions.length===0,
    stay?"Expected Back to ask and stay":"Expected Back to return to list unasked",{questions,result,url:p.url()});
  if(!stay)await p.waitForLoadState("load");
}

async function markRegion(p:Page,screen:Screen):Promise<Region>{
  await p.evaluate("document.fonts.ready");
  await frame(p);
  const region = screen==="data-grid"?plan(p):screen==="data-shop"?shown(p,"[data-l11-editor]"):editor(p);
  await once(region,screen);
  await p.evaluate("document.querySelectorAll('[data-t140-root]').forEach(e=>e.removeAttribute('data-t140-root'))");
  await region.evaluate((e:any)=>{
    e.setAttribute("data-t140-root","");
    for(const node of e.querySelectorAll("th,button,strong,span")) {
      if(node.checkVisibility() && /^(?:Pine|Shop|Start|Begin|Red|Blue|Visit \d+ \d+|W{40}|W{60})$/.test(node.textContent.trim()))
        node.setAttribute("data-t140-own","");
    }
  });
  await shown(p,".lg-editor-head").evaluate((e:any)=>e.setAttribute("data-t140-bar",""));
  return {root:"[data-t140-root]",tabs:["Screens","Look","Logic","Data","Launch"],
    tabsAt:".lg-qgroups > [role=tab]",tables:screen==="data-grid",
    content:"[data-t140-own]",ownList:"[name=screens]"};
}

// Design-only density fixture. Only the event plan changes in the isolated
// test database. Never write an echoed connector or the contents of a key.
const longest="W".repeat(60);
async function density(s:Session,empty:boolean) {
  const id=new URL(s.edit).pathname.split("/").at(-2)!;
  const pine=s.stored.flatMap(r=>r.cells).find(c=>c.event==="Start")!;
  const moments=empty?[]:(await s.legacy()).slice(0,28);
  const rows=moments.map(({id:moment},i)=>({moment,cells:Array.from({length:i?3:4},(_,j)=>({
    key:crypto.randomUUID(),connector_id:pine.connector_id,op:"event",event:i+j===0?longest:"Visit "+i+" "+j,
    fields:[{name:"Colour",source:{const:"Gold"}}],rules:{},
  }))}));
  s.stage.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=json_set(json,'$.plan',json(?)) WHERE area='connectors' AND quote_id=?")
    .run(JSON.stringify(rows),s.stage.rowId("leadgen_quotes",id));
  await reload(s.p);
  const got=await s.read();
  check(got.length===(empty?0:28) && got.flatMap(r=>r.cells).length===(empty?0:85),"Wrong density fixture",got);
}

async function states(s:Session,screen:Screen,see:(suffix?:string)=>Promise<void>) {
  const {p}=s;
  if(screen==="data-shop") {
    await shown(p,'[data-insp-screen="scr-connections"]').click();
    await shown(p,"[data-l11-edit]").filter({has:words(p,"Shop")}).click();
    const link=shown(p,"[data-l11-labels]");
    await link.waitFor();
    await see();
    check(/\b2\b/.test(await link.innerText()),"Expected two conversion labels",await link.innerText());
    await link.click();
    await grid(p).waitFor();
    return;
  }
  if(screen==="data-grid") {
    await see();
    const reports=button(plan(p),/^Names in reports/i);
    if(await reports.count()) {
      await reports.click();
      await see("-reports");
      await reports.click();
    }
    await rename(p);
    await button(editor(p),"Save cell").click();
    await event(p,"Begin").waitFor();
    await see("-unsaved");
    await commitPlan(p,0);
    await p.locator(".lg-editor-head .studio-unsaved").waitFor({state:"hidden",timeout:1800}).catch(()=>{});
    await see("-saved");

    await density(s,true);
    await see("-empty");
    await density(s,false);
    await see("-many");
    return;
  }
  await event(p,"Start").click();
  await nameBox(p).waitFor();
  await see();
  const cell=editor(p);
  const folds=shown(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  const initial=await folds.count();
  if(initial) {
    await openFieldOptions(cell);
    await see("-field");
    const opened=shown(cell,"details[open] > summary").filter({hasNotText:/^Only when/i});
    for(let i=0;i<initial && await opened.count();i++) await opened.last().click();
  }
  if(await onlyWhen(cell).count()){
    await onlyWhen(cell).click();
    await see("-when");
    await onlyWhen(cell).click();
  }
  await nameBox(p).fill("Begin");
  await see("-unsaved");
  await nameBox(p).fill(longest);
  await see("-long");
  await nameBox(p).fill("");
  await button(cell,"Save cell").click();
  await shown(cell,"[role=alert]").filter({hasText:/\S/}).first().waitFor();
  await see("-invalid");
  await button(cell,"Cancel").click();
  const m=await readTable(p);
  await button(crossing(p,m.rows.find(r=>isMoment(r,"Funnel started"))!,m.heads.indexOf("pine")),"+").click();
  await see("-empty");
  await button(editor(p),"Cancel").click();
  // A cell has no own network Save. Its committed and saving states belong
  // to the grid. Refused network replies, loss and conflicts are out of scope.
  await rename(p);
  await button(editor(p),"Save cell").click();
  const hold=await holdSave(s);
  try {
    await save(p).click();
    await hold.stored();
    await event(p,"Begin").click();
    await nameBox(p).fill("Next");
    await see("-saving");
  } finally {await hold.release();}
}
