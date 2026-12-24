// S0 row 3995 (P10 row 3992): what is typed in "Different here" is part of the open section. One Save, one unsaved mark, one
// question when leaving; Undo takes it back, the canvas draws it before saving. Pressed in the real editor in Chromium.
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const PART = "part-headline", ROLE = "headline", KEY = "text.size";
describe.skipIf(!hasSqlite).each([390, 1280])("Different here is part of the section, at %i", width => {
  let editor: Editor;
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.type()); d.accept().catch(() => {}); });
  }, 180_000);
  afterAll(() => editor?.stop());

  const panel = () => editor.page.locator('[data-studio-module="different-here"]');
  const box = (key = KEY) => panel().locator(`[data-look-key="${key}"] input[type="number"]`).first();
  const ready = async () => { await panel().locator("[data-look-key]").first().waitFor({ state: "attached" }); await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe(""); };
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
    if (!await field.isVisible()) await panel().locator(`[data-look-tab-toggle="${key.split(".")[0]}"]`).evaluate((el: any) => el.click());
    await field.fill(value);
    if (leave) await field.blur();
  };
  const patches = () => editor.writes.filter(w => w.method === "PATCH");
  const stored = () => editor.part(PART).look?.[ROLE]?.[KEY];
  const saveOn = () => editor.page.locator("#lg-section-save").isEnabled();

  it("has no Save of its own; a value alone turns the Save at the top on, and that one stores it", async () => {
    await open();
    expect(await panel().locator("[data-look-save]").count()).toBe(0);
    expect(await saveOn()).toBe(false);
    await type("31");
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect([stored(), patches().length]).toEqual([31, 1]);
    await editor.open(PART, width); await ready();
    expect(await box().inputValue()).toBe("31");
  }, 90_000);

  it("Save pressed straight from the field, nothing left it yet: stored", async () => {
    await open();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(stored()).toBe(33);
  }, 90_000);

  it("a number typed and taken back leaves nothing to save", async () => {
    await open();
    const was = await box().inputValue();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await type(was);
    await expect.poll(saveOn).toBe(false);
    expect([stored(), patches()]).toEqual([undefined, []]);
  }, 90_000);

  it("words changed above and a value here, typed as a person does: both stored", async () => {
    await open();
    await editor.tab("Content");
    const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
    await words.fill("Other words");
    await words.blur();
    await editor.tab("Style");
    await ready();
    await type("29");
    await editor.save();
    expect([stored(), JSON.stringify(editor.part(PART)).includes("Other words"), patches().length]).toEqual([29, true, 1]);
  }, 90_000);

  it("a setting of the panel above and a value here, one Save: both stored", async () => {
    await open();
    const row = editor.page.locator(`[data-insp-control="${PART}/style/alignment"]:visible`);
    await row.locator("[data-insp-option]").last().click();
    await type("35");
    await editor.save();
    const part = editor.part(PART);
    expect([stored(), JSON.stringify(part).match(/"(right|end)"/)?.[1] !== undefined, patches().length]).toEqual([35, true, 1]);
  }, 90_000);

  it("another element, then another part, one Save: every value stored", async () => {
    await open();
    await type("37");
    const roles = await panel().locator("[data-here-role] option").evaluateAll((els: any[]) => els.map(el => el.value as string));
    await panel().locator("[data-here-role]").selectOption(roles.find(role => role !== ROLE)!);
    await expect.poll(() => panel().locator("[data-look-key]").count()).toBeGreaterThan(0);
    await panel().locator("[data-here-role]").selectOption(ROLE);
    await ready();
    expect(await box().inputValue()).toBe("37");
    const other = await editor.page.locator("[data-outline-qid] [data-outline-row]").count();
    expect(other).toBeGreaterThan(1);
    await editor.page.locator("[data-outline-qid] [data-outline-row]").last().evaluate((el: any) => el.click());
    await editor.page.waitForTimeout(500);
    await editor.save();
    expect(stored()).toBe(37);
  }, 90_000);

  it("the canvas draws it before saving, Undo takes it back there and in the panel, and leaving asks", async () => {
    await open();
    const drawn = () => editor.page.frames().filter(frame => frame !== editor.page.mainFrame()).length
      ? Promise.all(editor.page.frames().map(frame => frame.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize)).catch(() => [] as string[]))).then(all => all.flat())
      : editor.page.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize));
    await type("41");
    await expect.poll(drawn, { timeout: 15_000 }).toContain("41px");
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
    await expect.poll(() => box().inputValue()).not.toBe("41");
    await expect.poll(drawn, { timeout: 15_000 }).not.toContain("41px");
    await type("43");
    await expect.poll(saveOn).toBe(true);
    await editor.page.goto("https://studio.test/admin/leadgen/sections").catch(() => {});
    expect([asked, patches()]).toEqual([["beforeunload"], []]);
  }, 90_000);
});
