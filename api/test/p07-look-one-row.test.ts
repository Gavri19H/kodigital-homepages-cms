import { chooseElement } from "./helpers/part-style";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { sample } from "./helpers/catalogue-edits";
import { componentSeedTemplates } from "../src/admin/leadgen/ui-section-studio";

// S0's ruling on rows named twice in the look panel (REQUESTS, answer to line 1981, points 2 to 4c), driven in a real browser at 390 and 1280.
// Point 1 (a picked part shows only its own chips) has P05's cases; here a picked part only may not say a name twice.
//  2  the theme shows the element's part-defaults/theme rows; without them, chips only where every part has the same options, else the exact field;
//  3  one stored value = one row with one name: chips first, the exact field beside them; a value no chip means leaves every chip unpicked;
//  4a Alignment = chips that move the element; place.align is named "Line up inside";
//  4b Button Height = one row for size.min_height and size.height;
//  4c Info card: chips "Width" (size.max_width), field "Exact width" (size.width); saving one clears the other.
// S0's second answer (REQUESTS file line 2043):
//  5  one stored value under two names is one row under the chips' name, the exact field beside it (Size, not also Text size);
//  6  chips that store size.min_height have the exact field size.height beside them, and there is no row "Minimum height".
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
type Row = { chips: string[]; field: boolean };
type Want = [group: string, name: string, rows: Row[] | "one with a field"];
const both = (...chips: string[]): Row[] => [{ chips, field: true }], chips = (...names: string[]): Row[] => [{ chips: names, field: false }];
const field: Row[] = [{ chips: [], field: true }], none: Row[] = [];
const SIDES = chips("Left", "Centre", "Right"), CORNERS = both("Square", "Rounded", "Pill"), STEPS = ["Small", "Medium", "Large", "Extra large"];

// The 23 names that stand twice or more on b28980ec, by element. "The same options" = the same names and the same stored
// values, so Answer height, Box height and the input's Width have no chips here. The button's Size and Height chips store
// the same values: they stand once, under Height.
const THEME: Record<string, Want[]> = {
  headline: [["text", "Size", both("Medium", "Large", "Extra large")], ["text", "Text size", none],
    ["text", "Weight", both("Theme", "Regular", "Semi-bold", "Bold", "Extra bold", "Black")], ["text", "Text weight", none]],
  sub_line: [["text", "Size", both("Small", "Medium", "Large")], ["text", "Text size", none]],
  legal_text: [["text", "Size", both("Small", "Extra small")], ["text", "Text size", none]],
  big_number: [["text", "Size", both("Small", "Medium", "Large")], ["text", "Text size", none]],
  progress_track: [["size", "Thickness", both("Thin", "Medium", "Thick")], ["size", "Height", none]],
  answer_text: [["text", "Answer text weight", both("Regular", "Semi-bold", "Bold")], ["text", "Text weight", none],
    ["text", "Answer text size", both("Small", "Medium", "Large")], ["text", "Scale", none]],
  button_text: [["text", "Letters", both("As written", "CAPITALS")], ["text", "Letter case", none]],
  column: [["box", "Corners", both(...STEPS, "Pill")]],
  popup: [["box", "Corners", both("Rounded", "Pill", "Square")]],
  progress_row: [["place", "Alignment", SIDES], ["place", "Line up inside", field]],
  body_text: [["text", "Line height", "one with a field"], ["text", "Alignment", none], ["text", "Text size", both("Small", "Medium", "Large", "Role")]],
  answer_list: [["place", "Answers per row", both("1", "2", "3", "4", "5")], ["place", "Columns", none],
    ["place", "Gap between answers", both("None", "Extra small", "Small", "Medium", "Large", "Extra large")], ["place", "Space between items", none], ["size", "Width", field], ["place", "Alignment", SIDES], ["place", "Line up inside", field]],
  answer_card: [["box", "Corners", CORNERS], ["box", "Border", none], ["size", "Answer height", none],
    ["size", "Height", field], ["size", "Minimum height", field]], // no chips here, so its two exact fields stay
  button: [["box", "Corners", both(...STEPS, "Pill")], ["box", "Button corners", none], ["size", "Size", none], ["size", "Height", both("Small", "Medium", "Large")], ["size", "Minimum height", none],
    ["place", "Alignment", SIDES], ["place", "Line up inside", field]],
  input: [["box", "Corners", CORNERS], ["size", "Box height", none], ["size", "Field height", both("Small", "Medium", "Large")],
    ["size", "Height", none], ["size", "Minimum height", none], ["size", "Width", field],
    ["place", "Alignment", SIDES], ["place", "Line up inside", field]],
  info_card: [["box", "Corners", both(...STEPS)], ["size", "Width", both("Small", "Medium", "Large", "Full")], ["size", "Maximum width", none], ["size", "Exact width", field]],
  review_card: [["box", "Corners", CORNERS]],
  // Two parts name this gap differently and store the same value: one row under the exact field's own name (S0, third answer).
  group_box: [["place", "Space between items", both("Extra small", "Small", "Medium", "Large", "Extra large")],
    ["place", "Space between questions", none], ["place", "Space between boxes", none]],
  picture: [["box", "Corners", field], ["place", "Alignment", "one with a field"]], // the picture's own name does not change
};
const CONTACT = "Stack?children.0.type=NameFieldsGroup&children.1.type=EmailInputQuestion&children.2.type=PhoneInputQuestion&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch";
const choice = sample("ButtonAnswerGroup", "part-choice");
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>, theme: string, host: string;

