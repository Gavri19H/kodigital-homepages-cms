import { equipPanel } from "./helpers/compact-panel-dom";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScriptLazy } from "../src/admin/leadgen/inspector/engine";
import { VEHICLE_SOURCE_TYPES, type VehicleAsks } from "../src/leadgen/vehicles/props";
import * as vehicles from "../src/leadgen/vehicles/store";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { fieldCss } from "../src/public/leadgen/dynamic/r6-p04/appearance";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { role } from "../src/public/leadgen/look/roles/answer_card";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { parseDom, specIfMatches, visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const { applySelectionClasses } = await vi.importActual<{
  applySelectionClasses(root: MiniNode, value: string): void;
}>("../src/public/leadgen/runtime/render");

const control = "part-car/style/picked-answer-looks";
const asks: VehicleAsks[] = ["make", "year", "model"];
const cells = [...VEHICLE_SOURCE_TYPES].flatMap(type => asks.map(ask => ({ type, ask })));
const context: LeadgenSectionRenderCtx = {
  headline_text: "Choose", subheadline_text: null,
  vehicle: {
    snapshot: "2026-01-01", logos: {}, default_featured: [1, 2],
    makes: [{ make_id: 1, name: "A", slug: "a" }, { make_id: 2, name: "B", slug: "b" }],
    sample: { snapshot: "2026-01-01", make_id: 1, models: [{ model_id: "m_0000000001", name: "A1" }],
      years: [{ year: 2026, m: [0] }, { year: 2025, m: [0] }] },
  },
};
function question(type: string, ask: string): LeadgenComponentNode {
  return {
    type: type as LeadgenComponentNode["type"], question_id: "q_" + ask, internal_field: "vehicle_" + ask,
    props: { choice_source: "vehicle", vehicle_asks: ask,
      ...(ask === "make" ? { vehicle_featured_makes: [1, 2] } : { vehicle_make_field: "vehicle_make" }),
      ...(ask === "model" && { vehicle_year_field: "vehicle_year" }) },
  };
}

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
};
let db: SqliteDb, sectionPath: string;
let classic: Awaited<ReturnType<typeof inspector>>, newer: typeof classic;

// Use the same section and widget chunk on either side of the funnel's engine switch.
async function inspector(route: string) {
  const document = miniDocument(await page(db, route));
  equipPanel(document);
  const chunk = await servedWidgetChunk(document, env(db));
  const script = new Script(chunk + "\n;" + inspectorClientScriptLazy(lazyWidgetChunkUrl()) + "\nwindow.__LG_INSPECTOR__");
  const api: Inspector = script.runInNewContext({ document, window: { addEventListener() {} } });
  const panel = document.querySelector('[data-insp-entry="part-car"]')!;
  // The served inspector mounts deferred controls on first selection.
  api.select(question("ButtonAnswerGroup", "make"));
  const field = panel.querySelector(`[data-insp-control="${control}"]`)!;
  function open(node: LeadgenComponentNode) {
    api.select(node);
    panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
    expect(panel.hidden).toBe(false);
    return field.closest("[hidden]") === null;
  }
  return { api, field, open };
}

beforeAll(async () => {
  vi.spyOn(vehicles, "loadVehicleRenderData").mockResolvedValue({ ...context.vehicle!, sample: null });
  db = createDb();
  const quote = await call(db, "POST", "/api/admin/leadgen/quotes", {
    quote_name: "Example", activity: "quote_funnel", verticals: ["home"],
  });
  expect(quote.status).toBe(201);
  const section = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Example", headline_text: "Choose", activity: "quote_funnel", vertical: "home",
    content_json: { components: [question("DropdownQuestion", "make")] },
  });
  expect(section.status).toBe(201);
  sectionPath = "/api/admin/leadgen/sections/" + section.json.public_id;
  const route = `/admin/leadgen/sections/${section.json.public_id}/edit?quote_id=${quote.json.id}`;
  await markOlderEngine(db, (quote.json.funnels as { public_id: string }[])[0]!.public_id); // a new funnel is born on the newer engine
  classic = await inspector(route);
  await markNewerEngine(db);
  newer = await inspector(route);
}, 30_000);
afterAll(() => {
  vi.restoreAllMocks();
  db?.close();
});

