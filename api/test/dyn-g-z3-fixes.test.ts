// Release review G, task Z3: MINOR-4 (link promotion code needs "Codes from
// the link"), MINOR-6 (Colour by position reaches the item's highlighted words
// and picked values) and MINOR-7 (the Studio canvas repaints after Highlight).
import { Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { vaultPut } from "../src/leadgen/dyn-vault";
import type { Env } from "../src/env";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// --- MINOR-4 ---------------------------------------------------------------------

describe("link promotion code follows Codes from the link (MINOR-4)", () => {
  const quote = "lgq_walk";
  const visitor = "lgv_00000000-0000-4000-8000-000000000000";
  const now = new Date("2026-12-08T12:00:00Z");
  const stripeBase = "https://stripe.example.test";
  let sqlite: SqliteDb;
  let bindings: Env;
  let stripeCalls: string[];

  function offerDoc(fromLink: boolean, promo: boolean): OfferDoc {
    return {
      name: "Walk " + fromLink + promo, provider: "stripe", mode: "test",
      products: [{ key: "four", name: "4-Week", kind: "subscription", addon: false, regular_cents: 2999,
        interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] }],
      price_lists: [{ key: "vip", name: "VIP", kind: "code", items: [{ product: "four", price_cents: 1000, provider_ref: "coupon_vip" }] }],
      codes: { from_link: fromLink, items: [{ code: "VIP", kind: "discount", list: "vip" }] },
      settings: { ...DEFAULT_OFFER_SETTINGS, ...(promo && { promo_from_link: true }) },
    };
  }

  async function seed(doc: OfferDoc) {
    const saved = await createProductOffer(bindings.DB, doc);
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: saved.id! }, "stripe_secret_key", "sk_test_fixture");
    return saved.id!;
  }

  async function resolve(offer: string, discount: string) {
    const result = await resolveCheckoutOffer(bindings, bindings.DB, {
      quote, source: { offer }, visitor, cf: { country: "US" }, codes: { discount },
    }, now);
    if (result.status !== 200) throw new Error("Expected an offer, received " + result.status);
    return result.body;
  }

  beforeEach(async () => {
    sqlite = createDb();
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "z3-fixture-signing-key", DYN_STRIPE_API_BASE: stripeBase } as Env;
    await bindings.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Walk', 'walk', '[]')")
      .bind(quote).run();
    stripeCalls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      stripeCalls.push(init.method + " " + url);
      const { pathname } = new URL(url);
      if (pathname === "/v1/promotion_codes") {
        return Response.json({ data: [{ id: "promo_1", code: "WALK40", active: true, expires_at: null, max_redemptions: null,
          times_redeemed: 0, customer: null, promotion: { type: "coupon", coupon: "coupon_walk40" }, metadata: {} }] });
      }
      if (pathname === "/v1/coupons/coupon_walk40") return Response.json({ id: "coupon_walk40", percent_off: 40, name: "Walk 40" });
      return Response.json({ error: { message: "unexpected" } }, { status: 404 });
    }));
  });
  afterEach(() => sqlite.close());

  it("never asks Stripe when the offer does not take codes from the link, even with the promotion setting on", async () => {
    const off = await seed(offerDoc(false, true));
    const body = await resolve(off, "WALK40");
    expect(stripeCalls).toEqual([]);
    expect(body.applied).toEqual({});
    expect(body.price_lists).toEqual([]);
  });

  it("looks the code up only when both settings are on", async () => {
    const promoOnly = await seed(offerDoc(true, false));
    expect((await resolve(promoOnly, "WALK40")).applied).toEqual({});
    expect(stripeCalls).toEqual([]);
    const both = await seed(offerDoc(true, true));
    const body = await resolve(both, "WALK40");
    expect(stripeCalls).toHaveLength(2);
    expect(body.applied).toEqual({ code: { code: "WALK40", kind: "discount", list: "link-promo" }, coupon_id: "coupon_walk40" });
  });

  it("explains both settings in one help line in the Codes card", async () => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l8]);
    const id = (await createProductOffer(bindings.DB, offerDoc(true, true))).id!;
    const res = await admin.request("/admin/leadgen/dyn/l8/offers/" + id, {}, bindings);
    expect(res.status).toBe(200);
    const document = miniDocument(await res.text());
    const card = document.querySelectorAll("section").find(el => el.querySelector("h2")?.textContent === "Codes")!;
    const help = card.querySelectorAll("p.form-help");
    expect(help).toHaveLength(1);
    const text = help[0]!.textContent;
    expect(text).toContain("Codes from the link");
    expect(text).toContain("Accept any promotion code from the link");
    expect(text).toContain("needs Codes from the link");
  });
});

// --- MINOR-6 ---------------------------------------------------------------------

type VisitorHooks = {
  decorateComponent(comp: object, el: MiniNode): void;
  screenEnter(index: number, section: object, root: MiniNode): void;
  screenLeave(index: number, section: object): void;
};
const { limitHooks } = await vi.importActual<{ limitHooks: VisitorHooks }>("../src/public/leadgen/dynamic/l3/client/limit");
const { renderInto } = await vi.importActual<{
  renderInto(target: MiniNode, raw: string, spans: object, resolver: (ref: string) => unknown): MiniNode;
}>("../src/public/leadgen/dynamic/l1/client/fill");

