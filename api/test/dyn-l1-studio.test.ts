import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { renderVarPickerButton } from "../src/admin/leadgen/dynamic/var-picker";
import { SECTION_STUDIO_SCRIPT, studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { FORMAT_DEFS } from "../src/public/leadgen/dynamic/l1/formats";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { registerL1SectionVars, sectionVarsField } from "../src/public/leadgen/dynamic/l1/section-vars";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { __resetDynamicRegistryForTests, dynSectionFields, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniEvent, MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register: registerL1StudioGroups }, { register: registerL1SectionVars }]);
});
afterEach(__resetDynamicRegistryForTests);

const endpoint = "/api/admin/leadgen/dyn/variables";
const answerList = (quote: string) => "/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=" + quote;
const weight = { id: "answer:weight_kg", label: "Current weight", valueType: "number" };
const today = { id: "ready:today", label: "Today", valueType: "date" };
const goal = { id: "answer:goal", label: "Goal weight", valueType: "number" };
const target = { id: "calc:date", label: "Target date", valueType: "date", example: "2027-04-20" };
const timer = { id: "timer:t1", label: "Offer timer", valueType: "number" };
type Part = { type: string; props: Record<string, unknown> };
const part = (props: Part["props"]): Part => ({ type: "TextBlock", props });
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

// The same generic field writer and empty-bag cleanup used by the Studio.
function islandFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  if (start < 0) throw new Error("Missing Studio function " + name);
  const line = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (line.endsWith("}")) return line;
  return SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n  }", start) + 4);
}

type CanvasFixture = { components: LeadgenComponentNode[]; headline: string; subheadline?: string; sectionLoaded?: Promise<void> };