beforeAll(async () => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); db = await openCatalogue(); });
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  ui = await adminBrowser(db);
  theme = (await db.request("POST", "/themes", {
    name: "One row",
    roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "large", button_size: "l", corners: "rounded" },
  })).item.id;
});
afterEach(() => ui.close());

const panel = () => ui.page.locator(host);
async function openTheme(width: number) {
  await ui.page.setViewportSize({ width, height: 900 });
  await ui.visit("/themes?theme=" + theme);
  await ui.page.locator('[data-insp-screen="part-defaults"]').click();
  await ui.page.locator('[data-insp-tab-btn="Answers"]').filter({ visible: true }).first().click();
}
async function openElement(role: string) {
  host = `[data-look-kind="${role}"]`;
  await panel().locator(`[data-look-kind-toggle="${role}"]`).click();
  await panel().locator("[data-look-tab-toggle]").first().waitFor({ state: "visible", timeout: 10000 });
}
async function openGroup(group: string) {
  const head = panel().locator(`[data-look-tab-toggle="${group}"]`);
  if (await head.getAttribute("aria-expanded") !== "true") await head.click();
}
/** A row = one visible child of the open group with a name (its first span), as a person sees it. */
const rows = () => panel().locator("[data-look-tab-body] > *").filter({ visible: true });
const named = async (name: string) => {
  const all = await rows().evaluateAll((list, wanted) => list.flatMap((row, i) => row.querySelector("span")?.textContent?.trim() === wanted ? [i] : []), name);
  return all.map(i => rows().nth(i));
};
const drawn = async (name: string): Promise<Row[]> => Promise.all((await named(name)).map(async row => ({
  chips: (await row.locator("[data-look-chip]").filter({ visible: true }).allInnerTexts()).map(text => text.trim()),
  field: await row.locator("input, select").filter({ visible: true }).count() > 0,
})));
async function only(name: string) {
  const found = await named(name);
  expect(found.length, `rows named "${name}"`).toBe(1);
  return found[0]!;
}
const picked = async (name: string) => (await only(name)).locator('[data-look-chip][aria-pressed="true"]').allInnerTexts();
const pick = async (name: string, chip: string) => (await only(name)).locator(`[data-look-chip="${chip}"]`).click();
/** Types an exact px value; a value with several units gets px first. */
async function type(name: string, value: number) {
  const unit = (await only(name)).locator("select").filter({ has: ui.page.locator("option", { hasText: /^px$/ }) });
  if (await unit.count()) await unit.first().selectOption({ label: "px" });
  const box = (await only(name)).locator('input[type="number"]').first();
  await box.fill(String(value));
  await box.press("Tab");
}
const shown = async (name: string) => (await only(name)).locator('input[type="number"]').first().inputValue();
async function save(role: string): Promise<Record<string, unknown>> {
  await panel().locator("[data-look-save]").click();
  await expect.poll(() => panel().locator("[data-look-status]").innerText(), { timeout: 5000 }).toBe("Saved.");
  return (await db.request("GET", "/themes/" + theme)).item.looks?.[role] ?? {};
}

