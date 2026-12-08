// Round-3 review R8, MAJOR-3 and MAJOR-4 (live screen 24, scout/funnel
// src/client/controller.ts:1353-1366: the age row, then one row per TAPPED
// stress answer in tap order, then the other rows; each bar by its place).
// MAJOR-3: a pure re-order by taps must refresh the values read by the bars.
// MAJOR-4: a ranked-list item can carry "Show this item when this option is
// tapped" (an option of the list's picked multi-choice answer); the list
// shows those items only when tapped and orders them by tap order itself.
// Save gate, Studio over the REAL variable routes and D1 rows, and the built
// visitor packs (dynamic engine, l1, l3-layout, l6) on the server markup.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const STRESS = ["belly_fat", "night_cravings", "chronic_stress", "fatigue", "mood_swings"];
const STRESS_LABELS = ["Belly fat", "Night cravings", "Chronic stress", "Fatigue", "Mood swings"];

const stressQuestion = {
  type: "MultiChoiceCardGroup", question_id: "stress_q", question_key: "stress", internal_field: "stress_symptoms",
  props: { label: "What stresses you?" }, choices: STRESS.map((value, i) => ({ label: STRESS_LABELS[i], value, analytics_id: value })),
} as unknown as LeadgenComponentNode;

type Fields = Record<string, unknown>;
const bar = (i: number): LeadgenComponentNode => ({
  type: "Visual", question_id: "bar" + i,
  props: {
    kind: "bars", fill: { mode: "value", seconds: 1, show: "percent" }, max: { var: "ready:rank_count" },
    bars: { direction: "across", shares: false, items: [{ label: "", value: { var: "ready:rank_position" } }] },
  },
} as unknown as LeadgenComponentNode);

// A row: its label (optionally with a show-when on the answer) and a bar
// whose width is its position over the shown count.
function row(i: number, label: string, conditional?: string): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "row" + i, props: {},
    children: [{
      type: "TextBlock", question_id: "label" + i, props: { text: label },
      ...(conditional ? { conditional: { when: "stress_symptoms", op: "eq", value: conditional } } : {}),
    }, bar(i)],
  } as unknown as LeadgenComponentNode;
}

function list(labels: string[], limit: Fields, link?: (i: number) => string | undefined): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "list", props: { dyn: { limit: { ranked: true, ...limit } } },
    children: labels.map((label, i) => row(i, label, link?.(i))),
  } as unknown as LeadgenComponentNode;
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

// One item per stress answer, each linked to its option.
const stressRows = Object.fromEntries(STRESS.map((value, i) => ["row" + i, value]));

describe("R8 MAJOR-4 save gate: Show this item when this option is tapped", () => {
  const errorsFor = (limit: Fields) => validateSectionContent({ components: [stressQuestion, list(STRESS, limit)] }).errors;
  const rowsIssue = expect.objectContaining({ path: expect.stringMatching(/limit\.tap_rows$/) });

  it("publishes picked options for the list's own items with the tap-order answer", () => {
    const limit = { tap_order: "answer:stress", tap_rows: stressRows };
    expect(errorsFor(limit)).toEqual([]);
    expect(toPublicComponent(list(STRESS, limit)).dyn?.limit)
      .toStrictEqual({ ranked: true, tap_order: "answer:stress", tap_rows: stressRows });
  });

  it("rejects links without a tap-order answer, to parts that are not its items, and typed or empty options", () => {
    expect(errorsFor({ tap_rows: stressRows })).toContainEqual(rowsIssue);
    expect(errorsFor({ tap_order: "answer:stress", tap_rows: { label0: "belly_fat" } })).toContainEqual(rowsIssue);
    expect(errorsFor({ tap_order: "answer:stress", tap_rows: { row0: "" } })).toContainEqual(rowsIssue);
    expect(errorsFor({ tap_order: "answer:stress", tap_rows: { row0: 3 } })).toContainEqual(rowsIssue);
    expect(errorsFor({ tap_order: "answer:stress", tap_rows: ["belly_fat"] })).toContainEqual(rowsIssue);
  });
});

// --- Studio (real variable routes over real D1 rows) --------------------------------

type Handlers = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };

