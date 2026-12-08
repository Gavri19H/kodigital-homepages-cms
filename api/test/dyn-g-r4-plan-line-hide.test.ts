// @vitest-environment node
// N-7b: the plan "Line under the name" can also hide while an exit price list or a discount code applies
// (live walk paywall: the 4-Week "Balanced commitment" chip is not drawn while the exit offer is active or a
// promo discount applies, scout/funnel/src/client/controller.ts:1749). Visitor side runs the real plan renderer;
// the Studio side drives the registered Checkout inspector on a saved section page and the section API.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { call, createDb, page } from "./helpers/x06-a2-sqlite";

const four: OfferProduct = {
  key: "four_week", id: "four", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999,
};
const exitList = { key: "exit_offer", id: "exit", kind: "extra" as const, name: "Exit", items: [{ product: four.key, price_cents: 1199 }] };
function answer(applied: OfferAnswer["applied"] = {}): OfferAnswer {
  return {
    offer: { id: "walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: [four], price_lists: [exitList],
    applied, arm: "fixed", ticket: "fixture",
  };
}
const chip = "Balanced commitment";

class PlanElement extends MiniNode {
  onclick?: () => void;
  onkeydown?: unknown;
  tabIndex?: number;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
}

describe("N-7b visitor: Hide the line while", () => {
  const client = "../src/public/leadgen/dynamic/l9/client/";
  let document: MiniDocument;
  let visit = 0;
  beforeEach(async () => {
    document = miniDocument("<html><head></head><body></body></html>");
    document.createElement = tag => new PlanElement(tag);
    vi.stubGlobal("document", document);
    vi.stubGlobal("location", new URL("https://example.invalid/walk"));
    const offer = await vi.importActual<{ initOfferPage(q: string): void }>(client + "offer");
    offer.initOfferPage("quote-r4-" + ++visit);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function draw(item: Record<string, unknown>, offerAnswer: OfferAnswer) {
    const { renderPlans } = await vi.importActual<{ renderPlans(...args: unknown[]): void }>(client + "plans");
    const host = new PlanElement("div");
    host.dataset.l9Look = "cards";
    const settings = {
      source: { offer: "walk" }, show: { plans: true, summary: false, payment: false, guarantee: false },
      mode: "buy", plans_look: "theme", price_shown: "per_day", items: { [four.key]: { note: chip, ...item } },
    };
    renderPlans(host, settings, { key: "walk", answer: offerAnswer, views: new Map() }, "A", (text: string) => text);
    return host.querySelector("[data-l9-note]")?.textContent ?? null;
  }

  it("shows the line, hides it while an exit price list applies, and keeps it for an unticked choice", async () => {
    expect(await draw({ note_hide: ["exit"] }, answer())).toBe(chip);
    const offer = await vi.importActual<{ applyExtraList(key: string): void }>(client + "offer");
    offer.applyExtraList(exitList.key);
    expect(await draw({ note_hide: ["exit"] }, answer())).toBeNull();
    expect(await draw({ note_hide: ["code"] }, answer())).toBe(chip);
    expect(await draw({}, answer())).toBe(chip);
  });

  it("hides the line while a discount code applies, not for a referral code", async () => {
    const discount = answer({ code: { code: "WALK20", kind: "discount" } });
    const referral = answer({ code: { code: "FRIEND", kind: "referral" } });
    expect(await draw({ note_hide: ["code"] }, discount)).toBeNull();
    expect(await draw({ note_hide: ["code"] }, referral)).toBe(chip);
    expect(await draw({ note_hide: ["exit"] }, discount)).toBe(chip);
  });
});

describe("N-7b Studio: Hide the line while (registered Checkout inspector)", () => {
  const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const sources = "/api/admin/leadgen/dyn/l8/checkout-sources";
  const catalogue = { auctions: [], offers: [{ id: offer, name: "Stripe", products: [{ key: "four", name: "Four weeks", addon: false }] }] };
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l1, l9]);
  });
  afterEach(__resetDynamicRegistryForTests);

  type Checkout = { type: string; question_id: string; props: Partial<CheckoutProps> };
  it("ticks a choice, saves note_hide through the section API, shows it ticked after reload and clears it", async () => {
    const db = createDb("0084");
    onTestFinished(() => db.close());
    const created = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Walk 38 paywall", headline_text: "Choose a plan", activity: "quote_funnel", vertical: "life",
      content_json: JSON.stringify({ components: [{ type: "Checkout", question_id: "plans", props: { source: { offer } } }] }),
    });
    expect(created.status).toBe(201);
    const id = String(created.json.public_id);
    const document = miniDocument(await page(db, "/admin/leadgen/sections/" + id + "/edit"));
    const node = JSON.parse(document.getElementById("lg-section-data")!.textContent).content.components[0] as Checkout;
    const group = dynInspectorGroups().find(entry => entry.key === "checkout")!;
    const root = document.querySelector('[data-studio-panel="content"] [data-dyn-group="checkout"]')!;
    const register = vi.fn<(key: string, impl: { populate(n: Checkout, r: MiniNode): void; collect(n: Checkout, r: MiniNode): void }) => void>();
    const fetch = vi.fn(async (url: string) => url === sources ? Response.json(catalogue) : Response.json({}, { status: 404 }));
    const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
    runInNewContext("(function () {\n" + group.script + "\n}());", {
      window: { __LG_STUDIO_DYN__: { group: register }, location }, location,
      URLSearchParams, document, state: {}, fetch, openMediaPicker: vi.fn(), mediaSrc: (k: string) => k, Event,
    });
    const impl = register.mock.calls[0]![1];
    let current = node;
    root.addEventListener("change", () => impl.collect(current, root));
    impl.populate(current, root);
    const box = (label: string) => {
      const el = root.querySelectorAll("label").find(l => l.textContent.trim() === label);
      return root.querySelector("#" + el!.getAttribute("for"))!;
    };
    await vi.waitFor(() => expect(root.querySelector('[data-l9-item="four"]')).toBeTruthy());
    const exit = box("An exit price list applies");
    exit.checked = true;
    exit.fire("change");
    expect(node.props.items?.four).toEqual({ note_hide: ["exit"] });
    const code = box("A discount code applies");
    code.checked = true;
    code.fire("change");
    expect(node.props.items?.four).toEqual({ note_hide: ["exit", "code"] });

    const content = { components: [node] };
    expect(validateSectionContent(content).ok).toBe(true);
    expect((await call(db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: JSON.stringify(content) })).status).toBe(200);
    const stored = ((await call(db, "GET", "/api/admin/leadgen/sections/" + id)).json.content_json as { components: Checkout[] }).components[0]!;
    expect(projectCheckout(stored).props.items).toEqual({ four: { note_hide: ["exit", "code"] } });

    current = stored;
    impl.populate(stored, root);
    expect(box("An exit price list applies").checked).toBe(true);
    const again = box("A discount code applies");
    again.checked = false;
    again.fire("change");
    const reset = box("An exit price list applies");
    reset.checked = false;
    reset.fire("change");
    expect(stored.props.items).toBeUndefined();
  });

  it("refuses a typed or repeated choice", () => {
    const base = { type: "Checkout", question_id: "plans", props: { source: { offer } } };
    for (const note_hide of [["promo"], ["exit", "exit"], [], "exit"]) {
      const issues = validateCheckout({ ...base, props: { ...base.props, items: { four: { note_hide } } } } as never);
      expect(issues.map(issue => issue.path), JSON.stringify(note_hide)).toContain("props.items.four.note_hide");
    }
  });
});
