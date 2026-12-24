// R8-009, the reader's two points: an answer that is there already is the person's own. Play neither writes over it nor hides it, whatever
// the sample says. Two questions of a funnel store under one name (config: internal_field), the second one opens after the first.
import { afterEach, expect, it, vi } from "vitest";
import { seedPlayAnswers } from "../src/admin/leadgen/studio/play";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

afterEach(() => { vi.unstubAllGlobals(); });

type Hooks = { boot(api: object): void; screenEnter(index: number, section: object, el: MiniNode): void };
/** Opens the second screen with `node` on it, after the first one has left `held` behind. `box`: the question's own drawing. */
async function open(node: Record<string, unknown>, box: string, held: Record<string, unknown>, samples: Record<string, unknown>) {
  const document = miniDocument(`<html><body><section data-lg-section>${box}</section></body></html>`), screen = document.querySelector("section")!;
  const inputs = document.querySelectorAll("[data-lg-input]"), input = inputs[0]!, stored = { ...held }, sent: string[] = [];
  const all = document.root.all();
  for (const el of all) Object.assign(el, { matches: (q: string) => q === "[data-lg-input]" && el.hasAttribute("data-lg-input"),
    // What the engine does with an input event: it stores what the box holds (runtime/engine.ts handleInputEvent).
    dispatchEvent: () => { sent.push(input.value); stored[String(node.internal_field)] = input.value; return true; } });
  Object.assign(input, { type: input.getAttribute("type") ?? "text" });
  if (input.getAttribute("type") === "range") {
    // A browser cuts a slider's value to its ends and puts it on a whole step.
    let now = input.getAttribute("value")!;
    Object.defineProperty(input, "value", { get: () => now, set: (value: string) => { now = String(Math.round(Math.min(Number(input.getAttribute("max")), Math.max(Number(input.getAttribute("min")), Number(value))))); } });
  }
  let hooks!: Hooks;
  vi.stubGlobal("dispatchEvent", () => true);
  vi.stubGlobal("CustomEvent", class { constructor(readonly type: string) {} });
  vi.stubGlobal("document", document);
  vi.stubGlobal("__LG_DYN__", { register: (_lane: string, own: Hooks) => { hooks = own; }, c: () => undefined });
  seedPlayAnswers(samples, [], [null, null]);
  const sections = [{ components: [] }, { components: [node] }];
  hooks.boot({ config: { sections }, answers: () => ({ ...stored }), recordAnswer: (field: string, value: unknown) => { stored[field] = value; } });
  hooks.screenEnter(1, sections[1]!, screen);
  await Promise.resolve();
  return { box: input.value, stored: stored[String(node.internal_field)], sent, boxes: inputs.map(one => one.value), all: stored };
}
const slider = '<div data-lg-question="second"><input data-lg-input type="range" min="0" max="50" value="0"></div>';
const list = (own = "") => `<div data-lg-question="second"><select data-lg-input><option value=""></option><option value="a"${own}>A</option><option value="b">B</option></select></div>`;
const range = { type: "NumberRangeQuestion", question_id: "second", internal_field: "shared", client_validation: { min: 0, max: 50 } };
const dropdown = { type: "DropdownQuestion", question_id: "second", internal_field: "shared", choices: [{ value: "a" }, { value: "b" }] };

it("a slider that can't show the person's 80 doesn't turn it into 50", async () => {
  expect(await open(range, slider, { shared: "80" }, { shared: 35 })).toMatchObject({ box: "0", stored: "80", sent: [] });
  const at20 = slider.replace('value="0"', 'value="20"');
  expect(await open(range, at20, { shared: "80" }, { shared: 35 }), "the box goes back to where it stood").toMatchObject({ box: "20", stored: "80", sent: [] });
});
it.each(["35.0", "035"])("the same number written as %s is shown and drawn", async typed => {
  expect(await open(range, slider, { shared: typed }, { shared: 10 })).toMatchObject({ box: "35", sent: ["35"] });
});
it("a sample the slider can't hold is dropped, an answer of the person's own stays", async () => {
  expect(await open(range, slider, {}, { shared: 12.5 })).toMatchObject({ box: "0", stored: undefined, sent: [] });
  expect(await open(range, slider, { shared: "12.5" }, { shared: 10 })).toMatchObject({ box: "0", stored: "12.5", sent: [] });
});
it("a slider that can show it does, and is drawn", async () => {
  expect(await open(range, slider, { shared: "40" }, { shared: 35 })).toMatchObject({ box: "40", stored: "40", sent: ["40"] });
  expect(await open(range, slider, {}, { shared: 35 })).toMatchObject({ box: "35", stored: "35", sent: ["35"] });
});
it("the held answer is shown also when the question's own sample no longer fits", async () => {
  expect(await open(range, slider, { shared: "40" }, { shared: 900 })).toMatchObject({ box: "40", stored: "40" });
  expect(await open(dropdown, list(), { shared: "b" }, { shared: "gone" })).toMatchObject({ box: "b", stored: "b" });
});
it("a list that doesn't offer the held answer is left as the page draws it", async () => {
  expect(await open(dropdown, list(" selected"), { shared: "z" }, { shared: "b" })).toMatchObject({ box: "a", stored: "z" });
});
it("without a sample nothing is written: the page itself leaves the box empty", async () => {
  expect(await open(range, slider, { shared: "40" }, {})).toMatchObject({ box: "0", stored: "40", sent: [] });
});
it("an address: the first box keeps what the person typed, the second one takes the sample of its own", async () => {
  const address = { type: "AddressAutocompleteQuestion", question_id: "second", internal_field: "home" };
  const boxes = '<div data-lg-question="second"><span data-lg-field="home_street"><input data-lg-input></span><span data-lg-field="home_city"><input data-lg-input></span></div>';
  expect(await open(address, boxes, { home_street: "9 Own Road" }, { home_street: "1 Main St", home_city: "Springfield" }))
    .toMatchObject({ boxes: ["9 Own Road", "Springfield"], all: { home_street: "9 Own Road", home_city: "Springfield" } });
  // One sample for the whole question is the first box's: it never lands in the second one.
  expect(await open(address, boxes, { home_street: "9 Own Road" }, { home: "1 Main St" })).toMatchObject({ boxes: ["9 Own Road", ""], all: { home_street: "9 Own Road" } });
});