describe.each([390, 1280])("the theme at %i", width => {
  it("waits for a size unit and saves the base and Desktop sizes together", async () => {
    await openTheme(width);
    await openElement("answer_text");
    await openGroup("text");
    const row = panel().locator('[data-look-key="text.size"]');
    const unit = row.locator('select[aria-label="Unit"]');
    const box = row.locator('input[type="number"]');
    for (const [label, digits] of [["px", "17"], ["rem", "1.25"]] as const) {
      if (label === "rem") await row.locator("[data-look-desktop]").click();
      expect(await unit.inputValue()).toBe("");
      expect(await box.count()).toBe(0);
      await unit.selectOption({ label });
      await box.fill(digits);
      await box.press("Tab");
    }
    expect(await save("answer_text")).toMatchObject({ "text.size": 17, "text.size@desktop": "1.25rem" });
  });

  it.each(Object.keys(THEME))("%s: every name stands once, with its chips first and its field beside them", async role => {
    await openTheme(width);
    await openElement(role);
    const got: Record<string, unknown> = {}, want: Record<string, unknown> = {}, twice: string[] = [];
    for (const group of ["box", "text", "size", "place"]) {
      await openGroup(group);
      const names = await rows().evaluateAll(list => list.flatMap(row => row.querySelector("span")?.textContent?.trim() || []));
      twice.push(...new Set(names.filter((name, i) => names.indexOf(name) !== i)));
      for (const [, name, rule] of THEME[role]!.filter(([g]) => g === group)) {
        const found = await drawn(name);
        got[name] = rule === "one with a field" ? found.map(row => row.field) : found;
        want[name] = rule === "one with a field" ? [true] : rule;
      }
    }
    expect({ "names that stand twice": twice, ...got }).toEqual({ "names that stand twice": [], ...want });
  });

  it("keeps the exact fields of a name whose chips differ between parts", async () => {
    await openTheme(width);
    await openElement("answer_card");
    await openGroup("box");
    for (const key of ["box.border.colour", "box.border.style"]) expect(await panel().locator(`[data-look-key="${key}"]`).isVisible(), key).toBe(true);
  });

  it("Corners: chips and field are one stored value", async () => {
    await openTheme(width);
    await openElement("answer_card");
    await openGroup("box");
    const row = await only("Corners"), chip = (await row.locator("[data-look-chip]").first().boundingBox())!, box = (await row.locator('input[type="number"]').first().boundingBox())!;
    expect(chip.y < box.y + box.height && (chip.y < box.y - 4 || chip.x < box.x), "the chips come before the field").toBe(true);
    await pick("Corners", "Rounded");
    await expect.poll(async () => [await picked("Corners"), await shown("Corners")]).toEqual([["Rounded"], "8"]);
    await type("Corners", 17);
    await expect.poll(() => picked("Corners")).toEqual([]);
    expect(await save("answer_card")).toEqual({ "box.corners.all": 17 });
    await expect.poll(async () => [await picked("Corners"), await shown("Corners")], { message: "after the save" }).toEqual([[], "17"]);
  });

  it("Corners: a typed value that a chip means picks it, and Reset clears both", async () => {
    await openTheme(width);
    await openElement("answer_card");
    await openGroup("box");
    await type("Corners", 20);
    await expect.poll(() => picked("Corners")).toEqual(["Pill"]);
    await (await only("Corners")).getByRole("button", { name: "Reset", exact: true }).click();
    await expect.poll(async () => [await picked("Corners"), await shown("Corners")]).toEqual([[], ""]);
    await type("Corners", 8);
    expect(await save("answer_card")).toEqual({ "box.corners.all": 8 });
    await (await only("Corners")).getByRole("button", { name: "Reset", exact: true }).click();
    expect(await save("answer_card"), "nothing stays stored after Reset").toEqual({});
  });

  // One row under the chips' name (5): the second chip, then a value no chip means, then a value a chip means.
  it.each([["headline", "text", "Size", "Large", 32, 37, "text.size"], ["sub_line", "text", "Size", "Medium", 16, 37, "text.size"],
    ["answer_list", "place", "Answers per row", "2", 2, null, "place.columns"]] as const)("%s: %s, %s is one stored value for its chips and its field", async (role, group, name, chip, means, other, key) => {
    const reopen = async () => { await openTheme(width); await openElement(role); await openGroup(group); };
    await reopen();
    await pick(name, chip);
    await expect.poll(async () => [await picked(name), await shown(name)]).toEqual([[chip], String(means)]);
    expect((await save(role))[key]).toBe(means);
    if (other !== null) {
      await type(name, other);
      expect((await save(role))[key]).toBe(other);
      await reopen();
      await expect.poll(async () => [await picked(name), await shown(name)], { message: "no chip means it, also after a reload" }).toEqual([[], String(other)]);
    }
    await type(name, means);
    await expect.poll(() => picked(name)).toEqual([chip]);
  });

  // The theme's chips store a step of the corner scale, not a number of pixels: the exact field may not show a number then.
  it("Corners of the button: the theme's chip stays picked after a reload and shows no number", async () => {
    await openTheme(width);
    await openElement("button");
    await openGroup("box");
    await pick("Corners", "Medium");
    expect(await save("button")).toEqual({ "box.corners.all": "md" });
    await openTheme(width);
    await openElement("button");
    await openGroup("box");
    await expect.poll(() => picked("Corners")).toEqual(["Medium"]);
    expect(await (await only("Corners")).locator('input[type="number"]').evaluateAll(list => list.map(el => (el as any).value).filter(Boolean))).toEqual([]);
  });

  it("Alignment moves the button, Line up inside lines up what is in it", async () => {
    await openTheme(width);
    await openElement("button");
    await openGroup("place");
    await pick("Alignment", "Left");
    expect(await save("button")).toEqual({ "place.left": 0, "place.right": "auto" });
    await openGroup("place");
    await (await only("Line up inside")).locator("select").first().selectOption({ index: 1 });
    const both = await save("button");
    expect(both).toMatchObject({ "place.left": 0, "place.right": "auto" });
    expect(both["place.align"]).toBeTruthy();
    await openGroup("place");
    await expect.poll(() => picked("Alignment")).toEqual(["Left"]);
  });

  /** The chip and the exact value of one property: the one saved last is the only one stored and shown, also after a reload. */
  async function replaceEachOther(role: string, name: string, exact: string, chip: string, value: number, byChip: object, byField: object) {
    const reopen = async () => { await openTheme(width); await openElement(role); await openGroup("size"); };
    const keys = Object.keys({ ...byChip, ...byField });
    /** What is stored for the two; S0 on P01's height rule: a minimum height of 0 may stay beside an exact height. */
    const saved = async () => Object.fromEntries(Object.entries(await save(role)).filter(([key, v]) => keys.includes(key) && !(key === "size.min_height" && v === 0)));
    await reopen();
    await pick(name, chip);
    expect(await saved()).toEqual(byChip);
    await reopen();
    await type(exact, value);
    expect(await saved(), "the exact value alone is stored").toEqual(byField);
    await reopen();
    await expect.poll(async () => [await picked(name), await shown(exact)], { message: "no chip means the exact value" }).toEqual([[], String(value)]);
    await pick(name, chip);
    expect(await saved(), "the chip alone is stored").toEqual(byChip);
    await reopen();
    await expect.poll(() => picked(name)).toEqual([chip]);
  }
  // Needs P01's part as well (P01 M2): the pair size.height / size.min_height, and a theme that accepts a cleared button size.
  it("Height of the button: chip and exact value in one row replace each other", () =>
    replaceEachOther("button", "Height", "Height", "Medium", 57, { "size.min_height": 52 }, { "size.height": "57px" }));
  // Needs P01's pair size.max_width / size.width as well (P07 M3 and P01 M3).
  it("Width of the info card: the chips and Exact width replace each other", () =>
    replaceEachOther("info_card", "Width", "Exact width", "Medium", 300, { "size.max_width": 420 }, { "size.width": "300px" }));
});

