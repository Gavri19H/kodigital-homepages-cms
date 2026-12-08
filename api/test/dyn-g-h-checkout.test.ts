// @vitest-environment node
// Gap fix H: row 15 (plan sub-label visibility), row 17 field ("Came back from payment
// without paying") and row 21 (ready:checkout_coupon_id).
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { checkoutReadyVariables, checkoutRuleFields } from "../src/public/leadgen/dynamic/l9/rules";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const four: OfferProduct = { key: "four", id: "lgpi_four", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999 };
const twelve: OfferProduct = { key: "twelve", id: "lgpi_twelve", name: "12-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 12 }, regular_cents: 7999 };
const answer: OfferAnswer = {
  offer: { id: offer, name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: [four, twelve], price_lists: [],
  applied: {}, arm: "fixed", ticket: "fixture",
};

function checkout(props: Record<string, unknown>) {
  return { type: "Checkout", question_id: "plans", props: { source: { offer }, ...props } };
}

describe("row 15: when the line under the name shows", () => {
  const when = { versions: ["twelve_default"], other_than: "twelve" };

  it("saves and projects the operator's choice", () => {
    const node = checkout({ items: { four: { note: "Balanced commitment", note_when: when } } });
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node).props.items).toEqual({ four: { note: "Balanced commitment", note_when: when } });
  });

  it.each([
    [{}, "props.items.four.note_when"],
    [{ versions: [] }, "props.items.four.note_when.versions"],
    [{ versions: ["A", "A"] }, "props.items.four.note_when.versions"],
    [{ other_than: "Not a key" }, "props.items.four.note_when.other_than"],
    [{ other_than: "twelve", typed: true }, "props.items.four.note_when.typed"],
  ])("refuses %j", (value, path) => {
    const issues = validateCheckout(checkout({ items: { four: { note: "x", note_when: value } } }));
    expect(issues.map(entry => entry.path)).toContain(path);
  });

  class PlanElement extends MiniNode {
    onclick?: () => void;
    tabIndex?: number;
    readonly dataset = new Proxy<Record<string, string>>({}, {
      set: (values, key: string, value: string) => {
        values[key] = value;
        this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
        return true;
      },
    });
  }
  type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };

  async function plans(item: Record<string, unknown> = { note: "Balanced commitment", note_when: when }) {
    vi.resetModules();
    const document = miniDocument("<html><head></head><body></body></html>");
    document.createElement = tag => new PlanElement(tag);
    vi.stubGlobal("document", document);
    vi.stubGlobal("location", new URL("https://example.invalid/walk"));
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => undefined });
    const client = "../src/public/leadgen/dynamic/l9/client/";
    const { renderPlans } = await vi.importActual<{
      renderPlans(host: PlanElement, settings: Partial<CheckoutProps>, state: State, variant: string, format: (value: string) => string): void;
    }>(client + "plans");
    const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
    initOfferPage("lgq_walk");
    const props = projectCheckout(checkout({ show: { plans: true }, picked_first: "four",
      items: { four: item } })).props;
    const state: State = { key: offer, answer, views: new Map() };
    return (variant: string) => {
      const host = new PlanElement("div");
      host.dataset.l9Look = "cards";
      renderPlans(host, props, state, variant, text => text);
      return {
        note: () => host.querySelector('[data-l9-plan="four"] [data-l9-note]')?.textContent ?? null,
        tap: (key: string) => (host.querySelector('[data-l9-plan="' + key + '"]') as PlanElement).onclick!(),
      };
    };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("shows in a listed version and, elsewhere, only after the visitor picks a plan other than the chosen one", async () => {
    const render = await plans();
    expect(render("twelve_default").note()).toBe("Balanced commitment");
    let view = render("control");
    expect(view.note()).toBeNull();
    view.tap("twelve");
    view = render("control");
    expect(view.note()).toBeNull();
    view.tap("four");
    expect(render("control").note()).toBe("Balanced commitment");
    // It stays once shown, like the live chip.
    render("control").tap("twelve");
    expect(render("control").note()).toBe("Balanced commitment");
  });

  it("keeps a line without a choice always visible", async () => {
    const render = await plans({ note: "Always" });
    expect(render("control").note()).toBe("Always");
  });
});

