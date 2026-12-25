import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { dynGroupScript, dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { defaultVisualProps, validateVisualProps, type VisualKind, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const valueRows = {
  line: ["start", "end"], bars: [], scale: ["start", "min", "max"], ring: ["end", "max"], cycle: [],
} satisfies Record<VisualKind, string[]>;
const current = { id: "answer:current_weight", label: "Current weight", valueType: "number" };
const goal = { id: "answer:goal_weight", label: "Goal weight", valueType: "number" };
const endpoint = "/api/admin/leadgen/dyn/variables";
type Props = VisualProps & { dyn?: { vars?: { spans: Record<string, VarSpan> }, [key: string]: unknown } };
type Visual = { type: "Visual", props: Props };
type Group = { populate(node: Visual, root: MiniNode): void, collect(node: Visual, root: MiniNode): void };

// Supply the native control APIs the shared picker uses beyond mini-dom.
function nativeControl(el: MiniNode) {
  return Object.assign(el, {
    readOnly: el.hasAttribute("readonly"), selectionStart: 0, selectionEnd: 0,
    setRangeText(token: string, start: number, end: number) {
      el.value = el.value.slice(0, start) + token + el.value.slice(end);
      this.selectionStart = this.selectionEnd = start + token.length;
    },
    insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      const parent = el.parentNode!;
      sibling.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
    },
    dispatchEvent(event: Event) {
      if (event.bubbles) return !el.fire(event.type).defaultPrevented;
      for (const listener of el.listeners.get(event.type) ?? []) {
        listener.call(el, {
          type: event.type, target: el, defaultPrevented: false,
          preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation(),
        });
      }
      return !event.defaultPrevented;
    },
  });
}

function inspector(props: Props = defaultVisualProps("line"), v2 = false) {
  ensureDynamicRegistered();
  const registered = dynInspectorGroups().find(group => group.key === "l6_visual")!;
  const document = miniDocument(`<body><main id="lg-section-editor" data-lg-quote-id="17">
    <select data-frame-pick-quote><option value="">Choose a quote</option><option value="42">Walking</option></select>
    <div id="lg-studio-inspector">${studioDynInspectorPanels().content}</div></main></body>`);
  const root = document.querySelector('[data-dyn-group="l6_visual"]')!;
  const controls = new Map(document.root.all().map(el => [el.id, nativeControl(el)]));
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open"),
    });
    return el;
  };
  const fetch = vi.fn(async (url: string) => Response.json({
    groups: [{ group: "Answers", items: url === endpoint + "?quote_id=42" ? [current, goal] : [current] }],
  }));
  const handlers = new Map<string, Group>();
  const registry = { group: (key: string, impl: Group) => handlers.set(key, impl) };
  runInNewContext(dynGroupScript(registered, v2), { document, window: { __LG_STUDIO_DYN__: registry }, Event, fetch });
  const group = handlers.get("l6_visual")!;
  let selected: Visual | undefined;
  function select(node: Visual) {
    if (selected && selected !== node) group.collect(selected, root);
    group.populate(node, root);
    selected = node;
  }
  function collect() { if (selected) group.collect(selected, root); }
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  root.hidden = false;
  const node: Visual = { type: "Visual", props };
  select(node);
  const field = (key: string) => controls.get("lg-l6-" + key)!;
  function edit(key: string, value: string) {
    field(key).value = value;
    field(key).fire("input");
    field(key).fire("change");
  }
  function radio(name: "kind" | "fill", value: string) {
    for (const el of root.querySelectorAll(`[name="lg-l6-${name}"]`)) el.checked = el.value === value;
    field(name + "-" + value).fire("input");
    field(name + "-" + value).fire("change");
  }
  function selectQuote(value: string) {
    const select = document.querySelector("[data-frame-pick-quote]")!;
    select.value = value;
    select.fire("change");
  }
  async function pick(key: string, label: string, start = field(key).value.length, end = start) {
    const input = field(key);
    input.selectionStart = start;
    input.selectionEnd = end;
    root.querySelector(`[data-dyn-var-target="${input.id}"]`)!.click();
    const dialog = document.querySelector("dialog")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    const list = dialog.querySelector("[data-dyn-var-list]")!;
    const choice = await vi.waitFor(() => {
      const option = list.querySelectorAll("button").find(button => button.textContent === label);
      expect(option).toBeDefined();
      return option!;
    }, { interval: 1 });
    choice.click();
    expect(dialog.hasAttribute("open")).toBe(false);
  }
  return { registered, root, node, field, edit, radio, select, selectQuote, collect, pick, fetch };
}

