import { withoutAddonRenewal } from "./helpers/addon-renewal";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { parse } from "postcss";
import { beforeAll, expect, it } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { perUnit, type formatMoney, type OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { computedStyle, parseDom, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

const api = fileURLToPath(new URL("../", import.meta.url));
async function checkoutBundle(revision?: string) {
  const l9 = "./src/public/leadgen/dynamic/l9/";
  const result = await build({
    stdin: { resolveDir: api, contents: [
      'export {projectCheckout} from "' + l9 + 'model";',
      'export {renderPlans} from "' + l9 + 'client/plans";',
      'export {formatMoney} from "' + l9 + 'client/price";',
      'export {initOfferPage} from "' + l9 + 'client/offer";',
      'export {installStyle, installCheckoutLayout, installOneTapStyle} from "' + l9 + 'client/style";',
    ].join("\n") },
    bundle: true, platform: "node", format: "cjs", write: false,
    plugins: revision ? [{ name: "checkout-before", setup(builder) {
      builder.onLoad({ filter: /\/dynamic\/l9\/(model|client\/(plans|style))\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", revision + ":api/" + relative(api, path)], { cwd: api, encoding: "utf8" }),
        loader: "ts",
      }));
    } }] : [],
  });
  return result.outputFiles[0]!.text;
}
let before: string, current: string;
beforeAll(async () => { [before, current] = await Promise.all([checkoutBundle("8c719693"), checkoutBundle()]); });

const offer: OfferAnswer = {
  offer: { id: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Walking", provider: "stripe", mode: "test",
    wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: ["month", "quarter", "guide"].map((key, i) => ({
    key, id: key, name: key, kind: i === 2 ? "one_time" : "subscription", addon: false, regular_cents: 234567,
    interval: { unit: i === 2 ? "once" : "week", count: i === 1 ? 12 : 4 },
  })),
  price_lists: [{ id: "sale", key: "sale", kind: "sale", name: "Sale", label: "SAVE {%}",
    items: [{ product: "month", price_cents: 123456 }, { product: "guide", price_cents: 0 }] }],
  applied: { sale: "sale" }, arm: "fixed", ticket: "fixture",
};
const checkout = (settings: Record<string, unknown>) => ({ type: "Checkout", props: {
  source: { offer: offer.offer.id }, most_popular: "month", cross_unit: true,
  items: { month: { media: "cover", media_alt: "Walking", badge: "Monthly" }, quarter: { ribbon: "Best value" } }, ...settings,
} });
type Props = ReturnType<typeof projectCheckout>["props"];
class PlanElement extends MiniNode {
  onclick?: () => void;
  constructor(tag: string) {
    super(tag);
    Object.defineProperty(this.style, "setProperty", { value: (name: string, value: string) => {
      this.style[name] = value;
      this.setAttribute("style", Object.entries(this.style).map(([key, val]) => key + ":" + val).join(";"));
    } });
  }
  set type(value: string) { this.setAttribute("type", value); }
  set tabIndex(value: number) { this.setAttribute("tabindex", String(value)); }
  set src(value: string) { this.setAttribute("src", value); }
  set alt(value: string) { this.setAttribute("alt", value); }
  readonly dataset = new Proxy<Record<string, string>>({}, { set: (data, key: string, value: string) => {
    this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
    data[key] = value;
    return true;
  } });
}
type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };
interface Runtime {
  initOfferPage(quote: string): void;
  installStyle(): string;
  installCheckoutLayout(): void;
  installOneTapStyle(): void;
  projectCheckout: typeof projectCheckout;
  formatMoney: typeof formatMoney;
  renderPlans(host: PlanElement, props: Props, state: State, variant: string, format: (text: string) => string): void;
}
function page(source = current, answer = offer, locale = "en-US") {
  const doc = miniDocument("<html><head></head><body></body></html>");
  doc.createElement = tag => new PlanElement(tag);
  const module = { exports: {} as Runtime };
  // Supply the visitor's default locale. All formatting still goes through real Intl and formatMoney.
  class NumberFormat extends Intl.NumberFormat {
    constructor(locales?: string | string[], options?: Intl.NumberFormatOptions) { super(locales ?? locale, options); }
  }
  runInNewContext(source, { module, document: doc, location: { search: "" }, URLSearchParams, Intl: { NumberFormat },
    getComputedStyle: () => ({ getPropertyValue: () => "" }) });
  const runtime = module.exports;
  const themeLook = runtime.installStyle();
  runtime.installCheckoutLayout();
  runtime.initOfferPage("quote");
  const state: State = { key: answer.offer.id, answer, views: new Map() };
  function mount(settings: Record<string, unknown> = {}) {
    const host = new PlanElement("div");
    host.setAttribute("id", "checkout-" + (state.views.size + 1));
    doc.body!.appendChild(host);
    let props = runtime.projectCheckout(checkout(settings)).props;
    const draw = (next?: Record<string, unknown>) => {
      if (next) props = runtime.projectCheckout(checkout(next)).props;
      host.dataset.l9Look = props.plans_look === "theme" ? themeLook : props.plans_look;
      host.dataset.l9Mode = props.mode;
      host.textContent = "";
      runtime.renderPlans(host, props, state, "A", text => text);
    };
    state.views.set(host, draw);
    draw();
    if (props.mode === "one_tap") runtime.installOneTapStyle();
    return { props, host, draw, tap: (key: string) => (host.querySelector('[data-l9-plan="' + key + '"]') as PlanElement).onclick!() };
  }
  return { doc, mount, runtime };
}

// Match emitted declarations to the rendered nodes, including the OS motion preference.
function paint(doc: MiniDocument, reduced = false) {
  const rules: Rule[] = [];
  parse(doc.head!.textContent).walkRules(rule => {
    const parent = rule.parent;
    if (parent?.type === "atrule" && !(parent.name === "media" && parent.params === "(prefers-reduced-motion: reduce)" && reduced)) return;
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value + (decl.important ? " !important" : "")); });
    rules.push({ selectors: rule.selectors.map(s => s.replace(/\[([\w-]+)=([\w-]+)\]/g, '[$1="$2"]')), decls });
  });
  const tree = parseDom(doc.body!.innerHTML);
  return (selector: string) => {
    const el = tree.find(node => specIfMatches(selector, node, tree) !== null);
    expect(el, selector).toBeDefined();
    return Object.fromEntries([...computedStyle(rules, el!, tree)].map(([key, decl]) => [key, decl.value]));
  };
}
const layouts = [
  ["buy", "cards"], ["buy", "list"], ["buy", "tabs"],
  ["one_tap", "cards"], ["one_tap", "list"], ["one_tap", "tabs"],
] as const;
const role = (key: string) => "var(--lg-role-" + key + ",var(--lg-dyn-role-" + key + "))";

