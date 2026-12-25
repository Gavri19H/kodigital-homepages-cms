import { withoutAddonRenewal } from "./helpers/addon-renewal";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { parse } from "postcss";
import { beforeAll, expect, it, vi } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { checkoutThemeGroup } from "../src/public/leadgen/dynamic/l9/theme";
import { computedLayers, parseDom, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

const api = fileURLToPath(new URL("../", import.meta.url));
async function bundle(previous?: string) {
  const entry = "./src/public/leadgen/dynamic/l9/";
  const result = await build({
    stdin: { resolveDir: api, contents: [
      'export {projectCheckout} from "' + entry + 'model";',
      'export {checkoutThemeGroup} from "' + entry + 'theme";',
      'export {initOfferPage, setPaymentInFlight} from "' + entry + 'client/offer";',
      'export {renderPlans} from "' + entry + 'client/plans";',
      'export {installStyle, installCheckoutLayout, installOneTapStyle} from "' + entry + 'client/style";',
    ].join("\n") },
    bundle: true, platform: "node", format: "cjs", write: false,
    plugins: previous ? [{ name: "checkout-before", setup(builder) {
      builder.onLoad({ filter: /\/dynamic\/l9\/(model|theme|client\/(plans|style))\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", previous + ":api/" + relative(api, path)], { cwd: api, encoding: "utf8" }),
        loader: "ts",
      }));
    } }] : [],
  });
  return result.outputFiles[0]!.text;
}

let before: string, current: string;
beforeAll(async () => { [before, current] = await Promise.all([bundle("1e4a6cf0"), bundle()]); }); // Merged L9a-30.

const offer: OfferAnswer = {
  offer: { id: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Plans", mode: "test", provider: "stripe",
    wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: ["month", "quarter", "year"].map((key, i) => ({
    id: key, key, name: key, kind: "subscription", addon: false, interval: { unit: "month", count: [1, 3, 12][i]! },
    regular_cents: 1200,
  })),
  price_lists: [], applied: {}, arm: "fixed", ticket: "fixture",
};
const checkout = (overrides: Record<string, unknown>) => ({ type: "Checkout", props: {
  source: { offer: offer.offer.id }, most_popular: "year",
  items: { quarter: { heading: "Three months", badge: "Quarterly" }, year: { note: "Twelve months" } }, ...overrides,
} });

class PlanElement extends MiniNode {
  onclick?: () => void;
  onkeydown?: (event: { key: string; preventDefault(): void }) => void;
  set type(value: string) { this.setAttribute("type", value); }
  set tabIndex(value: number) { this.setAttribute("tabindex", String(value)); }
  readonly dataset = new Proxy<Record<string, string>>({}, { set: (values, key: string, value: string) => {
    this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
    values[key] = value;
    return true;
  } });
}
type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };
interface Runtime {
  projectCheckout: typeof projectCheckout;
  checkoutThemeGroup: typeof checkoutThemeGroup;
  initOfferPage(quote: string): void;
  setPaymentInFlight(host: PlanElement, busy: boolean): void;
  installStyle(): string;
  installCheckoutLayout(): void;
  installOneTapStyle(): void;
  renderPlans(host: PlanElement, props: ReturnType<typeof projectCheckout>["props"], state: State,
    variant: string, format: (text: string) => string): void;
}

function page(theme: Record<string, string> = {}, source = current, desktop: string = defaultFunnelDesign.breakpoints.desktopMin) {
  const doc = miniDocument("<html><head></head><body></body></html>");
  doc.createElement = tag => new PlanElement(tag);
  const module = { exports: {} as Runtime };
  const preference = { reduced: false };
  const matchMedia = (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && preference.reduced });
  const getComputedStyle = () => ({ getPropertyValue: (name: string) => vars[name] ?? "" });
  runInNewContext(source, { module, document: doc, getComputedStyle, matchMedia, location: { search: "" }, URLSearchParams });
  const runtime = module.exports;
  const vars: Record<string, string> = { ...runtime.checkoutThemeGroup.cssVars(theme), "--lg-bp-desktop-min": desktop };
  const themeLook = runtime.installStyle();
  runtime.installCheckoutLayout();
  runtime.initOfferPage("quote");
  const state: State = { key: offer.offer.id, answer: offer, views: new Map() };
  function mount(settings: Record<string, unknown> = {}) {
    const props = runtime.projectCheckout(checkout(settings)).props;
    const host = new PlanElement("div");
    doc.body!.appendChild(host);
    host.setAttribute("id", "checkout-" + (state.views.size + 1));
    host.dataset.l9Look = props.plans_look === "theme" ? themeLook : props.plans_look;
    host.dataset.l9Mode = props.mode;
    const draw = () => {
      host.textContent = "";
      runtime.renderPlans(host, props, state, "A", text => text);
    };
    state.views.set(host, draw);
    draw();
    if (props.mode === "one_tap") runtime.installOneTapStyle();
    const button = (key: string) => host.querySelector('[data-l9-plan="' + key + '"]') as PlanElement;
    return { props, host, draw, button, tap: (key: string) => button(key).onclick!() };
  }
  return { doc, vars, mount, runtime, preference };
}

