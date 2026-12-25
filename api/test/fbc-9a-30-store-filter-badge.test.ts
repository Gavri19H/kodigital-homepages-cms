import { withoutAddonRenewal } from "./helpers/addon-renewal";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { projectGetApp, renderGetApp, validateGetApp } from "../src/public/leadgen/dynamic/get-app/model";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { computedStyle, parseDom, rulesFor, visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

const api = fileURLToPath(new URL("../", import.meta.url));
const l9 = "./src/public/leadgen/dynamic/l9";
const previous = "32ea04f0"; // Lane HEAD with the 8a theme rules and L9a-28/29.
async function checkoutBundle(revision?: string) {
  const bundle = await build({
    stdin: { resolveDir: api, contents: `
      export { projectCheckout, validateCheckout } from "${l9}/model";
      export { initOfferPage } from "${l9}/client/offer";
      export { renderPlans } from "${l9}/client/plans";
      export { installCheckoutLayout, installOneTapStyle } from "${l9}/client/style";
    ` },
    bundle: true, write: false, platform: "node", format: "cjs",
    plugins: revision ? [{ name: "checkout-before", setup(builder) {
      builder.onLoad({ filter: /\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", revision + ":api/" + relative(api, path)], { cwd: api, encoding: "utf8" }),
        loader: "ts",
      }));
    } }] : [],
  });
  return bundle.outputFiles[0]!.text;
}

let before: string, current: string, getApp: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  [before, current, getApp] = await Promise.all([
    checkoutBundle(previous), checkoutBundle(), buildDynamicRuntime().then(({ packs }) => packs["get-app"]!.js),
  ]);
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

