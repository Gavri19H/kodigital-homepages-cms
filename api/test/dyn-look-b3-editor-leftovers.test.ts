// REQUESTS 2950, 2953, 2954 (2), in the real editor:
//   1. an answer deleted on the canvas (✕, Delete key, "Delete choice") takes its emoji setting along; one Undo brings all back;
//   2. a leftover that is already stored: Fix in Checks opens the setting itself, Remove there clears it, and Save goes through;
//   3. a refused "After the last answer" on a Multi-select leaves "Can be tapped" as it was.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const emoji = (glyph: string) => ({ kind: "emoji", emoji: glyph });
const ITEMS = { calm: emoji("🍎"), mood_swings: emoji("😡"), tired: emoji("🍐") };

describe.skipIf(!hasSqlite)("what a deleted answer or a refused option leaves behind", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); });

  const put = (entry: string, values: string[]) => {
    const part = editor.part(entry);
    part.choices = values.map(value => ({ label: value, value, analytics_id: value }));
    part.props = { ...part.props, dyn: { answer_media: { place: "left", size: "s", items: ITEMS } } };
    delete part.look;
    editor.setPart(entry, part);
  };
  /** The part as the open editor holds it. */
  const draft = async () => {
    const part = JSON.parse(await editor.page.evaluate("JSON.stringify(window.__LG_INSPECTOR__.studio.draftSection().content.components[1])") as string) as Obj;
    return { answers: part.choices.map((c: Obj) => c.value), pictures: Object.keys(part.props?.dyn?.answer_media?.items ?? {}) };
  };
  const press = (selector: string) => editor.page.locator(selector).first().evaluate(el => (el as unknown as { click(): void }).click());

  for (const entry of ["part-choice", "part-multi-select"]) for (const route of ["✕", "Delete key", "Delete choice"]) {
    it(`${entry}: ${route} takes the emoji along, and one Undo brings both back`, async () => {
      put(entry, ["calm", "mood_swings", "tired"]);
      await editor.open(entry, 1280);
      const frame = editor.page.frameLocator("#lg-studio-canvas-frame");
      if (route === "✕") await frame.locator('[data-choice-x="mood_swings"]').first().evaluate(el => (el as unknown as { click(): void }).click());
      else {
        await frame.locator('[data-lg-choice="mood_swings"]').first().click();
        if (route === "Delete key") {
          await frame.locator('[data-lg-choice="mood_swings"]').first().click();
          await editor.page.keyboard.press("Delete");
        } else await press('[data-choice-act="delete"]');
      }
      await expect.poll(draft).toEqual({ answers: ["calm", "tired"], pictures: ["calm", "tired"] });
      await press('[data-studio-act="undo"]');
      await expect.poll(draft).toEqual({ answers: ["calm", "mood_swings", "tired"], pictures: ["calm", "mood_swings", "tired"] });
    }, 60_000);
  }

  it("Fix on a stored leftover opens the setting itself; Remove clears it and Save goes through", async () => {
    put("part-multi-select", ["calm", "tired"]);
    await editor.open("part-multi-select", 1280);
    await editor.page.locator('[data-studio-check-panel] li', { hasText: "mood_swings" }).first().waitFor({ state: "attached" });
    await editor.page.locator('[data-studio-check-panel] li', { hasText: "mood_swings" }).first().locator("[data-check-fix]")
      .evaluate(el => (el as unknown as { click(): void }).click());
    const setting = editor.page.locator('[data-insp-control$="/pictures-and-icons-on-the-answers/place"]:visible');
    expect(await setting.count()).toBe(1);
    expect(await setting.evaluate(el => el.contains(el.ownerDocument.activeElement))).toBe(true);
    const left = editor.page.locator("[data-media-left]:visible");
    expect(await left.innerText()).toContain("mood_swings");
    await left.locator("button").click();
    await expect.poll(draft).toEqual({ answers: ["calm", "tired"], pictures: ["calm", "tired"] });
    expect(await left.count()).toBe(0);
    await editor.save();
    expect(Object.keys(editor.part("part-multi-select").props.dyn.answer_media.items)).toEqual(["calm", "tired"]);
  }, 60_000);

  it('a refused "After the last answer" leaves "Can be tapped" as it was', async () => {
    const id = editor.ids.sections["part-multi-select"]!;
    editor.db.prepare("UPDATE leadgen_sections SET continue_mode = 'button', continue_timing_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ mode: "valid_answers" }), id);
    await editor.open("part-multi-select", 1280);
    await editor.page.evaluate("window.__studio.openSection('Timing')");
    const timing = () => editor.page.evaluate("JSON.stringify(window.__LG_INSPECTOR__.studio.draftSection().continue_timing || null)");
    const tapped = editor.page.locator('[data-insp-control$="/can-be-tapped"]:visible [aria-pressed="true"]');
    const move = (value: string) => editor.page.locator(`[data-insp-control$="/when-to-move-on"]:visible [data-l4="move-on"][value="${value}"]`);
    await expect.poll(timing).toBe('{"mode":"valid_answers"}');
    const before = await tapped.innerText();
    await move("last_answer").evaluate(el => (el as unknown as { click(): void }).click());
    await expect.poll(() => editor.page.locator("[data-l4-move-note]:visible").count()).toBe(1);
    expect(await timing()).toBe('{"mode":"valid_answers"}');
    expect(await tapped.innerText()).toBe(before);
    // On tap is still the way to clear it.
    await move("tap").evaluate(el => (el as unknown as { click(): void }).click());
    await expect.poll(timing).toBe("null");
    expect(editor.errors).toEqual([]);
  }, 60_000);
});
