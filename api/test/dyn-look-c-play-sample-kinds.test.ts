// R8-009, every kind of question: Play with sample answers shows the sample in the question's own box, stores it under the name the
// question stores it under, lets the person go on past "required", and nothing opens or moves by itself. A sample the question would
// refuse is dropped. Expected values: what a person's own answer leaves behind (runtime engine.ts handleInputEvent, answers.ts fieldsOf).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { L1_AREA } from "../src/public/leadgen/dynamic/l1/area";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const choices = [{ label: "First", value: "first", analytics_id: "first" }, { label: "Second", value: "second", analytics_id: "second" }, { label: "Third", value: "third", analytics_id: "third" }];
const cards = choices.map(choice => ({ ...choice, icon: "★" }));
const q = (type: string, id: string, more: Obj = {}, props: Obj = {}): Obj => ({ type, question_id: id, internal_field: id + "_a", required: true, props: { label: "Question " + id, ...props }, ...more });
type Kind = { part: Obj; samples: Obj; stored: Obj; boxes?: Obj; picked?: string[]; bad: Obj };
const KINDS: Record<string, Kind> = {
  "answer buttons": { part: q("ButtonAnswerGroup", "btn", { choices, answer_type: "enum" }), samples: { btn_a: "second" }, stored: { btn_a: "second" }, picked: ["Second"], bad: { btn_a: "gone" } },
  "cards": { part: q("IconCardAnswerGrid", "crd", { choices: cards, answer_type: "enum" }), samples: { crd_a: "third" }, stored: { crd_a: "third" }, picked: ["Third"], bad: { crd_a: "gone" } },
  "multi-select": { part: q("MultiChoiceCardGroup", "mul", { choices: cards, answer_type: "array" }), samples: { mul_a: "second" }, stored: { mul_a: ["second"] }, picked: ["Second"], bad: { mul_a: "gone" } },
  "yes / no": { part: q("TwoButtonYesNo", "yes", { answer_type: "boolean" }, { yesLabel: "Yes", noLabel: "No" }), samples: { yes_a: "false" }, stored: { yes_a: "false" }, picked: ["No"], bad: { yes_a: "an old text" } },
  "drop-down": { part: q("DropdownQuestion", "drp", { choices, answer_type: "enum" }), samples: { drp_a: "second" }, stored: { drp_a: "second" }, boxes: { drp_a: "second" }, bad: { drp_a: "gone" } },
  "date": { part: q("DateQuestion", "dat", { answer_type: "string" }, { min: "2020-01-01", max: "2030-12-31" }), samples: { dat_a: "2027-03-04" }, stored: { dat_a: "2027-03-04" }, boxes: { dat_a: "2027-03-04" }, bad: { dat_a: "soon" } },
  "address, one box": { part: q("AddressAutocompleteQuestion", "one", {}, { fields: [{ field: "full_address" }] }), samples: { one_a: "1 Main St" }, stored: { one_a: "1 Main St" }, boxes: { one_a: "1 Main St" }, bad: {} },
  "address, several boxes": { part: q("AddressAutocompleteQuestion", "adr", {}, { fields: [{ field: "street" }, { field: "city" }] }), samples: { adr_a_street: "1 Main St", adr_a_city: "Springfield" },
    stored: { adr_a_street: "1 Main St", adr_a_city: "Springfield" }, boxes: { adr_a_street: "1 Main St", adr_a_city: "Springfield" }, bad: {} },
  "phone": { part: q("PhoneInputQuestion", "tel", { answer_type: "string" }), samples: { tel_a: "(415) 555-0134" }, stored: { tel_a: "4155550134" }, boxes: { tel_a: "4155550134" }, bad: { tel_a: "call me" } },
  "email": { part: q("EmailInputQuestion", "eml", { answer_type: "string" }), samples: { eml_a: "a@example.com" }, stored: { eml_a: "a@example.com" }, boxes: { eml_a: "a@example.com" }, bad: { eml_a: "nobody" } },
  "ZIP": { part: q("ZIPInputQuestion", "zip", { answer_type: "string" }), samples: { zip_a: "90210" }, stored: { zip_a: "90210" }, boxes: { zip_a: "90210" }, bad: { zip_a: "9021" } },
  "free text": { part: q("FreeTextQuestion", "txt", { answer_type: "string" }), samples: { txt_a: "Some words" }, stored: { txt_a: "Some words" }, boxes: { txt_a: "Some words" }, bad: {} },
  "number": { part: q("NumberInputQuestion", "num", { answer_type: "number" }, { min: 1, max: 90 }), samples: { num_a: 44 }, stored: { num_a: "44" }, boxes: { num_a: "44" }, bad: { num_a: "an old text" } },
  "amount": { part: q("CurrencyInputQuestion", "amt", { answer_type: "currency" }), samples: { amt_a: 1200 }, stored: { amt_a: "1200" }, boxes: { amt_a: "1200" }, bad: { amt_a: "a lot" } },
  "number with units": { part: q("NumberInputQuestion", "unt", { answer_type: "number" }, { min: 30, max: 250, dyn: { units: { pair: "kg_lbs", start: "a" } } }), samples: { unt_a: 80 }, stored: { unt_a: "80" }, boxes: { unt_a: "80" }, bad: { unt_a: "heavy" } },
  "slider": { part: q("NumberRangeQuestion", "sld", { answer_type: "number" }, { min: 0, max: 100, step: 5 }), samples: { sld_a: 35 }, stored: { sld_a: "35" }, boxes: { sld_a: "35" }, bad: { sld_a: 900 } },
  "slider from - to": { part: q("NumberRangeQuestion", "frm", {}, { slider_type: "from_to", min: 0, max: 100, step: 5 }), samples: { frm_a_min: 20, frm_a_max: 70 }, stored: { frm_a_min: "20", frm_a_max: "70" }, boxes: { frm_a_min: "20", frm_a_max: "70" }, bad: { frm_a_min: 900, frm_a_max: 901 } },
  "slider with two handles": { part: q("NumberRangeQuestion", "two", {}, { slider_type: "dual_range", min: 0, max: 100, step: 5 }), samples: { two_a_min: 25, two_a_max: 60 }, stored: { two_a_min: "25", two_a_max: "60" }, boxes: { two_a_min: "25", two_a_max: "60" }, bad: { two_a_min: "x", two_a_max: "y" } },
  // Left empty on purpose.
  "name, two boxes": { part: { ...q("NameFieldsGroup", "nam"), internal_field: undefined, required: false, props: { fields: ["nam_first", "nam_last"] } }, samples: { nam_first: "Alex", nam_last: "Doe" }, stored: {}, boxes: { nam_first: "", nam_last: "" }, bad: {} },
  "car": { part: q("DropdownQuestion", "car", { required: false, choices, answer_type: "enum" }, { choice_source: "vehicle", vehicle_asks: "make" }), samples: { car_a: "1" }, stored: {}, boxes: { car_a: "" }, bad: {} },
};
/** What the open screen shows, what the visit holds, and whether something has opened or come up. */
const read = () => {
  const w = globalThis as any, d = w.document, seen = (e: any) => e.getClientRects().length > 0, screen = [...d.querySelectorAll("[data-lg-section]")].find((e: any) => !e.hidden && seen(e)) as any;
  if (!screen || !w.__LG_ENGINE__ || !d.querySelector('#lg-funnel-root[data-lg-ready="1"]')) return null;
  const boxes: Record<string, string> = {}, picked: string[] = [];
  for (const box of screen.querySelectorAll("[data-lg-input]")) {
    const host = box.closest("[data-lg-question]"), slot = box.getAttribute("data-name-field");
    boxes[box.closest("[data-lg-field]")?.getAttribute("data-lg-field") ?? (slot ? "nam_" + slot : host.getAttribute("data-lg-question") + "_a")] = box.value;
  }
  for (const choice of screen.querySelectorAll('[data-lg-choice][aria-checked="true"]:not(option)')) picked.push(choice.innerText.replace(/[★✓]/g, "").trim());
  return { screen: screen.getAttribute("data-lg-section-id"), boxes, picked, answers: w.__LG_ENGINE__.getAnswers(),
    open: [...d.querySelectorAll('[data-lg-dyn-popup-open],[role="dialog"],[data-l2-toast]')].filter((e: any) => e.checkVisibility()).length };
};
type Seen = NonNullable<ReturnType<typeof read>>;
const same = (value: unknown) => JSON.stringify(Array.isArray(value) ? value.map(String) : String(value));

