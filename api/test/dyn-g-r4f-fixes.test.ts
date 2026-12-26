// R4F (review 5 fix round): the "another theme for returning visitors" rule is removed from
// this release, the plan heading takes the theme's Text colour, and the Studio shows
// "Text colour on the card" only for a Solid card.
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynComponents, dynQuoteAreas, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// Captured once at load: the l9 drive below resets the registry for its own lanes.
ensureDynamicRegistered();
const registeredAreas = dynQuoteAreas().map(area => area.area);
const registeredAdminPaths = dynAdminRoutes().map(({ path }) => path);
const cardColourGroup = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "card_colour")!;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("R4F: the returning-visitor theme rule is not in this release", () => {
  it("registers no look area, no look routes, no l1-look pack and no Themes rule card", () => {
    expect(registeredAreas).toContain("variables");
    expect(registeredAreas).not.toContain("look");
    expect(registeredAdminPaths).toContain("l1/variables");
    // The removed rule's routes were the "look" area's own (l1/look…). The full-editor saved looks and funnel looks
    // (r6-m02/part-looks and others) are a different feature with their own lanes.
    expect(registeredAdminPaths.filter(path => /(^|\/)look(\/|$)/.test(path))).toEqual([]);
    // Order 112 (RQ-P04-33): l5-look plays a movement stored in a look, and loads only where one is stored. It is no part of the removed rule.
    expect(Object.keys(LG_DYN_PACKS).filter(key => /look/.test(key))).toEqual(["l5-look"]);
    const html = renderThemesTabPanel(true);
    expect(html).not.toContain("Use this other theme when");
    expect(html).not.toContain("data-lg-look");
    expect(html).not.toContain("Returning visitor");
  });
});

const answer: OfferAnswer = {
  offer: { id: "offer-a", name: "Walk", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [
    { key: "trial", id: "p-trial", name: "1-Week trial", addon: false, kind: "subscription", regular_cents: 499,
      interval: { unit: "week", count: 1 } },
  ],
  applied: {}, price_lists: [], arm: "fixed", ticket: "r4f",
};

class VisitorElement extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (data, key: string, value: string) => {
      data[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return !!this.closest("body"); }
}

// One plans-only Checkout screen with a plan heading, run through the BUILT l9 packs.
async function checkoutCss(): Promise<string> {
  vi.resetModules();
  __resetDynamicRegistryForTests();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.createElement = tag => new VisitorElement(tag);
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as unknown as {
    c(name: string, ...args: unknown[]): unknown; emit(): void;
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
    source: { offer: answer.offer.id }, mode: "buy", show: { plans: true, payment: false, summary: false, guarantee: false },
    plans_look: "list", price_shown: "total", items: { trial: { heading: "Feel better in a week" } },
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
  runtime.emit = () => {};
  runtime.c("boot", { config: { sections: [{ components: [comp] }], quote_id: "r4f-" + Math.random(), variant_label: "A" },
    sectionEl: () => section, current: () => 0, answers: () => ({}), next: () => {}, goTo: () => {} });
  runtime.c("screenEnter", 0);
  requests[0]!(Response.json(answer));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(host.querySelectorAll("[data-l9-heading]")).toHaveLength(1);
  return doc.head!.textContent;
}

describe("R4F MINOR-1: the plan heading takes the theme's Text colour", () => {
  it("colours the heading with the Text role, never the muted text role, in the shipped pack", async () => {
    const rule = (await checkoutCss()).match(/\[data-l9-heading\]\{([^}]*)\}/)?.[1];
    expect(rule).toContain("color:var(--lg-role-text_primary,var(--lg-dyn-role-text_primary))");
    expect(rule).not.toContain("text_muted");
    expect(rule).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});

describe("R4F MINOR-5: 'Text colour on the card' shows only for a Solid card", () => {
  it("hides the text colour pick on Light tint and shows it on Solid, on open and on every change", () => {
    const group = cardColourGroup;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script)).toBe(true);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const field = (id: string) => root.querySelector("#lg-l3-card_colour" + id)!;
    const textRow = () => field("_text").parentNode!;
    expect(root.querySelector('label[for="lg-l3-card_colour_text"]')!.textContent).toBe("Text colour on the card");
    const tint = { type: "CardPanel", props: { dyn: { card_colour: { colour: "success" } } } };
    handlers!.populate(tint, root);
    expect(textRow().hidden).toBe(true);
    const solid = { type: "CardPanel", props: { dyn: { card_colour: { colour: "text_primary", strength: "solid", text: "page_background" } } } };
    handlers!.populate(solid, root);
    expect(textRow().hidden).toBe(false);
    expect(field("_text").value).toBe("page_background");
    field("_strength").value = "";
    handlers!.collect(solid, root);
    expect(textRow().hidden).toBe(true);
    expect(solid.props.dyn).toEqual({ card_colour: { colour: "text_primary" } });
    field("_strength").value = "solid";
    handlers!.collect(solid, root);
    expect(textRow().hidden).toBe(false);
    const fresh = { type: "CardPanel", props: {} };
    handlers!.populate(fresh, root);
    expect(textRow().hidden).toBe(true);
  });
});
