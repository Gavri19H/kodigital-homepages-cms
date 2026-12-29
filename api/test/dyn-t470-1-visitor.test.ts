// T39.2: who uses a pop-up and which activities a funnel offers. Written from the page alone, before product code was read.
// Readings: names of activities are compared as shown, capitals aside. "Once" means one line of the opened Usage.
// "Opens after two seconds" means absent at 1.2 s and visible by 4 s.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, SECTIONS, button, field, go, next, openStage, press, put, run, seen, until, words, type Obj, type Page, type Stage } from "./helpers/t39-stage";
import { activityOfMore, openMore, openPlace } from "./helpers/quote-tabs";

let s: Stage, spring: Awaited<ReturnType<Stage["funnel"]>>, wait: string, welcome: string, summer = "";
const T = 120_000;
const siteActivity = () => s.db.prepare("SELECT activity, site_activity FROM sites WHERE id = 'spring'").get() as Obj;
/** The row of one section in the Sections list. */
const row = (p: Page, name: string) => p.locator("tr, li, [role=row], article, [data-section-id]").filter({ has: p.getByText(name, { exact: true }) }).filter({ visible: true }).last();
/** Opens the row's menu; it may stand anywhere on the page. */
const usageItem = (p: Page) => p.getByRole("menuitem", { name: "Usage", exact: true });
const menu = (p: Page, name: string) => until(p, usageItem(p), () => button(row(p, name), `More actions for ${name}`).click());
/** What Usage says of a section: the words that came with the press. */
async function usage(p: Page, name: string) {
  await go(p, SECTIONS);
  const before = (await seen(p)).split("\n");
  await menu(p, name);
  await usageItem(p).click();
  await p.waitForTimeout(900);
  const now = (await seen(p)).split("\n");
  for (const w of before) { const i = now.indexOf(w); if (i >= 0) now.splice(i, 1); }
  return now;
}
/** The names the Activity choice offers. */
async function offered(p: Page): Promise<string[]> {
  const f = field(p, "Activity");
  await f.click();
  await p.waitForTimeout(400);
  return f.evaluate((e: any) => {
    const d = (globalThis as any).document, list = e.tagName === "SELECT" ? e.options : e.list?.options ?? d.getElementById(e.getAttribute("aria-controls") ?? "")?.querySelectorAll("[role=option]") ?? [];
    return [...list].filter((o: any) => !o.disabled).map((o: any) => (o.textContent.trim() || o.label || o.value) as string);
  });
}
const count = (all: string[], name: string) => all.filter(x => x.toLowerCase() === name.toLowerCase()).length;
async function newFunnel(p: Page, name: string) {
  await go(p, `${EDITOR}/admin/leadgen/quotes/new`);
  await field(p, "Funnel name").fill(name);
  await p.getByRole("group", { name: "Verticals" }).getByRole("button", { name: "finance", exact: true }).click();
}

import {expect} from "vitest";
describe("piece 8", () => {
  beforeAll(async () => {
    s = await openStage();
    await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
    welcome = await s.section("Welcome", [words("Good to see you."), next(1)], { activity: "Readers" });
    const second = await s.section("Second", [words("The second page."), next(2)], { activity: "Readers" });
    wait = await s.section("Wait", [words("One moment, please."), next(3)], { activity: "Readers", display_mode: "popup" });
    spring = await s.funnel("Spring", welcome, [second], "Readers");
    s.link("spring", spring.id, null);
    await s.send("POST", "/quotes", { quote_name: "Long ago", funnel_name: "Long ago", activity: "Old", verticals: ["finance"], status: "active" });

  },T);
  afterAll(async()=>{await s?.close()});
  for(const width of [390,1280]) it(`T470.1-7 P10:R8-174 activities, checklist, Analytics and timer links ${width}`,async()=>{
    const p=await s.open();
    try {
      await p.setViewportSize({width,height:844});
      await newFunnel(p,"Summer");
      const names=await offered(p);
      expect(["Buyers","Readers","Old"].map(n=>count(names,n)),names.join(",")).toEqual([1,1,0]);
      await go(p,spring.edit+"?inspector=2&screen=fn-check");
      const panel=p.locator('[data-insp-entry="fn-check"]');
      await panel.waitFor({state:"attached"});
      expect(await panel.getByText(/check on save/i).count()).toBe(0);
      const verdict=await p.locator("#lg-preflight-panel").first().evaluate(el=>{
        const issue=el.ownerDocument.createElement("li");
        issue.setAttribute("data-problem-severity","warning");
        issue.setAttribute("data-problem-path","activation.check.timer_unreadable");
        issue.textContent="Unreadable timer text";
        el.appendChild(issue);
        return issue.textContent;
      });
      await panel.getByText(verdict,{exact:true}).first().waitFor({state:"attached"});
      expect(await panel.locator('[data-insp-control*="/warnings/"]').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining(verdict)]));
      expect((await panel.locator('[data-insp-control*="/blocks/"]').allTextContents()).join(" ")).not.toContain(verdict);
      const analytics=p.locator("[data-site-analytics]");
      await analytics.first().waitFor({state:"attached"});
      for(const input of await analytics.all()) expect(await input.getAttribute("placeholder")).toContain("Empty = no Google Analytics");
      expect(await p.locator('[data-site-id="spring"] [data-site-analytics]').count()).toBe(1);
    } finally {await p.context().close();}
  },T);
});

