import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import type { RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { serverRuleFieldLookup } from "../src/leadgen/dependencies";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, dynComponents, dynRuleFieldProviders, dynServerRuleEvaluators, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { parseVarRef } from "../src/public/leadgen/dynamic/shared/variables";
import { visibleSectionIndexes } from "../src/public/leadgen/runtime/dependencies";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const purchasedField: RuleBuilderField = {
  internal_field: "dyn:l9:has_purchased", label: "Has purchased", group: "visitor",
  choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
  stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }],
};
const availableField = { ...purchasedField, internal_field: "dyn:l9:offer_available", label: "Offer available" };
// Gap fix row 17: "Came back from payment without paying" for pop-up conditions and show-when.
const backField = { ...purchasedField, internal_field: "dyn:l9:back_from_payment", label: "Came back from payment without paying" };
// Gap fix W2: page-memory fields for the exit-offer and coupon banners.
const exitField = { ...purchasedField, internal_field: "dyn:l9:exit_claimed", label: "Exit discount claimed" };
const couponField = { ...purchasedField, internal_field: "dyn:l9:coupon_applied", label: "Coupon applied" };
const gatedQuestion = {
  type: "FreeTextQuestion", question_id: "schedule", internal_field: "schedule", answer_type: "string",
  conditional: { when: purchasedField.internal_field, op: "eq", value: "yes" },
};
const checkoutTypes = {
  chosen_plan: "text", plan_id: "text", plan_key: "text", price: "money", regular_price: "money",
  plan_days: "number", discount_pct: "number", currency: "text", has_purchased: "bool",
  transaction_id: "text", charged_amount: "money", addon_name: "text", addon_amount: "money",
  payment_provider: "text", offer_arm: "text", link_code: "text", link_code_kind: "text", checkout_coupon_id: "text", plan_type: "text",
  first_purchase: "text", payment_method: "text", payment_error: "text", card_funding: "text", predicted_value: "money", final_predicted_value: "money",
  offer_status: "text", charged_currency: "text", back_from_payment: "bool", addon_bought: "bool",
};