const offer: OfferAnswer = {
  offer: { id: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Plans", mode: "test", provider: "stripe",
    wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: ["month", "year"].map((key, i) => ({
    id: key, key, name: key, kind: "subscription", addon: false, interval: { unit: "month", count: i ? 12 : 1 }, regular_cents: 1000,
  })),
  price_lists: [{ id: "sale", key: "sale", name: "Sale", kind: "sale", label: "Save {%}", items: [{ product: "month", price_cents: 800 }] }],
  applied: { sale: "sale" }, arm: "fixed", ticket: "fixture",
};
const checkout = (settings: Record<string, unknown>) => ({ type: "Checkout", question_id: "plans", props: {
  source: { offer: offer.offer.id }, plans_look: "cards", most_popular: "month",
  items: { month: { badge: "Monthly" }, year: { badge: "Annual", ribbon: "Best value" } }, ...settings,
} });

class PlanElement extends MiniNode {
  onclick?: () => void;
  set type(value: string) { this.setAttribute("type", value); }
  set tabIndex(value: number) { this.setAttribute("tabindex", String(value)); }
  readonly dataset = new Proxy<Record<string, string>>({}, { set: (values, key: string, value: string) => {
    values[key] = value;
    this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
    return true;
  } });
}
interface CheckoutRuntime {
  projectCheckout: typeof projectCheckout;
  validateCheckout: typeof validateCheckout;
  initOfferPage(id: string): void;
  installCheckoutLayout(): void;
  installOneTapStyle(): void;
  renderPlans(host: PlanElement, props: ReturnType<typeof projectCheckout>["props"],
    state: { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> }, variant: string, format: (s: string) => string): void;
}
function render(settings: Record<string, unknown>, bundle = current) {
  const doc = miniDocument("<html><head></head><body></body></html>");
  doc.createElement = tag => new PlanElement(tag);
  const module = { exports: {} as CheckoutRuntime };
  runInNewContext(bundle, { module, document: doc, location: { search: "" }, URLSearchParams });
  const runtime = module.exports;
  const node = checkout(settings);
  const issues = runtime.validateCheckout(node);
  const { props } = runtime.projectCheckout(node);
  const host = new PlanElement("div");
  doc.body!.appendChild(host);
  host.dataset.l9Mode = props.mode;
  host.dataset.l9Look = props.plans_look;
  const state = { key: offer.offer.id, answer: offer, views: new Map<PlanElement, () => void>() };
  runtime.initOfferPage("test");
  runtime.installCheckoutLayout();
  function draw() {
    host.textContent = "";
    runtime.renderPlans(host, props, state, "A", text => text);
  }
  state.views.set(host, draw);
  draw();
  if (props.mode === "one_tap") runtime.installOneTapStyle();
  const pickYear = () => (host.querySelector('[data-l9-plan="year"]') as PlanElement).onclick!();
  return { doc, host, props, issues, pickYear };
}

function planPaint(doc: MiniDocument) {
  // The structural CSS matcher takes quoted attribute values.
  const css = doc.head!.textContent.replace(/\[([\w-]+)=([\w-]+)\]/g, '[$1="$2"]');
  const rules = rulesFor(css, "desktop");
  const els = parseDom(doc.body!.innerHTML);
  const styles = els.map(el => Object.fromEntries([...computedStyle(rules, el, els)].map(([key, decl]) => [key, decl.value])));
  return {
    badges: styles.filter((_, i) => els[i]!.attrs.has("data-l9-badge")),
    ribbons: styles.filter((_, i) => els[i]!.attrs.has("data-l9-popular")),
    other: styles.filter((_, i) => !els[i]!.attrs.has("data-l9-badge") && !els[i]!.attrs.has("data-l9-popular")),
  };
}

describe("Checkout plan badge settings", () => {
  it.each([["buy", "cards"], ["buy", "list"], ["buy", "tabs"], ["one_tap", "cards"]])(
    "matches the previous %s %s projection, full plan markup and installed CSS byte for byte when absent", (mode, layout) => {
      const settings = { mode, plans_look: layout };
      const old = render(settings, before), now = render(settings);
      expect(now.issues).toEqual([]);
      expect(now.issues).toEqual(old.issues);
      expect(now.props).not.toHaveProperty("plan_cards_look");
      expect(JSON.stringify(now.props)).toBe(JSON.stringify(old.props));
      expect(now.doc.body!.innerHTML).toContain("data-l9-badge");
      expect(withoutAddonRenewal(now.doc.body!.innerHTML, mode)).toBe(old.doc.body!.innerHTML);
      expect(now.doc.head!.textContent).toContain("border-radius:var(--lg-radius-full)");
      expect(now.doc.head!.innerHTML).toBe(old.doc.head!.innerHTML);
    },
  );

  it("validates each stored field and keeps only valid choices without filling missing siblings", () => {
    for (const look of [{ badge_look: "pill" }, { unpicked_badge_colour: "grey" }, { badge_look: "square_tag", unpicked_badge_colour: "same_colour" }]) {
      const node = checkout({ plan_cards_look: look });
      expect(validateCheckout(node)).toEqual([]);
      expect(projectCheckout(node).props.plan_cards_look).toStrictEqual(look);
    }
    const empty = checkout({ plan_cards_look: {} });
    expect(validateCheckout(empty)).toEqual([]);
    expect(projectCheckout(empty).props).not.toHaveProperty("plan_cards_look");
    for (const value of [null, [], "pill"]) {
      const node = checkout({ plan_cards_look: value });
      expect(validateCheckout(node).map(issue => issue.path)).toEqual(["props.plan_cards_look"]);
      expect(projectCheckout(node).props).not.toHaveProperty("plan_cards_look");
    }
    const invalid = checkout({ plan_cards_look: { badge_look: "round", unpicked_badge_colour: null, unknown: 1 } });
    expect(validateCheckout(invalid).map(({ path, message }) => [path, message])).toEqual([
      ["props.plan_cards_look.unknown", "Remove this unrecognized Checkout setting."],
      ["props.plan_cards_look.badge_look", "Choose Pill, Square tag or Text only."],
      ["props.plan_cards_look.unpicked_badge_colour", "Choose Same colour or Grey for plans not picked."],
    ]);
    expect(projectCheckout(invalid).props).not.toHaveProperty("plan_cards_look");
    expect(projectCheckout(checkout({ plan_cards_look: { badge_look: "text_only", unpicked_badge_colour: "red" } })).props.plan_cards_look)
      .toEqual({ badge_look: "text_only" });
  });

  it.each(["pill", "square_tag", "text_only"])("applies %s to both badges and preserves the ribbon, prices and controls", badge_look => {
    const base = render({}), view = render({ plan_cards_look: { badge_look, unpicked_badge_colour: "same_colour" } });
    expect(view.issues).toEqual([]);
    expect(view.host.getAttribute("data-l9-badge-look")).toBe(badge_look);
    expect(view.host.getAttribute("data-l9-unpicked-badge-colour")).toBe("same_colour");
    expect(view.host.innerHTML).toBe(base.host.innerHTML);
    const old = planPaint(base.doc), paint = planPaint(view.doc);
    expect(paint.other).toEqual(old.other);
    expect(paint.ribbons).toEqual(old.ribbons);
    expect(paint.badges).toHaveLength(2);
    for (const badge of paint.badges) {
      if (badge_look === "text_only") expect(badge).toMatchObject({ background: "none", padding: "0", color: "var(--lg-dyn-checkout-badge)" });
      else expect(badge).toMatchObject({ background: "var(--lg-dyn-checkout-badge)",
        "border-radius": badge_look === "pill" ? "var(--lg-radius-full)" : "var(--lg-radius-sm)" });
    }
  });

  it.each([["buy", "cards"], ["buy", "list"], ["one_tap", "cards"]])(
    "moves the muted badge and ribbon with the actual %s %s selection", (mode, plans_look) => {
      const base = render({ mode, plans_look });
      const view = render({ mode, plans_look, plan_cards_look: { unpicked_badge_colour: "grey" } });
      expect(view.host.hasAttribute("data-l9-badge-look")).toBe(false);
      const sheets = view.doc.head!.children.length;
      for (const unpicked of [1, 0]) {
        const old = planPaint(base.doc), paint = planPaint(view.doc);
        expect(paint.other).toEqual(old.other);
        for (const marks of ["badges", "ribbons"] as const) {
          expect(paint[marks]).toHaveLength(2);
          expect(paint[marks][unpicked]).toMatchObject({
            background: "var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))",
            color: "var(--lg-dyn-ink-on-text_muted,var(--lg-role-card_background,var(--lg-dyn-role-card_background)))",
          });
          expect(paint[marks][1 - unpicked]).toEqual(old[marks][1 - unpicked]);
        }
        if (unpicked === 1) { view.pickYear(); base.pickYear(); }
      }
      expect(view.doc.head!.children).toHaveLength(sheets);
    },
  );

  it("keeps text-only badges unfilled when grey and uses the picked badge colour in the tab panel", () => {
    const plan_cards_look = { badge_look: "text_only", unpicked_badge_colour: "grey" };
    const paint = planPaint(render({ plan_cards_look }).doc);
    expect(paint.badges[0]).toMatchObject({ background: "none", color: "var(--lg-dyn-checkout-badge)" });
    expect(paint.badges[1]).toMatchObject({ background: "none", color: "var(--lg-dyn-ink-checkout-card-muted,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted)))" });
    const tabs = render({ plans_look: "tabs", plan_cards_look });
    for (const label of ["Save 20%", "Annual"]) {
      expect(tabs.host.querySelector('[role="tabpanel"] [data-l9-badge]')?.textContent).toBe(label);
      expect(planPaint(tabs.doc).badges).toEqual([expect.objectContaining({ background: "none", color: "var(--lg-dyn-checkout-badge)" })]);
      if (label === "Save 20%") tabs.pickYear();
    }
  });
});

const app = (props: Record<string, unknown>) => ({ type: "GetApp", question_id: "download", props });
const links = { ios: "/app-store", android: "/google-play", other: "/download" };
const dyn = { button_action: { do: "link", links } };
const agents = [
  { device: "iPhone", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", stores: ["ios"] },
  { device: "Android", userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7)", stores: ["android"] },
  { device: "desktop", userAgent: "Mozilla/5.0 (X11; Linux x86_64)", stores: ["ios", "android"] },
];

function visit(userAgent: string, props: Record<string, unknown>) {
  const node = app(props);
  const doc = miniDocument(`<body>${renderComponent(node, defaultFunnelDesign)}</body>`);
  const host = doc.querySelector('[data-lg-dyn="GetApp"]')!;
  const css = host.querySelector("style")!.textContent.replace(/\n  +/g, " ");
  function visibleStores() {
    const page = visiblePage(css, doc.body!.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, ""));
    return page.visible.flatMap(({ el }) => el.attrs.get("data-lg-get-app-store") ?? []);
  }
  const firstPaint = visibleStores();
  const register = vi.fn<(name: string, hooks: { renderComponent(part: unknown, el: MiniNode): boolean }) => void>();
  runInNewContext(getApp, { document: doc, navigator: { userAgent, platform: "", maxTouchPoints: 0 }, window: { __LG_DYN__: { register } } });
  const [name, hooks] = register.mock.calls[0]!;
  expect(name).toBe("get-app");
  expect(hooks.renderComponent(toPublicComponent(node), host)).toBe(true);
  return { host, firstPaint, visible: visibleStores() };
}

describe("Get the app store filter", () => {
  it("projects only the two saved choices and rejects an unknown choice at Buttons shown", () => {
    for (const buttons_shown of ["both", "visitor_store"]) {
      const node = app({ buttons_shown });
      expect(validateGetApp(node)).toEqual([]);
      expect(toPublicComponent(node).props).toStrictEqual({ buttons_shown });
    }
    expect(projectGetApp(app({})).props).toStrictEqual({});
    const bad = app({ buttons_shown: "android", app_store_rating: "4.8" });
    expect(validateGetApp(bad)).toEqual([expect.objectContaining({ path: "props.buttons_shown" })]);
    expect(projectGetApp(bad).props).toStrictEqual({ app_store_rating: "4.8" });
    expect(renderGetApp(app({ dyn, buttons_shown: "both" }))).toBe(renderGetApp(app({ dyn })));
  });

  it.each(agents)("filters every badge look on $device at hydration and keeps the native link", ({ userAgent, stores }) => {
    for (const look of [{}, { badge_look: "store_badge" }, { badge_look: "rating" }, { badge_look: "button_look" }]) {
      const view = visit(userAgent, { ...look, dyn, buttons_shown: "visitor_store" });
      expect(view.firstPaint).toEqual(["ios", "android"]);
      expect(view.visible).toEqual(stores);
      for (const store of stores) {
        const url = stores.length === 2 ? links.other : links[store as "ios" | "android"];
        expect(view.host.querySelector(`a[data-lg-get-app-store="${store}"]`)?.getAttribute("href")).toBe(url);
      }
    }
    expect(visit(userAgent, { buttons_shown: "visitor_store" }).visible).toEqual(stores);
  });

  it.each(agents)("shows both buttons on $device when Both is stored or the filter is absent", ({ userAgent }) => {
    for (const settings of [{}, { buttons_shown: "both" }]) {
      expect(visit(userAgent, { dyn, ...settings }).visible).toEqual(["ios", "android"]);
    }
  });
});
