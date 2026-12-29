import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// S0, REQUESTS line 1963, follow-up 2: the Studio's look panel cuts the value of "Border width" ("2 p" for the theme's 2 px).
// The value with its unit must be fully visible at 390 and 1280. Driven in a real browser; what counts is the ink on the
// screen: the same box, only made wide enough, may not show more of the text than the page does.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
type Field = [group: string, key: string, value: number];
const BORDER: Field = ["box", "box.border.width", 2];
// The longest value of each kind of number box: every digit its range allows, a minus where it has one, and the unit.
const LONGEST: Field[] = [["box", "box.border.width", 20], ["box", "box.shadow.spread", -100], ["box", "box.pad.top", 400],
  ["size", "size.min_height", 2000]];
// One answer has no movement of its own (look/motion-played.ts): these boxes are offered on the whole list.
const LONGEST_MOTION: Field[] = [["motion", "motion.in.distance", -400], ["motion", "motion.in.delay_ms", 30000]];
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = await openCatalogue();
  await markNewerEngine(db.db, db.quote.funnels[0].public_id);
  await db.request("PUT", "/variants/" + db.variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: db.section.id }] }] });
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => { ui = await adminBrowser(db); });
afterEach(() => ui.close());

const panel = () => ui.page.locator('[data-studio-module="different-here"]');
// The part panel moves the live controls into Style and Animation, then hides the source fieldset.
const entry = () => ui.page.locator('[data-insp-entry]:visible').filter({ has: panel() }).first();
const row = (key: string) => entry().locator(`[data-look-key="${key}"]`);
const box = (key: string) => row(key).locator('input[type="number"]');

/** Opens the answer part's look at one width, on a funnel whose theme gives answer cards these values. */
async function openPanel(width: number, theme: Field[], role = "answer_card") {
  db.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ engine: "dyn", looks: { [role]: Object.fromEntries(theme.map(([, key, value]) => [key, value])) } }), db.quote.funnels[0].public_id);
  await ui.page.setViewportSize({ width, height: 900 });
  await ui.visit(db.routes.section + "/edit");
  await ui.page.locator('[data-outline-row="part"]').filter({ visible: true }).first().click({ timeout: 10000 });
  await ui.page.locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().click({ timeout: 10000 });
  await panel().locator("[data-here-role]").selectOption(role, { timeout: 10000 });
  await row(theme[0]![1]).waitFor({ state: "attached", timeout: 10000 });
}
async function show([group, key]: Field) {
  if (group === "motion") await entry().locator('[data-insp-tab-btn="Animation"]').click();
  await row(key).evaluate(el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node.tagName === "DETAILS") node.setAttribute("open", "");
    }
  });
  await box(key).waitFor({ state: "visible", timeout: 10000 });
  await box(key).scrollIntoViewIfNeeded();
}

/** How many pixels wide the text in the box is drawn, its border and the hidden arrows aside. */
async function ink(key: string): Promise<number> {
  await ui.page.mouse.move(0, 0);
  await ui.page.evaluate(() => (globalThis as any).document.activeElement?.blur()); // the focus frame of a neighbour is no text of the box
  const shot = (await box(key).screenshot()).toString("base64");
  return ui.page.evaluate(async data => {
    const browser = globalThis as any; // the project's types have no browser names
    const image = await browser.createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]));
    const canvas = new browser.OffscreenCanvas(image.width, image.height), g = canvas.getContext("2d");
    g.drawImage(image, 0, 0);
    const { data: px, width, height } = g.getImageData(0, 0, image.width, image.height);
    const dark = (x: number, y: number) => { const i = (y * width + x) * 4; return px[i]! + px[i + 1]! + px[i + 2]! < 600; };
    const columns: number[] = [];
    for (let x = 3; x < width - 3; x++) for (let y = 4; y < height - 4; y++) if (dark(x, y)) { columns.push(x); break; }
    return columns.length ? columns.at(-1)! - columns[0]! + 1 : 0;
  }, shot);
}
/** "" when the page draws the whole text; else what is cut. */
// The widened box lies over what stands beside it (the unit, the desktop button), so that the picture holds the box's own text only.
async function cut(key: string): Promise<string> {
  const text = (await box(key).inputValue()) || (await box(key).getAttribute("placeholder"))!;
  const page = await ink(key);
  await box(key).evaluate(el => { for (const [k, v] of [["width", "240px"], ["max-width", "none"], ["min-width", "240px"], ["position", "relative"], ["z-index", "9"], ["background-color", "#fff"]]) (el as any).style.setProperty(k!, v!, "important"); });
  const whole = await ink(key);
  expect(whole, `${key} draws "${text}" at all`).toBeGreaterThan(5);
  return page >= whole - 1 ? "" : `${key}: ${page} of ${whole} pixels of "${text}"`;
}

describe.each([390, 1280])("at %i", width => {
  it("shows the theme's border width with its unit in full", async () => {
    await openPanel(width, [BORDER]);
    await show(BORDER);
    expect(await box(BORDER[1]).getAttribute("placeholder")).toContain("2 px");
    expect(await cut(BORDER[1])).toBe("");
  });

  it("shows the longest theme value of every kind of number box in full", async () => {
    const wrong: string[] = [];
    for (const [role, fields] of [["answer_card", LONGEST], ["answer_list", LONGEST_MOTION]] as const) {
      await openPanel(width, fields, role);
      for (const field of fields) {
        await show(field);
        expect(await box(field[1]).getAttribute("placeholder")).toContain(String(field[2]));
        wrong.push(await cut(field[1]));
      }
    }
    expect(wrong.filter(Boolean)).toEqual([]);
  });

  it("shows a typed border width in full, with its unit beside the box", async () => {
    await openPanel(width, [BORDER]);
    await show(BORDER);
    await box(BORDER[1]).fill("20");
    await box(BORDER[1]).press("Tab");
    expect(await box(BORDER[1]).inputValue()).toBe("20");
    const unit = (await row(BORDER[1]).getByText("px", { exact: true }).boundingBox())!, field = (await box(BORDER[1]).boundingBox())!;
    expect(unit.x, "the unit is not under the box").toBeGreaterThanOrEqual(field.x + field.width - 1);
    expect(unit.x + unit.width, "the unit is inside the window").toBeLessThanOrEqual(width);
    expect(await cut(BORDER[1])).toBe("");
  });
});
