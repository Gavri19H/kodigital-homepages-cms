import { withPriceReads } from "./helpers/checkout-page";
import { miniWindow } from "./helpers/mini-dom";
import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  built = await buildDynamicRuntime();
});
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => { vi.useFakeTimers({ now: 0, toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); });

const sale = { id: "t1", start: "paywall", seconds: 2 };
const whileRunning = { when: "dyn:l1:timer_t1_ended", op: "eq", value: false };
const copy = "Discount reserved for {{v:s1}}";
const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const checkout = { type: "Checkout", question_id: "plans", props: {
  source: { offer: offerId }, price_shown: "total", timed_list: { list: "discount", timer: "t1" },
  show: { plans: true, payment: false, summary: false, guarantee: false },
} };

function text(id: string, label = copy, refs = ["t1"], conditional?: object): DynamicComponentNode {
  const spans = Object.fromEntries(refs.map((ref, i) => ["s" + (i + 1), { var: "timer:" + ref, format: "mmss" }]));
  return { type: "TextBlock", question_id: id, props: { role: "heading", text: label, dyn: { vars: { spans } } },
    ...(conditional && { conditional }) };
}

// The real packs read and write dataset on the server markup and on newly drawn plan cards.
class PageElement extends MiniNode {
  get dataset() {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    return new Proxy<Record<string, string>>({}, {
      get: (_, key: string) => this.getAttribute(attr(key)) ?? undefined,
      set: (_, key: string, value: string) => { this.setAttribute(attr(key), value); return true; },
    });
  }
}

async function visit(parts: DynamicComponentNode[][], timers = [sale], shown = [0], offerReady = Promise.resolve()) {
  const sections = parts.map((nodes, i) => ({
    section_public_id: i ? "screen" + i : "paywall", components: nodes.map(node => toPublicComponent(node)),
  }));
  const html = parts.map((nodes, i) => `<section data-lg-section data-lg-index="${i}"${shown.includes(i) ? "" : " hidden"}>` +
    nodes.map(node => renderComponent(node, defaultFunnelDesign)).join("") + "</section>").join("");
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root">' + html + "</main></body></html>");
  document.readyState = "loading";
  for (const el of document.root.all()) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  const hosts = document.querySelectorAll("[data-lg-section]");
  const events = new EventTarget();
  const warn = vi.fn();
  onTestFinished(() => { expect(warn.mock.calls).toEqual([]); });
  const offer = {
      offer: { id: offerId, name: "Plans", provider: "stripe", mode: "test" }, arm: "only_one", applied: {}, ticket: "ticket",
      currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
      products: [{ id: "plan", key: "weekly", name: "Weekly", kind: "subscription", regular_cents: 2400,
        interval: { unit: "week", count: 1 } }],
      price_lists: [{ id: "list", key: "discount", name: "Discount", kind: "extra",
        items: [{ product: "weekly", price_cents: 1800 }] }],
  };
  const fetch = async (url: string) => {
    expect(url).toBe("/lg/dyn/l8/offer");
    await offerReady;
    return Response.json(offer);
  };
  const sandbox = createContext({ ...miniWindow(),
    document, fetch: withPriceReads(fetch, offer), Date, setInterval, clearInterval, setTimeout, clearTimeout, CustomEvent, crypto, URLSearchParams,
    location: new URL("https://fixture.invalid/lg/walk"), CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: PageElement, HTMLElement: PageElement, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events), console: { warn },
  });
  sandbox.window = sandbox;
  const runtime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const pack of ["l1", "l1-calc", "l9-payment", "l9"]) runInContext(built.packs[pack]!.js, sandbox);
  let current = shown[0]!;
  runtime.c("boot", { config: { quote_id: "walk", sections, dyn: { quote: { variables: { timers } } } },
    current: () => current, sectionEl: (i: number) => hosts[i], answers: () => ({}) });
  await new Promise<void>(resolve => setImmediate(resolve));
  return {
    document, runtime,
    line: (id: string) => document.querySelector(`[data-question-id="${id}"]`)!,
    visible(id: string) {
      const css = ["[hidden]{display:none}", ...document.querySelectorAll("head style").map(el => el.textContent)].join("\n");
      return visiblePage(css, document.body!.innerHTML).visible.some(({ el }) =>
        (el.attrs.get("data-question-id") ?? el.attrs.get("data-lg-dyn-id")) === id);
    },
    show(...indices: number[]) {
      current = indices[0]!;
      hosts.forEach((host, i) => {
        const shown = indices.includes(i);
        if (shown === host.hidden) (host as MiniNode & { lgShow(shown: boolean): void }).lgShow(shown);
        host.hidden = !shown;
      });
    },
    restart: () => events.dispatchEvent(new CustomEvent("button_tapped", { detail: { action: "price_list" } })),
  };
}

