import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as adapter from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderTabStrip } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, Owner, ScalarBinding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { VEHICLE_SOURCE_TYPES } from "../src/leadgen/vehicles/props";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const ctx = { sectionPublicId: null, quoteId: 17, live: true };
const colours = "theme-colours";
const pageColour = colours + "/main/page";
const choice = "part-choice";
const answers = choice + "/content/answers";
const help = choice + "/content/help-line-under-the-answers";
const table = "part-answers-table";
const title = table + "/content/answer-details-open-a-row/title";
const yesNo = "part-yes-no";
const labelled = "part-button";

type Part = { type: string; question_id: string; props?: Record<string, unknown>; children?: Part[] };
type Choice = Part & { choices: { label: string; value: string }[] };
type Target = { row?: number; owner?: Owner };
interface Client {
  populate(id: string, record: object, target?: Target): void;
  openView(id: string, record: object, target?: Target): void;
  back(): void;
  select(record: Part): void;
  collect<T>(record: T): { record: T; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): unknown[];
  seedNewPart(type: string): object;
}

function scalar(path: string, owner: Owner = "part"): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, absentOption: "" };
}

function page(entries: string[], bindings: Record<string, Binding> = {}) {
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries, bindings, pending: [] }]);
  const document = miniDocument(renderInspectorV2(ctx, { entries }));
  const panels = new Map(document.querySelectorAll("[data-insp-entry]").map(panel => {
    // mini-dom models appendChild and removeChild but lacks the DOM insertion primitive.
    Object.assign(panel, { insertBefore(node: MiniNode, reference: MiniNode | null) {
      if (reference === node) return node;
      panel.appendChild(node);
      if (reference) {
        panel.childNodes.pop();
        panel.childNodes.splice(panel.childNodes.indexOf(reference), 0, node);
      }
      return node;
    } });
    return [panel.getAttribute("data-insp-entry")!, panel] as const;
  }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ document, window });
  const panel = (id: string) => panels.get(id)!;
  const field = (id: string) => panel(id.split("/")[0]!).querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  return { client: window.__LG_INSPECTOR__, document, panel, field, input };
}

function untouched(client: Client, record: object, before: string) {
  const collected = client.collect(record);
  expect(collected.changed).toBe(false);
  expect(JSON.stringify(collected.record)).toBe(before);
  expect(JSON.stringify(record)).toBe(before);
  expect(client.changes()).toEqual([]);
  expect(client.collectOwners()).toEqual([]);
}

function fixture<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, copy), "utf8"));
}

function components(section: { content_json: string }): Part[] {
  return JSON.parse(section.content_json).components;
}

afterEach(() => { vi.restoreAllMocks(); });

