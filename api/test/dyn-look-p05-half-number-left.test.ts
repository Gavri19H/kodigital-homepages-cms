// S0's rule, REQUESTS 3612: a number box that is left half typed ("1e", "-") goes back to the value it had when the person
// came into it, before anything reads it. Box, marked name and stored value then agree; a box emptied on purpose stays empty.
// Typed with the keyboard in the real editor; a value set by script can't be half typed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000, E = "part-headline", SIZE = `${E}/style/exact-size`, OTHER = `${E}/animation/count-up-from`;

describe.skipIf(!hasSqlite)("a number box left half typed", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  const input = (id: string) => editor.page.locator(`[data-insp-control="${id}"] input[data-insp-input]`).first();
  const marked = () => editor.page.locator(`[data-insp-control="${E}/style/size"] [data-insp-option][aria-pressed="true"]`)
    .evaluateAll(all => all.map(el => (el as any).getAttribute("data-insp-option")));

  /** Types over what the box holds and stays in it; its tab and its folds are opened first. */
  async function type(id: string, keys: string): Promise<void> {
    const box = input(id);
    await box.waitFor({ state: "attached" });
    for (const tab of await editor.page.locator(`[data-insp-entry="${id.split("/")[0]}"] [data-insp-tab-btn]`).all()) {
      if (await box.isVisible()) break;
      await tab.evaluate(el => (el as any).click());
      await box.evaluate(el => { for (let d = (el as any).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    await box.click({ clickCount: 3 });
    await editor.page.keyboard.type(keys);
  }
  const half = async (id: string, keys: string) => {
    await type(id, keys);
    expect(await input(id).evaluate((el: any) => el.validity.badInput), `"${keys}" is half typed`).toBe(true);
  };
  const leave = () => editor.page.keyboard.press("Tab");
  const shows = (id: string) => input(id).evaluate((el: any) => [el.value, el.validity.badInput]);
  async function headline(look: Obj | undefined, run: () => Promise<void>): Promise<void> {
    const kept = editor.part(E), part = structuredClone(kept);
    delete part.props.dyn.title_appearance;
    delete part.design_overrides;
    if (look) part.look = { headline: look }; else delete part.look;
    editor.setPart(E, part);
    try { await editor.open(E, 1280); await run(); } finally { editor.setPart(E, kept); }
  }

  it.each(["1e", "-"].flatMap(keys => ["Tab", "Save", "another part"].map(by => [keys, by] as const)))("23, then %s, left by %s", { timeout: TIMEOUT }, async (keys, by) => {
    await headline({ "text.size": 23, "text.size@desktop": 31 }, async () => {
      await type(OTHER, "9");
      await leave();
      await half(SIZE, keys);
      if (by === "Tab") await leave();
      if (by === "another part") await editor.page.locator("[data-outline-qid] [data-outline-row]:visible").first().click();
      if (by !== "Save") expect(await shows(SIZE)).toEqual(["23", false]);
      await editor.save();
      expect(editor.part(E).look.headline).toEqual({ "text.size": 23, "text.size@desktop": 31 });
      expect(editor.part(E).props.dyn.count_up.from).toBe(9); // how it counts stays in its own field (S0-0075)
      await editor.open(E, 1280);
      expect(await shows(SIZE)).toEqual(["23", false]);
    });
  });

  it.each(["1e", "-"])("a name pressed, then %s: the name stays marked and is stored", { timeout: TIMEOUT }, async keys => {
    await headline({ "text.size": 23 }, async () => {
      await editor.page.locator(`[data-insp-control="${E}/style/size"] [data-insp-option="Extra large"]`).first().evaluate(el => (el as any).click());
      await half(SIZE, keys);
      await leave();
      expect([await shows(SIZE), await marked()]).toEqual([["40", false], ["Extra large"]]);
      await editor.save();
      expect(editor.part(E).look.headline).toEqual({ "text.size": 40 });
    });
  });

  it.each(["1e", "-"])("a box that was empty, then %s: empty again, nothing stored", { timeout: TIMEOUT }, async keys => {
    await headline(undefined, async () => {
      await half(SIZE, keys);
      await leave();
      expect(await shows(SIZE)).toEqual(["", false]);
      await type(OTHER, "9");
      await leave();
      await editor.save();
      expect(editor.part(E).look).toBeUndefined();
      expect(editor.part(E).props.dyn.count_up.from).toBe(9);
    });
  });

  it("emptied on purpose still empties", { timeout: TIMEOUT }, async () => {
    await headline({ "text.size": 23, "text.weight": 500 }, async () => {
      await type(SIZE, "");
      await editor.page.keyboard.press("Backspace");
      await leave();
      expect(await shows(SIZE)).toEqual(["", false]);
      await editor.save();
      expect(editor.part(E).look.headline).toEqual({ "text.weight": 500 });
    });
  });

  it.each(["1e", "-"])("one of the 47 boxes, %s", { timeout: TIMEOUT }, async keys => {
    const entry = "part-bars-chart", id = `${entry}/style/segment-gap`, kept = editor.part(entry);
    try {
      await editor.open(entry, 1280);
      const [was] = await shows(id);
      expect(Number(was)).toBeGreaterThan(0);
      await type(`${entry}/style/segment-corners`, "9");
      await leave();
      await half(id, keys);
      await leave();
      expect(await shows(id)).toEqual([was, false]);
      await editor.save();
      await editor.open(entry, 1280);
      expect([await shows(id), await shows(`${entry}/style/segment-corners`)]).toEqual([[was, false], ["9", false]]);
    } finally { editor.setPart(entry, kept); }
  });

  // REQUESTS 3759: such a box shows a default while nothing is stored. A box left as it was is no edit.
  it.each(["show-at-most", "show-at-least-fills-with-the-first-hidden-bars"].flatMap(box => ["1e", "-"].map(keys => [box, keys] as const)))(
    "%s shows a default, then %s: Save has nothing to save", { timeout: TIMEOUT }, async (box, keys) => {
      const entry = "part-bars-chart", id = `${entry}/content/${box}`, kept = editor.part(entry);
      expect(JSON.stringify(kept)).not.toMatch(/bar_max|bar_min/);
      try {
        await editor.open(entry, 1280);
        const [was] = await shows(id), save = editor.page.locator("#lg-section-save");
        expect(Number(was)).toBeGreaterThan(0);
        expect(await save.isEnabled()).toBe(false);
        await half(id, keys);
        await leave();
        expect([await shows(id), await save.isEnabled()]).toEqual([[was, false], false]);
        // The next real edit stores itself and nothing else.
        await type(`${entry}/style/segment-corners`, "9");
        await leave();
        await editor.save();
        expect(JSON.stringify(editor.part(entry))).not.toMatch(/bar_max|bar_min/);
      } finally { editor.setPart(entry, kept); }
    });

  it.each(["1e", "-"])("a box of the look panel, nothing stored, then %s: its Save has nothing to save", { timeout: TIMEOUT }, async keys => {
    await headline(undefined, async () => {
      const { page } = editor, panel = page.locator('[data-studio-module="different-here"]'), box = panel.locator('[data-look-key="text.size"] input').first();
      await page.locator(`[data-insp-entry="${E}"] [data-insp-tab-btn="Style"]`).click();
      await panel.locator('[data-look-tab-toggle="text"]').click();
      const was = await box.inputValue();
      expect(await panel.locator("[data-look-save]").isEnabled()).toBe(false);
      await box.click({ clickCount: 3 });
      await page.keyboard.type(keys);
      expect(await box.evaluate((el: any) => el.validity.badInput)).toBe(true);
      await leave();
      expect(await box.evaluate((el: any) => [el.value, el.validity.badInput])).toEqual([was, false]);
      expect([await panel.locator("[data-look-save]").isEnabled(), await page.locator("#lg-section-save").isEnabled()]).toEqual([false, false]);
      expect(editor.part(E).look).toBe(undefined);
    });
  });
});