describe("Play with sample answers, every kind of question", () => {
  let both: Both;
  const samples = (rows: Obj) => {
    both.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = 61 AND area = ?").run(L1_AREA);
    both.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, ?, ?)").run(L1_AREA, JSON.stringify({ v: 1, calcs: [], timers: [], samples: Object.fromEntries(Object.entries(rows).map(([name, value]) => ["answer:" + name, value])) }));
  };
  const screen = async (id: string, components: Obj[]) => {
    const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: { components } });
    expect(res.status, JSON.stringify(res.json).slice(0, 600)).toBe(200);
  };
  /** The played page itself, inside Play's own frame. */
  const played = async () => (await (await (await both.editor.waitForSelector(".studio-play-surface iframe")).contentFrame())!.waitForSelector("iframe[srcdoc]")).contentFrame();
  beforeAll(async () => {
    both = await startBoth();
    // A pop-up opens "after an answer", any answer: only a person's own answer may open it.
    const made = await call(both.db, "POST", "/api/admin/leadgen/sections", { section_name: "Pop-up", activity: "quote_funnel", vertical: "life", headline_text: "Pop-up", status: "active", display_mode: "popup", content_json: { components: [text("q_pop", "Pop-up words")] } });
    expect(made.status, JSON.stringify(made.json)).toBeLessThan(300);
    both.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, 'popups', ?)").run(JSON.stringify({ rules: [{ id: "any_answer", popup: made.json.public_id, trigger: { kind: "after_answer" }, where: [], once: true }] }));
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  describe.each(Object.entries(KINDS))("%s", (name, kind) => {
    const check = (seen: Seen, where: string) => {
      console.log("C kinds", name, where, JSON.stringify(seen));
      for (const [box, value] of Object.entries(kind.boxes ?? {})) expect.soft(seen.boxes[box], `${where}: the box ${box} shows it`).toBe(value);
      expect.soft(seen.picked, `${where}: what is picked`).toEqual(kind.picked ?? []);
      const stored = Object.fromEntries(Object.entries(seen.answers as Obj).map(([field, value]) => [field, same(value)]));
      expect.soft(stored, `${where}: stored, and nothing beside it`).toEqual(Object.fromEntries(Object.entries(kind.stored).map(([field, value]) => [field, same(value)])));
      expect.soft(seen.open, `${where}: nothing opens or comes up`).toBe(0);
    };
    it("the first screen: shown, stored, and Continue goes on", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), kind.part, next()]);
      await screen(SEC.b, [text("q_second", "Second screen"), next("q_on")]);
      samples(kind.samples);
      const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen, frame = (await played())!;
      expect(seen.screen).toBe(SEC.a);
      check(seen, "first screen");
      await frame.locator('[data-question-id="q_next"]:visible').click();
      await frame.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
    }, 120_000);
    it("a later screen: the same after Continue", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), next()]);
      await screen(SEC.b, [text("q_second", "Second screen"), kind.part, next("q_on")]);
      samples(kind.samples);
      expect((await both.measure("play", 1280, read, undefined, false, SEC.a) as Seen).answers).toEqual({});
      const frame = (await played())!;
      await frame.locator('[data-question-id="q_next"]:visible').click();
      await frame.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
      await expect.poll(async () => (await frame.evaluate(read))?.screen).toBe(SEC.b);
      check((await frame.evaluate(read)) as Seen, "later screen");
    }, 120_000);
    if (Object.keys(kind.bad).length) it("a sample that no longer fits is dropped", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), kind.part, next()]);
      samples(kind.bad);
      const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen;
      console.log("C kinds", name, "misfit", JSON.stringify(seen));
      expect.soft(seen.answers).toEqual({});
      expect.soft(seen.picked).toEqual([]);
      expect.soft(seen.open).toBe(0);
    }, 120_000);
  });
  it("a person's own answer opens the pop-up, once: the sample has not used it up", async () => {
    await screen(SEC.a, [text("q_words", "Some words"), KINDS["answer buttons"]!.part, next()]);
    samples({ btn_a: "second" });
    const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen, frame = (await played())!;
    expect([seen.picked, seen.open]).toEqual([["Second"], 0]);
    await frame.locator('[data-lg-choice="first"]:visible').click();
    await frame.getByText("Pop-up words").waitFor({ timeout: 8_000 });
  }, 120_000);
  it.each(WIDTHS)("Preview stays empty, %s", async width => {
    await screen(SEC.a, [KINDS["number"]!.part, KINDS["answer buttons"]!.part, next()]);
    samples({ num_a: 44, btn_a: "second" });
    const seen = await both.measure("preview", width, read, undefined, false, SEC.a) as Seen;
    expect(seen.boxes.num_a).toBe("");
    expect(seen.picked).toEqual([]);
    expect(seen.answers).toEqual({});
  }, 120_000);
});