function studio(failing = false) {
  const sql = createDb("0084");
  onTestFinished(() => sql.close());
  sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Walk', 'quote_funnel', '[]')")
    .run(mintPublicId("quote"));
  sql.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (1, ?, 'Stress', 'quote_funnel', 'life', 'Stress', ?)")
    .run(mintPublicId("section"), JSON.stringify({ components: [stressQuestion] }));
  sql.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 1)").run();
  const bindings = env(sql);
  const urls: string[] = [];
  const fetch = async (url: string) => {
    urls.push(url);
    return failing ? new Response("{}", { status: 500 }) : admin.request(url, {}, bindings);
  };
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
  expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
  const document = miniDocument(`<main data-lg-quote-id="1"><section>${group.html()}</section></main>`);
  const root = document.querySelector("section")!;
  let handlers: Handlers | undefined;
  runInNewContext(group.script, {
    document, fetch, window: { location: { search: "" }, __LG_STUDIO_DYN__: { group(_key: string, h: Handlers) { handlers = h; } } },
  });
  return { root, handlers: handlers!, urls };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

describe("R8 MAJOR-4 Studio: each item picks the option that shows it", () => {
  it("lists one picker per item with the picked answer's options and saves only picked options", async () => {
    const node = list(["Age row", ...STRESS, "Sleep row"], { tap_order: "answer:stress" });
    const { root, handlers, urls } = studio();
    handlers.populate(node, root);
    const box = root.querySelector("[data-rank-rows]")!;
    expect(box.hidden).toBe(false);
    const selects = () => box.querySelectorAll("select");
    await vi.waitFor(() => expect(selects()[0]!.querySelectorAll("option")).toHaveLength(6));
    expect(urls).toEqual(["/api/admin/leadgen/dyn/l1/variables?quote_id=1"]);
    expect(selects()).toHaveLength(7);
    expect(box.querySelectorAll("label").map(label => label.childNodes[0]!.textContent).slice(0, 2))
      .toEqual(["Item 1: Age row", "Item 2: belly_fat"]);
    expect(selects()[0]!.querySelectorAll("option").map(option => option.textContent))
      .toEqual(["Always shown", ...STRESS_LABELS.map(label => `Only when "${label}" is tapped`)]);
    // Picked, never typed: every value is an option of the picked answer.
    expect(selects()[0]!.querySelectorAll("option").map(option => option.getAttribute("value"))).toEqual(["", ...STRESS]);

    STRESS.forEach((value, i) => { selects()[i + 1]!.value = value; });
    handlers.collect(node, root);
    const dyn = (node.props as { dyn: { limit: Fields } }).dyn;
    expect(dyn.limit).toEqual({ ranked: true, tap_order: "answer:stress", tap_rows: { row1: "belly_fat", row2: "night_cravings",
      row3: "chronic_stress", row4: "fatigue", row5: "mood_swings" } });
    expect(validateSectionContent({ components: [stressQuestion, node] }).errors).toEqual([]);

    // Reopened: the saved picks come back.
    handlers.populate(node, root);
    await vi.waitFor(() => expect(selects()[1]!.value).toBe("belly_fat"));
    expect(selects().map(select => select.value)).toEqual(["", ...STRESS, ""]);

    // As built: no tap order, no links.
    root.querySelector("#lg-l3-rank_order")!.value = "";
    handlers.collect(node, root);
    expect(box.hidden).toBe(true);
    expect(dyn.limit).toEqual({ ranked: true });
  });

  it("keeps the saved links and says so when the options cannot load", async () => {
    const node = list(STRESS, { tap_order: "answer:stress", tap_rows: stressRows });
    const { root, handlers } = studio(true);
    handlers.populate(node, root);
    const status = root.querySelector("[data-rank-rows-status]")!;
    await vi.waitFor(() => expect(status.textContent).toBe("Could not load the answer's options. Saved links are kept."));
    for (let i = 0; i < 5; i++) await tick();
    handlers.collect(node, root);
    expect((node.props as { dyn: { limit: Fields } }).dyn.limit.tap_rows).toEqual(stressRows);
  });
});

// --- visitor (built packs) ---------------------------------------------------------

