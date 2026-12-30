import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";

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
const DELAY = "motion.in.delay_ms";
const LONGEST_MOTION: Field[] = [["motion", "motion.in.distance", -400], ["motion", DELAY, 30000]];
const longestByRole = [["answer_card", LONGEST], ["answer_list", LONGEST_MOTION]] as const;
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>;

// Exercise the real Studio shell without a browser. The viewport tests below also check the final placement and ink.
it.each([BORDER, ...LONGEST, ...LONGEST_MOTION])("Studio shell separates %s field %s (%i) from its unit", (group, key, value) => {
  const doc = miniDocument('<div data-builder-studio><div data-insp-entry="part-choice"><div id="panel"></div></div></div>');
  const host = doc.querySelector("#panel")!;
  const role = group === "motion" ? "answer_list" : "answer_card";
  lookTabs(host, { role, model: lookPanelRole(role), values: {}, grey: { [key]: value }, onChange() {} });
  const input = host.querySelector(`[data-look-key="${key}"] input[type="number"]`)!;
  expect(input.getAttribute("placeholder")).toBe(key === DELAY ? "30" : String(value));
  const siblings = input.parentNode!.children;
  const unit = siblings[siblings.indexOf(input) + 1]!;
  expect(unit.tagName).toBe("SPAN");
  expect(unit.textContent).toBe(key === DELAY ? "s" : "px");
  expect(unit.hasAttribute("hidden")).toBe(false);
});

const panel = () => ui.page.locator('[data-studio-module="different-here"]');
// The part panel moves the live controls into Style and Animation, then hides the source fieldset.
const entry = () => ui.page.locator('[data-insp-entry]:visible').filter({ has: panel() }).first();
const row = (key: string) => key === DELAY ? ui.page.locator("[data-part-start]:visible [data-timing-wait]")
  : entry().locator(`[data-look-key="${key}"]`);
// The part's own box for the same setting stands hidden in the row; exactly one box may be in sight.
const box = (key: string) => row(key).locator('input[type="number"]').filter({ visible: true });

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
  // The selected part's Timing editor owns the delay and displays milliseconds as seconds.
  if (key === DELAY) {
    await entry().locator("[data-part-timing]:visible").click();
    await ui.page.locator("[data-part-start]:visible [data-timing-desktop]:enabled").waitFor();
  }
  await row(key).evaluate(el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node.tagName === "DETAILS") node.setAttribute("open", "");
    }
  });
  await box(key).waitFor({ state: "visible", timeout: 10000 });
  await box(key).scrollIntoViewIfNeeded();
}

// Keep the actual nodes in a Playwright handle so identical replacement markup is distinguishable.
function observeUnit() {
  return ui.page.evaluateHandle(() => {
    const win = globalThis as any, doc = win.document;
    const log: unknown[] = [];
    let firstRow: any, firstBox: any, firstUnit: any;
    const rowOf = (el: any) => el?.closest("[data-look-key]");
    const describe = (el: any) => el ? { tag: el.tagName, id: el.id, class: el.getAttribute("class"),
      row: rowOf(el)?.getAttribute("data-look-key") ?? null } : null;
    const rect = (el: any) => el?.getBoundingClientRect().toJSON() ?? null;
    function record(phase: string, input: any, unit: any, text?: any) {
      try {
        const row = rowOf(input);
        if (phase === "before Tab") {
          firstRow = row; firstBox = input; firstUnit = unit;
        }
        const scroll = [];
        for (let el = input?.parentElement; el; el = el.parentElement) {
          if (el.scrollTop || el.scrollLeft || el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) {
            scroll.push({ ...describe(el), x: el.scrollLeft, y: el.scrollTop, rect: rect(el) });
          }
        }
        if (unit && !text) {
          const range = doc.createRange();
          range.selectNodeContents(unit);
          text = range.getBoundingClientRect();
        }
        const corners = [];
        if (text) for (const x of [text.left + 0.5, text.right - 0.5]) {
          for (const y of [text.top + 0.5, text.bottom - 0.5]) {
            const hit = doc.elementFromPoint(x, y);
            corners.push({ x, y, hit: describe(hit), isUnit: hit === unit });
          }
        }
        log.push({ phase, ms: win.performance.now(), row: describe(row), sameRow: row && firstRow ? row === firstRow : null,
          originalRowConnected: firstRow?.isConnected, sameBox: input && firstBox ? input === firstBox : null,
          sameUnit: unit && firstUnit ? unit === firstUnit : null, box: rect(input), unit: rect(unit), text: text?.toJSON(),
          visible: unit?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
          window: { x: win.scrollX, y: win.scrollY, width: win.innerWidth, height: win.innerHeight },
          scroll, focus: describe(doc.activeElement), corners });
      } catch (error) {
        log.push({ phase, unavailable: String(error) });
      }
    }
    return { record, log };
  });
}
type UnitTrace = Awaited<ReturnType<typeof observeUnit>>;

