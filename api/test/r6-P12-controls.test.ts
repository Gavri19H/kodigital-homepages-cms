import { existsSync, readFileSync } from "node:fs";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { Script } from "node:vm";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);
// Walk 33's saved loader. The snapshot predates the three distinct library types.
const original = { type: "Visual", question_id: "q_mxdxbxtn_48sk", props: { kind: "bars",
  fill: { mode: "time", seconds: 9, show: "percent", messages: ["Analyzing your profile...", "Building your walking zones...", "Personalizing your milestones...", "Finalizing your plan..."] },
  bars: { direction: "across", items: [{ value: { num: 100 }, label: "Building your plan" }], shares: false }, title: "Building your plan" } };
const rowsFile = new URL("leadgen_sections.json", snapshot);
const content: { components: typeof original[] } = existsSync(rowsFile) ? JSON.parse(
  JSON.parse(readFileSync(rowsFile, "utf8")).find((row: { id: number }) => row.id === 88).content_json
) : { components: [original] };
const quotesFile = new URL("leadgen_dyn_quote_settings.json", snapshot);
const timerId = existsSync(quotesFile) ? JSON.parse(JSON.parse(readFileSync(quotesFile, "utf8")).find(
  (row: { quote_id: number; area: string }) => row.quote_id === 16 && row.area === "variables").json).timers[0].id : "t1";
