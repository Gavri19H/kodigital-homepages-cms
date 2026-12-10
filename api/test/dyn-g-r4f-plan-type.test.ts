// R4F P11: "plan picked" and "checkout opened" carry the plan's type ("4_week"), as the live
// funnel sends plan.type (scout/funnel src/client/controller.ts:2959) and as the payment side
// already names it (l10/server/intent.ts checkoutPlanType: the operator's plan type label, else
// "1_week_trial" for a one-week plan that renews into another, else "<count>_<unit>"; one-time
// and add-on products keep their kind). Driven: real L8 resolver on a seeded offer, then the
// BUILT l9 packs on real Checkout markup with that resolver answer.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynComponents, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const quote = "lgq_walk";
const visitor = "lgv_00000000-0000-4000-8000-000000000000";
const now = new Date("2026-12-07T12:00:00Z");
let sqlite: SqliteDb;
let bindings: Env;

beforeEach(async () => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "r4f-plan-type-signing-key" };
  await bindings.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
    .bind(quote, "Walk quote", "walk", "[]").run();
});

afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const subscription = (key: string, count: number, extra: Record<string, unknown> = {}) => ({
  key, name: key + " plan", kind: "subscription" as const, addon: false, regular_cents: 1000 + count,
  interval: { unit: "week" as const, count }, provider_ref: "price_" + key, labels: [], ...extra,
});

async function publicAnswer(provider: OfferDoc["provider"], products: OfferDoc["products"]): Promise<OfferAnswer> {
  const offer = await createProductOffer(bindings.DB, {
    name: "Walk", provider, mode: "live", products, price_lists: [],
    codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
  } satisfies OfferDoc);
  const result = await resolveCheckoutOffer(bindings, bindings.DB, {
    quote, source: { offer: offer.id! }, visitor, cf: { country: "US", regionCode: "NY" },
  }, now);
  if (result.status !== 200) throw new Error("no offer: " + result.status + " " + result.error);
  return JSON.parse(JSON.stringify(result.body)) as OfferAnswer;
}

describe("R4F P11: the public offer carries each plan's type", () => {
  it("names plans as the payment side does: weeks, a renewing one-week trial, the operator's label, add-on", async () => {
    const stripe = await publicAnswer("stripe", [
      subscription("four", 4),
      subscription("trial", 1, { renews_into: "four" }),
      subscription("twelve", 12, { renews_into: "four" }),
      { key: "guide", name: "Guide", kind: "one_time", addon: true, regular_cents: 500,
        interval: { unit: "once", count: 1 }, provider_ref: "price_guide", labels: [] },
    ]);
    expect(stripe.products.map(p => [p.key, (p as { plan_type?: string }).plan_type]))
      .toEqual([["four", "4_week"], ["trial", "1_week_trial"], ["twelve", "12_week"], ["guide", "addon"]]);
    const paypro = await publicAnswer("paypro", [subscription("club", 4, { plan_type_label: "membership" })]);
    expect(paypro.products.map(p => (p as { plan_type?: string }).plan_type)).toEqual(["membership"]);
  });
});

class VisitorElement extends MiniNode {
  onclick?: () => void;
  onkeydown?: () => void;
  tabIndex?: number;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (data, key: string, value: string) => {
      data[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return !!this.closest("body"); }
}

// One Checkout screen run through the BUILT l9 packs; returns the emitted moments.
async function visitCheckout(answer: OfferAnswer, show: Record<string, boolean>) {
  vi.resetModules();
  __resetDynamicRegistryForTests();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.createElement = tag => new VisitorElement(tag);
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as unknown as {
    c(name: string, ...args: unknown[]): unknown; emit(name: string, facts: Record<string, unknown>): void;
  }, [DYN_READY_GLOBAL]: {} });
  const requests: ((r: Response) => void)[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  const fetch = () => new Promise<Response>(respond => { requests.push(respond); });
  vi.stubGlobal("fetch", fetch);
  const section = new VisitorElement("section");
  doc.getElementById("lg-funnel-root")!.appendChild(section);
  section.dataset.lgSection = "";
  section.dataset.lgIndex = "0";
  const host = new VisitorElement("div");
  host.dataset.lgDyn = "Checkout";
  host.dataset.lgDynId = "checkout_0";
  section.appendChild(host);
  const comp = { type: "Checkout", dyn_id: "checkout_0", props: {
    source: { offer: answer.offer.id }, mode: "buy", show: { plans: true, payment: false, summary: false, guarantee: false, ...show },
    plans_look: "list", price_shown: "total",
  } };
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  registerDynamicLanes([l9]);
  const packs = dynComponents().find(c => c.type === "Checkout")!.packs.filter(p => p.startsWith("l9"));
  const storage = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
  };
  for (const pack of packs) {
    runInNewContext(LG_DYN_PACKS[pack]!.js, { window: page, document: doc, getComputedStyle: () => ({ getPropertyValue: () => "" }),
      fetch, sessionStorage, location: new URL("https://example.invalid/"), URLSearchParams, crypto, CustomEvent, setTimeout, clearTimeout });
  }
  const runtime = page.__LG_DYN__;
  const emitted: [string, Record<string, unknown>][] = [];
  runtime.emit = (name, facts) => { emitted.push([name, facts]); };
  runtime.c("boot", { config: { sections: [{ components: [comp] }], quote_id: "r4f-" + Math.random(), variant_label: "A" },
    sectionEl: () => section, current: () => 0, answers: () => ({}), next: () => {}, goTo: () => {} });
  runtime.c("screenEnter", 0);
  requests[0]!(Response.json({ ...answer, arm: "fixed", ticket: "r4f" }));
  await new Promise<void>(resolve => setImmediate(resolve));
  return { host, emitted };
}

const typesOf = (emitted: [string, Record<string, unknown>][], moment: string) =>
  emitted.filter(([name]) => name === moment).map(([, facts]) => facts.plan_type);

describe("R4F P11: plan picked and checkout opened send the plan's type (built l9 packs)", () => {
  it("sends the picked plan's type on plan picked, never the product kind", async () => {
    const answer = await publicAnswer("stripe", [subscription("trial", 1, { renews_into: "four" }), subscription("four", 4)]);
    const { host, emitted } = await visitCheckout(answer, {});
    const four = host.querySelectorAll("[data-l9-plan]").find(el => el.getAttribute("data-l9-plan") === "four") as VisitorElement;
    four.onclick!();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(typesOf(emitted, "plan_picked")).toEqual(["4_week"]);
  });

  it("sends the shown plan's type on checkout opened", async () => {
    const answer = await publicAnswer("stripe", [subscription("trial", 1, { renews_into: "four" }), subscription("four", 4)]);
    const { emitted } = await visitCheckout(answer, { plans: false, payment: true });
    expect(typesOf(emitted, "checkout_opened")).toEqual(["1_week_trial"]);
  });
});
