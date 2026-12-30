import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";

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
const DISTANCE = "motion.in.distance";
const LONGEST_MOTION: Field[] = [["motion", DISTANCE, -400], ["motion", DELAY, 30000]];
const longestByRole = [["answer_card", LONGEST], ["answer_list", LONGEST_MOTION]] as const;
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>;

function textPanel(values = {}, grey = {}, studio = true) {
  const doc = miniDocument(`<div ${studio ? "data-builder-studio" : ""}><section data-insp-entry="part-text">
    <div data-insp-tab="Style">
      <div data-insp-control="part-text/style/size"></div>
      <div data-insp-control="part-text/style/exact-size"><input type="number" value="20"></div>
    </div><div id="panel"></div></section></div>`);
  const host = doc.querySelector("#panel")!;
  const data = { role: "body_text", model: lookPanelRole("body_text"), values, grey, onChange: vi.fn() };
  lookTabs(host, data);
  const size = host.querySelector('[data-look-key="text.size"]')!;
  const unit = () => size.querySelector("[data-look-input] select")!;
  const number = () => size.querySelector('input[type="number"]');
  return { doc, host, data, size, unit, number };
}

it.each([true, false])("text size waits for a unit (Studio %s)", studio => {
  const { host, data, unit, number } = textPanel({}, {}, studio);
  expect(unit().value).toBe("");
  expect(unit().querySelector("option")!.textContent).toBe("Not set");
  expect(number()).toBeNull();
  expect(host.querySelector('[data-look-key="text.letter_spacing"] input[type="number"]')).toBeTruthy();
  unit().value = unit().querySelectorAll("option").find(o => o.textContent === "em")!.value;
  unit().fire("change");
  expect(number()!.value).toBe("");
  expect(data.onChange).not.toHaveBeenCalled();
  number()!.value = "1.5";
  number()!.fire("change");
  expect(data.onChange.mock.calls.at(-1)?.slice(0, 2)).toEqual(["text.size", "1.5em"]);
});

it("shows inherited text size without choosing a unit, including on Desktop", () => {
  const theme = textPanel({}, { "text.size": 18 });
  expect(theme.unit().value).toBe("");
  expect(theme.unit().querySelector("option")!.textContent).toBe("Theme: 18");
  const { size, unit, number, data } = textPanel({ "text.size": "2em" });
  size.querySelector("[data-look-desktop]")!.click();
  expect(unit().value).toBe("");
  expect(unit().querySelector("option")!.textContent).toBe("Theme: 2em");
  expect(number()).toBeNull();
  expect(data.onChange).not.toHaveBeenCalled();
});

it.each([[16, "px", "16"], ["1.2rem", "rem", "1.2"], ["1.4em", "em", "1.4"]] as const)(
  "reads stored text size %s", (value, label, digits) => {
    const { unit, number } = textPanel({ "text.size": value });
    expect(unit().querySelectorAll("option").find(o => o.selected)?.textContent).toBe(label);
    expect(number()!.value).toBe(digits);
  });

it("shows an older exact text size as 20 px without writing it", () => {
  const { doc, host, size, data, unit, number } = textPanel();
  const panel = doc.querySelector("section")!;
  host.replaceChildren(size);
  // Supply the DOM properties used by the part's combined Size row.
  Object.assign(panel, { dataset: { inspEntry: "part-text" } });
  Object.assign(host, { parentElement: panel });
  Object.assign(doc.querySelector("[data-insp-tab]")!, { dataset: { inspTab: "Style" } });
  for (const field of doc.querySelectorAll("[data-insp-control]"))
    Object.assign(field, { parentElement: field.parentNode, dataset: {} });
  Object.assign(size, { dataset: { lookKey: "text.size", lookEditing: "text.size" },
    prepend: (child: typeof size) => size.insertBefore(child, size.firstChild) });
  Object.assign(doc.defaultView, { Event });
  const list = unit();
  Object.assign(list, { dispatchEvent: (e: Event) => list.fire(e.type) });
  partPanel(doc, {}).arrange(panel, host, { ...data, kind: true });
  expect(size.querySelector('select[aria-label="Text size"]')!.value).toBe("unit:px");
  expect(list.querySelectorAll("option").find(o => o.selected)?.textContent).toBe("px");
  expect(number()!.hidden).toBe(false);
  expect(number()!.value).toBe("20");
  expect(data.onChange).not.toHaveBeenCalled();
});

