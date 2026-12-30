import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { renderStudioInspector, SECTION_STUDIO_SCRIPT, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const entry = "part-car";
const content = entry + "/content/";
const source = content + "answers-come-from";
const asks = content + "this-question-asks-for";
const makeField = content + "the-make-comes-from";
const yearField = content + "the-year-comes-from";
const featured = content + "featured-makes-shown-first-required";
const cards = content + "show-the-newest-years-as-cards";
const other = content + "other-card-label";
const lookup = content + "try-it/look-up-a-make";
const year = content + "try-it/year";
const rows = {
  [asks]: "[data-vehicle-asks-group]",
  [makeField]: '[data-vehicle-link="make"]',
  [yearField]: '[data-vehicle-link="year"]',
  [featured]: "[data-vehicle-featured-wrap]",
  [cards]: "[data-vehicle-year-cards]",
  [other]: "#lg-vehicle-other-label",
  [lookup]: "[data-vehicle-lookup]",
  [year]: "[data-vehicle-lookup-year]",
};
const roots = ["[data-vehicle-source-wrap]", "[data-vehicle-choices-wrap]"];
const owns = ["choice_source", "vehicle_asks", "vehicle_make_field", "vehicle_year_field", "vehicle_featured_makes",
  "vehicle_year_cards", "vehicle_other_label"].map(key => "props." + key);
const widget = "test-covered-vehicle";
type Part = { type: string; question_id: string; props: Record<string, unknown> };
type Section = { id: number; content_json: string; public_id: string };
interface Client {
  select(node: Part): void;
  populate(entry: string, node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { control: string; path: string }[];
}

function islandBlock(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from === -1 || to === -1) throw new Error("Missing Studio block " + start);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function islandFunction(name: string) {
  const fn = SECTION_STUDIO_SCRIPT.match(new RegExp("^  function " + name + "\\([^\\n]*?\\) \\{(?:[^\\n]*\\}$|[\\s\\S]*?^  \\})", "m"));
  if (!fn) throw new Error("Missing Studio function " + name);
  return fn[0];
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("legacy-dom covered rows on live-copy car sections", () => {
  let sections: Section[];
  beforeAll(() => {
    sections = JSON.parse(readFileSync(copy, "utf8"));
    registerInspectorWidget({
      id: widget, lane: "1", owns, source: {
        kind: "legacy-dom", selector: roots[0]!, populate: "populateVehicleSource", collect: "",
        uses: {
          vehicle: { roots, populate: "populateVehicleSource", collect: "", direct: true },
          collected: { roots, populate: "populateVehicleSource", collect: "collectOne", save: ["changed", "record"] },
        },
      },
    });
    // Native methods used when forwarding the edit and when the catalogue text lookup receives Studio's make select.
    Object.assign(MiniNode.prototype, {
      dispatchEvent(this: MiniNode, event: Event) { this.fire(event.type); return true; },
      replaceChild(this: MiniNode, next: MiniNode, old: MiniNode) {
        const index = this.childNodes.indexOf(old);
        if (index < 0) throw new Error("Missing child");
        next.parentNode?.removeChild(next);
        this.childNodes[index] = next;
        next.parentNode = this;
        old.parentNode = null;
        return old;
      },
    });
  });
  afterAll(() => {
    Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent");
    Reflect.deleteProperty(MiniNode.prototype, "replaceChild");
  });
  afterEach(() => { vi.restoreAllMocks(); });

  function open(sectionId: number, use = "vehicle", selectors = rows) {
    const section = sections.find(row => row.id === sectionId)!;
    const sectionContent: { components: Part[] } = JSON.parse(section.content_json);
    const node = sectionContent.components.find(part => part.props?.choice_source === "vehicle")!;
    const before = structuredClone(sectionContent);
    const binding: WidgetBinding = { kind: "widget", widget, covers: [source, ...Object.keys(rows)], owns, config: { use, rows: selectors } };
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry], bindings: { [source]: binding }, pending: [] }]);
    vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ [node.type + "?props.choice_source=vehicle"]: entry }]);
    const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: section.public_id }, { entries: [entry] });
    const document = miniDocument('<body><aside id="lg-studio-inspector"><div data-insp-legacy hidden></div>' + html + "</aside></body>");
    const legacy = document.querySelector("[data-insp-legacy]")!;
    const studio = miniDocument(renderStudioInspector(defaultFunnelDesign as never, section.public_id));
    for (const selector of roots) legacy.appendChild(studio.querySelector(selector)!);
    const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
    let selected = node;
    const mutations = vi.fn();
    const collectOne = vi.fn((target: MiniNode, record: Part) => {
      // An incremental collector must see the Studio target exactly once, including across Save and repaint.
      if (target.hasAttribute("data-vehicle-year-cards")) record.props.vehicle_year_cards = Number(record.props.vehicle_year_cards) + 1;
      if (target.id === "lg-vehicle-other-label") record.props.vehicle_other_label = target.value;
    });
    const fetch = vi.fn(async () => Response.json({ make_id: 448, name: "Toyota", years: [
      { year: 2023, models: [] }, { year: 2021, models: [] },
    ] }));
    // mini-dom has no mutation queue. Deliver the notification at the actual updated Studio subtree.
    const observers = new Map<MiniNode, () => void>();
    class MutationObserver {
      constructor(private changed: () => void) {}
      observe(target: MiniNode, options: { childList: boolean; subtree: boolean }) {
        if (options.subtree && options.childList) observers.set(target, this.changed);
      }
    }
    function deliverMutation(target: MiniNode) {
      for (let node: MiniNode | null = target; node; node = node.parentNode) observers.get(node)?.();
    }
    const sandbox = {
      window, document, Event, MutationObserver, fetch, selectedNode: () => selected, afterModelChange: mutations, collectOne,
      state: { public_id: section.public_id, content: sectionContent }, studioMeta: { types: studioTypeMeta() },
    };
    const script = [
      ...["trimStr", "clearChildren", "typeMeta", "isContainerType", "walkTree", "ensureObj", "setOrDelete", "cleanupEmpty",
        "inspectorFieldValue", "collectInspectorField"].map(islandFunction),
      islandBlock("  var VEHICLE_SOURCE_KINDS =", "  // Headline names (owner decision"),
      "vehicleUi.live = { makes: [{ make_id: 448, name: 'Toyota' }, { make_id: 999, name: 'Extra make' }], default_featured: [] };",
      "vehicleUi.linksFor = state.public_id; vehicleUi.links = [{ asks: 'make', field: 'make_two' }, { asks: 'year', field: 'year_two' }];",
      "function populateInspector() { var i, node = selectedNode();",
      islandBlock("\n    var fieldEls = document.querySelectorAll('[data-inspector-field]');", "    var ovEls ="),
      "populateVehicleSource(node); }",
    ];
    if (use === "vehicle") script.push(
      islandBlock("\n  var fieldEls = document.querySelectorAll('[data-inspector-field]');", "  var ovEls ="),
      islandBlock("  var choiceSourceEls =", "  // v3.1 R3b deliverable 4"),
    );
    runInNewContext(script.join("\n") + "\n" + inspectorClientScript(), sandbox);
    const client = window.__LG_INSPECTOR__;
    function select(part: Part) {
      selected = part;
      runInNewContext("populateInspector()", sandbox);
      client.select(part);
    }
    select(node);
    const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
    const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
    const studioField = (id: string) => field(source).querySelector(rows[id]!)!;
    const paths = () => client.changes().map(change => [change.control, change.path]);
    return { client, select, node, field, input, studioField, paths, before, sectionContent, mutations, collectOne, document, fetch, deliverMutation };
  }

  it("opens S56 at 12, sends one change to Studio, and saves only the validated year-card count", () => {
    const ui = open(56);
    expect(ui.node.props.vehicle_year_cards).toBe(12);
    expect(ui.studioField(cards).value).toBe("12");
    expect(ui.input(cards).value).toBe("12");
    expect(ui.input(other).value).toBe("Older year");
    expect(ui.input(makeField).value).toBe("car_make");
    expect(ui.field(asks).querySelector('[data-insp-option="Year"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(ui.client.collect(ui.node).changed).toBe(false);
    expect(JSON.stringify(ui.sectionContent)).toBe(JSON.stringify(ui.before));
    expect(ui.paths()).toEqual([]);
    ui.select(ui.node);
    ui.input(cards).value = "4";
    ui.input(cards).fire("input");
    ui.input(cards).fire("change");
    const result = ui.client.collect(ui.node);
    expect(result.changed).toBe(true);
    expect(result.record.props.vehicle_year_cards).toBe(4);
    expect(ui.paths()).toEqual([[source, "props.vehicle_year_cards"]]);
    expect(ui.mutations).toHaveBeenCalledTimes(1);
    const saved = { ...ui.sectionContent, components: ui.sectionContent.components.map(node => node === ui.node ? result.record : node) };
    const expected = structuredClone(ui.before);
    expected.components.find(node => node.question_id === ui.node.question_id)!.props.vehicle_year_cards = 4;
    expect(JSON.stringify(saved)).toBe(JSON.stringify(expected));
    expect(validateSectionContent(saved).errors).toEqual([]);

    const studioCards = ui.studioField(cards);
    studioCards.value = "24";
    studioCards.fire("change");
    expect(ui.input(cards).value).toBe("12"); // Studio clamps this at its own boundary.
    expect(ui.client.collect(ui.node).changed).toBe(false);
    expect(ui.paths()).toEqual([]);
  });

  it("drives the real Make/Year/Model buttons, linked selects and Other label from their own rows", () => {
    const ui = open(57);
    expect(ui.input(yearField).value).toBe("car_year");
    for (const [id, value, key] of [[makeField, "make_two", "vehicle_make_field"], [yearField, "year_two", "vehicle_year_field"]] as const) {
      const select = ui.input(id);
      expect(select.querySelectorAll("option").map(option => option.value)).toContain(value);
      select.value = value;
      select.fire("change");
      expect(ui.client.collect(ui.node).record.props[key]).toBe(value);
    }
    ui.field(asks).querySelector('[data-insp-option="Year"]')!.click();
    expect(ui.node.props.vehicle_asks).toBe("year");
    expect(ui.node.props.vehicle_year_field).toBeUndefined();
    expect(ui.field(yearField).hidden).toBe(true);
    expect(ui.mutations).toHaveBeenCalledTimes(3);
    const yr = open(56);
    yr.input(other).value = "Earlier years";
    yr.input(other).fire("input");
    expect(yr.client.collect(yr.node).record.props.vehicle_other_label).toBe("Earlier years");
    expect(yr.paths()).toEqual([[source, "props.vehicle_other_label"]]);
    expect(yr.mutations).toHaveBeenCalledTimes(1);
  });

  it("mirrors the real featured list and its reorder, remove and add handlers", () => {
    const ui = open(55);
    const before = ui.node.props.vehicle_featured_makes as number[];
    const list = ui.field(featured);
    const displayedIds = () => list.querySelectorAll(".studio-vehicle-id").map(el => Number(el.textContent));
    expect(displayedIds()).toEqual(before);
    list.querySelectorAll("button").find(button => button.getAttribute("aria-label") === "Move down")!.click();
    expect(displayedIds()).toEqual([before[1], before[0], ...before.slice(2)]);
    list.querySelector('button[aria-label="Remove"]')!.click();
    const add = list.querySelector("select")!;
    add.value = "999";
    add.fire("change");
    expect(ui.client.collect(ui.node).record.props.vehicle_featured_makes).toEqual([before[0], ...before.slice(2), 999]);
    expect(ui.paths()).toEqual([[source, "props.vehicle_featured_makes"]]);
    expect(ui.mutations).toHaveBeenCalledTimes(3);
  });

  it("uses the second root for Try it and keeps both preview selections out of the section", async () => {
    const ui = open(56);
    expect(ui.document.querySelectorAll("[data-insp-covered-by]")).toHaveLength(8);
    const make = ui.input(lookup);
    expect(make.querySelectorAll("option").map(option => option.textContent)).toContain("Toyota");
    make.value = "448";
    make.fire("change");
    const realYear = ui.studioField(year);
    await vi.waitFor(() => expect(realYear.value).toBe("2023"));
    ui.deliverMutation(realYear);
    expect(ui.input(year).value).toBe("2023");
    ui.input(year).value = "2021";
    ui.input(year).fire("change");
    expect(realYear.value).toBe("2021");
    expect(ui.fetch).toHaveBeenCalledTimes(1);
    expect(ui.mutations).not.toHaveBeenCalled();
    expect(ui.client.collect(ui.node).changed).toBe(false);
    expect(JSON.stringify(ui.sectionContent)).toBe(JSON.stringify(ui.before));
    expect(ui.paths()).toEqual([]);
  });

  it("collects a covered edit once with the original Studio element and preserves prior edits on repaint", () => {
    const ui = open(56, "collected");
    const target = ui.studioField(cards);
    // Like the phone-mask editor, the island also registered its collector as a change listener.
    target.addEventListener("change", () => ui.collectOne(target, ui.node));
    ui.input(cards).click();
    ui.client.collect(ui.node);
    expect(ui.collectOne).not.toHaveBeenCalled();
    ui.input(cards).value = "13";
    ui.input(cards).fire("input");
    ui.input(cards).fire("change");
    const expected = { ...ui.node, props: { ...ui.node.props, vehicle_year_cards: 13 } };
    expect(ui.client.collect(ui.node)).toEqual({ record: expected, changed: true });
    expect(ui.client.collect(ui.node)).toEqual({ record: expected, changed: true });
    expect(ui.collectOne.mock.calls.map(([el]) => el === target)).toEqual([true]);
    ui.client.populate(entry, ui.node);
    expect(ui.input(cards).value).toBe("13");
    ui.input(other).value = "Years";
    ui.input(other).fire("input");
    expect(ui.client.collect(ui.node).record.props).toEqual({ ...expected.props, vehicle_other_label: "Years" });
    expect(ui.collectOne).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(ui.sectionContent)).toBe(JSON.stringify(ui.before));
  });

  it("only resolves configured selectors inside this use's two roots", () => {
    const ui = open(56, "vehicle", { ...rows, [cards]: "[data-decoy], " + rows[cards], [other]: "[data-decoy]" });
    const decoy = ui.document.createElement("input");
    decoy.setAttribute("data-decoy", "");
    decoy.value = "99";
    const slot = ui.field(source).querySelector("[data-insp-widget-slot]")!;
    // Put a matching input inside the slot but outside both Studio roots.
    slot.appendChild(decoy);
    ui.select(ui.node);
    // X3: a row whose Studio control is not drawn is hidden (as Studio hides it), never disabled with an excuse.
    expect(ui.field(other).hidden).toBe(true);
    expect(ui.field(other).hasAttribute("data-insp-unavailable")).toBe(false);
    expect(ui.input(cards).value).toBe("12");
    ui.input(cards).value = "3";
    ui.input(cards).fire("change");
    expect(ui.client.collect(ui.node).record.props.vehicle_year_cards).toBe(3);
    expect(decoy.value).toBe("99");
    expect(ui.paths()).toEqual([[source, "props.vehicle_year_cards"]]);
  });
});
