// S0, 24 December, "the editor draws otherwise than the page", point 9: a field with a width of its own, 384 px, ran out of the phone in the
// editor. Expected values: the visitor's page of the same stored section, nothing typed here. (Without a country picker
// the page itself lets the field run past a 390 px screen; the editor has to show the same, not better.)
// Measured twice: with the drawing as wide as the visitor's screen, and as the editor shows it (point 1 is about that width).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const COUNTRY = { dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } };
const field = (type: string, id: string, more: Obj): Obj => ({ type, question_id: id, internal_field: id + "_value", required: false, answer_type: "string", props: {}, ...more });
const OLD = { design_overrides: { size: { width: { custom_px: 384 } } } }, LOOK = { look: { input: { "size.width": "384px" } } };
const FIELDS: Record<string, Obj> = {
  "a phone field": field("PhoneInputQuestion", "q_phone", OLD), "a phone field, width as a look": field("PhoneInputQuestion", "q_phone_look", LOOK),
  "a phone field with a country picker": field("PhoneInputQuestion", "q_country", { props: COUNTRY, ...OLD }),
  "a phone field with a country picker, width as a look": field("PhoneInputQuestion", "q_country_look", { props: COUNTRY, ...LOOK }),
  "an email field": field("EmailInputQuestion", "q_email", OLD),
};
const read = (id: string) => {
  const d = (globalThis as any).document, shown = (e: any) => e.getClientRects().length > 0;
  const part = ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).find(shown), input = part && (part.matches("input") ? part : [...part.querySelectorAll("input")].find(shown)) as any;
  if (!input) return null;
  const r = input.getBoundingClientRect();
  return { width: Math.round(r.width), out: Math.max(0, Math.round(r.right - d.documentElement.clientWidth)) };
};

describe("a field 384 px wide", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  describe.each(Object.entries(FIELDS))("%s", (_name, part) => {
    beforeAll(async () => { await both.show([part, next()]); });
    for (const width of WIDTHS) for (const [where, asShown] of [["canvas", false], ["canvas", true], ["preview", false]] as const) {
      it(`${where}${asShown ? " in the editor's own width" : ""}, ${width}: as on the page`, async () => {
        const page = await both.measure("page", width, read, part.question_id as string), editor = await both.measure(where, width, read, part.question_id as string, asShown);
        console.log("B3 field", part.question_id, where, asShown ? "own width" : "page width", width, JSON.stringify({ page, editor }));
        expect.soft(Math.abs(editor.width - page.width), `width: page ${page.width}, editor ${editor.width}`).toBeLessThanOrEqual(2);
        expect.soft(Math.abs(editor.out - page.out), `past the screen's edge: page ${page.out}, editor ${editor.out}`).toBeLessThanOrEqual(2);
      }, 120_000);
    }
  });
});
