import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import "../src/admin/leadgen/inspector/widgets";
import { FORMAT_DEFS, UNIT_LABEL_FORMAT, formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([{ register: registerL1StudioGroups }]));
afterAll(__resetDynamicRegistryForTests);

const first = { fallback: "your goal", format: "unit_visitor", var: "answer:weight", round: "dec1" };
const second = { format: "as_is", var: "ready:visitor_country" };
const fallbackLabel = "If there is no answer, show";
const formatControls = CATALOGUE.find(entry => entry.id === "fn-values-picker")!.controls.filter(c => c.tab === "Format");
type Span = { var: string; format?: string; fallback?: string; round?: string };

function nativeFields(document: ReturnType<typeof miniDocument>) {
  function afterEnd(this: MiniNode, _position: string, next: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, next);
    next.parentNode = parent;
  }
  for (const field of document.querySelectorAll("input, textarea")) {
    Object.assign(field, { getClientRects: () => field.closest("[hidden]") ? [] : [field.getBoundingClientRect()],
      insertAdjacentElement: afterEnd, dispatchEvent: (event: Event) => field.fire(event.type) });
  }
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    return Object.assign(el, { insertAdjacentElement: afterEnd, dispatchEvent: (event: Event) => el.fire(event.type) });
  };
}

async function editor(span: Span = first, valueType = "number", units: object | null = { pair: "kg_lbs" }) {
  const group = dynInspectorGroups().find(entry => entry.key === "vars")!;
  const document = miniDocument(`<body data-lg-quote-id="17"><aside id="lg-studio-inspector">
    <textarea data-inspector-field="text"></textarea><div data-dyn-group="vars">${group.html()}</div></aside></body>`);
  document.readyState = "loading";
  nativeFields(document);
  const root = document.querySelector('[data-dyn-group="vars"]')!;
  const node = { props: { text: "{{v:a}} / {{v:b}}", dyn: { vars: { spans: { a: { ...span }, b: { ...second } } } } } };
  document.querySelector("textarea")!.value = node.props.text;
  type Group = { populate(n: typeof node, host: MiniNode): void; collect(n: typeof node, host: MiniNode): void };
  const register = vi.fn<(key: string, impl: Group) => void>();
  const item = { id: span.var, label: "First value", valueType, units };
  const items = [item, { id: second.var, label: "Country", valueType: "text" }];
  if (span.var.startsWith("calc:")) items.push({ id: first.var, label: "Weight", valueType: "number", units });
  const fetch = async (url: string) => new Response(JSON.stringify(url.endsWith("/l1/variables?quote_id=17")
    ? { ready: [{ ...item, choices: [{ value: "kg" }, { value: "lbs" }] }],
      settings: { calcs: [{ id: "change", unit_from: first.var }] } }
    : { groups: [{ items }] }));
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group: register } }, fetch, Event,
    state: { content: { components: [] } }, walkTree() {}, MutationObserver: class { observe() {} },
  });
  const impl = register.mock.calls[0]![1];
  const populate = async () => {
    impl.populate(node, root);
    await new Promise<void>(resolve => setImmediate(resolve));
  };
  const before = JSON.stringify(node);
  await populate();
  const row = (id = "a") => root.querySelector(`[data-l1-span="${id}"]`)!;
  const chips = (label: string, id = "a") => row(id).querySelectorAll('[role="group"]')
    .find(group => group.getAttribute("aria-label") === label);
  const chip = (group: string, label: string) => {
    const button = chips(group)?.querySelectorAll("button").find(b => b.textContent === label);
    expect(button, group + " / " + label).toBeDefined();
    return button!;
  };
  const fallback = () => {
    const input = row().querySelectorAll("input").find(el => el.getAttribute("aria-label") === fallbackLabel);
    expect(input, fallbackLabel).toBeTruthy();
    return input!;
  };
  const save = () => { impl.collect(node, root); return node.props.dyn.vars.spans; };
  return { node, before, row, chips, chip, fallback, populate, save };
}

