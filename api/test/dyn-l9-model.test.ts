import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { studioDynLibraryGroups, studioDynTileMeta } from "../src/admin/leadgen/dynamic/studio-slots";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { buildPublicConfig, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { paymentTextDefaults } from "../src/public/leadgen/dynamic/l10/shared/texts";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { CHECKOUT_DEFAULTS, projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { call, createDb, env } from "./helpers/x06-a2-sqlite";

const ulid = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const auction = { auction: "lga_" + ulid };
const offer = { offer: "lgpo_" + ulid };
const allParts = { plans: true, summary: true, payment: true, guarantee: true };
const noParts = { plans: false, summary: false, payment: false, guarantee: false };
const plansOnly = { ...noParts, plans: true };
const defaults = { mode: "buy", show: allParts, plans_look: "theme", price_shown: "per_day" };
const design = getFunnelDesign("default");
const intro = { type: "TextBlock", question_id: "walk_intro", props: { role: "body", text: "Your walking goal" } };

const copy = {
  button: "Start {{v:goal}}", skip: "Skip {{v:goal}}", guarantee: "Try {{v:goal}} for 30 days.",
  discount_line: "{list} discount ({%})", total: "Total for {{v:goal}}:", save_line: "You save {amount} ({%})",
};
const planItem = {
  name: "Walking for {{v:goal}}", note: "A month of guided walks", summary_name: "4-Week Plan (Join)",
  badge: "For {{v:goal}}", media: "2026/12/walking.webp", media_alt: "Walking in {{v:place}}",
};
const paywall = {
  source: auction, mode: "buy", show: plansOnly, plans_look: "cards", price_shown: "per_day",
  products: ["one_week", "four_week", "twelve_week"], picked_first: "four_week", most_popular: "twelve_week",
  picked_first_by_variant: [{ label: "A", product: "four_week" }, { label: "B", product: "twelve_week" }],
  popular_text: "Popular for {{v:goal}}", items: { four_week: planItem }, texts: copy, show_save_line: false,
};

function checkout(props: Record<string, unknown>) {
  return { type: "Checkout", question_id: "walk_checkout", props };
}

function useLanes(lanes: Parameters<typeof registerDynamicLanes>[0]) {
  __resetDynamicRegistryForTests();
  registerDynamicLanes(lanes);
}

beforeEach(() => useLanes([l9]));
afterEach(__resetDynamicRegistryForTests);

function expectIssues(props: Record<string, unknown>, paths: string[]) {
  const issues = validateCheckout(checkout(props));
  expect(issues.map(issue => issue.path).sort()).toEqual(paths.map(path => "props." + path).sort());
  for (const { code, message } of issues) {
    expect(code).toMatch(/\S/);
    expect(message).toMatch(/[a-z]{2,}\s+[a-z]{2,}/i);
  }
}

describe("Checkout settings", () => {
  it.each([
    ["walk paywall", paywall],
    ["payment", { source: offer, mode: "buy", show: { ...noParts, summary: true, payment: true }, plans_look: "list", price_shown: "per_week" }],
    ["one-tap add-ons", { source: auction, mode: "one_tap", show: allParts, plans_look: "tabs", price_shown: "total",
      products: ["reset_bundle", "sleep_reset", "belly_reset"], picked_first: "reset_bundle", texts: copy }],
  ] as const)("accepts the %s on a regular quote", (_name, props) => {
    expect(validateCheckout(checkout(props))).toEqual([]);
    expect(validateSectionContent({ components: [checkout(props)] }, "button")).toEqual({ ok: true, errors: [], warnings: [] });
  });

  it("requires exactly one source with its own public ID prefix and a 26-character Crockford suffix", () => {
    for (const source of [undefined, null, [], {}, { ...auction, ...offer },
      { auction: offer.offer }, { offer: auction.auction }, { offer: 123 }, { auction: "lga_" },
      { offer: offer.offer.slice(0, -1) }, { auction: auction.auction + "A" }, { offer: offer.offer.toLowerCase() },
      ...["I", "L", "O", "U"].map(letter => ({ offer: "lgpo_" + ulid.slice(0, -1) + letter })),
    ]) {
      expectIssues({ source }, ["source"]);
    }
    for (const source of [auction, offer]) expectIssues({ source }, []);
  });

  it("accepts product keys, text, badges and version labels up to their inclusive limits", () => {
    const product = "p_9" + "x".repeat(37);
    expectIssues({
      source: offer, products: [product], picked_first: product, most_popular: product,
      picked_first_by_variant: [{ label: "A", product }, { label: "b".repeat(64), product }],
      items: { [product]: { name: "n".repeat(200), badge: "b".repeat(24) } },
      popular_text: "p".repeat(200), texts: { guarantee: "g".repeat(200) },
    }, []);
  });

  it("returns one field-specific issue for each malformed control, product, item and copy field", () => {
    const long = "x".repeat(201);
    expectIssues({
      source: {}, mode: "sell", show: { ...allParts, payment: "false" }, plans_look: "grid", price_shown: "monthly",
      products: ["walk", "Walk", "x".repeat(41)], picked_first: "-", most_popular: "", popular_text: long,
      picked_first_by_variant: [{ label: "A", product: "walk" }, { label: "A", product: "bad-key" },
        { label: "", product: "walk" }, { label: "v".repeat(65), product: "walk" }, null],
      items: { BAD: {}, walk: { name: long, note: 4, summary_name: long, badge: "b".repeat(25), media: "  ", media_alt: false } },
      texts: { button: long, skip: false, guarantee: long, discount_line: 4, total: long, save_line: 0 }, show_save_line: "no",
    }, [
      "source", "mode", "show.payment", "plans_look", "price_shown", "products[1]", "products[2]",
      "picked_first", "most_popular", "popular_text", "picked_first_by_variant[1].label", "picked_first_by_variant[1].product",
      "picked_first_by_variant[2].label", "picked_first_by_variant[3].label", "picked_first_by_variant[4]",
      "items.BAD", "items.walk.name", "items.walk.note", "items.walk.summary_name", "items.walk.badge", "items.walk.media",
      "items.walk.media_alt", "texts.button", "texts.skip", "texts.guarantee", "texts.discount_line", "texts.total", "texts.save_line", "show_save_line",
    ]);
  });

  it("reports malformed containers and all four parts switched off at their own fields", () => {
    for (const props of [null, [], false]) {
      expect(validateCheckout({ type: "Checkout", props })).toMatchObject([{ path: "props", message: expect.stringMatching(/\s/) }]);
    }
    expectIssues({ source: offer, show: noParts }, ["show"]);
    expectIssues({ source: offer, show: 7, products: "walk", picked_first_by_variant: {}, items: [], texts: false },
      ["show", "products", "picked_first_by_variant", "items", "texts"]);
    expectIssues({ source: offer, items: { walk: null }, picked_first_by_variant: [{}] },
      ["items.walk", "picked_first_by_variant[0].label", "picked_first_by_variant[0].product"]);
  });
});

describe("Checkout public projection", () => {
  it("validates and projects every payment wording override with the Checkout text limit", () => {
    const keys = Object.keys(paymentTextDefaults).map(key => key === "retry" ? "payment_retry" : key);
    const texts = Object.fromEntries(keys.map(key => [key, "あ".repeat(200)]));
    expectIssues({ source: offer, texts }, []);
    expect(toPublicComponent(checkout({ source: offer, texts })).props?.texts).toEqual(texts);
    const invalid = Object.fromEntries(keys.map(key => [key, "あ".repeat(201)]));
    expectIssues({ source: offer, texts: invalid }, keys.map(key => "texts." + key));

    const partial = { pay: "Pagar {amount}", retry: "Recargar precios", payment_retry: "Reintentar el pago", processing: "" };
    const node = checkout({ source: offer, texts: { ...partial, declined: 1 } });
    expectIssues(node.props, ["texts.declined"]);
    expect(projectCheckout(node).props.texts).toEqual(partial);
  });

  it("validates and publishes all editable plan and offer-status texts, including empty and variable values", () => {
    const texts = {
      unit: "por día", load_error: "No se pudo cargar {{v:offer}}.", retry: "Reintentar",
      no_offer: "", plans_label: "Tus planes",
    };
    expectIssues({ source: offer, texts }, []);
    expect(toPublicComponent(checkout({ source: offer, texts })).props?.texts).toEqual(texts);
    const tooLong = Object.fromEntries(Object.keys(texts).map(key => [key, "x".repeat(201)]));
    expectIssues({ source: offer, texts: tooLong }, Object.keys(texts).map(key => "texts." + key));
  });

  it("fills omitted settings while preserving explicitly switched-off parts", () => {
    expect(CHECKOUT_DEFAULTS).toMatchObject(defaults);
    expect(projectCheckout(checkout({ source: offer })).props).toMatchObject({ source: offer, ...defaults });
    expect(projectCheckout(checkout({ source: offer, mode: null, plans_look: "grid", price_shown: true, show: [] })).props)
      .toMatchObject({ source: offer, ...defaults });
    expect(projectCheckout(checkout({ source: offer, show: { payment: false } })).props)
      .toMatchObject({ show: { ...allParts, payment: false } });
  });

  it("reports unknown settings on save and publishes only valid fields from imported Checkout settings", () => {
    const node = checkout({
      ...paywall, draft: true, source: { ...auction, draft: true }, show: { ...plansOnly, draft: true }, dyn: { draft: true },
      picked_first_by_variant: paywall.picked_first_by_variant.map(row => ({ ...row, draft: true })),
      texts: { ...copy, draft: true }, items: { four_week: { ...planItem, price: 42 } },
    });
    const original = structuredClone(node);
    expectIssues(node.props, ["draft", "source.draft", "show.draft", "picked_first_by_variant[0].draft",
      "picked_first_by_variant[1].draft", "texts.draft", "items.four_week.price"]);
    const expected = { ...paywall, items: { four_week: { ...planItem, media: "/media/" + planItem.media } } };
    expect(projectCheckout(node)).toEqual({ props: expected });
    expect(toPublicComponent(node)).toEqual({
      type: "Checkout", question_id: node.question_id, dyn_id: node.question_id, props: expected,
    });
    expect(node).toEqual(original);
  });

  it("drops unresolved media while retaining the item's copy and already-resolved URLs", () => {
    const items = {
      one_week: { note: "For {{v:goal}}", media: " \t " },
      four_week: { name: "Four weeks", media: 42 }, twelve_week: { media: "/media/already.webp" },
      reset_bundle: { media: "https://images.example/bundle.webp" }, sleep_reset: { media: MEDIA_PENDING_REF },
    };
    const { props } = projectCheckout(checkout({ source: offer, items }));
    expect(props).toMatchObject({ items: { one_week: { note: items.one_week.note }, four_week: { name: items.four_week.name },
      twelve_week: items.twelve_week, reset_bundle: items.reset_bundle } });
    expect(props).not.toHaveProperty("items.one_week.media");
    expect(props).not.toHaveProperty("items.four_week.media");
    expect(props).not.toHaveProperty("items.sleep_reset");
  });

  it("publishes variable spans through the registered vars option while leaving the Checkout text untouched", () => {
    useLanes([l1, l9]);
    const span = { var: "answer:walking_goal" };
    const node = checkout({ source: auction, texts: copy, dyn: { vars: { spans: { goal: { ...span, draft: true } } } } });
    const original = structuredClone(node);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectCheckout(node).props).not.toHaveProperty("dyn");
    const publicNode = toPublicComponent(node);
    expect(publicNode.dyn).toEqual({ vars: { spans: { goal: span } } });
    expect(publicNode.props).toMatchObject({ texts: copy });
    expect(publicNode.props).not.toHaveProperty("dyn");
    expect(node).toEqual(original);
  });
});

it("saves a regular quote's Checkout, projects it on screen two and defers its Checkout packs", async () => {
  const invalid = validateSectionContent({ components: [checkout({ ...paywall, source: { offer: "unknown" } })] });
  expect(invalid.ok).toBe(false);
  expect(invalid.errors).toMatchObject([{ path: "components[0].props.source", message: expect.stringMatching(/auction|offer/i) }]);

  const sqlite = createDb("0084");
  onTestFinished(() => sqlite.close());
  const db = env(sqlite).DB;
  const resolved = makeResolved();
  resolved.quote.public_id = "lgq_" + ulid;
  resolved.funnel.public_id = "lgf_" + ulid;
  resolved.variant.public_id = "lgn_" + ulid;
  for (const node of [intro, checkout(paywall)]) {
    const saved = await call(sqlite, "POST", "/api/admin/leadgen/sections", {
      section_name: node.question_id, activity: "quote_funnel", vertical: "life", headline_text: "Your walk",
      continue_mode: "button", content_json: JSON.stringify({ components: [node] }),
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    const section = await db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?")
      .bind(saved.json.public_id).first<LeadgenSectionRow>();
    if (!section) throw new Error("Missing saved section " + node.question_id);
    resolved.sections.push({ position: resolved.sections.length, section });
  }
  const dto = buildPublicConfig(resolved, design);
  expect(dto.sections[0]?.components).toEqual([intro]);
  expect(dto.sections[1]?.components).toMatchObject([{ type: "Checkout", dyn_id: "walk_checkout", props: {
    ...paywall, items: { four_week: { ...planItem, media: "/media/" + planItem.media } },
  } }]);
  expect(usesDynamic(dto)).toBe(true);
  expect(packsFor(dto)).toEqual({ first: [], later: ["l9-memory", "l9-guards", "l9-layout", "l9-payment", "l9", "l9-onetap", "l10"] });
  const plain = { ...dto, sections: dto.sections.slice(0, 1) };
  expect(usesDynamic(plain)).toBe(false);
  expect(packsFor(plain)).toEqual({ first: [], later: [] });
});

it("reserves one empty, fixed-height public loading block per shown part and hides the static preview", () => {
  function heights(show: typeof allParts) {
    const host = parseHtml(renderComponent(checkout({ ...paywall, show }), design))
      .querySelector('[data-lg-dyn="Checkout"][data-lg-dyn-id="walk_checkout"]')!;
    expect(host.querySelector("[data-l9-preview]")?.hidden).toBe(true);
    return host.querySelectorAll("[data-l9-spacer]").flatMap(block => {
      expect(block.textContent.trim()).toBe("");
      expect(block.innerHTML).toBe("");
      const style = block.getAttribute("style")!;
      expect(style).not.toMatch(/\d|(?:color|background)\s*:/i);
      const height = /(?:^|;)\s*(?:height|block-size)\s*:\s*([^;]+)/i.exec(style);
      if (!height) return [];
      expect(block.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(height[1]?.trim()).not.toMatch(/^(auto|none|initial|inherit|unset)$/i);
      return [height[1]!.trim()];
    });
  }
  const plans = heights(plansOnly);
  const summary = heights({ ...noParts, summary: true });
  const payment = heights({ ...noParts, payment: true });
  const guarantee = heights({ ...noParts, guarantee: true });
  for (const only of [plans, summary, payment, guarantee]) expect(only).toHaveLength(1);
  expect(heights({ ...noParts, summary: true, payment: true }).sort()).toEqual([...summary, ...payment].sort());
  const shown = heights(allParts);
  expect(new Set(shown).size).toBeGreaterThan(1);
  expect(shown.sort()).toEqual([...plans, ...summary, ...payment, ...guarantee].sort());
});

function canvasPreview(props: Record<string, unknown>) {
  const content = { components: [checkout(props)] } as Parameters<typeof studioCanvasFrameSrcdoc>[0];
  const frame = parseHtml(studioCanvasFrameSrcdoc(content, design));
  const host = frame.querySelector('.studio-canvas-render [data-lg-dyn="Checkout"]')!;
  const css = host.querySelector("style")?.textContent ?? "";
  expect(css).toMatch(/\.studio-canvas-render \[data-l9-preview\]\[hidden\]\s*\{\s*display:\s*grid/);
  expect(css).toMatch(/\.studio-canvas-render \[data-l9-spacer\]\s*\{\s*display:\s*none/);
  // Studio's unframed canvas supplies the design palette on the funnel scope.
  for (const token of ["--lg-card", "--lg-border", "--lg-accent"]) {
    expect(css).toContain(`var(${token})`);
    expect(frame.querySelector("#lg-studio-canvas-render style")?.textContent).toContain(token + ":");
  }
  return host.querySelector("[data-l9-preview]")!;
}

it("shows configured products, the selected summary and guarantee in the Studio canvas without live offer values", () => {
  const name = "<em>Walking & strength</em>";
  const preview = canvasPreview({
    ...paywall, show: { ...allParts, payment: false }, products: ["one_week", "four_week"],
    items: { four_week: { ...planItem, name }, one_week: { name: "Starter" }, other: { name: "Excluded product" } },
    texts: { ...copy, plans_label: "Choose a plan", unit: "each day" },
  });
  const plans = preview.querySelector('[data-l9-preview-part="plans"]')!;
  expect(plans.textContent).toContain("Choose a plan");
  const rows = plans.querySelectorAll("[data-l9-preview-plan]");
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent).toContain("Starter");
  expect(rows[1]!.textContent).toContain(name);
  expect(rows[1]!.textContent).toContain(planItem.note);
  expect(rows[1]!.textContent).toContain("each day");
  expect(plans.querySelectorAll("[data-picked]")).toEqual([rows[1]]);
  expect(plans.querySelector("em")).toBeNull();
  expect(plans.textContent).not.toContain("Excluded product");
  const summary = preview.querySelector('[data-l9-preview-part="summary"]')!;
  expect(summary.textContent).toContain(planItem.summary_name);
  expect(summary.textContent).toContain(copy.total);
  expect(preview.querySelector('[data-l9-preview-part="guarantee"]')?.textContent).toBe(copy.guarantee);
  expect(preview.querySelector('[data-l9-preview-part="payment"]')).toBeNull();
  for (const selector of ["[src]", "button", "input"]) expect(preview.querySelector(selector)).toBeNull();
  expect(preview.textContent).not.toMatch(/\$\d/);
});

it("gives a newly inserted Checkout a visible plan preview and uses the selected price unit without a source", () => {
  for (const [price_shown, unit] of [["per_day", "per day"], ["per_week", "per week"], ["total", ""]]) {
    const preview = canvasPreview({ show: plansOnly, price_shown });
    expect(preview.querySelectorAll("[data-l9-preview-part]")).toHaveLength(1);
    expect(preview.textContent).toContain("Plans");
    const row = preview.querySelector("[data-l9-preview-plan]")!;
    expect(row.textContent).toContain("Plan");
    if (unit) expect(row.textContent).toContain(unit);
    else expect(row.textContent).not.toMatch(/per (day|week)/);
  }
});

it("lists one Checkout tile in Dynamic and asks for an offer source when inserted", () => {
  const { category, scope, tokenSlots } = COMPONENT_CATALOG.TextBlock;
  expect(dynComponents().map(({ type, catalog }) => ({ type, catalog })))
    .toEqual([{ type: "Checkout", catalog: { category, scope, tokenSlots, produces: "" } }]);
  expect(studioDynTileMeta()).toMatchObject({ Checkout: { label: "Checkout", scope, produces: "", question: false } });
  const groups = studioDynLibraryGroups();
  expect(groups).toMatchObject([{ label: "Dynamic", tiles: [{
    lane: "l9", label: "Checkout", dataName: "checkout", defaultType: "Checkout",
  }] }]);
  const tile = groups[0]!.tiles[0]!;
  expect(tile.defaultProps).toEqual({
    ...defaults, show: { plans: true, summary: false, payment: true, guarantee: false },
  });
  const icon = parseHtml(tile.svg).querySelector("svg")!;
  expect(icon.getAttribute("viewBox")).toBe("0 0 24 24");
  expect(tile.svg).toContain("currentColor");
  expectIssues(tile.defaultProps!, ["source"]);
});

it("preserves plain section validation, projection and markup byte for byte against an empty registry", () => {
  function readPlain() {
    return [
      JSON.stringify(validateSectionContent({ components: [intro] })), JSON.stringify(toPublicComponent(intro)), renderComponent(intro, design),
    ];
  }
  useLanes([]);
  expect(dynComponents()).toHaveLength(0);
  const plain = readPlain();
  expect(JSON.parse(plain[0]!)).toEqual({ ok: true, errors: [], warnings: [] });
  expect(JSON.parse(plain[1]!)).toEqual(intro);
  expect(plain[2]).toContain(intro.props.text);
  useLanes([l9]);
  expect(readPlain()).toEqual(plain);
});
