import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { FORMAT_DEFS, formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, validateVisualProps, type VisualKind, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// Exercise the real browser formatter in Vitest. Its DOM declarations belong
// to the runtime typecheck, while this Studio suite also typechecks as a Worker.
const { fillText, formatForRef } = await vi.importActual<{
  fillText(raw: string, spans: Record<string, VarSpan>, resolve: (ref: string) => unknown): string;
  formatForRef(value: unknown, format: string | undefined, ref: string, resolve: (ref: string) => unknown): string;
}>("../src/public/leadgen/dynamic/l1/client/fill");

type Props = VisualProps & { dyn?: { vars: { spans: Record<string, VarSpan> }; design?: unknown } };
type Visual = { type: "Visual"; props: Props };
const prefix = "lg-l6-detail-";
const kinds: VisualKind[] = ["line", "bars", "scale", "ring", "cycle"];
const variables = [
  { id: "answer:route", label: "Walking route", valueType: "text" },
  { id: "answer:weight", label: "Current weight", valueType: "number" },
  { id: "ready:today", label: "Today", valueType: "date" },
  { id: "calc:goal", label: "Weekly goal", valueType: "number" },
];
const routeChoices = [
  { label: "Hills", value: "hills" }, { label: "Coastal trail", value: "beach, park" }, { label: "Six", value: 6 },
];

async function loadPickerData(url: string) {
  if (url.startsWith("/api/admin/leadgen/dyn/l6/condition-choices?")) {
    return Response.json({ choices: { "answer:route": routeChoices } });
  }
  return Response.json({ groups: [{ group: "Variables",
    items: url.endsWith("=17") ? variables.map(v => ({ ...v, label: "Cycling " + v.label })) : variables,
  }] });
}

// Supply the native input APIs used by the actual picker and date controls.
function nativeInput(el: MiniNode) {
  Object.defineProperty(el, "valueAsNumber", { get: () => Date.parse(el.value + "T00:00:00Z") });
  return Object.assign(el, {
    readOnly: el.hasAttribute("readonly"), selectionStart: 0, selectionEnd: 0,
    setRangeText(text: string, start: number, end: number) {
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    },
    insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      const parent = el.parentNode!;
      sibling.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
    },
    dispatchEvent(event: Event) {
      if (event.bubbles) return !el.fire(event.type).defaultPrevented;
      for (const fn of el.listeners.get(event.type) ?? []) {
        fn.call(el, { type: event.type, target: el, defaultPrevented: false,
          preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() });
      }
      return !event.defaultPrevented;
    },
  });
}

class NoopObserver { observe() {} disconnect() {} takeRecords() { return []; } }

function studio(props: Props = defaultVisualProps("line"), load: (url: string) => Promise<Response> = loadPickerData,
  withNativeText = false, openingQuote?: string) {
  ensureDynamicRegistered();
  const document = miniDocument(`<body><main data-lg-quote-id="17">
    <select data-frame-pick-quote><option value="42">Walking</option><option value="17">Cycling</option></select>
    <aside id="lg-studio-inspector"><div data-studio-panel="content">
    ${withNativeText ? '<input id="native-label" type="text" data-inspector-field="label">' : ""}${studioDynInspectorPanels().content}</div></aside>
    </main></body>`);
  const location = new URL("https://studio.example/admin/leadgen/sections/walk/edit");
  if (openingQuote) {
    location.searchParams.set("quote_id", openingQuote);
    document.querySelector("main")!.removeAttribute("data-lg-quote-id");
    document.querySelector("[data-frame-pick-quote]")!.value = "";
  }
  const root = document.querySelector('[data-dyn-group="l6_visual_kind"]')!;
  const controls = new Map(document.querySelectorAll("input,select").map(el => [el.id, nativeInput(el)]));
  const native = controls.get("native-label");
  if (native) Object.assign(native, { type: "text", getClientRects: () => [native.getBoundingClientRect()] });
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open"),
    });
    return el;
  };
  const fetch = vi.fn(load);
  // Run both registrations and the Studio's real populate, edit and save dispatch.
  const client = runInNewContext(`(function () {
    ${studioDynClient()!.script}
    return { populate: populateDynGroups, collect: collectDynGroups };
  }())`, {
    // The merged variables group watches the inspector; the mini DOM has no observer of its own.
    document, window: { location }, URLSearchParams, Event, fetch, state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone, MutationObserver: NoopObserver,
    cleanupEmpty: (target: Record<string, object>, key: string) => {
      if (target[key] && !Object.keys(target[key]!).length) delete target[key];
    },
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  }) as { populate(node: Visual, tab: string): void; collect(node: Visual): void };
  const node: Visual = { type: "Visual", props };
  client.populate(node, "content");

  const field = (key: string) => controls.get(prefix + key)!;
  function edit(key: string, value: string) {
    field(key).value = value;
    field(key).fire("input");
    field(key).fire("change");
  }
  function check(key: string, on: boolean) {
    field(key).checked = on;
    field(key).fire("change");
  }
  function choose(key: string, ...labels: string[]) {
    const select = field(key);
    expect(select.tagName).toBe("SELECT");
    const options = select.querySelectorAll("option");
    const picked = labels.map(label => {
      const option = options.find(el => el.textContent === label);
      expect(option, label).toBeDefined();
      expect(option!.disabled).toBe(false);
      return option!;
    });
    if (!select.hasAttribute("multiple")) {
      expect(picked).toHaveLength(1);
      select.value = picked[0]!.value;
    }
    for (const option of options) Object.assign(option, { selected: picked.includes(option) });
    select.fire("input");
    select.fire("change");
  }
  function radio(name: string, value: string) {
    const id = name === "kind" ? "lg-l6-kind" : prefix + name;
    for (const el of document.querySelectorAll(`[name="${id}"]`)) el.checked = el.value === value;
    controls.get(id + "-" + value)!.fire("input");
    controls.get(id + "-" + value)!.fire("change");
  }
  function block(kind: VisualKind) { return root.querySelector(`[data-l6-details="${kind}"]`)!; }
  function action(kind: VisualKind, which: string, position?: number) {
    const scope = position ? block(kind).querySelector(`[data-l6-row="${position}"]`)! : block(kind);
    return scope.querySelector(`[data-l6-list-action="${which}"]`)!;
  }
  async function pickInput(input: MiniNode, label: string, start = input.value.length, end = start) {
    Object.assign(input, { selectionStart: start, selectionEnd: end });
    document.querySelector(`[data-dyn-var-target="${input.id}"]`)!.click();
    const dialog = document.querySelector("dialog")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    const option = await vi.waitFor(() => {
      const found = dialog.querySelectorAll("[data-dyn-var-list] button").find(el => el.textContent === label);
      expect(found).toBeDefined();
      return found!;
    }, { interval: 1 });
    option.click();
    expect(dialog.hasAttribute("open")).toBe(false);
  }
  function pick(key: string, label: string, start = field(key).value.length, end = start) {
    return pickInput(field(key), label, start, end);
  }
  function visible() {
    return root.querySelectorAll("[data-l6-details]").filter(el => !el.hidden).map(el => el.getAttribute("data-l6-details"));
  }
  return { root, node, field, edit, check, choose, radio, pick, pickInput, action, block, visible, fetch, client,
    save: () => client.collect(node), document };
}