it("loads both spans and collects their original keys and order", async () => {
  const ui = await editor();
  expect(JSON.stringify(ui.node)).toBe(ui.before);
  expect(ui.chip("Show it as", "Number").getAttribute("aria-pressed")).toBe("true");
  expect(ui.chip("Unit", "In the visitor’s unit").getAttribute("aria-pressed")).toBe("true");
  expect(ui.chip("Round to", "1 decimal").getAttribute("aria-pressed")).toBe("true");
  expect(ui.fallback().value).toBe(first.fallback);
  expect(ui.fallback().getAttribute("placeholder")).toBe("e.g. “your goal”");
  expect(ui.chips("Round to", "b")).toBeUndefined();
  ui.save();
  expect(JSON.stringify(ui.node)).toBe(ui.before);
});

it("changes only A.round when the operator picks 2 decimals", async () => {
  const ui = await editor();
  ui.chip("Round to", "2 decimals").click();
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...first, round: "dec2" }, b: second }));
  await ui.populate();
  expect(ui.chip("Round to", "2 decimals").getAttribute("aria-pressed")).toBe("true");
  expect(ui.chip("Unit", "In the visitor’s unit").getAttribute("aria-pressed")).toBe("true");
});

it("changes only A.fallback when the operator types no-answer text", async () => {
  const ui = await editor();
  ui.fallback().value = "  your next target  ";
  ui.fallback().fire("input");
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...first, fallback: "your next target" }, b: second }));
  ui.fallback().value = " ";
  ui.fallback().fire("change");
  const { fallback: _removed, ...cleared } = first;
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: cleared, b: second }));
  ui.fallback().value = first.fallback;
  ui.fallback().fire("input");
  ui.save();
  expect(JSON.stringify(ui.node)).toBe(ui.before);
});

it("validates fallback in Unicode characters and keeps the last valid text on an invalid edit", async () => {
  const ui = await editor();
  const input = ui.fallback();
  const limit = "🌱".repeat(60);
  input.value = limit;
  input.fire("input");
  expect(ui.save().a.fallback).toBe(limit);
  for (const invalid of [limit + "x", "{{v:a}}"]) {
    const [issue] = varsOption.validate({ spans: { a: { ...first, fallback: invalid } } }, {});
    input.value = invalid;
    input.fire("input");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(ui.row().querySelector('[role="alert"]')?.textContent).toBe(issue!.message);
    ui.chip("Round to", "2 decimals").click();
    expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...first, fallback: limit, round: "dec2" }, b: second }));
  }
  input.value = first.fallback;
  input.fire("input");
  expect(input.getAttribute("aria-invalid")).not.toBe("true");
  expect(ui.save().a.fallback).toBe(first.fallback);
});

it("binds the five Format controls using the catalogue labels and option order", async () => {
  const ui = await editor();
  const widget = Object.values(spec.bindings).find(b => b.kind === "widget" && b.widget === "values");
  if (widget?.kind !== "widget") throw new Error("The values widget is missing");
  const host = widget.covers[0];
  const panel = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["fn-values-picker"] }));
  for (const control of formatControls) {
    expect(widget.covers).toContain(control.id);
    expect(spec.pending).not.toContain(control.id);
    expect(spec.pendingReasons).not.toHaveProperty([control.id]);
    expect(panel.querySelector(`[data-insp-control="${control.id}"]`)?.getAttribute("data-insp-covered-by")).toBe(host);
    if (control.t === "chips") {
      expect(ui.chips(control.label)?.querySelectorAll("button").map(b => b.textContent))
        .toEqual(control.options!.map(o => o.label));
    }
  }
  expect(ui.chip("Unit", "From the question").disabled).toBe(true);
  const unrounded = ui.chip("Round to", "Don’t round");
  expect(unrounded.disabled).toBe(true);
  expect(unrounded.getAttribute("title")).toBeTruthy();
  unrounded.click();
  ui.save();
  expect(JSON.stringify(ui.node)).toBe(ui.before);
});

it("reads the visitor's implicit precision and removes round only on an explicit supported choice", async () => {
  const span = { var: first.var, format: "unit_visitor" };
  const withUnit = await editor(span);
  expect(formatValue(72.6, span.format, { locale: "en", unit: { base: "kg", alt: "lbs", chosen: "base", factor: 2.205 } })).toBe("73 kg");
  expect(withUnit.chip("Round to", "Whole").getAttribute("aria-pressed")).toBe("true");
  expect(withUnit.save().a).toEqual(span);
  const plain = await editor({ ...span, round: "dec1" }, "number", null);
  const none = plain.chip("Round to", "Don’t round");
  expect(none.disabled).toBe(false);
  none.click();
  expect(JSON.stringify(plain.save())).toBe(JSON.stringify({ a: span, b: second }));
  await plain.populate();
  expect(formatValue(72.6, span.format, { locale: "en" })).toBe("72.6");
  expect(plain.chip("Round to", "Don’t round").getAttribute("aria-pressed")).toBe("true");
});

