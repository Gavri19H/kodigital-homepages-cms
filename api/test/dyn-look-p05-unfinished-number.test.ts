// REQUESTS 3592: "-" or "1e" in a number box is no number yet, and the browser then gives an empty value, the same as for
// an emptied box. Such a box changes nothing: the stored number stays, while another box beside it is saved as always.
// Typed with the keyboard in the real editor and on the Themes page; a value set by script can't be unfinished.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chooseElement, openParents, studioControl } from "./helpers/part-style";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000;

describe.skipIf(!hasSqlite)("an unfinished number", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  // T115 folds the literal sizes into each element's Style controls.
  const fields: Record<string, [string, string]> = {
    "part-email/style/label-size": ["field_label", "text.size"],
    "part-email/style/box-corner-radius": ["input", "box.corners.all"],
    "part-bars-chart/style/segment-gap": ["chart_drawing", "place.gap"],
    "part-bars-chart/style/segment-corners": ["chart_drawing", "box.corners.all"],
    "part-headline/style/exact-size": ["headline", "text.size"],
  };
  async function numberBox(id: string) {
    const { page } = editor;
    const original = page.locator(`[data-insp-control="${id}"]`).first();
    const mapped = fields[id];
    if (mapped) {
      await editor.tab("Style");
      const style = page.locator(`[data-insp-entry="${id.split("/")[0]}"] [data-insp-tab="Style"]`);
      await chooseElement(style, mapped[0]);
      const row = style.locator(`[data-look-editing~="${mapped[1]}"]`);
      await row.waitFor({ state: "attached" });
      await openParents(row);
      await openParents(original);
      const current = row.locator('[data-look-input] input[type="number"]');
      const box = current.or(original.locator("input[data-insp-input]")).filter({ visible: true });
      await box.waitFor();
      return box;
    }
    if (id.endsWith("/count-up-from")) {
      // T115 moves the count value to a look row, while the switch
      // stays in the original inspector. S0-0075 still writes count_up.from.
      await editor.tab("Animation");
      const row = page.locator('[data-insp-entry="part-headline"] [data-insp-tab="Animation"] [data-look-key="motion.count.from"]');
      await row.waitFor({ state: "attached" });
      const on = page.locator('[data-insp-control="part-headline/animation/count-up-when-shown"] input[type=checkbox]');
      await openParents(on);
      if (!await on.isChecked()) await on.locator("xpath=ancestor::label[1]").click();
      expect(await on.isChecked()).toBe(true);
      await openParents(row);
      const from = row.locator('[data-look-input] input[type="number"]');
      await from.waitFor();
      return from;
    }
    const box = original.locator("input[data-insp-input]");
    await box.waitFor({ state: "attached" });
    await openParents(box);
    await box.waitFor();
    return box;
  }

  /** Types over what the box holds, with its tab and its folds opened. */
  async function type(id: string, keys: string): Promise<void> {
    const { page } = editor, box = await numberBox(id);
    await box.click({ clickCount: 3 });
    await page.keyboard.type(keys);
    expect(await box.evaluate((el: any) => el.validity.badInput), `"${keys}" is unfinished`).toBe(!/^\d+$/.test(keys));
    await page.keyboard.press("Tab");
  }

  const holds = async (id: string) => (await numberBox(id)).inputValue();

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
    const size = editor.page.locator('[data-look-preset="part-headline/style/size"] [data-look-control="chips"], [data-insp-control="part-headline/style/size"]').filter({ visible: true });
    try {
      await editor.open("part-headline", 1280);
      await type("part-headline/animation/count-up-from", "9");
      await numberBox("part-headline/style/exact-size");
      await studioControl(size).pick("Extra large");
      await type("part-headline/style/exact-size", keys);
      expect(await studioControl(size).selected()).toEqual([marked]);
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
