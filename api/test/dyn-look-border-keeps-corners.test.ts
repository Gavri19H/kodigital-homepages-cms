// R7-193, the border half: a border typed for one button in "Different here" stores the border and nothing else. The corners the theme
// gives the button stay, after Save, after a reload, after Reset, and a second time round. The walk funnel's Continue: a bare part under
// a theme with large, rounded buttons (10 px), and with 18 px from a look of the theme or of the funnel, as in the tester's copy: the public
// copy of the walk stores no corner of its own. Pressed in the real editor, looked at on the visitor's page and in the canvas, at 390 and 1280.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const BUTTON: Obj = { type: "ContinueButton", question_id: "q_next" };
const THEME: Obj = { name: "Large and rounded", roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, extra_roles: { button_primary_bg: "#0F1F3D", button_primary_text: "#FFFFFF" }, button_style: { fill: "fill", layout: "list" },
  controls: { field_height: "large", button_size: "l", corners: "rounded" } };
const KEY = "box.border.width", CORNERS = { button: { "box.corners.all": 18 } };
/** Where the button gets its corners from, and how round they are. */
const SOURCES: [string, { theme?: Obj; funnel?: Obj }, string][] = [["the theme's Rounded", {}, "10px"], ["a look of the theme", { theme: CORNERS }, "18px"], ["a look of the funnel", { funnel: CORNERS }, "18px"]];
/** Runs in the drawing: the button's four corners, its border and what a wrong save changed along with them. */
const read = (id: string) => {
  const g = globalThis as any, el = [...g.document.querySelectorAll(`[data-question-id="${id}"]`)].map((e: any) => e.closest("button") ?? e.querySelector("button") ?? e).find((e: any) => e.getClientRects().length);
  if (!el) return null;
  const s = g.getComputedStyle(el), sides = ["Top", "Right", "Bottom", "Left"];
  return { corners: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(at => s[`border${at}Radius`]).join(" "),
    border: sides.map(at => s[`border${at}Width`]).join(" "), line: s.borderTopStyle, fill: s.backgroundColor, size: s.fontSize };
};

describe.skipIf(!hasSqlite)("a border for one button leaves its corners alone", () => {
  let both: Both, engine: unknown, plain = "", round18 = "";
  beforeAll(async () => {
    both = await startBoth();
    engine = JSON.parse((both.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj).theme_json ?? "{}").engine;
    plain = await both.theme(THEME);
    round18 = await both.theme({ ...THEME, name: "With a look", looks: CORNERS });
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  const stored = () => (JSON.parse((both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json).components as Obj[]).find(part => part.question_id === "q_next")!;
  const panel = () => both.editor.locator('[data-studio-module="different-here"]');
  const row = () => panel().locator(`[data-look-key="${KEY}"]`).first();
  const click = (at: string) => both.editor.locator(at).first().evaluate((el: any) => el.click());

  it.each(SOURCES.flatMap(source => ([390, 1280] as const).map(width => [...source, width] as const)))("%s, %j, %s, at %i: border 3, Save, reload, Reset, Save; twice", async (_, looks, corner, width) => {
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ theme_id: looks.theme ? round18 : plain, ...(looks.funnel && { looks: looks.funnel }), ...(engine !== undefined && { engine }) }), FUNNEL);
    await both.show([text("q_words", "Some words"), BUTTON]);
    const untouched = JSON.stringify(stored());
    const open = async () => {
      await both.editor.setViewportSize({ width, height: 1000 });
      await both.editor.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
      await expect.poll(async () => {
        await click('[data-outline-qid="q_next"] [data-outline-row]');
        return both.editor.locator('[data-insp-entry="part-button"]:visible').count();
      }, { timeout: 15_000 }).toBeGreaterThan(0);
      await click('[data-insp-entry="part-button"] [data-insp-tab-btn="Style"]');
      await row().waitFor({ state: "attached" });
      await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe("");
      if (!await row().isVisible()) await panel().locator('[data-look-tab-toggle="box"]').first().evaluate((el: any) => el.click());
    };
    const save = async () => {
      const top = both.editor.locator("#lg-section-save"), all = both.editor.locator("[data-insp-save-all]"), loaded = both.editor.waitForEvent("load");
      loaded.catch(() => {});
      await expect.poll(() => top.isEnabled()).toBe(true);
      await top.click();
      if (await Promise.race([loaded.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
      await loaded;
    };
    const drawn = async () => ({ page: await both.measure("page", width, read, "q_next"), canvas: await both.measure("canvas", width, read, "q_next") });

    const before = await drawn();
    console.log("BORDER", corner, width, "before", JSON.stringify(before));
    expect(before.page.fill, "the theme is the one that draws").toBe("rgb(15, 31, 61)");
    expect(before.page.corners, "the corners it should keep, or this case says nothing").toBe([corner, corner, corner, corner].join(" "));
    for (const round of ["first", "second"]) {
      await open();
      const box = row().locator('input[type="number"]').first();
      await box.fill("3");
      await box.blur();
      await save();
      expect(stored(), round).toEqual({ ...JSON.parse(untouched), look: { button: { [KEY]: 3 } } });
      const now = await drawn();
      console.log("BORDER", width, round, "3 px", JSON.stringify(now));
      for (const place of ["page", "canvas"] as const) {
        expect.soft(now[place], `${round}, ${place}: only the border`).toEqual({ ...before[place], border: "3px 3px 3px 3px", line: "solid" });
      }
      await open();
      expect(await row().locator('input[type="number"]').first().inputValue(), "there after a reload").toBe("3");
      await row().locator("[data-look-reset]").first().evaluate((el: any) => el.click());
      await save();
      expect(JSON.stringify(stored()), `${round}: the part is as it was, byte for byte`).toBe(untouched);
      const reset = await drawn();
      console.log("BORDER", width, round, "reset", JSON.stringify(reset));
      expect.soft(reset, `${round}: after Reset`).toEqual(before);
    }
  }, 240_000);
});