it.each(layouts)("preserves pre-change %s/%s plan markup and all installed CSS byte for byte", (mode, plans_look) => {
  for (const previous of [{}, { plan_cards_look: { badge_look: "square_tag", unpicked_badge_colour: "grey",
    columns_desktop: "side_side", plan_picked: "pop" } }]) {
    const settings = { mode, plans_look, ...previous };
    const old = page(before), now = page();
    const a = old.mount(settings), b = now.mount(settings);
    expect(JSON.stringify(b.props)).toBe(JSON.stringify(a.props));
    expect(b.host.querySelectorAll("[data-l9-plan]")).toHaveLength(3);
    expect(b.host.querySelector("[data-l9-popular]")!.textContent).toBe("Most popular");
    expect(withoutAddonRenewal(now.doc.root.innerHTML, mode)).toBe(old.doc.root.innerHTML);
    a.tap("quarter");
    b.tap("quarter");
    expect(withoutAddonRenewal(now.doc.root.innerHTML, mode)).toBe(old.doc.root.innerHTML);
  }
});

it("projects only authored valid choices and reports each invalid field without changing stored props", () => {
  const allowed = { price_look: ["plain", "price_tag", "big_digits_small_cents"], ribbon_look: ["band_above_card", "corner_tag"],
    ribbon_colour: FUNNEL_TOKEN_ROLES, most_popular_ribbon: ["still", "gentle_pulse"], size: ["compact", "regular", "large"] };
  expect(allowed.ribbon_colour).toHaveLength(14);
  for (const [key, choices] of Object.entries(allowed)) {
    for (const choice of choices) {
      const look = Object.freeze({ [key]: choice });
      const node = checkout({ plan_cards_look: look });
      expect(validateCheckout(node)).toEqual([]);
      expect(projectCheckout(node).props.plan_cards_look).toStrictEqual(look);
    }
    const node = checkout({ plan_cards_look: { badge_look: "pill", [key]: false } });
    const stored = JSON.stringify(node);
    expect(validateCheckout(node)).toEqual([{ code: "invalid_checkout_setting", path: "props.plan_cards_look." + key,
      message: expect.stringMatching(/^Choose [^_]+[.]$/) }]);
    expect(projectCheckout(node).props.plan_cards_look).toStrictEqual({ badge_look: "pill" });
    expect(JSON.stringify(node)).toBe(stored);
  }
  for (const ribbon_colour of ["#dace15", "red", "var(--custom)", "constructor", null]) {
    const node = checkout({ plan_cards_look: { ribbon_colour } });
    expect(validateCheckout(node)).toMatchObject([{ path: "props.plan_cards_look.ribbon_colour", message: "Choose a theme colour for the ribbon." }]);
    expect(projectCheckout(node).props).not.toHaveProperty("plan_cards_look");
  }
  for (const props of [{}, { plan_cards_look: {} }]) expect(projectCheckout(checkout(props)).props).not.toHaveProperty("plan_cards_look");
});