describe("C2 catalogue panels and views", () => {
  it("keeps default part HTML, renders named entries in order, and puts shared assets on the first panel only", () => {
    const parts = CATALOGUE.filter(entry => entry.kind === "part");
    expect(renderInspectorV2(ctx) === renderInspectorV2(ctx, { entries: parts.map(entry => entry.id) })).toBe(true);
    const ids = [colours, parts[0]!.id, table];
    const ui = page(ids);
    expect(ui.document.querySelectorAll("[data-insp-entry]").map(el => el.getAttribute("data-insp-entry"))).toEqual(ids);
    for (const selector of ["style[data-insp-styles]", "script[data-insp-display]"]) {
      expect(ui.document.querySelectorAll(selector)).toEqual([ui.panel(colours).querySelector(selector)]);
    }
    expect(renderTabStrip(parts[0]!)).toBe(renderTabStrip(parts[0]!, true));
    expect(renderTabStrip(parts[0]!, false)).not.toContain("<style");
    const empty = miniDocument(renderInspectorV2(ctx, { entries: [] }));
    expect(empty.querySelectorAll("[data-insp-entry], [data-insp-styles], [data-insp-display]")).toHaveLength(0);
  });

  it("passes the config of each slot to the server HTML hook, including nested slots of the same widget", () => {
    // L4-03 replaced the pinned state (L1-INT2-1)
    const widget = "test-slot-hook";
    if (!adapter.inspectorWidgets().some(def => def.id === widget)) {
      adapter.registerInspectorWidget({ id: widget, lane: "1", owns: [], source: { kind: "script", html: () => "", script: "" } });
    }
    const binding = (id: string, groupKey: string): WidgetBinding =>
      ({ kind: "widget", widget, owns: [], covers: [id], config: { groupKey } });
    const original = adapter.widgetServerHtml;
    const hook = vi.spyOn(adapter, "widgetServerHtml").mockImplementation((def, config?: WidgetBinding["config"]) =>
      def.id === widget ? `<output data-slot-group>${config?.groupKey ?? ""}</output>` : original(def));
    const ui = page([choice, table], { [answers]: binding(answers, "choices"), [title]: binding(title, "details") });
    expect([answers, title].map(id => ui.field(id).querySelector("[data-slot-group]")?.textContent))
      .toEqual(["choices", "details"]);
    expect(hook).toHaveBeenCalledWith(expect.objectContaining({ id: widget }), { groupKey: "choices" });
    expect(hook).toHaveBeenCalledWith(expect.objectContaining({ id: widget }), { groupKey: "details" });
    const record = { type: "ButtonAnswerGroup", props: {} };
    const before = JSON.stringify(record);
    ui.client.populate(choice, record);
    untouched(ui.client, record, before);
  });

  it("carries the owner through caption links and nested views, then drops Back on a new selection", () => {
    const board = "fn-board";
    const links = board + "/funnel/look";
    const fromColours = colours + "/main/brand-and-buttons-2";
    const detail = table + "/content/answer-details-open-a-row/small-line-under-the-label";
    const ui = page([board, colours, table], {
      [links]: { kind: "link", to: "view:" + colours },
      [pageColour]: scalar("palette.page_background", "funnel-theme"),
      [fromColours]: { kind: "link", to: "view:" + table },
      [title]: scalar("palette.page_background", "funnel-theme"),
      [detail]: scalar("public_id", "section"),
    });
    const record = { palette: { page_background: "page_background" } };
    const before = JSON.stringify(record);
    ui.client.populate(board, record, { owner: "funnel-theme" });
    const captions = ui.field(links).querySelectorAll("a");
    expect(captions.map(link => [link.getAttribute("href"), link.getAttribute("data-insp-view")]))
      .toEqual([["#", colours], ["#", colours]]);
    expect(captions[0]!.click().defaultPrevented).toBe(true);
    expect(ui.input(pageColour).value).toBe(record.palette.page_background);
    ui.field(fromColours).querySelector("a")!.click();
    expect(ui.input(title).value).toBe(record.palette.page_background);
    ui.client.back();
    expect(ui.panel(colours).firstChild?.hasAttribute("data-insp-back")).toBe(true);
    const section = { public_id: "section-1" };
    ui.client.openView(table, section, { owner: "section" });
    expect(ui.input(detail).value).toBe(section.public_id);
    untouched(ui.client, section, '{"public_id":"section-1"}');
    ui.client.back();
    expect(ui.input(pageColour).value).toBe(record.palette.page_background);
    ui.client.back();
    expect(ui.panel(board).hidden).toBe(false);
    expect(ui.document.querySelector("[data-insp-back]")).toBeNull();
    untouched(ui.client, record, before);
    ui.client.openView(colours, record, { owner: "funnel-theme" });
    ui.client.populate(table, record, { owner: "funnel-theme" });
    ui.client.back();
    expect(ui.panel(table).hidden).toBe(false);
    expect(ui.document.querySelector("[data-insp-back]")).toBeNull();
    untouched(ui.client, record, before);
  });
});

