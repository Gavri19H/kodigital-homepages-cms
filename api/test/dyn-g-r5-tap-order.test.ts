// Round 3 follow-up R5, N-2 (b): a ranked list can order its items by the order
// the visitor tapped the answers of a picked multi-choice question (live screen
// 24, scout/funnel src/client/controller.ts:1355-1359: the age row first, then
// one row per stress answer in tap order, then the other rows). Items linked to
// that question by their show-when take the linked slots in tap order; every
// other item keeps its place. Save gate, Studio and the built visitor packs
// (dynamic engine + l3-layout) on the markup the server renders.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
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
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const STRESS = ["belly_fat", "night_cravings", "chronic_stress", "fatigue", "mood_swings"];

const stressQuestion = {
  type: "MultiChoiceCardGroup", question_id: "stress_q", question_key: "stress", internal_field: "stress_symptoms",
  props: { label: "Stress" }, choices: STRESS.map(value => ({ label: value, value, analytics_id: value })),
} as unknown as LeadgenComponentNode;

// Row 0 = the age row and row 6 = the sleep row (no link); rows 1-5 = one per stress answer.
const labels = ["age", ...STRESS, "sleep"];
function row(i: number): LeadgenComponentNode {
  const linked = i >= 1 && i <= 5;
  return {
    type: "Stack", question_id: "row" + i, props: {},
    children: [{
      type: "TextBlock", question_id: "label" + i, props: { text: labels[i] },
      ...(linked ? { conditional: { when: "stress_symptoms", op: "eq", value: STRESS[i - 1] } } : {}),
    }],
  } as unknown as LeadgenComponentNode;
}

function list(limit: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "list", props: { dyn: { limit: { ranked: true, ...limit } } },
    children: labels.map((_, i) => row(i)),
  } as unknown as LeadgenComponentNode;
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function errorsFor(limit: Record<string, unknown>) {
  return validateSectionContent({ components: [stressQuestion, list(limit)] }).errors;
}

describe("N-2 (b) Order by tap order: save gate", () => {
  it("publishes the picked multi-choice answer for a ranked list", () => {
    expect(errorsFor({ tap_order: "answer:stress" })).toEqual([]);
    expect(toPublicComponent(list({ tap_order: "answer:stress" })).dyn?.limit)
      .toStrictEqual({ ranked: true, tap_order: "answer:stress" });
  });

  it("rejects a typed or non-answer reference and tap order without Ranked list", () => {
    for (const bad of ["stress", "calc:c1", "answer:", 7]) {
      expect(errorsFor({ tap_order: bad })).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/limit\.tap_order$/) }));
    }
    const unranked = validateSectionContent({ components: [stressQuestion, {
      ...list({}), props: { dyn: { limit: { max: 5, tap_order: "answer:stress" } } },
    } as unknown as LeadgenComponentNode] }).errors;
    expect(unranked).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/limit\.tap_order$/) }));
  });
});

// --- Studio ----------------------------------------------------------------------

type Handlers = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };

function studio() {
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
  expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
  const document = miniDocument(`<section>${group.html()}</section>`);
  const root = document.querySelector("section")!;
  let handlers: Handlers | undefined;
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_key: string, h: Handlers) { handlers = h; } } } });
  return { root, handlers: handlers! };
}

describe("N-2 (b) Order by tap order: Studio", () => {
  it("offers As built / By tap order with a pick-only answer and saves only the picked reference", () => {
    const node = list({});
    const { root, handlers } = studio();
    handlers.populate(node, root);
    const order = root.querySelector("#lg-l3-rank_order")!;
    expect(order.tagName).toBe("SELECT");
    expect(order.querySelectorAll("option").map(o => o.textContent)).toEqual(["As built", "By tap order of an answer"]);
    const picked = root.querySelector("#lg-l3-rank_tap")!;
    expect(picked.hasAttribute("readonly") && picked.hasAttribute("data-dyn-pick-only")).toBe(true);
    expect(root.querySelector('[data-dyn-var-target="lg-l3-rank_tap"]')).toBeTruthy();
    expect(picked.closest("[hidden]")).toBeTruthy();

    // The var picker fills the pick-only field with one token and its span.
    order.value = "tap";
    picked.value = "{{v:s1}}";
    picked.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: "answer:stress" } }));
    handlers.collect(node, root);
    expect(picked.closest("[hidden]")).toBeNull();
    const dyn = (node.props as { dyn: { limit: Record<string, unknown> } }).dyn;
    expect(dyn.limit).toEqual({ ranked: true, tap_order: "answer:stress" });
    expect(validateSectionContent({ components: [stressQuestion, node] }).errors).toEqual([]);

    handlers.populate(node, root);
    expect(order.value).toBe("tap");
    expect(JSON.parse(picked.getAttribute("data-dyn-spans")!)).toEqual({ s1: { var: "answer:stress" } });
    order.value = "";
    handlers.collect(node, root);
    expect(dyn.limit).toEqual({ ranked: true });
  });
});

