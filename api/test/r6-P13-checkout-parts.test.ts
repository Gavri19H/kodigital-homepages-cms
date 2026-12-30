// @vitest-environment node
// R6 P13: Plan cards / Add-on / Checkout controls on the REAL walk Checkouts of prod-snapshot-3 (walk = quote 16).
// Per control: shows the stored value (absent = today's), one edit writes exactly its own key, untouched = no write,
// the new key is absent on every stored Checkout, the server validator rejects a bad value, the visitor draws it.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import "../src/admin/leadgen/inspector/widgets/checkout";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_R6_P13 } from "../src/public/leadgen/dynamic/keys/r6-p13";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { SNAPSHOT_DIR } from "./helpers/sell-snapshot";
import { MiniNode, miniDocument, type MiniNode as Node } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const file = SNAPSHOT_DIR + "/leadgen_sections.json";
const rows: { section_name: string; content_json: string | null }[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
const flat = (nodes: Part[]): Part[] => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);
const checkouts = (name: string) => rows.filter(row => row.section_name === name)
  .flatMap(row => flat(JSON.parse(row.content_json ?? "{}").components ?? []).filter(part => part.type === "Checkout"));
const allCheckouts = rows.flatMap(row => flat(JSON.parse(row.content_json ?? "{}").components ?? []).filter(part => part.type === "Checkout"));
const paywall = checkouts("Walk 38 paywall")[0]!;
const coaching = checkouts("Walk 41 coaching_upsell")[0]!;
const payment = checkouts("Walk 39 payment")[0]!;