describe("Checkout rule and variable registration", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  const cases = [
    { name: "without a Checkout", quoteId: 31, hasCheckout: false },
    { name: "with a variant-page Checkout", quoteId: 32, hasCheckout: true },
    { name: "with a shared-page Checkout", quoteId: 33, hasCheckout: true },
  ];
  const gatedSection = mintPublicId("section");
  const checkout = { type: "Checkout", question_id: "buy", props: { source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } } };

  beforeAll(async () => {
    sqlite = createDb();
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, l9]);
    const insertSection = db.prepare(`INSERT INTO leadgen_sections
      (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, 'Details', 'quote_funnel', 'life', 'Details', ?)`);
    await insertSection.bind(1, gatedSection, JSON.stringify({ components: [gatedQuestion] })).run();
    await insertSection.bind(2, mintPublicId("section"), JSON.stringify({
      components: [{ type: "Stack", question_id: "plans", children: [checkout] }],
    }, null, 2)).run();
    const placement = db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position) VALUES (?, ?, ?, ?)");
    for (const { quoteId } of cases) {
      await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')")
        .bind(quoteId, mintPublicId("quote")).run();
      await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, ?, 'Walk')")
        .bind(quoteId, mintPublicId("funnel"), quoteId).run();
      await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, ?, 'A')")
        .bind(quoteId, mintPublicId("funnel_variant"), quoteId).run();
      await placement.bind(quoteId, null, 1, 0).run();
    }
    // A sibling variant carries the Checkout. Either variant's rules editor must see it.
    await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (42, ?, 32, 'B')")
      .bind(mintPublicId("funnel_variant")).run();
    await placement.bind(42, null, 2, 0).run();
    await placement.bind(null, 33, 2, 0).run();
  });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  it.each(cases)("lists the field and typed variables for a quote $name", async ({ quoteId, hasCheckout }) => {
    const ctx = { db, quoteId };
    const fields = await dynRuleFieldProviders().find(provider => provider.lane === "l9")!.fields(ctx);
    expect(fields).toEqual(hasCheckout ? [purchasedField, availableField, backField, exitField, couponField] : []);

    const base = "/api/admin/leadgen";
    const variantRules = await call(sqlite, "GET", base + "/variants/" + quoteId + "/rule-fields");
    expect(variantRules.status).toBe(200);
    expect((variantRules.json.fields as RuleBuilderField[]).filter(f => f.internal_field.startsWith("dyn:l9:"))).toEqual(fields);
    const variableList = await call(sqlite, "GET", base + "/dyn/variables?quote_id=" + quoteId);
    expect(variableList.status).toBe(200);
    const groups = variableList.json.groups as { group: string; items: { id: string; valueType: string; label: string; example?: string }[] }[];
    const variables = groups.find(g => g.group === "Checkout")!.items;
    const expectedTypes = Object.entries(checkoutTypes).map(([name, type]) => ["ready:" + name, type]);
    expect(variables).toHaveLength(expectedTypes.length);
    expect(Object.fromEntries(variables.map(v => [v.id, v.valueType]))).toEqual(Object.fromEntries(expectedTypes));
    for (const v of variables) expect(v.label).toMatch(/\S/);
    expect(variables.find(v => v.id === "ready:price")).not.toHaveProperty("example");
    expect(variables.find(v => v.id === "ready:has_purchased")).toMatchObject({ label: "Has purchased", example: "No" });
  });

  it("makes Checkout variables selectable even before a new section belongs to a quote", async () => {
    const response = await call(sqlite, "GET", "/api/admin/leadgen/dyn/variables");
    expect(response.status).toBe(200);
    expect(response.json.groups).toContainEqual(expect.objectContaining({
      group: "Checkout", items: expect.arrayContaining([expect.objectContaining({ id: "ready:chosen_plan", label: "Chosen plan" })]),
    }));
  });

  it.each(["picked plan", "first enabled plan", "first add-on", "empty selection"] as const)(
    "shows the unsaved offer's %s in the shared + Variable dialog", async scenario => {
    const document = miniDocument("<body>" + studioDynInspectorPanels().content + "</body>");
    const root = document.querySelector('[data-dyn-group="checkout"]')!;
    root.hidden = false;
    const group = dynInspectorGroups().find(g => g.key === "checkout")!;
    const id = checkout.props.source.offer;
    const things = [
      { id: "lgpi_four", key: "four_weeks", name: "Four-week access", addon: false, kind: "subscription",
        interval: { unit: "week", count: 4 }, regular_cents: 5100, first_cents: 3900 },
      { id: "lgpi_season", key: "season", name: "Summer pass", addon: false, kind: "subscription",
        interval: { unit: "week", count: 12 }, renews_into: "four_weeks", regular_cents: 18000, first_cents: 9500 },
      { id: "lgpi_guide", key: "guide", name: "Summer guide", addon: true, kind: "one_time",
        interval: { unit: "once", count: 1 }, regular_cents: 995 },
    ];
    const offerDoc = { id, name: "Summer", provider: "paypro", mode: "test", products: things,
      price_lists: [{ key: "summer", kind: "sale", items: [{ product: "season", price_cents: 0 }] }],
      codes: { from_link: true, items: [{ code: "SUN", kind: "referral" }] }, settings: { currency: { code: "CAD" } } };
    const explicit = scenario === "picked plan";
    const addonMode = scenario === "first add-on";
    const draft = { ...checkout, props: { ...checkout.props, mode: addonMode ? "one_tap" : "buy",
      ...(explicit ? { picked_first: "season" } : scenario === "first enabled plan" ? { products: ["season"] } :
        scenario === "empty selection" ? { products: [] } : {}) } };
    let releaseCatalog!: () => void;
    const catalogue = new Promise<void>(resolve => { releaseCatalog = resolve; });
    if (explicit) releaseCatalog();
    const read = vi.fn(async (path: string) => {
      if (path.endsWith("checkout-sources")) { await catalogue; return Response.json({ offers: [offerDoc], auctions: [] }); }
      if (path.endsWith("/l8/offers/" + id)) return Response.json(offerDoc);
      const result = await call(sqlite, "GET", path);
      return Response.json(result.json, { status: result.status });
    });
    type Populate = (node: typeof checkout, el: MiniNode) => void;
    const register = vi.fn<(_key: string, impl: { populate: Populate }) => void>();
    const location = new URL("https://studio.example/admin/leadgen/sections/new?quote_id=31");
    // The picker replaces the list's children when its data arrives or search changes.
    class ListObserver {
      stop?: () => void;
      constructor(private changed: () => void) {}
      observe(list: MiniNode) {
        const append = list.appendChild.bind(list);
        list.appendChild = child => { const result = append(child); queueMicrotask(this.changed); return result; };
        this.stop = () => { list.appendChild = append; };
      }
      disconnect() { this.stop?.(); }
    }
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register }, location }, location,
      URLSearchParams, MutationObserver: ListObserver, selectedNode: () => draft, fetch: read });
    register.mock.calls[0]![1].populate(draft, root);
    if (explicit) await vi.waitFor(() => expect(root.querySelector("#l9-picked-first")?.value).toBe("season"));
    else expect(root.querySelector("#l9-picked-first")?.value).toBe("");
    const input = root.querySelector(addonMode ? "#l9-button" : "#l9-guarantee")!;
    Object.assign(input, { insertAdjacentElement: (_position: string, el: MiniNode) => input.parentNode!.appendChild(el) });
    const open = root.querySelector('[data-dyn-var-target="' + input.id + '"]')!;
    const dialog = document.getElementById(open.getAttribute("aria-controls")!)!;
    Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
    open.click();
    const options = () => dialog.querySelectorAll("[data-dyn-var-list] button").map(button => button.textContent);
    const cad = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "CAD" }).format(value);
    await vi.waitFor(() => expect(options()).toContain("Currency · CAD"));
    expect(options()).toContain("Payment provider · paypro");
    if (addonMode || scenario === "empty selection") {
      expect(options()).toContain("Chosen plan");
      expect(options()).toContain("Today's price");
    } else {
      expect(options()).toEqual(expect.arrayContaining(["Chosen plan · Summer pass", "Plan ID · lgpi_season", "Plan key · season",
        "Plan length in days · 84", "Today's price · " + cad(0), "Regular price · " + cad(180), "Discount percentage · 100%"]));
    }
    expect(options()).toEqual(expect.arrayContaining(["Add-on name · Summer guide", "Add-on amount · " + cad(9.95),
      "Transaction ID", "Amount charged", "Payment method"]));
    releaseCatalog();
    expect(options()).not.toContain("Link code · WALK");
    expect(read.mock.calls.some(([path]) => path.includes("/l8/offers/" + id))).toBe(true);
    if (!explicit) return;
    dialog.querySelector("[data-dyn-var-close]")!.click();
    root.querySelector("#l9-picked-first")!.value = "four_weeks";
    open.click();
    await vi.waitFor(() => expect(options()).toContain("Today's price · " + cad(39)));
    expect(options()).toContain("Chosen plan · Four-week access");
    expect(options()).not.toContain("Chosen plan · Summer pass");
  });

  it("resolves offer availability only from a known offer outcome for server-side conditions", () => {
    const field = availableField.internal_field;
    for (const [status, expected] of [["available", "yes"], ["none", "no"], ["loading", undefined], ["error", undefined]] as const) {
      const facts = { "ready:offer_status": status };
      expect(serverRuleFieldLookup({}, { facts, answers: {} })[field]).toBe(expected);
    }
    for (const value of ["yes", "no"]) {
      expect(serverRuleFieldLookup({}, { facts: { [field]: value }, answers: {} })[field]).toBe(value);
    }
    expect(serverRuleFieldLookup({}, { facts: {}, answers: {} })[field]).toBeUndefined();
    expect(validateSectionContent({ components: [{ ...gatedQuestion,
      conditional: { when: field, op: "eq", value: "no" } }] }).errors).toEqual([]);
  });

  it("accepts the component show rule on save and leaves purchase knowledge to the visitor", () => {
    expect(validateSectionContent({ components: [gatedQuestion] })).toEqual({ ok: true, errors: [], warnings: [] });
    expect(toPublicComponent(checkout)).not.toHaveProperty("conditional");
    for (const conditional of [gatedQuestion.conditional, { match: "all", conditions: [gatedQuestion.conditional] }]) {
      const part = { ...checkout, conditional };
      expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
      expect(toPublicComponent(part).conditional).toEqual(conditional);
    }
    const field = purchasedField.internal_field;
    const context = { answers: { [field]: "yes" }, facts: { [field]: "yes" } };
    const evaluator = dynServerRuleEvaluators().find(e => e.lane === "l9");
    expect(evaluator?.prefix).toBe("dyn:l9:");
    expect(evaluator!.value(field, context)).toBeUndefined();
    expect(serverRuleFieldLookup(context.answers, context)[field]).toBeUndefined();
  });

  it.each(cases)("offers the purchase condition in the Studio rules tab for a quote $name", async ({ quoteId, hasCheckout }) => {
    const document = miniDocument(await page(sqlite, "/admin/leadgen/sections/" + gatedSection + "/edit?quote_id=" + quoteId));
    const served = document.querySelectorAll("script").at(-1)!.textContent;
    // Run the served inspector's field picker against its own persisted section and quote metadata.
    document.readyState = "loading";
    const start = served.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
    const marker = "  var ROLE_VALUES =";
    expect(start).toBeGreaterThanOrEqual(0);
    expect(served.slice(start)).toContain(marker);
    runInNewContext(served.slice(start).replace(marker, "  populateConditional(state.content.components[0]); return;\n" + marker), { document, window: { addEventListener() {} } });
    const when = document.querySelector('[data-inspector-cond="when"]')!;
    expect(when.querySelectorAll("option").filter(o => o.value === purchasedField.internal_field).map(o => o.textContent))
      .toEqual(hasCheckout ? ["Has purchased"] : []);
    expect(when.querySelectorAll("option").filter(o => o.value === availableField.internal_field).map(o => o.textContent))
      .toEqual(hasCheckout ? ["Offer available"] : []);
    if (hasCheckout) {
      expect(when.hidden).toBe(false);
      const choices = document.querySelector('[data-inspector-cond="value-enum"]')!;
      expect(choices.hidden).toBe(false);
      expect(choices.children.map(o => ({ value: o.value, label: o.textContent }))).toEqual(purchasedField.choices);
    }
  });
});

