import { afterAll, describe, expect } from "vitest";
import type { Page, Locator } from "playwright";
import { proof } from "./helpers/dyn-t481-cases";
import { startWorld, enter, openSettings, openGroup, reads, save, type World } from "./helpers/dyn-t127-page";
import { control, use, visit, look } from "./helpers/dyn-t355-2";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
import { markOlderEngine, markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { openStage, EDITOR } from "./helpers/t39-stage";
import { setup, type Room } from "./helpers/dyn-t350-page";
import { openAt } from "./helpers/dyn-t229-pieces";
import { openPlace } from "./helpers/quote-tabs";

async function rail(tabs: Locator, compact = false) {
  const all = await tabs.evaluateAll(nodes => nodes.map(el => {
    const style = getComputedStyle(el), rect = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    return { label: el.textContent!.trim(), y: Math.round(rect.y + rect.height/2),
      lines: new Set(Array.from(range.getClientRects(), r => Math.round(r.y))).size,
      font: style.fontSize, padding: style.padding, caps: style.textTransform };
  }));
  expect(all.length).toBeGreaterThan(1);
  expect(new Set(all.map(t => t.y)).size,JSON.stringify(all)).toBe(1);
  for (const t of all) {
    expect(t.lines,t.label).toBe(1);
    if (compact) {
      expect(t.label.split(/\s+/).length,t.label).toBeLessThanOrEqual(3);
      expect([t.font,t.padding],t.label).toEqual(["10.5px","6px 8px"]);
      expect(t.caps,t.label).not.toBe("uppercase");
    }
  }
}

describe("piece 6", () => {
  for (const width of [390,1280]) describe(String(width), () => {
    let room: Room, page: Page;
    async function themes() {
      if (!page) {
        const s = await openStage({ runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true });
        room = await setup(s,"Themes",width);
        page = await openAt(s, EDITOR + "/admin/leadgen/quotes/" + room.quote + "/edit?funnel=" + room.east.public_id + "#tab=themes",width,"iframe");
      }
      return page;
    }
    afterAll(async () => { await room?.s.close(); });
    proof(12,width,"Themes → ten short mixed-case tabs at 10.5 px, 6 by 8 padding, one line",async () => {
      const p = await themes();
      const tabs = p.locator("[data-tm-tab]:visible");
      await tabs.first().waitFor();
      expect(await tabs.count()).toBe(10);
      await rail(tabs,true);
    });
    proof(10,width,"Save exact size, keyboard Undo, Save and reopen → displayed size matches storage",async () => {
      const p = await themes();
      const sizes = async () => {
        await p.locator("#tm-tab-type").click();
        await p.locator("#tm-type-sizes-tab").click();
        return p.locator("#tm-body-px");
      };
      const stored = async () => {
        const res = await room.s.send("GET","/themes/" + room.theme);
        return Number((res.item ?? res).typography.base_px);
      };
      const box = await sizes();
      const before = await stored();
      expect(Number(await box.inputValue())).toBe(before);
      const next = before === 19 ? 17 : 19;
      await box.selectText();
      await box.pressSequentially(String(next));
      await box.press("Tab");
      const saveSize = async () => {
        const save = p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
        if (await save.isVisible() && await save.isEnabled()) await save.click();
      };
      await saveSize();
      await expect.poll(stored).toBe(next);
      await box.focus();
      await box.press("ControlOrMeta+z");
      const undo = await box.inputValue();
      await saveSize();
      await box.press("Tab");
      await p.waitForLoadState("networkidle");
      const after = await stored();
      if (undo === "") {
        expect(await p.locator("body").innerText()).not.toMatch(/\bSaved\./);
        expect(await p.locator("body").innerText()).toContain(String(after));
      } else expect([Number(undo),after]).toEqual([before,before]);
      await p.reload();
      expect(Number(await (await sizes()).inputValue())).toBe(after);
    });
  });
});

function state(w: World) { return w.row() as { frame:Record<string,any>; theme:Record<string,any> }; }
function project(w:World, frame:object, looks:object) {
  const base = state(w);
  w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json=?,theme_json=? WHERE public_id=?")
    .run(JSON.stringify({...base.frame,...frame}),JSON.stringify({...base.theme,looks}),w.funnel);
}
async function defaults(p: Page) {
  const row = p.getByText(/^(Part and motion defaults|Part defaults|Parts and motion)$/).filter({visible:true}).first();
  await row.click();
  const colors = await row.evaluate(node => {
    const ink = getComputedStyle(node).color;
    let parent:Element|null = node;
    while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
    return [ink,parent ? getComputedStyle(parent).backgroundColor : ""];
  });
  expect(colors[0]).toBe("rgb(255, 255, 255)");
  const [red,green,blue] = colors[1]!.match(/\d+/g)!.map(Number);
  expect(blue! > green! && green! >= red! && blue! < 160,colors.join(" on ")).toBe(true);
  const first = p.getByText("Buttons",{exact:true}).filter({visible:true}).first();
  const strip = first.locator("xpath=ancestor::*[.//*[normalize-space(text())='Motion']][1]");
  const tabs = strip.locator("button:visible,[role=tab]:visible,a:visible");
  expect(await tabs.allInnerTexts()).toEqual(expect.arrayContaining(["Buttons","Motion"]));
  await rail(tabs);
}

for (const [index,width] of [390,1280].entries()) describe("piece " + (7+index), () => {
  let world:World;
  async function load() {
    if (!world) { world = await startWorld(width); await enter(world); }
    return world;
  }
  afterAll(async () => { if (world) { await world.page.context().close(); await world.kit.close(); } });
  proof(11,width,"Templates and Look Settings → white on navy defaults, Buttons through Motion in one line",async () => {
    const w = await load();
    await openSettings(w);
    await defaults(w.page);
    await openPlace(w.page,"themes");
    await defaults(w.page);
  });
  proof(15,width,"Width on desktop Small then Large → stored enum, panel, preview and visitor widths agree",async () => {
    const w = await load();
    await enter(w);
    const setting = { place:"Layout Background", name:/^Width on desktop$/, kind:/choice|list/ };
    const values:number[] = [];
    for (const [name,key] of [["Small","s"],["Large","l"]] as const) {
      await use(w,await control(w,setting),name);
      await save(w);
      await enter(w);
      expect(reads(await control(w,setting))).toBe(name);
      const cfg = state(w);
      const slot = cfg.frame.section_slot ?? {};
      expect(slot.max_width_px).toBeFalsy();
      expect(slot.max_width ?? cfg.theme.looks?.frame_background?.["place.variant"]).toBe(key);
      const preview = await look(w,width), visitor = await visit(w,width);
      expect(preview.slot![2]).toBeCloseTo(visitor.slot![2],0);
      values.push(visitor.slot![2]);
    }
    if (width === 390) expect(values[0]).toBe(values[1]);
    else expect(values[1]).toBeGreaterThan(values[0]!);
  });
  proof(13,width,"brand_strip row and grid → two mobile columns, all four logos drawn",async () => {
    const w = await load();
    const items = Array.from({length:4},(_,i) => ({ media_id:"hero",alt:"Brand "+i,size:"m" }));
    for (const layout of ["row","grid"]) {
      project(w,{brand_logos:{enabled:true,layout:layout === "row" ? "grid":"row",items}},{brand_strip:{"place.variant":layout}});
      await visit(w,width,async p => {
        const positions = await p.locator(".lg-frame-brand-logos--"+layout+" img:visible").evaluateAll(nodes => nodes.map(n => {
          const r = n.getBoundingClientRect(); return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
        }));
        expect(positions,layout).toHaveLength(4);
        if (width === 390) expect([0,1].map(k => new Set(positions.map(a => a[k])).size),layout).toEqual([2,2]);
      });
    }
  });
  proof(22,width,"progress_label offers text.weight and draws 800 on active, upcoming and completed labels",async () => {
    const w = await load();
    project(w,{}, {progress_label:{"text.weight":800}});
    expect(lookKeyOffered("progress_label","text.weight")).toBe(true);
    await visit(w,width,async p => {
      for (const step of [1,2]) {
        if (step === 2) await p.getByText("Continue",{exact:true}).filter({visible:true}).first().click();
        for (const label of ["Start","Finish"]) {
          const node = p.locator("[data-lg-dyn-seg]").getByText(label,{exact:true});
          expect(await node.evaluate(el => getComputedStyle(el).fontWeight),label+" on "+step).toBe("800");
        }
      }
    });
  });
  proof(14,width,"Play → non-plain headers preserve every visible region in both engines",async () => {
    const w = await load();
    const base = state(w).frame;
    const visible = async () => {
      let names:string[] = [];
      await visit(w,width,async p => {
        names = await p.locator("[data-frame-region]:visible").evaluateAll(nodes => nodes.map(n => n.getAttribute("data-frame-region")!).sort());
      });
      expect(names).toEqual(expect.arrayContaining(["header","progress"]));
      return names;
    };
    for (const mark of [markOlderEngine,markNewerEngine]) {
      await mark(w.kit.database as never,w.funnel);
      project(w,{header:{...base.header,enabled:true}},{});
      const before = await visible();
      for (const template of ["site","call"]) {
        project(w,{template,header:{...base.header,enabled:true}},{});
        expect(await visible(),template).toEqual(expect.arrayContaining(before));
      }
    }
  });
});
