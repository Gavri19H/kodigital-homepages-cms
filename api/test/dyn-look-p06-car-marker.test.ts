// P06 (TA-1), S0's rule in REQUESTS line 2372: a Car question shown as buttons keeps every look setting that fits it.
// A funnel's shared Car look can hold a text colour, which only the dropdown has; the buttons must leave out that one
// setting and still draw the picked marker, the icon colour and the hidden small line. The check on save still names
// the setting that does not fit, and only that one.
// The shared look is stored as "Use for whole funnel" stores it (quote area "part_looks"), written straight into the
// test database, because the route refuses a text colour until P05's 67761ce9 is in. Drawn by the real renderers; the
// answer is picked with a real click. The visitor page only: this harness's Play, canvas and Preview pages do not draw a
// funnel's shared part look (without a text colour either), so those three are NOT MEASURED here.
// Planted breaks: state/P06/breaks/car-marker-{reader,save}.patch.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WIDTHS, close, dressed, goTo, html, opened, type Look, type Obj, type Place, type Width } from "./helpers/p06-element";
import { call } from "./helpers/dyn-look-editor-save";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import type { Check7Harness } from "./helpers/dyn-look-check7-pages";
// Runs in the page; the tests' type check has no browser types.
declare const getComputedStyle: (el: unknown, pseudo?: string) => { content: string; backgroundColor: string; boxShadow: string; color: string; display: string };

const TIMEOUT = 300_000, NAME = "car-buttons", PATH = "props.dyn.field_appearance.";
const BUTTONS: Obj = { type: "ButtonAnswerGroup", question_id: "q_car_buttons", internal_field: "car_buttons", answer_type: "enum",
  choices: [{ label: "Option 1", value: "option_1", analytics_id: "option_1" }, { label: "Option 2", value: "option_2", analytics_id: "option_2" }],
  props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448, 474] } };
const CARS: Obj = {
  "vehicles/live.json": { snapshot: "2026-10-05" },
  "vehicles/2026-10-05/makes.json": { snapshot: "2026-10-05", makes: [
    { make_id: 460, name: "Ford", slug: "ford" }, { make_id: 474, name: "Honda", slug: "honda" }, { make_id: 448, name: "Toyota", slug: "toyota" }] },
};
let h: Check7Harness;
beforeAll(async () => {
  h = await dressed({}, {}, [{ name: NAME, mode: "page", components: [BUTTONS] }]);
  resetVehicleStoreMemo();
  h.env.MEDIA = { get: async (key: string) => key in CARS ? { text: async () => JSON.stringify(CARS[key]), httpEtag: '"t"' } : null } as unknown as typeof h.env.MEDIA;
}, TIMEOUT);
afterAll(close, TIMEOUT);

/** The first car button, picked, drawn with the funnel's shared Car look. */
async function picked(place: Place, width: Width, look: Readonly<Record<string, Look>>): Promise<Record<string, string>> {
  const stage = h.everyPart!, quote = stage.funnel.quote_id;
  h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='part_looks'").run(quote);
  h.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'part_looks', ?)").run(quote,
    JSON.stringify({ "part-car": Object.fromEntries(Object.entries(look).map(([key, value]) => [PATH + key, value])) }));
  const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=?").get(quote);
  const popups = stage.input.popups;
  stage.input = await h.today.resolve(h.env.DB, site, stage.funnel, stage.variant);
  if (popups) stage.input.popups = popups;
  const page = await opened(await html(h, place, NAME), width);
  try {
    const own = `[data-lg-section-id="${String(stage.sections.find(s => s.section_name === NAME)!.public_id)}"] `;
    await goTo(page, own.trim());
    const button = page.locator(`${own}[data-lg-vehicle] button[data-lg-choice]`).filter({ visible: true }).first();
    if (!await button.count()) throw new Error(`NOT DRAWN (not a red): the car buttons in ${place} at ${width}`);
    await button.click();
    await button.and(page.locator(":is(.lg-selected,[data-selected='true'],[aria-checked='true'])")).waitFor({ state: "attached", timeout: 3000 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    return await button.evaluate(el => {
      const own = getComputedStyle(el), label = getComputedStyle(el.querySelector(".lg-answer-label") ?? el);
      return { tick: getComputedStyle(el, "::after").content, fill: own.backgroundColor, ring: own.boxShadow,
        icon: getComputedStyle(el, "::before").backgroundColor, text: label.color };
    });
  } finally { await page.close(); }
}

const PLACES: readonly Place[] = ["page"];
describe("a Car question shown as buttons under the funnel's shared look", () => {
  for (const place of PLACES) for (const width of WIDTHS) {
    it(`the tick stays beside a text colour ${place} ${width}`, async () => {
      const none = await picked(place, width, { subtitles: true });
      expect(none.tick, "no tick without a marker").not.toContain("✓");
      const alone = await picked(place, width, { marker: "tick" });
      expect(alone.tick, "the tick alone is drawn").toContain("✓");
      const both = await picked(place, width, { marker: "tick", text_colour: "error" });
      expect(both.tick, "the tick beside a text colour").toContain("✓");
      // The text colour is the one setting that does not fit buttons: it is left out, not drawn.
      expect(both.text).toBe(alone.text);
    }, TIMEOUT);
    for (const [name, look, seen] of [
      ["outline marker", { marker: "outline" }, "ring"], ["filled marker", { marker: "filled" }, "fill"], ["icon colour", { icon_colour: "error" }, "icon"],
    ] as [string, Record<string, Look>, string][]) {
      it(`the ${name} stays beside a text colour ${place} ${width}`, async () => {
        const none = await picked(place, width, { subtitles: true }), alone = await picked(place, width, look);
        expect(alone[seen], `the ${name} alone is drawn`).not.toBe(none[seen]);
        expect((await picked(place, width, { ...look, text_colour: "error" }))[seen], `the ${name} beside a text colour`).toBe(alone[seen]);
      }, TIMEOUT);
    }
  }
});

describe("the check on save", () => {
  const save = async (look: Obj) => {
    const section = h.everyPart!.sections.find(s => s.section_name === NAME)!;
    const components = [{ ...BUTTONS, props: { ...(BUTTONS.props as Obj), dyn: { field_appearance: look } } }];
    return call(h, "PATCH", `/sections/${String(section.id)}`, { content_json: JSON.stringify({ components }) });
  };
  it("names the text colour, and only it, on a Car question shown as buttons", async () => {
    const res = await save({ marker: "tick", text_colour: "error" });
    expect(res.status, res.text.slice(0, 300)).toBe(400);
    expect(res.text).toContain("field_appearance.text_colour");
    expect(res.text).not.toContain("field_appearance.marker");
  }, TIMEOUT);
  it("takes the marker alone", async () => {
    const res = await save({ marker: "tick" });
    expect(res.status, res.text.slice(0, 300)).toBe(200);
  }, TIMEOUT);
});