const fourWeeks: OfferProduct = {
  id: "lgpi_four", key: "four_weeks", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999,
};
const twelveWeeks: OfferProduct = {
  ...fourWeeks, id: "lgpi_twelve", key: "twelve_weeks", name: "12-Week", interval: { unit: "week", count: 12 },
  renews_into: fourWeeks.key, regular_cents: 4900,
};
const coaching: OfferProduct = {
  ...fourWeeks, id: "lgpi_coach", key: "coaching", name: "Coaching", addon: true, kind: "one_time",
  interval: { unit: "once", count: 1 }, regular_cents: 895,
};
const offer: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: false } },
  currency: { code: "USD", display: "EUR", rate: 1.25, decimals: 2 }, products: [fourWeeks, twelveWeeks, coaching],
  price_lists: [
    { id: "lgpr_sale", key: "sale", name: "Sale", kind: "sale", items: [{ product: fourWeeks.key, price_cents: 1169 }] },
    { id: "lgpr_exit", key: "exit", name: "Exit discount", kind: "extra", items: [{ product: fourWeeks.key, price_cents: 0 }] },
  ],
  applied: { sale: "sale", code: { code: "WALK", kind: "referral" } }, arm: "split", ticket: "fixture-ticket",
};
const receipt = { transactionId: "tx_walk", amount: 11.69, currency: "usd", provider: "stripe" } as const;
const field = purchasedField.internal_field;
const quote = "lgq_walk";
const pendingKey = "lg_dyn_l9_pending";
const purchaseKey = "lg_dyn_l9_purchase:" + quote;

