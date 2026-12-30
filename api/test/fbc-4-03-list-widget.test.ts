import { studioEvents } from "./helpers/mini-dom";
import { Script } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import type { ListConfig } from "../src/admin/leadgen/inspector/widgets/list";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const left = "part-beforeafter/content/left-chips-up-to-3";
const right = "part-beforeafter/content/right-chips-up-to-3";
const loading = "part-loading-steps/content/words-under-the-steps/changing-messages-while-it-fills-up-to-8";
const ring = "part-ring-loader/content/changing-messages-under-it-up-to-8";
const reviews = "part-reviews/content/reviews";
const steps = "part-in-page-progress/content/steps";
const pause = "part-ring-loader/action/pause-and-ask";
const events = "part-ring-loader/action/events-it-sends";

const widget = inspectorWidgets().find(def => def.id === "list")!;
const engine = new Script(inspectorClientScript()); // includes widgetClientTable() and the real binder
interface Inspector {
  studio?: { select(qid: string): void };
  populate(entry: string, record: unknown, target?: { row: number }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  onInput(id: string): void;
}
function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}

// Supply the per-control bindings that the later catalogue binding tasks own.
function panel(configs: Record<string, ListConfig>) {
  const entry = CATALOGUE.find(item => item.id === Object.keys(configs)[0]!.split("/")[0])!;
  const controls = flatten(entry.controls);
  const bindings: Record<string, WidgetBinding> = {};
  const markup = Object.entries(configs).map(([id, config]) => {
    const binding: WidgetBinding = { kind: "widget", widget: "list", covers: [id],
      owns: config.mode === "values" ? [config.path] : [], config };
    bindings[id] = binding;
    return renderControl(controls.find(control => control.id === id)!, binding);
  }).join("");
  const document = miniDocument(`<div data-insp-root data-insp-live="true"><div data-insp-entry="${entry.id}">${markup}</div></div>
    <script id="lg-inspector-bootstrap">${JSON.stringify({ bindings })}</script>`);
  for (const slot of document.querySelectorAll('[data-insp-widget-slot="list"]')) slot.innerHTML = widgetServerHtml(widget);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  engine.runInNewContext({ window, document });
  const api = window.__LG_INSPECTOR__;
  const slot = (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot="list"]`)!;
  return {
    api, slot,
    populate: (record: unknown, row?: number) => api.populate(entry.id, record, row === undefined ? undefined : { row }),
    // Exercise the installed collector directly too. An empty owns list could mask a scratch write.
    collectScratch(id: string, scratch: unknown) {
      const el = slot(id) as MiniNode & { inspectorMounted: { collect(scratch: unknown, slot: MiniNode, ctx: unknown): void } };
      el.inspectorMounted.collect(scratch, el, { owner: "part", quoteId: null, live: true, controlId: id, config: configs[id] });
    },
  };
}
function button(slot: MiniNode, name: string): MiniNode {
  const el = slot.querySelectorAll("button").find(item => item.textContent === name || item.getAttribute("aria-label") === name);
  if (!el) throw new Error("Missing list button " + name);
  return el;
}
function edit(input: MiniNode, value: string, event = "input") {
  input.value = value;
  input.fire(event);
}
function unchanged(api: Inspector, record: unknown, bytes: string) {
  expect(JSON.stringify(record)).toBe(bytes);
  const result = api.collect(record);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(bytes);
}

describe("list inspector widget", () => {
  it("edits, moves and removes chips independently in two slots of the same panel", () => {
    const ui = panel({
      [left]: { mode: "values", path: "props.dyn.compare.left_chips", max: 3 },
      [right]: { mode: "values", path: "props.dyn.compare.right_chips", max: 3 },
    });
    const compare = { right: "after.jpg", left_chips: ["Before", "  {{v:b}}  "], right_chips: ["After"],
      spans: { b: { var: "answer.bmi" } } };
    const part = { type: "ImageBlock", question_id: "photos", props: { dyn: { compare }, alt: "Profile" } };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    unchanged(ui.api, part, bytes);
    const a = ui.slot(left), b = ui.slot(right);
    expect(a.querySelectorAll("input").map(input => input.value)).toEqual(compare.left_chips);
    expect(b.querySelector("input")!.value).toBe("After");
    expect(button(a, "Move item 1 up").disabled).toBe(true);
    expect(button(a, "Move item 2 down").disabled).toBe(true);
    edit(a.querySelector("input")!, "Edited");
    button(a, "Move item 1 down").click();
    button(a, "+ Add chip").click();
    edit(a.querySelectorAll("input")[2]!, "Third");
    expect(button(a, "+ Add chip").disabled).toBe(true);
    button(a, "+ Add chip").click();
    expect(a.querySelectorAll("li")).toHaveLength(3);
    expect(button(b, "+ Add chip").disabled).toBe(false);
    button(a, "Move item 3 up").click();
    button(a, "Remove item 3").click();
    expect(button(a, "+ Add chip").disabled).toBe(false);
    ui.populate(part);
    const expected = structuredClone(part);
    expected.props.dyn.compare.left_chips = ["  {{v:b}}  ", "Third"];
    const first = ui.api.collect(part);
    expect(first.changed).toBe(true);
    expect(JSON.stringify(first.record)).toBe(JSON.stringify(expected));
    edit(b.querySelector("input")!, "Other side", "change");
    expected.props.dyn.compare.right_chips = ["Other side"];
    expect(JSON.stringify(ui.api.collect(part).record)).toBe(JSON.stringify(expected));
    expect(JSON.stringify(part)).toBe(bytes);
  });

  it("keeps a re-populated draft on its part when two parts without question_id have identical messages", () => {
    const ui = panel({ [ring]: { mode: "values", path: "props.fill.messages" } });
    const part = { type: "Visual", props: { fill: { messages: ["Original"] } } };
    const other = structuredClone(part);
    ui.populate(part);
    edit(ui.slot(ring).querySelector("input")!, "Revised");
    ui.populate(part);
    const edited = ui.api.collect(part);
    expect(edited.changed).toBe(true);
    expect(edited.record.props.fill.messages).toEqual(["Revised"]);

    // Closing the panel flushes the draft. Reopening allows an edit back to the old value.
    ui.populate(null);
    ui.populate(part);
    edit(ui.slot(ring).querySelector("input")!, "Original");
    expect(ui.api.collect(part)).toEqual({ changed: true, record: other });

    ui.populate(other);
    // A stale draft would overwrite a later canvas edit to the second part.
    other.props.fill.messages.push("Added on canvas");
    const bytes = JSON.stringify(other);
    ui.collectScratch(ring, other);
    unchanged(ui.api, other, bytes);
  });

  it.each([[loading, "LoadingSteps"], [ring, "Visual"]])("keeps absent messages absent and enforces eight rows for %s", (id, type) => {
    const ui = panel({ [id]: { mode: "values", path: "props.fill.messages", max: 8, row: "text" } });
    const part = { type, question_id: "loader", props: { fill: { mode: "time", seconds: 2, show: "percent" } } };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    unchanged(ui.api, part, bytes);
    const slot = ui.slot(id);
    button(slot, "+ Add message").click();
    button(slot, "Remove item 1").click();
    unchanged(ui.api, part, bytes);
    // A different editor could already have changed this path on the scratch.
    const other = { props: { fill: { messages: ["From another control"] } } };
    ui.collectScratch(id, other);
    expect(other.props.fill.messages).toEqual(["From another control"]);
    const messages = Array.from({ length: 8 }, (_, i) => "Message " + (i + 1));
    messages.forEach((message, i) => {
      button(slot, "+ Add message").click();
      edit(slot.querySelectorAll("input")[i]!, message);
    });
    expect(button(slot, "+ Add message").disabled).toBe(true);
    button(slot, "+ Add message").click();
    expect(slot.querySelectorAll("li")).toHaveLength(8);
    const result = ui.api.collect(part);
    expect(result.changed).toBe(true);
    expect(result.record).toEqual({ ...part, props: { fill: { ...part.props.fill, messages } } });
    expect(JSON.stringify(part)).toBe(bytes);
  });

  it("keeps legacy values intact and lets the operator remove excess rows explicitly", () => {
    const ui = panel({ [ring]: { mode: "values", path: "props.fill.messages", max: 8 } });
    const messages = [...Array.from({ length: 8 }, (_, i) => "Saved " + i), { legacy: true }];
    const part = { props: { fill: { messages } } };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    const slot = ui.slot(ring);
    expect(slot.querySelectorAll("li")).toHaveLength(9);
    expect(slot.textContent).toContain("Custom (kept)");
    ui.api.onInput(ring);
    unchanged(ui.api, part, bytes);
    edit(slot.querySelector("input")!, "Revised");
    expect(() => ui.api.collect(part)).toThrow("Keep at most 8 items");
    expect(JSON.stringify(part)).toBe(bytes);
    button(slot, "Remove item 2").click();
    expect(ui.api.collect(part).record.props.fill.messages).toEqual(["Revised", ...messages.slice(2)]);
    const custom = { props: { fill: { messages: "legacy" } } };
    ui.populate(custom);
    expect(slot.textContent).toBe("Custom (kept)");
    ui.api.onInput(ring);
    unchanged(ui.api, custom, JSON.stringify(custom));
  });

  it("targets the selected $row, follows a moved row and can undo an installed edit", () => {
    const ui = panel({ [right]: { mode: "values", path: "children.$row.props.dyn.compare.right_chips", max: 3 } });
    const part = { type: "Columns", children: ["First", "Second"].map((name, i) => ({
      type: "ImageBlock", question_id: "child" + i, props: { dyn: { compare: { right: name + ".jpg", right_chips: [name] } } },
    })) };
    const slot = ui.slot(right);
    ui.populate(part);
    expect(slot.querySelector("button")).toBeNull();
    ui.populate(part, 1);
    expect(slot.querySelector("input")!.value).toBe("Second");
    edit(slot.querySelector("input")!, "Changed");
    part.children.reverse(); // The outline moved the selected image before Save.
    const expected = structuredClone(part);
    expected.children[0]!.props.dyn.compare.right_chips = ["Changed"];
    const saved = ui.api.collect(part);
    expect(saved.changed).toBe(true);
    expect(JSON.stringify(saved.record)).toBe(JSON.stringify(expected));
    unchanged(ui.api, saved.record, JSON.stringify(expected));
    edit(slot.querySelector("input")!, "Second");
    const undo = ui.api.collect(saved.record);
    expect(undo.changed).toBe(true);
    expect(JSON.stringify(undo.record)).toBe(JSON.stringify(part));
    ui.populate(undo.record, 2);
    expect(slot.querySelector("input")).toBeNull();
    ui.api.onInput(right);
    unchanged(ui.api, undo.record, JSON.stringify(part));
  });

  it("edits review text and names while preserving stars, rules and other stored fields on a move", () => {
    const ui = panel({ [reviews]: { mode: "values", path: "props.reviews", row: "pair" } });
    const one = { stars: 3.5, name: " First ", text: "original", verified: false, conditional: { field: "plan", eq: "one" } };
    const two = { name: "Second", stars: 4, text: "second", photo: "author.jpg" };
    const part = { type: "Reviews", props: { reviews: [one, two], order: "as_listed" } };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    unchanged(ui.api, part, bytes);
    const slot = ui.slot(reviews);
    expect(slot.querySelectorAll("input").map(input => input.value)).toEqual(["original", " First ", "second", "Second"]);
    edit(slot.querySelector("input")!, "Updated");
    button(slot, "Move item 1 down").click();
    button(slot, "+ Add review").click();
    const fields = slot.querySelectorAll("li")[2]!.querySelectorAll("input");
    edit(fields[0]!, "New review");
    edit(fields[1]!, "Third");
    const expected = [two, { ...one, text: "Updated" }, { stars: 5, text: "New review", name: "Third" }];
    expect(JSON.stringify(ui.api.collect(part).record)).toBe(JSON.stringify({ ...part, props: { ...part.props, reviews: expected } }));
    expect(JSON.stringify(part)).toBe(bytes);
  });

  it("round-trips two-string pairs and keeps extra fields on icon/text pairs", () => {
    const ui = panel({ [reviews]: { mode: "values", path: "items", row: "pair" } });
    const pairs = { items: [["First", "detail"], ["Second", "other"]] };
    ui.populate(pairs);
    edit(ui.slot(reviews).querySelectorAll("input")[1]!, "revised");
    button(ui.slot(reviews), "+ Add item").click();
    expect(ui.api.collect(pairs).record.items).toEqual([["First", "revised"], ["Second", "other"], ["", ""]]);

    const badges = "part-trust/content/badges";
    const trust = panel({ [badges]: { mode: "values", path: "props.items", row: "pair" } });
    const part = { type: "TrustBar", props: { items: [{ text: "Original", icon: "✓", kept: { a: 1 } }, { text: "No icon" }] } };
    const expected = structuredClone(part);
    expected.props.items[0]!.text = "Revised";
    trust.populate(part);
    edit(trust.slot(badges).querySelectorAll("input")[1]!, "Revised");
    expect(JSON.stringify(trust.api.collect(part).record)).toBe(JSON.stringify(expected));
  });

  it("edits step labels on the progress settings record and keeps their screen assignments", () => {
    const ui = panel({ [steps]: { mode: "values", path: "sections.segments", max: 8 } });
    const progress = { sections: { segments: [{ label: "Start", screens: ["welcome"] }, { label: "Finish", screens: ["end"] }],
      hide_on: [], hide_unmapped: true } };
    const bytes = JSON.stringify(progress);
    ui.populate(progress);
    unchanged(ui.api, progress, bytes);
    const slot = ui.slot(steps);
    edit(slot.querySelector("input")!, "Introduction");
    button(slot, "Move item 1 down").click();
    button(slot, "+ Add step").click();
    edit(slot.querySelectorAll("input")[2]!, "Summary");
    const result = ui.api.collect(progress);
    expect(result.record.sections.segments).toEqual([
      progress.sections.segments[1], { label: "Introduction", screens: ["welcome"] }, { label: "Summary", screens: [] },
    ]);
    expect(progressArea.validate(result.record)).toEqual([]);
    expect(JSON.stringify(progress)).toBe(bytes);
  });

  it.each([
    ["part-card/content/parts-inside", "CardPanel"],
    ["part-group/content/parts-inside", "Stack"],
    ["part-grid/content/parts-inside", "GridContainer"],
    ["part-sticky/content/parts-inside", "CardPanel"],
    ["part-columns/content/left-column", "Columns"],
    ["part-columns/content/right-column", "Columns"],
    ["part-slides/content/slides", "Stack"],
  ])("shows the children of %s and opens the chosen part in the outline", (id, type) => {
    const ui = panel({ [id]: { mode: "children" } });
    const part = { type, question_id: "group", children: [
      { type: "TextBlock", question_id: "intro", props: { text: "<b>Introduction</b>" } },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
    ] };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    const slot = ui.slot(id);
    expect(slot.querySelectorAll("li").map(row => row.textContent)).toEqual(["<b>Introduction</b>", "Continue"]);
    expect(slot.querySelector("button, input, b")).toBeNull();
    const select = vi.fn();
    ui.api.studio = { ...studioEvents, select };
    ui.populate(part);
    const rows = slot.querySelectorAll("li");
    button(rows[1]!, "Open in outline").click();
    expect(select.mock.calls).toEqual([["next"]]);
    ui.api.onInput(id);
    ui.collectScratch(id, part);
    unchanged(ui.api, part, bytes);
    ui.populate({ type: "Stack", question_id: "empty" });
    button(slot, "Open in outline").click();
    expect(select).toHaveBeenLastCalledWith("empty");
  });

  it("links directly to the owning pop-up rules and event plan without collecting data", () => {
    const ui = panel({ [pause]: { mode: "link", to: "#popups" }, [events]: { mode: "link", to: "#event-plan" } });
    const part = { type: "Visual", props: { kind: "ring", fill: { pause_for_popup: true } } };
    const bytes = JSON.stringify(part);
    ui.populate(part);
    for (const [id, title, to] of [[pause, "Pop-up rules", "#popups"], [events, "Event plan", "#event-plan"]] as const) {
      const slot = ui.slot(id);
      const links = slot.querySelectorAll("a");
      expect(links).toHaveLength(1);
      expect(links[0]!.textContent).toBe(title);
      expect(links[0]!.getAttribute("href")).toBe(to);
      expect(slot.querySelector("input, button")).toBeNull();
      links[0]!.click();
      ui.api.onInput(id);
      ui.collectScratch(id, part);
    }
    unchanged(ui.api, part, bytes);
  });
});
