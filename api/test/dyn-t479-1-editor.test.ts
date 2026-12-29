import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Page, Locator } from "playwright";
import { atDesk, fill, kept, own, placement, press, type as typeReading } from "./helpers/dyn-t312";
import { dot, rest, topSave, typed, ways } from "./helpers/dyn-t312r";
import { control, enter, go, inWorld, openFolds, openStep, pick, progressStyle, put, save, stored } from "./helpers/dyn-t127-page";
import { frameOf, visit } from "./helpers/dyn-t355-2";
import { EDITOR, API, openKit } from "./helpers/t02-nothing-lost";
import { TOAST_STYLES } from "../src/public/leadgen/dynamic/l5/looks";

for(const width of [390,1280] as const) {
  describe("piece 3",()=>{
    it(`T479.1-1 S0:LEAD-DOT-REST reading, undo, half Save, concurrent Save ${width}`,async()=>{
      try { await atDesk(width,null,async d=>{
        const reading = "Save the reading";
        const n = kept(d.w).count, w = await ways(d);
        const dirty = async (action:string, expected:boolean) => {
          expect.soft(await dot(d,expected),action+" → dot").toEqual([]);
          expect.soft(await d.asks(),action+" → reload prompt").toBe(expected);
        };
        const original = placement(d.w);
        await fill(d,"Placement label","Temporary"); await fill(d,"Placement label",original);
        await dirty("restore placement",false);
        await typeReading(d,reading,"result.test"); await typeReading(d,reading,"result.a");
        await dirty("restore reading",false);
        await typeReading(d,reading,"result.one");
        await press(d,"Save");
        expect.soft([kept(d.w).count,kept(d.w).reading]).toEqual([n+1,"result.one"]);
        await dirty("Save new version",false);
        await typeReading(d,reading,"result.two");
        await press(d,reading);
        expect.soft([kept(d.w).count,kept(d.w).reading]).toEqual([n+2,"result.two"]);
        await dirty(reading,false);
        await fill(d,"Placement label","Zip code"); await typeReading(d,reading,"result.three");
        w.next="refused"; await press(d,"Save");
        expect.soft([placement(d.w),kept(d.w).count,await typed(d)]).toEqual(["Zip code",n+2,"result.three"]);
        await typeReading(d,reading,"result.four");
        await dirty("edit after refused version",true);
        await own(d,reading);
        w.next="held"; const before=w.seen.length;
        await topSave(d).click();
        try {
          await expect.poll(()=>w.seen[before]).toBe("version held");
          const again=d.p.locator('button:text-is("Save the reading"), #lg-parse-save').filter({visible:true}).first();
          if(await again.isEnabled()) await again.click({timeout:2000});
        } finally { w.release(); }
        await rest(d);
        expect.soft(w.seen.slice(before),"Save then Save the reading → one POST").toEqual(["version held"]);
        expect.soft([kept(d.w).count,kept(d.w).reading]).toEqual([n+3,"result.four"]);
        await dirty("overlapping Saves",false);
      }); } finally { vi.restoreAllMocks(); }
    },165000);
  });

  describe("piece 4",()=>{
    it(`T479.1-2 P06:TR-126 save Segments, reload, compare tracks ${width}`,()=>inWorld(width,{},async(w,p)=>{
      await go(w,"Layout Progress"); await progressStyle(w,/^Named steps/); await openFolds(p);
      await pick(w,await control(p,/^Step look$/),/^Segments$/);
      await put(w,await control(p,/^Segment gap/),6);
      await put(w,await control(p,/^Segment corners/),3);
      await save(w);
      const saved=stored(w);
      for(const [key,val] of [["look",'"segments"'],["gap_px","6"],["corner_px","3"]] as const)
        expect(Object.entries(saved).filter(([k])=>k.endsWith("sections."+key)).map(([,v])=>v),"Save Segments → "+key).toEqual([val]);
      await enter(w); await go(w,"Layout Progress"); await openFolds(p);
      expect(await p.locator('[data-insp-control$="/step-look"]:visible [data-insp-option="Segments"]').getAttribute("aria-pressed")).toBe("true");
      for(const [id,value] of [["gap","6"],["corners","3"]])
        expect(await p.locator(`[data-insp-control$="/segment-${id}"]:visible input`).first().inputValue()).toBe(value);
      const geometry=async (cells:Locator,where:string)=>{
        await cells.first().waitFor({state:"visible"});
        const sizes=await cells.evaluateAll((nodes:any[])=>nodes.map(e=>[e.ownerDocument.defaultView.getComputedStyle(e.parentNode).gap,
          e.ownerDocument.defaultView.getComputedStyle(e.querySelector("[data-lg-progress-track]")).borderRadius]));
        expect(sizes.length,where+" step count").toBe(2);
        expect(sizes,where+" saved gap and corner").toEqual([["6px","3px"],["6px","3px"]]);
      };
      await geometry((await frameOf(w)).locator("[data-lg-dyn-seg]"),"canvas");
      await visit(w,width,v=>geometry(v.locator("[data-lg-dyn-seg]"),"visitor"));
    }),120000);
    it(`T479.1-3 P08:R7-158 remove last step and persist empty list ${width}`,()=>inWorld(width,{},async(w,p)=>{
      await go(w,"Layout Progress"); await progressStyle(w,/^Named steps/);
      const remove=p.locator("[data-progress-remove]:visible");
      await openStep(w,"Finish"); await remove.last().click(); await save(w);
      const labels=()=>Object.entries(stored(w)).filter(([k])=>k.includes("segments") && k.endsWith("label")).map(([,v])=>JSON.parse(v));
      expect(labels(),"Remove Finish → stored labels").toEqual(["Start"]);
      await enter(w); await go(w,"Layout Progress"); await openStep(w,"Start");
      expect(await remove.count(),"open sole step Start → expected one Remove").toBe(1);
      await remove.click(); await save(w);
      expect(labels(),"Remove Start and Save → empty").toEqual([]);
      await enter(w); await go(w,"Layout Progress");
      expect(Object.keys(stored(w)).filter(k=>/segments.*\d/.test(k)),"reload → no custom steps").toEqual([]);
    }),120000);
  });
}
type Kit = Awaited<ReturnType<typeof openKit>>;
const messages = ["part-defaults", "Short messages"] as const;
type View = readonly [string, string?];
const panel = (p: Page, id: string) => p.locator(`[data-insp-screen="${id}"]:visible`).first();
const choice = (p: Page, field: string, value: string) =>
  p.locator(`[data-insp-control$="short-messages/${field}"]:visible [data-insp-option="${value}"]`).first();