describe("Checkout guard values", () => {
  // The visitor implementation is type-checked in the browser project.
  const guardsPath = "../src/public/leadgen/dynamic/l9/client/guards";
  const guards = () => vi.importActual<{
    backTarget(purchaseIndex: number | undefined, history: readonly number[], current: number): number | true | undefined;
    purchaseRuleValue(id: string, stored: unknown): "yes" | "no" | undefined;
    priceInList(answer: OfferAnswer, productKey: string, listKey: string): number | undefined;
  }>(guardsPath);

  it("uses the previous visited screen after purchase and stays on the first one", async () => {
    const { backTarget } = await guards();
    expect(backTarget(undefined, [2, 4], 4)).toBeUndefined();
    expect(backTarget(1, [], 1)).toBeUndefined();
    expect(backTarget(1, [2], 2)).toBe(true);
    expect(backTarget(1, [2, 4, 7], 7)).toBe(4);
    expect(backTarget(0, [1, 3], 3)).toBe(1);
  });

  it("returns stored yes/no choices for the purchase rule alone", async () => {
    const { purchaseRuleValue } = await guards();
    expect(purchaseRuleValue(field, receipt)).toBe("yes");
    for (const absent of [undefined, null, {}, "damaged"]) expect(purchaseRuleValue(field, absent)).toBe("no");
    expect(purchaseRuleValue("ready:has_purchased", receipt)).toBeUndefined();
    expect(purchaseRuleValue("dyn:l9:other", receipt)).toBeUndefined();
  });

  it("resolves the selected product's list price in display units, including free items", async () => {
    const { priceInList } = await guards();
    expect(priceInList(offer, fourWeeks.key, "sale")).toBe(14.61);
    expect(priceInList(offer, fourWeeks.key, "exit")).toBe(0);
    expect(priceInList(offer, twelveWeeks.key, "exit")).toBeUndefined();
    expect(priceInList(offer, fourWeeks.key, "missing")).toBeUndefined();
  });
});

class CheckoutElement extends MiniNode {
  lgShow?: (shown: boolean) => void;
  onclick?: () => void;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return this.closest("body") !== null; }
}

type Facts = Record<string, unknown>;
type PaymentCallbacks = Parameters<PaymentHost["mount"]>[2];
type VisitOptions = {
  saved?: Map<string, string>; start?: number; quoteId?: string; returnedBeforeBoot?: unknown; hidePaidCheckout?: true | "with-note";
  deferFirstNext?: boolean;
};