function styleOf(el: MiniNode): Record<string, unknown> {
  const style = el.style as Record<string, unknown>;
  if (!style.setProperty) {
    Object.defineProperties(style, {
      setProperty: { value: (key: string, value: string) => { style[key] = value; } },
      removeProperty: { value: (key: string) => { delete style[key]; } },
      getPropertyValue: { value: (key: string) => (style[key] as string | undefined) ?? "" },
    });
  }
  return style;
}

const MASKS = ["data-lg-dyn-over", "data-lg-untapped"];

function visitor(node: LeadgenComponentNode, labels: string[], tapped: string[], shown?: number[]) {
  const components = [stressQuestion, node];
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const markup = renderSectionComponents(components, getFunnelDesign());
  const document = miniDocument(`<html lang="en-US"><head></head><body><section>${markup}</section></body></html>`);
  const host = document.querySelector("section")!;
  const listEl = host.querySelector('[data-question-id="list"]')!;
  const rows = labels.map((_, i) => host.querySelector(`[data-question-id="row${i}"]`)!);
  const show = (visible?: number[]) => rows.forEach((el, i) => { el.hidden = visible ? !visible.includes(i) : false; });
  show(shown);
  for (const el of document.root.all()) {
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
    styleOf(el);
    if (!(el as unknown as { dispatchEvent?: unknown }).dispatchEvent) Object.assign(el, { dispatchEvent: () => true });
  }
  Object.assign(host, { contains: (el: MiniNode) => el === host || host.all().includes(el) });
  // The pack's own style hides masked items (asserted below); the page's
  // computed display follows it.
  const computed = (el: MiniNode) => ({
    display: el.hidden || MASKS.some(mask => el.hasAttribute(mask)) ? "none" : "block",
    direction: "ltr",
    getPropertyValue: () => "",
  });
  const answers: Record<string, unknown> = { stress_symptoms: tapped };
  const frames: ((now: number) => void)[] = [];
  const window = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: {} });
  const varEvents: unknown[] = [];
  window.addEventListener(EVENT_DYN_VARS, event => varEvents.push((event as CustomEvent).detail));
  const sandbox = createContext({
    window, document, navigator: { language: "en-US", userAgent: "Mobile" }, fetch: () => new Promise(() => {}), Date, URL,
    CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, console, location: { href: "https://example.test/quote" }, setTimeout, clearTimeout,
    requestAnimationFrame: (draw: (now: number) => void) => frames.push(draw), cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, Intl,
    getComputedStyle: computed, dispatchEvent: (event: Event) => window.dispatchEvent(event),
    MutationObserver: class { observe() {} takeRecords() { return []; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  const id = "00000000000000000000000001";
  const section = {
    section_public_id: "blockers", section_index: 0, headline: "", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
    components: projectSectionComponents(components),
  };
  const config = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [section],
  } as unknown as LeadgenPublicConfig;
  const packs = packsFor(config);
  const names = [...new Set([...packs.first, ...packs.later])];
  expect(names).toEqual(expect.arrayContaining(["l1", "l3-layout", "l6-bars", "l6"]));
  for (const name of names) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => host });
  function finish() {
    // Draw the queued layout frames and every bar animation to its end.
    for (let round = 0; round < 5 && frames.length; round++) for (const draw of frames.splice(0)) draw(10_000);
  }
  finish();
  const visible = (el: MiniNode) => !el.hidden && !MASKS.some(mask => el.hasAttribute(mask));
  // Labels of the visible rows in page order, with their rank and bar width.
  const seen = () => listEl.children.filter(el => rows.includes(el) && visible(el)).map(el => {
    const fill = el.querySelector("[data-lg-dyn-bars]")?.children[0]?.children[1]?.children[0];
    return [labels[rows.indexOf(el)], el.getAttribute("data-lg-rank"), fill?.style.width];
  });
  function tap(taps: string[], visibleRows?: number[]) {
    answers.stress_symptoms = taps;
    show(visibleRows);
    runtime.c("answer", "stress_symptoms", taps);
    finish();
  }
  const style = () => document.querySelector("#lg-l3-limit")?.textContent ?? "";
  return { seen, tap, varEvents, style, rows };
}

const pct = (position: number, count: number) => (position / count * 100) + "%";

