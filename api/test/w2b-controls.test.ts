// W2-B: controls a person needs to build walk 02/03/09/25 and 35–37 (evidence B/R4/B2-1b, B2-3, B3a gaps.md).
// Real stored shapes: ImageBlock and legal TextBlock nodes copied unchanged from prod-snapshot-3. There is no BigNumber or
// LegalNote in production, so those use the registered library tile and the LegalNote shape of fbc-4-16.
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups, dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

type Part = LeadgenComponentNode & { props: Record<string, unknown> };
interface Client {
  populate(entry: string, record: Part): void;
  collect(record: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}

const fixture = JSON.parse(readFileSync(new URL("./fixtures/w2b-prod-parts.json", import.meta.url), "utf8")) as {
  parts: { section: string; node: Part }[];
};
const entries = ["part-highlight", "part-picture", "part-legal", "part-text", "part-subheadline", "part-button"];
const allBindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
const allPending = new Set(SPEC_FILES.flatMap(file => file.pending));

let client: Client;
let document: ReturnType<typeof miniDocument>;
let panels: string;
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries });
  const vars = dynInspectorGroups().find(group => group.key === "vars")!;
  script = new Script([vars.script, inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
});
// A fresh inspector per opened part, as fbc-4-16 does.
function mount() {
  document = miniDocument('<html><head></head><body><aside id="lg-studio-inspector"></aside>' + panels + "</body></html>");
  // The values widget places its picker beside the legal textarea.
  function insertAdjacentElement(this: MiniNode, _position: string, sibling: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
  }
  for (const el of document.querySelectorAll("input, textarea")) Object.assign(el, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const groups: Record<string, unknown> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } };
  client = script.runInNewContext({
    document, window, Event, URL, MutationObserver: class { observe() {} },
    fetch: () => Promise.reject(new Error("no fetch in this test")),
  });
}

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}
function field(id: string): MiniNode {
  return document.querySelector('[data-insp-control="' + id + '"]')!;
}
function open(node: Part, entry: string) {
  valid(node);
  expect(entryForNode(node)).toBe(entry);
  const before = JSON.stringify(node);
  mount();
  client.populate(entry, node);
  // An untouched part writes nothing.
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(client.changes()).toEqual([]);
}
function pick(id: string, label: string) {
  const button = field(id).querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  expect(button!.hasAttribute("disabled"), label).toBe(false);
  button!.click();
}
function pressed(id: string) {
  return field(id).querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option");
}
function bigNumber(props: Record<string, unknown> = {}): Part {
  const tile = dynLibraryTiles().find(item => item.defaultType === "BigNumber")!;
  return { type: "BigNumber", question_id: "stat", props: { ...structuredClone(tile.defaultProps!), ...props } } as unknown as Part;
}

describe("Big stat · The number", () => {
  const id = "part-highlight/content/the-number";
  it("is bound to the number box and writes only props.number", () => {
    expect(allPending.has(id)).toBe(false);
    expect(allBindings[id]).toMatchObject({ kind: "widget", widget: "value-ref", owns: ["props.number"] });
    const node = bigNumber();
    open(node, "part-highlight");
    const input = field(id).querySelector('[data-insp-widget-slot="value-ref"] input[type="number"]')!;
    expect(input.value).toBe(String((node.props.number as { num: number }).num));
    input.value = "500";
    input.fire("input");
    expect(client.changes().map(change => change.path)).toEqual(["props.number"]);
    const saved = client.collect(node);
    expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, number: { num: 500 } } } });
    valid(saved.record);
  });
  it("keeps a stored range's far end and mode", () => {
    const node = bigNumber({ number: { num: 150 }, number_mode: "range", number_to: { num: 300 } });
    open(node, "part-highlight");
    const input = field(id).querySelector('[data-insp-widget-slot="value-ref"] input[type="number"]')!;
    expect(input.value).toBe("150");
    input.value = "200";
    input.fire("input");
    const saved = client.collect(node);
    expect(saved.record.props).toEqual({ ...node.props, number: { num: 200 } });
    valid(saved.record);
  });
});

