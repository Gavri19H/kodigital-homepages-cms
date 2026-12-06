import { afterEach, describe, expect, it, vi } from "vitest";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenPublicConfig, PublicSectionComponent, PublicSectionConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as registry from "../src/public/leadgen/dynamic/registry";

afterEach(() => {
  registry.__resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

const visual: registry.DynComponentDef = {
  lane: "l6", type: "Visual", catalog: { category: "content", scope: "section", produces: "", tokenSlots: ["visuals"] },
  validate: () => [], project: node => node, packs: ["visual", "shared", "visual"],
};
const motion: registry.DynOptionGroupDef = {
  lane: "l5", key: "motion", forTypes: "*", validate: () => [], project: value => value, packs: ["motion", "shared"],
};
const reveal: registry.DynSectionFieldDef = {
  lane: "l5", key: "reveal", validate: () => [], project: value => value, packs: ["reveal", "shared"],
};
const variables: registry.DynQuoteAreaDef = {
  lane: "l1", area: "variables", validate: () => [], project: value => value, packs: ["variables", "shared"],
};
const tile: slots.DynLibraryTile = {
  lane: "l6", dataName: "visual", label: "Visual", defaultType: "Visual", svg: "",
};
const response = async () => new Response();

function checkKind<T extends { lane: registry.DynLane }>(
  kind: string, register: (entry: T) => void, read: () => readonly T[],
  key: string, first: NoInfer<T>, ...otherKeys: Partial<NoInfer<T>>[]
): void {
  it(`registers each ${kind} in order and rejects a duplicate key`, () => {
    const entries = [first, ...otherKeys.map(change => ({ ...first, ...change }))];
    for (const entry of entries) register(entry);
    expect(() => register({ ...first })).toThrowError(`Duplicate dynamic ${kind} "${key}"`);
    expect(read()).toEqual(entries);
    registry.__resetDynamicRegistryForTests();
    expect(read()).toEqual([]);
  });
}

describe("worker registry", () => {
  checkKind("component", registry.registerDynComponent, registry.dynComponents,
    "Visual", visual, { type: "Checkout" });
  checkKind("option group", registry.registerDynOptionGroup, registry.dynOptionGroups,
    "motion", motion, { key: "actions" });
  checkKind("section field", registry.registerDynSectionField, registry.dynSectionFields,
    "reveal", reveal, { key: "timing" });
  checkKind("quote area", registry.registerDynQuoteArea, registry.dynQuoteAreas,
    "variables", variables, { area: "flow" });
  checkKind("theme group", registry.registerDynThemeGroup, registry.dynThemeGroups,
    "motion", { lane: "l5", key: "motion", defaults: {}, validate: () => [], cssVars: () => ({}) }, { key: "card_look" });
  checkKind("rule field provider", registry.registerDynRuleFieldProvider, registry.dynRuleFieldProviders,
    "l1", { lane: "l1", fields: async () => [] }, { lane: "l10" });
  checkKind("server rule evaluator", registry.registerDynServerRuleEvaluator, registry.dynServerRuleEvaluators,
    "dyn:l1:", { lane: "l1", prefix: "dyn:l1:", value: () => false }, { prefix: "dyn:l10:" });
  checkKind("winner logic", registry.registerDynWinnerLogic, registry.dynWinnerLogics,
    "split", { lane: "l8", key: "split", label: "Split", pick: candidates => candidates[0] ?? null }, { key: "weighted" });
  checkKind("clone step", registry.registerDynCloneStep, registry.dynCloneSteps,
    "popups", { lane: "l7", name: "popups", onQuoteCopy: async () => [] }, { name: "popup_links" });
  checkKind("public route", registry.registerDynPublicRoute, registry.dynPublicRoutes,
    "GET events", { lane: "f", path: "events", method: "GET", handler: response }, { method: "POST" }, { path: "moments" });
  checkKind("admin route", registry.registerDynAdminRoute, registry.dynAdminRoutes,
    "GET flow", { lane: "l12", path: "flow", method: "GET", handler: response }, { method: "PATCH" }, { path: "settings" });
  checkKind("scheduled task", registry.registerDynScheduledTask, registry.dynScheduledTasks,
    "deliver", { lane: "l11", name: "deliver", run: async () => {} }, { name: "retry" });
  checkKind("site root file", registry.registerDynSiteRootFile, registry.dynSiteRootFiles,
    "/.well-known/one", { lane: "l10", path: "/.well-known/one", handler: response }, { path: "/.well-known/two" });
  checkKind("ready variable", registry.registerDynReadyVariable, registry.dynReadyVariables,
    "ready:paid", { lane: "l10", id: "ready:paid", label: "Paid", valueType: "bool", group: "Payments" }, { id: "ready:total" });
  checkKind("variable source", registry.registerDynVariableSource, registry.dynVariableSources,
    "l1", { lane: "l1", list: async () => [] }, { lane: "l10" });
  checkKind("config projector", registry.registerDynConfigProjector, registry.dynConfigProjectors,
    "l1", { lane: "l1", project: async () => undefined }, { lane: "l10" });

  it("scopes keys to the kind across all lanes", () => {
    registry.registerDynOptionGroup(motion);
    registry.registerDynSectionField({ ...reveal, key: motion.key });
    expect(() => registry.registerDynOptionGroup({ ...motion, lane: "l3" })).toThrowError('Duplicate dynamic option group "motion"');
    expect(registry.dynOptionGroups()).toEqual([motion]);
    expect(registry.dynSectionFields().map(field => field.key)).toEqual(["motion"]);
  });
});

describe("admin slots", () => {
  checkKind("library tile", slots.registerDynLibraryTile, slots.dynLibraryTiles,
    "visual", tile, { dataName: "checkout" });
  checkKind("inspector group", slots.registerDynInspectorGroup, slots.dynInspectorGroups,
    "motion", { lane: "l5", key: "motion", target: { kind: "component", forTypes: "*" }, tab: "motion",
      title: "Motion", html: () => "", script: "" }, { key: "reveal", target: { kind: "section" } });
  checkKind("quote tab", slots.registerDynQuoteTab, slots.dynQuoteTabs,
    "variables", { lane: "l1", key: "variables", label: "Variables", render: async () => "" }, { key: "flow" });
  checkKind("theme tab", slots.registerDynThemeTab, slots.dynThemeTabs,
    "motion", { lane: "l5", key: "motion", label: "Motion", render: () => "" }, { key: "popups" });
  checkKind("theme shapes option", slots.registerDynThemeShapesOption, slots.dynThemeShapesOptions,
    "card_look", { lane: "l5", key: "card_look", render: () => "" });
  checkKind("offer kind", slots.registerDynOfferKind, slots.dynOfferKinds,
    "product", { lane: "l8", key: "product", label: "Product offer", href: "/admin/leadgen/dyn/products" }, { key: "subscription" });
  checkKind("winner logic option", slots.registerDynWinnerLogicOption, slots.dynWinnerLogicOptions,
    "split", { lane: "l8", key: "split", label: "Split" }, { key: "weighted" });
  checkKind("frame progress style", slots.registerDynFrameProgressStyle, slots.dynFrameProgressStyles,
    "steps", { lane: "l6", key: "steps", label: "Steps" }, { key: "milestones" });
  checkKind("admin page", slots.registerDynAdminPage, slots.dynAdminPages,
    "products", { lane: "l8", path: "products", title: "Product offers", render: response }, { path: "product" });
});

const laneNames: registry.DynLane[] = ["f", "l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "l9", "l10", "l11", "l12"];

async function stubLaneRegistrations(register: (lane: registry.DynLane) => void): Promise<void> {
  for (const name of laneNames) {
    const lane: { register(): void } = await import(`../src/public/leadgen/dynamic/${name}/index.ts`);
    vi.spyOn(lane, "register").mockImplementation(() => register(name));
  }
}

describe("lane registration", () => {
  it("calls the foundation and all twelve lanes once across repeated reads", async () => {
    const calls: registry.DynLane[] = [];
    await stubLaneRegistrations(lane => { calls.push(lane); });
    ensureDynamicRegistered();
    ensureDynamicRegistered();
    expect(calls).toEqual(laneNames);

    registry.__resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    expect(calls).toEqual([...laneNames, ...laneNames]);
  });

  it("preserves prior entries and can retry after a lane fails partway through registration", async () => {
    registry.registerDynComponent(visual);
    let collide = true;
    await stubLaneRegistrations(lane => {
      if (lane === "f") slots.registerDynLibraryTile(tile);
      if (lane === "l1" && collide) registry.registerDynComponent(visual);
    });

    expect(ensureDynamicRegistered).toThrowError('Duplicate dynamic component "Visual"');
    expect(registry.dynComponents()).toEqual([visual]);
    expect(slots.dynLibraryTiles()).toEqual([]);
    collide = false;
    ensureDynamicRegistered();
    expect(slots.dynLibraryTiles()).toEqual([tile]);
  });
});

function component(type: string, fields: Partial<PublicSectionComponent> & { dyn?: Record<string, unknown> } = {}): PublicSectionComponent {
  return { type, question_id: "question", props: {}, ...fields };
}

function section(index: number, components: PublicSectionComponent[] = [], fields: Record<string, unknown> = {}): PublicSectionConfig {
  return {
    section_index: index, section_public_id: `section-${index}`, headline: "A question", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0", components, ...fields,
  };
}

function config(...sections: PublicSectionConfig[]): LeadgenPublicConfig {
  const id = "00000000000000000000000001";
  return {
    quote_id: toQuoteId(`lgq_${id}`), funnel_id: toFunnelId(`lgf_${id}`), funnel_variant_id: toFunnelVariantId(`lgn_${id}`),
    funnel_name: "Quote", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "hash",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections,
  };
}

describe("usesDynamic", () => {
  it("keeps an existing quote on the legacy engine when extensions are registered", () => {
    registry.registerDynComponent(visual);
    registry.registerDynOptionGroup(motion);
    const headline = component("QuestionHeadline", { props: { text: "dyn display_mode continue_timing", type: "Visual" } });
    const legacy = config(section(0, [headline]));
    expect(registry.usesDynamic(legacy)).toBe(false);
    expect(registry.packsFor(legacy)).toEqual({ first: [], later: [] });
  });

  it("recognizes the quote dyn key even when empty", () => {
    const quote = { ...config(), dyn: {} };
    expect(registry.usesDynamic(quote)).toBe(true);
  });

  it.each(["dyn", "display_mode", "continue_timing"])("recognizes the presence of a later section's %s key", key => {
    expect(registry.usesDynamic(config(section(0), section(1, [], { [key]: null })))).toBe(true);
  });

  it("recognizes a nested component's dyn options", () => {
    const child = component("DropdownQuestion", { dyn: { motion: false } });
    expect(registry.usesDynamic(config(section(0, [component("QuestionGrid", { children: [child] })])))).toBe(true);
  });

  it("recognizes a registered component type without any dynamic keys", () => {
    const grid = component("QuestionGrid", { children: [component("Visual")] });
    const quote = config(section(0), section(1, [grid]));
    expect(registry.usesDynamic(quote)).toBe(false);
    registry.registerDynComponent(visual);
    expect(registry.usesDynamic(quote)).toBe(true);
  });
});

describe("packsFor", () => {
  it("gives first-section packs priority across components, matching options, section fields and quote areas", () => {
    registry.registerDynComponent(visual);
    registry.registerDynComponent({ ...visual, type: "Checkout", packs: ["checkout", "shared"] });
    registry.registerDynOptionGroup(motion);
    registry.registerDynOptionGroup({ ...motion, key: "choices", forTypes: ["DropdownQuestion"], packs: ["choices"] });
    registry.registerDynSectionField(reveal);
    registry.registerDynSectionField({ ...reveal, key: "details", packs: ["details", "checkout"] });
    registry.registerDynQuoteArea(variables);
    registry.registerDynQuoteArea({ ...variables, area: "connectors", packs: ["unused"] });

    const child = component("Visual", { dyn: { motion: false, choices: true } });
    const first = section(0, [component("QuestionGrid", { children: [child] })], { dyn: { reveal: 0 } });
    const later = section(1, [
      component("Checkout", { dyn: { motion: true } }),
      component("DropdownQuestion", { dyn: { choices: [] } }),
    ], { dyn: { details: {} } });
    const quote = { ...config(first, later, later), dyn: { quote: { variables: [], unknown: true } } };

    expect(registry.packsFor(quote)).toEqual({
      first: ["visual", "shared", "motion", "reveal"],
      later: ["checkout", "choices", "details", "variables"],
    });
  });

  it("loads registered display and timing fields only on the sections carrying those keys", () => {
    registry.registerDynSectionField({ ...reveal, key: "display_mode", packs: ["display"] });
    registry.registerDynSectionField({ ...reveal, key: "continue_timing", packs: ["timing"] });
    registry.registerDynSectionField({ ...reveal, key: "headline", packs: ["unused"] });
    const quote = config(section(0, [], { display_mode: "popup" }), section(1, [], { continue_timing: {} }));
    expect(registry.packsFor(quote)).toEqual({ first: ["display"], later: ["timing"] });
  });

  it("loads only projected quote-area packs when there are no sections", () => {
    registry.registerDynQuoteArea(variables);
    const quote = { ...config(), dyn: { quote: { variables: [] } } };
    expect(registry.packsFor(config())).toEqual({ first: [], later: [] });
    expect(registry.packsFor(quote)).toEqual({ first: [], later: ["variables", "shared"] });
  });
});
