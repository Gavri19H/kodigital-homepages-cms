// S0-0192: settings the visitor page's script draws (a mark, its rules, whole elements). The canvas runs no scripts and drew a stand-in or
// nothing at all. One case per setting: every box a person sees in the part, in the canvas as on the page, on a phone and on a desktop.
import { afterAll, beforeAll, expect, it } from "vitest";
import { next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";

let both: Both;
beforeAll(async () => { both = await startBoth(); }, 120_000);
afterAll(async () => { await both?.stop(); });

const number = (dyn: Obj, more: Obj = {}): Obj => ({ type: "NumberInputQuestion", question_id: "q_part", internal_field: "size", props: { label: "Size", dyn }, ...more });
const amount = (dyn: Obj): Obj => ({ type: "CurrencyInputQuestion", question_id: "q_part", internal_field: "sum", props: { label: "Sum", dyn } });
const highlight = (look: string, more: Obj = {}): Obj => ({ type: "BigNumber", question_id: "q_part", props: { number: { num: 150 }, look, ...more } });
const field = (type: string, id: string): Obj => ({ type, question_id: id, internal_field: id, props: { label: "Label " + id } });
const contact = (look: string): Obj => ({ type: "Stack", question_id: "q_part", props: { dyn: { group_look: { look } } },
  children: [field("NameFieldsGroup", "q_name"), field("EmailInputQuestion", "q_mail"), field("PhoneInputQuestion", "q_phone")] });
const questions = (group_look: Obj): Obj => ({ type: "QuestionGrid", question_id: "q_part", props: { dyn: { group_look } },
  children: [field("ZIPInputQuestion", "q_one"), field("NumberInputQuestion", "q_two")] });
const line = (look?: string): Obj => number({ live_line: { live_line_under: { title: "Good to know", line: "A plain sentence" }, ...(look && { live_line_look: look }) } }, { default_answer: { value: 5 } });
const answers = (dyn?: Obj): Obj => ({ type: "MultiChoiceCardGroup", question_id: "q_part", internal_field: "goals", props: { label: "Goals", ...(dyn && { dyn }) },
  choices: ["One", "Two", "Three"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })) });

const cases: Record<string, Obj[]> = {
  "Highlight, Card": [highlight("card")], "Highlight, Soft tint": [highlight("soft_tint")], "Highlight, Circle": [highlight("circle")], "Highlight, Solid panel": [highlight("solid_panel")],
  "Amount, Big number": [amount({ number_look: { look: "big" } })],
  "Number, Big number": [number({ number_look: { look: "big" } })],
  "Number, Big number with a unit switch": [number({ number_look: { look: "big" }, units: { pair: "kg_lbs", start: "a" } })],
  "Number, a plain unit switch": [number({ units: { pair: "kg_lbs", start: "b" } })],
  "Number, Stepper": [number({ number_look: { look: "stepper" } })],
  "Number, Stepper with a unit switch": [number({ number_look: { look: "stepper" }, units: { pair: "kg_lbs", start: "a" } })],
  "Contact details, Label above": [contact("label_above")], "Contact details, Underline": [contact("underline")], "Contact details, Labels inside": [contact("labels_inside")],
  "Question group, Label above": [questions({ look: "label_above" })], "Question group, Label left": [questions({ look: "label_left_right" })],
  "Question group, Two per row": [questions({ look: "two_per_row" })], "Question group, a line between": [questions({ line_between_questions: true })],
  "Live line, Banner": [line("banner")], "Live line, Card": [line("card")], "Live line, Plain text": [line("plain_text")],
  "the button after an answer list": [answers()], "the button after an answer list with a look": [answers({ multi_style: { picked_look: "outline" } })],
};
/** Every box a person sees, from the text above the part to the button: where, how large, and what it's painted with. */
const seen = () => {
  const w = globalThis as any, doc = w.document, from = doc.querySelector('[data-question-id="q_words"]'), to = doc.querySelector('[data-question-id="q_next"]');
  const part = doc.querySelector('[data-question-id="q_part"], [data-lg-dyn-id="q_part"]');
  if (!from || !to || !part) return null;
  const zero = from.getBoundingClientRect(), scope = part.closest("[data-lg-section], .lg-preview");
  const boxes = [...scope.querySelectorAll('figure, strong, input, button, label, .lg-label, [data-l1-live-line], [data-lg-choice], .lg-qgrid-q')]
    .filter((el: any) => !el.closest("[data-selection-chrome]") && el.getClientRects().length && el.getBoundingClientRect().width > 1).map((el: any) => {
      const r = el.getBoundingClientRect(), s = w.getComputedStyle(el), radius = parseFloat(s.borderTopLeftRadius) || 0;
      const kind = el.matches("[data-l1-live-line]") ? "live line" : el.tagName.toLowerCase() + (el.tagName === "BUTTON" ? " " + el.textContent.trim() : "");
      return `${kind}: ${Math.round(r.left - zero.left)},${Math.round(r.top - zero.top)} ${Math.round(r.width)}x${Math.round(r.height)} ${s.fontSize} ${s.fontWeight} ${s.color} ${s.backgroundColor} ${s.borderTopWidth}/${s.borderBottomWidth} ${Math.round(radius)}`;
    });
  return { boxes, button: Math.round(to.getBoundingClientRect().top - zero.top) };
};

it.each(Object.keys(cases))("%s: the canvas is the page", async name => {
  await both.show([text("q_words", "Some words"), ...cases[name]!, next()]);
  for (const width of [390, 1280] as const) {
    const page = await both.measure("page", width, seen, undefined);
    expect(page.boxes.length, "the part is there").toBeGreaterThan(1);
    if (name.startsWith("Live line")) expect(page.boxes.join()).toContain("live line");
    expect.soft(await both.measure("canvas", width, seen, undefined), `${name} at ${width}`).toEqual(page);
  }
}, 120_000);

it("a press on what the script added picks the part", async () => {
  await both.show([text("q_words", "Some words"), number({ number_look: { look: "stepper" } }), next()]);
  await both.measure("canvas", 1280, seen, undefined);
  const { editor } = both, canvas = editor.frameLocator("#lg-studio-canvas-frame");
  const box = (await canvas.locator('[data-lg-step="inc"]').boundingBox())!;
  await editor.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => editor.locator("[data-outline-qid][data-outline-selected]").first().getAttribute("data-outline-qid"), { timeout: 5_000 }).toBe("q_part");
}, 60_000);
