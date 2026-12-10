// T12 walk-fit gaps W1 (a heading above each plan card) and W5 (pop-up panel colour),
// driven through the server model and the BUILT Checkout packs on real Checkout markup.
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { projectCheckout, renderCheckoutSkeleton, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectPopups, validatePopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynComponents, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const offer = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
const answer: OfferAnswer = {
  offer: { id: "offer-a", name: "Walk", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [
    { key: "trial", id: "p-trial", name: "1-Week trial", addon: false, kind: "subscription", regular_cents: 499,
      interval: { unit: "week", count: 1 } },
    { key: "four", id: "p-four", name: "4-Week plan", addon: false, kind: "subscription", regular_cents: 999,
      interval: { unit: "week", count: 4 } },
  ],
  applied: {}, price_lists: [], arm: "fixed", ticket: "t12",
};
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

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

// One plans-only Checkout screen, run through the shipped l9 packs.
async function visitPlans(props: Record<string, unknown>) {
  vi.resetModules();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.createElement = tag => new VisitorElement(tag);
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as unknown as {
    c(name: string, ...args: unknown[]): unknown; emit(): void;
  }, [DYN_READY_GLOBAL]: {} });
  const requests: ((r: Response) => void)[] = [];
  const storage = new Map<string, string>();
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
    plans_look: "list", price_shown: "total", ...props,
  } };
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  registerDynamicLanes([l9]);
  const packs = dynComponents().find(c => c.type === "Checkout")!.packs.filter(p => p.startsWith("l9"));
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
  runtime.c("boot", { config: { sections: [{ components: [comp] }], quote_id: "t12-" + Math.random(), variant_label: "A" },
    sectionEl: () => section, current: () => 0, answers: () => ({}), next: () => {}, goTo: () => {} });
  runtime.c("screenEnter", 0);
  requests[0]!(Response.json(answer));
  await flush();
  return { doc, host, group: host.querySelector("[role=radiogroup],[role=tablist]")! };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("T12 W1 heading above a plan card", () => {
  it("validates and publishes a plan's heading, and leaves items without one unchanged", () => {
    const items = { trial: { heading: "Feel better in a week", name: "1-WEEK TRIAL" }, four: { name: "4-WEEK PLAN" } };
    const node = { type: "Checkout", question_id: "pay", props: { source: offer, items } };
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node).props.items).toEqual({ trial: { name: "1-WEEK TRIAL", heading: "Feel better in a week" },
      four: { name: "4-WEEK PLAN" } });
    expect(JSON.stringify(projectCheckout({ ...node, props: { source: offer, items: { four: { name: "4-WEEK PLAN" } } } }).props.items))
      .toBe('{"four":{"name":"4-WEEK PLAN"}}');
    expect(validateCheckout({ ...node, props: { source: offer, items: { trial: { heading: "x".repeat(201) } } } }))
      .toMatchObject([{ path: "props.items.trial.heading" }]);
  });

  it("draws the heading right above its own card in the shipped Checkout pack, and nothing for plans without one", async () => {
    const { group } = await visitPlans({ items: { trial: { heading: "Feel better in a week" } } });
    const children = group.children;
    expect(children.map(el => el.getAttribute("data-l9-heading") !== null ? "heading:" + el.textContent : el.getAttribute("data-l9-plan")))
      .toEqual(["heading:Feel better in a week", "trial", "four"]);
  });

  it("keeps the plan list identical for a Checkout without headings", async () => {
    const { host } = await visitPlans({});
    expect(host.querySelectorAll("[data-l9-heading]")).toHaveLength(0);
    expect(host.querySelector("[role=radiogroup]")!.children.map(el => el.getAttribute("data-l9-plan"))).toEqual(["trial", "four"]);
  });

  it("puts the picked plan's heading at the top of its panel with the Tabs look", async () => {
    const { host } = await visitPlans({ plans_look: "tabs", picked_first: "four",
      items: { trial: { heading: "Feel better in a week" }, four: { heading: "Get visible results in 4 weeks" } } });
    expect(host.querySelector("[role=tablist]")!.querySelectorAll("[data-l9-heading]")).toHaveLength(0);
    const panel = host.querySelector(".l9-panel")!;
    expect(panel.children[0]!.getAttribute("data-l9-heading")).toBe("");
    expect(panel.children[0]!.textContent).toBe("Get visible results in 4 weeks");
    expect(panel.querySelectorAll("[data-l9-heading]")).toHaveLength(1);
  });

  it("styles the heading from theme roles as a full-width line in the shipped layout pack", async () => {
    const { doc } = await visitPlans({ items: { trial: { heading: "Feel better in a week" } } });
    const css = doc.head!.textContent;
    const rule = css.match(/\[data-l9-heading\]\{([^}]*)\}/)?.[1];
    expect(rule).toContain("flex:0 0 100%");
    expect(rule).toContain("color:var(--lg-role-text_primary,var(--lg-dyn-role-text_primary))"); // R4F MINOR-1: the theme's Text role
    expect(rule).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it("shows the heading in the Studio preview only when one is set", () => {
    const node = (items: Record<string, unknown>) => ({ type: "Checkout", question_id: "pay", props: {
      source: offer, products: ["trial"], items, show: { plans: true, summary: false, payment: false, guarantee: false } } });
    expect(renderCheckoutSkeleton(node({ trial: { heading: "Feel better in a week" } })))
      .toContain("<span><small>Feel better in a week</small><b>trial</b>");
    expect(renderCheckoutSkeleton(node({}))).toContain("<span><b>trial</b>");
  });
});

describe("T12 W5 pop-up panel colour on a rule", () => {
  const rule: PopupRule = { id: "pay", popup: "sheet_section", trigger: { kind: "manual" }, where: [], once: false };

  it("accepts the four paired theme colours and publishes them; a rule without one keeps its bytes", () => {
    for (const panel of ["page_background", "text_primary", "button_primary_bg", "button_primary_text"]) {
      expect(validatePopups({ rules: [{ ...rule, panel }] })).toEqual([]);
      expect(projectPopups({ rules: [{ ...rule, panel }] }).rules[0]).toEqual({ ...rule, panel });
    }
    expect(JSON.stringify(projectPopups({ rules: [rule] }))).toBe(JSON.stringify({ rules: [rule] }));
  });

  it("refuses a colour that is not offered", () => {
    expect(validatePopups({ rules: [{ ...rule, panel: "accent" }] })).toMatchObject([{ path: "rules[0].panel", code: "invalid_panel" }]);
    expect(validatePopups({ rules: [{ ...rule, panel: "#ffffff" }] })).toMatchObject([{ path: "rules[0].panel", code: "invalid_panel" }]);
  });
});