const memoryPack = buildSync({
  entryPoints: [fileURLToPath(new URL("../src/public/leadgen/dynamic/l9/client/pack-memory.ts", import.meta.url))],
  bundle: true, format: "iife", target: "es2019", write: false,
}).outputFiles[0]!.text;

describe("row 17: Came back from payment without paying", () => {
  const field = "dyn:l9:back_from_payment";
  type Hooks = { boot(engine: unknown): void; screenEnter(index: number): void; ruleValue(id: string): unknown };

  function storage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); },
      removeItem: (key: string) => { data.delete(key); } };
  }

  function tab(pending?: Record<string, unknown>, paid = false) {
    let hooks!: Hooks;
    const page = { __LG_DYN__: { register: (_name: string, registered: Hooks) => { hooks = registered; } },
      addEventListener: () => undefined };
    const sessionStorage = storage(pending ? { lg_dyn_l9_pending: JSON.stringify(pending) } : {});
    const localStorage = storage(paid ? { "lg_dyn_l9_paid:lgq_walk": "1" } : {});
    runInNewContext(memoryPack, { window: page, sessionStorage, localStorage, document: { addEventListener: () => undefined } });
    const engine: Record<string, unknown> = { config: { quote_id: "lgq_walk", sections: [] } };
    hooks.boot(engine);
    return { hooks, sessionStorage, engine: engine as { l9PurchaseMemory: { markPaid(): void } } };
  }

  it("is offered to show-when and pop-up conditions for a quote with a Checkout", async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => ({ 1: 1 }) }) }) } as unknown as D1Database;
    const fields = await checkoutRuleFields.fields({ db, quoteId: 1 });
    expect(fields.find(entry => entry.internal_field === field)).toMatchObject({
      label: "Came back from payment without paying", choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
    });
  });

  it("is No until a payment form was shown and the visitor went back without paying", () => {
    const { hooks, sessionStorage } = tab();
    expect(hooks.ruleValue(field)).toBe("no");
    hooks.screenEnter(3);
    sessionStorage.setItem("lg_dyn_l9_pending", JSON.stringify({ quote: "lgq_walk", sectionIndex: 3, mode: "buy" }));
    hooks.screenEnter(4);
    expect(hooks.ruleValue(field)).toBe("no");
    hooks.screenEnter(2);
    expect(hooks.ruleValue(field)).toBe("yes");
    expect(hooks.ruleValue("dyn:l9:has_purchased")).toBeUndefined();
  });

  it("is Yes after returning from a payment page without a purchase and No once paid", () => {
    const { hooks, engine } = tab({ quote: "lgq_walk", sectionIndex: 3, mode: "buy" });
    expect(hooks.ruleValue(field)).toBe("yes");
    engine.l9PurchaseMemory.markPaid();
    expect(hooks.ruleValue(field)).toBe("no");
    expect(tab({ quote: "lgq_walk", sectionIndex: 3, mode: "buy" }, true).hooks.ruleValue(field)).toBe("no");
  });

  it("ignores add-on payments and other quotes", () => {
    expect(tab({ quote: "lgq_walk", sectionIndex: 3, mode: "one_tap" }).hooks.ruleValue(field)).toBe("no");
    expect(tab({ quote: "lgq_other", sectionIndex: 3, mode: "buy" }).hooks.ruleValue(field)).toBe("no");
  });
});