it("can set precision before choosing a number or unit format", async () => {
  const span = { var: first.var };
  const ui = await editor(span);
  ui.chip("Round to", "1 decimal").click();
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...span, round: "dec1" }, b: second }));
  expect(varsOption.validate(ui.node.props.dyn.vars, {})).toEqual([]);
  ui.chip("Show it as", "Number").click();
  ui.chip("Unit", "In the visitor’s unit").click();
  expect(ui.save().a).toEqual({ ...span, round: "dec1", format: "unit_visitor" });
});

it("preserves unknown format and round values through unrelated edits", async () => {
  const saved = { ...first, format: "future_format", round: "dec3" };
  const ui = await editor(saved);
  for (const label of ["Show it as", "Round to"]) {
    expect(ui.chip(label, "Custom (kept)").getAttribute("aria-pressed")).toBe("true");
  }
  ui.fallback().value = "another goal";
  ui.fallback().fire("input");
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...saved, fallback: "another goal" }, b: second }));
});

it.each([
  { units: { pair: "kg_lbs" }, expected: "Whole" },
  { units: null, expected: "Don’t round" },
])("reads the default precision of a calculation from its saved question ($expected)", async ({ units, expected }) => {
  const span = { var: "calc:change", format: "unit_visitor" };
  const ui = await editor(span, "number", units);
  expect(ui.chip("Round to", expected).getAttribute("aria-pressed")).toBe("true");
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: span, b: second }));
});

it("keeps previously saved unit spellings when the operator edits a different unit", async () => {
  const span = { format: "unit_label:oz=ounce/lbs=pounds", var: "ready:unitlabel_weight" };
  const ui = await editor(span, "text");
  const kg = ui.row().querySelector('[data-l1-unit="kg"]')!;
  kg.value = "kilograms";
  kg.fire("input");
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({
    a: { ...span, format: span.format + "/kg=kilograms" }, b: second,
  }));
});

it("does not offer combinations that have no exact format ID", async () => {
  const ui = await editor({ ...first, var: "ready:name", format: "text_caps" }, "text");
  const words = ui.chip("Show it as", "Words");
  expect(words.disabled).toBe(true);
  words.click();
  ui.save();
  expect(JSON.stringify(ui.node)).toBe(ui.before);
  ui.chip("Letters", "As answered").click();
  expect(words.disabled).toBe(false);
  words.click();
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...first, var: "ready:name", format: "words" }, b: second }));
});

it("keeps the headline editor's second span intact when only the first is edited", async () => {
  const group = dynInspectorGroups().find(entry => entry.key === "vars_section")!;
  const state = { content: { components: [] }, dyn: { vars_section: { spans: { a: { ...first }, b: { ...second } } } } };
  const document = miniDocument(`<body><aside id="lg-studio-inspector"><input id="lg-section-headline">
    <input id="lg-section-subheadline"><div data-dyn-group="vars_section">${group.html()}</div></aside></body>`);
  document.readyState = "loading";
  nativeFields(document);
  document.getElementById("lg-section-headline")!.value = "Goal {{v:a}}";
  const root = document.querySelector('[data-dyn-group="vars_section"]')!;
  type SectionGroup = { populate(n: typeof state, host: MiniNode): void; collect(n: typeof state, host: MiniNode): void };
  const register = vi.fn<(key: string, impl: SectionGroup) => void>();
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } }, Event, state, walkTree() {} });
  const impl = register.mock.calls[0]![1];
  impl.populate(state, root);
  impl.collect(state, root);
  expect(JSON.stringify(state.dyn.vars_section.spans)).toBe(JSON.stringify({ a: first, b: second }));
  const row = root.querySelector('[data-l1-span="a"]')!;
  row.querySelectorAll("button").find(button => button.textContent === "2 decimals")!.click();
  impl.collect(state, root);
  expect(JSON.stringify(state.dyn.vars_section.spans)).toBe(JSON.stringify({ a: { ...first, round: "dec2" }, b: second }));
});