it("registers Visual details immediately after Visual and gives every picker its own labelled input", () => {
  const ui = studio();
  const groups = dynInspectorGroups();
  const group = groups[groups.findIndex(g => g.key === "l6_visual") + 1]!;
  expect(group).toMatchObject({ lane: "l6", key: "l6_visual_kind", target: { kind: "component", forTypes: ["Visual"] },
    tab: "content", title: "Visual details" });
  expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`|<\/script/i);
  const ids = ui.document.querySelectorAll("input[id],select[id]").map(input => input.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const button of ui.root.querySelectorAll("[data-dyn-var-target]")) {
    const id = button.getAttribute("data-dyn-var-target")!;
    expect(button.textContent).toBe("+ Variable");
    const input = ui.root.querySelector("#" + id)!;
    expect(ui.root.querySelector(`label[for="${id}"]`)).not.toBeNull();
    expect(input.hasAttribute("readonly")).toBe(input.hasAttribute("data-dyn-pick-only"));
    expect(input.hasAttribute("data-dyn-pick-only") || input.hasAttribute("data-l6-span-text")).toBe(true);
  }
  expect(ui.block("scale").textContent).toContain("Starts at");
  expect(ui.field("zone-1-tone").querySelectorAll("option").map(el => el.textContent)).toEqual(["Automatic", "Good", "Middle", "Bad", "Highlight"]);
  expect(ui.field("node-1-op").querySelectorAll("option").map(el => el.textContent)).toEqual(
    ["is", "is not", "is one of", "includes any of", "more than", "less than"]);
});

it.each([
  { id: "lg-l6-start-var", label: "Current weight", ref: "answer:weight" },
  { id: "lg-l6-detail-from-date-var", label: "Today", ref: "ready:today" },
])("uses the opening quote for $id when the preview is clear", async ({ id, label, ref }) => {
  const ui = studio(defaultVisualProps("line"), loadPickerData, true, "17");
  ui.document.querySelector('[data-dyn-var-target="native-label"]')!.click();
  const dialog = ui.document.querySelector("dialog")!;
  await vi.waitFor(() => expect(dialog.querySelector("[data-dyn-var-list]")!.textContent).toContain("Cycling " + label));
  dialog.querySelector("[data-dyn-var-close]")!.click();
  const input = ui.document.getElementById(id)!;
  const preview = ui.document.querySelector("[data-frame-pick-quote]")!;
  for (const selection of ["", "42", ""]) {
    preview.value = selection;
    preview.fire("change");
    ui.fetch.mockClear();
    await ui.pickInput(input, selection ? label : "Cycling " + label);
    expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/variables?quote_id=" + (selection || "17"));
    expect(ui.document.querySelector("[data-dyn-var-note]")!.hidden).toBe(true);
  }
  ui.save();
  const value = id === "lg-l6-start-var" ? ui.node.props.start : ui.node.props.line!.from_date;
  expect(value).toMatchObject({ var: ref });
});

it("saves only the newly selected kind's settings and keeps shared values that still apply", () => {
  const props: Props = defaultVisualProps("line");
  props.start = { var: "answer:weight" };
  props.end = { num: 0 };
  props.title = "Forecast";
  props.fill = { mode: "time", seconds: 9, show: "number", messages: ["Next {{v:m}}"] };
  props.dyn = { vars: { spans: { m: { var: "answer:goal" } } } };
  props.line!.callout = { point: "end", text: "Goal" };
  const ui = studio(props);
  const common = structuredClone({ title: props.title, fill: props.fill, dyn: props.dyn });
  ui.radio("kind", "ring");
  ui.save();
  expect(ui.node.props).toEqual({ ...defaultVisualProps("ring"), ...common, end: { num: 0 } });
  for (const kind of ["bars", "cycle", "scale", "line"] as const) {
    ui.radio("kind", kind);
    ui.save();
    const expected = { ...defaultVisualProps(kind), ...common };
    if (kind === "line") expected.start = { num: 50 }; // Shared with the preceding scale.
    expect(ui.node.props).toEqual(expected);
    const visibleValues = ui.document.querySelectorAll("[data-l6-value]").filter(row => !row.hidden)
      .map(row => row.getAttribute("data-l6-value"));
    expect(visibleValues).toEqual(["start", "end", "min", "max"].filter(key => Object.hasOwn(expected, key)));
    if (kind === "scale") {
      for (const [key, value] of [["min", "-3"], ["max", "15"]] as const) {
        const bound = ui.document.getElementById("lg-l6-" + key + "-num")!;
        bound.value = value;
        bound.fire("input");
      }
      expect(ui.node.props).toMatchObject({ min: { num: -3 }, max: { num: 15 } });
    }
  }
});

it.each(kinds)("opens and saves %s defaults with zero validation issues", kind => {
  const ui = studio(defaultVisualProps(kind));
  // W3: the ring has its own details (centre emoji or picture, word under the number).
  expect(ui.visible()).toEqual([kind]);
  expect(ui.root.querySelector(".studio-panel-eyebrow")!.hidden).toBe(false);
  ui.save();
  expect(ui.node.props).toEqual(defaultVisualProps(kind));
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

it("follows the main Kind control immediately and flushes only the selected Visual's details", () => {
  const ui = studio();
  ui.radio("kind", "bars");
  expect(ui.visible()).toEqual(["bars"]);
  expect(ui.node.props).toEqual(defaultVisualProps("bars"));
  ui.edit("bar-1-label", "North");
  const other: Visual = { type: "Visual", props: { ...defaultVisualProps("bars"),
    bars: { direction: "up", shares: true, items: [{ label: "South", value: { num: -4 } }] } } };
  ui.client.populate(other, "content");
  expect(ui.field("bar-1-label").value).toBe("South");
  ui.edit("bar-1-label", "East");
  ui.client.populate(ui.node, "content");
  expect(ui.field("bar-1-label").value).toBe("North");
  for (const kind of ["cycle", "ring", "line", "bars"] as const) {
    ui.radio("kind", kind);
    expect(ui.visible()).toEqual([kind]);
    ui.save();
    expect(ui.node.props).toEqual(defaultVisualProps(kind));
    expect(ui.node.props).not.toHaveProperty(kind === "bars" ? "line" : "bars");
  }
  expect(other.props.bars).toEqual({ direction: "up", shares: true, items: [{ label: "East", value: { num: -4 } }] });
});

it("models calendar dates at UTC midnight, preserves existing epochs, and replaces dates with quote-scoped picks", async () => {
  const props = defaultVisualProps("line");
  const noon = Date.UTC(2024, 1, 29, 12, 30);
  props.line!.from_date = { num: noon };
  const ui = studio(props);
  expect(ui.field("from-date").value).toBe("2024-02-29");
  ui.save();
  expect(props.line!.from_date).toEqual({ num: noon });
  ui.edit("to-date", "1970-01-01");
  expect(props.line!.to_date).toEqual({ num: 0 });
  await ui.pick("from-date-var", "Today");
  expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/variables?quote_id=42");
  expect(props.line!.from_date).toEqual({ var: "ready:today" });
  expect(ui.field("from-date").value).toBe("");
  const reopened = studio(structuredClone(props));
  const dateRow = reopened.field("from-date").closest("[data-l6-value-pair]")!;
  await vi.waitFor(() => expect(dateRow.textContent).toContain("Today"), { interval: 1 });
  reopened.edit("from-date", "1969-12-31");
  expect(reopened.node.props.line!.from_date).toEqual({ num: -86_400_000 });
  expect(reopened.field("from-date-var").value).toBe("");
  reopened.edit("from-date", "");
  expect(reopened.node.props.line).not.toHaveProperty("from_date");
  ui.radio("shape", "steps");
  ui.edit("points", "12");
  ui.radio("labels", "every");
  ui.check("area", true);
  ui.check("gradient", true);
  expect(props.line).toMatchObject({ shape: "steps", labels: "every", points: 12, area: true, gradient: true });
  ui.radio("shape", "straight");
  ui.radio("labels", "none");
  ui.edit("points", "2");
  ui.save();
  expect(props.line).toMatchObject({ shape: "straight", labels: "none", points: 2 });
  expect(ui.node.props.dyn).toBeUndefined();
  expect(validateVisualProps(props)).toEqual([]);
});

it("edits numbered and last-point annotations, shares spans with messages, and omits each annotation when off", async () => {
  const base = defaultVisualProps("line");
  const ui = studio({ ...base, fill: { ...base.fill, messages: ["Since {{v:s1}}", "Offer ends {{v:s2}}"] },
    dyn: { vars: { spans: { s1: { var: "ready:today", format: "date" } } }, design: { radius: 0 } } });
  ui.edit("zone", "end");
  ui.edit("zone-text", "Goal ");
  // Another inspector can reserve a key after this group was populated. A
  // message uses it, so Save keeps it (L1 drops spans no setting references).
  ui.node.props.dyn!.vars.spans.s2 = { var: "timer:offer", format: "short" };
  await ui.pick("zone-text", "Weekly goal");
  ui.edit("callout", "point");
  ui.edit("callout-point", "1");
  await ui.pick("callout-text", "Walking route");
  const { zone, callout } = ui.node.props.line!;
  expect(zone).toEqual({ after: "end", label: "Goal {{v:s3}}" });
  expect(callout).toEqual({ point: 0, text: "{{v:s4}}" });
  const input = ui.field("callout-text");
  input.setAttribute("data-dyn-spans", JSON.stringify({ ...JSON.parse(input.getAttribute("data-dyn-spans")!), unused: { var: "answer:unused" } }));
  ui.save();
  const spans = ui.node.props.dyn!.vars.spans;
  expect(spans).toEqual({ s1: { var: "ready:today", format: "date" }, s2: { var: "timer:offer", format: "short" },
    s3: { var: "calc:goal" }, s4: { var: "answer:route", format: "words" } });
  expect(ui.node.props.dyn!.design).toEqual({ radius: 0 });
  expect(fillSpans(zone!.label, spans, ref => ref)).toBe("Goal calc:goal");
  expect(fillSpans(callout!.text, spans, ref => ref)).toBe("answer:route");
  const reopened = studio(structuredClone(ui.node.props));
  expect(reopened.field("zone-text").value).toBe(zone!.label);
  expect(reopened.field("callout-point").value).toBe("1");
  reopened.edit("zone", "point");
  reopened.edit("zone-point", "3");
  reopened.edit("callout", "end");
  expect(reopened.node.props.line).toMatchObject({ zone: { after: 2 }, callout: { point: "end" } });
  reopened.edit("zone", "off");
  expect(reopened.node.props.line).not.toHaveProperty("zone");
  expect(reopened.node.props.line).toHaveProperty("callout");
  reopened.edit("callout", "off");
  reopened.save();
  expect(reopened.node.props.line).toEqual(defaultVisualProps("line").line);
  // The zone and callout are off, so only the message spans are still referenced.
  expect(reopened.node.props.dyn!.vars.spans).toEqual({ s1: spans.s1, s2: spans.s2 });
  expect(validateVisualProps(reopened.node.props)).toEqual([]);
});

it("preserves stored point indices on open and fits edited point numbers to the chosen count", () => {
  const props = defaultVisualProps("line");
  props.line!.zone = { after: 8, label: "Later" };
  const ui = studio(props);
  ui.save();
  expect(props.line!.zone.after).toBe(8);
  expect(ui.field("zone-point").value).toBe("9");
  ui.edit("points", "27");
  expect(ui.field("points").value).toBe("12");
  ui.edit("zone-point", "22");
  expect(ui.field("zone-point").value).toBe("12");
  expect(props.line!.zone.after).toBe(11);
  ui.edit("points", "0");
  expect(ui.field("points").value).toBe("2");
  expect(ui.field("zone-point").value).toBe("2");
  expect(props.line!.zone.after).toBe(1);
  expect(validateVisualProps(props)).toEqual([]);
});

it("restores saved text chips for the selected quote without reviving an old span from a hidden field", async () => {
  const base = defaultVisualProps("line");
  const ui = studio({ ...base, line: { ...base.line!, zone: { after: "end", label: "Next {{v:s1}}" } },
    dyn: { vars: { spans: { s1: { var: "answer:route" } } } } });
  const label = ui.field("zone-text").closest("[data-l6-text-row]")!;
  await vi.waitFor(() => expect(label.querySelector(".badge")?.textContent).toBe("Walking route"), { interval: 1 });
  ui.edit("zone", "off");
  const quote = ui.document.querySelector("[data-frame-pick-quote]")!;
  quote.value = "17";
  quote.fire("change");
  ui.node.props.dyn!.vars.spans.s1 = { var: "calc:goal", format: "number" };
  ui.check("area", true);
  ui.edit("zone", "end");
  await vi.waitFor(() => expect(label.querySelector(".badge")?.textContent).toBe("Cycling Weekly goal"), { interval: 1 });
  expect(ui.node.props.dyn!.vars.spans.s1).toEqual({ var: "calc:goal", format: "number" });
  expect(ui.node.props.line!.zone!.label).toBe("Next {{v:s1}}");
});

it("adds, moves and removes whole bars with their label spans and picked or numeric values", async () => {
  const ui = studio(defaultVisualProps("bars"));
  ui.radio("direction", "up");
  ui.check("shares", true);
  expect(ui.action("bars", "remove", 1).disabled).toBe(true);
  ui.edit("bar-1-label", "First");
  ui.edit("bar-1-value", "0");
  ui.action("bars", "add").click();
  ui.edit("bar-2-label", "Route ");
  await ui.pick("bar-2-label", "Walking route");
  await ui.pick("bar-2-value-var", "Weekly goal");
  ui.action("bars", "add").click();
  ui.edit("bar-3-label", "Last");
  ui.edit("bar-3-value", "-1.25");
  const [first, route, last] = structuredClone(ui.node.props.bars!.items);
  expect(route).toEqual({ label: "Route {{v:s1}}", value: { var: "calc:goal" } });
  expect(ui.action("bars", "up", 1).disabled).toBe(true);
  expect(ui.action("bars", "down", 3).disabled).toBe(true);
  ui.action("bars", "down", 2).click();
  expect(ui.node.props.bars!.items).toEqual([first, last, route]);
  ui.action("bars", "up", 2).click();
  ui.action("bars", "remove", 2).click();
  expect(ui.node.props.bars).toEqual({ direction: "up", shares: true, items: [last, route] });
  expect(ui.node.props.dyn!.vars.spans).toEqual({ s1: { var: "answer:route", format: "words" } });
  expect(ui.field("bar-2-value").value).toBe("");
  ui.edit("bar-2-value", "0");
  expect(ui.field("bar-2-value-var").value).toBe("");
  expect(ui.node.props.bars!.items[1]!.value).toEqual({ num: 0 });
  for (let i = 2; i < 9; i++) ui.action("bars", "add").click();
  expect(ui.action("bars", "add").disabled).toBe(true);
  expect(ui.node.props.bars!.items).toHaveLength(8);
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

it("stores ascending scale limits, optional colour and picked labels while keeping the Starts at marker", async () => {
  const ui = studio({ ...defaultVisualProps("scale"), start: { var: "calc:goal" } });
  expect(ui.action("scale", "remove", 2).disabled).toBe(true);
  ui.edit("zone-1-upto", "0");
  ui.edit("zone-1-tone", "good");
  ui.edit("zone-2-upto", "8.75");
  ui.edit("zone-2-tone", "mid");
  ui.edit("zone-2-label", "");
  await ui.pick("zone-2-label", "Weekly goal");
  ui.edit("you-label", "You chose ");
  await ui.pick("you-label", "Walking route");
  ui.action("scale", "add").click();
  ui.edit("zone-3-tone", "highlight");
  expect(ui.node.props.scale).toEqual({ zones: [
    { upto: 0, label: "Low", tone: "good" }, { upto: 8.75, label: "{{v:s1}}", tone: "mid" },
    { upto: 9.75, label: "", tone: "highlight" },
  ], you_label: "You chose {{v:s2}}" });
  ui.edit("zone-3-tone", "bad");
  ui.edit("zone-1-tone", "");
  ui.action("scale", "remove", 2).click();
  expect(ui.node.props.scale!.zones).toEqual([{ upto: 0, label: "Low" }, { upto: 9.75, label: "", tone: "bad" }]);
  for (let i = 2; i < 7; i++) ui.action("scale", "add").click();
  expect(ui.node.props.scale!.zones).toHaveLength(6);
  expect(ui.action("scale", "add").disabled).toBe(true);
  ui.save();
  expect(ui.node.props.start).toEqual({ var: "calc:goal" });
  // Removing zone 2 removed the only setting that used s1, so Save drops it.
  expect(ui.node.props.dyn!.vars.spans).toEqual({ s2: { var: "answer:route", format: "words" } });
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

it("builds cycle comparisons with picked variables, list or scalar targets and an explicit return to Always", async () => {
  const ui = studio(defaultVisualProps("cycle"));
  const row = ui.block("cycle").querySelector('[data-l6-row="1"]')!;
  expect(row.querySelector("[data-l6-comparison]")!.hidden).toBe(true);
  expect(ui.action("cycle", "remove", 1).disabled).toBe(true);
  ui.radio("reveal", "all");
  ui.edit("node-1-label", "");
  await ui.pick("node-1-label", "Weekly goal");
  await ui.pick("node-1-var", "Walking route");
  expect(row.querySelector("[data-l6-comparison]")!.hidden).toBe(false);
  for (const op of ["in", "has_any", "eq", "neq", "gt", "lt"]) {
    const list = op === "in" || op === "has_any";
    ui.edit("node-1-op", op);
    expect(ui.field("node-1-value").hasAttribute("multiple")).toBe(list);
    ui.choose("node-1-value", ...(list ? ["Hills", "Coastal trail"] : ["Six"]));
    expect(ui.node.props.cycle!.nodes[0]).toEqual({ label: "{{v:s1}}",
      lit: { var: "answer:route", op, value: list ? ["hills", "beach, park"] : 6 } });
  }
  row.querySelector("[data-l6-always]")!.click();
  expect(ui.node.props.cycle!.nodes[0]!.lit).toEqual({ always: true });
  expect(row.querySelector("[data-l6-comparison]")!.hidden).toBe(true);
  for (let i = 3; i < 9; i++) ui.action("cycle", "add").click();
  expect(ui.action("cycle", "add").disabled).toBe(true);
  expect(ui.node.props.cycle!.nodes).toHaveLength(8);
  ui.action("cycle", "remove", 2).click();
  expect(ui.node.props.cycle!.nodes[1]!.label).toBe("Finish");
  expect(ui.node.props.cycle!.reveal).toBe("all");
  expect(ui.node.props.dyn!.vars.spans).toEqual({ s1: { var: "calc:goal" } });
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

it("keeps existing numeric and mixed-list condition targets through unrelated edits and reopening", () => {
  const props = defaultVisualProps("cycle");
  props.cycle!.nodes[0]!.lit = { var: "answer:route", op: "in", value: [0, "north, west", "007"] };
  props.cycle!.nodes[1]!.lit = { var: "calc:goal", op: "gt", value: 0 };
  const before = structuredClone(props.cycle!.nodes);
  const ui = studio(props);
  expect(ui.field("node-1-value").querySelectorAll("option").filter(el => (el as MiniNode & { selected: boolean }).selected)
    .map(el => el.value)).toEqual(["0", "north, west", "007"]);
  expect(ui.field("node-2-value").value).toBe("0");
  ui.radio("reveal", "all");
  ui.client.populate(ui.node, "style");
  ui.save();
  expect(ui.node.props.cycle!.nodes).toEqual(before);
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

it("keeps the saved condition while choices load and ignores a response from the previous preview quote", async () => {
  const props = defaultVisualProps("cycle");
  const lit = { var: "answer:route", op: "eq", value: "retired" } as const;
  props.cycle!.nodes[0]!.lit = lit;
  let finishOld!: (response: Response) => void;
  const old = new Promise<Response>(resolve => { finishOld = resolve; });
  const ui = studio(props, url => {
    if (url.endsWith("/condition-choices?quote_id=42")) return old;
    if (url.endsWith("/condition-choices?quote_id=17")) {
      return Promise.resolve(Response.json({ choices: { "answer:route": [{ label: "New route", value: "new" }] } }));
    }
    return loadPickerData(url);
  });
  const select = ui.field("node-1-value");
  expect(select.disabled).toBe(true);
  ui.save();
  expect(props.cycle!.nodes[0]!.lit).toEqual(lit);
  const quote = ui.document.querySelector("[data-frame-pick-quote]")!;
  quote.value = "17";
  quote.fire("change");
  await vi.waitFor(() => expect(select.disabled).toBe(false), { interval: 1 });
  finishOld(Response.json({ choices: { "answer:route": routeChoices } }));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(select.querySelectorAll("option").filter(el => !el.disabled).map(el => el.textContent)).toEqual(["New route"]);
  expect(select.value).toBe("retired");
  ui.choose("node-1-value", "New route");
  expect(props.cycle!.nodes[0]!.lit).toEqual({ ...lit, value: "new" });
  await ui.pick("node-1-var", "Cycling Weekly goal");
  expect(select.disabled).toBe(true);
  ui.save();
  expect(props.cycle!.nodes[0]!.lit).toEqual({ ...lit, value: "new" });
});

it("picks Walk from the quote's real choices, saves walk and lights the node for that visitor answer", async () => {
  const sqlite = createDb("0084");
  const bindings = env(sqlite);
  try {
    for (const [id, choices] of [[42, [{ label: "Stretch", value: "stretch" }, { label: "Walk", value: "walk" }]],
      [17, [{ label: "Swim", value: "swim" }]]] as const) {
      const question = { type: "ButtonAnswerGroup", question_id: "q_activity", question_key: "routine", internal_field: "daily_activity",
        props: { label: "Choose an activity" }, answer_type: "enum",
        choices: choices.map(choice => ({ ...choice, analytics_id: "pick_" + choice.value })) };
      const membership = { type: "TwoButtonYesNo", question_id: "q_membership", question_key: "member", internal_field: "existing_member",
        props: { label: "Membership", yesLabel: "Already joined", noLabel: "New member" }, answer_type: "boolean" };
      const level = { type: "ButtonAnswerGroup", question_id: "q_level", question_key: "level", internal_field: "numeric_level",
        props: { label: "Level" }, answer_type: "number", choices: [{ label: "Seven", value: "007", analytics_id: "pick_seven" }] };
      sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
        .run(id, mintPublicId("quote"));
      sqlite.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'Activity', 'quote_funnel', 'life', 'Activity', ?)")
        .run(id, mintPublicId("section"), JSON.stringify({ components: [{ type: "Stack", question_id: "group", children: [question, membership, level] }] }));
      sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(id, id);
    }
    const ui = studio(defaultVisualProps("cycle"), async url => admin.request(url, {}, bindings));
    await ui.pick("node-1-var", "Choose an activity \u00b7 Stretch");
    const select = ui.field("node-1-value");
    expect(select.tagName).toBe("SELECT");
    await vi.waitFor(() => expect(select.querySelectorAll("option").filter(el => !el.disabled).map(el => el.textContent))
      .toEqual(["Stretch", "Walk"]), { interval: 1 });
    ui.choose("node-1-value", "Walk");
    await ui.pick("node-2-var", "Membership \u00b7 Already joined");
    await vi.waitFor(() => expect(ui.field("node-2-value").disabled).toBe(false), { interval: 1 });
    ui.choose("node-2-value", "New member");
    await ui.pick("node-3-var", "Level \u00b7 Seven");
    await vi.waitFor(() => expect(ui.field("node-3-value").disabled).toBe(false), { interval: 1 });
    ui.choose("node-3-value", "Seven");
    ui.save();
    const props = structuredClone(ui.node.props);
    expect(props.cycle!.nodes[0]!.lit).toEqual({ var: "answer:routine", op: "eq", value: "walk" });
    expect(props.cycle!.nodes[1]!.lit).toEqual({ var: "answer:member", op: "eq", value: false });
    expect(props.cycle!.nodes[2]!.lit).toEqual({ var: "answer:level", op: "eq", value: "007" });
    expect(validateVisualProps(props)).toEqual([]);

    const doc = miniDocument("<html><body></body></html>");
    const style = { getPropertyValue: () => "" };
    let answer = "stretch";
    const register = vi.fn();
    const runtime = { register, vars: (ref: string) => ref === "answer:routine" ? answer : undefined,
      c: (_hook: string, text: string) => text };
    runInNewContext(visualDef.packs.map(pack => LG_DYN_PACKS[pack]!.js).join("\n"), {
      window: { __LG_DYN__: runtime }, document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
      matchMedia: () => ({ matches: true }), getComputedStyle: () => style,
    });
    const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
    function startPill() {
      const host = doc.createElement("div");
      host.innerHTML = visualDef.renderServer!({ props });
      Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
      hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props }, host);
      return host.querySelectorAll("span").find(el => el.textContent === "Start")!;
    }
    expect(startPill().style.borderColor).toBe("var(--lg-border)");
    answer = "walk";
    expect(startPill().style.borderColor).toBe("var(--lg-accent)");

    const preview = ui.document.querySelector("[data-frame-pick-quote]")!;
    preview.value = "17";
    preview.fire("change");
    await vi.waitFor(() => expect(select.querySelectorAll("option").filter(el => !el.disabled).map(el => el.textContent))
      .toEqual(["Swim"]), { interval: 1 });
    ui.save();
    expect(ui.node.props.cycle!.nodes[0]!.lit).toEqual(props.cycle!.nodes[0]!.lit);
  } finally {
    sqlite.close();
  }
});

it("preserves a full label when a variable would overflow and accepts a replacement that fits", async () => {
  const props = defaultVisualProps("cycle");
  const label = "Walking goal".padEnd(40, ".");
  props.cycle!.nodes[0]!.label = label;
  const ui = studio(props);
  await ui.pick("node-1-label", "Weekly goal");
  expect(ui.field("node-1-label").value).toBe(label);
  expect(ui.node.props.cycle!.nodes[0]!.label).toBe(label);
  expect(ui.field("node-1-label").closest("[data-l6-text-row]")!.querySelector('[role="status"]')!.textContent).toContain("40");
  expect(ui.node.props.dyn).toBeUndefined();
  await ui.pick("node-1-label", "Weekly goal", 0, 8);
  expect(ui.node.props.cycle!.nodes[0]!.label).toBe("{{v:s1}}" + label.slice(8));
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

const textFields: Array<{ site: string; kind: VisualKind; id: string; text(props: Props): string }> = [
  { site: "screen-reader title", kind: "cycle", id: "lg-l6-title", text: p => p.title! },
  { site: "first fill message", kind: "ring", id: "lg-l6-message-1", text: p => p.fill.messages![0]! },
  { site: "later fill message", kind: "bars", id: "lg-l6-message-2", text: p => p.fill.messages![1]! },
  { site: "custom Start caption", kind: "line", id: "lg-l6-axis-start-label", text: p => p.axis_ticks!.start_label! },
  { site: "custom Goal caption", kind: "line", id: "lg-l6-axis-goal-label", text: p => p.axis_ticks!.goal_label! },
  { site: "zone label", kind: "line", id: prefix + "zone-text", text: p => p.line!.zone!.label },
  { site: "callout", kind: "line", id: prefix + "callout-text", text: p => p.line!.callout!.text },
  { site: "bar label", kind: "bars", id: prefix + "bar-1-label", text: p => p.bars!.items[0]!.label },
  { site: "scale zone name", kind: "scale", id: prefix + "zone-2-label", text: p => p.scale!.zones[1]!.label },
  { site: "scale marker prefix", kind: "scale", id: prefix + "you-label", text: p => p.scale!.you_label },
  { site: "cycle node", kind: "cycle", id: prefix + "node-2-label", text: p => p.cycle!.nodes[1]!.label },
];

it.each(textFields)("authors and reapplies a picked date format in the $site", async ({ kind, id, text }) => {
  const props = defaultVisualProps(kind);
  props.fill.messages = ["First", "Second"];
  if (props.line) {
    props.line.zone = { after: "end", label: "" };
    props.line.callout = { point: "end", text: "" };
  }
  const ui = studio(props);
  const input = ui.document.getElementById(id)!;
  input.value = "Due ";
  input.fire("input");
  await ui.pickInput(input, "Today");
  const select = ui.document.getElementById(id + "-format-s1")!;
  expect(select.getAttribute("aria-label")).toBe("Format for Today");
  expect(select.value).toBe("date_md_short");
  expect(select.querySelectorAll("option").map(option => option.textContent)).toContain("March 1");
  expect(select.querySelectorAll("option").map(option => option.textContent)).not.toContain("kg shown in lbs");
  select.value = "date_md_long";
  select.fire("change");
  ui.client.populate(ui.node, "style");
  ui.save();
  expect(validateVisualProps(ui.node.props)).toEqual([]);
  const reopened = studio(structuredClone(ui.node.props));
  expect(reopened.document.getElementById(id + "-format-s1")!.value).toBe("date_md_long");
  reopened.save();
  const spans = reopened.node.props.dyn!.vars.spans;
  expect(spans).toEqual({ s1: { var: "ready:today", format: "date_md_long" } });
  expect(fillText(text(reopened.node.props), spans, () => "2026-03-01")).toBe("Due March 1");
});

const valueFields: Array<{
  site: string; kind: VisualKind; id: string; value(props: Props): Props["end"]; date?: true;
}> = [
  { site: "line start point", kind: "line", id: "lg-l6-start-var", value: p => p.start },
  { site: "line goal point", kind: "line", id: "lg-l6-end-var", value: p => p.end },
  { site: "automatic start tick", kind: "line", id: prefix + "from-date-var", value: p => p.line!.from_date, date: true },
  { site: "automatic goal tick", kind: "line", id: prefix + "to-date-var", value: p => p.line!.to_date, date: true },
  { site: "bar value", kind: "bars", id: prefix + "bar-1-value-var", value: p => p.bars!.items[0]!.value },
  { site: "scale marker", kind: "scale", id: "lg-l6-start-var", value: p => p.start },
  { site: "scale minimum tick", kind: "scale", id: "lg-l6-min-var", value: p => p.min },
  { site: "scale maximum tick", kind: "scale", id: "lg-l6-max-var", value: p => p.max },
  { site: "ring centre", kind: "ring", id: "lg-l6-end-var", value: p => p.end },
];

it.each(valueFields)("saves a direct format for the $site without changing its raw source", async ({ kind, id, value, date }) => {
  const ui = studio(defaultVisualProps(kind));
  await ui.pickInput(ui.document.getElementById(id)!, date ? "Today" : "Weekly goal");
  const select = ui.document.getElementById(id + "-format-s1")!;
  const format = date ? "date_md_short" : "kg_lbs";
  const ref = date ? "ready:today" : "calc:goal";
  expect(select.value).toBe("");
  select.value = format;
  select.fire("change");
  ui.save();
  expect(ui.node.props.dyn?.vars).toBeUndefined();
  expect(validateVisualProps(ui.node.props)).toEqual([]);
  const reopened = studio(structuredClone(ui.node.props));
  reopened.save();
  const selected = value(reopened.node.props);
  expect(selected).toEqual({ var: ref, format });
  expect(reopened.document.getElementById(id + "-format-s1")!.value).toBe(format);
  expect(formatForRef(date ? "2026-03-01" : 65, selected && "var" in selected ? selected.format : undefined,
    ref, () => undefined)).toBe(date ? "Mar 1" : "143 lbs");
});

it("keeps two occurrences and a direct endpoint independently formatted across tab changes, Save and reopen", async () => {
  const props = defaultVisualProps("line");
  props.line!.callout = { point: "end", text: "" };
  props.fill.messages = ["Today "];
  const ui = studio(props, loadPickerData, true);
  const callout = ui.field("callout-text");
  const message = ui.document.getElementById("lg-l6-message-1")!;
  await ui.pickInput(callout, "Weekly goal");
  await ui.pickInput(message, "Weekly goal");
  await ui.pickInput(ui.document.getElementById("lg-l6-end-var")!, "Weekly goal");
  function setFormat(input: string, key: string, format: string) {
    const select = ui.document.getElementById(input + "-format-" + key)!;
    select.value = format;
    select.fire("change");
  }
  setFormat(callout.id, "s1", "dec2");
  setFormat(message.id, "s2", "kg_lbs");
  setFormat("lg-l6-end-var", "s1", "as_is");
  ui.client.populate(ui.node, "style");
  ui.client.populate(ui.node, "content");
  ui.save();
  const reopened = studio(structuredClone(ui.node.props), loadPickerData, true);
  reopened.save();
  const projected = visualDef.project!({ props: reopened.node.props }).props as Props;
  expect(validateVisualProps(projected)).toEqual([]);
  expect(projected.dyn!.vars.spans).toEqual({ s1: { var: "calc:goal", format: "dec2" }, s2: { var: "calc:goal", format: "kg_lbs" } });
  expect(projected.end).toEqual({ var: "calc:goal", format: "as_is" });
  const spans = projected.dyn!.vars.spans;
  expect(fillText(projected.line!.callout!.text, spans, () => 65)).toBe("65.00");
  expect(fillText(projected.fill.messages![0]!, spans, () => 65)).toBe("Today 143 lbs");
  expect(formatForRef(65, projected.end && "var" in projected.end ? projected.end.format : undefined,
    "calc:goal", () => undefined)).toBe("65");
});

it("defaults a picked text choice to As words and lets the operator explicitly choose As is", async () => {
  const ui = studio(defaultVisualProps("bars"));
  const input = ui.field("bar-1-label");
  input.value = "Keep ";
  await ui.pickInput(input, "Walking route");
  const selectId = input.id + "-format-s1";
  const select = ui.document.getElementById(selectId)!;
  expect(select.value).toBe("words");
  ui.save();
  const span = ui.node.props.dyn!.vars.spans.s1!;
  expect(span).toEqual({ var: "answer:route", format: "words" });
  const context = { locale: "en-US", choices: [{ value: "park_v", label: "Park loop" }] };
  expect(formatValue("park_v", span.format, context)).toBe("Park loop");
  const reopened = studio(structuredClone(ui.node.props), loadPickerData, true);
  const choice = reopened.document.getElementById(selectId)!;
  choice.value = "as_is";
  choice.fire("change");
  reopened.client.populate(reopened.node, "style");
  reopened.client.populate(reopened.node, "content");
  reopened.save();
  expect(reopened.node.props.dyn!.vars.spans.s1).toEqual({ var: "answer:route", format: "as_is" });
});

it("keeps the selected quote's format row and the outgoing operator choice when an earlier catalogue finishes last", async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { complete = resolve; });
  let first = true;
  const ui = studio(defaultVisualProps("bars"), url => {
    if (first && url.endsWith("quote_id=42")) {
      first = false;
      return pending;
    }
    return loadPickerData(url);
  });
  const input = ui.field("bar-1-label");
  await ui.pickInput(input, "Walking route");
  const id = input.id + "-format-s1";
  const select = ui.document.getElementById(id)!;
  expect(select.querySelectorAll("option").map(option => option.value)).toEqual(["", "as_is"]);
  select.value = "as_is";
  select.fire("change");
  expect(ui.document.getElementById(id)).toBe(select);
  const next: Visual = { type: "Visual", props: defaultVisualProps("bars") };
  next.props.bars!.items[0]!.label = "Next {{v:s1}}";
  next.props.dyn = { vars: { spans: { s1: { var: "answer:route", format: "words" } } } };
  ui.client.populate(next, "content");
  const quote = ui.document.querySelector("[data-frame-pick-quote]")!;
  quote.value = "17";
  quote.fire("change");
  await vi.waitFor(() => expect(ui.document.getElementById(id)!.getAttribute("aria-label")).toBe("Format for Cycling Walking route"));
  complete(await loadPickerData("/api/admin/leadgen/dyn/variables?quote_id=42"));
  await new Promise(resolve => setTimeout(resolve, 0));
  ui.client.collect(next);
  expect(ui.document.getElementById(id)!.getAttribute("aria-label")).toBe("Format for Cycling Walking route");
  // contract fn-values-picker/format/letters, L5b-08
  expect(ui.document.getElementById(id)!.querySelectorAll("option").map(option => option.value))
    .toEqual(["as_is", "words", "text_lower", "text_capitalised", "text_caps", "country_name"]); // CR-S8-14 (CONTRACT §8 F9)
  expect(ui.document.getElementById(id)!.value).toBe("words");
  expect(next.props.dyn!.vars.spans.s1!.format).toBe("words");
  expect(ui.node.props.dyn!.vars.spans.s1!.format).toBe("as_is");
});

it("defaults numeric choice codes to words and numeric quantities to visitor units from one quote-scoped choice list", async () => {
  const ui = studio(defaultVisualProps("bars"), async url => {
    if (url.includes("/condition-choices?")) return Response.json({ choices: {
      "answer:level": [{ value: 7, label: "Level seven" }], "answer:weight": [],
    } });
    return Response.json({ groups: [{ group: "Answers", items: [
      { id: "answer:level", label: "Level", valueType: "number" },
      { id: "answer:weight", label: "Weight", valueType: "number" },
    ] }] });
  });
  const label = ui.field("bar-1-label");
  label.value = "";
  await ui.pickInput(label, "Level");
  await ui.pickInput(label, "Weight");
  await vi.waitFor(() => {
    expect(ui.document.getElementById(label.id + "-format-s1")!.value).toBe("words");
    expect(ui.document.getElementById(label.id + "-format-s2")!.value).toBe("unit_visitor");
  });
  ui.save();
  expect(ui.fetch.mock.calls.filter(([url]) => url.includes("/condition-choices?")).map(([url]) => url))
    .toEqual(["/api/admin/leadgen/dyn/l6/condition-choices?quote_id=42"]);
  expect(ui.node.props.dyn!.vars.spans).toEqual({ s1: { var: "answer:level", format: "words" }, s2: { var: "answer:weight" } });
});

it.each(["from-date", "to-date"] as const)("offers calendar formats for a numeric epoch picked in %s", async field => {
  const ui = studio();
  await ui.pick(field + "-var", "Weekly goal");
  const select = ui.document.getElementById(prefix + field + "-var-format-s1")!;
  expect(select.querySelectorAll("option").map(option => option.value))
    .toEqual(["", ...FORMAT_DEFS.filter(def => def.for.includes("date")).map(def => def.id)]);
  select.value = "date_md_short";
  select.fire("change");
  ui.save();
  const value = ui.node.props.line![field === "from-date" ? "from_date" : "to_date"]!;
  expect(value).toEqual({ var: "calc:goal", format: "date_md_short" });
  const day = new Date(Date.UTC(2026, 2, 1)).toISOString().slice(0, 10);
  expect(formatForRef(day, "var" in value ? value.format : undefined, "calc:goal", () => undefined)).toBe("Mar 1");
});

// G-J3: a cycle node can be shown unlit. Never is a picked button beside Always.
it("picks Never for a cycle node, keeps it on reopen and returns to Always or a condition", async () => {
  const ui = studio(defaultVisualProps("cycle"));
  const row = ui.block("cycle").querySelector('[data-l6-row="2"]')!;
  const never = row.querySelector("[data-l6-never]")!;
  const always = row.querySelector("[data-l6-always]")!;
  expect(never.textContent).toBe("Never");
  expect(never.getAttribute("aria-pressed")).toBe("false");
  never.click();
  expect(ui.node.props.cycle!.nodes[1]!.lit).toEqual({ never: true });
  expect(never.getAttribute("aria-pressed")).toBe("true");
  expect(always.getAttribute("aria-pressed")).toBe("false");
  expect(always.disabled).toBe(false);
  expect(validateVisualProps(ui.node.props)).toEqual([]);

  const reopened = studio(structuredClone(ui.node.props));
  const again = reopened.block("cycle").querySelector('[data-l6-row="2"]')!;
  expect(again.querySelector("[data-l6-never]")!.getAttribute("aria-pressed")).toBe("true");
  reopened.save();
  expect(reopened.node.props.cycle!.nodes[1]!.lit).toEqual({ never: true });
  await reopened.pick("node-2-var", "Walking route");
  reopened.choose("node-2-value", "Hills");
  expect(reopened.node.props.cycle!.nodes[1]!.lit).toEqual({ var: "answer:route", op: "eq", value: "hills" });
  again.querySelector("[data-l6-never]")!.click();
  expect(reopened.node.props.cycle!.nodes[1]!.lit).toEqual({ never: true });
  again.querySelector("[data-l6-always]")!.click();
  expect(reopened.node.props.cycle!.nodes[1]!.lit).toEqual({ always: true });
  expect(again.querySelector("[data-l6-always]")!.getAttribute("aria-pressed")).toBe("true");
});

it("W3: saves the ring's centre emoji or picked picture and the word under the number, and drops them on a kind change", async () => {
  const ui = studio(defaultVisualProps("ring"));
  expect(ui.visible()).toEqual(["ring"]);
  const centre = ui.field("centre");
  expect(centre.querySelectorAll("option").map(el => el.textContent)).toEqual(["Nothing", "Emoji", "Picture"]);
  const rows = () => ui.block("ring").querySelectorAll("[data-l6-centre]").filter(el => !el.hidden).map(el => el.getAttribute("data-l6-centre"));
  expect(rows()).toEqual([]);
  ui.edit("centre", "emoji");
  expect(rows()).toEqual(["emoji"]);
  ui.edit("emoji", "\u{1F6B6}");
  ui.edit("word", "STEPS");
  ui.save();
  expect(ui.node.props.ring).toEqual({ emoji: "\u{1F6B6}", word: "STEPS" });
  expect(validateVisualProps(ui.node.props)).toEqual([]);

  // A picture replaces the emoji; only the chosen centre is saved.
  ui.edit("centre", "picture");
  expect(rows()).toEqual(["picture"]);
  ui.field("picture").value = "2026/12/08/walker.png";
  ui.save();
  expect(ui.node.props.ring).toEqual({ picture: "2026/12/08/walker.png", word: "STEPS" });
  expect(validateVisualProps(ui.node.props)).toEqual([]);

  // The word can carry a picked variable.
  await ui.pick("word", "Weekly goal", 0, 5);
  ui.save();
  expect(ui.node.props.ring!.word).toMatch(/^\{\{v:[a-z0-9_]+\}\}$/);
  expect(Object.values(ui.node.props.dyn!.vars.spans)).toContainEqual({ var: "calc:goal" });

  ui.edit("centre", "");
  ui.edit("word", "");
  ui.save();
  expect(ui.node.props).not.toHaveProperty("ring");

  ui.edit("centre", "emoji");
  ui.edit("emoji", "*");
  ui.save();
  expect(ui.node.props.ring).toEqual({ emoji: "*" });
  ui.radio("kind", "line");
  ui.save();
  expect(ui.node.props).not.toHaveProperty("ring");
  ui.radio("kind", "ring");
  ui.client.populate({ type: "Visual", props: { ...defaultVisualProps("ring"), ring: { picture: "a/b.png", word: "GOAL" } } }, "content");
  expect([ui.field("centre").value, ui.field("picture").value, ui.field("word").value]).toEqual(["picture", "a/b.png", "GOAL"]);
  expect(ui.block("ring").querySelector("[data-l6-picture-preview]")!.getAttribute("src")).toBe("/media/a/b.png");
});
