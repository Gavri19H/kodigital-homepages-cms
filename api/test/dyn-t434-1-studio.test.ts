import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { judge } from "./helpers/cms-design";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { put } from "./helpers/dyn-look-p05-draw";
import { headlineStyle, revealSetting, sizeRefusal, colourRefusal, stoppedAt } from "./helpers/dyn-look-style-fields";

type Entry = Record<string,unknown>;
const FA = "props.dyn.field_appearance", BORDER = FA+".border_colour", FILL = FA+".box_fill";
const PART = "part-headline", ROLE = "headline", KEY = "text.size";
const time = 90_000;

for(const width of [390,1280] as const) describe("piece "+(width===390?6:7),()=>{
  let editor:Editor, first:string, quote:number;
  const asked:string[]=[];
  const sql=(text:string,...args:(string|number)[])=>editor.db.prepare(text).all(...args) as Obj[];
  const entries=()=>JSON.parse(sql("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='part_looks'",quote)[0]?.json??"{}");
  const own=()=>JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id=?",first)[0]!.theme_json??"{}");
  const everything=async()=>JSON.stringify([entries(),own(),editor.part("part-email")]);
  beforeAll(async()=>{
    editor=await startEditor();
    first=editor.ids.funnel;
    quote=sql("SELECT quote_id FROM leadgen_funnels WHERE public_id=?",first)[0]!.quote_id;
    editor.page.on("dialog",d=>{void d.accept().catch(()=>{});});
  },180_000);
  afterAll(()=>editor?.stop());
  const design=async (root:string)=>{
    const issues=await judge(editor.page,{root:root.replace(":visible","")});
    expect.soft(issues.length,"Studio "+width+" "+issues.map(f=>f.rule+" "+f.says).slice(0,4).join(" / ")).toBe(0);
  };
  /** A part of a kind with only the values given, on that kind's screen. */
  function only(entry: string, values: Entry): Obj {
    const node = structuredClone(editor.part(entry));
    delete node.design_overrides;
    if (node.props) { delete node.props.dyn; for (const p of ["background", "shadow", "radius", "round_corners"]) delete node.props[p]; }
    for (const [path, value] of Object.entries(values)) put(node, path, value);
    editor.setPart(entry, node);
    return node;
  }
  const row = (entry: string) => editor.page.locator(`[data-insp-control^="${entry}/style/"][data-insp-control$="look-for-the-whole-funnel"]`).first();
  /** Opens a part from one of the two funnels and presses the box's first ("use") or second ("reset") button. */
  async function press(entry: string, funnel: string, which: "use" | "reset" = "use", beforehand?: () => Promise<void>, width: 390 | 1280 = 1280) {
    await editor.open(entry, width, `${editor.ids.quote}&funnel=${funnel}`);
    await beforehand?.();
    await editor.tab("Style");
    await row(entry).evaluate(el => {
      for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
      (el as any).scrollIntoView({ block: "center" });
    });
    await editor.page.waitForTimeout(500); // the box reads its funnels once it is on screen
    const before = await everything();
    await row(entry).locator("button:visible").nth(which === "use" ? 0 : 1).click();
    if (which === "reset") return;
    // T229.2 asks inside Studio. A refused preflight never opens a question.
    const question = editor.page.locator("dialog.studio-confirm:visible");
    for (let i = 0; i < 40 && await everything() === before; i++) {
      if (await question.isVisible()) {
        asked.push((await question.locator("b, p").allInnerTexts()).join(" "));
        await question.getByRole("button", { name: "Use", exact: true }).click();
        await question.waitFor({ state: "hidden" });
      }
      await editor.page.waitForTimeout(50);
    }
    await editor.page.waitForTimeout(400);
  }
  it("T434.1-1 P05:OM-15 Use for whole funnel has only the funnel look as owner "+width,async()=>{
    const before=entries(), original=own();
    only("part-email",{[BORDER]:"brand_primary",[FILL]:"accent"});
    await press("part-email",first,"use",undefined,width);
    const next=own();
    expect.soft(entries(),"Use for whole funnel wrote the quote's part_looks").toEqual(before);
    expect.soft(next.part_looks,"Use for whole funnel added a second funnel owner").toEqual(original.part_looks);
    expect.soft(next.looks?.input,"Use for whole funnel did not store both input values under looks").toMatchObject({
      "box.border.colour":"brand_primary","box.fill.colour":"accent",
    });
    await design('[data-insp-entry="part-email"]:visible [data-insp-tab="Style"]');
  },time);

  const panel=()=>headlineStyle(editor.page);
  const box=()=>panel().locator('[data-look-key="text.size"] [data-look-input] input[type="number"]').first();
  const ready=async()=>{await revealSetting(box());await expect.poll(()=>panel().locator("[data-look-status]").textContent()).toBe("");};
  const root='[data-insp-entry="part-headline"]:visible [data-insp-tab="Style"]';
  let opened: Promise<void>|undefined;
  function local(){
    return opened??=(async()=>{
      const part=structuredClone(editor.part(PART));
      part.look={[ROLE]:{[KEY]:33,"text.weight":700}};
      editor.setPart(PART,part);
      await editor.open(PART,width);
      await editor.tab("Style");
      await ready();
    })();
  }
  it("T434.1-4 P08:R4-10 Different here names the source above the tabs "+width,async()=>{
    await local();
    const label=panel().getByText(/^From theme look [‘'“"]Headline[”’'"]$/i).first();
    expect.soft(await label.count(),"Open Headline Style, expected From theme look ‘Headline’ above tabs").toBe(1);
    if(await label.count()){
      const tabs=panel().locator("[data-look-tabs]").first();
      const a=await label.boundingBox(),b=await tabs.boundingBox();
      expect(a&&b&&a.y+a.height<=b.y+1,"Source label must precede the tabs").toBe(true);
    }
    await design(root);
  },time);
  it("T434.1-3 P08:R4-11 Reset to theme removes two distinct overrides in one press "+width,async()=>{
    await local();
    expect.soft(await panel().innerText(),"Open Different here with two changed fields").toContain("2 values different here");
    const reset=panel().getByRole("button",{name:"Reset to theme",exact:true});
    expect(await reset.count(),"Open Different here, expected one Reset to theme").toBe(1);
    await reset.click();
    await expect.poll(()=>panel().locator("[data-here-dot]").count()).toBe(0);
    await editor.save();
    await editor.open(PART,width);
    await editor.tab("Style");
    await ready();
    expect(Object.keys(editor.part(PART).look?.[ROLE]??{}),"Reset, Save and reopen left local values").toEqual([]);
    expect(await panel().locator("[data-here-dot]").count()).toBe(0);
  },time);

  it("T434.1-6 P02:R8-127 new part colours and corners use the theme choices "+width,async()=>{
    const entry="part-email";
    await editor.open(entry,width);
    await editor.tab("Style");
    const region='[data-insp-entry="part-email"]:visible [data-insp-tab="Style"]';
    const style=editor.page.locator(region);
    await style.locator("details").evaluateAll(nodes=>nodes.forEach(n=>n.setAttribute("open","")));
    const free=await style.locator('input[type=color], input[placeholder*="#"], option, button, label').evaluateAll(nodes=>nodes
      .filter(e=>e.matches('input') || /custom colou?r|off.theme|own colou?r|own corners/i.test(e.textContent??""))
      .map(e=>e.textContent||e.outerHTML.slice(0,70)));
    expect.soft(free.length,"Open Email Style found "+free.slice(0,3).join(", ")+" expected only theme choices").toBe(0);
    expect.soft(await style.locator('option[value=accent], [data-value=accent], [title="Accent"]').count(),"Style must still offer Accent").toBeGreaterThan(0);
    await design(region);
  },time);

  it("T434.1-5 P07:R7-239 Enter names the selected theme motion "+width,async()=>{
    const changed={...own(),dyn:{...own().dyn,motion:{enter:"slide"}}};
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(changed),first);
    await editor.open(PART,width,editor.ids.quote+"&funnel="+first);
    await editor.tab("Animation");
    const region='[data-insp-entry="part-headline"]:visible [data-insp-tab="Animation"]';
    const words=await editor.page.locator(region).evaluate(el=>el.textContent?.replace(/\s+/g," "));
    expect.soft(words,"Choose Slide as theme entrance and open Enter, expected Follow theme (slide)").toMatch(/Follow theme \(slide\)/i);
    await design(region);
  },time);
});

import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";
import { addSite } from "./helpers/x06-a2-sqlite";

for(const width of [390,1280] as const) describe("piece "+(width===390?11:12),()=>{
  let editor: Editor;
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.type()); d.accept().catch(() => {}); });
  }, 180_000);
  afterAll(() => editor?.stop());

  const panel = () => headlineStyle(editor.page);
  const box = (key = KEY) => panel().locator(`[data-look-key="${key}"] [data-look-input] input[type="number"]`).first();
  const ready = async () => { await revealSetting(box()); await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe(""); };
  const open = async () => {
    asked.length = 0;
    await editor.open(PART, width);
    const part = editor.part(PART); delete part.look; editor.setPart(PART, part);
    await editor.open(PART, width);
    await editor.tab("Style");
    await ready();
    expect(await panel().locator("[data-here-role]").inputValue()).toBe(ROLE);
    editor.writes.length = 0;
  };
  /** Typed as a person does; the tab that holds the row is opened first. */
  const type = async (value: string, leave = true, key = KEY) => {
    const field = box(key);
    await revealSetting(field);
    await field.fill(value);
    if (leave) await field.blur();
  };
  const patches = () => editor.writes.filter(w => w.method === "PATCH");
  const stored = () => editor.part(PART).look?.[ROLE]?.[KEY];
  // The words of this part are the section's own headline.
  const headline = () => (editor.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[PART]!) as { headline_text: string }).headline_text;
  const saveOn = () => editor.page.locator("#lg-section-save").isEnabled();
  const refusedSave = () => stoppedAt(editor.page, "Not changed. Try again.");

  it("T434.1-3 P08:R4-11 Save pressed straight after a number: nothing moves under the pointer, one request, one write "+width, async () => {
    await open();
    await type("12", false);
    const save = editor.page.locator("#lg-section-save");
    await save.scrollIntoViewIfNeeded(); // on a phone the top bar has scrolled away
    const at = (await save.boundingBox())!;
    const under = () => editor.page.evaluate(([x, y]) => (globalThis as any).document.elementFromPoint(x, y)?.closest("button")?.id, [at.x + at.width / 2, at.y + at.height / 2] as const);
    const plans = () => editor.writes.filter(w => w.path.endsWith("/looks/plan") && JSON.parse(w.body).changes);
    // Everything in the panel but the row's dot and Reset (S0 4151), with its status line.
    const drawn = () => panel().evaluate((el: any) => { const copy = el.cloneNode(true); copy.querySelectorAll("[data-here-dot],[data-look-reset]").forEach((x: any) => x.remove()); return copy.innerHTML as string; });
    const before = await drawn(), said = await panel().locator("[data-look-status]").textContent();
    expect(await save.isEnabled(), "the first press must reach Save").toBe(true);
    await editor.page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await editor.page.mouse.down();
    await editor.page.waitForTimeout(400);
    // The Save that is left stands in the top bar: it stays where it was, and nothing is worked out or redrawn until it is let go.
    expect([await save.boundingBox(), await under(), plans().length]).toEqual([at, "lg-section-save", 0]);
    expect([await save.isEnabled(), patches().length]).toEqual([true, 0]);
    expect(await drawn() === before, "nothing but the dot and Reset changed under the pointer").toBe(true);
    expect([await panel().locator("[data-look-status]").textContent(), await editor.page.evaluate(() => (globalThis as any).document.activeElement?.id)]).toEqual([said, "lg-section-save"]);
    const loaded = waitForSectionSaved(editor.page), all = editor.page.locator("[data-insp-save-all]");
    await editor.page.mouse.up();
    if (await Promise.race([loaded.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    await loaded;
    expect(plans().map(w => JSON.parse(w.body).changes)).toEqual([{ [KEY]: 12 }]);
    expect([patches().length, stored()]).toEqual([1, 12]);
    await editor.open(PART, width); await editor.tab("Style"); await ready();
    const row = panel().locator(`[data-look-key="${KEY}"]`);
    expect([await box().inputValue(), await row.locator("[data-look-reset]").evaluate((el: any) => el.hidden), await row.locator("[data-here-dot]").count()]).toEqual(["12", false, 1]);
  }, 90_000);

  const pickPart = (which: "first" | "last") => editor.page.locator("[data-outline-qid] [data-outline-row]")[which]().evaluate((el: any) => el.click());
  it("T434.1-3 P08:R4-11 a refused value, then two other parts: Save is stopped, says why, goes back to it, and the right one is stored "+width, async () => {
    await open();
    await type("999", false);
    await pickPart("last");
    await editor.page.waitForTimeout(500);
    await pickPart("first");
    await editor.page.waitForTimeout(500);
    expect(await saveOn()).toBe(true);
    await editor.page.locator("#lg-section-save").click();
    await stoppedAt(editor.page, sizeRefusal);
    await editor.tab("Style");
    await expect.poll(() => box().inputValue()).toBe("999");
    expect([patches(), stored()]).toEqual([[], undefined]);
    await type("27");
    await editor.save();
    expect(stored()).toBe(27);
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ }).waitFor();
  }, 90_000);

  it("T434.1-3 P08:R4-11 beside stored values: twice, Undo, reload, Reset, a broken request; the neighbours stay "+width, async () => {
    await open();
    const whole = editor.part(PART), others = { "text.weight": 700, "text.italic": true };
    editor.setPart(PART, { ...whole, look: { [ROLE]: { ...others, [KEY]: 20 } } });
    const look = () => editor.part(PART).look?.[ROLE], again = async () => { await editor.open(PART, width); await editor.tab("Style"); await ready(); };
    await again();
    expect(await box().inputValue()).toBe("20");
    await type("25"); await expect.poll(saveOn).toBe(true);
    await type("26"); await editor.page.waitForTimeout(500);
    await editor.page.locator('[data-studio-act="undo"]').first().evaluate((el: any) => el.click());
    await expect.poll(() => box().inputValue()).toBe("25");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 25 });
    await again();
    expect(await box().inputValue()).toBe("25");
    // A request that breaks: said, the value stays, Save is not locked, and the next Save takes it along.
    await editor.page.route("**/looks/plan", route => route.abort());
    await type("28");
    await panel().locator("[data-look-status]").filter({ hasText: /\S/ }).waitFor();
    await editor.page.locator("#lg-section-save").click();
    await refusedSave();
    expect([await box().inputValue(), await saveOn(), look()]).toEqual(["28", true, { ...others, [KEY]: 25 }]);
    await editor.page.unroute("**/looks/plan");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 28 });
    await again();
    await panel().locator(`[data-look-key="${KEY}"] [data-look-reset]`).first().evaluate((el: any) => el.click());
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(look()).toEqual(others);
  }, 120_000);

  it("T434.1-3 P08:R4-11 Edit a copy asks the same: a refused value stops it, and no copy is made "+width, async () => {
    // Only a section of a live funnel has the button.
    if (!editor.db.prepare("SELECT 1 FROM sites WHERE id = 'here-live'").get()) {
      addSite(editor.db, "here-live", "Example", "finance");
      editor.db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('here-live', 'here-live.example', 'active')").run();
      editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) SELECT 'here-live', id, 1 FROM leadgen_quotes WHERE public_id = ?").run(editor.ids.quote);
    }
    await open();
    await type("999");
    const copies = () => editor.writes.filter(w => w.path.endsWith("/duplicate"));
    await editor.page.locator("[data-insp-edit-copy]").waitFor();
    await editor.page.locator("[data-insp-edit-copy]").evaluate((el: any) => el.click());
    const choice = editor.page.locator("[data-insp-copy-variants] button").first();
    if (await choice.count()) await choice.evaluate((el: any) => el.click());
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: sizeRefusal }).waitFor();
    expect(copies()).toEqual([]);
  }, 90_000);

  it("T434.1-3 P08:R4-11 a section saved elsewhere meanwhile: Save sends the opened version, is refused and the value stays "+width, async () => {
    await open();
    await type("25");
    await expect.poll(saveOn).toBe(true);
    const opened = await editor.page.evaluate(async url => (await fetch(url)).headers.get("etag"), `/api/admin/leadgen/sections/${editor.ids.sections[PART]}`);
    expect(opened).toMatch(/^"s-[0-9a-f.]+"$/);
    const other = editor.part(PART); other.props = { ...other.props, dyn: { ...other.props?.dyn } }; other.look = { [ROLE]: { [KEY]: 19 } };
    editor.setPart(PART, other);
    const sent = editor.page.waitForResponse(res => res.request().method() === "PATCH");
    await editor.page.locator("#lg-section-save").click();
    const all = editor.page.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    const reply = await sent;
    expect([reply.status(), reply.request().headers()["if-match"]]).toEqual([412, opened]);
    // T118 gives the operator the Studio conflict message. The API keeps the section-specific reason.
    expect(await reply.json()).toMatchObject({ code: "section_changed", error: SECTION_CHANGED_MESSAGE });
    await editor.page.locator("#lg-section-error").filter({ hasText: CHANGED_ELSEWHERE }).waitFor();
    expect([stored(), await box().inputValue()]).toEqual([19, "25"]);
  }, 90_000);


  it("T434.1-3 P08:R4-11 Save twice after a stored answer is lost "+width, async()=>{
    await open();
    await type("37");
    const page=editor.page, save=page.locator("#lg-section-save");
    const pattern="**/api/admin/leadgen/sections/"+editor.ids.sections[PART]+"*";
    let lost=false, sends=0, reads=0;
    await page.route(pattern,async route=>{
      const method=route.request().method();
      if(method==="GET"&&lost) reads++;
      if(method!=="PATCH")return route.continue();
      sends++;
      if(lost)return route.continue();
      const reply=await route.fetch();
      if(!reply.ok())return route.fulfill({response:reply});
      lost=true;
      await route.abort("failed");
    });
    try {
      await save.evaluate((el:any)=>{el.click();el.click();});
      await expect.poll(()=>lost).toBe(true);
      await expect.poll(()=>stored()).toBe(37);
      await expect.poll(async()=>reads>0 || (await page.locator("body").innerText()).includes("Save not confirmed. Try again.")).toBe(true);
      if(await save.isEnabled())await save.click();
      await expect.poll(()=>reads,{message:"Lost Save must read back before sending again"}).toBeGreaterThan(0);
      expect(sends,"Lost answer and second press duplicated the PATCH").toBe(1);
      await editor.open(PART,width);
      await editor.tab("Style");
      await ready();
      expect(await box().inputValue()).toBe("37");
    } finally {await page.unroute(pattern);}
  },90_000);
});