it("renders Plain, Still and Regular exactly like an unconfigured picker", () => {
  const neutral = page(), plain = page();
  plain.mount();
  neutral.mount({ plan_cards_look: { price_look: "plain", most_popular_ribbon: "still", size: "regular" } });
  expect(neutral.doc.root.innerHTML).toBe(plain.doc.root.innerHTML);
});

it("keeps two Checkouts independent and removes every previous look when the host redraws", () => {
  const { doc, mount } = page(), active = mount(), sibling = mount();
  const plain = active.host.innerHTML, siblingBefore = sibling.host.innerHTML;
  const look = { price_look: "big_digits_small_cents", ribbon_look: "band_above_card",
    ribbon_colour: "brand_secondary", most_popular_ribbon: "gentle_pulse", size: "large" };
  active.draw({ plan_cards_look: look });
  expect(active.host.querySelector(".l9-cents")).not.toBeNull();
  expect(active.host.querySelector("[data-l9-popular]")!.style["--l9-ribbon-bg"]).toBe(role("brand_secondary"));
  expect(sibling.host.innerHTML).toBe(siblingBefore);
  const css = paint(doc);
  expect(css("#checkout-2 [data-l9-popular]")).not.toHaveProperty("animation");
  expect(css("#checkout-2 [data-l9-plan]")).not.toHaveProperty("font-size");
  active.draw({});
  expect(active.host.innerHTML).toBe(plain);
  for (const key of ["price-look", "ribbon-look", "ribbon-colour", "most-popular-ribbon", "plan-size"]) {
    expect(active.host.hasAttribute("data-l9-" + key)).toBe(false);
  }
  expect(doc.head!.querySelectorAll("#lg-plan-look-style")).toHaveLength(1);
});

