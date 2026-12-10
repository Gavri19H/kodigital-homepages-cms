import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenPublicConfig, PublicSectionComponent, PublicSectionConfig } from "../src/public/leadgen/config-dto";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as actions from "../src/public/leadgen/dynamic/shared/actions";
import type { AdIds, AdTouch } from "../src/public/leadgen/dynamic/shared/attribution";
import { testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";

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
const motionTheme: registry.DynThemeGroupDef = {
  lane: "l5", key: "motion", defaults: {}, validate: () => [], cssVars: () => ({}),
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
  checkKind("continue timing validator", registry.registerDynContinueTimingValidator, registry.dynContinueTimingValidators,
    "l4", { lane: "l4", validate: () => [] }, { lane: "l6" });
  checkKind("quote area", registry.registerDynQuoteArea, registry.dynQuoteAreas,
    "variables", variables, { area: "flow" });
  checkKind("theme group", registry.registerDynThemeGroup, registry.dynThemeGroups,
    "motion", motionTheme, { key: "card_look" });
  checkKind("always pack", registry.registerDynAlwaysPack, registry.dynAlwaysPacks,
    "prefetch", { lane: "l3", pack: "prefetch" }, { pack: "progress" });
  checkKind("rule field provider", registry.registerDynRuleFieldProvider, registry.dynRuleFieldProviders,
    "l1", { lane: "l1", fields: async () => [] }, { lane: "l10" });
  checkKind("server rule evaluator", registry.registerDynServerRuleEvaluator, registry.dynServerRuleEvaluators,
    "dyn:l1:", { lane: "l1", prefix: "dyn:l1:", value: () => false }, { prefix: "dyn:l10:" });
  it("exposes no registration API for lead-gen auction winner logic", () => {
    expect(registry).not.toHaveProperty("registerDynWinnerLogic");
    expect(registry).not.toHaveProperty("dynWinnerLogics");
  });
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

  it("exposes option root attributes and theme rules to first-paint renderers", () => {
    registry.registerDynOptionGroup({
      ...motion, serverAttrs: (value, node) => ({ "data-motion": String(value), "data-part": String(node.type) }),
    });
    registry.registerDynThemeGroup({
      ...motionTheme, css: value => `@media (prefers-reduced-motion:reduce){.part{opacity:${value.opacity}}}`,
    });
    expect(registry.dynOptionGroups()[0]!.serverAttrs?.("pending", { type: "QuestionGrid" }))
      .toEqual({ "data-motion": "pending", "data-part": "QuestionGrid" });
    expect(registry.dynThemeGroups()[0]!.css?.({ opacity: 1 }))
      .toBe("@media (prefers-reduced-motion:reduce){.part{opacity:1}}");
  });

  it("exposes one payment offer reader and rejects a second reader from any lane", async () => {
    const { db } = makeFakeDb();
    const env = buildEnv(db);
    const offer: registry.DynPaymentOffer = {
      id: "offer-1", provider: "stripe", mode: "test", currency_display: "USD", label_settings: { origin: "movetogether-payment" },
      products: [{ id: "monthly", kind: "subscription", regular_cents: 900, provider_ref: "price-monthly" }],
      price_lists: [{ id: "base", name: "Base", items: [{ product_id: "monthly", provider_ref: "price-monthly" }] }],
    };
    const read = vi.fn<registry.DynProductOfferReader["read"]>(async (_db, _env, id) => id === offer.id ? offer : null);
    const reader: registry.DynProductOfferReader = { lane: "l8", read };
    expect(registry.dynProductOfferReader()).toBeUndefined();
    registry.registerDynProductOfferReader(reader);
    expect(() => registry.registerDynProductOfferReader({ ...reader, lane: "l10" })).toThrow(/Duplicate dynamic product offer reader/);
    expect(registry.dynProductOfferReader()).toBe(reader);
    await expect(registry.dynProductOfferReader()!.read(db, env, offer.id)).resolves.toEqual(offer);
    await expect(registry.dynProductOfferReader()!.read(db, env, "missing")).resolves.toBeNull();
    expect(read.mock.calls).toEqual([[db, env, offer.id], [db, env, "missing"]]);
    registry.__resetDynamicRegistryForTests();
    expect(registry.dynProductOfferReader()).toBeUndefined();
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
  checkKind("theme tab section", slots.registerDynThemeTabSection, slots.dynThemeTabSections,
    "popups:toast", { lane: "l5", tab: "popups", key: "toast", title: "Toast", render: () => "" },
    { key: "dialog", lane: "l7" }, { tab: "visuals" });
  const numberLookKey: string = "number_look";
  checkKind("theme shapes option", slots.registerDynThemeShapesOption, slots.dynThemeShapesOptions,
    numberLookKey, { lane: "l5", key: numberLookKey, render: () => "" }, { key: "card_look" });
  checkKind("offer kind", slots.registerDynOfferKind, slots.dynOfferKinds,
    "product", { lane: "l8", key: "product", label: "Product offer", href: "/admin/leadgen/dyn/products" }, { key: "subscription" });
  checkKind("frame progress style", slots.registerDynFrameProgressStyle, slots.dynFrameProgressStyles,
    "steps", { lane: "l6", key: "steps", label: "Steps" }, { key: "milestones" });
  checkKind("admin page", slots.registerDynAdminPage, slots.dynAdminPages,
    "products", { lane: "l8", path: "products", title: "Product offers", render: response }, { path: "product" });

  it("registers a legacy tab under its own section key and preserves its renderer and script", () => {
    const tab: slots.DynThemeTab = {
      lane: "l7", key: "popups", label: "Pop-ups", render(theme) { return this.label + " " + theme.id; }, script: "initPopups()",
    };
    const toast: slots.DynThemeTabSection = { lane: "l5", tab: "popups", key: "toast", title: "Toast", render: () => "" };
    slots.registerDynThemeTab(tab);
    slots.registerDynThemeTabSection(toast);
    const [legacySection, toastSection] = slots.dynThemeTabSections();
    expect(slots.dynThemeTabs()).toEqual([tab]);
    expect(legacySection).toMatchObject({ lane: "l7", tab: "popups", key: "popups", title: "Pop-ups", script: tab.script });
    expect(legacySection!.render({ id: "summer" } as ThemeRecord)).toBe("Pop-ups summer");
    expect(toastSection).toBe(toast);
    expect(() => slots.registerDynThemeTabSection({ ...toast, key: tab.key })).toThrow(/Duplicate dynamic theme tab section/);
  });

  it("leaves both views intact when a legacy tab collides with an existing section", () => {
    const section: slots.DynThemeTabSection = { lane: "l5", tab: "motion", key: "motion", title: "Motion", render: () => "" };
    slots.registerDynThemeTabSection(section);
    expect(() => slots.registerDynThemeTab({ lane: "l3", key: "motion", label: "Motion", render: () => "" })).toThrow(/Duplicate/);
    expect(slots.dynThemeTabs()).toEqual([]);
    expect(slots.dynThemeTabSections()).toEqual([section]);
  });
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
    const reader: registry.DynProductOfferReader = { lane: "l8", read: async () => null };
    const tab: slots.DynThemeTab = { lane: "l5", key: "motion", label: "Motion", render: () => "" };
    let collide = true;
    await stubLaneRegistrations(lane => {
      if (lane === "f") slots.registerDynLibraryTile(tile);
      if (lane === "l5") slots.registerDynThemeTab(tab);
      if (lane === "l8") registry.registerDynProductOfferReader(reader);
      if (lane === "l9" && collide) registry.registerDynComponent(visual);
    });

    expect(ensureDynamicRegistered).toThrowError('Duplicate dynamic component "Visual"');
    expect(registry.dynComponents()).toEqual([visual]);
    expect(slots.dynLibraryTiles()).toEqual([]);
    expect(slots.dynThemeTabs()).toEqual([]);
    expect(slots.dynThemeTabSections()).toEqual([]);
    expect(registry.dynProductOfferReader()).toBeUndefined();
    collide = false;
    ensureDynamicRegistered();
    // L7b-08: new inpage-progress tile (contract L7b-08, L7b-08f).
    const tiles = slots.dynLibraryTiles();
    expect(tiles.filter(entry => entry.dataName === tile.dataName)).toStrictEqual([tile]);
    expect(new Set(tiles.map(entry => entry.dataName)).size).toBe(tiles.length);
    expect(slots.dynThemeTabs()).toEqual([tab]);
    expect(slots.dynThemeTabSections()).toHaveLength(1);
    expect(registry.dynProductOfferReader()).toBe(reader);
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

  it("activates a plain quote only for a registered, own theme key", () => {
    registry.registerDynThemeGroup(motionTheme);
    const quote = config(section(0));
    expect(registry.usesDynamic(quote)).toBe(false);
    expect(registry.usesDynamic(quote, null)).toBe(false);
    expect(registry.usesDynamic(quote, {})).toBe(false);
    expect(registry.usesDynamic(quote, { unknown: {} })).toBe(false);
    expect(registry.usesDynamic(quote, Object.create({ motion: {} }))).toBe(false);
    expect(registry.usesDynamic(quote, { motion: false })).toBe(true);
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
  it("gives first-section and quote-area packs priority across components, matching options and section fields", () => {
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
      first: ["visual", "shared", "motion", "reveal", "variables"],
      later: ["checkout", "choices", "details"],
    });
  });

  it("promotes overlapping quote, theme and always packs once while preserving later-section order", () => {
    registry.registerDynComponent({ ...visual, packs: ["late-a", "shared", "quote", "theme", "always", "late-b"] });
    registry.registerDynQuoteArea({ ...variables, packs: ["quote", "shared"] });
    registry.registerDynThemeGroup({ ...motionTheme, packs: ["theme", "shared"] });
    registry.registerDynThemeGroup({ ...motionTheme, key: "popups", packs: ["unused"] });
    registry.registerDynAlwaysPack({ lane: "l3", pack: "always" });
    registry.registerDynAlwaysPack({ lane: "l5", pack: "shared" });
    const quote = { ...config(section(0), section(1, [component("Visual")])), dyn: { quote: { variables: [] } } };
    expect(registry.packsFor(quote, { motion: {} })).toEqual({
      first: ["quote", "shared", "theme", "always"], later: ["late-a", "late-b"],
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
    expect(registry.packsFor(quote)).toEqual({ first: ["variables", "shared"], later: [] });
  });

  it("loads always packs for a theme-only or timing-only quote and leaves plain quotes empty", () => {
    registry.registerDynThemeGroup({ ...motionTheme, packs: ["theme-motion"] });
    registry.registerDynAlwaysPack({ lane: "l3", pack: "prefetch" });
    const quote = config(section(0));
    expect(registry.packsFor(quote, { motion: {} })).toEqual({ first: ["theme-motion", "prefetch"], later: [] });
    expect(registry.packsFor(config(section(0, [], { continue_timing: {} })))).toEqual({ first: ["prefetch"], later: [] });
    for (const theme of [undefined, null, {}, { unknown: true }, Object.create({ motion: {} })]) {
      expect(registry.packsFor(quote, theme)).toEqual({ first: [], later: [] });
    }
  });
});

describe("shared lane contracts", () => {
  it("exports the shared client action, event, and global names", () => {
    expect(actions).toMatchObject({
      ACTION_OPEN_POPUP: "open_popup", ACTION_CLOSE_POPUP: "close_popup", ACTION_APPLY_PRICE_LIST: "apply_price_list",
      ACTION_GO_TO_SCREEN: "go_to_screen", ACTION_SKIP_QUESTION: "skip_question", ACTION_COPY_VALUE: "copy_value",
      ACTION_OPEN_LINK: "open_link", EVENT_VISUAL_FINISHED: "lg:visual-finished", EVENT_SLIDES_FINISHED: "lg:slides-finished",
      EVENT_DYN_VARS: "lg:dyn-vars", DYN_READY_GLOBAL: "__LG_DYN_READY__", DYN_ADS_GLOBAL: "__LG_DYN_ADS__",
    });
  });

  it("allows UTM parameters on either touch and optional Facebook IDs on the carrier", () => {
    expectTypeOf<AdTouch["utm"]>().toEqualTypeOf<Record<string, string> | undefined>();
    expectTypeOf<AdIds["first"]>().toEqualTypeOf<AdTouch | undefined>();
    expectTypeOf<AdIds["latest"]>().toEqualTypeOf<AdTouch | undefined>();
    expectTypeOf<AdIds["fbp"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<AdIds["fbc"]>().toEqualTypeOf<string | undefined>();
  });

  it("derives the test-visit secret deterministically from the signing key", async () => {
    const env = { ...buildEnv(makeFakeDb().db), LEADGEN_CONFIG_SIGNING_KEY: "fc1-signing-fixture" };
    // Independently derived with RFC 5869 extract and expand using HMAC-SHA256.
    const expected = "AFkobjqd0QwSUJSXb2MQ08zJKhCvw-JRADHlprDL0-A";
    await expect(testVisitSecret(env)).resolves.toBe(expected);
    await expect(testVisitSecret(env)).resolves.toBe(expected);
    await expect(testVisitSecret({ ...env, LEADGEN_CONFIG_SIGNING_KEY: "rotated-fixture" })).resolves.not.toBe(expected);
  });

  it("returns null when the test-visit signing key is absent or blank", async () => {
    const env = buildEnv(makeFakeDb().db);
    await expect(testVisitSecret(env)).resolves.toBeNull();
    await expect(testVisitSecret({ ...env, LEADGEN_CONFIG_SIGNING_KEY: " " })).resolves.toBeNull();
  });
});