// Check before cut() widens the box over its neighbour. A visible span can still have its text clipped.
async function expectWholeUnit(key: string, width: number, trace?: UnitTrace) {
  const unit = row(key).locator('input[type="number"] + span').filter({ visible: true });
  expect(await unit.innerText(), key).toBe(key === DELAY ? "s" : "px");
  const field = (await box(key).boundingBox())!, label = (await unit.boundingBox())!;
  expect(label.x, key).toBeGreaterThanOrEqual(field.x + field.width - 1);
  expect(label.x + label.width, key).toBeLessThanOrEqual(width);
  expect(label.y + label.height / 2, key).toBeGreaterThanOrEqual(field.y);
  expect(label.y + label.height / 2, key).toBeLessThanOrEqual(field.y + field.height);
  // Hit-test the full text range, including both ends, against the viewport and any clipping ancestors.
  expect(await unit.evaluate((el, observer) => {
    const doc = el.ownerDocument, range = doc.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    const whole = el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 &&
      [r.left + 0.5, r.right - 0.5].every(x => [r.top + 0.5, r.bottom - 0.5].every(y => doc.elementFromPoint(x, y) === el));
    observer?.record("at check", el.previousElementSibling, el, r);
    return whole;
  }, trace), `${key} shows the whole unit`).toBe(true);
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
  beforeAll(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = await openCatalogue();
    await markNewerEngine(db.db, db.quote.funnels[0].public_id);
    await db.request("PUT", "/variants/" + db.variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: db.section.id }] }] });
  });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(async () => { ui = await adminBrowser(db); });
  afterEach(() => ui.close());

  it("shows the theme's border width with its unit in full", async () => {
    await openPanel(width, [BORDER]);
    await show(BORDER);
    expect(await box(BORDER[1]).inputValue()).toBe("");
    expect(await box(BORDER[1]).getAttribute("placeholder")).toBe("2");
    await expectWholeUnit(BORDER[1], width);
    expect(await cut(BORDER[1])).toBe("");
  });

  it("shows the longest theme value of every kind of number box in full", async () => {
    const wrong: string[] = [];
    for (const [role, fields] of longestByRole) {
      await openPanel(width, fields, role);
      for (const field of fields) {
        await show(field);
        const [, key, value] = field;
        if (key === DELAY) expect(await box(key).inputValue()).toBe("30");
        else {
          expect(await box(key).inputValue()).toBe("");
          expect(await box(key).getAttribute("placeholder")).toBe(String(value));
        }
        await expectWholeUnit(key, width);
        wrong.push(await cut(field[1]));
      }
    }
    expect(wrong.filter(Boolean)).toEqual([]);
  });

  it("shows a typed border width in full, with its unit beside the box", async () => {
    await openPanel(width, [BORDER]);
    await show(BORDER);
    const errors: string[] = [];
    const trace = await observeUnit().catch(error => { errors.push(String(error)); return undefined; });
    // evaluateAll takes an immediate sample even if the visible box has disappeared.
    const sample = (phase: string) => trace && box(BORDER[1]).evaluateAll((inputs, { observer, phase }) => {
      observer.record(phase, inputs[0], inputs[0]?.nextElementSibling);
    }, { observer: trace, phase }).catch(error => errors.push(phase + ": " + String(error)));
    try {
      await box(BORDER[1]).fill("20");
      await sample("before Tab");
      await box(BORDER[1]).press("Tab");
      await sample("after Tab");
      expect(await box(BORDER[1]).inputValue()).toBe("20");
      await expectWholeUnit(BORDER[1], width, trace);
      expect(await cut(BORDER[1])).toBe("");
    } finally {
      const samples = await trace?.evaluate(observer => observer.log).catch(error => ({ unavailable: String(error) }));
      console.log("[typed border width]", JSON.stringify({ width, key: BORDER[1], samples, errors }));
    }
  });
});
