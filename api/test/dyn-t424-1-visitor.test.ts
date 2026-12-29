import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { projectPopups, type PopupShape } from "../src/public/leadgen/dynamic/l7/popups-model";
import { todayRenderer } from "./helpers/dyn-look-base";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

import {describe} from "vitest";
import {keys as k, widths, Findings} from "./helpers/dyn-t424-check";
describe("piece 9",()=>{
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ channel: existsSync(chromium.executablePath()) ? undefined : "chrome" });
});
afterAll(() => browser?.close());

// Bundle each tree's own registry and L7 sources, including the rule trigger path.
function client(tree: string) {
  return buildSync({
    stdin: {
      resolveDir: join(tree, "api/src/public/leadgen/dynamic"),
      contents: 'import "./client/registry"; import "./l7/client/pack"; import "./l7/client/pack-triggers";',
    },
    platform: "browser", bundle: true, write: false, define: { __LG_DYN__: "true" },
  }).outputFiles[0]!.text;
}
const current = client(join(import.meta.dirname, "../.."));

async function shell(theme?: object, shape?: PopupShape) {
  const input = makeResolved(["1", "2", "3", "4"].map(n => ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  const id = "0".repeat(26);
  input.funnel.public_id = "lgf_" + id;
  input.variant.public_id = "lgn_" + id;
  input.quote.public_id = "lgq_" + id;
  if (theme) input.funnel.theme_json = JSON.stringify(theme);
  for (const [i, { section }] of input.sections.entries()) {
    const key = ["start", "more", "details", "info"][i];
    const part = i === 1 || i === 2
      ? { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" }
      : { type: "TextBlock", question_id: key, props: { text: "Details" } };
    section.headline_text = "Details";
    section.content_json = JSON.stringify({ components: [part] });
  }
  input.popups = input.sections.splice(3);
  input.popups[0]!.section.display_mode = "popup";
  const popup = input.popups[0]!.section.public_id;
  // Only the direct rule case supplies a shape for the button and second answer.
  // The first answer always has its own responsive override on this same panel.
  input.dyn = { quote: { popups: projectPopups({ rules: [
    { id: "responsive", popup, trigger: { kind: "after_answer", question: "more" }, once: false, shape: "sheet_card" },
    { id: "button", popup, trigger: { kind: "manual" }, shape },
    { id: "details", popup, trigger: { kind: "after_answer", question: "details" }, once: false, shape },
  ] }) } };
  return (await todayRenderer()).page(input, null);
}

async function visit(html: string, code: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "no-preference" });
  try {
    await page.route("**/*", route => route.abort());
    await page.setContent(html);
    await page.evaluate(code);
    return await page.evaluate(`(() => {
      const runtime = window.__LG_DYN__;
      const config = JSON.parse(document.getElementById("lg-config").textContent);
      const nodes = Array.from(document.querySelectorAll("[data-lg-section]"));
      const popup = config.sections.find(section => section.display_mode === "popup");
      let index = 0;
      runtime.c("boot", { config, current: () => index, sectionEl: i => nodes[i], answers: () => ({}) });
      const bytes = () => document.documentElement.outerHTML;
      const states = [bytes()], panels = [];
      for (index of [0, 1, 2, 1, 0]) {
        const screen = nodes[index];
        if (screen.hidden) {
          screen.hidden = false;
          screen.lgShow(true);
        }
        states.push(bytes());
        if (index === 0) runtime.actions.open_popup({ section: popup.section_public_id });
        else runtime.c("answer", config.sections[index].components[0].question_key, true);
        const panel = document.querySelector("[data-lg-dyn-popup-open] > [data-lg-section]");
        const animation = getComputedStyle(panel).animationName;
        for (const effect of panel.getAnimations()) effect.finish();
        const { x, y, width, height } = panel.getBoundingClientRect();
        panels.push({ host: panel.parentElement.className, animation, x, y, width, height });
        states.push(bytes());
        screen.lgShow(false);
        screen.hidden = true;
        states.push(bytes());
      }
      return { states, panels };
    })()`) as { states: string[]; panels: { host: string; animation: string; x: number; y: number; width: number; height: number }[] };
  } finally { await page.close(); }
}

for(const width of widths)it(k[7]+" look drawer "+width,async()=>{
    const {panels}=await visit(await shell({looks:{popup:{"place.variant":"side_drawer"}}}),current,width);
    const panelWidth = Math.min(width - 48, 420);
    const drawer = {
      host: "lg-dyn-popup-host lg-dyn-popup--side_drawer", animation: "lg-dyn-l7-drawer-in",
      x: width - panelWidth, y: 0, width: panelWidth, height: 800,
    };
    const override = expect.objectContaining({ host: "lg-dyn-popup-host lg-dyn-popup--" + (width < 640 ? "sheet" : "card") });
    expect(panels).toEqual([drawer, override, drawer, override, drawer]);
  });
});
import { layoutElement } from "./helpers/funnel-layout-element";
import { option } from "./helpers/t41-controls";
import { WIDTHS, canvas, closePreview, editor, eyes, EDITOR, go, flip, funnelRow, go_on, openPart, openStage, preview, run, save, saveSettings, setLook, settings, tab, tapNext, text, visitor, type Case, type Frame, type Obj, type Page, type Stage } from "./helpers/t41-stage";