function item(i: number): LeadgenComponentNode {
  return {
    type: "TextBlock", question_id: `row_${i}`,
    props: { role: "body", text: `Blocker ${i} {{v:p}}%`, dyn: { highlight: { words: [`Blocker ${i}`] } } },
  };
}

function rankedPage(colour: boolean) {
  vi.useFakeTimers({ now: 0 });
  const children = [0, 1, 2].map(item);
  const node = {
    type: "Stack" as const, question_id: "rows",
    props: { gap: "m", dyn: { limit: { ranked: true as const, ...(colour && { colour_by_position: true as const }) } } },
    children,
  };
  // The real renderer's markup for a container of Body texts with highlighted words.
  const markup = renderSectionComponents([node], getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section>${markup}</section></body></html>`);
  const section = doc.querySelector("section")!;
  const list = section.querySelector('[data-question-id="rows"]')!;
  const items = children.map(child => list.querySelector(`[data-question-id="${child.question_id}"]`)!);
  Object.assign(section, { contains: (el: MiniNode) => el === section || section.all().includes(el) });
  for (const el of items) {
    Object.assign(el.style, {
      setProperty(key: string, value: string) { (el.style as Record<string, unknown>)[key] = value; },
      removeProperty(key: string) { delete (el.style as Record<string, unknown>)[key]; },
    });
  }
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("Node", { TEXT_NODE: 3 });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    display: el.hidden ? "none" : el.style.display ?? "block", getPropertyValue: () => "",
  }));
  const frames = new Map<number, (now: number) => void>();
  let next = 0;
  vi.stubGlobal("requestAnimationFrame", (draw: (now: number) => void) => { frames.set(++next, draw); return next; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  // L1 fills the picked percent the way it does on the visitor page: the text
  // node becomes a [data-lg-vtext] wrapper holding a [data-lg-var] value.
  (MiniNode.prototype as unknown as Record<string, unknown>).replaceChild ??= function (this: MiniNode, added: MiniNode, old: MiniNode) {
    const index = this.childNodes.indexOf(old);
    this.childNodes[index] = added;
    added.parentNode = this;
    old.parentNode = null;
    return old;
  };
  for (const el of items) {
    const text = el.childNodes.find(child => child.nodeType === 3 && child.textContent.includes("{{v:p}}"))!;
    renderInto(text, text.textContent, { p: { var: "ready:rank_position" } }, () => 38);
  }
  const comp = toPublicComponent(node);
  limitHooks.decorateComponent(comp, list);
  limitHooks.screenEnter(4, { section_index: 4, components: [comp] }, section);
  for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(0);
  vi.advanceTimersByTime(0);
  return { doc, items, leave: () => limitHooks.screenLeave(4, {}) };
}

// The installed limit style rules that paint text in the position colour.
function rankColourRules(doc: ReturnType<typeof miniDocument>) {
  const css = doc.getElementById("lg-l3-limit")?.textContent ?? "";
  return css.split("\n").filter(rule => /color:var\(--lg-rank-colour\)/.test(rule)).map(rule => ({
    selectors: rule.slice(0, rule.indexOf("{")).split(","),
    important: /color:var\(--lg-rank-colour\)\s*!important/.test(rule),
  }));
}

function paintedBy(doc: ReturnType<typeof miniDocument>, el: MiniNode): boolean {
  return rankColourRules(doc).some(rule => rule.important && rule.selectors.some(sel => doc.querySelectorAll(sel).includes(el)));
}

describe("Colour by position on text items (MINOR-6)", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    ensureDynamicRegistered();
  });

  it("paints each shown item's highlighted words and picked value in its position colour", () => {
    const page = rankedPage(true);
    const highlights = page.items.map(el => el.querySelector(".lg-text-hl")!);
    const values = page.items.map(el => el.querySelector("[data-lg-var]")!);
    expect(highlights.every(Boolean) && values.every(Boolean)).toBe(true);
    // The highlight carries the accent inline, so the position colour must win over it.
    expect(/color:/.test(highlights[0]!.getAttribute("style") ?? "")).toBe(true);
    expect(page.items.map(el => (el.style as Record<string, string>)["--lg-rank-colour"]))
      .toEqual(["var(--lg-error)", "var(--lg-accent)", "var(--lg-accent)"]);
    for (const el of [...highlights, ...values]) expect(paintedBy(page.doc, el)).toBe(true);
    // The plain copy around them keeps the item's own colour.
    for (const el of page.items) expect(paintedBy(page.doc, el)).toBe(false);
    page.leave();
  });

  it("leaves a ranked list without Colour by position untouched", () => {
    const page = rankedPage(false);
    for (const el of page.items) {
      expect(el.hasAttribute("data-lg-rank")).toBe(true);
      expect(paintedBy(page.doc, el.querySelector(".lg-text-hl")!)).toBe(false);
      expect(paintedBy(page.doc, el.querySelector("[data-lg-var]")!)).toBe(false);
    }
    page.leave();
  });
});