// Exercise the real Studio shell without a browser. The viewport tests below also check the final placement and ink.
it.each([BORDER, ...LONGEST, ...LONGEST_MOTION])("Studio shell separates %s field %s (%i) from its unit", (group, key, value) => {
  const doc = miniDocument('<div data-builder-studio><div data-insp-entry="part-choice"><div id="panel"></div></div></div>');
  const host = doc.querySelector("#panel")!;
  const role = group === "motion" ? "answer_list" : "answer_card";
  // A distance with no override uses the unit list below. Only an explicit px value has a box.
  const values = key === DISTANCE ? { [key]: value } : {};
  lookTabs(host, { role, model: lookPanelRole(role), values, grey: { [key]: value }, onChange() {} });
  const input = host.querySelector(`[data-look-key="${key}"] input[type="number"]`)!;
  if (key === DISTANCE) expect(input.value).toBe(String(value));
  else expect(input.getAttribute("placeholder")).toBe(key === DELAY ? "30" : String(value));
  const siblings = input.parentNode!.children;
  const unit = siblings[siblings.indexOf(input) + 1]!;
  expect(unit.tagName).toBe("SPAN");
  expect(unit.textContent).toBe(key === DELAY ? "s" : "px");
  expect(unit.hasAttribute("hidden")).toBe(false);
});

it.each([DISTANCE, "motion.out.distance"])("shows inherited %s in px before a local choice", key => {
  const doc = miniDocument('<div data-builder-studio><div data-insp-entry="part-choice"><div id="panel"></div></div></div>');
  const host = doc.querySelector("#panel")!, onChange = vi.fn();
  lookTabs(host, { role: "answer_list", model: lookPanelRole("answer_list"), values: {}, grey: { [key]: -400 }, onChange });
  const field = host.querySelector(`[data-look-key="${key}"]`)!;
  const list = () => field.querySelector('select[aria-label="Unit"]')!;
  expect(list().value).toBe("");
  expect(list().querySelectorAll("option").map(o => o.textContent)).toEqual(["Theme: -400 px", "px", "Own", "Screen"]);
  expect(field.querySelector("input")).toBeNull();
  const choose = (label: string) => {
    list().value = list().querySelectorAll("option").find(o => o.textContent === label)!.value;
    list().fire("change");
  };
  choose("px");
  expect(field.querySelector('input[type="number"]')!.value).toBe("");
  expect(onChange).not.toHaveBeenCalled();
  for (const label of ["Own", "Screen"]) {
    choose(label);
    expect(onChange.mock.calls.at(-1)?.slice(0, 2)).toEqual([key, label.toLowerCase()]);
  }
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
async function show([group, key, value]: Field) {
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
  if (key === DISTANCE) {
    const list = row(key).locator('select[aria-label="Unit"]');
    const bar = row(key).locator('[data-choice-bar][aria-label="Unit"]');
    await row(key).scrollIntoViewIfNeeded();
    expect(await box(key).count()).toBe(0);
    const label = `Theme: ${value} px`;
    if (await bar.isVisible()) {
      expect(await bar.locator('[aria-pressed="true"]').innerText()).toBe(label);
      await bar.getByRole("button", { name: "px", exact: true }).click();
    } else {
      expect(await list.locator("option:checked").textContent()).toBe(label);
      await list.selectOption({ label: "px" });
    }
    await box(key).fill(String(value));
    await box(key).press("Tab");
  }
  await box(key).waitFor({ state: "visible", timeout: 10000 });
  await box(key).scrollIntoViewIfNeeded();
}

// Check before cut() widens the box over its neighbour. A visible span can still have its text clipped.
async function expectWholeUnit(key: string, width: number) {
  const unit = row(key).locator('input[type="number"] + span').filter({ visible: true });
  expect(await unit.innerText(), key).toBe(key === DELAY ? "s" : "px");
  const field = (await box(key).boundingBox())!, label = (await unit.boundingBox())!;
  expect(label.x, key).toBeGreaterThanOrEqual(field.x + field.width - 1);
  expect(label.x + label.width, key).toBeLessThanOrEqual(width);
  expect(label.y + label.height / 2, key).toBeGreaterThanOrEqual(field.y);
  expect(label.y + label.height / 2, key).toBeLessThanOrEqual(field.y + field.height);
  // Hit-test the full text range, including both ends, against the viewport and any clipping ancestors.
  expect(await unit.evaluate(el => {
    const doc = el.ownerDocument, range = doc.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 &&
      [r.left + 0.5, r.right - 0.5].every(x => [r.top + 0.5, r.bottom - 0.5].every(y => doc.elementFromPoint(x, y) === el));
  }), `${key} shows the whole unit`).toBe(true);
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
        if (key === DISTANCE) expect(await box(key).inputValue()).toBe(String(value));
        else if (key === DELAY) expect(await box(key).inputValue()).toBe("30");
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
    await box(BORDER[1]).fill("20");
    await box(BORDER[1]).press("Tab");
    expect(await box(BORDER[1]).inputValue()).toBe("20");
    await expectWholeUnit(BORDER[1], width);
    expect(await cut(BORDER[1])).toBe("");
  });
});
