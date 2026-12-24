// S0, 24 December (row 3607): a car list with a Width of its own. The canvas and Preview draw it as wide as set, the page didn't seem to.
// Width as the older field (Small 140 px, Large 280, a dragged 252) and as a look; the list with the real catalogue, and the text box a
// visitor gets when the catalogue can't be read. The page is as wide as set, the editor as the page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { next, startBoth, WIDTHS, type Both, type Obj, type Where } from "./helpers/dyn-look-editor-page";

const SIZES: readonly (readonly [string, number, Obj])[] = [
  ["Small, older field", 140, { design_overrides: { size: { width: "s" } } }],
  ["Large, older field", 280, { design_overrides: { size: { width: "l" } } }],
  ["dragged to 252, older field", 252, { design_overrides: { size: { width: { custom_px: 252 } } } }],
  ["140 px, look", 140, { look: { input: { "size.width": "140px" } } }],
  ["280 px, look", 280, { look: { input: { "size.width": "280px" } } }],
  ["252 px, look", 252, { look: { input: { "size.width": "252px" } } }],
];
const car = (id: string, more: Obj): Obj => ({ type: "DropdownQuestion", question_id: id, internal_field: id + "_value", required: false, answer_type: "enum", choices: [], props: { choice_source: "vehicle", vehicle_asks: "make" }, ...more });
const IDS = SIZES.map((_, i) => "q_car_" + i), PLACES: readonly Where[] = ["canvas", "preview", "other screen"];
/** The field a visitor uses: the list, or the text box in its place. */
const read = (ids: string[]) => {
  const d = (globalThis as any).document, seen: Record<string, { field: string; options: number; left: number; width: number; root: number }> = {};
  for (const id of ids) {
    const root = ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).find(e => e.getClientRects().length);
    const field = root && ([root, ...root.querySelectorAll("select,input")] as any[]).find(e => e.matches("select,input") && e.getClientRects().length);
    if (!field) return null;
    const r = field.getBoundingClientRect();
    seen[id] = { field: field.tagName, options: field.options?.length ?? 0, left: Math.round(r.left), width: Math.round(r.width), root: Math.round(root.getBoundingClientRect().width) };
  }
  return seen;
};

// The catalogue stays in the reader's memory once read, so the text box comes first.
describe.each([["the text box without a catalogue", false], ["the car list", true]] as const)("%s", (name, cars) => {
  let both: Both;
  beforeAll(async () => { both = await startBoth({ cars }); await both.show([...SIZES.map(([, , more], i) => car(IDS[i]!, more)), next()]); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const width of WIDTHS) {
    it(`the page draws it as wide as set, ${width}`, async () => {
      const page = await both.measure("page", width, read, IDS);
      console.log("B3 car", name, "page", width, JSON.stringify(page));
      SIZES.forEach(([size, px], i) => {
        const is = page[IDS[i]!]!;
        expect(is.field, "the right field is drawn, or this case says nothing").toBe(cars ? "SELECT" : "INPUT");
        if (cars) expect(is.options, "with its two makes").toBeGreaterThanOrEqual(3);
        expect.soft(Math.abs(is.width - px), `${size}: ${is.width}, wanted ${px}`).toBeLessThanOrEqual(1);
      });
    }, 120_000);
    it.each(PLACES)(`%s, ${width}: as on the page`, async place => {
      const page = await both.measure("page", width, read, IDS), editor = await both.measure(place, width, read, IDS);
      console.log("B3 car", name, place, width, JSON.stringify(editor));
      SIZES.forEach(([size], i) => {
        const a = page[IDS[i]!]!, b = editor[IDS[i]!]!;
        expect.soft(b.field, size).toBe(a.field);
        expect.soft(Math.abs(b.width - a.width), `${size}: page ${a.width}, ${place} ${b.width}`).toBeLessThanOrEqual(2);
      });
    }, 120_000);
  }
});

// S0 (row 3776): what separates "the save stores a wrong width" from "the page draws a stored width wrongly".
describe("a car list from an older version, never saved again", () => {
  const OLD = SIZES.filter(([name]) => name.includes("older field")), ids = OLD.map((_, i) => "q_old_" + i);
  let both: Both;
  beforeAll(async () => { both = await startBoth({ cars: true }); await both.stored([...OLD.map(([, , more], i) => car(ids[i]!, more)), next()]); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  it.each(WIDTHS)("the page draws it as wide as set, %i", async width => {
    const page = await both.measure("page", width, read, ids);
    console.log("B3 car never saved page", width, JSON.stringify(page));
    OLD.forEach(([size, px], i) => {
      expect(page[ids[i]!]!.field).toBe("SELECT");
      expect.soft(Math.abs(page[ids[i]!]!.width - px), `${size}: ${page[ids[i]!]!.width}, wanted ${px}`).toBeLessThanOrEqual(1);
    });
  }, 120_000);
});

describe("the text box takes only a dragged width", () => {
  const box = (size: unknown, type = "DropdownQuestion", vehicle: unknown = null, asks = "make") => /<input[^>]*data-lg-vtext[^>]*>/.exec(renderComponent(
    { ...car("q_car", size ? { design_overrides: { size } } : {}), type, props: { choice_source: "vehicle", vehicle_asks: asks, vehicle_make_field: "make", vehicle_year_field: "year" } } as never,
    defaultFunnelDesign, 1, { ctx: { headline_text: "", subheadline_text: null, vehicle }, errorBoundFields: new Set(), answerKeyClaims: new Map() } as never))![0];
  const list = { snapshot: "2026-10-05", makes: [{ make_id: 448, name: "Toyota", slug: "toyota" }], logos: {}, default_featured: [448], sample: null };
  it("a named size, a height alone and a car as buttons keep the box letter for letter", () => {
    const plain = box(undefined);
    expect(plain).not.toContain("style=");
    for (const size of [{ width: "s" }, { width: "m" }, { width: "l" }, { width: "full" }, { height: { custom_px: 60 } }]) expect(box(size), JSON.stringify(size)).toBe(plain);
    expect(box({ width: { custom_px: 252 } }, "ButtonAnswerGroup")).toBe(box(undefined, "ButtonAnswerGroup"));
    expect(box({ width: { custom_px: 252 } })).toContain("width:252px");
  });
  it("the box behind the Year and the Model list has the width too and stays hidden", () => {
    for (const asks of ["year", "model"]) {
      const html = box({ width: { custom_px: 252 } }, "DropdownQuestion", list, asks);
      expect(html).toContain("width:252px"); expect(html).toMatch(/ hidden>$/);
      expect(box(undefined, "DropdownQuestion", list, asks)).not.toContain("style=");
    }
  });
});