it.each([
  ["en-US", "USD", 2, 1], ["ja-JP", "JPY", 0, 152.35], ["de-DE", "EUR", 2, .91],
  ["ar-EG", "KWD", 3, .3097], ["zh-CN-u-nu-hanidec", "CNY", 2, 7.15],
] as const)("raises only the formatted fraction in %s %s, including the unit price", (locale, display, decimals, rate) => {
  const currency = { code: "USD", display, decimals, rate };
  const { doc, mount, runtime } = page(current, { ...offer, currency }, locale);
  const { host } = mount({ plans_look: "list", plan_cards_look: { price_look: "big_digits_small_cents" } });
  const picked = host.querySelector('[data-l9-plan="month"]')!;
  const unit = picked.querySelector("[data-l9-unit]")!;
  const intl = new Intl.NumberFormat(locale, { style: "currency", currency: display, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const sale = offer.price_lists[0]!.items[0]!.price_cents;
  for (const [selector, el, cents] of [
    ["[data-l9-price]", picked.querySelector("[data-l9-price]")!, sale],
    ["[data-l9-unit] b", unit.querySelector("b")!, perUnit(sale, offer.products[0]!.interval, "per_day")],
  ] as const) {
    const parts = intl.formatToParts(cents * rate / 100);
    const fraction = parts.filter(p => p.type === "decimal" || p.type === "fraction").map(p => p.value).join("");
    expect(el.textContent).toBe(runtime.formatMoney(cents, currency));
    expect(el.textContent).toBe(parts.map(p => p.value).join(""));
    expect(el.querySelector(".l9-cents")?.textContent ?? "").toBe(fraction);
    expect(el.children).toHaveLength(decimals ? 1 : 0);
    expect(paint(doc)(selector)["font-size"]).toBe("1.6em");
    if (locale === "de-DE") expect(fraction).toMatch(/^,\d{2}$/);
  }
  if (decimals) expect(paint(doc)(".l9-cents")).toMatchObject({ "font-size": ".6em", "vertical-align": "super" });
  expect(unit.querySelector("small")!.textContent).toBe("per day");
  expect(picked.querySelectorAll("[data-l9-crossed]").map(el => el.children.length)).toEqual([0, 0]);
  const guide = host.querySelector('[data-l9-plan="guide"]')!;
  expect(guide.querySelector("[data-l9-price]")!.textContent).toBe(runtime.formatMoney(0, currency));
});

it.each(layouts)("tags the current total and unit prices independently of the %s/%s ribbon", (mode, plans_look) => {
  const base = page(), view = page();
  const settings = { mode, plans_look };
  const plain = base.mount(settings);
  const tagged = view.mount({ ...settings, plan_cards_look: { price_look: "price_tag" } });
  expect(tagged.host.innerHTML).toBe(plain.host.innerHTML);
  const css = paint(view.doc), old = paint(base.doc);
  for (const selector of ["[data-l9-price]", "[data-l9-unit] b"]) {
    expect(css(selector)).toMatchObject({ "clip-path": expect.stringMatching(/^polygon\(/), background: role("surface_wash"),
      color: role("text_primary"), "max-width": "100%" });
  }
  for (const selector of ["[data-l9-popular]", "[data-l9-badge]", "[data-l9-crossed]", "[data-l9-unit] small", "[data-l9-plan]"]) {
    expect(css(selector)).toEqual(old(selector));
  }
});

it.each(layouts)("places the existing %s/%s ribbon in a top band or corner without recolouring it", (mode, plans_look) => {
  const view = page(), settings = { mode, plans_look }, picker = view.mount(settings);
  if (mode === "buy" && plans_look === "cards") {
    picker.host.setAttribute("data-funnel-design", "default-funnel");
    view.doc.head!.appendChild(view.doc.createElement("style")).textContent = funnelChromeCss(defaultFunnelDesign);
  }
  const plain = picker.host.innerHTML, old = paint(view.doc);
  expect(old("[data-l9-popular]").background).toBe(mode === "one_tap" ? role("brand_primary") :
    plans_look === "cards" ? defaultFunnelDesign.reassuranceBadge.background : role("accent"));
  for (const ribbon_look of ["band_above_card", "corner_tag"]) {
    picker.draw({ ...settings, plan_cards_look: { ribbon_look } });
    const mark = picker.host.querySelector("[data-l9-popular]")!;
    expect(mark.tagName).toBe(mode === "buy" && plans_look === "cards" ? "SPAN" : "B");
    expect(picker.host.innerHTML).toBe(plain);
    const css = paint(view.doc), ribbon = css("[data-l9-popular]");
    expect(ribbon).toMatchObject({ display: "block", top: "0", "max-width": "100%", "box-sizing": "border-box",
      width: ribbon_look === "corner_tag" ? "fit-content" : "100%" });
    if (ribbon_look === "corner_tag") expect(ribbon["margin-inline-start"]).toBe("auto");
    expect(ribbon.background).toBe(old("[data-l9-popular]").background);
    expect(ribbon.color).toBe(old("[data-l9-popular]").color);
    expect(css("[data-l9-badge]")).toEqual(old("[data-l9-badge]"));
    expect(css("[data-l9-price]")).toEqual(old("[data-l9-price]"));
  }
});

it("uses each theme role for the ribbon with primary button text and honours grey on unpicked plans", () => {
  const { doc, mount } = page(), picker = mount({ mode: "one_tap" });
  for (const ribbon_colour of FUNNEL_TOKEN_ROLES) {
    picker.draw({ mode: "one_tap", plan_cards_look: { ribbon_colour, unpicked_badge_colour: "grey" } });
    const css = paint(doc);
    expect(picker.host.getAttribute("data-l9-ribbon-colour")).toBe(ribbon_colour);
    expect(css('[aria-checked="true"] [data-l9-popular]')).toMatchObject({ "--l9-ribbon-bg": role(ribbon_colour),
      background: "var(--l9-ribbon-bg)", color: role("button_primary_text") });
    expect(css('[aria-checked="false"] [data-l9-popular]').background).toBe(role("text_muted"));
  }
  const sheet = doc.getElementById("lg-plan-look-style")!.textContent;
  parse(sheet).walkDecls(/^(?:background|color|.*-color|--l9-ribbon-bg)$/, decl => {
    expect(decl.value).toMatch(/^var\(--l9-ribbon-bg\)$|^var\(--lg-role-(\w+),var\(--lg-dyn-role-\1\)\)$/);
  });
  expect(doc.head!.querySelectorAll("#lg-plan-look-style")).toHaveLength(1);
});

it("pulses only this Checkout's ribbons and disables motion under the reduced-motion preference", () => {
  const { doc, mount } = page();
  const active = mount({ plan_cards_look: { most_popular_ribbon: "gentle_pulse" } });
  mount();
  const css = paint(doc);
  expect(css("#checkout-1 [data-l9-popular]").animation).toBe("l9-ribbon-pulse 3s ease-in-out infinite");
  expect(paint(doc, true)("#checkout-1 [data-l9-popular]").animation).toBe("none");
  for (const selector of ["#checkout-2 [data-l9-popular]", "[data-l9-plan]", "[data-l9-price]", "[data-l9-badge]"]) {
    expect(css(selector)).not.toHaveProperty("animation");
  }
  expect(doc.head!.textContent).toContain("@keyframes l9-ribbon-pulse{50%{opacity:.84}}");
  active.draw({ plan_cards_look: { most_popular_ribbon: "still" } });
  expect(paint(doc)("#checkout-1 [data-l9-popular]")).not.toHaveProperty("animation");
});

it.each(layouts)("scales card typography and the padded row or button in %s/%s", (mode, plans_look) => {
  const { doc, mount } = page(), picker = mount({ mode, plans_look });
  for (const size of ["compact", "large"]) {
    picker.draw({ mode, plans_look, plan_cards_look: { size } });
    const css = paint(doc);
    expect(css("#checkout-1")).toMatchObject({ "--l9-plan-padding": size === "compact" ? "var(--lg-space-sm)" : "var(--lg-space-lg)",
      "--l9-plan-font-size": size === "compact" ? ".875em" : "1.125em" });
    expect(css("[data-l9-plan]")["font-size"]).toBe("var(--l9-plan-font-size)");
    const box = mode === "buy" && plans_look === "cards" ? "[data-l9-plan]" : ".l9-row";
    expect(css(box).padding).toBe("var(--l9-plan-padding)");
    if (plans_look === "tabs") {
      expect(css(".l9-panel")["font-size"]).toBe("var(--l9-plan-font-size)");
      expect(css('[role="tab"]').padding).toBe("calc(var(--l9-plan-padding) / 2)");
    }
  }
});

it("fits wide media, a long ribbon, a sale badge and tagged prices in a large card at 390px", () => {
  const { doc, mount } = page();
  const picker = mount({ plans_look: "cards", popular_text: "Recommended".repeat(9), plan_cards_look: { size: "large", price_look: "price_tag" } });
  const css = paint(doc), theme = defaultFunnelDesign;
  const length = (value: string, em = 16) => {
    const token = /^var\(--lg-space-(sm|lg)\)$/.exec(value);
    if (token) value = theme.spacing[token[1] as "sm" | "lg"];
    expect(value).toMatch(/^\d*\.?\d+(rem|em|px)$/);
    return parseFloat(value) * (value.endsWith("rem") ? 16 : value.endsWith("em") ? em : 1);
  };
  const grid = css(".l9-cards"), card = css("[data-l9-plan]"), host = css("#checkout-1");
  const minTrack = /^repeat\(auto-fit,minmax\(min\((\d+em),100%\),1fr\)\)$/.exec(grid["grid-template-columns"]!)![1]!;
  const available = 390 - 2 * (length(theme.questionCard.paddingMobile.split(" ")[1]!) + parseFloat(theme.questionCard.border));
  const gap = length(grid.gap!), count = picker.host.querySelectorAll("[data-l9-plan]").length;
  const tracks = Math.min(count, Math.floor((available + gap) / (length(minTrack) + gap)));
  expect(tracks).toBe(2);
  const track = (available - (tracks - 1) * gap) / tracks;
  expect(card).toMatchObject({ "box-sizing": "border-box", padding: "var(--l9-plan-padding)", "overflow-wrap": "anywhere" });
  const inner = track - 2 * (parseFloat(card.border!) + length(host["--l9-plan-padding"]!));
  expect(css(".l9-row")["grid-template-columns"]).toBe("minmax(0,1fr)");
  for (const selector of [".l9-info", ".l9-amount", "img", "[data-l9-popular]", "[data-l9-badge]", "[data-l9-price]"]) {
    expect(css(selector)["max-width"], selector).toBe("100%");
  }
  expect(css("[data-l9-popular]")).toMatchObject({ "box-sizing": "border-box", "overflow-wrap": "anywhere" });
  expect(css(".l9-prices")["flex-wrap"]).toBe("wrap");
  const font = length(host["--l9-plan-font-size"]!);
  const pricePadding = css("[data-l9-price]").padding!.split(" ");
  const roomForDigits = inner - length(pricePadding[1]!, font) - length(pricePadding[3]!, font);
  expect(roomForDigits).toBeGreaterThanOrEqual(font);
});