// --- visitor ---------------------------------------------------------------------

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

function visitor(limit: Record<string, unknown>, shown: number[], tapped: string[]) {
  const node = list(limit);
  const components = [stressQuestion, node];
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const markup = renderSectionComponents(components, getFunnelDesign());
  const document = miniDocument(`<html lang="en-US"><head></head><body><section>${markup}</section></body></html>`);
  const host = document.querySelector("section")!;
  const listEl = host.querySelector('[data-question-id="list"]')!;
  const rows = labels.map((_, i) => host.querySelector(`[data-question-id="row${i}"]`)!);
  const show = (visible: number[]) => rows.forEach((el, i) => { el.hidden = !visible.includes(i); });
  show(shown);
  for (const el of document.root.all()) {
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
    styleOf(el);
    if (!(el as unknown as { dispatchEvent?: unknown }).dispatchEvent) Object.assign(el, { dispatchEvent: () => true });
  }
  Object.assign(host, { contains: (el: MiniNode) => el === host || host.all().includes(el) });
  const answers: Record<string, unknown> = { stress_symptoms: tapped };
  const frames: ((now: number) => void)[] = [];
  const window = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: {} });
  const sandbox = createContext({
    window, document, navigator: { language: "en-US", userAgent: "Mobile" }, fetch: () => new Promise(() => {}), Date, URL,
    CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, console, location: { href: "https://example.test/quote" }, setTimeout, clearTimeout,
    requestAnimationFrame: (draw: (now: number) => void) => frames.push(draw), cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, Intl,
    getComputedStyle: (el: MiniNode) => ({ display: el.hidden ? "none" : "block", direction: "ltr", getPropertyValue: () => "" }),
    dispatchEvent: (event: Event) => window.dispatchEvent(event),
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
  expect(names).toContain("l3-layout");
  for (const name of names) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => host });
  function finish() {
    for (let round = 0; round < 5 && frames.length; round++) for (const draw of frames.splice(0)) draw(0);
  }
  finish();
  // Ranked position of each shown row by its label, in list order.
  const ranked = () => rows.filter(el => el.hasAttribute("data-lg-rank") && !el.hasAttribute("data-lg-dyn-over"))
    .sort((a, b) => Number(a.getAttribute("data-lg-rank")) - Number(b.getAttribute("data-lg-rank")))
    .map(el => labels[rows.indexOf(el)]);
  const order = () => listEl.all().filter(el => rows.includes(el)).map(el => labels[rows.indexOf(el)]);
  function answer(taps: string[], visible = shown) {
    answers.stress_symptoms = taps;
    show(visible);
    runtime.c("answer", "stress_symptoms", taps);
    finish();
  }
  return { ranked, order, answer };
}

describe("N-2 (b) visitor: ranked list in tap order", () => {
  it("puts the tapped rows in tap order in their own slots; the age and sleep rows keep their places", () => {
    // Live persona order: age, then fatigue tapped before belly fat, then sleep.
    const ui = visitor({ tap_order: "answer:stress" }, [0, 1, 4, 6], ["fatigue", "belly_fat"]);
    expect(ui.ranked()).toEqual(["age", "fatigue", "belly_fat", "sleep"]);
    expect(ui.order()).toEqual(["age", "fatigue", "belly_fat", "night_cravings", "chronic_stress", "mood_swings", "sleep"]);

    // A new tap order re-orders the list.
    ui.answer(["mood_swings", "belly_fat", "fatigue"], [0, 1, 4, 5, 6]);
    expect(ui.ranked()).toEqual(["age", "mood_swings", "belly_fat", "fatigue", "sleep"]);
    expect(ui.order()).toEqual(["age", "mood_swings", "belly_fat", "fatigue", "night_cravings", "chronic_stress", "sleep"]);
  });

  it("keeps the built order when As built is picked", () => {
    const ui = visitor({}, [0, 1, 4, 6], ["fatigue", "belly_fat"]);
    expect(ui.ranked()).toEqual(["age", "belly_fat", "fatigue", "sleep"]);
    expect(ui.order()).toEqual(labels);
  });

  it("applies Show at most after the tap order (live slice(0, 5) after tap order)", () => {
    const tapped = visitor({ tap_order: "answer:stress", max: 1 }, [1, 5], ["mood_swings", "belly_fat"]);
    expect(tapped.ranked()).toEqual(["mood_swings"]);
    const built = visitor({ max: 1 }, [1, 5], ["mood_swings", "belly_fat"]);
    expect(built.ranked()).toEqual(["belly_fat"]);
  });
});
