import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

// X7 (ruling C-30: "+ Value" beside every visitor text box, "It shows as a chip, never as code"): the editor places
// "+ Value", "Format of a value…" and the chip cover right after the box with insertAdjacentElement("afterend"),
// which mini-dom lacks; give the boxes and created elements the browser's method (only "afterend" is used).
function placeAfter(document: MiniDocument): void {
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode?.removeChild(sibling);
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
    return sibling;
  }
  for (const box of document.querySelectorAll("input, textarea")) Object.assign(box, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
}

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => { ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const walk13 = {
  id: 71, public_id: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2",
  headline_text: "What's your height?", subheadline_text: "We'll use this to determine your ideal weight loss pace.",
  content_json: '{"components":[{"type":"QuestionHeadline","question_id":"q_bound_headline","bind":"section_headline"},{"type":"Subheadline","question_id":"q_bound_subheadline","bind":"section_subheadline"}]}',
};
const row: typeof walk13 = existsSync(snapshot)
  ? JSON.parse(readFileSync(snapshot, "utf8")).find((section: { id: number }) => section.id === 71) : walk13;
const types = [["part-headline", "QuestionHeadline", "headline_text"], ["part-subheadline", "Subheadline", "subheadline_text"]] as const;
const appearance = "title_appearance";
type Bag = Record<string, unknown>;
function saved(type: string, dyn?: Bag): LeadgenComponentNode {
  const node = (JSON.parse(row.content_json).components as LeadgenComponentNode[]).find(part => part.type === type)!;
  return dyn ? { ...node, props: { ...node.props, dyn } } : node;
}
function open(entry: string, node: LeadgenComponentNode, paint?: (part: LeadgenComponentNode) => void) {
  const doc = miniDocument(renderInspectorV2({ sectionPublicId: row.public_id, quoteId: null, live: true }, { entries: [entry] }));
  placeAfter(doc);
  const list = [node];
  const selectedNode = () => list[0]!;
  const context = { document: doc, window: { addEventListener() {} }, selectedNode, ...(paint && {
    findRef: (id: string) => id === selectedNode().question_id ? { node: selectedNode(), list, index: 0 } : null,
    scheduleCanvasRender: () => paint(selectedNode()),
  }) };
  const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", context);
  client.studio = { selected: selectedNode, state: () => ({ public_id: row.public_id }), on() {} };
  client.records("section", { read: () => row, write: vi.fn() });
  client.select(node);
  const field = (path: string) => doc.querySelector(`[data-insp-control="${entry}/${path}"]`)!;
  return { client, field, doc, selectedNode, collect: () => client.collect(selectedNode()) };
}
const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors;
const draw = (node: LeadgenComponentNode) => renderSectionComponents([node], getFunnelDesign(), row);
const packList = (node: LeadgenComponentNode) => packsFor({ sections: [{ components: [toPublicComponent(node)] }] } as never).first;
type PreviewHooks = {
  decorateSection(section: { headline: string; subheadline: string }, root: MiniNode): void;
  decorateComponent(part: ReturnType<typeof toPublicComponent>, root: MiniNode): void;
};
let visitorHooks: PreviewHooks;
async function visitor(node: LeadgenComponentNode) {
  if (!visitorHooks) {
    vi.stubGlobal("window", { __LG_DYN__: { register: (_name: string, hooks: PreviewHooks) => { visitorHooks = hooks; } } });
    const packPath = "../src/public/leadgen/dynamic/r6-p06/client/pack";
    await import(packPath);
  }
  const dom = miniDocument('<section data-lg-section>' + draw(node) + "</section>");
  const root = dom.querySelector("[data-component-type]")!;
  visitorHooks.decorateSection({ headline: row.headline_text, subheadline: row.subheadline_text }, dom.querySelector("[data-lg-section]")!);
  visitorHooks.decorateComponent(toPublicComponent(node) as unknown as Parameters<typeof visitorHooks.decorateComponent>[0], root);
  return root;
}
const values = ["content/values-from-answers/btns-1", "content/values-from-answers/values-used"];
const highlights = ["content/highlight-words/btns-1", "content/highlight-words/highlighted"];

describe.each(types)("%s on stored Walk 13", (entry, type, textKey) => {
  it("claims exactly the catalogue title controls and removes both pending maps", () => {
    const ids = [...values, ...highlights, "content/hide-on-this-screen-the-text-is-kept", "style/size", "animation/count-up-time",
      ...(entry === "part-headline" ? ["style/look", "animation/count-up-from", "animation/several-numbers"] : [])];
    for (const path of ids) {
      const id = entry + "/" + path;
      expect(spec.pending, id).not.toContain(id);
      expect(spec.pendingReasons?.[id]).toBeUndefined();
      expect(PENDING_CONTROLS[id]).toBeUndefined();
    }
  });

  it("shows and restores the shared hide switch without changing the bound text, node, or other settings", () => {
    const part = saved(type, { spacing: { space_above_below: "s" }, hidden: true });
    const ui = open(entry, part);
    const toggle = ui.field("content/hide-on-this-screen-the-text-is-kept").querySelector("input")!;
    expect(toggle.checked).toBe(true);
    expect(ui.collect()).toEqual({ record: part, changed: false });
    expect(draw(part)).not.toContain(row[textKey]);
    toggle.checked = false;
    toggle.fire("change");
    const result = ui.collect();
    expect(result.changed).toBe(true);
    expect(result.record.bind).toBe(part.bind);
    expect(result.record.props.dyn.spacing).toEqual({ space_above_below: "s" });
    expect(ui.client.changes().map((edit: { path: string }) => edit.path)).toEqual(["props.dyn.hidden"]);
    expect(draw(result.record)).toContain(row[textKey].split(" ").at(-1));
    expect(errors(saved(type, { hidden: "yes" }))).not.toEqual([]);
  });

  it.each([undefined, false])("repaints the selected bound title on the live canvas, preserves Save and reverts to %s", original => {
    const part = original === false ? saved(type, { spacing: { space_above_below: "s" }, hidden: false }) : saved(type);
    const paints: string[] = [];
    const ui = open(entry, part, node => { paints.push(draw(node)); });
    const toggle = ui.field("content/hide-on-this-screen-the-text-is-kept").querySelector("input")!;
    const setHidden = (value: boolean) => {
      toggle.checked = value;
      toggle.fire("input");
      toggle.fire("change");
    };
    const word = row[textKey].split(" ").at(-1)!;
    expect(paints).toEqual([]);
    expect(ui.client.canSave()).toBe(false);

    setHidden(true);
    expect(paints).toHaveLength(1);
    expect(paints[0]).not.toContain(word);
    expect(ui.selectedNode()).toEqual(saved(type, { ...part.props?.dyn as Bag, hidden: true }));
    expect(ui.client.changes().map((edit: { path: string }) => edit.path)).toEqual(["props.dyn.hidden"]);
    setHidden(false);
    expect(paints).toHaveLength(2);
    expect(paints[1]).toContain(word);
    expect(JSON.stringify(ui.selectedNode())).toBe(JSON.stringify(part));
    expect(ui.client.canSave()).toBe(false);

    setHidden(true);
    ui.client.acceptSavedParts([ui.selectedNode()]);
    expect(ui.client.canSave()).toBe(false);
    expect(open(entry, ui.selectedNode()).field("content/hide-on-this-screen-the-text-is-kept").querySelector("input")!.checked).toBe(true);
  });

  it("starts at Theme and preserves other title style settings when size changes and when reset", () => {
    const plain = saved(type);
    const empty = open(entry, plain);
    const size = empty.field("style/size");
    expect(size.querySelector('[data-insp-option="Theme"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(empty.collect()).toEqual({ record: plain, changed: false });
    expect(empty.client.seedNewPart(type).props?.dyn?.title_appearance).toBeUndefined();
    const part = saved(type, { [appearance]: { size: "medium" }, text_look: { look: type === "Subheadline" ? "strong" : "band" } });
    const ui = open(entry, part);
    expect(ui.field("style/size").querySelector('[data-insp-option="Medium"]')!.getAttribute("aria-pressed")).toBe("true");
    ui.field("style/size").querySelector('[data-insp-option="Large"]')!.click();
    const result = ui.collect();
    expect(result.record).toEqual({ ...part, props: { dyn: { ...part.props!.dyn as Bag, [appearance]: { size: "large" } } } });
    expect(draw(result.record)).toContain(type === "QuestionHeadline" ? "font-size:2rem" : "font-size:1.25rem");
    expect(withPlainMediaUrls(() => draw(result.record))).toBe(draw(result.record));
    expect(errors(result.record)).toEqual([]);
    ui.field("style/size").querySelector('[data-insp-option="Theme"]')!.click();
    expect(ui.collect().record.props?.dyn?.title_appearance?.size).toBeUndefined();
    expect(errors(saved(type, { [appearance]: { size: type === "Subheadline" ? "extra_large" : "small" } }))).not.toEqual([]);
  });

  it("edits the enabled count-up time only, keeps explicit false, and disables the input while count-up is off", () => {
    const empty = saved(type);
    const untouched = open(entry, empty);
    const control = "animation/count-up-time";
    expect(untouched.field(control).querySelector("input")!.disabled).toBe(true);
    expect(untouched.collect()).toEqual({ changed: false, record: empty });
    const clock = { seconds: 2.5, from: 12, in_turn: false, speed: "steady" };
    const part = saved(type, { count_up: clock });
    const ui = open(entry, part);
    const input = ui.field(control).querySelector("input")!;
    expect(String(input.value)).toBe("2.5");
    expect(input.disabled).toBe(false);
    input.value = "4.2"; input.fire("input");
    const result = ui.collect();
    expect(result.record).toEqual(saved(type, { count_up: { ...clock, seconds: 4.2 } }));
    expect(errors(result.record)).toEqual([]);
    expect(errors(saved(type, { count_up: { seconds: 11 } }))).not.toEqual([]);
    expect(toPublicComponent(result.record).dyn?.count_up).toMatchObject({ seconds: 4.2, from: 12 });
    const toggle = ui.field("animation/count-up-when-shown").querySelector("input")!;
    toggle.checked = false; toggle.fire("change");
    expect(input.disabled).toBe(true);
    expect(ui.collect().record.props?.dyn?.count_up).toBeUndefined();
  });

  it("edits the selected words and their format, keeps the other phrases, and draws the same underline in Studio and the visitor pack", async () => {
    const text = row[textKey];
    const selected = textKey === "headline_text" ? "height" : "your ideal";
    const other = textKey === "headline_text" ? "your" : "weight";
    const part = saved(type, { highlight: { words: [other], colours: { [other]: "success" } } });
    const ui = open(entry, part);
    expect(ui.collect()).toEqual({ changed: false, record: part });
    const highlighted = ui.field(highlights[1]!);
    expect(highlighted.querySelector("tbody")!.textContent).toContain(other);
    const box = ui.field("content/" + entry.replace("part-", "")).querySelector("textarea")!;
    box.value = text;
    Object.assign(box, { selectionStart: text.indexOf(selected), selectionEnd: text.indexOf(selected) + selected.length });
    const controls = ui.field(highlights[0]!);
    const how = controls.querySelector("[data-p06-highlight-how]")!;
    how.value = "underlined"; how.fire("change");
    controls.querySelector("[data-p06-highlight-add]")!.click();
    const result = ui.collect();
    expect(result.record).toEqual(saved(type, {
      highlight: { words: [other, selected], colours: { [other]: "success" } },
      [appearance]: { word_styles: [{ words: selected, how: "underlined" }] },
    }));
    expect(errors(result.record)).toEqual([]);
    const reloaded = open(entry, result.record);
    expect(reloaded.field(highlights[1]!).querySelectorAll("[data-p06-row-how]").map(el => el.value)).toEqual(["colour", "underlined"]);
    expect(reloaded.collect()).toEqual({ changed: false, record: result.record });
    expect(errors(saved(type, { highlight: { words: [selected] }, [appearance]: { word_styles: [{ words: selected, how: "arbitrary" }] } })))
      .toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.title_appearance.word_styles" }));
    expect(packList(part)).not.toContain("r6-p06");
    expect(packList(result.record)).toContain("r6-p06");
    expect(withPlainMediaUrls(() => draw(result.record))).toContain("text-decoration:underline");
    const painted = await visitor(result.record);
    expect(painted.querySelectorAll("strong").find(word => word.textContent === selected)?.style.textDecoration).toBe("underline");
    expect(painted.querySelectorAll("strong").find(word => word.textContent === other)?.style.textDecoration).toBeUndefined();
  });
});

it("shows the stored headline look and switches all three choices, preserving weight, size and unrelated properties", () => {
  const part = saved("QuestionHeadline", { text_look: { weight: "bold", look: "band" }, [appearance]: { size: "large" } });
  const ui = open("part-headline", part);
  const look = ui.field("style/look");
  expect(look.querySelector('[data-insp-option="In a band"]')!.getAttribute("aria-pressed")).toBe("true");
  expect(ui.collect()).toEqual({ record: part, changed: false });
  look.querySelector('[data-insp-option="With a line under"]')!.click();
  const line = ui.collect().record;
  expect(line).toEqual(saved("QuestionHeadline", { text_look: { weight: "bold" }, [appearance]: { size: "large", line: true } }));
  expect(errors(line)).toEqual([]);
  expect(draw(line)).toMatch(/border-bottom:2px solid var\(--lg-/);
  const next = open("part-headline", line);
  expect(next.field("style/look").querySelector('[data-insp-option="With a line under"]')!.getAttribute("aria-pressed")).toBe("true");
  next.field("style/look").querySelector('[data-insp-option="Plain"]')!.click();
  expect(next.collect().record.props.dyn).toEqual({ text_look: { weight: "bold" }, [appearance]: { size: "large" } });
  expect(errors(saved("Subheadline", { [appearance]: { line: true } }))).not.toEqual([]);
});

it("edits count-up From and Several numbers independently without changing the saved speed and seconds", () => {
  const clock = { seconds: 2, speed: "steady", from: 7, in_turn: true };
  const part = saved("QuestionHeadline", { count_up: clock });
  const ui = open("part-headline", part);
  expect(ui.collect()).toEqual({ record: part, changed: false });
  const input = ui.field("animation/count-up-from").querySelector("input")!;
  expect(String(input.value)).toBe("7");
  input.value = "-3"; input.fire("input");
  expect(ui.collect().record).toEqual(saved("QuestionHeadline", { count_up: { ...clock, from: -3 } }));
  const order = ui.field("animation/several-numbers");
  expect(order.querySelector('[data-insp-option="Count one after another"]')!.getAttribute("aria-pressed")).toBe("true");
  order.querySelector('[data-insp-option="Count together"]')!.click();
  expect(ui.collect().record).toEqual(saved("QuestionHeadline", { count_up: { ...clock, from: -3, in_turn: false } }));
  expect(errors(saved("QuestionHeadline", { count_up: { in_turn: "yes", from: "0" } })).map(issue => issue.path)).toEqual(
    expect.arrayContaining(["components[0].props.dyn.count_up.in_turn", "components[0].props.dyn.count_up.from"]),
  );
});