const entries = ["part-loading-steps", "part-timer", "part-in-page-progress"];
const types = ["LoadingSteps", "Timer", "InPageProgress"];
type Node = { type: string; question_id: string; props: Record<string, unknown> };
function node(i: number): Node {
  return { type: types[i]!, question_id: "p12_test", props: i === 0 ? { steps: original.props.fill.messages.slice(0, 2) } :
    i === 1 ? { timer_id: timerId } : {} };
}
function set(object: Record<string, any>, path: string, value: unknown) {
  const keys = path.split(".");
  for (const key of keys.slice(0, -1)) object = object[key] ??= {};
  object[keys[keys.length - 1]!] = value;
}
function get(object: any, path: string): any { return path.split(".").reduce((at, key) => at?.[key], object); }
type Row = [number, string, string, string | number, string, unknown, unknown];
const scalarRows: Row[] = [
  [0, "content/accessibility/described-for-screen-readers-as", "props.title", "Preparing", "Building your plan", "Building your plan", 5],
  [0, "style/bar-colour", "design_overrides.featureColor", "accent", "brand_primary", "brand_primary", "invalid-role"],
  [0, "style/bar-thickness", "props.bars.thickness", "thin", "Thick", "thick", "wide"],
  [0, "style/more-style/alignment", "props.align", "left", "Centre", "center", "side"],
  [0, "style/more-style/label-size", "props.label_size", "medium", "Small", "small", "extra"],
  [0, "style/more-style/pull-up-over-the-part-above", "props.dyn.pull_up.step", "sm", "Large", "lg", "bad"],
  [0, "animation/bars-fill", "props.bars.order", "sequence", "All together", "together", "fast"],
  [0, "animation/each-bar-takes", "props.fill.seconds", 9, "2.5", 2.5, 0],
  [0, "animation/speed", "props.fill.curve", "steady", "Stops and starts like real loading", "stops_starts_like_real", "fast"],
  [0, "animation/the-counts", "props.fill.counts", "with_bar", "Off", "off", "unknown"],
  [1, "content/words-before", "props.dyn.timer_face.before", "Expires in", "Ends in", "Ends in", 123],
  [1, "content/words-under-the-digits", "props.dyn.timer_face.under", "minutes · seconds", "Time remaining", "Time remaining", {}],
  [1, "style/background", "props.dyn.timer_face.background", "surface_wash", "accent", "accent", "orange"],
  [1, "style/digits-colour", "props.dyn.timer_face.colour", "accent", "brand_primary", "brand_primary", "orange"],
  [1, "style/separator", "props.dyn.timer_face.separator", "colon", "Words only", "words", "/"],
  [1, "style/size", "props.dyn.timer_face.size", "small", "Medium", "medium", "wide"],
  [1, "action/at-zero", "props.dyn.timer_end.action", "go_screen", "Show a message", "message", "explode"],
  [1, "action/message-at-zero", "props.dyn.timer_end.message", "Over", "Offer ended", "Offer ended", {}],
  [1, "action/name-in-reports", "question_key", "OFFER_TIMER", "OFFER_CLOCK", "OFFER_CLOCK", 7],
  [2, "style/labels", "props.labels", "under", "Hidden", "hidden", "on"],
  [2, "style/line-between-the-steps", "props.dyn.steps.colour", "accent", "brand_primary", "brand_primary", "orange"],
  [2, "style/current-step", "design_overrides.featureColor", "accent", "success", "success", "orange"],
  [2, "style/size", "props.size", "medium", "Small", "small", "wide"],
  [2, "animation/steps-down-the-page-appear", "props.dyn.limit.reveal", "one_by_one", "All at once", undefined, "slow"],
  [2, "animation/gap-between-steps", "props.dyn.limit.gap_s", 0.8, "0.3", 0.3, -1],
];
let html: string;
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ live: false, sectionPublicId: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", quoteId: 16 }, { entries });
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});
function errors(part: Node) {
  return validateSectionContent({ ...content, components: [...content.components, part] }).errors;
}
it.each(scalarRows)("part %i %s loads, edits one leaf, and validates inside Walk 33", (idx, suffix, path, stored, edit, expectedValue, invalid) => {
  const id = entries[idx] + "/" + suffix;
  const binding = spec.bindings[id];
  expect(binding, id).toMatchObject({ kind: "scalar", path });
  const part = node(idx);
  if (suffix.endsWith("gap-between-steps")) set(part, "props.dyn.limit.reveal", "one_by_one");
  set(part, path, stored);
  if (suffix.endsWith("steps-down-the-page-appear")) set(part, "props.dyn.limit.gap_s", 0.8);
  expect(errors(part)).toEqual([]);
  const document = miniDocument(html);
  const api = script.runInNewContext({ document, window: { addEventListener() {} }, Event, fetch: async () => Response.json({}) });
  api.select(part);
  const body = JSON.stringify(part);
  expect(api.collect(part).changed).toBe(false);
  expect(JSON.stringify(api.collect(part).record)).toBe(body);
  expect(get(api.seedNewPart(part.type), path)).toBeUndefined();
  const field = document.querySelector('[data-insp-control="' + id + '"]')!;
  const buttons = field.querySelectorAll("[data-insp-option]");
  const input = field.querySelector("[data-insp-input]");
  if (buttons.length) {
    const label = binding?.kind === "scalar" && binding.valueMap?.find(it => it.stored === stored)?.option;
    expect(buttons.find(b => b.getAttribute("aria-pressed") === "true")?.getAttribute("data-insp-option")).toBe(label);
    buttons.find(b => b.getAttribute("data-insp-option") === edit)!.click();
  } else {
    expect(input!.value).toBe(String(stored));
    input!.value = edit;
    input!.fire(input!.tagName === "SELECT" ? "change" : "input");
  }
  const expected = JSON.parse(body);
  if (expectedValue === undefined) {
    expect(binding).toMatchObject({ clears: { "All at once": ["props.dyn.limit"] } });
    delete expected.props.dyn.limit;
  } else set(expected, path, expectedValue);
  const result = api.collect(part);
  expect(result.record).toEqual(expected);
  expect(JSON.stringify(part)).toBe(body);
  expect(errors(result.record)).toEqual([]);
  const bad = JSON.parse(body);
  set(bad, path, invalid);
  expect(errors(bad).length).toBeGreaterThan(0);
});
const complex = [
  [0, "animation/different-time-per-step"], [0, "content/words-under-the-steps/changing-messages-while-it-fills-up-to-8"],
  [0, "content/words-under-the-steps/values-from-answers"], [0, "style/while-filling-when-done"],
  [1, "action/also-when-this-timer-runs-or-ends-set-where-they-live"], [1, "action/screen"],
  [1, "content/show"], [1, "content/values-from-answers"], [2, "content/current-step"], [2, "content/step"],
] as const;
it.each(complex)("part %i %s has an editor with its own write boundary", (idx, suffix) => {
  const id = entries[idx] + "/" + suffix;
  expect(spec.bindings[id], id).toBeDefined();
  expect(spec.pending).not.toContain(id);
});
it("selects the optional timer pack only for an authored face or ending", async () => {
  const { packsFor } = await import("../src/public/leadgen/dynamic/registry");
  function packs(part: Node) { return packsFor({ sections: [{ components: [toPublicComponent(part)] }] } as any).first; }
  expect(packs(node(1))).not.toContain("r6-p12");
  const timer = node(1); set(timer, "props.dyn.timer_face.before", "Ends in");
  expect(packs(timer)).toContain("r6-p12");
});