const draw = (node: LeadgenComponentNode) => renderSectionComponents([node], defaultFunnelDesign, context);
// The cascade probe cannot parse :where(). Rejoin the two complementary
// layout selectors only when the role declares both halves.
const declared = role.elements.filter(e => e.part === "part-car").map(e => e.selector);
const selectors = declared.flatMap(selector => {
  const split = selector.indexOf(":where(");
  if (split < 0) return [selector];
  const base = selector.slice(0, split);
  return declared.includes(base + ":not(" + selector.slice(split) + ")") ? [base] : [];
});
function answerButtons(html: string) {
  const els = parseDom(html);
  return els.filter(el => el.tag === "button" && selectors.some(s => specIfMatches(s, el, els) !== null));
}

// The Node cascade probe takes one rule per line and simple selectors. Expand the pack's
// button:is(...) alternatives (all have equal specificity), keeping the emitted declarations.
const css = fieldCss.replace(/(\[data-lg-car-marker="\w+"\] button):is\(([^)]+)\)/g,
  (_, button: string, states: string) => states.split(",").map(state => button + state).join(","))
  .replaceAll("\n", " ").replaceAll("}", "}\n") + funnelChromeCss(defaultFunnelDesign);
function checkOutline(node: LeadgenComponentNode) {
  const config = { sections: [{ components: projectSectionComponents([node]) }] } as LeadgenPublicConfig;
  expect(packsFor(config).first).toContain("r6-p04");
  const document = miniDocument(`<main data-funnel-design="${defaultFunnelDesign.id}">${draw(node)}</main>`);
  const group = document.querySelector("[data-lg-vehicle]")!;
  const buttons = answerButtons(document.root.innerHTML);
  expect(buttons).toHaveLength(2);
  const outlined = () => visiblePage(css, document.root.innerHTML).visible
    .filter(el => el.tag === "button" && el.style.get("box-shadow")?.value.startsWith("inset 0 0 0 2px "))
    .map(el => el.el.attrs.get("data-lg-choice"));
  expect(outlined()).toEqual([]);
  for (const button of buttons) {
    const value = button.attrs.get("data-lg-choice")!;
    applySelectionClasses(group, value);
    expect(outlined()).toEqual([value]);
  }
}

function checkHidden(node: LeadgenComponentNode) {
  const bytes = JSON.stringify(node);
  expect(newer.open(question("ButtonAnswerGroup", "make"))).toBe(true);
  const previous = newer.field.querySelector('[data-insp-option="Outline"]')!;
  expect(newer.open(node)).toBe(false);
  expect(newer.field.hidden).toBe(true);
  // Even a late event from the previous question must not collect its marker.
  previous.click();
  const saved = newer.api.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(bytes);
}

it("keeps the classic marker row identical across all 15 cells", () => {
  expect(cells).toHaveLength(15);
  classic.open(question("ButtonAnswerGroup", "make"));
  const original = classic.field.innerHTML;
  expect(classic.field.querySelectorAll("[data-insp-option]").map(el => el.getAttribute("data-insp-option")))
    .toEqual(["Filled", "Outline", "Tick mark", "Funnel default"]);
  for (const { type, ask } of cells) {
    const node = question(type, ask);
    expect(classic.open(node)).toBe(true);
    expect(classic.field.innerHTML).toBe(original);
    expect(classic.api.collect(node)).toEqual({ changed: false, record: node });
  }
});

it.each(cells)("$type / $ask offers a marker exactly when an answer button draws", async ({ type, ask }) => {
  const node = question(type, ask);
  const html = draw(node);
  if (!answerButtons(html).length) {
    expect(miniDocument(html).querySelectorAll("select")).toHaveLength(1);
    checkHidden(node);
    checkHidden({ ...node, props: { ...node.props, dyn: { field_appearance: { marker: "tick" } } } });
    return;
  }
  expect(newer.open(node)).toBe(true);
  newer.field.querySelector('[data-insp-option="Outline"]')!.click();
  const edit = newer.api.collect(node);
  expect(edit.changed).toBe(true);
  const saved = await call(db, "PATCH", sectionPath, { content_json: { components: [edit.record] } });
  expect(saved.status).toBe(200);
  const read = await call(db, "GET", sectionPath);
  expect(read.status).toBe(200);
  const stored = (read.json.content_json as LeadgenSectionContent).components[0]!;
  expect(stored).toEqual({ ...node, props: { ...node.props, dyn: { field_appearance: { marker: "outline" } } } });
  expect(newer.open(stored)).toBe(true);
  expect(newer.field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Outline");
  checkOutline(stored);
});

it("planted: a card type asking a fictitious question without answer buttons hides the marker", () => {
  const fake = question("ButtonAnswerGroup", "trim");
  expect(answerButtons(draw(fake))).toHaveLength(0);
  checkHidden(fake);
});