async function checkoutVisit({ saved = new Map(), start = 1, quoteId = quote, returnedBeforeBoot, hidePaidCheckout, deferFirstNext }: VisitOptions = {}) {
  vi.resetModules();
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new CheckoutElement(tag);
  const mount = vi.fn((el: CheckoutElement, req: Facts, cb: PaymentCallbacks) => ({ el, req, cb }));
  type Runtime = {
    c(hook: string, ...args: unknown[]): unknown;
    actions: Record<string, (arg: unknown) => void>;
    emit(name: string, facts: Facts): void;
    payment?: { mount: typeof mount };
  };
  const visitor = Object.assign(new EventTarget(), {
    __LG_DYN__: undefined as Runtime | undefined, [DYN_READY_GLOBAL]: undefined as Facts | undefined,
  });
  const ready = () => visitor[DYN_READY_GLOBAL] ?? {};
  const variables: string[][] = [];
  visitor.addEventListener(EVENT_DYN_VARS, event => variables.push((event as CustomEvent<{ ids: string[] }>).detail.ids));
  vi.stubGlobal("window", visitor);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = visitor.__LG_DYN__!;
  const moments: { name: string; facts: Facts; ready: Facts }[] = [];
  runtime.emit = (name, facts) => { moments.push({ name, facts, ready: { ...ready() } }); };
  runtime.payment = { mount };
  let supplyOffer!: () => void;
  const supplied = new Promise<void>(resolve => { supplyOffer = resolve; });
  const client = {
    window: visitor, document, location: new URL("https://example.invalid/"), URLSearchParams, crypto, CustomEvent, queueMicrotask,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    sessionStorage: {
      getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
    fetch: async () => { await supplied; return Response.json(offer); },
    dispatchEvent: visitor.dispatchEvent.bind(visitor), addEventListener: visitor.addEventListener.bind(visitor),
  };
  for (const name of dynComponents().find(def => def.type === "Checkout")!.packs) {
    if (name.startsWith("l9")) runInNewContext(LG_DYN_PACKS[name]!.js, client);
  }
  if (returnedBeforeBoot) runtime.actions.purchase_returned!(returnedBeforeBoot);

  const els: CheckoutElement[] = [];
  const note = hidePaidCheckout === "with-note";
  const pageSections = (i: number) => note && (i === 1 || i === 2) ? [1, 2] : [i];
  // While the initial attempt is pending the engine paints just the saved anchor.
  const initialPage = deferFirstNext ? [start] : pageSections(start);
  const kinds = ["plans", "pay", ...(note ? ["note"] : []), "schedule", "addon", "complete"];
  const sections: LgSectionConfig[] = kinds.map((kind, i) => {
    const el = new CheckoutElement("section");
    el.dataset.lgSection = "";
    el.dataset.lgIndex = String(i);
    el.hidden = !initialPage.includes(i);
    els.push(el);
    document.body!.appendChild(el);
    const checkout = ["plans", "pay", "addon"].includes(kind);
    if (checkout) {
      const host = new CheckoutElement("div");
      host.dataset.lgDyn = "Checkout";
      host.dataset.lgDynId = kind;
      el.appendChild(host);
    }
    const components = kind === "note" ? [{ type: "TextBlock", question_id: kind, props: { text: "Your plan renews every four weeks." } }] : checkout ? [{
      type: "Checkout", question_id: kind, dyn_id: kind,
      ...(hidePaidCheckout && kind === "pay" && { conditional: { when: field, op: "eq" as const, value: "no" } }),
      props: {
        source: { offer: offer.offer.id }, mode: kind === "addon" ? "one_tap" : "buy", plans_look: "theme",
        price_shown: "total", show: { plans: true, payment: kind === "pay", summary: false, guarantee: false },
      },
    }] : kind === "schedule" ? [{ ...gatedQuestion, conditional: { ...gatedQuestion.conditional, op: "eq" as const }, props: {} }] : [];
    return { section_index: i, section_public_id: kind, headline: kind, continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1", components };
  });
  let current = start;
  const visible = () => visibleSectionIndexes(sections, {});
  function enter(i: number): void {
    if (current === i) return;
    current = i;
    const shown = pageSections(i).filter(index => visible().includes(index));
    els.forEach((el, index) => {
      const show = shown.includes(index);
      if (el.hidden === show) el.lgShow!(show);
      el.hidden = !show;
    });
  }
  const goTo = vi.fn((i: number) => { if (visible().includes(i)) enter(i); });
  const next = vi.fn(() => {
    runtime.c("beforeNext", current);
    const last = pageSections(current).at(-1)!;
    const i = visible().find(n => n > last);
    if (i !== undefined) enter(i);
  });
  // The queued advance is discarded when attempt restoration changes its anchor.
  if (deferFirstNext) next.mockImplementationOnce(() => {});
  runtime.c("boot", { config: { quote_id: quoteId, variant_label: "A", sections }, current: () => current,
    answers: () => ({}), sectionEl: (i: number) => els[i], goTo, next });
  return {
    saved, variables, moments, ready, runtime, goTo, next, visible, current: () => current, restoreSection: enter, els, mount,
    offerArrives: async () => { supplyOffer(); await new Promise<void>(resolve => setImmediate(resolve)); },
    lastMount: () => mount.mock.results.at(-1)!.value,
    click: (i: number, selector: string) => (els[i]!.querySelector(selector) as CheckoutElement).onclick!(),
  };
}

describe("Checkout variables, actions and the visitor's Back button", () => {
  beforeAll(() => registerDynamicLanes([l9]));
  afterEach(() => vi.unstubAllGlobals());
  afterAll(__resetDynamicRegistryForTests);

  it("parses a per-list ready price variable reference", () => {
    expect(parseVarRef("ready:price_in_exit")).toEqual({ kind: "ready", name: "price_in_exit" });
  });

  it("honors an exit-list click once the loading offer confirms the list", async () => {
    const v = await checkoutVisit();
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: "exit" });
    expect(v.saved.has("lg_dyn_l9_list:" + quote)).toBe(false);
    expect(v.mount).not.toHaveBeenCalled();
    await v.offerArrives();
    expect(v.saved.get("lg_dyn_l9_list:" + quote)).toBe("exit");
    expect(v.ready()).toMatchObject({ "ready:price": 0, "ready:discount_pct": 100 });
    const active = v.lastMount();
    expect(active.req).toMatchObject({ planId: fourWeeks.id, priceListId: "lgpr_exit", amountCents: 0 });
    expect(active.el.isConnected).toBe(true);
  });

  it("applies only a known extra list, refreshes both Checkouts and removes obsolete price variables", async () => {
    const v = await checkoutVisit();
    await v.offerArrives();
    expect(v.ready()).toMatchObject({
      "ready:chosen_plan": fourWeeks.name, "ready:plan_id": fourWeeks.id, "ready:plan_key": fourWeeks.key,
      "ready:price": 14.61, "ready:regular_price": 37.49, "ready:discount_pct": 61, "ready:plan_days": 28,
      "ready:currency": "EUR", "ready:offer_arm": "split", "ready:payment_provider": "stripe",
      "ready:link_code": "WALK", "ready:link_code_kind": "referral", "ready:has_purchased": false,
      "ready:price_in_exit": 0, "ready:price_in_sale": 14.61,
    });
    const first = v.lastMount();
    const before = v.variables.length;
    const apply = v.runtime.actions[ACTION_APPLY_PRICE_LIST]!;
    apply({ list: "unknown" });
    apply({ list: "sale" });
    expect(v.lastMount()).toBe(first);
    expect(v.saved.has("lg_dyn_l9_list:" + quote)).toBe(false);
    apply({ list: "exit" });
    expect(v.saved.get("lg_dyn_l9_list:" + quote)).toBe("exit");
    expect(first.el.isConnected).toBe(false);
    expect(v.lastMount().req).toMatchObject({ priceListId: "lgpr_exit", amountCents: 0 });
    const zero = new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" }).format(0);
    for (const el of v.els.slice(0, 2)) expect(el.querySelector("[data-l9-price]")?.textContent).toBe(zero);
    expect(v.variables.slice(before)).toEqual([expect.arrayContaining(["ready:price"])]);
    expect(v.ready()["ready:price"]).toBe(0);

    v.click(1, '[data-l9-plan="twelve_weeks"]');
    expect(v.ready()).toMatchObject({ "ready:chosen_plan": twelveWeeks.name, "ready:price": 61.25, "ready:plan_days": 84 });
    expect(v.ready()).not.toHaveProperty("ready:price_in_exit");
    expect(v.variables.at(-1)).toContain("ready:price_in_exit");
  });

  it("unlocks the gated screen on success, writes receipt facts before both moments and retains Back history on reload", async () => {
    const v = await checkoutVisit();
    await v.offerArrives();
    expect(v.runtime.c("ruleValue", field)).toBe("no");
    expect(v.runtime.c("ruleValue", "ready:has_purchased")).toBeUndefined();
    expect(v.visible()).not.toContain(2);
    const pay = v.lastMount().cb;
    const atFail = v.variables.length;
    pay.fail("Card declined");
    expect(v.variables.slice(atFail)).toEqual([expect.arrayContaining(["ready:payment_error"])]);
    expect(v.ready()["ready:payment_error"]).toBe("Card declined");
    const result = { ...receipt, planType: "membership", firstPurchase: "first", paymentMethod: "card",
      cardFunding: "debit", predictedValue: 0, providerPrivate: "fixture-only" };
    pay.success(result);
    const purchase = v.moments.find(m => m.name === "purchase")!;
    expect(purchase.ready).toMatchObject({
      "ready:has_purchased": true, "ready:transaction_id": receipt.transactionId, "ready:charged_amount": receipt.amount,
      "ready:plan_type": "membership", "ready:first_purchase": "first", "ready:payment_method": "card",
      "ready:card_funding": "debit", "ready:predicted_value": 0,
    });
    expect(purchase.ready["ready:payment_error"]).toBeFalsy();
    expect(v.saved.get(purchaseKey)).not.toContain("fixture-only");
    expect(v.runtime.c("ruleValue", field)).toBe("yes");
    expect(v.current()).toBe(2);
    expect(v.runtime.c("back")).toBe(true);
    expect(v.current()).toBe(2);
    v.next();
    v.click(3, "[data-l9-add]");
    v.lastMount().cb.success({ ...receipt, transactionId: "tx_addon", amount: 8.95 });
    const addonMoments = v.moments.filter(m => m.facts.transaction_id === "tx_addon");
    expect(addonMoments.map(m => m.name)).toEqual(["addon_accepted", "purchase"]);
    for (const { ready, facts } of addonMoments) {
      expect(facts).toMatchObject({ transaction_id: "tx_addon", amount: 8.95 });
      expect(ready).toMatchObject({
        "ready:addon_name": coaching.name, "ready:addon_amount": 8.95, "ready:predicted_value": 8.95,
        "ready:transaction_id": receipt.transactionId, "ready:charged_amount": receipt.amount, "ready:plan_id": fourWeeks.id,
      });
    }
    expect(v.current()).toBe(4);
    const restored = await checkoutVisit({ saved: v.saved, start: 4 });
    for (const index of [3, 2, 2]) {
      expect(restored.runtime.c("back")).toBe(true);
      expect(restored.current()).toBe(index);
    }
    expect(restored.goTo.mock.calls).toEqual([[3], [2]]);
    await restored.offerArrives();
  });

  it.each([
    ["another quote's pending payment", { quote: "lgq_other", sectionIndex: 3 }],
    ["a later pending one-tap charge", { quote, sectionIndex: 3 }],
  ] as const)("keeps Back within paid screens for an older receipt alongside %s", async (_case, pending) => {
    const saved = new Map([
      [purchaseKey, JSON.stringify({ ...receipt, planKey: fourWeeks.key })],
      [pendingKey, JSON.stringify(pending)],
    ]);
    const v = await checkoutVisit({ saved, start: 2 });
    expect(v.runtime.c("ruleValue", field)).toBe("yes");
    expect(v.runtime.c("back")).toBe(true);
    expect(v.current()).toBe(2);
    v.next();
    expect(v.current()).toBe(3);
    expect(v.runtime.c("back")).toBe(true);
    expect(v.current()).toBe(2);
    expect(v.runtime.c("back")).toBe(true);
    expect(v.goTo.mock.calls).toEqual([[2]]);
    await v.offerArrives();
  });

  it("restores a redirect on the correct quote, emits once and resumes from the Checkout before offer loading finishes", async () => {
    const first = await checkoutVisit();
    await first.offerArrives();
    const pending = first.saved.get(pendingKey)!;
    expect(JSON.parse(pending)).toMatchObject({ quote, sectionIndex: 1 });
    const result = { ...receipt, offerId: offer.offer.id, planId: fourWeeks.id, mode: "buy", providerPrivate: "fixture-only" };
    const foreign = await checkoutVisit({ saved: new Map(first.saved), start: 0, quoteId: "another_quote" });
    foreign.runtime.actions.purchase_returned!(result);
    expect(foreign.saved.get(pendingKey)).toBe(pending);
    expect(foreign.moments.some(m => m.name === "purchase")).toBe(false);
    expect(foreign.next).not.toHaveBeenCalled();
    await foreign.offerArrives();

    const restored = await checkoutVisit({ saved: first.saved, start: 0, returnedBeforeBoot: result });
    await vi.waitFor(() => expect(restored.current()).toBe(2));
    restored.runtime.actions.purchase_returned!(result);
    expect(restored.moments.filter(m => m.name === "purchase")).toEqual([expect.objectContaining({
      facts: expect.objectContaining({ transaction_id: receipt.transactionId, plan_id: fourWeeks.id, offer_id: offer.offer.id, currency: "USD" }),
      ready: expect.objectContaining({ "ready:has_purchased": true, "ready:transaction_id": receipt.transactionId,
        "ready:plan_id": fourWeeks.id, "ready:predicted_value": receipt.amount, "ready:currency": "EUR", "ready:charged_currency": "USD",
        "ready:price": 14.61, "ready:regular_price": 37.49, "ready:price_in_exit": 0, "ready:price_in_sale": 14.61 }),
    })]);
    expect(restored.saved.get(purchaseKey)).not.toContain("fixture-only");
    expect(restored.saved.has(pendingKey)).toBe(false);
    expect(restored.goTo.mock.calls).toEqual([[1]]);
    expect(restored.next).toHaveBeenCalledTimes(1);
    expect(restored.current()).toBe(2);
    await restored.offerArrives();
  });

  it.each([
    ["a single Checkout from the original page", true, 0, 0, 2],
    ["Checkout alongside a note from the original page", "with-note", 0, 0, 3],
    ["Checkout while the attempt normalizes its anchor to the note", "with-note", 1, 2, 3],
  ] as const)("resumes at the next page when payment hides %s", async (_label, hidePaidCheckout, start, restoredAnchor, nextPage) => {
    const first = await checkoutVisit({ start: 0, hidePaidCheckout });
    await first.offerArrives();
    first.next();
    // The conditional Checkout mounts after the frame applies its visibility.
    await Promise.resolve();
    expect(first.current()).toBe(1);
    expect(first.lastMount().el.isConnected).toBe(true);
    if (hidePaidCheckout === "with-note") expect(first.els[2]!.hidden).toBe(false);
    expect(first.els[1]!.querySelector('[data-lg-node="pay"]')).toBe(first.els[1]!.querySelector('[data-lg-dyn-id="pay"]'));
    const deferFirstNext = start === 1;
    const v = await checkoutVisit({ saved: first.saved, start, hidePaidCheckout, deferFirstNext,
      returnedBeforeBoot: { ...receipt, offerId: offer.offer.id, planId: fourWeeks.id, mode: "buy" } });
    if (deferFirstNext) {
      await vi.waitFor(() => expect(v.next).toHaveBeenCalledTimes(1));
      expect(v.current()).toBe(1);
    } else {
      await vi.waitFor(() => expect(v.current()).toBe(nextPage));
    }
    expect(v.visible()).not.toContain(1);
    if (hidePaidCheckout === "with-note") {
      expect(v.visible()).toContain(2);
      expect(v.els[2]!.hidden).toBe(true);
    }
    v.restoreSection(restoredAnchor);
    await vi.waitFor(() => expect(v.current()).toBe(nextPage));
    expect(v.runtime.c("back")).toBe(true);
    expect(v.current()).toBe(nextPage);
    expect(v.moments.filter(m => m.name === "purchase").map(m => m.facts.transaction_id)).toEqual([receipt.transactionId]);
    expect(v.saved.has(pendingKey)).toBe(false);
    await v.offerArrives();
  });

  it("publishes a returned one-tap charge before its moments and suppresses redelivery across a reload", async () => {
    const original = await checkoutVisit();
    await original.offerArrives();
    original.lastMount().cb.success(receipt);
    original.next();
    original.click(3, "[data-l9-add]");
    const pending = original.saved.get(pendingKey)!;
    const returned = { ...receipt, transactionId: "tx_returned_addon", amount: 8.95, mode: "one_tap",
      offerId: offer.offer.id, planId: coaching.id, addonId: "coach_01", addonName: "Personal coaching", contentName: "Coach package" };
    const resumed = await checkoutVisit({ saved: original.saved, start: 2, returnedBeforeBoot: returned });
    await vi.waitFor(() => expect(resumed.current()).toBe(4));
    const moments = resumed.moments.filter(m => m.facts.transaction_id === returned.transactionId);
    expect(moments.map(m => m.name)).toEqual(["addon_accepted", "purchase"]);
    expect(moments[0]!.facts).toMatchObject({ addon_id: returned.addonId, content_name: returned.contentName });
    for (const moment of moments) {
      expect(moment.facts).toMatchObject({ purchase_kind: "addon", addon_name: returned.addonName, addon_key: coaching.key,
        transaction_id: returned.transactionId, amount: returned.amount, currency: "USD" });
      expect(moment.ready).toMatchObject({ "ready:plan_id": fourWeeks.id, "ready:addon_name": returned.addonName,
        "ready:addon_amount": returned.amount, "ready:transaction_id": receipt.transactionId,
        "ready:charged_amount": receipt.amount, "ready:charged_currency": "USD" });
    }
    expect(resumed.saved.has(pendingKey)).toBe(false);
    await resumed.offerArrives();

    const redelivery = new Map(resumed.saved).set(pendingKey, pending);
    expect(resumed.runtime.c("back")).toBe(true);
    expect(resumed.current()).toBe(3);
    resumed.click(3, "[data-l9-add]");
    resumed.lastMount().cb.success({ ...receipt, transactionId: "tx_second_addon" });
    expect(resumed.moments.filter(m => m.name === "addon_accepted")).toHaveLength(1);
    expect(resumed.moments.filter(m => m.name === "purchase").map(m => m.facts.transaction_id))
      .toEqual([returned.transactionId, "tx_second_addon"]);

    const replay = await checkoutVisit({ saved: redelivery, start: 3, returnedBeforeBoot: returned });
    await vi.waitFor(() => expect(replay.current()).toBe(4));
    expect(replay.moments.filter(m => m.name === "addon_accepted" || m.name === "purchase")).toEqual([]);
    expect(replay.ready()).toMatchObject({ "ready:transaction_id": receipt.transactionId, "ready:charged_amount": receipt.amount,
      "ready:addon_name": returned.addonName, "ready:addon_amount": returned.amount });
    expect(replay.saved.has(pendingKey)).toBe(false);
    await replay.offerArrives();
  });

  it("restores the buy plan and the charged add-on from a receipt saved before purchase history existed", async () => {
    const saved = new Map([
      [purchaseKey, JSON.stringify({ ...receipt, amount: 8.95, planKey: coaching.key, addonName: "Personal coaching" })],
      ["lg_dyn_l9_plan:" + quote, JSON.stringify({ [offer.offer.id]: twelveWeeks.key })],
    ]);
    const v = await checkoutVisit({ saved, start: 4 });
    await v.offerArrives();
    expect(v.ready()).toMatchObject({
      "ready:has_purchased": true, "ready:chosen_plan": twelveWeeks.name, "ready:plan_id": twelveWeeks.id,
      "ready:addon_name": "Personal coaching", "ready:addon_amount": 8.95,
    });
  });
});