function studio(search = "", savedSection?: Record<string, unknown>, canvas?: CanvasFixture, answerRefs: object[] = []) {
  const v2 = new URLSearchParams(search).get("inspector") === "2";
  const panels = studioDynInspectorPanels(v2);
  const document = miniDocument(`<body><main id="editor">
    <select data-frame-pick-quote><option value="">Pick a quote</option><option value="17">First</option><option value="18">Second</option></select>
    <input id="lg-section-headline"><input id="lg-section-subheadline">
    <input id="headline-mirror" data-bound-shared-input="section_headline">
    ${canvas ? '<iframe id="lg-studio-canvas-frame"></iframe>' : ''}
    <input type="text" data-inspector-field="outside">
    <aside id="lg-studio-inspector"><button data-scope-pill="section">This section</button><div data-studio-panel="content">
      <input type="text" data-inspector-field="label"><textarea id="part-helper" data-inspector-field="helper"></textarea>
      <div id="extra" hidden><input type="text" data-inspector-field="heading"></div>
      ${["icon", "firstIcon", "logoMediaId", "linkUrl", "currency", "image_fit"].map(key => `<input type="text" data-inspector-field="${key}">`).join("")}
      <select data-inspector-field="kind"></select><input type="number" data-inspector-field="limit">
      ${panels.content}
    </div></aside></main></body>`);
  const find = (selector: string) => {
    const result = document.querySelector(selector);
    if (!result) throw new Error("Missing element " + selector);
    return result;
  };
  const field = (key: string) => find(`[data-inspector-field="${key}"]`);
  const button = (el: MiniNode) => find(`[data-dyn-var-target="${el.id}"]`);
  const root = (key: string) => find(`[data-dyn-group="${key}"]`);
  const format = (scope: string, id: string) => root(scope).querySelector(`[data-l1-span="${id}"]`)!.querySelector("select")!;
  const frame = find("[data-frame-pick-quote]");
  const headline = find("#lg-section-headline");
  const subheadline = find("#lg-section-subheadline");
  const mirror = find("#headline-mirror");
  headline.value = canvas?.headline ?? "";
  subheadline.value = canvas?.subheadline ?? "";
  mirror.value = headline.value;
  const surface = Object.assign(miniDocument('<html><head></head><body><div id="lg-studio-canvas-render"></div></body></html>'), {
    defaultView: { getComputedStyle: () => ({ paddingInlineStart: "12px", paddingInlineEnd: "12px" }) },
  });
  const region = surface.getElementById("lg-studio-canvas-render")!;
  const captures = new Map<string, Array<(event: Partial<MiniEvent>) => void>>();
  const listen = surface.addEventListener;
  surface.addEventListener = (type, callback, capture?: boolean) => {
    if (!capture) return listen(type, callback);
    const listeners = captures.get(type) ?? [];
    listeners.push(event => callback(event as MiniEvent));
    captures.set(type, listeners);
  };
  const observers = new Map<MiniNode, () => void>();
  function paint() {
    if (!canvas) return;
    region.innerHTML = studioCanvasDocument({ components: canvas.components }, getFunnelDesign(), {
      headline_text: headline.value, subheadline_text: subheadline.value,
    });
    for (const el of region.all()) {
      for (const [prop, offset] of [["previousElementSibling", -1], ["nextElementSibling", 1]] as const) {
        Object.defineProperty(el, prop, { get() {
          const siblings = el.parentNode?.children ?? [];
          return siblings[siblings.indexOf(el) + offset] ?? null;
        } });
      }
      Object.assign(el, {
        replaceChild(next: MiniNode, previous: MiniNode) {
          const at = el.childNodes.indexOf(previous);
          expect(at).toBeGreaterThanOrEqual(0);
          el.removeChild(previous);
          const children = next.nodeType === 11 ? [...next.childNodes] : [next];
          for (const child of children) {
            child.parentNode?.removeChild(child);
            child.parentNode = el;
          }
          el.childNodes.splice(at, 0, ...children);
        },
      });
    }
    observers.get(region)?.();
  }
  if (canvas) {
    Object.assign(find("#lg-studio-canvas-frame"), { contentDocument: surface });
    paint();
  }
  // Native field selection, layout, adjacent insertion and dialog methods.
  function adjacent(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
  }
  for (const el of document.querySelectorAll("input, textarea")) {
    Object.assign(el, {
      type: el.getAttribute("type") ?? "text",
      selectionStart: null, selectionEnd: null,
      getClientRects: () => el.closest("[hidden]") ? [] : [el.getBoundingClientRect()],
      insertAdjacentElement: adjacent,
      dispatchEvent: (event: Event) => el.fire(event.type),
    });
  }
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    Object.assign(el, { insertAdjacentElement: adjacent });
    if (tag === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open"),
    });
    return el;
  };
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(node: MiniNode) { observers.set(node, this.callback); }
    disconnect() { for (const [node, fn] of observers) if (fn === this.callback) observers.delete(node); }
  }
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("answer_refs=1")) return new Response(JSON.stringify({ groups: [{ group: "Answers", items: answerRefs }] }));
    if (url === "/api/admin/leadgen/sections/saved") {
      await canvas?.sectionLoaded;
      return new Response(JSON.stringify(savedSection));
    }
    return new Response(JSON.stringify({ groups: [
      { group: "Answers", items: [url.endsWith("=18") ? { ...weight, label: "Renamed weight" } : weight, goal] },
      { group: "Ready-made", items: [today] },
      { group: "Calculations", items: [target] }, { group: "Timers", items: [timer] },
    ] }));
  });
  const state = { public_id: savedSection ? "saved" : undefined, dyn: undefined as Record<string, unknown> | undefined,
    content: { components: canvas?.components ?? [] } };
  let selected: Part | null = null;
  const studioFns = ["ensureObj", "setOrDelete", "cloneJson", "cleanupEmpty", "inspectorFieldValue", "collectInspectorField",
    "startInlineEdit", "walkTree", "findRef", "findRefIn"];
  const controls = runInNewContext(studioFns.map(islandFunction).join("\n") + studioDynClient(v2)!.script +
    "\n;({ populateDynGroups, collectDynGroups, inspectorFieldValue, collectInspectorField, startInlineEdit })", {
    document, window: { location: { search } }, URLSearchParams, MutationObserver, Event, fetch, state, setTimeout,
    isContainerType: (type: string) => type === "Stack", typeMeta: () => ({}),
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
    selectedNode: () => selected, currentInspectorTab: "content", markDirty: vi.fn(), afterModelChange: vi.fn(),
    inlineEditing: false, caretToEdge: () => {},
  }) as {
    populateDynGroups(node: Part | null, tab: string): void;
    collectDynGroups(node: Part | null): Record<string, unknown>;
    inspectorFieldValue(node: Part | null, field: string): string | undefined;
    collectInspectorField(input: MiniNode): void;
    startInlineEdit(host: MiniNode, commit: (text: string) => void): boolean;
  };
  const inputs = document.querySelectorAll("#lg-studio-inspector [data-inspector-field]");
  for (const input of inputs) for (const type of ["input", "change"]) {
    input.addEventListener(type, () => controls.collectInspectorField(input));
  }
  function select(node: Part | null, tab = "content") {
    selected = node;
    find("[data-studio-panel]").hidden = tab !== "content";
    controls.populateDynGroups(node, tab);
    // populateInspector assigns built-in values AFTER setInspectorTab calls the slots.
    for (const input of inputs) input.value = controls.inspectorFieldValue(node, input.getAttribute("data-inspector-field")!) ?? "";
  }
  find('[data-scope-pill="section"]').addEventListener("click", () => select(null));
  async function pick(el: MiniNode, name: string) {
    button(el).click();
    const dialog = find("#lg-dyn-var-picker");
    expect(dialog.hasAttribute("open")).toBe(true);
    await settle();
    const choice = dialog.querySelectorAll("[data-dyn-var-list] button").find(option => option.textContent === name);
    expect(choice, name).toBeDefined();
    choice!.click();
    await settle();
  }
  return { document, find, root, field, button, format, frame, headline, subheadline, mirror, fetch, state, select, pick,
    region, surface, paint, preview: (field: MiniNode) => find(`[data-l1-preview-for="${field.id}"]`),
    commitInline(host: MiniNode, event: "keydown" | "blur") {
      const commit = vi.fn();
      expect(controls.startInlineEdit(host, commit)).toBe(true);
      host.appendChild(surface.createTextNode("!"));
      const key = event === "keydown" ? "Enter" : undefined;
      for (const callback of captures.get(event) ?? []) callback({ type: event, target: host, key });
      host.fire(event, { key });
      return commit.mock.calls;
    },
    save: () => controls.collectDynGroups(selected), visibilityChanged: () => observers.get(find("#lg-studio-inspector"))?.() };
}

