// R8-009, every kind of question: Play with sample answers shows the sample in the question's own box, stores it under the name the
// question stores it under, lets the person go on past "required", and nothing opens or moves by itself. A sample the question would
// refuse is dropped. Expected values: what a person's own answer leaves behind (runtime engine.ts handleInputEvent, answers.ts fieldsOf).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const choices = [{ label: "First", value: "first", analytics_id: "first" }, { label: "Second", value: "second", analytics_id: "second" }, { label: "Third", value: "third", analytics_id: "third" }];
const cards = choices.map(choice => ({ ...choice, icon: "★" }));
const q = (type: string, id: string, more: Obj = {}, props: Obj = {}): Obj => ({ type, question_id: id, internal_field: id + "_a", required: true, props: { label: "Question " + id, ...props }, ...more });
/** `sample`: what the Values screen holds for the question, one value for the whole of it. `stays`: a required box is still empty. */
type Kind = { part: Obj; sample: unknown; stored: Obj; boxes?: Obj; picked?: string[]; bad?: unknown; stays?: true; own?: true };
const KINDS: Record<string, Kind> = {
  "answer buttons": { part: q("ButtonAnswerGroup", "btn", { choices, answer_type: "enum" }), sample: "second", stored: { btn_a: "second" }, picked: ["Second"], bad: "gone" },
  "cards": { part: q("IconCardAnswerGrid", "crd", { choices: cards, answer_type: "enum" }), sample: "third", stored: { crd_a: "third" }, picked: ["Third"], bad: "gone" },
  "multi-select": { part: q("MultiChoiceCardGroup", "mul", { choices: cards, answer_type: "array" }), sample: "second", stored: { mul_a: ["second"] }, picked: ["Second"], bad: "gone" },
  "yes / no": { part: q("TwoButtonYesNo", "yes", { answer_type: "boolean" }, { yesLabel: "Yes", noLabel: "No" }), sample: "false", stored: { yes_a: "false" }, picked: ["No"], bad: "an old text" },
  "drop-down": { part: q("DropdownQuestion", "drp", { choices, answer_type: "enum" }), sample: "second", stored: { drp_a: "second" }, boxes: { drp_a: "second" }, bad: "gone" },
  "date": { part: q("DateQuestion", "dat", { answer_type: "string" }, { min: "2020-01-01", max: "2030-12-31" }), sample: "2027-03-04", stored: { dat_a: "2027-03-04" }, boxes: { dat_a: "2027-03-04" }, bad: "soon" },
  "address, one box": { part: q("AddressAutocompleteQuestion", "one", {}, { fields: [{ field: "full_address" }] }), sample: "1 Main St", stored: { one_a: "1 Main St" }, boxes: { one_a: "1 Main St" } },
  "address, several boxes": { part: q("AddressAutocompleteQuestion", "adr", {}, { fields: [{ field: "street", required: true }, { field: "city", required: true }] }), sample: "1 Main St", stays: true,
    stored: { adr_a_street: "1 Main St" }, boxes: { adr_a_street: "1 Main St", adr_a_city: "" } },
  "phone": { part: q("PhoneInputQuestion", "tel", { answer_type: "string" }), sample: "(415) 555-0134", stored: { tel_a: "4155550134" }, boxes: { tel_a: "4155550134" }, bad: "call me" },
  "email": { part: q("EmailInputQuestion", "eml", { answer_type: "string" }), sample: "a@example.com", stored: { eml_a: "a@example.com" }, boxes: { eml_a: "a@example.com" }, bad: "nobody" },
  "ZIP": { part: q("ZIPInputQuestion", "zip", { answer_type: "string" }), sample: "90210", stored: { zip_a: "90210" }, boxes: { zip_a: "90210" }, bad: "9021" },
  "free text": { part: q("FreeTextQuestion", "txt", { answer_type: "string" }), sample: "Some words", stored: { txt_a: "Some words" }, boxes: { txt_a: "Some words" } },
  "number": { part: q("NumberInputQuestion", "num", { answer_type: "number" }, { min: 1, max: 90 }), sample: 44, stored: { num_a: "44" }, boxes: { num_a: "44" }, bad: "an old text" },
  "amount": { part: q("CurrencyInputQuestion", "amt", { answer_type: "currency" }), sample: 1200, stored: { amt_a: "1200" }, boxes: { amt_a: "1200" }, bad: "a lot" },
  "number with units": { part: q("NumberInputQuestion", "unt", { answer_type: "number" }, { min: 30, max: 250, dyn: { units: { pair: "kg_lbs", start: "a" } } }), sample: 80, stored: { unt_a: "80" }, boxes: { unt_a: "80" }, bad: "heavy" },
  "slider": { part: q("NumberRangeQuestion", "sld", { answer_type: "number" }, { min: 0, max: 100, step: 5 }), sample: 35, stored: { sld_a: "35" }, boxes: { sld_a: "35" }, bad: 900 },
  "slider from - to": { part: q("NumberRangeQuestion", "frm", {}, { slider_type: "from_to", min: 0, max: 100, step: 5 }), sample: 20, stays: true, stored: { frm_a_min: "20" }, boxes: { frm_a_min: "20", frm_a_max: "100" }, bad: 900 },
  "slider with two handles": { part: q("NumberRangeQuestion", "two", {}, { slider_type: "dual_range", min: 0, max: 100, step: 5 }), sample: 25, stays: true, stored: { two_a_min: "25" }, boxes: { two_a_min: "25", two_a_max: "100" }, bad: "x" },
  "number with its own default": { part: q("NumberInputQuestion", "def", { answer_type: "number" }, { min: 1, max: 90, defaultValue: 10 }), sample: 44, own: true, stored: { def_a: "10" }, boxes: { def_a: "10" } },
  // Left empty on purpose.
  "name, two boxes": { part: { ...q("NameFieldsGroup", "nam"), internal_field: undefined, required: false, props: { fields: ["nam_first", "nam_last"] } }, sample: "Alex", stored: {}, boxes: { nam_first: "", nam_last: "" } },
  "car": { part: q("DropdownQuestion", "car", { required: false, choices, answer_type: "enum" }, { choice_source: "vehicle", vehicle_asks: "make" }), sample: "1", stored: {}, boxes: { car_a: "" } },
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
  /** Saves samples as the Values screen does: one value under the name it lists the question by. */
  const samples = async (rows: Record<string, unknown>) => {
    const path = "/api/admin/leadgen/dyn/l1/variables?quote_id=61", now = await call(both.db, "GET", path), listed = now.json.answers as Obj[];
    const named = Object.entries(rows).map(([id, value]) => [listed.find(row => row.label === "Question " + id || row.id === "answer:q_" + id)?.id ?? "answer:q_" + id, value]);
    const res = await call(both.db, "PUT", path, { ...(now.json.settings as Obj), samples: Object.fromEntries(named) });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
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
    both.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, 'popups', ?)").run(JSON.stringify({ rules: [{ id: "any-answer", popup: made.json.public_id, trigger: { kind: "after_answer" }, where: [], once: true }] }));
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  describe.each(Object.entries(KINDS))("%s", (name, kind) => {
    const check = (seen: Seen, where: string) => {
      console.log("C kinds", name, where, JSON.stringify(seen));
      for (const [box, value] of Object.entries(kind.boxes ?? {})) expect.soft(seen.boxes[box], `${where}: the box ${box} shows it`).toBe(value);
      expect.soft(seen.picked, `${where}: what is picked`).toEqual(kind.picked ?? []);
      const stored = Object.fromEntries(Object.entries(seen.answers as Obj).map(([field, value]) => [field, same(value)]));
      expect.soft(stored, `${where}: stored, and nothing beside it`).toEqual(Object.fromEntries(Object.entries(kind.stored).map(([field, value]) => [field, same(value)])));
      // The engine itself announces a question's own default, on the visitor's page too.
      if (!kind.own) expect.soft(seen.open, `${where}: nothing opens or comes up`).toBe(0);
    };
    it("the first screen: shown, stored, and Continue goes on", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), kind.part, next()]);
      await screen(SEC.b, [text("q_second", "Second screen"), next("q_on")]);
      await samples({ [kind.part.question_id]: kind.sample });
      const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen, frame = (await played())!;
      expect(seen.screen).toBe(SEC.a);
      check(seen, "first screen");
      if (kind.own) return; // the pop-up of its default lies over the button, as on the page
      await frame.locator('[data-question-id="q_next"]:visible').click();
      if (kind.stays) {
        // Continue checks the answers in the press itself. The box without a sample is still the person's to fill; then it goes on.
        expect((await frame.evaluate(read))!.screen, "the second box is required and empty").toBe(SEC.a);
        const second = frame.locator("[data-lg-input]:visible").nth(1);
        if (await second.getAttribute("type") === "range") await second.evaluate((el: any) => { el.value = "80"; el.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); });
        else await second.fill("Springfield");
        await both.editor.keyboard.press("Escape"); // the pop-up of this answer, the person's own
        await frame.locator('[data-question-id="q_next"]:visible').click();
      }
      await frame.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
    }, 120_000);
    it("a later screen: the same after Continue", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), next()]);
      await screen(SEC.b, [text("q_second", "Second screen"), kind.part, next("q_on")]);
      await samples({ [kind.part.question_id]: kind.sample });
      expect((await both.measure("play", 1280, read, undefined, false, SEC.a) as Seen).answers).toEqual({});
      const frame = (await played())!;
      await frame.locator('[data-question-id="q_next"]:visible').click();
      await frame.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
      await expect.poll(async () => (await frame.evaluate(read))?.screen).toBe(SEC.b);
      check((await frame.evaluate(read)) as Seen, "later screen");
    }, 120_000);
    if (kind.bad !== undefined) it("a sample that no longer fits is dropped", async () => {
      await screen(SEC.a, [text("q_words", "Some words"), kind.part, next()]);
      await samples({ [kind.part.question_id]: kind.bad });
      const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen;
      console.log("C kinds", name, "misfit", JSON.stringify(seen));
      expect.soft(seen.answers).toEqual({});
      expect.soft(seen.picked).toEqual([]);
      expect.soft(seen.open).toBe(0);
    }, 120_000);
  });
  it("two screens store under one name: the second one shows what the person typed, not the sample", async () => {
    const second = q("NumberInputQuestion", "again", { answer_type: "number", internal_field: "num_a" }, { min: 1, max: 90 });
    await screen(SEC.a, [KINDS["number"]!.part, next()]);
    await screen(SEC.b, [text("q_second", "Second screen"), second, next("q_on")]);
    await samples({ num: 44 });
    await both.measure("play", 390, read, undefined, false, SEC.a);
    const frame = (await played())!;
    await frame.locator("[data-lg-input]:visible").first().fill("50");
    await both.editor.keyboard.press("Escape"); // the pop-up of this answer
    await frame.locator('[data-question-id="q_next"]:visible').click();
    await frame.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
    const box = await frame.locator("[data-lg-input]:visible").first().inputValue(), seen = (await frame.evaluate(read)) as Seen;
    expect([box, same((seen.answers as Obj).num_a)]).toEqual(["50", same("50")]);
  }, 120_000);
  it("the test tools give each box of an address and of a slider with two handles a sample of its own", async () => {
    await screen(SEC.a, [KINDS["address, several boxes"]!.part, KINDS["slider with two handles"]!.part, next()]);
    await screen(SEC.b, [text("q_second", "Second screen"), next("q_on")]);
    await samples({});
    await both.measure("play", 1280, read, undefined, false, SEC.a);
    const own = { adr_a_street: "1 Main St", adr_a_city: "Springfield", two_a_min: 25, two_a_max: 60 };
    await both.editor.locator("#lg-dependency-answers").evaluate((el: any, value) => { el.value = value; }, JSON.stringify(own));
    await both.editor.locator("[data-play-screen]").click();
    await expect.poll(async () => { const seen = await (await played())?.evaluate(read).catch(() => null); return seen && [seen.boxes, Object.fromEntries(Object.entries(seen.answers as Obj).map(([field, value]) => [field, String(value)]))]; }, { timeout: 15_000 })
      .toEqual([Object.fromEntries(Object.entries(own).map(([field, value]) => [field, String(value)])), Object.fromEntries(Object.entries(own).map(([field, value]) => [field, String(value)]))]);
    await (await played())!.locator('[data-question-id="q_next"]:visible').click();
    await (await played())!.locator('[data-question-id="q_on"]:visible').waitFor({ timeout: 8_000 });
  }, 120_000);
  it("a person's own answer opens the pop-up, once: the sample has not used it up", async () => {
    await screen(SEC.a, [text("q_words", "Some words"), KINDS["answer buttons"]!.part, next()]);
    await samples({ btn: "second" });
    const seen = await both.measure("play", 390, read, undefined, false, SEC.a) as Seen, frame = (await played())!;
    expect([seen.picked, seen.open]).toEqual([["Second"], 0]);
    await frame.locator('[data-lg-choice="first"]:visible').click();
    await frame.getByText("Pop-up words").waitFor({ timeout: 8_000 });
  }, 120_000);
  it.each(WIDTHS)("Preview stays empty, %s", async width => {
    await screen(SEC.a, [KINDS["number"]!.part, KINDS["answer buttons"]!.part, next()]);
    await samples({ num: 44, btn: "second" });
    const seen = await both.measure("preview", width, read, undefined, false, SEC.a) as Seen;
    expect(seen.boxes.num_a).toBe("");
    expect(seen.picked).toEqual([]);
    expect(seen.answers).toEqual({});
  }, 120_000);
});