/** Opens the look of the first part of a section with these parts before its question. */
async function openPart(width: number, parts: object[]) {
  await markNewerEngine(db.db, db.quote.funnels[0].public_id);
  await db.request("PATCH", db.routes.section!, { answer_maps: [], content_json: { components: [...parts, choice] } });
  await db.request("PUT", "/variants/" + db.variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: db.section.id }] }] });
  await ui.page.setViewportSize({ width, height: 900 });
  await ui.visit(db.routes.section + "/edit");
  await ui.page.locator('[data-outline-row="part"]').filter({ visible: true }).first().click({ timeout: 10000 });
  await ui.page.locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().click({ timeout: 10000 });
  host = '[data-insp-entry]:visible [data-insp-tab="Style"]';
  await panel().locator("[data-here-role]:enabled").waitFor({ state: "attached", timeout: 10000 });
}

async function openStyle(role: string) {
  await chooseElement(panel(), role);
  const titles = panel().locator("details[data-part-fold]:not([open]) > summary:visible");
  while (await titles.count()) await titles.first().click();
  return panel().locator("[data-look-key]:visible, [data-look-preset]:visible");
}

describe.each([390, 1280])("a picked part in the Studio at %i", width => {
  it.each(["ButtonAnswerGroup", "ContinueButton", "CardPanel", "ImageBlock"])("%s: no name stands twice in a group, for any of its elements", async type => {
    await openPart(width, type === "ButtonAnswerGroup" ? [] : [{ ...structuredClone(componentSeedTemplates()[type]!), type, question_id: "picked" }]);
    const elements = panel().locator("[data-here-role]"), twice: string[] = [];
    const roles = await elements.locator("option").evaluateAll(list => list.map(o => (o as any).value));
    expect(roles.length).toBeGreaterThan(0);
    for (const role of roles) {
      const settings = await openStyle(role);
      // Box, Text, Size and Place now share the Style tab and its named folds.
      const names = await settings.locator(":scope > [data-part-caption]:visible").evaluateAll(list => list.map((label: any) => {
        const group = label.closest("details")?.querySelector("summary")?.textContent || "Style";
        return group + " / " + label.textContent.trim();
      }));
      expect(names.length, role).toBeGreaterThan(0);
      twice.push(...[...new Set(names.filter((name, i) => names.indexOf(name) !== i))].map(name => `${role} ${name}`));
    }
    expect(twice).toEqual([]);
  });

  // Two parts share the group box and name its gap differently: each shows its own chips under its own name (the theme's one row is in THEME).
  const gap = both("Extra small", "Small", "Medium", "Large", "Extra large"), QUESTIONS = "Space between questions", BOXES = "Space between boxes";
  it.each([["the question group", "QuestionGrid", "part-question-group", QUESTIONS], ["the contact form", CONTACT, "part-contact", BOXES]])(
    "%s has one row for its gap, under its own name", async (_what, key, entry, name) => {
      await openPart(width, [{ ...sample(key, entry), question_id: "picked" }]);
      const settings = await openStyle("group_box");
      const got: Record<string, Row[]> = {};
      for (const each of [QUESTIONS, BOXES, "Space between items"]) {
        const matches = settings.filter({ has: ui.page.locator("[data-part-caption]:visible", { hasText: new RegExp(`^${each}$`) }) });
        got[each] = [];
        for (const match of await matches.all()) {
          const choices = match.locator("[data-look-chip]:visible, select[data-insp-list]:visible option:not([value=''])");
          // An unset exact gap exposes its unit first. Pick px to check the number box itself.
          const exact = match.locator("[data-look-input]");
          const number = exact.locator("input[type=number]:visible");
          if (!await number.count()) {
            const px = exact.getByRole("button", { name: "px", exact: true });
            if (await px.isVisible()) await px.click();
            else await exact.getByLabel("Unit").selectOption({ label: "px" });
          }
          got[each].push({
            chips: (await choices.allTextContents()).map(text => text.trim()),
            field: await number.isVisible(),
          });
        }
      }
      expect(got).toEqual({ [QUESTIONS]: none, [BOXES]: none, "Space between items": none, [name]: gap });
    });
});