const T = 150_000, STUCK = ["rgb(18, 52, 86)", "rgb(255, 136, 0)", "rgb(171, 205, 239) 0px 4px 9px 0px"];
let s: Stage;
const stuck = (want: string[]) => {
  const g = globalThis as any, out: { shows: boolean[]; top: number; words: string }[] = [];
  for (const e of g.document.querySelectorAll("body *")) {
    if (!e.checkVisibility()) continue;
    const c = g.getComputedStyle(e), shows = [c.backgroundColor === want[0], c.borderTopColor === want[1] && c.borderTopStyle === "solid" && c.borderTopWidth === "2px", c.boxShadow === want[2]];
    if (shows.some(Boolean) || [c.borderTopColor, c.borderBottomColor].includes(want[1])) out.push({ shows, top: Math.round(e.getBoundingClientRect().top), words: e.innerText?.trim().slice(0, 20) ?? "" });
  }
  return { scrolled: Math.round(g.scrollY), out };
};
/** The bar's own look: of the one element with a solid 2 px border. */
const looks = () => { const g = globalThis as any; return [...g.document.querySelectorAll("body *")].filter((e: any) => { const c = g.getComputedStyle(e); return e.checkVisibility() && c.borderTopStyle === "solid" && c.borderTopWidth === "2px" && c.borderBottomWidth === "2px" && !/^(BUTTON|INPUT)$/.test(e.tagName); })
  .map((e: any) => { const c = g.getComputedStyle(e); return [c.backgroundColor, c.borderTopColor, c.boxShadow].join(" | "); }); };