// Resolve the installed declarations against the real plan tree at the requested media settings.
function paint(doc: MiniDocument, selector: string, width = 1280, reduced = false) {
  const rules: Rule[] = [];
  parse(doc.head!.textContent).walkRules(rule => {
    const parent = rule.parent;
    if (parent?.type === "atrule") {
      if (parent.name !== "media") return;
      const min = parent.params.match(/^\(min-width:\s*(\d+)px\)$/);
      if (min ? width < Number(min[1]) : parent.params !== "(prefers-reduced-motion: reduce)" || !reduced) return;
    }
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value + (decl.important ? " !important" : "")); });
    const selectors = rule.selectors.map(s => s.replace(/\[([\w-]+)=([\w-]+)\]/g, '[$1="$2"]'));
    rules.push({ selectors, decls });
  });
  const tree = parseDom(doc.root.innerHTML);
  const el = tree.find(node => specIfMatches(selector, node, tree) !== null);
  expect(el, selector).toBeDefined();
  return computedLayers(rules, el!, tree);
}

it.each([
  ["buy", "theme", "outline"], ["buy", "cards", "filled"], ["buy", "list", "tick"],
  ["buy", "tabs", "outline"], ["one_tap", "cards", "filled"],
])("matches L9a-30 bytes before and after a tap for %s / %s / %s", (mode, plans_look, selected) => {
  const themes: Record<string, string>[] = [{}, { selected }];
  for (const theme of themes) {
    const old = page(theme, before), now = page(theme);
    const badge = plans_look === "theme" ? {} : { plan_cards_look: { badge_look: "square_tag", unpicked_badge_colour: "grey" } };
    const settings = { mode, plans_look, ...badge };
    const a = old.mount(settings), b = now.mount(settings);
    expect(JSON.stringify(now.vars)).toBe(JSON.stringify(old.vars));
    expect(JSON.stringify(b.props)).toBe(JSON.stringify(a.props));
    expect(b.host.querySelectorAll("[data-l9-plan]")).toHaveLength(3);
    const compare = () => expect(withoutAddonRenewal(now.doc.root.innerHTML, mode)).toBe(old.doc.root.innerHTML);
    compare();
    a.tap("quarter");
    b.tap("quarter");
    compare();
  }
});

it("validates both component choices independently and projects only the authored valid fields", () => {
  for (const columns_desktop of ["one_under_another", "side_side"]) {
    for (const plan_picked of ["none", "pop", "glow"]) {
      const look = { columns_desktop, plan_picked };
      const node = checkout({ plan_cards_look: look });
      expect(validateCheckout(node)).toEqual([]);
      expect(projectCheckout(node).props.plan_cards_look).toStrictEqual(look);
    }
  }
  expect(projectCheckout(checkout({})).props).not.toHaveProperty("plan_cards_look");
  for (const look of [{ plan_picked: "glow" }, { columns_desktop: "side_side" }]) {
    expect(projectCheckout(checkout({ plan_cards_look: look })).props.plan_cards_look).toStrictEqual(look);
  }
  const bad = checkout({ plan_cards_look: { columns_desktop: false, plan_picked: "pulse", badge_look: "pill" } });
  expect(validateCheckout(bad).map(issue => issue.path)).toEqual(["props.plan_cards_look.columns_desktop", "props.plan_cards_look.plan_picked"]);
  expect(projectCheckout(bad).props.plan_cards_look).toStrictEqual({ badge_look: "pill" });
});

it.each([[defaultFunnelDesign.breakpoints.desktopMin, 640], ["", 768]] as const)(
  "switches from one column to one equal-width row at the frame breakpoint %j (%ipx)", (token, breakpoint) => {
    const { doc, mount } = page({}, current, token);
    const { host, draw } = mount({ plan_cards_look: { columns_desktop: "side_side" } });
    mount();
    const group = "#checkout-1 .l9-plans";
    expect(host.getAttribute("data-l9-columns-desktop")).toBe("side_side");
    for (const width of [390, breakpoint - 1]) {
      const style = paint(doc, group, width).own;
      expect(style.get("display")?.value).toBe("grid");
      expect(style.get("grid-template-columns")?.value).toBe("minmax(0,1fr)");
      expect(style.has("grid-auto-flow")).toBe(false);
    }
    for (const width of [breakpoint, 1280]) {
      const style = paint(doc, group, width).own;
      expect(style.get("grid-template-columns")?.value).toBe("none");
      expect(style.get("grid-auto-flow")?.value).toBe("column");
      expect(style.get("grid-auto-columns")?.value).toBe("minmax(0,1fr)");
      expect(paint(doc, "#checkout-2 .l9-plans", width).own.has("grid-auto-columns")).toBe(false);
    }
    const heading = paint(doc, "#checkout-1 [data-l9-heading]").own;
    expect(heading.get("grid-column")?.value).toBe("var(--l9-plan-column)");
    expect(heading.get("--l9-plan-column")?.value).toBe("2");
    draw();
    expect(doc.head!.querySelectorAll("#lg-plan-card-style")).toHaveLength(1);
  },
);