const screens = [
  { section_public_id: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", name: "Walk 33" },
  { section_public_id: "lgs_01M99E0ZY56BKHT7B44JAP2DJN", name: "Offer" },
];
async function widgetUi(index: number, props: Record<string, unknown>, quote: number | null = 16, picker = false) {
  const section = screens[0]!.section_public_id;
  const part = { ...node(index), props };
  const document = miniDocument('<body data-lg-quote-id="16"><main data-section-public-id="' + section + '"><aside id="lg-studio-inspector"></aside>' + renderInspectorV2(
    { live: picker, sectionPublicId: section, quoteId: quote }, { entries },
  ) + '</main></body>');
  const requests: string[] = [];
  const fakeFetch = async (url: string) => {
    requests.push(url);
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [
      { quote_public_id: "lgq_walk", quote_name: "Walk" }, { quote_public_id: "lgq_fit", quote_name: "Walk Fit" },
    ], rules: [] } });
    if (url.includes("l6/progress")) return Response.json({ screens: url.endsWith("lgq_fit") ?
      [{ ...screens[1], section_public_id: "lgs_fit_step", name: "Walk Fit offer" }] : screens });
    if (url.includes("timer-prices")) return Response.json({ prices: [{ offer: "offer_walk", offer_name: "Walk", list_name: "Discount" }] });
    if (url.includes("l7/settings")) return Response.json({ popups: [{ section_public_id: "lgs_offer_popup", name: "Offer exit" }],
      rules: [{ id: "offer", popup: "lgs_offer_popup", trigger: { kind: "timer_end", timer: "timer:t1" } }] });
    return Response.json({ groups: [{ group: "Timers", items: [{ id: "timer:t1", label: "Offer timer", valueType: "number" }] }] });
  };
  const client = picker ? new Script(studioDynClient(true)!.script + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__") : script;
  if (picker) {
    document.querySelectorAll("details").forEach(el => el.setAttribute("open", ""));
    function insertAdjacentElement(this: MiniNode, position: string, node: MiniNode) {
      expect(position).toBe("afterend");
      const parent = this.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, node);
      node.parentNode = parent;
    }
    document.querySelectorAll("input, textarea").forEach(el => Object.assign(el, { insertAdjacentElement }));
    const create = document.createElement;
    document.createElement = tag => {
      const el = Object.assign(create(tag), { insertAdjacentElement });
      if (tag === "dialog") Object.assign(el, { showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open") });
      return el;
    };
  }
  const api = client.runInNewContext({ document, state: {}, MutationObserver: class { observe() {} }, window: { addEventListener() {}, location: { search: "", pathname: "/admin/leadgen/sections/" + section + "/edit" } },
    Event, URLSearchParams, fetch: fakeFetch });
  api.select(part);
  await new Promise(resolve => setImmediate(resolve));
  expect(api.collect(part)).toMatchObject({ changed: false, record: part });
  const field = (suffix: string) => document.querySelector('[data-insp-control="' + entries[index] + '/' + suffix + '"]')!;
  return { document, field, part, api, requests, saved: () => api.collect(part).record };
}
it("edits one of the stored Walk step times and preserves its neighbour and messages", async () => {
  const props = { steps: original.props.fill.messages.slice(0, 2), step_seconds: [1.5, 2.2], fill: { messages: ["Preparing"] } };
  const ui = await widgetUi(0, props);
  const inputs = ui.field("animation/different-time-per-step").querySelectorAll("input");
  expect(inputs.map(i => i.value)).toEqual(["1.5", "2.2"]);
  inputs[1]!.value = "0.6"; inputs[1]!.fire("input");
  expect(ui.saved().props).toEqual({ ...props, step_seconds: [1.5, 0.6] });
  expect(errors({ ...ui.part, props: { ...props, step_seconds: [0.1] } })).not.toEqual([]);
});
it.each([[0, "style/while-filling-when-done", "Tick ✓"], [1, "content/show", "Hours"]] as const)(
  "part %i %s restores absence when the same chip is toggled back", async (index, suffix, title) => {
    const part = node(index); const ui = await widgetUi(index, part.props);
    const button = ui.field(suffix).querySelectorAll("button").find(b => b.textContent === title)!;
    button.click();
    const changed = structuredClone(part);
    set(changed, index === 0 ? "props.bars.tick" : "props.dyn.timer_face.format", index === 0 ? false : "hmmss");
    expect(ui.saved()).toEqual(changed);
    button.click(); expect(ui.api.collect(ui.part)).toMatchObject({ changed: false, record: part });
});
it.each([16, null])("shows the owner's screens and timer rules on quote path %s", async quote => {
  const ui = await widgetUi(1, { ...node(1).props, dyn: { timer_end: { message: "Over", screen: screens[0]!.section_public_id } } }, quote);
  const select = ui.field("action/screen").querySelector("select")!;
  expect(select.value).toBe(screens[0]!.section_public_id);
  expect(select.querySelectorAll("option").some(o => o.value === screens[1]!.section_public_id)).toBe(true);
  expect(select.querySelectorAll("option").some(o => o.value === "lgs_fit_step")).toBe(quote === null);
  const links = ui.field("action/also-when-this-timer-runs-or-ends-set-where-they-live").querySelectorAll("a");
  expect(links.some(link => link.textContent.includes("Discount") && link.getAttribute("href")?.includes("offer_walk"))).toBe(true);
  expect(links.some(link => link.textContent.includes("Offer exit") && link.getAttribute("href")?.includes("lgs_offer_popup"))).toBe(true);
  expect(ui.api.collect(ui.part)).toMatchObject({changed:false});
  select.value = screens[1]!.section_public_id; select.fire("change");
  expect(ui.saved().props.dyn.timer_end).toEqual({ message: "Over", screen: screens[1]!.section_public_id });
});
it("loads a fixed step, changes its index, then selects a quote value without deleting the index", async () => {
  const ui = await widgetUi(2, { current_step_from: "fixed", current: 2 }, null);
  const which = ui.field("content/step").querySelector("select")!;
  expect(which.value).toBe("2"); which.value = "1"; which.fire("change");
  expect(ui.saved().props).toEqual({ current_step_from: "fixed", current: 1 });
  const group = ui.field("content/current-step");
  group.querySelectorAll("button").find(b => b.textContent === "From a value")!.click();
  const ref = group.querySelector("select")!; ref.value = "timer:t1"; ref.fire("change");
  expect(ui.saved().props).toEqual({ current_step_from: "value", current: 1, current_step_value: "timer:t1" });
  expect(errors(ui.saved())).toEqual([]);
});
it.each([0, 1])("inserts an answer token into the chosen text field on part %i", async index => {
  const props = index === 0 ? { ...node(0).props, fill: { messages: ["First", "Last"] } }
    : { ...node(1).props, dyn: { timer_face: { before: "First", under: "Last" } } };
  const ui = await widgetUi(index, props, 16, true);
  const field = ui.document.querySelectorAll("input, textarea").find(el => el.value === "Last")!;
  Object.assign(field, {
    selectionStart: 4, selectionEnd: 4,
    setRangeText(token: string, start: number, end: number) {
      field.value = field.value.slice(0, start) + token + field.value.slice(end);
    },
    dispatchEvent(event: Event) { field.fire(event.type); },
  });
  ui.document.querySelector(`[data-dyn-var-target="${field.id}"]`)!.click();
  await new Promise(resolve => setImmediate(resolve));
  ui.document.querySelectorAll("[data-dyn-var-list] button").find(b => b.textContent === "Offer timer")!.click();
  await new Promise(resolve => setImmediate(resolve));
  // The shared picker gives new timer tokens its default clock format.
  expect(ui.saved().props.dyn.vars.spans).toEqual({ s1: { var: "timer:t1", format: "mmss" } });
  expect(index === 0 ? ui.saved().props.fill.messages : Object.values(ui.saved().props.dyn.timer_face)).toEqual(["First", "Last{{v:s1}}"]);
  expect(errors(ui.saved())).toEqual([]);

  // Existing unformatted tokens must also survive opening and collecting.
  const old = { ...props, dyn: { ...("dyn" in props && props.dyn), vars: { spans: { v1: { var: "timer:t1" } } } } };
  const token = "Last{{v:v1}}";
  const legacy = await widgetUi(index, index === 0 ? { ...old, fill: { messages: ["First", token] } }
    : { ...old, dyn: { ...old.dyn, timer_face: { before: "First", under: token } } }, 16, true);
  expect(legacy.saved().props.dyn.vars.spans).toEqual({ v1: { var: "timer:t1" } });
  expect(index === 0 ? legacy.saved().props.fill.messages : Object.values(legacy.saved().props.dyn.timer_face)).toEqual(["First", token]);
  expect(errors(legacy.saved())).toEqual([]);
});
it("offers every catalogue At zero option, Start again included, and stores restart on the Walk timer", () => {
  const id = "part-timer/action/at-zero";
  const binding = spec.bindings[id];
  // Catalogue 30-dynamic.js:584: opts Go to a screen / Hide the timer / Show a message / Start again.
  expect(binding).toMatchObject({ kind: "scalar", path: "props.dyn.timer_end.action" });
  expect(binding?.kind === "scalar" && binding.valueMap?.map(it => it.option)).toEqual(
    ["Go to a screen", "Hide the timer", "Show a message", "Start again"]);
  expect((binding as { unavailable?: string[] }).unavailable ?? []).toEqual([]);
  const document = miniDocument(html);
  const api = script.runInNewContext({ document, window: { addEventListener() {} }, Event, fetch: async () => Response.json({}) });
  const part = node(1);
  api.select(part);
  const field = document.querySelector('[data-insp-control="' + id + '"]')!;
  expect(field.textContent).not.toContain("Not available yet");
  const again = field.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === "Start again")!;
  expect(again.hasAttribute("disabled")).toBe(false);
  again.click();
  const saved = api.collect(part).record;
  expect(saved).toEqual({ ...part, props: { ...part.props, dyn: { timer_end: { action: "restart" } } } });
  expect(errors(saved)).toEqual([]);
});