describe("R8 MAJOR-3 visitor: bars follow a pure re-order by taps", () => {
  it("refreshes the position values when the same rows change places", () => {
    const labels = ["age", ...STRESS, "sleep"];
    const node = list(labels, { tap_order: "answer:stress" }, i => (i >= 1 && i <= 5 ? STRESS[i - 1] : undefined));
    // The engine's show-when shows the age row, the two tapped rows and the sleep row.
    const ui = visitor(node, labels, ["fatigue", "belly_fat"], [0, 1, 4, 6]);
    expect(ui.seen()).toEqual([
      ["age", "1", pct(1, 4)], ["fatigue", "2", pct(2, 4)], ["belly_fat", "3", pct(3, 4)], ["sleep", "4", pct(4, 4)],
    ]);
    // Same rows, new tap order: only the places change.
    ui.tap(["belly_fat", "fatigue"], [0, 1, 4, 6]);
    expect(ui.seen()).toEqual([
      ["age", "1", pct(1, 4)], ["belly_fat", "2", pct(2, 4)], ["fatigue", "3", pct(3, 4)], ["sleep", "4", pct(4, 4)],
    ]);
  });
});

describe("R8 MAJOR-4 visitor: items shown by a tapped option, in tap order", () => {
  it("shows exactly the tapped 3 of 5 rows, in tap order, with their bars", () => {
    const node = list(STRESS, { tap_order: "answer:stress", tap_rows: stressRows });
    const ui = visitor(node, STRESS, ["mood_swings", "belly_fat", "fatigue"]);
    expect(ui.style()).toMatch(/\[data-lg-untapped\][^{]*\{display:none !important\}/);
    expect(ui.seen()).toEqual([
      ["mood_swings", "1", pct(1, 3)], ["belly_fat", "2", pct(2, 3)], ["fatigue", "3", pct(3, 3)],
    ]);
    // An untapped row is hidden; tapping it shows it at its tap place.
    ui.tap(["mood_swings", "belly_fat", "fatigue", "night_cravings"]);
    expect(ui.seen().map(entry => entry[0])).toEqual(["mood_swings", "belly_fat", "fatigue", "night_cravings"]);
    expect(ui.seen().map(entry => entry[2])).toEqual([pct(1, 4), pct(2, 4), pct(3, 4), pct(4, 4)]);
    // Un-tapping hides it again.
    ui.tap(["belly_fat"]);
    expect(ui.seen()).toEqual([["belly_fat", "1", pct(1, 1)]]);
  });

  it("keeps unlinked items in their places (live 24: age row first, sleep row after)", () => {
    const labels = ["age", ...STRESS, "sleep"];
    const rowsLinked = Object.fromEntries(STRESS.map((value, i) => ["row" + (i + 1), value]));
    const node = list(labels, { tap_order: "answer:stress", tap_rows: rowsLinked });
    const ui = visitor(node, labels, ["fatigue", "belly_fat"]);
    expect(ui.seen()).toEqual([
      ["age", "1", pct(1, 4)], ["fatigue", "2", pct(2, 4)], ["belly_fat", "3", pct(3, 4)], ["sleep", "4", pct(4, 4)],
    ]);
    expect(ui.rows.filter(el => el.hasAttribute("data-lg-untapped")).map(el => el.getAttribute("data-question-id")))
      .toEqual(["row2", "row3", "row5"]);
  });

  it("works with Show at most and Show at least", () => {
    const capped = visitor(list(STRESS, { tap_order: "answer:stress", tap_rows: stressRows, max: 2 }), STRESS,
      ["fatigue", "mood_swings", "belly_fat"]);
    expect(capped.seen()).toEqual([["fatigue", "1", pct(1, 2)], ["mood_swings", "2", pct(2, 2)]]);
    // At least 2: one tapped row, then the first untapped row fills.
    const filled = visitor(list(STRESS, { tap_order: "answer:stress", tap_rows: stressRows, min: 2 }), STRESS, ["fatigue"]);
    expect(filled.seen().map(entry => entry.slice(0, 2))).toEqual([["fatigue", "1"], ["belly_fat", "2"]]);
  });

  it("shows no linked row before any tap", () => {
    const ui = visitor(list(STRESS, { tap_order: "answer:stress", tap_rows: stressRows }), STRESS, []);
    expect(ui.seen()).toEqual([]);
  });
});