it("keeps explicit One under another and None identical to an unconfigured picker, including on tap", () => {
  const a = page(), b = page();
  const plain = a.mount(), saved = b.mount({ plan_cards_look: { columns_desktop: "one_under_another", plan_picked: "none" } });
  expect(b.doc.root.innerHTML).toBe(a.doc.root.innerHTML);
  plain.tap("year");
  saved.tap("year");
  expect(b.doc.root.innerHTML).toBe(a.doc.root.innerHTML);
});

it.each(["pop", "glow"])("plays %s only on the tapped plan that changes selection and respects reduced motion", motion => {
  const { doc, mount, runtime } = page();
  const settings = { plan_cards_look: { plan_picked: motion } };
  const view = mount(settings), sibling = mount(settings);
  const marks = () => doc.querySelectorAll("[data-l9-pick-motion]");
  expect(marks()).toHaveLength(0);
  view.tap("month");
  expect(marks()).toHaveLength(0);
  runtime.setPaymentInFlight(view.host, true);
  view.tap("year");
  expect(marks()).toHaveLength(0);
  runtime.setPaymentInFlight(view.host, false);
  for (const key of ["quarter", "year"]) {
    view.tap(key);
    expect(marks()).toEqual([view.button(key)]);
    expect(view.button(key).focused).toBe(true);
    expect(sibling.button(key).getAttribute("aria-checked")).toBe("true");
    const selector = '#checkout-1 [data-l9-plan="' + key + '"]';
    expect(paint(doc, selector).own.get("animation")?.value).toMatch(new RegExp("^l9-plan-" + motion + " \\d+ms ease-out$"));
    expect(paint(doc, selector, 1280, true).own.get("animation")?.value).toBe("none");
    view.draw();
    expect(marks()).toHaveLength(0);
    view.tap(key);
    expect(marks()).toHaveLength(0);
  }
  view.button("year").onkeydown!({ key: "ArrowRight", preventDefault: vi.fn() });
  expect(view.button("month").focused).toBe(true);
  expect(marks()).toHaveLength(0);
  expect(doc.head!.textContent).toMatch(motion === "pop" ? /@keyframes l9-plan-pop\{50%\{transform:scale\(1\.\d+\)/ :
    /@keyframes l9-plan-glow\{50%\{box-shadow:[^}]*var\(--lg-role-accent,var\(--lg-dyn-role-accent\)\)/);
});

it("releases the motion marker on completion or cancellation and never queues a reduced-motion tap", () => {
  const { doc, mount, preference } = page();
  const view = mount({ plan_cards_look: { plan_picked: "pop" } });
  preference.reduced = true;
  view.tap("quarter");
  preference.reduced = false;
  expect(view.button("quarter").getAttribute("aria-checked")).toBe("true");
  expect(doc.querySelector("[data-l9-pick-motion]")).toBeNull();
  for (const [key, event] of [["year", "animationend"], ["month", "animationcancel"]] as const) {
    view.tap(key);
    const button = view.button(key);
    const animation = { target: button, animationName: "l9-plan-pop" };
    expect(button.getAttribute("data-l9-pick-motion")).toBe("pop");
    button.fire(event, animation);
    expect(doc.querySelector("[data-l9-pick-motion]")).toBeNull();
  }
});

it("reads Circle on the left from the saved theme and moves its accent fill and border with the checked card", () => {
  const theme = { selected: "circle_left" };
  expect(checkoutThemeGroup.validate(theme)).toEqual([]);
  expect(checkoutThemeGroup.defaults.selected).toBe("outline");
  expect(checkoutThemeGroup.validate({ plans: "circle_left" })).toMatchObject([{ path: "plans" }]);
  expect(validateCheckout(checkout({ plans_look: "circle_left" }))).toMatchObject([{ path: "props.plans_look" }]);
  const { doc, mount } = page(theme);
  const view = mount();
  expect(doc.documentElement.getAttribute("data-l9-selected")).toBe("circle_left");
  for (const picked of ["month", "year"]) {
    if (picked === "year") view.tap(picked);
    for (const { key } of offer.products) {
      const button = view.button(key);
      const dot = button.querySelector(".l9-dot")!;
      expect(button.querySelector(".l9-row")!.children[0]).toBe(dot);
      expect(dot.getAttribute("aria-hidden")).toBe("true");
      const selector = '[data-l9-plan="' + key + '"]';
      const circle = paint(doc, selector + " .l9-dot");
      expect(circle.own.get("inset-inline-start")?.value).toBe("0");
      const fill = circle.pseudos.get("::after")?.get("background")?.value;
      const accent = "var(--lg-role-accent,var(--lg-dyn-role-accent))";
      expect(fill).toBe(key === picked ? accent : undefined);
      if (key === picked) expect(paint(doc, selector).own.get("border-color")?.value).toBe(accent);
    }
  }
  expect(mount({ plans_look: "list" }).host.querySelectorAll(".l9-dot")).toHaveLength(3);
  expect(mount({ mode: "one_tap" }).host.querySelectorAll(".l9-dot")).toHaveLength(3);
  expect(mount({ plans_look: "tabs" }).host.querySelectorAll(".l9-dot")).toHaveLength(0);
});