it("collects chip and text edits through the mounted inspector while keeping unreferenced stored spans", async () => {
  const spans = { a: first, b: second, unused: { var: "ready:today", format: "date_long" } };
  const node = { type: "TextBlock", question_id: "summary", props: { text: "{{v:a}} / {{v:b}}", dyn: { vars: { spans } } } };
  const original = JSON.stringify(node);
  const panel = renderInspectorV2({ live: true, quoteId: 17, sectionPublicId: null }, { entries: ["part-text"] });
  const document = miniDocument(`<body data-lg-quote-id="17"><aside id="lg-studio-inspector"></aside>${panel}</body>`);
  nativeFields(document);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    select(part: typeof node): void;
    changes(): { path: string }[];
    collect(part: typeof node): { changed: boolean; record: typeof node };
  } };
  const fetch = async () => Response.json({ groups: [{ items: [
    { id: first.var, label: "Weight", valueType: "number", units: { pair: "kg_lbs" } },
    { id: second.var, label: "Country", valueType: "text" },
  ] }] });
  runInNewContext(studioDynClient()!.script + "\n" + inspectorClientScript(), {
    document, window, fetch, Event, state: { content: { components: [node] } }, walkTree() {},
    MutationObserver: class { observe() {} },
  });
  const inspector = window.__LG_INSPECTOR__;
  inspector.select(node);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(inspector.changes()).toEqual([]);
  expect(inspector.collect(node).changed).toBe(false);
  const row = document.querySelector('[data-insp-widget-slot="values"] [data-l1-span="a"]')!;
  expect(row.querySelector("details select")).toBeTruthy();
  const buttons = row.querySelectorAll("button");
  buttons.find(el => el.textContent === "2 decimals")!.click();
  const input = row.querySelectorAll("input").find(el => el.getAttribute("aria-label") === fallbackLabel)!;
  input.value = "  the target  ";
  input.fire("input");
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.vars"]);
  const result = inspector.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record.props.dyn.vars.spans))
    .toBe(JSON.stringify({ ...spans, a: { ...first, round: "dec2", fallback: "the target" } }));
  expect(JSON.stringify(node)).toBe(original);
});

const triples: Record<string, string[]> = {
  as_is: ["As answered", "None", "As answered"],
  whole: ["Number", "None", "As answered"],
  unit_visitor: ["Number", "In the visitor’s unit", "As answered"],
  date_md_long: ["Date", "None", "As answered"],
  words: ["Words", "None", "As answered"],
  text_lower: ["As answered", "None", "lower case"],
  text_capitalised: ["As answered", "None", "Capitalised"],
  text_caps: ["As answered", "None", "CAPITALS"],
};

it.each([...FORMAT_DEFS, UNIT_LABEL_FORMAT])("round-trips format $id through its chips or Custom (kept)", async def => {
  const ref = def.id === "unit_label" ? "ready:unitlabel_weight" : first.var;
  const suffix = def.id === "unit_label" ? ":lbs=lb/kg=kilograms" : def.id.startsWith("list") ? ": and " : "";
  const saved = { format: def.id + suffix, var: ref };
  const ui = await editor(saved, def.for[0]);
  const groups = ["Show it as", "Unit", "Letters"];
  const active = () => groups.map(label => ui.chips(label)?.querySelector('[aria-pressed="true"]')?.textContent);
  expect(active()).toEqual(triples[def.id] ?? ["Custom (kept)", undefined, undefined]);
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: saved, b: second }));
  ui.fallback().value = "missing";
  ui.fallback().fire("change");
  expect(JSON.stringify(ui.save())).toBe(JSON.stringify({ a: { ...saved, fallback: "missing" }, b: second }));
  if (triples[def.id]) {
    // Exercise the inverse mapping through real clicks, from the neutral combination.
    const fresh = await editor({ var: ref }, def.for[0]);
    for (const [i, option] of triples[def.id]!.entries()) {
      const chip = fresh.chip(groups[i]!, option);
      expect(chip.disabled).toBe(false);
      chip.click();
    }
    expect(fresh.save().a.format).toBe(def.id === "as_is" ? undefined : def.id);
  } else {
    const select = ui.row().querySelector("select")!;
    select.value = "";
    select.fire("change");
    expect(ui.save().a.format).toBeUndefined();
    select.value = def.id;
    select.fire("change");
    expect(ui.save().a.format).toBe(saved.format);
  }
});
