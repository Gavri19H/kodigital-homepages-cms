import { logicTab, ruleWhere } from "./helpers/dyn-t354-logic";
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { bar, byEdit, field, onTop, pick, settle, startWorld, type World } from "./helpers/dyn-t117-editor";

interface Panel {
  tab: string; label: string; /** Names a person can read on the panel's tab, its heading or its own button. */ named: RegExp;
  own(page: Page): ReturnType<Page["locator"]>; read(page: Page): Promise<string>; write(page: Page, v: string): Promise<void>; to: string;
  /** Opens what is changed inside the panel; what a person presses there before the panel's own Save. */ inside?(page: Page): Promise<void>; reach?(page: Page): Promise<void>;
}
const box = (get: (page: Page) => Promise<ReturnType<Page["locator"]>> | ReturnType<Page["locator"]>) => ({
  read: async (page: Page) => (await get(page)).inputValue(), write: async (page: Page, v: string) => { await (await get(page)).fill(v); },
});
const first = (sel: string) => (page: Page) => page.locator(sel).filter({ visible: true }).first();
const shares = (page: Page) => page.locator("input[type=number][data-alloc-input]").filter({ visible: true });
const often = (page: Page) => field(page, "How often");
const row = (page: Page) => page.locator('input[type=button][aria-label="Row on · Answer"], input[type=button][aria-label="Row off · Answer"]');
// 4cee1a05b: each site has its own Launch disclosure, fields and Save.
const east = (page: Page) => page.locator("details[data-site-id]").filter({ has: page.locator("[data-site-name]", { hasText: /^East$/ }) });
async function openEast(page: Page) {
  const site = east(page);
  if (!await site.evaluate(e => e.hasAttribute("open"))) await site.locator("summary").click();
}
const PANELS: Record<string, Panel> = {
  Variables: { tab: "Logic", label: "Variables", inside: page => logicTab(page, "Samples"), named: /\bvariables?\b|\bsample values?\b/i, own: first("button[data-l1-save]"), ...box(first('input[aria-label="Sample value for City"]')), to: "Boston" },
  "Pop-up rules": { tab: "Logic", label: "Pop-ups", inside: ruleWhere, named: /\bpop-?ups?\b/i, own: first("button[data-l7-save]"), to: "another",
    read: async page => (await often(page)).inputValue(),
    write: async (page, v) => { const e = await often(page), now = await e.inputValue(), all = await e.locator("option").evaluateAll(L => L.map(o => (o as unknown as { value: string }).value)); await e.selectOption(v === "another" ? all.find(x => x !== now)! : v); } },
  Flow: { tab: "Logic", label: "Flow", named: /\bflow\b/i, own: first("button[data-l12-save]"),
    inside: async page => {
      const details = page.locator("[data-l12-screen] details").filter({ has: page.getByLabel("Name in reports for Details", { exact: true }) }).first();
      if (!await details.evaluate(e => e.hasAttribute("open"))) await details.locator("summary").first().click();
    },
    ...box(page => field(page, "Name in reports for Details")), to: "kept_way" },
  Connectors: { tab: "Data", label: "", named: /\bEvent plan\b/i, own: first("button[data-l11-save]"), to: "off",
    inside: async page => { await page.locator("[data-insp-screen=scr-event-plan]").filter({ visible: true }).first().click(); await settle(page); },
    read: page => row(page).evaluate(e => (e as unknown as { value: string }).value.replace(/[^\w ]/g, "").trim()), write: async page => {
      await page.locator('summary[aria-label="Answer options"]').click();
      const off = (await row(page).getAttribute("aria-label"))?.startsWith("Row off");
      await row(page).click();
      if (off) await page.locator("dialog.studio-confirm").getByRole("button", { name: "Turn off" }).click();
      await settle(page);
    } },
  "A/B shares": { tab: "Launch", label: "A/B", named: /\bA\/B\b|\ballocations?\b|\bshares\b/i, own: page => page.locator("button").filter({ hasText: /^\s*Save allocations\s*$/, visible: true }).first(), to: "70,30",
    read: page => shares(page).evaluateAll(L => L.map(e => (e as unknown as { value: string }).value).join()), write: async (page, v) => { const V = v.split(","); for (let i = 0; i < V.length; i++) await shares(page).nth(i).fill(V[i]!); } },
  Activation: { tab: "Launch", label: "Activation", named: /\bactivation\b/i, inside: openEast, own: page => east(page).locator("button[data-save-activation]"), ...box(page => east(page).getByLabel("Address", { exact: true })), to: "kept-way" },
  Settings: { tab: "Screens", label: "Settings", named: /(?<!\bflow )\bsettings\b/i, own: first("button[data-funnel-settings-save]"), ...box(page => field(page, "Headline")), to: "Kept words" },
};
const OF = (name:string):Panel => PANELS[name]!;
let w: World;
afterEach(async () => { await w?.close(); });