interface Inspector { select(part: object): void; collect<T>(part: T): { record: T; changed: boolean }; changes(): { control: string; path: string }[] }
function panel() {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-addon-offer", "part-plan-cards", "part-checkout"] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Inspector, __LG_STUDIO_DYN__: {
    _groups: Object.create(null) as Record<string, unknown>,
    group(key: string, impl: unknown) { this._groups[key] = impl; },
  } };
  const fetch = async () => new Response("{}", { status: 404 });
  const scope = { window, document, location, URLSearchParams, fetch, Event, console, mediaSrc: mediaUrl };
  runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  return { document, client: window.__LG_INSPECTOR__ };
}
const field = (document: { querySelector(selector: string): Node | null }, id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
const pressed = (node: Node) => node.querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option");
const press = (node: Node, label: string) =>
  node.querySelectorAll("button[data-insp-option]").find(button => button.getAttribute("data-insp-option") === label)!.click();

const chips = [
  { part: () => paywall, id: "part-plan-cards/style/picked-plan", shown: undefined, label: "Filled", path: "props.plan_cards_look.selected", stored: "filled" },
  { part: () => paywall, id: "part-plan-cards/style/old-price", shown: "Theme", label: "Struck in a colour", path: "props.plan_cards_look.crossed", stored: "strike_colour" },
  { part: () => paywall, id: "part-plan-cards/animation/plans-come-in", shown: "All together", label: "One after another", path: "props.plan_cards_look.plans_in", stored: "one_by_one" },
  { part: () => coaching, id: "part-addon-offer/style/price-lines-look", shown: "Boxed", label: "Plain lines", path: "props.addon_look.lines_look", stored: "plain" },
  { part: () => coaching, id: "part-addon-offer/style/skip-as", shown: "Text link", label: "Button", path: "props.addon_look.skip_as", stored: "button" },
] as const;

it("keeps every new P13 Checkout key absent on all stored walk and walk-fit Checkouts", () => {
  expect(allCheckouts.length).toBeGreaterThanOrEqual(7);
  for (const part of allCheckouts) {
    for (const key of KEYS_R6_P13.filter(key => key.record === "part-type:Checkout")) {
      const value = key.path.split(".").reduce<any>((at, name) => at?.[name], part);
      expect(value, part.question_id + " " + key.id).toBeUndefined();
    }
  }
});

it.each(chips.map(chip => [chip.id, chip] as const))("%s shows today's choice, writes only its key, and nothing untouched", (_id, chip) => {
  const part = chip.part();
  const before = JSON.stringify(part);
  const { client, document } = panel();
  client.select(part);
  expect(pressed(field(document, chip.id))).toBe(chip.shown);
  const untouched = client.collect(part);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  client.select(part);
  press(field(document, chip.id), chip.label);
  expect(client.changes().map(change => [change.control, change.path])).toEqual([[chip.id, chip.path]]);
  const { record } = client.collect(part);
  const [, group, key] = chip.path.split(".");
  expect((record as Part).props[group!]).toEqual({ ...part.props[group!], [key!]: chip.stored });
  expect(validateCheckout(record)).toEqual([]);
  const back = structuredClone(record) as Part;
  delete back.props[group!][key!];
  if (!Object.keys(back.props[group!]).length) delete back.props[group!];
  expect(JSON.stringify(back)).toBe(before);
});

it("writes the add-on's line under the button as its own key", () => {
  const id = "part-addon-offer/content/line-under-the-button";
  const { client, document } = panel();
  client.select(coaching);
  const input = field(document, id).querySelector("[data-insp-input]")!;
  expect(input.value).toBe("");
  input.value = "Ships free · cancel anytime";
  input.fire("input");
  expect(client.changes().map(change => change.path)).toEqual(["props.addon_look.under_button"]);
  const { record } = client.collect(coaching);
  expect((record as Part).props.addon_look).toEqual({ under_button: "Ships free · cancel anytime" });
  expect(validateCheckout(record)).toEqual([]);
});

it("turns the payment-form switch off as props.pay_look.load_on_open = false, and on again removes it", () => {
  const id = "part-checkout/action/load-the-payment-form-only-when-this-screen-opens";
  const before = JSON.stringify(payment);
  const { client, document } = panel();
  client.select(payment);
  const toggle = field(document, id).querySelector('input[type="checkbox"]')!;
  expect(toggle.checked).toBe(true);
  expect(client.collect(payment).changed).toBe(false);
  client.select(payment);
  toggle.checked = false;
  toggle.fire("change");
  const off = client.collect(payment);
  expect((off.record as Part).props.pay_look).toEqual({ load_on_open: false });
  expect(validateCheckout(off.record)).toEqual([]);
  client.select(off.record);
  const again = field(document, id).querySelector('input[type="checkbox"]')!;
  expect(again.checked).toBe(false);
  again.checked = true;
  again.fire("change");
  expect(JSON.stringify(client.collect(off.record).record)).toBe(before);
});

it("rejects bad values for every new Checkout key and accepts the catalogue's values", () => {
  const base = { type: "Checkout", props: { ...paywall.props } };
  const bad: Record<string, unknown> = {
    "plan_cards_look.selected": "square", "plan_cards_look.crossed": "bold", "plan_cards_look.crossed_colour": "#ff0000",
    "plan_cards_look.badge_colour": "pink", "plan_cards_look.plans_in": "fast", "addon_look.under_button": "x".repeat(201),
    "addon_look.lines_look": "card", "addon_look.skip_as": "link", "addon_look.after_buy": "screen-2",
    "addon_look.after_skip": 7, "pay_look.load_on_open": "yes",
  };
  for (const [path, value] of Object.entries(bad)) {
    const [group, key] = path.split(".");
    const node = { ...base, props: { ...base.props, [group!]: { [key!]: value } } };
    expect(validateCheckout(node).map(issue => issue.path), path).toEqual(["props." + path]);
  }
  const good = { ...base, props: { ...base.props,
    plan_cards_look: { selected: "circle_left", crossed: "strike", crossed_colour: "text_muted", badge_colour: "success", plans_in: "one_by_one" },
    addon_look: { under_button: "Ships free", lines_look: "plain", skip_as: "button", after_buy: "lgs_01M99E0ZY56BKHT7B44JAP2DJN" },
    pay_look: { load_on_open: false } } };
  expect(validateCheckout(good)).toEqual([]);
  expect(projectCheckout(good).props.addon_look).toEqual(good.props.addon_look);
  expect(projectCheckout(good).props.plan_cards_look).toEqual(good.props.plan_cards_look);
  // Older add-ons that store only Steps on top keep projecting exactly that.
  expect(projectCheckout({ ...base, props: { ...base.props, addon_look: { steps_shown: "shown" } } }).props.addon_look).toEqual({ steps_shown: "shown" });
  // Clearing the last add-on setting (e.g. Skip as back to Text link) leaves an empty group: valid, projects to nothing.
  expect(validateCheckout({ ...base, props: { ...base.props, addon_look: {} } })).toEqual([]);
  expect(projectCheckout({ ...base, props: { ...base.props, addon_look: {} } }).props.addon_look).toBeUndefined();
});

// The visitor's plan list (l9/client/plans.ts), as r2-sell-b1-plan-cards-look.test.ts drives it.
class PlanElement extends MiniNode {
  onclick?: () => void;
  readonly styles = new Map<string, string>();
  override style: any = {
    setProperty: (name: string, value: string) => { this.styles.set(name, value); },
    removeProperty: (name: string) => { this.styles.delete(name); },
    getPropertyValue: (name: string) => this.styles.get(name) ?? "",
  };
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
}
type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };
const client = "../src/public/leadgen/dynamic/l9/client/";
const { renderPlans } = await vi.importActual<{
  renderPlans(host: PlanElement, settings: CheckoutProps, state: State, variant: string, format: (value: string) => string): void;
}>(client + "plans");
const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
afterEach(() => vi.unstubAllGlobals());
const walk: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, arm: "fixed", ticket: "fixture", applied: {}, price_lists: [],
  products: [{ key: "4_week", id: "lgpi_4", name: "4-Week", kind: "subscription", addon: false, interval: { unit: "week", count: 4 }, regular_cents: 2999 }],
};
function draw(projected: object) {
  const props = projected as CheckoutProps;
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PlanElement(tag);
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", new URL("https://example.invalid/walk"));
  initOfferPage("quote-r6-p13-" + Math.random());
  const host = new PlanElement("div");
  host.dataset.l9Look = "cards";
  renderPlans(host, { ...props, products: undefined, picked_first: undefined, most_popular: undefined }, { key: "walk", answer: walk, views: new Map() }, "A", text => text);
  return { host, sheet: document.getElementById("lg-l9-own-plan-style") };
}