it("registers one Visual Content block with labelled pick-only bounds and a picker for each message", () => {
  const { registered, root, field } = inspector();
  expect(registered).toMatchObject({ lane: "l6", target: { kind: "component", forTypes: ["Visual"] }, tab: "content", title: "Visual" });
  expect(registered.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`|<\/script/i);
  expect(root.getAttribute("data-dyn-tab")).toBe("content");
  expect(root.querySelector("[data-dyn-group]")).toBeNull();
  const ids = root.querySelectorAll("input,select").map(input => input.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every(id => id.startsWith("lg-l6-"))).toBe(true);
  for (const [key, label] of Object.entries({ start: "Starts at", end: "Ends at", min: "Lowest", max: "Highest" })) {
    const row = root.querySelector(`[data-l6-value="${key}"]`)!;
    expect(row.textContent).toContain(label);
    expect(field(key + "-var").hasAttribute("readonly")).toBe(true);
    expect(field(key + "-var").hasAttribute("data-dyn-pick-only")).toBe(true);
    expect(row.querySelectorAll("[data-dyn-var-target]").map(btn => btn.textContent)).toEqual(["+ Variable"]);
  }
  for (const button of root.querySelectorAll("[data-dyn-var-target]")) {
    expect(ids).toContain(button.getAttribute("data-dyn-var-target"));
  }
  const messages = root.querySelectorAll("[data-l6-message]");
  expect(messages).toHaveLength(8);
  for (const [index, row] of messages.entries()) {
    const input = row.querySelector('input[type="text"]')!;
    expect(row.querySelector(`label[for="${input.id}"]`)?.textContent).toBe("Message " + (index + 1));
    expect(row.querySelectorAll("button[data-dyn-var-target]").map(button => button.getAttribute("data-dyn-var-target")))
      .toEqual([input.id]);
  }
  expect(["min", "max", "step"].map(attr => field("seconds").getAttribute(attr))).toEqual(["0.2", "60", "0.1"]);
});

it.each(Object.keys(valueRows) as VisualKind[])("round trips %s defaults and shows its value rows", kind => {
  const { node, root, field, collect } = inspector(defaultVisualProps(kind));
  expect(field("kind-" + kind).checked).toBe(true);
  expect(root.querySelectorAll("[data-l6-value]").filter(row => !row.hidden).map(row => row.getAttribute("data-l6-value")))
    .toEqual(valueRows[kind]);
  collect();
  expect(node.props).toEqual(defaultVisualProps(kind));
});

it("picks from the selected quote, restores its chip on reopen, and switches between a variable, a number and clear", async () => {
  const ui = inspector();
  ui.selectQuote("42");
  await ui.pick("end-var", goal.label);
  expect(ui.fetch).toHaveBeenCalledWith(endpoint + "?quote_id=42");
  expect(ui.node.props.end).toEqual({ var: goal.id });
  expect(ui.field("end-num").value).toBe("");
  const reopened = inspector(structuredClone(ui.node.props));
  reopened.selectQuote("42");
  const picked = reopened.field("end-var");
  const key = /^\{\{v:([a-z0-9_]+)\}\}$/.exec(picked.value)![1]!;
  expect(JSON.parse(picked.getAttribute("data-dyn-spans")!)).toEqual({ [key]: { var: goal.id } });
  const row = reopened.root.querySelector('[data-l6-value="end"]')!;
  await vi.waitFor(() => expect(row.textContent).toContain(goal.label), { interval: 1 });
  reopened.edit("end-num", "-8.25");
  expect(reopened.node.props.end).toEqual({ num: -8.25 });
  expect(picked.value).toBe("");
  reopened.edit("end-num", "0");
  expect(reopened.node.props.end).toEqual({ num: 0 });
  row.querySelector("[data-l6-clear]")!.click();
  reopened.collect();
  expect(reopened.node.props).not.toHaveProperty("end");
});

it("requires exactly one mapped token for a value, otherwise using only a finite number", () => {
  const ui = inspector();
  const picked = ui.field("start-var");
  picked.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: current.id } }));
  picked.value = "{{v:s1}}";
  ui.field("start-num").value = "7";
  ui.collect();
  expect(ui.node.props.start).toEqual({ var: current.id });
  for (const value of [current.id, "{{v:missing}}", "{{v:s1}}{{v:s1}}", "Start {{v:s1}}"]) {
    picked.value = value;
    ui.field("start-num").value = "0";
    ui.collect();
    expect(ui.node.props.start).toEqual({ num: 0 });
  }
  picked.value = "";
  for (const value of ["", "Infinity", "abc"]) {
    ui.field("start-num").value = value;
    ui.collect();
    expect(ui.node.props).not.toHaveProperty("start");
  }
});

it("clears a bound across selections without overwriting the other Visual in the same inspector", () => {
  const ui = inspector({ ...defaultVisualProps("line"), end: { var: goal.id }, title: "First forecast" });
  const endRow = ui.root.querySelector('[data-l6-value="end"]')!;
  endRow.querySelector("[data-dyn-var-clear]")!.click();
  ui.collect();
  expect(ui.node.props).not.toHaveProperty("end");
  const other: Visual = { type: "Visual", props: {
    ...defaultVisualProps("ring"), end: { num: 18.5 }, max: { num: 25 }, title: "Second forecast",
  } };
  const expected = structuredClone(other.props);
  ui.select(other);
  expect([ui.field("end-num").value, ui.field("max-num").value, ui.field("title").value])
    .toEqual(["18.5", "25", "Second forecast"]);
  ui.select(ui.node);
  expect([ui.field("end-var").value, ui.field("end-num").value, ui.field("title").value])
    .toEqual(["", "", "First forecast"]);
  ui.collect();
  expect(ui.node.props).not.toHaveProperty("end");
  ui.radio("kind", "ring");
  expect(ui.node.props.kind).toBe("ring");
  expect(ui.node.props).not.toHaveProperty("end");
  expect(ui.field("end-num").value).toBe("");
  expect(other.props).toEqual(expected);
});

it("saves both fill modes, duration, counter choices and the screen reader title", () => {
  const ui = inspector(defaultVisualProps("ring"));
  ui.radio("fill", "time");
  ui.edit("seconds", "2.3");
  ui.edit("show", "percent");
  ui.edit("title", "Your progress");
  const saved = { ...defaultVisualProps("ring"), fill: { mode: "time", seconds: 2.3, show: "percent" }, title: "Your progress" };
  expect(ui.node.props).toEqual(saved);
  const reopened = inspector(structuredClone(ui.node.props));
  expect(reopened.field("fill-time").checked).toBe(true);
  expect([reopened.field("seconds").value, reopened.field("show").value, reopened.field("title").value])
    .toEqual(["2.3", "percent", "Your progress"]);
  reopened.radio("fill", "value");
  reopened.edit("show", "number");
  expect(reopened.node.props.fill).toEqual({ mode: "value", seconds: 2.3, show: "number" });
  reopened.radio("fill", "time");
  for (const [entered, limit] of [["70", 60], ["0.1", 0.2]] as const) {
    reopened.edit("seconds", entered);
    expect(reopened.field("seconds").value).toBe(String(limit));
    expect(reopened.node.props.fill.seconds).toBe(limit);
  }
});

it("merges only referenced message spans, preserving distinct picks, formats and the node's other settings", async () => {
  const base = defaultVisualProps("line");
  const original = { s1: { var: "ready:today", format: "date" }, saved: { var: "timer:offer", format: "short" } };
  const ui = inspector({
    ...base, line: { ...base.line!, callout: { point: "end", text: "{{v:s1}}" } },
    fill: { ...base.fill, messages: ["Weight  by {{v:saved}}."] },
    dyn: { vars: { spans: structuredClone(original) }, reveal: { delay: 2 } },
  });
  ui.selectQuote("42");
  // Another Studio group edits the same node after this block was populated.
  const adjacent = { var: "ready:tomorrow", format: "date" };
  ui.node.props.dyn!.vars!.spans.s2 = { ...adjacent };
  ui.node.props.line!.callout!.text += " or {{v:s2}}";
  await ui.pick("message-1", current.label, 7);
  expect(ui.node.props.dyn!.vars!.spans.s2).toEqual(adjacent);
  ui.root.querySelector("[data-l6-add]")!.click();
  ui.edit("message-2", "Goal ");
  await ui.pick("message-2", goal.label);
  const second = ui.field("message-2");
  const spans = JSON.parse(second.getAttribute("data-dyn-spans")!);
  second.setAttribute("data-dyn-spans", JSON.stringify({ ...spans, unused: { var: "answer:unused" } }));
  ui.collect();
  const saved = ui.node.props.dyn!.vars!.spans;
  expect(saved).toMatchObject({ ...original, s2: adjacent });
  expect(saved).not.toHaveProperty("unused");
  expect(ui.node.props.dyn!.reveal).toEqual({ delay: 2 });
  expect(ui.node.props.line!.callout!.text).toBe("{{v:s1}} or {{v:s2}}");
  expect(ui.node.props.fill.messages).toEqual([ui.field("message-1").value, second.value]);
  expect(ui.node.props.fill.messages!.map(message => fillSpans(message, saved, ref => ref))).toEqual([
    "Weight " + current.id + " by timer:offer.", "Goal " + goal.id,
  ]);
  const reopened = inspector(structuredClone(ui.node.props));
  reopened.root.querySelector('[data-l6-remove="1"]')!.click();
  expect(reopened.node.props.fill.messages).toEqual([second.value]);
  expect(reopened.node.props.dyn!.vars!.spans).toMatchObject({ ...original, s2: adjacent });
});

it("creates the first message span map and allows eight ordered messages", async () => {
  const ui = inspector();
  const add = ui.root.querySelector("[data-l6-add]")!;
  for (let i = 1; i <= 8; ++i) {
    add.click();
    ui.edit("message-" + i, String(i));
  }
  expect(add.hidden || add.disabled).toBe(true);
  await ui.pick("message-8", current.label);
  expect(ui.fetch).toHaveBeenCalledWith(endpoint + "?quote_id=17");
  expect(ui.node.props.fill.messages).toHaveLength(8);
  const before = [...ui.node.props.fill.messages!];
  expect(fillSpans(before[7]!, ui.node.props.dyn!.vars!.spans, ref => ref)).toBe("8" + current.id);
  ui.root.querySelector('[data-l6-remove="4"]')!.click();
  expect(ui.node.props.fill.messages).toEqual(before.filter((_, index) => index !== 3));
  expect(add.hidden || add.disabled).toBe(false);
});

it("keeps a full message after a pick exceeds the limit and accepts a replacement that fits", async () => {
  const base = defaultVisualProps("ring");
  const placeholder = "your BMI";
  const original = ("On {{v:s1}}, " + placeholder + " appears here").padEnd(120, ".");
  const existing = { s1: { var: "ready:today", format: "date" } };
  const ui = inspector({ ...base,
    fill: { ...base.fill, messages: [original] }, dyn: { vars: { spans: structuredClone(existing) } },
  });
  ui.selectQuote("42");
  const input = ui.field("message-1");
  const row = ui.root.querySelector('[data-l6-message="1"]')!;
  const status = row.querySelector("[data-l6-message-status]")!;
  await ui.pick("message-1", current.label);
  ui.collect();
  expect(input.value).toBe(original);
  expect(ui.node.props.fill.messages).toEqual([original]);
  expect(JSON.parse(input.getAttribute("data-dyn-spans")!)).toEqual(existing);
  expect(ui.node.props.dyn!.vars!.spans).toEqual(existing);
  expect(row.hidden || status.hidden).toBe(false);
  expect(status.getAttribute("role")).toBe("status");
  expect(status.textContent.trim()).toMatch(/\S/);
  expect(validateVisualProps(ui.node.props)).toEqual([]);

  const start = original.indexOf(placeholder);
  await ui.pick("message-1", goal.label, start, start + placeholder.length);
  ui.collect();
  const accepted = original.replace(placeholder, "{{v:s2}}");
  expect(accepted).toHaveLength(120);
  expect(input.value).toBe(accepted);
  expect(ui.node.props.fill.messages).toEqual([accepted]);
  expect(ui.node.props.dyn!.vars!.spans).toEqual({ ...existing, s2: { var: goal.id } });
  expect(status.hidden || status.textContent.trim() === "").toBe(true);
  expect(validateVisualProps(ui.node.props)).toEqual([]);
});

// R7-216 "A note shows when the answer list cannot load": without it the list formats, or all formats, are missing.
it.each(["the answer list", "every list"])("says so when %s can't load, and offers the list formats once it does", async failed => {
  const ui = inspector(undefined, true);
  ui.selectQuote("42");
  const key = ui.root.querySelectorAll("[data-dyn-var-target]").map(el => el.getAttribute("data-dyn-var-target")!)
    .find(id => !id.endsWith("-var"))!.replace("lg-l6-", "");
  await ui.pick(key, goal.label);
  const list = () => ui.root.querySelector(`#lg-l6-${key}-formats`)!;
  const note = failed === "every list" ? "Could not load the format choices. Open this part again to retry."
    : "Could not load the answer list, so the list formats are missing here. Open this part again to retry.";
  expect(list().textContent).not.toContain("Could not load");
  // The same part in a fresh editor, with the request refused.
  const next = inspector(JSON.parse(JSON.stringify(ui.node.props)), true);
  const saved = JSON.stringify(next.node.props);
  const load = next.fetch.getMockImplementation()!;
  next.fetch.mockImplementation(async url => failed === "every list" || url.includes("answer_refs=1") ? new Response(null, { status: 503 }) : load(url));
  next.selectQuote("42");
  const nextList = () => next.root.querySelector(`#lg-l6-${key}-formats`)!;
  await vi.waitFor(() => expect(nextList().textContent).toContain(note));
  next.fetch.mockImplementation(async url => url.includes("answer_refs=1")
    ? Response.json({ groups: [{ group: "Answers", items: [{ ...goal, multiChoice: true }] }] }) : load(url));
  next.select(next.node);
  await vi.waitFor(() => expect(nextList().querySelectorAll("option").map(option => option.value)).toContain("list"));
  expect(nextList().textContent).not.toContain("Could not load");
  expect(JSON.stringify(next.node.props)).toBe(saved);
});