it.each([false, true])("clears the audited TextBlock at zero (operator Show-when = %s)", async ruled => {
  const page = await visit([[checkout, text("reserved", copy, ["t1"], ruled ? whileRunning : undefined)]]);
  const line = page.line("reserved");
  const price = () => page.document.querySelector("[data-l9-price]")?.textContent;
  expect(line.querySelector('[data-lg-var="timer:t1"]')?.textContent).toBe("00:02");
  expect(line.closest("[data-lg-dyn]")).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(line.textContent).toBe("Discount reserved for 00:01");
  expect(page.visible("reserved")).toBe(true);
  expect(price()).toBe("$18.00");
  vi.advanceTimersByTime(1000);
  expect(page.runtime.c("ruleValue", "dyn:l1:timer_t1_ended")).toBe(true);
  expect(price()).toBe("$24.00");
  if (ruled) expect(line.hidden).toBe(true);
  expect(page.visible("reserved"), line.textContent).toBe(false);
});

it("follows each picked timer across a same-screen page and a price-list restart", async () => {
  const page = await visit([
    [checkout, text("reserved"), text("ruled", copy, ["t1"], whileRunning),
      text("other_rule", copy, ["t1"], { ...whileRunning, when: "dyn:l1:timer_t2_ended" })],
    [text("sibling", "Your price lasts {{v:s1}}"), text("both", "{{v:s1}} / {{v:s2}}", ["t1", "t2"]),
      text("other", "{{v:s1}}", ["t2"]), text("literal", "Office opens at 00:00")],
    [text("elsewhere")],
  ], [{ ...sale, start: "@price_list" }, { id: "t2", start: "paywall", seconds: 3 }], [0, 1]);
  page.restart();
  vi.advanceTimersByTime(2000);
  expect(page.visible("sibling")).toBe(false);
  expect(page.visible("both")).toBe(false);
  expect(page.visible("other")).toBe(true);
  expect(page.visible("literal")).toBe(true);
  page.show(2);
  expect(page.visible("elsewhere")).toBe(true);
  vi.advanceTimersByTime(1000);
  page.show(0, 1);
  expect(page.visible("reserved")).toBe(false);
  page.restart();
  expect(page.line("sibling").textContent).toBe("Your price lasts 00:02");
  expect(page.visible("sibling")).toBe(true);
  expect(page.visible("ruled")).toBe(true);
  expect(page.visible("other_rule")).toBe(false);
  expect(page.visible("both")).toBe(false);
  expect(page.visible("other")).toBe(false);
});

it("keeps Checkout visible when only its hidden Studio preview contains the expired timer", async () => {
  let releaseOffer!: () => void;
  const pending = new Promise<void>(resolve => { releaseOffer = resolve; });
  const plans = { ...checkout, props: { ...checkout.props, items: { retired_plan: { note: copy } },
    dyn: { vars: { spans: { s1: { var: "timer:t1", format: "mmss" } } } } } };
  const page = await visit([[plans, text("reserved")]], [sale], [0], pending);
  expect(page.document.querySelector("[data-l9-preview] [data-lg-var]")?.textContent).toBe("00:02");
  vi.advanceTimersByTime(2000);
  expect(page.visible("reserved")).toBe(false);
  releaseOffer();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(page.document.querySelector("[data-l9-price]")?.textContent).toBe("$24.00");
  expect(page.visible("plans")).toBe(true);
});

it("keeps a timer line visible at zero on a funnel without Checkout", async () => {
  const page = await visit([[text("outside")]]);
  vi.advanceTimersByTime(2000);
  expect(page.line("outside").textContent).toBe("Discount reserved for 00:00");
  expect(page.visible("outside")).toBe(true);
});

it("preserves the drawn checkout without quote timers", async () => {
  const page = await visit([[checkout, text("literal", "Office opens at 00:00", [])]], []);
  const before = page.document.documentElement.innerHTML;
  page.restart();
  vi.advanceTimersByTime(3000);
  expect(page.document.documentElement.innerHTML).toBe(before);
  expect(page.visible("literal")).toBe(true);
});
