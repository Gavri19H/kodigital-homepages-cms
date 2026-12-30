// Every part pressed in 'Add' can be saved as it comes. Seen on release 2: a new Tick box, nothing changed, was refused by Save.
// Case 3 needs the browser too: the editor's start data does not load in the small page that other tests use without one.
import type { Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { exactly, sight, until, WIDTHS } from "./helpers/dyn-r2-sight";
import { next, setUp, type Made, type SetUp } from "./helpers/t37-set-up";

type Obj = Record<string, any>;
const T = 90_000, flat = (parts: Obj[] = []): Obj[] => parts.flatMap(p => [p, ...flat(p.children)]);

describe.each(WIDTHS)("Add, then Save without a change, at %s", (_, width) => {
  let t: SetUp, page: Page, section: { public_id: string }, q: Made;
  beforeEach(async () => {
    t = await setUp(); page = t.page; page.setDefaultTimeout(10_000); await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const own = await t.screen("Only a button", [next]); section = own;
    q = await t.funnel("Add", own, [await t.plain("After")]); t.kit.live(q); await open();
  }, 60_000);
  afterEach(async () => { await t?.close(); }, 30_000);

  const open = async () => { await t.op.go(`/sections/${section.public_id}/edit?quote_id=${q.id}&funnel=${q.funnel}`); await page.locator("[data-outline-row=part]").first().waitFor({ state: "attached" }); };
  const stored = () => flat(t.kit.stored(section.public_id) as Obj[]).filter(p => p.type !== "ContinueButton");
  /** Add, then the tile with this name. */
  async function add(id: string, name: string) {
    await page.locator('[data-rail-tab="add"]:visible').click();
    const tile = page.locator(`[data-part-id="${id}"]:visible`).filter({ hasText: name }).first();
    await tile.waitFor(); await tile.click();
    await expect.poll(() => page.locator("[data-outline-row=part]").count(), { message: `${name} stands in the section` }).toBe(2);
  }
  /** Save in the top bar: "" when the server took it and the editor, loaded anew, says 'Saved.'; else what came instead. */
  async function save(): Promise<string> {
    const answer = page.waitForResponse(r => r.request().method() === "PATCH" && /\/sections\/lgs_\w+$/.test(r.url()));
    const back = waitForSectionSaved(page, 15_000, true).then(() => "", e => String(e));
    await page.locator("#lg-section-save").click();
    const all = page.locator("[data-insp-save-all]:visible"); await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {});
    const r = await answer; return r.ok() ? await back : `${r.status()} ${await r.text()}`;
  }

  it("1. Tick box: saved, there after a reload, and the visitor can tick it", async () => {
    const kept = () => { const all = stored(); return all.length === 1 && all[0]!.type === "TwoButtonYesNo" && all[0]!.props?.dyn?.tick_box ? "" : "stored beside the button: " + JSON.stringify(all); };
    /** "" when the opened editor lists exactly one more part and pressing it opens the Tick box's own settings. */
    const there = async () => {
      const rows = page.locator("[data-outline-row=part]"), n = await rows.count(); if (n !== 2) return `${n} parts in the outline, wanted 2`;
      const tab = page.locator('[data-rail-tab="outline"]:visible'); if (!await rows.filter({ hasText: "Tick box" }).filter({ visible: true }).count() && await tab.count()) await tab.click();
      const row = rows.filter({ hasText: "Tick box" }).filter({ visible: true }); if (await row.count() !== 1) return "no row named Tick box: " + (await rows.allInnerTexts()).join(" / ");
      await row.click(); return await until(async () => await page.locator('[data-insp-entry="part-tick-box"]:visible').count() ? "" : "its settings do not open", 5000);
    };
    await add("part-tick-box", "Tick box");
    expect(await save(), "Save, nothing changed").toBe("");
    expect(await until(async () => kept())).toBe("");
    await open(); expect(await there(), "after a reload").toBe("");

    const v = await t.visitor(); await v.p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const box = v.p.getByRole("checkbox");
    /** "" when one box is drawn, with a label in sight that belongs to it. */
    const shown = async () => {
      if (await box.count() !== 1) return `${await box.count()} boxes on the page: ${await v.reads()}`;
      const label = await box.evaluate((e: any) => [...(e.labels ?? [])].map((l: any) => l.innerText).join(" ").replace(/\s+/g, " ").trim());
      const drawn = label && (await sight(v.p, exactly(label), { bring: true })).seen.length; return drawn ? "" : `the box's label "${label}" is not in sight: ${await v.reads()}`;
    };
    /** Presses the label, as a finger does; "" when that ticks an empty box. */
    const ticks = async () => { if (await box.isChecked()) return "ticked before anybody pressed"; await box.evaluate((e: any) => e.labels[0].click()); return await until(async () => await box.isChecked() ? "" : "pressed, not ticked", 2000); };
    expect(await until(shown), "the visitor's page").toBe(""); expect(await ticks()).toBe("");

    await v.p.reload(); expect(await until(shown), "the visitor's page again").toBe("");
    await box.evaluate((e: any) => { e.disabled = true; }); expect(await ticks(), "planted: a box that can't be ticked").not.toBe("");
    await box.evaluate((e: any) => { for (const l of e.labels) l.style.opacity = "0"; }); expect(await shown(), "planted: the label not drawn").not.toBe("");
    await box.evaluate((e: any) => e.remove()); expect(await shown(), "planted: no box").not.toBe("");
    const row = t.kit.database.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(section.public_id) as { content_json: string }, content = JSON.parse(row.content_json);
    content.components = content.components.filter((c: Obj) => c.type === "ContinueButton");
    t.kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), section.public_id);
    expect(kept(), "planted: nothing stored").not.toBe(""); await open(); expect(await there(), "planted: gone after the reload").not.toBe("");
  }, T);

  it("2. Yes / No: its first order and its picked-answer motion are stored as today", async () => {
    const first = (all: Obj[]) => all.map(p => [p.type, p.props?.dyn?.choice_look?.order, p.props?.dyn?.answer_motion?.picked]), today = [["TwoButtonYesNo", "no_first", "pop"]];
    await add("part-yes-no", "Yes / No"); expect(await save(), "Save, nothing changed").toBe("");
    await expect.poll(() => first(stored())).toEqual(today);
    for (const lost of ["choice_look", "answer_motion"]) { const all = structuredClone(stored()); delete all[0]!.props.dyn[lost]; expect(first(all), `planted: ${lost} not stored`).not.toEqual(today); }
  }, T);
});