it("draws the part's own Picked plan, Old price, colours and reveal for visitors, and nothing when absent", () => {
  const today = draw(projectCheckout(paywall).props);
  for (const attr of ["data-l9-own-selected", "data-l9-own-crossed", "data-l9-own-plans-in"]) expect(today.host.getAttribute(attr)).toBeNull();
  expect(today.host.styles.size).toBe(0);
  expect(today.sheet).toBeNull();
  const edited = { ...paywall, props: { ...paywall.props, plan_cards_look: {
    selected: "filled", crossed: "strike_colour", crossed_colour: "text_muted", badge_colour: "success", plans_in: "one_by_one" } } };
  const { host, sheet } = draw(projectCheckout(edited).props);
  expect(host.getAttribute("data-l9-own-selected")).toBe("filled");
  expect(host.getAttribute("data-l9-own-crossed")).toBe("strike_colour");
  expect(host.getAttribute("data-l9-own-plans-in")).toBe("one_by_one");
  expect(host.styles.get("--lg-dyn-checkout-crossed-colour")).toBe("var(--lg-dyn-role-text_muted)");
  expect(host.styles.get("--lg-dyn-checkout-badge")).toBe("var(--lg-dyn-role-success)");
  expect(sheet?.textContent).toContain('[data-l9-own-selected="filled"][data-l9-own-selected]');
  expect(sheet?.textContent).toContain("@keyframes l9-own-plan-in");
});