describe("C3 predicate priority", () => {
  it("uses equality, presence, kind, and plain type in order on both sides, and seeds the bare type", () => {
    const typeMap = {
      "TwoButtonYesNo?props.flag": "part-choice",
      "TwoButtonYesNo?props.longer": table,
      "TwoButtonYesNo?props.kind=x": choice,
      "TwoButtonYesNo?props.first=0": labelled,
      "TwoButtonYesNo?props.other=0": "part-number",
      "TwoButtonYesNo?props.longer=false": table,
      "TwoButtonYesNo?props.missing=undefined": table,
      "TwoButtonYesNo?props.constructor": table,
      "TwoButtonYesNo:plain": "part-date",
      TwoButtonYesNo: yesNo,
    };
    const maps = vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([typeMap]);
    const ui = page([...new Set(Object.values(typeMap))]);
    for (const [props, expected] of [
      [{ kind: "x", first: 0, other: 0, longer: "present" }, labelled],
      [{ kind: "x", longer: false }, table],
      [{ kind: "x", longer: "" }, choice],
      [{ kind: "plain", flag: "", longer: 0 }, table],
      [{ kind: "plain", flag: 0, longer: null }, choice],
      [{ kind: "plain", flag: false, longer: null }, "part-date"],
      [{ flag: null }, yesNo],
    ] as const) {
      const node = { type: "TwoButtonYesNo", question_id: "q", props };
      const before = JSON.stringify(node);
      expect(entryForNode(node)).toBe(expected);
      ui.client.select(node);
      expect(ui.panel(expected).hidden).toBe(false);
      untouched(ui.client, node, before);
    }
    maps.mockReturnValue([{ ...typeMap, "TwoButtonYesNo?type=TwoButtonYesNo": labelled }]);
    const seeds = page([yesNo, labelled], {
      [yesNo + "/content/yes-label"]: { ...scalar("props.yesLabel"), seed: { value: "Yes" } },
      [labelled + "/content/label"]: { ...scalar("props.label"), seed: { value: "Continue" } },
    });
    expect(entryForNode({ type: "TwoButtonYesNo" })).toBe(yesNo);
    expect(seeds.client.seedNewPart("TwoButtonYesNo")).toEqual({ yesLabel: "Yes" });
  });
});

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("C2 and C3 on the live copy", () => {
  it("drives a standalone theme-colours screen without Studio and collects only a touched theme path", () => {
    const funnel = fixture<{ id: number; theme_json: string }[]>("funnels.json").find(row => row.id === 12)!;
    const theme = JSON.parse(funnel.theme_json) as { palette: { page_background: string }; button_defaults: { fill: string } };
    const before = JSON.stringify(theme);
    const fill = colours + "/main/brand-and-buttons";
    const ui = page([colours], {
      [pageColour]: scalar("palette.page_background", "funnel-theme"),
      [fill]: scalar("button_defaults.fill", "funnel-theme"),
    });
    expect(ui.document.querySelectorAll("[data-insp-entry]")).toHaveLength(1);
    expect(ui.panel(colours).querySelectorAll("[data-insp-styles]")).toHaveLength(1);
    ui.client.populate(colours, theme, { owner: "funnel-theme" });
    expect(ui.panel(colours).hidden).toBe(false);
    expect(ui.input(pageColour).value).toBe(theme.palette.page_background);
    expect(ui.input(fill).value).toBe(theme.button_defaults.fill);
    untouched(ui.client, theme, before);
    ui.input(fill).value = "";
    ui.input(fill).fire("change");
    expect(ui.client.collect(theme)).toEqual({ changed: true, record: { ...theme, button_defaults: {} } });
    expect(ui.client.changes().map(change => change.path)).toEqual(["button_defaults.fill"]);
    expect(JSON.stringify(theme)).toBe(before);
  });

  it("routes vehicle sources and the marked TwoButtonYesNo and preserves every other live-copy route", () => {
    const rows = fixture<{ id: number; content_json: string }[]>("sections.json");
    function walk(nodes: Part[]): Part[] {
      return nodes.flatMap(node => [node, ...walk(node.children ?? [])]);
    }
    const all = rows.flatMap(row => walk(components(row)).map(node => ({ section: row.id, node })));
    const marked = components(rows.find(row => row.id === 4)!)[2]!;
    const plain = components(rows.find(row => row.id === 8)!)[2]!;
    const badge = all.find(({ section, node }) => section === 11 && node.type === "TextBlock" && node.props?.role === "secure_badge")!.node;
    expect([marked.type, marked.props?.selected_marker, plain.type, plain.props?.selected_marker])
      .toEqual(["TwoButtonYesNo", "wash", "TwoButtonYesNo", undefined]);
    const base: Record<string, string> = Object.assign(Object.create(null), ...specs.TYPE_MAPS);
    // contract part-trust, L1-INT6-2. L4-16 routes TextBlock by its stored role.
    const predicates = Object.entries(base).flatMap(([key, entry]) => {
      const match = /^([^?]+)\?props\.([^=]+)(?:=(.*))?$/.exec(key);
      return match ? [{ type: match[1]!, path: match[2]!, value: match[3], entry }] : [];
    }).sort((a, b) => Number(b.value !== undefined) - Number(a.value !== undefined) || b.path.length - a.path.length);
    const expectedEntries = all.map(({ section, node }) => {
      // contract part-car, L3-17/L3-06 (L1-INT3-1)
      if (VEHICLE_SOURCE_TYPES.has(node.type) && node.props?.choice_source === "vehicle") return "part-car";
      if (section === 4 && node.question_id === marked.question_id) return labelled;
      // P04 H4 (integration brief step 20): a plain Stack holding Contact's three boxes (any order) reopens as Contact.
      const dyn = (node.props as { dyn?: Record<string, unknown> } | undefined)?.dyn;
      const boxes = [0, 1, 2].map(i => node.children?.[i]?.type).sort().join();
      if (node.type === "Stack" && !dyn?.show_as && !dyn?.stick && !dyn?.scratch &&
          boxes === ["EmailInputQuestion", "NameFieldsGroup", "PhoneInputQuestion"].join()) return "part-contact";
      const predicate = predicates.find(({ type, path, value }) => {
        if (type !== node.type) return false;
        const stored = path.split(".").reduce<unknown>((parent, key) =>
          parent !== null && typeof parent === "object" && Object.hasOwn(parent, key) ? Reflect.get(parent, key) : undefined, node.props);
        return stored !== undefined && (value === undefined ? stored !== null && stored !== false : String(stored) === value);
      });
      const kind = node.props?.kind;
      const variant = typeof kind === "string" ? base[node.type + ":" + kind] : undefined;
      return predicate?.entry ?? variant ?? base[node.type] ?? "part-older";
    });
    vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([base, { "TwoButtonYesNo?props.selected_marker": labelled }]);
    const ui = page([...new Set(expectedEntries)]);
    expect(entryForNode(plain)).toBe(yesNo);
    expect(entryForNode(marked)).toBe(labelled);
    expect(entryForNode(badge)).toBe("part-trust");
    for (const [i, { node }] of all.entries()) {
      const before = JSON.stringify(node);
      const expected = expectedEntries[i]!;
      expect(entryForNode(node), node.question_id).toBe(expected);
      ui.client.select(node);
      expect(ui.panel(expected).hidden, node.question_id).toBe(false);
      untouched(ui.client, node, before);
    }
  });

  it("opens the answers table on row zero and restores the host's row and pending edit with Back", () => {
    const section = fixture<{ id: number; content_json: string }[]>("sections.json").find(row => row.id === 3)!;
    const node = components(section)[2]! as Choice;
    const before = JSON.stringify(node);
    expect(node.type).toBe("ButtonAnswerGroup");
    const ui = page([choice, table], {
      [answers]: { kind: "link", to: "view:" + table },
      [help]: scalar("props.help_text"),
      [title]: scalar("choices.$row.label"),
    });
    ui.client.populate(choice, node, { row: 1 });
    ui.client.openView(table, node, { row: 0 });
    expect(ui.panel(choice).hidden).toBe(true);
    expect(ui.panel(table).hidden).toBe(false);
    const back = ui.panel(table).querySelector("button[data-insp-back]")!;
    expect(back.textContent).toBe("‹ Back");
    expect(ui.panel(table).firstChild === back).toBe(true);
    expect(ui.input(title).value).toBe(node.choices[0]!.label);
    back.click();
    untouched(ui.client, node, before);

    ui.input(help).value = "Choose one";
    ui.input(help).fire("input");
    ui.client.openView(table, node, { row: 0 });
    ui.client.back();
    expect(ui.panel(choice).hidden).toBe(false);
    expect(ui.input(help).value).toBe("Choose one");
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.help_text"]);
    expect(ui.client.collect(node)).toEqual({ changed: true, record: { ...JSON.parse(before), props: { help_text: "Choose one" } } });

    const link = ui.field(answers).querySelector("a")!;
    expect(link.getAttribute("href")).toBe("#");
    expect(link.getAttribute("data-insp-view")).toBe(table);
    expect(link.click().defaultPrevented).toBe(true);
    expect(ui.input(title).value).toBe(node.choices[1]!.label);
    ui.client.populate(table, node, { row: 0 });
    expect(ui.client.collect(node).changed).toBe(true);
    ui.client.populate(table, node, { row: 1 });
    expect(ui.document.querySelectorAll("[data-insp-back]")).toHaveLength(1);
    ui.input(title).value = "Changed label";
    ui.input(title).fire("input");
    ui.client.back();
    const expected = JSON.parse(before);
    expected.props = { help_text: "Choose one" };
    expected.choices[1].label = "Changed label";
    expect(ui.client.collect(node)).toEqual({ changed: true, record: expected });
    expect(ui.client.changes().map(change => change.path).sort()).toEqual(["choices.1.label", "props.help_text"]);
    expect(ui.document.querySelector("[data-insp-back]")).toBeNull();
  });
});