describe("Picture · Width", () => {
  const id = "part-picture/style/width";
  const pictures = fixture.parts.map(part => part.node).filter(node => node.type === "ImageBlock" && entryForNode(node) === "part-picture");
  // Slice M05 (+ FG canvas drag handles) makes "Custom (drag the edge)" a working choice on Picture.
  it("offers every catalogue width, Custom (drag the edge) included", () => {
    expect(pictures.length).toBeGreaterThan(20);
    expect(allPending.has(id)).toBe(false);
    const labels = CATALOGUE.find(entry => entry.id === "part-picture")!.controls.find(control => control.id === id)!.options!
      .map(option => option.label);
    expect(labels).toEqual(["Small", "Medium", "Large", "Full", "Edge to edge", "Custom (drag the edge)"]);
    open(pictures[0]!, "part-picture");
    const options = field(id).querySelectorAll("[data-insp-option]");
    expect(options.map(el => el.getAttribute("data-insp-option"))).toEqual(labels);
    expect(options.filter(el => el.hasAttribute("disabled")).map(el => el.getAttribute("data-insp-option"))).toEqual([]);
  });
  it.each([0, 1, 2])("stores Edge to edge, then a preset, on real production picture %i", index => {
    const node = pictures[index * 7]!;
    open(node, "part-picture");
    pick(id, "Edge to edge");
    expect(client.changes().map(change => change.path)).toEqual(["props.dyn.picture.edge_to_edge"]);
    const edge = client.collect(node).record;
    expect(edge).toEqual({ ...node, props: { ...node.props, dyn: { ...(node.props.dyn as object), picture: { edge_to_edge: true } } } });
    valid(edge);
    open(edge, "part-picture");
    expect(pressed(id)).toBe("Edge to edge");
    pick(id, "Medium");
    const medium = client.collect(edge).record;
    // C-31 item 4 (X1): removing edge_to_edge also removes the props.dyn.picture (and a props.dyn) it leaves empty,
    // so the part's props are its original bytes again (was picture {} kept).
    const dynLeft = Object.keys((node.props.dyn ?? {}) as object).length > 0;
    expect(client.changes().map(change => change.path).sort()).toEqual(["design_overrides.size.width",
      ...(dynLeft ? [] : ["props.dyn"]), "props.dyn.picture", "props.dyn.picture.edge_to_edge"]);
    expect(medium.design_overrides).toEqual({ ...node.design_overrides, size: { width: "m" } });
    expect(JSON.stringify(medium.props)).toBe(JSON.stringify(node.props));
    expect(medium).toEqual({ ...node, design_overrides: { ...node.design_overrides, size: { width: "m" } } });
    valid(medium);
  });
  it("shows a custom pixel width as Custom (drag the edge) and leaves it untouched", () => {
    const node = { ...pictures[0]!, design_overrides: { size: { width: { custom_px: 240 } } } } as Part;
    const before = JSON.stringify(node);
    open(node, "part-picture");
    expect(pressed(id)).toBe("Custom (drag the edge)");
    expect(client.changes()).toEqual([]);
    expect(JSON.stringify(client.collect(node).record)).toBe(before);
  });
});

describe("Legal line · Position", () => {
  const id = "part-legal/style/position";
  const legalNote = (stick?: object): Part => ({
    type: "LegalNote", question_id: "notice",
    props: { html: "<p>Read the Terms.</p>", ...(stick && { dyn: { stick } }) },
  } as Part);
  it("stores At the bottom of the screen on a LegalNote and keeps the stick details", () => {
    expect(allPending.has(id)).toBe(false);
    const node = legalNote();
    open(node, "part-legal");
    expect(field(id).hidden).toBe(false);
    expect(pressed(id)).toBe("After the parts");
    pick(id, "At the bottom of the screen");
    const bottom = client.collect(node).record;
    expect(bottom.props).toEqual({ ...node.props, dyn: { stick: { to: "bottom" } } });
    valid(bottom);
    const detailed = legalNote({ to: "bottom", leave_room: false, hide: "scrolls_end" });
    open(detailed, "part-legal");
    expect(pressed(id)).toBe("At the bottom of the screen");
    pick(id, "At the bottom of the screen");
    expect(client.collect(detailed).changed).toBe(false);
    pick(id, "After the parts");
    const after = client.collect(detailed).record;
    expect(after.props).toEqual({ html: detailed.props.html, dyn: {} });
    valid(after);
  });
  it("is not offered on the real legal TextBlocks, whose stick the validator refuses", () => {
    const lines = fixture.parts.map(part => part.node).filter(node => node.type === "TextBlock");
    expect(lines.length).toBeGreaterThan(5);
    for (const node of lines) {
      open(node, "part-legal");
      expect(field(id).hidden).toBe(true);
    }
  });
});

describe("Show when on Text, Subheadline and Continue (walk 35–37)", () => {
  it.each(["part-text", "part-subheadline", "part-button"])("%s has a bound Show when in its Action tab", entry => {
    const id = entry + "/action/show-when";
    const control = CATALOGUE.find(item => item.id === entry)!.controls.find(item => item.id === id)!;
    expect(control).toMatchObject({ t: "rule", tab: "Action" });
    expect(allPending.has(id)).toBe(false);
    expect(allBindings[id]).toMatchObject({ kind: "widget", widget: "rules", owns: ["conditional"] });
    mount();
    const row = field(id);
    expect(row.querySelector('[data-insp-widget-slot="rules"]')).toBeTruthy();
    expect(row.textContent).not.toContain("Not available yet");
  });
});