describe("row 21: Coupon id (payment provider)", () => {
  it("is a pickable Checkout variable", () => {
    expect(checkoutReadyVariables).toContainEqual(expect.objectContaining({
      id: "ready:checkout_coupon_id", label: "Coupon id (payment provider)", valueType: "text", group: "Checkout",
    }));
  });

  let ready: Record<string, unknown>;
  beforeEach(() => {
    ready = {};
    vi.stubGlobal("window", { [DYN_READY_GLOBAL]: ready, dispatchEvent: () => true });
    vi.stubGlobal("CustomEvent", class { constructor(readonly type: string, readonly init: unknown) {} });
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["the offer applied a provider coupon", { coupon_id: "coupon_walk40", code: { code: "WALK40", kind: "discount" as const } }, "coupon_walk40"],
    ["no coupon applies", {}, undefined],
  ])("publishes the value when %s", async (_name, applied, expected) => {
    type Guards = {
      boot(engine: unknown, services: unknown): void;
      observe(host: unknown, index: number, active: () => boolean, isAddon: boolean, view: unknown, buyKey: string,
        extra: undefined, render: () => void): boolean;
    };
    const { createCheckoutGuards } = await vi.importActual<{ createCheckoutGuards(runtime: unknown): Guards }>(
      "../src/public/leadgen/dynamic/l9/client/guards");
    const { productPrice } = await vi.importActual<{ productPrice: unknown }>("../src/public/leadgen/dynamic/l9/client/price");
    const guards = createCheckoutGuards({ actions: {}, emit: () => undefined });
    const engine = { config: { quote_id: "lgq_walk", sections: [] }, current: () => 1, sectionEl: () => null };
    const services = { state: { subscribers: new Set() }, price: productPrice, apply: () => undefined, once: () => undefined,
      mount: () => undefined, record: () => undefined, props: () => ({}), pageEnd: () => undefined };
    guards.boot(engine, services);
    guards.observe(new MiniNode("div"), 1, () => true, false, { answer: { ...answer, applied }, product: four }, "four", undefined,
      () => undefined);
    expect(ready["ready:checkout_coupon_id"]).toBe(expected);
    expect(ready["ready:plan_key"]).toBe("four");
  });
});

describe("row 15: Studio controls", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l1, l9]);
  });
  afterEach(__resetDynamicRegistryForTests);

  const catalogue = { auctions: [], offers: [{ id: offer, name: "Walk", products: [
    { key: "four", name: "4-Week", addon: false }, { key: "twelve", name: "12-Week", addon: false },
  ] }] };

  function labelled(root: MiniNode, name: string): MiniNode {
    const label = root.querySelectorAll("label").find(el => el.textContent.trim() === name);
    const field = label && root.querySelector("#" + label.getAttribute("for"));
    if (!field) throw new Error("Missing control " + name);
    return field;
  }

  function studio() {
    const group = dynInspectorGroups().find(entry => entry.key === "checkout")!;
    const document = miniDocument('<body><div data-dyn-group="checkout">' + group.html() + "</div></body>");
    const root = document.querySelector('[data-dyn-group="checkout"]')!;
    const register = vi.fn();
    runInNewContext("(function () {\n" + group.script + "\n}());", {
      window: { __LG_STUDIO_DYN__: { group: register }, location: new URL("https://studio.example/x") },
      location: new URL("https://studio.example/x"), URLSearchParams, document, state: {},
      fetch: async () => Response.json(catalogue), openMediaPicker: vi.fn(), mediaSrc: vi.fn(), Event,
    });
    const impl = register.mock.calls[0]![1] as { populate(node: unknown, root: MiniNode): void; collect(node: unknown, root: MiniNode): void };
    return { root, populate: (node: unknown) => impl.populate(node, root), collect: (node: unknown) => impl.collect(node, root) };
  }

  it("picks versions and the other plan, saves them on the item and clears them when nothing is chosen", async () => {
    const ui = studio();
    const node = checkout({ items: { four: { note: "Balanced commitment", note_when: { versions: ["twelve_default"] } } } }) as
      { props: { items?: Record<string, Record<string, unknown>> } };
    ui.populate(node);
    await vi.waitFor(() => expect(ui.root.querySelector('[data-l9-item="four"]')).toBeTruthy());
    const item = ui.root.querySelector('[data-l9-item="four"]')!;
    const version = labelled(item, "In version twelve_default");
    expect(version.checked).toBe(true);
    const other = labelled(item, "After the visitor picks a plan other than");
    expect(other.querySelectorAll("option").map(o => o.textContent)).toEqual(["Not used", "4-Week", "12-Week"]);
    other.value = "twelve";
    ui.collect(node);
    expect(node.props.items!.four).toEqual({ note: "Balanced commitment", note_when: { versions: ["twelve_default"], other_than: "twelve" } });
    expect(validateCheckout(node as never)).toEqual([]);
    version.checked = false;
    ui.collect(node);
    expect(node.props.items!.four!.note_when).toEqual({ other_than: "twelve" });
    other.value = "";
    ui.collect(node);
    expect(node.props.items!.four).toEqual({ note: "Balanced commitment" });
  });
});
