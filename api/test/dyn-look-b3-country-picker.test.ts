// S0, 24 December: a phone field with a country picker. The picker and the field together are as wide as the Width a person chose, wherever that
// is stored (on the field itself or as a look), and never wider than the place; only a plain field with the older stored width may be, as live. The visitor's page lost the width when it was a look.
// Page, canvas, Preview and the drawing of another screen show the same number. With no width the pair fills the place, as today.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, WIDTHS, type Both, type Obj, type Where } from "./helpers/dyn-look-editor-page";

const COUNTRY = { dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } };
const STORED: Record<string, (px: number) => Obj> = {
  field: px => ({ design_overrides: { size: { width: { custom_px: px } } } }),
  look: px => ({ look: { input: { "size.width": px + "px" } } }),
};
const phone = (id: string, picker: boolean, more: Obj = {}): Obj => ({ type: "PhoneInputQuestion", question_id: id, internal_field: id + "_value", required: false, answer_type: "string", props: picker ? COUNTRY : {}, ...more });
const CASES = [300, 384, 480].flatMap(px => Object.keys(STORED).flatMap(stored => [true, false].map(picker => ({ id: `q_${px}_${stored}_${picker ? "picker" : "plain"}`, px, stored, picker }))));
const IDS = [...CASES.map(c => c.id), "q_none_picker", "q_none_plain"];
/** The field, and the box it shares with the picker. */
const read = (ids: string[]) => {
  const d = (globalThis as any).document, seen: Record<string, { box: number; field: number }> = {};
  for (const id of ids) {
    const parts = [...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)].filter((e: any) => e.getClientRects().length) as any[];
    const input = parts.flatMap(p => p.matches("input") ? [p] : [...p.querySelectorAll("input")]).find(e => e.getClientRects().length);
    if (!input) return null;
    const wide = (e: any) => Math.round(e.getBoundingClientRect().width);
    seen[id] = { box: wide(input.closest(".l1-phone-country") ?? input), field: wide(input) };
  }
  return seen;
};

describe("a phone field with a country picker", () => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    await both.show([...CASES.map(c => phone(c.id, c.picker, STORED[c.stored]!(c.px))), phone("q_none_picker", true), phone("q_none_plain", false), next()]);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });
  it.each(WIDTHS)("the page: picker and field together are as wide as chosen, never past the place, %s", async width => {
    const page = await both.measure("page", width, read, IDS), place = page.q_none_plain!.box;
    console.log("B3 country page", width, JSON.stringify(page));
    expect(page.q_none_picker!.field, "the picker is there, or this case says nothing").toBeLessThan(page.q_none_picker!.box);
    expect.soft(Math.abs(page.q_none_picker!.box - place), "no width: the whole place").toBeLessThanOrEqual(1);
    for (const { id, px, stored, picker } of CASES) {
      // S0, row 3861 (5): a plain field with the older stored width stays as live, past the place too. Release 1 (adc461aa), measured 24 December
      // 13:44 with this file: 300, 384 and 480 at 390 and at 1280.
      const wanted = stored === "field" && !picker ? px : Math.min(px, place);
      expect.soft(Math.abs(page[id]!.box - wanted), `${id}: ${page[id]!.box}, wanted ${wanted}`).toBeLessThanOrEqual(1);
    }
  }, 120_000);
  for (const width of WIDTHS) it.each(["canvas", "preview", "other screen"] as readonly Where[])(`%s, ${width}: the field is as wide as on the page`, async where => {
    const page = await both.measure("page", width, read, IDS), editor = await both.measure(where, width, read, IDS);
    console.log("B3 country", where, width, JSON.stringify(editor));
    for (const id of IDS) expect.soft(Math.abs(editor[id]!.field - page[id]!.field), `${id}: page ${page[id]!.field}, ${where} ${editor[id]!.field}`).toBeLessThanOrEqual(2);
  }, 120_000);
});