it("decorates only eligible visible fields, once, with the shared picker's exact button", async () => {
  const ui = studio();
  const node = part({});
  ui.select(node);
  ui.select(node);
  ui.select(null);
  ui.select(null);
  await settle();
  expect(ui.root("vars").textContent).toContain("Variables in this part");
  expect(ui.root("vars_section").textContent).toContain("Variables in the headline");
  expect(studioDynClient()!.script).not.toMatch(/`|\$\{/);
  expect(ui.document.querySelectorAll("#lg-dyn-var-picker")).toHaveLength(1);
  const ids = ["lg-l1-f-label", "part-helper", "lg-section-headline", "lg-section-subheadline"];
  expect(ui.document.querySelectorAll("[data-dyn-var-target]").map(el => el.getAttribute("data-dyn-var-target")).sort())
    .toEqual([...ids].sort());
  for (const id of ids) {
    const el = ui.find("#" + id);
    const next = el.parentNode!.children[el.parentNode!.children.indexOf(el) + 1]!;
    const expected = miniDocument(renderVarPickerButton(id)).querySelector("button")!;
    expect(next.tagName).toBe("BUTTON");
    expect(Object.fromEntries(next.attrs)).toEqual(Object.fromEntries(expected.attrs));
    expect(next.textContent).toBe("+ Variable");
  }
  ui.select(node);
  ui.find("#extra").hidden = false;
  ui.visibilityChanged();
  expect(ui.button(ui.field("heading")).hidden).toBe(false);
  ui.find("#extra").hidden = true;
  ui.visibilityChanged();
  expect(ui.button(ui.field("heading")).hidden).toBe(true);
});

it("shares fresh picker keys across part fields, filters formats by type and prunes removed tokens", async () => {
  const ui = studio();
  ui.frame.value = "17";
  const node = part({ label: "Weight ", helper: "Date " });
  ui.select(node);
  const a = ui.field("label");
  const b = ui.field("helper");
  await ui.pick(a, weight.label);
  expect(a.value).toBe("Weight {{v:s1}}");
  expect(b.getAttribute("data-dyn-spans")).toBe(a.getAttribute("data-dyn-spans"));
  const numberSelect = ui.format("vars", "s1");
  expect(numberSelect.getAttribute("aria-label")).toBe("Format for Current weight");
  expect(numberSelect.querySelectorAll("option").map(option => option.textContent))
    .toEqual(FORMAT_DEFS.filter(def => def.for.includes("number")).map(def => def.label));
  expect(numberSelect.value).toBe("");
  numberSelect.value = "kg_lbs";
  numberSelect.fire("change");

  await ui.pick(b, today.label);
  expect(b.value).toBe("Date {{v:s2}}");
  expect(ui.format("vars", "s1").value).toBe("kg_lbs");
  const dateSelect = ui.format("vars", "s2");
  expect(dateSelect.getAttribute("aria-label")).toBe("Format for Today");
  expect(dateSelect.querySelectorAll("option").map(option => option.textContent))
    .toEqual(FORMAT_DEFS.filter(def => def.for.includes("date")).map(def => def.label));
  dateSelect.value = "date_md_long";
  dateSelect.fire("input");
  const spans = { s1: { var: weight.id, format: "kg_lbs" }, s2: { var: today.id, format: "date_md_long" } };
  expect(JSON.parse(a.getAttribute("data-dyn-spans")!)).toEqual(spans);
  expect(b.getAttribute("data-dyn-spans")).toBe(a.getAttribute("data-dyn-spans"));
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans } });
  // An answer row also reads the quote's answer list once (multi-choice marks).
  const urls = ui.fetch.mock.calls.map(([url]) => url);
  expect(urls.filter(url => !url.includes("answer_refs=1"))).toEqual(Array(3).fill(endpoint + "?quote_id=17"));
  expect(urls.filter(url => url.includes("answer_refs=1"))).toEqual([answerList("17")]);

  a.value = "answer:typed {{v:typed}}";
  a.fire("input");
  await settle();
  expect(ui.root("vars").querySelectorAll("[data-l1-span]").map(row => row.getAttribute("data-l1-span"))).toEqual(["s2"]);
  ui.format("vars", "s2").value = "";
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s2: { var: today.id } } } });
  b.value = "";
  b.fire("change");
  ui.save();
  expect(node.props).not.toHaveProperty("dyn");
});

it("keeps the two headline spans in the section, independently of part tokens with the same keys", async () => {
  const ui = studio();
  ui.find("#editor").setAttribute("data-lg-quote-id", "17");
  ui.select(null);
  await ui.pick(ui.headline, weight.label);
  await ui.pick(ui.subheadline, today.label);
  expect([ui.headline.value, ui.subheadline.value]).toEqual(["{{v:s1}}", "{{v:s2}}"]);
  ui.format("vars_section", "s2").value = "weekday";
  ui.format("vars_section", "s2").fire("change");
  const node = part({ label: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: today.id } } } } });
  ui.select(node);
  expect(ui.save().dyn).toEqual({ vars_section: { spans: { s1: { var: weight.id }, s2: { var: today.id, format: "weekday" } } } });
  ui.headline.value = "";
  ui.headline.fire("input");
  expect(ui.save().dyn).toEqual({ vars_section: { spans: { s2: { var: today.id, format: "weekday" } } } });
  ui.subheadline.value = "";
  ui.subheadline.fire("change");
  expect(ui.save()).not.toHaveProperty("dyn");
  expect(ui.state.dyn).not.toHaveProperty("vars_section");
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: today.id } } } });
});

it("opens the headline picker from part scope after the saved section spans have loaded", async () => {
  const saved = { s1: { var: weight.id, format: "dec1" } };
  const ui = studio("", { dyn: { vars_section: { spans: saved } } });
  ui.frame.value = "17";
  ui.headline.value = "Weight {{v:s1}}";
  ui.select(part({ label: "Part" }));
  expect(ui.root("vars_section").hidden).toBe(true);
  ui.button(ui.subheadline).click();
  const dialog = ui.find("#lg-dyn-var-picker");
  expect(dialog.hasAttribute("open")).toBe(false);
  await settle();
  expect(dialog.hasAttribute("open")).toBe(true);
  expect(ui.root("vars_section").hidden).toBe(false);
  dialog.querySelectorAll("[data-dyn-var-list] button").find(option => option.textContent === today.label)!.click();
  await settle();
  expect(ui.subheadline.value).toBe("{{v:s2}}");
  expect(ui.save().dyn).toEqual({ vars_section: { spans: { ...saved, s2: { var: today.id } } } });
});

it("rebinds reused fields after a selection change and preserves references in nested or hidden part text", async () => {
  const ui = studio();
  ui.frame.value = "17";
  const first = part({ label: "{{v:s1}}", nested: [{ caption: "{{v:deep}}" }], dyn: { other: { enabled: true }, vars: {
    spans: { s1: { var: today.id }, deep: { var: weight.id, format: "whole" }, unused: { var: today.id } },
  } } });
  const second = part({ helper: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: weight.id, format: "dec1" } } } } });
  ui.select(first);
  ui.select(second);
  await settle();
  expect(ui.format("vars", "s1").getAttribute("aria-label")).toBe("Format for Current weight");
  expect(ui.format("vars", "s1").value).toBe("dec1");
  ui.select(first);
  await settle();
  expect(ui.root("vars").querySelectorAll("[data-l1-span]")).toHaveLength(1);
  expect(ui.format("vars", "s1").getAttribute("aria-label")).toBe("Format for Today");
  ui.select(first, "style");
  ui.save();
  expect(first.props.dyn).toEqual({ other: { enabled: true }, vars: { spans: {
    s1: { var: today.id }, deep: { var: weight.id, format: "whole" },
  } } });
});

it("uses the button, enclosing quote, frame and URL in order and reuses each quote's labels", async () => {
  const ui = studio("?quote_id=16");
  const node = part({ label: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: weight.id } } } } });
  ui.frame.value = "17";
  ui.find("#editor").setAttribute("data-lg-quote-id", "18");
  ui.select(node);
  await settle();
  const button = ui.button(ui.field("label"));
  button.setAttribute("data-quote-id", "19");
  ui.select(node);
  await settle();
  button.removeAttribute("data-quote-id");
  ui.find("#editor").removeAttribute("data-lg-quote-id");
  ui.frame.fire("change");
  await settle();
  ui.frame.value = "18";
  ui.frame.fire("change");
  await settle();
  expect(ui.format("vars", "s1").getAttribute("aria-label")).toBe("Format for Renamed weight");
  ui.frame.value = "";
  ui.frame.fire("change");
  await settle();
  expect(button.getAttribute("data-quote-id")).toBe("16");
  await ui.pick(ui.field("helper"), today.label);
  ui.frame.value = "18";
  ui.frame.fire("change");
  await ui.pick(ui.field("helper"), "Renamed weight");
  expect(button.getAttribute("data-quote-id")).toBeNull();
  const urls = ui.fetch.mock.calls.map(([url]) => url);
  expect(urls.filter(url => !url.includes("answer_refs=1")))
    .toEqual(["18", "19", "17", "16", "16", "18"].map(id => endpoint + "?quote_id=" + id));
  expect(urls.filter(url => url.includes("answer_refs=1"))).toEqual(["18", "19", "17", "16"].map(answerList));
});

it("shows the quote hint and the entire closed format list when editing without a quote", async () => {
  const ui = studio();
  ui.select(part({ helper: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: weight.id, format: "kg_lbs" } } } } }));
  await settle();
  expect(ui.root("vars").textContent).toContain("Pick a quote above to see variable names");
  const select = ui.format("vars", "s1");
  expect(select.querySelectorAll("option").map(option => [option.value, option.textContent]))
    .toEqual(FORMAT_DEFS.map(def => [def.id === "as_is" ? "" : def.id, def.label]));
  expect(select.value).toBe("kg_lbs");
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("registers the section field with the component span validator and projection", () => {
  expect(dynSectionFields()).toEqual([sectionVarsField]);
  expect(sectionVarsField).toMatchObject({ lane: "l1", key: "vars_section", packs: ["l1"] });
  for (const value of [null, {}, { spans: {} }, { spans: { s1: { var: "typed" } } },
    { spans: { s1: { var: today.id, format: "month", extra: 1 }, s2: { var: weight.id } } }]) {
    expect(sectionVarsField.validate(value)).toEqual(varsOption.validate(value, {}));
    expect(sectionVarsField.project(value)).toEqual(varsOption.project(value, {}));
  }
});

const chipText = (el: MiniNode) => el.querySelectorAll("[data-l1-chip]").map(chip => chip.textContent);

it("shows the original id pick's name and units on another screen after its Analytics label changes", async () => {
  const ref = "answer:q_m6grid__homeowner_39aa48";
  const spans = { s1: { var: ref, format: "unit_visitor" } };
  const ui = studio("?quote_id=17", { dyn: { vars_section: { spans } } }, {
    headline: "Weight {{v:s1}}", components: [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }],
  }, [{ id: ref, label: "Weight", valueType: "number", units: { pair: "kg_lbs" } }]);
  ui.select(null);
  await settle();
  expect(chipText(ui.preview(ui.headline))).toEqual(["Weight · kg or lbs"]);
  expect(ui.format("vars_section", "s1").getAttribute("aria-label")).toBe("Format for Weight");
});

it("renders the headline, subheadline and nested parts with their own span maps on every canvas paint", async () => {
  const headline = "You can reach your goal of {{v:s1}} by {{v:s2}}";
  const spans = { s1: { var: goal.id, format: "unit_visitor" }, s2: { var: target.id, format: "date_md_long" } };
  const components: LeadgenComponentNode[] = [
    { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" },
    { type: "NumberInputQuestion", question_id: "mass", question_key: "goal", internal_field: "mass",
      props: { dyn: { units: { pair: "kg_lbs" } } } },
    { type: "Stack", question_id: "stack", children: [
      { type: "TextBlock", question_id: "note", props: { role: "body", text: "{{v:s1}} / {{v:s1}} <b> {{v:gone}}",
        dyn: { vars: { spans: { s1: { var: weight.id, format: "kg_lbs" } } } } } },
    ] },
  ];
  const ui = studio("?quote_id=17", { dyn: { vars_section: { spans } } },
    { components, headline, subheadline: "By {{v:s2}}" });
  ui.select(null);
  await settle();
  const title = () => ui.region.querySelector('[data-question-id="title"]')!;
  const note = () => ui.region.querySelector('[data-question-id="note"]')!;
  expect(chipText(title())).toEqual(["Goal weight · kg or lbs", "Target date · March 1"]);
  expect(title().textContent).toBe("You can reach your goal of Goal weight · kg or lbs by Target date · March 1");
  expect(chipText(ui.region.querySelector('[data-question-id="subtitle"]')!)).toEqual(["Target date · March 1"]);
  expect(chipText(note())).toEqual(["Current weight · kg shown in lbs", "Current weight · kg shown in lbs", "Unavailable variable"]);
  expect(note().textContent).toContain(" <b> ");
  expect(note().querySelector("b")).toBeNull();
  expect(ui.region.querySelector(".lg-content")!.textContent).not.toContain("{{v:");
  expect(ui.preview(ui.headline).textContent).toBe("Shows as: " + title().textContent);
  expect(ui.preview(ui.mirror).textContent).toBe(ui.preview(ui.headline).textContent);
  expect(ui.headline.value).toBe(headline);
  const march = ui.format("vars_section", "s2");
  march.value = "weekday";
  march.fire("change");
  await settle();
  expect(chipText(title())[1]).toBe("Target date · Monday");
  expect(chipText(ui.preview(ui.subheadline))).toEqual(["Target date · Monday"]);
  ui.paint();
  await settle();
  expect(chipText(title())).toEqual(["Goal weight · kg or lbs", "Target date · Monday"]);
  ui.frame.value = "18";
  ui.frame.fire("change");
  await settle();
  expect(chipText(note())[0]).toBe("Renamed weight · kg shown in lbs");
  expect(ui.fetch.mock.calls.filter(([url]) => url === endpoint + "?quote_id=17")).toHaveLength(1);
});

it("updates a field's Shows as line on insertion, format changes, selection and token removal", async () => {
  const ui = studio("?quote_id=17");
  const first = part({ helper: "Your goal: " });
  ui.select(first);
  const field = ui.field("helper");
  await ui.pick(field, goal.label);
  const line = ui.preview(field);
  expect(line.textContent).toBe("Shows as: Your goal: Goal weight · As is");
  const select = ui.format("vars", "s1");
  select.value = "dec1";
  select.fire("input");
  field.value += " then {{v:s1}}";
  field.fire("input");
  await settle();
  expect(chipText(line)).toEqual(["Goal weight · 1 decimal", "Goal weight · 1 decimal"]);
  expect(field.value).toBe("Your goal: {{v:s1}} then {{v:s1}}");
  ui.select(part({ helper: "Same key: {{v:s1}}", dyn: { vars: { spans: { s1: { var: target.id, format: "year" } } } } }));
  await settle();
  expect(line.textContent).toBe("Shows as: Same key: Target date · 2027");
  field.value = "All done";
  field.fire("change");
  expect(line.hidden).toBe(true);
  expect(ui.save()).not.toHaveProperty("dyn");
  expect(first.props.helper).toBe("Your goal: {{v:s1}} then {{v:s1}}");
});

it("stores the countdown format on timer insertion and honors later format choices", async () => {
  const ui = studio("?quote_id=17");
  const node = part({ label: "Time left " });
  ui.select(node);
  await ui.pick(ui.field("label"), timer.label);
  ui.save();
  const window = new EventTarget() as EventTarget & {
    [GLOBAL_TEXT]: { fill(raw: string, spans: Record<string, VarSpan>): string };
  };
  const visitor = runInNewContext(LG_DYN_ENGINE_JS + "\n" + LG_DYN_PACKS.l1!.js + "\nwindow.__LG_DYN__", {
    window, document: miniDocument("<html lang='en-US'><body></body></html>"), HTMLElement: MiniNode, CustomEvent,
  });
  visitor.c("boot", {
    config: { quote_id: "test", sections: [], dyn: { quote: { variables: { timers: [{ id: "t1", start: "offer", seconds: 424 }] } } } },
    current: () => 0, answers: () => ({}),
  });
  const rendered = () => {
    const dyn = node.props.dyn as { vars: { spans: Record<string, VarSpan> } };
    return window[GLOBAL_TEXT].fill(String(node.props.label), dyn.vars.spans);
  };
  expect(rendered()).toBe("Time left 07:04");
  expect(ui.format("vars", "s1").value).toBe("mmss");
  expect(chipText(ui.preview(ui.field("label")))).toEqual(["Offer timer · 07:04"]);
  ui.format("vars", "s1").value = "minutes";
  ui.format("vars", "s1").fire("change");
  ui.save();
  expect(rendered()).toBe("Time left 8 min");
  ui.select(null);
  await ui.pick(ui.headline, timer.label);
  expect(ui.save().dyn).toEqual({ vars_section: { spans: { s1: { var: timer.id, format: "mmss" } } } });
});

it.each(["keydown", "blur"] as const)("keeps picked spans when the Studio commits an inline edit on %s", async event => {
  const ui = studio("?quote_id=17", undefined, { headline: "", components: [
    { type: "TextBlock", question_id: "note", props: { role: "body", text: "By {{v:s1}}",
      dyn: { vars: { spans: { s1: { var: target.id, format: "date_md_long" } } } } } },
  ] });
  await settle();
  const note = ui.region.querySelector('[data-question-id="note"]')!;
  expect(chipText(note)).toEqual(["Target date · March 1"]);
  expect(ui.commitInline(note, event)).toEqual([["By {{v:s1}}!"]]);
});

it("ships the Studio group scripts as ES5 and ASCII", () => {
  expect(studioDynClient()!.script).not.toMatch(/[^\x00-\x7f]|=>|\b(?:const|let|async|await)\b/);
});

it("updates saved headline chips when section settings arrive while a part is selected", async () => {
  let release!: () => void;
  const sectionLoaded = new Promise<void>(resolve => { release = resolve; });
  const spans = { s1: { var: target.id, format: "date_md_long" } };
  const ui = studio("?quote_id=17", { dyn: { vars_section: { spans } } }, {
    sectionLoaded, headline: "By {{v:s1}}", components: [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    ],
  });
  ui.select(part({ label: "Part" }));
  await settle();
  release();
  await vi.waitFor(() => {
    expect(chipText(ui.preview(ui.headline))).toEqual(["Target date · March 1"]);
    expect(chipText(ui.region)).toEqual(["Target date · March 1"]);
  });
  expect(ui.fetch.mock.calls.filter(([url]) => url.endsWith("/sections/saved"))).toHaveLength(1);
});

it("uses a question's own spans for its label, native placeholder and helper on the canvas", async () => {
  const spans = { s1: { var: target.id, format: "date_md_short" } };
  const ui = studio("?quote_id=17", undefined, { headline: "", components: [
    { type: "FreeTextQuestion", question_id: "name", question_key: "name", internal_field: "first_name",
      props: { label: "Before {{v:s1}}", placeholder: "After {{v:s1}}", helper: "By {{v:s1}}", dyn: { vars: { spans } } } },
  ] });
  await settle();
  expect(chipText(ui.region)).toEqual(Array(3).fill("Target date · Mar 1"));
  expect(ui.region.querySelector("input")!.getAttribute("placeholder")).not.toContain("{{v:");
  expect(ui.region.querySelector(".lg-content")!.textContent).toContain("After Target date · Mar 1");
});

it("uses ready-made labels in the canvas and field preview without a selected quote", async () => {
  const props = { text: "Date: {{v:s1}}", role: "body", dyn: { vars: { spans: { s1: { var: today.id, format: "month" } } } } };
  const node = { type: "TextBlock" as const, question_id: "note", props };
  const ui = studio("", undefined, { headline: "", components: [node] });
  ui.select(part({ label: props.text, dyn: props.dyn }));
  await settle();
  expect(chipText(ui.region)).toEqual(["Today · March"]);
  expect(chipText(ui.preview(ui.field("label")))).toEqual(["Today · March"]);
  expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([endpoint]);
});

// R7-216 "A note shows when the answer list cannot load": without it only the list formats are missing.
it("says so when the answer list can't load, and offers the list formats after reload", async () => {
  const ui = studio("?inspector=2");
  ui.frame.value = "17";
  const node = part({ label: "Goal {{v:s1}} {{v:s2}}", dyn: { vars: { spans: { s1: { var: goal.id }, s2: { var: today.id } } } } });
  const load = ui.fetch.getMockImplementation()!;
  ui.fetch.mockImplementation(async url => url.includes("answer_refs=1") ? new Response(null, { status: 503 }) : load(url));
  ui.select(node);
  await settle();
  const note = "Not loaded. Reload the page.";
  const notes = (page: typeof ui) => page.document.querySelectorAll('[role="status"]').filter(el => el.textContent === note);
  expect(notes(ui)).toHaveLength(1);
  expect(ui.format("vars", "s1").querySelectorAll("option").map(option => option.value)).not.toContain("list");
  expect(ui.format("vars", "s2").querySelectorAll("option").map(option => option.value)).toContain("month");
  const reloaded = studio("?inspector=2", undefined, undefined, [{ ...goal, multiChoice: true }]);
  reloaded.frame.value = "17";
  reloaded.select(node);
  await settle();
  expect(notes(reloaded)).toHaveLength(0);
  expect(reloaded.format("vars", "s1").querySelectorAll("option").map(option => option.value)).toContain("list");
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: goal.id }, s2: { var: today.id } } } });
});