describe("Add, every tile, at 1280px", () => {
  const PICK_OFFER = "Choose one auction or product offer for Checkout.", ELSEWHERE = "adds no part of its own";
  /** What a person has to give first: the server's own words, or that the tile puts nothing into the section by itself. */
  const NEEDS: Record<string, string> = {
    "part-timer": "Pick a timer from Funnel › Values.", "part-plan-cards": PICK_OFFER, "part-checkout": PICK_OFFER, "part-addon-offer": PICK_OFFER,
    "part-answer-toast": ELSEWHERE, "part-popup": ELSEWHERE, "part-exit-offer": ELSEWHERE,
    "part-beforeafter": ELSEWHERE, // asks for the second picture first
  };
  let t: SetUp, page: Page, editor: string, api: string, tiles: string[], empty: () => void;
  beforeAll(async () => {
    t = await setUp(); page = t.page; const own = await t.screen("Only a button", [next]), q = await t.funnel("Add", own, [await t.plain("After")]);
    await t.op.go(`/sections/${own.public_id}/edit?quote_id=${q.id}&funnel=${q.funnel}`); editor = page.url(); api = "/api/admin/leadgen/sections/" + own.public_id;
    const { content_json } = t.kit.database.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(own.public_id) as { content_json: string };
    empty = () => { t.kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(content_json, own.public_id); };
    tiles = await page.locator("[data-part-id]").evaluateAll((all: any[]) => [...new Set(all.map(e => e.getAttribute("data-part-id") as string))]);
  }, 60_000);
  afterAll(async () => { await t?.close(); }, 30_000);

  /** Presses one tile in a freshly opened editor and sends the section to Save's address: "" when it is taken, else the reasons.
   *  A taken section is stored, so each press starts from the button alone again: else the plant lands on a tile saved earlier. */
  async function refusal(tile: string, plant: Obj = {}): Promise<string> {
    await page.goto("about:blank"); empty(); await page.goto(editor, { waitUntil: "domcontentloaded" });
    return page.evaluate(async ([tile, plant, api, button, elsewhere]) => {
      const w = globalThis as any, all = () => JSON.parse(JSON.stringify(w.__LG_INSPECTOR__.studio.state().content));
      let content = all(); const mine = () => content.components.filter((c: any) => c.question_id !== button);
      if (mine().length) return "the section held a part before the press";
      w.document.querySelector(`[data-part-id="${tile}"]`).click(); content = all();
      for (let i = 0; i < 10 && !mine().length; i++) { await new Promise(r => setTimeout(r, 50)); content = all(); }
      if (!mine().length) return elsewhere as string;
      const node = mine()[0], { dyn, ...rest } = plant as any; Object.assign(node, rest); if (dyn) node.props = { ...node.props, dyn: { ...node.props?.dyn, ...dyn } };
      const r = await w.fetch(api, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content_json: content }) }), said = await r.json();
      return r.ok ? "" : Object.values(said.fields ?? { it: `${r.status} ${JSON.stringify(said)}` }).join(" ");
    }, [tile, plant, api, next.question_id, ELSEWHERE] as const);
  }

  it("3. Save takes every tile as it comes, or a person has to pick something first", async () => {
    expect(Object.keys(ADD_PART_TYPES).filter(x => !tiles.includes(x)), "tiles the page does not offer").toEqual([]);
    const refused: string[] = [];
    for (const tile of tiles) {
      const why = await refusal(tile); if (!why) continue;
      if (why === NEEDS[tile]) console.log(`ADD | ${tile} | needs a person first | ${why}`); else refused.push(`${tile}: ${why}`);
    }
    console.log(`ADD | ${tiles.length} tiles pressed, refused: ${refused.join(" || ") || "none"}`);
    expect(refused).toEqual([]);
  }, 240_000);

  it("3. planted: the settings of Yes / No on a tick box are refused, and so is a tile that lost its type", async () => {
    expect(await refusal("part-tick-box"), "as it comes").toBe("");
    expect(await refusal("part-tick-box", { dyn: { choice_look: { order: "no_first" }, answer_motion: { picked: "pop" } } })).toContain("tick box");
    expect(await refusal("part-email"), "as it comes").toBe("");
    expect(await refusal("part-email", { type: "NoSuchPart" })).not.toBe("");
  }, 60_000);
});
