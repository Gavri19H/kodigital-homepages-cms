// REQUESTS 3592: "-" or "1e" in a number box is no number yet, and the browser then gives an empty value, the same as for
// an emptied box. Such a box changes nothing: the stored number stays, while another box beside it is saved as always.
// Typed with the keyboard in the real editor and on the Themes page; a value set by script can't be unfinished.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000;

describe.skipIf(!hasSqlite)("an unfinished number", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  /** Types over what the box holds, with its tab and its folds opened. */
  async function type(id: string, keys: string): Promise<void> {
    const { page } = editor, field = page.locator(`[data-insp-control="${id}"]`).first(), box = field.locator("input[data-insp-input]");
    await box.waitFor({ state: "attached" });
    for (const tab of await page.locator(`[data-insp-entry="${id.split("/")[0]}"] [data-insp-tab-btn]`).all()) {
      if (await box.isVisible()) break;
      await tab.evaluate(el => (el as any).click());
      await field.evaluate(el => { for (let d = (el as any).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    await box.click({ clickCount: 3 });
    await page.keyboard.type(keys);
    expect(await box.evaluate((el: any) => el.validity.badInput), `"${keys}" is unfinished`).toBe(!/^\d+$/.test(keys));
    await page.keyboard.press("Tab");
  }

  const holds = (id: string) => editor.page.locator(`[data-insp-control="${id}"] input[data-insp-input]`).first().inputValue();

  it.each(["1e", "-"].flatMap(keys => [
    [keys, "a box that was blank by default", "part-email", "part-email/style/label-size", "part-email/style/box-corner-radius"],
    [keys, "one of the 47", "part-bars-chart", "part-bars-chart/style/segment-gap", "part-bars-chart/style/segment-corners"],
  ]))("%s in a part's box, %s", { timeout: TIMEOUT }, async (keys, _what, entry, id, other) => {
    const kept = editor.part(entry!);
    try {
      await editor.open(entry!, 1280);
      const number = await holds(id!);
      expect(Number(number)).toBeGreaterThan(0);
      await type(other!, "9");
      await type(id!, keys!);
      await editor.save();
      await editor.open(entry!, 1280);
      expect([await holds(id!), await holds(other!)]).toEqual([number, "9"]);
    } finally { editor.setPart(entry!, kept); }
  });

  it.each(["1e", "-"])("%s in an exact size beside named ones", { timeout: TIMEOUT }, async keys => {
    const kept = editor.part("part-headline"), part = structuredClone(kept);
    delete part.props.dyn.title_appearance;
    delete part.design_overrides;
    part.look = { headline: { "text.size": 37 } };
    editor.setPart("part-headline", part);
    try {
      await editor.open("part-headline", 1280);
      expect(await holds("part-headline/style/exact-size")).toBe("37");
      await type("part-headline/animation/count-up-from", "9");
      await type("part-headline/style/exact-size", keys);
      await editor.save();
      expect(editor.part("part-headline")).toMatchObject({ look: { headline: { "text.size": 37 } }, props: { dyn: { count_up: { from: 9 } } } }); // S0-0075
    } finally { editor.setPart("part-headline", kept); }
  });

  // The panel marks the name that was pressed, so that is what Save has to store.
  it.each([["-", "Extra large", 40], ["1e", "Extra large", 40]] as const)("a name pressed, then %s in the exact size: the name marked is %s", { timeout: TIMEOUT }, async (keys, marked, stored) => {
    const kept = editor.part("part-headline"), part = structuredClone(kept);
    delete part.props.dyn.title_appearance;
    delete part.design_overrides;
    part.look = { headline: { "text.size": 37 } };
    editor.setPart("part-headline", part);
    const size = editor.page.locator('[data-insp-control="part-headline/style/size"]').first();
    try {
      await editor.open("part-headline", 1280);
      await type("part-headline/animation/count-up-from", "9");
      await size.locator('[data-insp-option="Extra large"]').evaluate(el => (el as any).click());
      await type("part-headline/style/exact-size", keys);
      expect(await size.locator('[data-insp-option][aria-pressed="true"]').evaluateAll(all => all.map(el => (el as any).getAttribute("data-insp-option")))).toEqual([marked]);
      await editor.save();
      expect(editor.part("part-headline").look.headline).toEqual({ "text.size": stored });
      expect(editor.part("part-headline").props.dyn.count_up.from).toBe(9);
    } finally { editor.setPart("part-headline", kept); }
  });

  it.each(["1e", "-"])("%s on the Themes page", { timeout: TIMEOUT }, async keys => {
    const at = `/themes/${editor.ids.theme}`, popups = { width_desktop: 420, backdrop: 40 };
    expect((await editor.call("PATCH", at, { dyn: { popups } })).status).toBe(200);
    await editor.page.setViewportSize({ width: 1280, height: 1000 });
    await editor.page.goto(`https://studio.test/admin/leadgen/themes?theme=${editor.ids.theme}`);
    await editor.page.locator('[data-insp-screen="theme-popups"]').first().evaluate(el => (el as any).click());
    await type("theme-popups/pop-up-frame/backdrop-darkness", "55");
    await type("theme-popups/pop-up-frame/width-on-desktop", keys);
    await editor.page.locator("[data-insp-host-save]:visible").first().click();
    await editor.page.locator("[data-insp-host-status]:visible").first().waitFor({ timeout: 20_000 });
    expect(JSON.parse((await editor.call("GET", at)).text).item.dyn.popups).toMatchObject({ width_desktop: 420, backdrop: 55 });
  });
});
