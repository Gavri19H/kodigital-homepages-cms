// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import "../src/admin/leadgen/inspector/widgets/checkout";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { SNAPSHOT_DIR } from "./helpers/sell-snapshot";
import { MiniNode, miniDocument, type MiniNode as Node } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

// B1 (Plan cards style): the walk and walk-fit paywall plan pickers (snapshot "Walk 38 paywall", "WF 13 paywall")
// open as Plan cards. Price look, Size, Columns on desktop, Most popular ribbon and Tapping a plan now write
// props.plan_cards_look.* (K9a-02/07/08/10/11). Untouched = no write; one edit = one path; the visitor plans show it.
type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
const file = SNAPSHOT_DIR + "/leadgen_sections.json";
const rows: { section_name: string; content_json: string | null }[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
const flat = (nodes: Part[]): Part[] => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);
const pickers = rows.filter(row => ["Walk 38 paywall", "WF 13 paywall"].includes(row.section_name))
  .flatMap(row => flat(JSON.parse(row.content_json ?? "{}").components ?? []).filter(part => part.type === "Checkout"));
const entry = "part-plan-cards";

interface Inspector { select(part: object): void; collect<T>(part: T): { record: T; changed: boolean }; changes(): { control: string; path: string }[] }
function panel() {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-addon-offer", entry, "part-checkout"] });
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
const press = (field: Node, label: string) =>
  field.querySelectorAll("button[data-insp-option]").find(button => button.getAttribute("data-insp-option") === label)!.click();
const edits = [
  { control: "style/price-look", label: "Big digits, small cents", key: "price_look", stored: "big_digits_small_cents", attr: ["price-look", "big_digits_small_cents"] },
  { control: "style/size", label: "Large", key: "size", stored: "large", attr: ["plan-size", "large"] },
  { control: "style/columns-on-desktop", label: "Side by side", key: "columns_desktop", stored: "side_side" },
  { control: "animation/most-popular-ribbon", label: "Gentle pulse", key: "most_popular_ribbon", stored: "gentle_pulse", attr: ["most-popular-ribbon", "gentle_pulse"] },
  { control: "action/tapping-a-plan", label: "Picks it and opens the checkout", key: "tap_action", stored: "picks_opens_checkout" },
] as const;
const id = (control: string) => entry + "/" + control;

it.skipIf(!pickers.length)("opens the walk and walk-fit plan pickers as Plan cards, showing today's look and writing nothing untouched", () => {
  expect(pickers).toHaveLength(3);
  for (const part of pickers) {
    expect(entryForNode(part)).toBe(entry);
    expect(part.props.plan_cards_look).toBeUndefined();
    const { client, document } = panel();
    client.select(part);
    for (const [control, shown] of [["style/price-look", "Plain"], ["style/size", "Regular"], ["style/columns-on-desktop", "One under another"],
      ["animation/most-popular-ribbon", "Still"], ["action/tapping-a-plan", "Picks it"]]) {
      const pressed = document.querySelector(`[data-insp-control="${id(control!)}"]`)!.querySelector('[data-insp-option][aria-pressed="true"]');
      expect(pressed?.getAttribute("data-insp-option"), control).toBe(shown);
    }
    const untouched = client.collect(part);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(part));
  }
});

it.skipIf(!pickers.length).each(edits.map(edit => [edit.control, edit] as const))("%s: one edit writes exactly its stored field", (_name, edit) => {
  const part = pickers[0]!;
  const before = JSON.stringify(part);
  const { client, document } = panel();
  client.select(part);
  press(document.querySelector(`[data-insp-control="${id(edit.control)}"]`)!, edit.label);
  expect(client.changes().map(change => [change.control, change.path])).toEqual([[id(edit.control), "props.plan_cards_look." + edit.key]]);
  const { changed, record } = client.collect(part);
  expect(changed).toBe(true);
  expect((record as Part).props.plan_cards_look).toEqual({ [edit.key]: edit.stored });
  const back = structuredClone(record) as Part;
  delete back.props.plan_cards_look;
  expect(JSON.stringify(back)).toBe(before);
  expect(validateCheckout(record)).toEqual([]);
  expect(projectCheckout(record).props.plan_cards_look).toEqual({ [edit.key]: edit.stored });
});

// The visitor's plan list (l9/client/plans.ts) for the stored and the edited record, as dyn-l9-plans drives it.
class PlanElement extends MiniNode {
  onclick?: () => void;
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
  initOfferPage("quote-r2-" + Math.random());
  const host = new PlanElement("div");
  host.dataset.l9Look = "cards";
  renderPlans(host, { ...props, products: undefined, picked_first: undefined, most_popular: undefined }, { key: "walk", answer: walk, views: new Map() }, "A", text => text);
  return host;
}

it.skipIf(!pickers.length).each(edits.filter(edit => "attr" in edit).map(edit => [edit.control, edit] as const))(
  "%s: the visitor's plans show the edit, and nothing when untouched", (_name, edit) => {
    const part = pickers[0]!;
    const { client, document } = panel();
    client.select(part);
    press(document.querySelector(`[data-insp-control="${id(edit.control)}"]`)!, edit.label);
    const { record } = client.collect(part);
    const [attr, value] = (edit as { attr: readonly [string, string] }).attr;
    expect(draw(projectCheckout(part).props).getAttribute("data-l9-" + attr)).toBeNull();
    expect(draw(projectCheckout(record).props).getAttribute("data-l9-" + attr)).toBe(value);
  });