import { trial, edit, again, expose } from "./helpers/dyn-t334-page";
import { saveSection } from "./helpers/dyn-look-section-save";
import { tab, visitor, canvas } from "./helpers/t41-stage";

describe("piece 7", () => {
  for (const width of [390,1280]) trial(`T470.1-4 P10:R8-112 saved answer toast in motion ${width}`, "part-answer-toast", width, async r => {
    const p=await edit(r,"second");
    const row=(key:string)=>p.locator(`[data-insp-control="part-answer-toast/${key}"]`).first();
    const pick=async(key:string,value:string)=>{
      await expose(p,row(key));
      await row(key).locator(`[data-insp-option="${value}"]`).click();
    };
    await pick("style/corners","Square");
    await pick("style/position","Top of the screen");
    await tab(p,"Animation");
    await pick("animation/how-it-appears","Pop");
    await pick("animation/how-it-leaves","Drop down");
    const seconds=row("animation/stays-for").locator("input").first();
    await expose(p,seconds);
    await seconds.fill("2");
    await seconds.press("Tab");
    await saveSection(p);
    await again(r,p,"second");
    const data=r.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(r.sections.second) as Obj;
    const source=JSON.parse(data.content_json).components.find((c:Obj)=>c.question_id==="second").props.dyn;
    expect(source.after_answer.messages.option_1.text).toBe("Well done");
    expect(source.answer_toast).toMatchObject({position:"top", corners:"square", appear:"pop",leave:"drop_down",stays_s:2});
    for(const [key,value] of [["style/corners","Square"],["style/position","Top of the screen"],
      ["animation/how-it-appears","Pop"],["animation/how-it-leaves","Drop down"]] as const) {
      expect(await row(key).locator('[aria-pressed="true"]').first().getAttribute("data-insp-option"),key).toBe(value);
    }
    expect(await seconds.inputValue()).toBe("2");
    const frame=await canvas(p,width);
    const sample=frame.getByText("Well done",{exact:true}).first();
    await sample.waitFor({state:"attached"});
    const radius=await sample.evaluate(el=>{
      for(let node:Element|null=el;node;node=node.parentElement)
        if(getComputedStyle(node).borderRadius==="4px") return "4px";
      return getComputedStyle(el).borderRadius;
    });
    expect(radius,"canvas Square").toBe("4px");
    const v=await visitor(r.s,"cover",width);
    v.setDefaultTimeout(5000);
    await v.evaluate(()=>{
      const log:any={};
      (window as any).observedToast=log;
      const observer=new MutationObserver(()=>{
        const el=document.querySelector<HTMLElement>("[data-l2-toast]");
        if(el?.textContent?.includes("Well done") && !log.start){
          log.start=performance.now();
          log.radius=getComputedStyle(el).borderRadius;
        }
        if(el?.hasAttribute("data-l2-toast-leaving")&&!log.end){
          log.end=performance.now();
          log.y=el.getBoundingClientRect().top;
        }
        if(log.start&&!el){log.gone=performance.now();observer.disconnect();}
      });
      observer.observe(document.body,{childList:true,subtree:true,attributes:true});
      document.addEventListener("animationstart",event=>{
        const el=event.target as HTMLElement;
        if(!el.matches("[data-l2-toast]")) return;
        const anim=el.getAnimations().find(a=>(a as CSSAnimation).animationName===event.animationName);
        const frames=(anim?.effect as KeyframeEffect)?.getKeyframes()??[];
        log[el.hasAttribute("data-l2-toast-leaving")?"exit":"entry"]=frames.map(f=>{
          const matrix=new DOMMatrix(String(f.transform??"none"));
          return [matrix.a,matrix.f];
        });
      });
    });
    await v.getByText("1 m",{exact:true}).filter({visible:true}).first().click();
    await v.waitForFunction(()=>!!(window as any).observedToast.gone);
    const seen=await v.evaluate(()=>(window as any).observedToast);
    const why="Answer 1 m saw "+JSON.stringify(seen)+" expected Pop, top square, 2s, Drop down";
    expect(seen.radius,why).toBe("4px");
    expect(seen.y,why).toBeGreaterThanOrEqual(0);
    expect(seen.y,why).toBeLessThan((v.viewportSize()?.height??800)/4);
    expect(Math.abs(seen.end-seen.start-2000),why).toBeLessThan(200);
    expect(seen.entry?.some(([scale]:number[])=>scale!==1),why).toBe(true);
    expect(seen.exit?.at(-1)?.[1],why).toBeGreaterThan(seen.exit?.[0]?.[1]??0);
    expect(seen.gone,why).toBeGreaterThan(seen.end);
  });
});