const scrollTo = async (f: Frame | Page, y: number) => { await f.evaluate(y => (globalThis as any).scrollTo(0, y), y); await f.waitForTimeout(700); };
import {world} from "./helpers/dyn-t226-page";
import {Row,setup} from "./helpers/dyn-t309-table";
import {setting} from "./helpers/dyn-t331-pieces";
describe("piece 10",()=>{
  beforeAll(async()=>{s=await openStage();},120000);
  afterAll(async()=>{await s?.close();},60000);
  for(const width of widths){
    const f=new Findings();
    f.cases([k[5],k[6],k[7]+" pinned bar"],width,async()=>{
      const w=await world(["part-timer"]);
      try{
        const fixture=await setup(w,"timer");
        const cs=fixture.clean.content_json.components;
        const timer=cs[1];
        delete timer.layout;
        cs.splice(2,0,text("pay_start","Your payment"),...Array.from({length:40},(_,i)=>text("pay_"+i,"Line "+i)));
        const r=new Row(w,"timer",{...setting,prepare:undefined},fixture,await editor(w.s,width));
        await r.start(false);
        await r.visit(width);
        const p=r.visitors.get(width)!;
        const read=(id:string)=>{
          const g=globalThis as any,d=g.document;
          const q=(id:string)=>[...d.querySelectorAll('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]')].find(e=>e.getClientRects().length);
          const target=q(id),bar=target.closest("[data-lg-stick-fixed]")||target;
          const rect=bar.getBoundingClientRect(),next=q("pay_start").getBoundingClientRect();
          const walker=d.createTreeWalker(bar,4);
          let inset=-1;
          for(let n;(n=walker.nextNode());){
            if(!n.data.trim())continue;
            const range=d.createRange();range.selectNodeContents(n);
            const words=range.getBoundingClientRect();
            if(words.width){inset=words.left-rect.left;break;}
          }
          const root=bar.closest("[data-lg-index]")||d.querySelector("[data-lg-index]:not([hidden])");
          return {w:rect.width,h:rect.height,x:rect.left,inset,top:next.top,padding:parseFloat(g.getComputedStyle(root).paddingTop),
            fixed:g.getComputedStyle(bar).position,active:bar.hasAttribute("data-lg-stick-now")};
        };
        const normal=await p.evaluate(read,fixture.q);
        const body=structuredClone(fixture.clean);
        const pin=body.content_json.components[1];
        ((pin.props??={}).dyn??={}).stick={to:"top",arrives:"slides"};
        pin.look={...pin.look,pinned_bar:{"box.border.style":"solid","box.border.width":2,"state.stuck.fill.colour":"#123456"}};
        await r.seed(body);
        await p.addInitScript(({source,id})=>{
          const g=globalThis as any;
          const record=()=>{try{
            const bar=g.document.querySelector("[data-lg-stick-arriving],[data-lg-stick-wait],[data-lg-stick-fixed]");
            if(bar&&!g.firstPin)g.firstPin=(0,eval)("("+source+")")(id);
          }catch{}};
          new g.MutationObserver(record).observe(g.document,{subtree:true,attributes:true,childList:true});
        },{source:read.toString(),id:fixture.q});
        await r.visit(width);
        const first=await p.evaluate(()=>(globalThis as any).firstPin);
        const arrived=await p.evaluate(read,fixture.q);
        await f.see(k[5],"open Pay with sliding top timer","no initial reserve or jump on arrival",()=>
          first&&Math.abs(first.padding-normal.padding)<1&&Math.abs(first.top-arrived.top)<1||{normal,first,arrived});
        await scrollTo(p,350);
        const fixed=await p.evaluate(read,fixture.q);
        await f.see(k[6],"scroll until timer is fixed","original bar width and word inset",()=>
          fixed.fixed==="fixed"&&Math.abs(fixed.w-normal.w)<2&&Math.abs(fixed.x-normal.x)<2&&
          fixed.inset>0&&Math.abs(fixed.inset-normal.inset)<3||{normal,fixed});
        await f.see(k[7]+" pinned bar","apply pinned bar look","held fill on timer",async()=>{
          const seen=await p.evaluate(stuck,STUCK);
          return seen.out.some(a=>a.shows[0]&&a.top<=2)||seen;
        });
      }finally{await w.close();}
    },T);
    it(k[8]+" "+width,async()=>{
      const slug="flowprogress"+width,bar=false,kind="progress_row",label="Progress row";
      let long="",ed:Awaited<ReturnType<typeof editor>>,f:Awaited<ReturnType<Stage["funnel"]>>;
        const first = await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), rest = Array.from({ length: 70 }, (_, i) => text(`l${i}`, `Line ${i + 2}`));
        long = await s.section(`Long ${slug}`, [text("l", "Line 1"), ...(bar ? [{ type: "Stack", question_id: "st", props: { dyn: { stick: { to: "bottom" } } }, children: [text("in", "In the bar")] }] : []), ...rest, go_on()]);
        f = await s.funnel(slug, first, [long]); s.link("one", f.id, slug); ed = await editor(s, width);
        await go(ed, `${EDITOR}/admin/leadgen/quotes/${f.id}/edit?funnel=${f.funnel}`);
        const progress = await layoutElement(ed, "progress");
        await progress.locator('[data-insp-control="theme-progress/style/style"] select:visible').selectOption({ label: bar ? "Off" : "Thin bar" });
        if (!bar) { await tab(ed, "Look"); await progress.locator('[data-insp-control="theme-progress/look/position"] select:visible').selectOption({ label: "Top of page" }); await flip(ed, "theme-progress/look/stays-on-top-while-scrolling", false); }
        await saveSettings(ed);
        if (bar) { await openPart(ed, long, f.id, "st"); await tab(ed, "Style"); await option(ed, "part-sticky/style/stick-to", "Top"); await save(ed); }
        await settings(ed, f.id, f.funnel, "part-defaults", "Answers");
        await eyes(ed, `[data-look-kind-toggle="${kind}"]`).click(); await ed.waitForTimeout(500);
        const box = ed.locator(`[data-look-kind="${kind}"]`); if (await eyes(ed, `[data-look-kind-toggle="${kind}"]`).innerText() !== label) throw new Error("another name");
        await setLook(ed, box, "Box", "Border style", "solid"); await setLook(ed, box, "Box", "Border width", "2");
        await setLook(ed, box, "States", "Stuck fill colour", "#123456"); await setLook(ed, box, "States", "Stuck border colour", "#FF8800"); await setLook(ed, box, "States", "Stuck shadow", [0, 4, 9, 0, "#ABCDEF"]);
        await box.locator("[data-look-save]").click();await ed.waitForTimeout(1500);
        await s.send("PUT","/dyn/l12/flow?quote_id="+f.id,{v:1,screens:[{section:long,keep_on_top:"progress"}]});
        const p=await visitor(s,slug,width);
        try{
          await tapNext(p);await p.getByText("Line 1",{exact:true}).filter({visible:true}).first().waitFor();
          const initial=await p.evaluate(stuck,STUCK);
          await scrollTo(p,450);
          const held=await p.evaluate(stuck,STUCK);
          await scrollTo(p,0);
          const back=await p.evaluate(stuck,STUCK);
          if(initial.out.length||!held.scrolled||!held.out.some(x=>x.shows.every(Boolean)&&Math.abs(x.top)<=1)||back.out.length)
            throw Error("Keep on top → Progress, scroll and return → saw "+JSON.stringify({initial,held,back})+", expected held fill, border and shadow only while pinned");
        } finally {await p.context().close();await ed.context().close();}
    },T);
  }
});