async function switchTo(p: Page, [id, name]: View) {
  const entry = p.locator(`[data-insp-entry="${id}"]:visible`);
  if (!await entry.isVisible()) await panel(p, id).tap();
  await entry.waitFor();
  if (name) {
    const tab = entry.locator(`[data-insp-tab-btn="${name}"]`);
    await tab.tap();
    expect(await tab.getAttribute("aria-selected"), name).toBe("true");
    await entry.locator(`[data-insp-tab="${name}"]:not([hidden])`).waitFor({ state: "attached" });
  }
}
async function theme(kit: Kit) {
  const { item } = await kit.send("POST", "/themes", {
    name: "Shared 390",
    roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { toast: { style: "solid", place: "top", corner: "pill" } },
  }, { "X-Look-Version": "1" });
  // An unused theme hides the funnel's header, progress and page frame settings.
  const { funnel } = await kit.quote("Sample", [{ headline: "Welcome", parts: [
    { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Welcome." } },
    { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
  ] }]);
  await kit.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: item.id } });
  return String(item.id);
}

describe("piece 5",()=>{
 for(const width of [390,1280])describe(String(width),()=>{
   let k:Kit,p:Page,id:string;
   beforeAll(async()=>{
     k=await openKit({seedOffers:false,hasTouch:true});
     id=await theme(k); p=await k.open(width,width===390?844:900); p.setDefaultTimeout(6000);
     await p.goto(EDITOR+"/admin/leadgen/themes?theme="+id,{timeout:15000});
     await switchTo(p,messages);
   },30000);
   afterAll(async()=>{await k?.close(); k?.database.close();});
   it(`T479.1-6 S0:POSITION-TWO-KINDS one list ${width}`,async()=>{
     const field=p.locator('[data-insp-control$="short-messages/position"]:visible');
     const list=field.locator('select:visible,[role=combobox]:visible');
     expect(await list.count(),"Position → expected a single list").toBe(1);
     expect(await list.locator("option").allTextContents()).toEqual(expect.arrayContaining(["Under the answers","Top of the screen","Bottom of the screen"]));
     expect(await list.evaluate((e:any)=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
   });
   it(`T479.1-5 S0:SHORT-MESSAGE-PREVIEW-GREY Soft ink and wash ${width}`,async()=>{
     await choice(p,"style","Soft").tap();
     const reply=p.waitForResponse(r=>r.url().endsWith(API+"/themes/"+id)&&r.request().method()!=="GET");
     await p.locator("[data-insp-host-save]:visible").tap();
     expect((await reply).status()).toBe(200);
     expect((await k.send("GET","/themes/"+id)).item.dyn.toast.style).toBe("soft");
     await p.reload(); await switchTo(p,messages);
     expect(await choice(p,"style","Soft").getAttribute("aria-pressed")).toBe("true");
     const canvas=p.frameLocator(".tm-canvas-frame").locator("[data-lg-section]").first();
     const expected=await canvas.evaluate((e:any,style:any)=>{
       const el=e.ownerDocument.createElement("span");
       Object.assign(el.style,{background:style.bg,color:style.fg});e.appendChild(el);
       const css=e.ownerDocument.defaultView.getComputedStyle(el);
       const pair=[css.backgroundColor,css.color];el.remove();return pair;
     },TOAST_STYLES.soft);
     await p.getByRole("button",{name:"Preview a message"}).tap();
     const toast="[data-l2-toast]:visible";
     const actual=await (await p.locator(toast).count()?p.locator(toast):p.frameLocator(".tm-canvas-frame").locator(toast)).first().evaluate((e:any)=>{
       const s=e.ownerDocument.defaultView.getComputedStyle(e);return [s.backgroundColor,s.color];
     });
     expect(actual,"Preview a message → visitor Soft background and ink").toEqual(expected);
   },30000);
 });
});

import { matrix } from "./helpers/dyn-t479-matrix";
matrix(12);
