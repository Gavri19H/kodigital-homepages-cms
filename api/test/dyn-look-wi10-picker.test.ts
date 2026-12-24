// PLAN-P07 WI-10a, S0's answers in REQUESTS lines 1848 and 1851: "Different here" opens on an element the part really draws.
// Each part is drawn by the visitor page's own renderer first, so the wanted element is a fact of the page and not of this list.
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { herePlan, hereView } from "../src/admin/leadgen/looks-copy/here";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import * as presets from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { roleSelectors } from "../src/public/leadgen/look/roles";
import { fakeDocument, one } from "./helpers/dyn-look-s6-dom";

/** The page's class of each element (look/roles/<role>.ts). */
const DRAWN: Record<string, RegExp> = {
  slider: /class="lg-range-track"/, input: /class="lg-input[ "]/, answer_card: /<(?!option)[^>]* data-lg-choice=/,
  headline: /class="lg-text-heading"/, body_text: /class="lg-text-body"/, helper_text: /class="lg-helper"/, chip: /class="lg-category"/,
};
const vehicle = { snapshot: "sample", default_featured: [448], logos: {}, makes: [{ make_id: 448, slug: "toyota", name: "Toyota" }],
  sample: { snapshot: "sample", make_id: 448, models: [{ model_id: "m_0123456789", name: "Camry" }], years: [{ year: 2024, m: [0] }] } };
const slider = (slider_type?: string) => ({ type: "NumberRangeQuestion", props: { min: 0, max: 100, step: 1, default: 50, ...(slider_type && { slider_type }) } });
const text = (role?: string) => ({ type: "TextBlock", props: { text: "Words", ...(role && { role }) } });
const car = (type: string, vehicle_asks: string) => ({ type, props: { choice_source: "vehicle", vehicle_asks } });

/** The element "Different here" opens on for a picked part, and the looks it asked for on the way. */
async function opensOn(part: { type: string; props: object }) {
  const node = { ...part, question_id: "chosen", internal_field: "field" }, content = { components: [node] };
  const section = { public_id: "sec-example", content_json: content, revision: "rev-example" }, asked: string[] = [];
  const fetch = async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    asked.push(body.role);
    const target = { section, part: body.part, role: body.role, savedTheme: {} } as never;
    const data = { engine: "dyn", model: lookPanelRole(body.role), ...hereView(target), ...(body.changes && { requests: herePlan(target, body.changes) }) };
    return { ok: true, status: 200, json: async () => data };
  };
  const root = fakeDocument().createElement("div"), events: Record<string, Function> = {};
  // As the editor's own (ui-section-studio.ts inspectorApi.studio): a copy of the open section each time, and nothing typed that still waits.
  const studio = { selected: () => node, state: () => ({ public_id: section.public_id, content }), draftSection: () => structuredClone({ content }),
    waiting: () => [], nameOf: (n: { type: string }) => n.type, on: (name: string, fn: Function) => { events[name] = fn; } };
  runInNewContext(differentHereModule.script, { window: { fetch, __LG_INSPECTOR__: {
    module: (_name: string, impl: any) => impl.mount(root, studio), funnelContext: async () => ({ public_id: "fun-example" }) } } });
  events.select!();
  await new Promise(resolve => setTimeout(resolve, 0));
  const picker = one(root, "data-here-role");
  return { role: picker.value, label: picker.children.find(c => c.value === picker.value)?.textContent, asked: [...new Set(asked)] };
}

it.each([
  // Red before the fix: these opened on "Input field" and "Answer card".
  ["a slider with one handle", slider("single"), "slider", "Slider", "input"],
  ["a slider with no stored kind", slider(), "slider", "Slider", "input"],
  ["a slider with two handles", slider("dual_range"), "slider", "Slider", "input"],
  ["a slider as a stepper", slider("stepper"), "slider", "Slider", "input"],
  ["car make as a dropdown", car("DropdownQuestion", "make"), "input", "Input field", "answer_card"],
  ["car year as a dropdown", car("DropdownQuestion", "year"), "input", "Input field", "answer_card"],
  ["car model as a searchable dropdown", car("SearchableDropdownQuestion", "model"), "input", "Input field", "answer_card"],
  // The page always draws a model question as a list, whatever type it is stored as.
  ["car model stored as buttons", car("ButtonAnswerGroup", "model"), "input", "Input field", "answer_card"],
  // These must stay as they are.
  ["car make as buttons", car("ButtonAnswerGroup", "make"), "answer_card", "Answer card", null],
  ["car year as buttons", car("ButtonAnswerGroup", "year"), "answer_card", "Answer card", null],
  ["car make as cards", car("ImageCardAnswerGrid", "make"), "answer_card", "Answer card", null],
  // A Text part is one element, by its kind. Red before the fix: these three opened on "Headline".
  ["a Text part as Body", text("body"), "body_text", "Body text", "headline"],
  ["a Text part as Helper", text("helper"), "helper_text", "Helper text", "headline"],
  ["a Text part as Kicker", text("category_label"), "chip", "Chip", "headline"],
  ["a Text part as Heading", text("heading"), "headline", "Headline", "body_text"],
  ["a Text part without a kind", text(), "headline", "Headline", "body_text"],
  // From-To draws a track and two fields; S0 (REQUESTS line 1932): it opens on the fields.
  ["a slider from-to", slider("from_to"), "input", "Input field", null],
] as const)("%s opens on an element it draws", async (_name, part, role, label, notDrawn) => {
  const html = (presets as any)[`render${part.type}`]({ ...part, question_id: "chosen", internal_field: "field" }, getFunnelDesign(),
    { headline_text: "", subheadline_text: null, vehicle });
  expect(html, "the page draws the wanted element").toMatch(DRAWN[role]!);
  if (notDrawn) expect(html, "the page does not draw the other one").not.toMatch(DRAWN[notDrawn]!);
  expect(await opensOn(part)).toEqual({ role, label, asked: [role] });
});

// REQUESTS line 1871: the dial's ring and handle have no element of their own yet, so no element is right for it and it keeps the
// opening it has. When P06 gives the dial its elements, the first two lines go red: then it must open on one of those.
it("the dial draws none of the slider's elements yet, and keeps its opening", async () => {
  const part = slider("radial");
  const html = presets.renderNumberRangeQuestion({ ...part, question_id: "chosen", internal_field: "field" } as never, getFunnelDesign());
  expect(html).toContain('class="lg-range-radial-outer"');
  for (const role of ["slider", "slider_fill", "slider_handle", "input"]) for (const selector of roleSelectors(role).filter(x => /^\.[\w-]+$/.test(x)))
    expect(html, `${role} ${selector}`).not.toMatch(new RegExp(`class="(?:[^"]* )?${selector.slice(1)}(?: [^"]*)?"`));
  expect(await opensOn(part)).toEqual({ role: "input", label: "Input field", asked: ["input"] });
});