/** A draft with something to change in each panel: two shares, a pop-up rule, a connection that sends at every answer. */
async function open(width: number): Promise<Page> {
  w = await startWorld(width); const { kit, page } = w, db = kit.database;
  const one = (sql: string) => db.prepare(sql).get() as Record<string, string>;
  const details = one("SELECT id, public_id FROM leadgen_sections WHERE section_name = 'Details'"), funnel = one("SELECT public_id FROM leadgen_funnels ORDER BY id LIMIT 1").public_id;
  const popup = await kit.send("POST", "/sections", { section_name: "Offer box", headline_text: "Offer box", activity: "quote_funnel", vertical: "health", status: "active", continue_mode: "button", display_mode: "popup",
    content_json: { components: [{ type: "ContinueButton", question_id: "go_box", props: { label: "Continue" } }] } });
  await kit.send("PUT", "/variants/" + one("SELECT public_id FROM leadgen_funnel_variants ORDER BY id LIMIT 1").public_id, { pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }, { slots: [{ kind: "fixed", section_id: popup.id }] }] });
  await kit.send("PUT", "/dyn/l7/settings?quote=" + w.id, { rules: [{ id: "exit", popup: popup.public_id, trigger: { kind: "back_press" }, where: [details.public_id], once: false }] });
  const at = `/dyn/l11/quotes/${w.id}/connectors`, now = await kit.send("GET", at), id = "11111111-1111-4111-8111-111111111111";
  await kit.send("PUT", at, { v: 1, connectors: [{ id, name: "Partner one", kind: "web", web: { method: "POST", url: "https://partner.example/in", headers: [], body: "json" } }],
    plan: [{ moment: "answer", cells: [{ key: "cell-answer", connector_id: id, event: "answer", rules: {}, fields: [{ name: "moment", source: { const: "answer" } }] }] }], ...("revision" in now && { revision: now.revision }) });
  // The second share as an operator adds it: create, start, add; the page asks for its words in prompts.
  await byEdit(w); await pick(page, "Launch", "A/B");
  await page.locator("button").filter({ hasText: /^\s*Create A\/B test/, visible: true }).click(); await page.locator("[data-start-experiment]:visible").click(); await settle(page);
  await page.evaluate(`window.prompt = (q, d) => /0 and 100|share|percent|%|traffic|allocation/i.test(q) ? "50" : d || "B"`);
  await page.locator("#lg-add-variant:enabled").click(); await expect.poll(() => (db.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_variants").get() as { n: number }).n, { message: "set-up: a second share", timeout: 10_000 }).toBe(2);
  const V = db.prepare("SELECT public_id FROM leadgen_funnel_variants ORDER BY id").all() as { public_id: string }[];
  await kit.send("PUT", `/funnels/${funnel}/traffic`, { shares: { [V[0]!.public_id]: 5000, [V[1]!.public_id]: 5000 } });
  await again(); return page;
}
async function again() { w.stay = false; for (const url of ["about:blank", w.edit]) await w.page.goto(url).catch(async () => { await w.page.waitForTimeout(1500); await w.page.goto(url); }); await settle(w.page); await bar(w.page); w.asked.length = 0; }
const to = async (name: string) => { await pick(w.page, OF(name).tab, OF(name).label); await OF(name).inside?.(w.page); };
import { visit } from "./helpers/dyn-t448-cases";
import { until } from "./helpers/dyn-t128-page";
import { SAVE_TIMEOUT } from "../src/admin/leadgen/save-fetch";


const topSave=()=>onTop(w.page,"Save");
const unsaved=(p:Page)=>p.evaluate<boolean>("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))");
const messages=(p:Page)=>p.locator("[role=alert],[role=status],#lg-quote-error,#lg-quote-ok").filter({visible:true}).allInnerTexts();
describe("piece 7",()=>{
  for(const name of Object.keys(PANELS).filter(n=>n!=="Settings")){
    // T354.4.4 Logic retains its own Save. The header names the draft and leaves it in place.
    const local = name === "Variables" || name === "Pop-up rules";
    visit([17],name+(local ? " named by header" : " saved by header"),async(width,check)=>{
      const p=await open(width), panel=OF(name);
      await to(name);
      await panel.write(p,panel.to);
      await settle(p);
      const typed=await panel.read(p);
      const buttons=await p.locator("button").filter({visible:true,hasText:/^\s*Save\b/i}).allInnerTexts();
      const dirty=await unsaved(p);
      if (local) {
        check(17,"edit "+name,{typed,buttons,dirty},"own Save, leave asks",dirty && await panel.own(p).isVisible());
        await topSave();
        const lines = await until(p,()=>messages(p),a=>a.some(s=>s.includes(name)),5000);
        check(17,"header names "+name,lines,"unsaved",await unsaved(p) && !lines.includes("Saved.") && lines.some(s=>s.includes(name)));
        await panel.own(p).click();
      } else {
        check(17,"edit "+name,{typed,buttons,dirty},"one Save, leave asks",buttons.length===1 && dirty && !await panel.own(p).count());
        await topSave();
      }
      await until(p,()=>unsaved(p),x=>!x,5000);
      const lines=await messages(p);
      await again();await to(name);
      const stored=await panel.read(p);
      check(17,"Save then reload "+name,{lines,stored},"typed value "+typed,stored===typed);
    });
  }
});
describe("piece 8",()=>{
  for(const name of ["Flow","Pop-up rules","A/B shares"])visit([21],name+" no response",async(width,check)=>{
    const p=await open(width),panel=OF(name);
    await to(name);
    await panel.write(p,panel.to);
    const typed=await panel.read(p);
    let release!:()=>void,held="";
    const wait=new Promise<void>(r=>release=r);
    await p.route("**/api/admin/**",async r=>{
      if(!/PUT|PATCH|POST/.test(r.request().method()))return r.fallback();
      held=r.request().url();await wait;await r.abort().catch(()=>{});
    });
    try{
      if(await panel.own(p).count())await panel.own(p).click();else await topSave();
      const lines=await until(p,()=>messages(p),a=>a.some(s=>s.includes(SAVE_TIMEOUT)||s.includes("Save not confirmed. Try again.")),15500);
      check(21,"Save "+name,{held,lines},"timeout and retained value",held && lines.some(s=>s.includes(SAVE_TIMEOUT)||s.includes("Save not confirmed. Try again.")) && await panel.read(p)===typed);
    }finally{release();}
  });
  visit([8],"delete version without a label",async(width,check)=>{
    const p=await open(width);
    await to("A/B shares");
    const del=p.locator("[data-delete-variant]").filter({visible:true}).last();
    await del.evaluate(e=>e.removeAttribute("data-variant-label"));
    await del.click();
    const dialog=p.locator("dialog,[role=dialog]").filter({visible:true}).last();
    const words=await dialog.innerText();
    check(8,"Delete without label",words,"Delete this version?",/Delete this version\?/i.test(words));
  });
});

// T06's held PUT/PATCH. The popup selected for the rule in T117 is a real section.
import { EDITOR, API } from "./helpers/t02-nothing-lost";
import { button } from "./helpers/t39-stage";
describe("piece 9",()=>{
  for(const usage of [false,true])visit([usage?21:23],usage?"Studio usage timeout":"incomplete target during Save",async(width,check)=>{
    const p=await open(width);
    const section=w.kit.database.prepare("SELECT public_id FROM leadgen_sections WHERE section_name='Offer box'").get() as {public_id:string};
    let release!:()=>void, held=0;
    const gate=new Promise<void>(r=>release=r);
    await p.route("**"+API+"/sections/**",async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(usage ? !path.endsWith("/usage") : !["PUT","PATCH"].includes(req.method()))return route.fallback();
      held++;
      await gate;
      await route.fallback().catch(()=>{});
    });
    try{
      await p.goto(EDITOR+"/admin/leadgen/sections/"+section.public_id+"/edit");
      await settle(p);
      const visible=(css:string)=>p.locator(css).filter({visible:true});
      const click=async(text:string)=>p.getByText(text,{exact:true}).filter({visible:true}).first().click({timeout:5000});
      await click("Pop-up");
      await click("Action");
      const close=p.getByText("Close and carry on",{exact:true}).filter({visible:true}).first();
      await close.waitFor({timeout:5000});
      const heading=visible("input").filter({visible:true});
      const title=await heading.evaluateAll(es=>es.findIndex(e=>(e as unknown as {value:string}).value==="Offer box"));
      if(title>=0)await heading.nth(title).fill("Winter offer");
      else {
        await click("Content");
        const name=p.getByLabel(/headline|name/i).filter({visible:true}).first();
        await name.fill("Winter offer");
        await click("Action");
      }
      await button(p,"Save").click();
      await until(p,()=>held,Boolean,4000);
      if(usage){
        const result=await until(p,()=>p.locator("body").innerText(),s=>/not confirmed|no answer|try again/i.test(s),15500);
        check(21,"Save while usage hangs",{held,line:result.match(/.*(?:no answer|try again|checking where).*/ig)},"usage check ends with retry",held && !result.includes("Checking where this section is used") && /no answer|try again/i.test(result));
      }else{
        await click("Go to a screen");
        const target=p.getByLabel("Screen to go to",{exact:true}).filter({visible:true});
        const value=await target.inputValue();
        release();
        await settle(p);
        const lines=await messages(p);
        const guard=await unsaved(p);
        check(23,"Go to a screen during Save",{value,guard,held,lines},"unselected screen stays unsaved, no Saved.",held && value==="" && guard && !lines.some(l=>l.trim()==="Saved."));
        await button(p,"Save").click();
        await settle(p);
        const text=await p.locator("body").innerText();
        check(23,"Save incomplete target",await messages(p),"choose screen message, no second write",held===1 && /choose the screen to go to/i.test(text));
      }
    }finally{release();}
  });
});
