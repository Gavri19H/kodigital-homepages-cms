// Walk-fit gaps G9 and G10 (Flow > Screens):
// G9 "Back goes to: Stay on this screen" hides the back button and keeps browser
//    Back on the screen (the walk-fit paywall after the email).
// G10 "Address name": entering the screen shows ?screen=<name> in the address.
// The visitor-side checks render the screens with the SAME renderer the visitor
// page uses, publish the settings through the Flow area, and run the BUILT packs.
import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { flowArea, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const ids = ["lgs_goal", "lgs_ready", "lgs_paywall"];
const stayPaywall: L12Settings = { v: 1, screens: [
  { section: "lgs_ready", address: "ready" },
  { section: "lgs_paywall", stay: true, address: "payment", report_name: "paywall" },
] };

describe("Flow screen settings: Stay on this screen and address names", () => {
  it("accepts them and names the pack that applies them on the visitor page", () => {
    expect(flowArea.validate(stayPaywall)).toEqual([]);
    const file = LG_DYN_PACKS["l12-nav"]?.file;
    expect(file).toMatch(/^l12-nav\.[a-f0-9]{8}\.js$/);
    expect(flowArea.project(stayPaywall)).toEqual({ ...stayPaywall, nav_pack: `/lg/runtime/dyn/${file}` });
    expect(flowArea.project({ v: 1, screens: [{ section: "a", stay: true }] }))
      .toEqual({ v: 1, screens: [{ section: "a", stay: true }], nav_pack: `/lg/runtime/dyn/${file}` });
  });

  it("leaves quotes without them unchanged (no extra pack)", () => {
    const plain: L12Settings = { v: 1, screens: [{ section: "a", back: "b", report_name: "x" }] };
    expect(flowArea.project(plain)).toEqual(plain);
    expect(flowArea.project({ v: 1, remember: { days: 30 } })).toEqual({ v: 1, remember: { days: 30 } });
  });

  const invalid: Array<[string, unknown, string, string]> = [
    ["Stay and a Back screen together", [{ section: "a", stay: true, back: "b" }], "screens[0].back",
      "Choose a screen for Back or Stay on this screen, not both."],
    ["Stay set to false", [{ section: "a", stay: false }], "screens[0].stay", "Set Stay on this screen to true, or leave this setting out."],
    ...["", "Payment", "-pay", "pay ment", "p".repeat(41), 7].map((address): [string, unknown, string, string] => [
      `address name ${JSON.stringify(address)}`, [{ section: "a", address }], "screens[0].address",
      "Enter an address name of 1 to 40 lowercase letters, numbers or dashes, starting with a letter or number."]),
  ];
  it.each(invalid)("rejects %s", (_name, screens, path, message) => {
    expect(flowArea.validate({ v: 1, screens })).toEqual([{ path, code: expect.any(String), message }]);
    expect(flowArea.project({ v: 1, screens })).toBeUndefined();
  });

  it("rejects the same address name on two screens", () => {
    expect(flowArea.validate({ v: 1, screens: [{ section: "a", address: "pay" }, { section: "b", address: "pay" }] }))
      .toEqual([{ path: "screens[1].address", code: "duplicate_address", message: "Give each screen a different address name." }]);
  });
});

describe("Flow tab: Stay on this screen and Address name", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const tabScreens = [{ public_id: "lgs_ready", name: "Ready" }, { public_id: "lgs_paywall", name: "Paywall" }];

  async function open(settings: L12Settings) {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
    const document = miniDocument(`<div data-quote-public-id="lgq_walk">${await tab.render({ db: {} as D1Database, quoteId: 41 })}</div>`);
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings, screens: tabScreens, activations: [], has_signing_key: true });
      }
      if (url === flowUrl) return Response.json({ settings: JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await settleRequests();
    __resetDynamicRegistryForTests();
    const panel = document.querySelector("section[data-l12-flow]")!;
    const save = async () => {
      panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
      await settleRequests();
      const put = fetch.mock.calls.filter(([, init]) => init?.method === "PUT").pop()!;
      return JSON.parse(String(put[1]!.body));
    };
    return { panel, save };
  }

  it("offers Stay on this screen in the Back picker and an address name per screen, and saves both", async () => {
    const { panel, save } = await open({ v: 1 });
    const [ready, paywall] = panel.querySelectorAll("[data-l12-screen]");
    const back = paywall!.querySelector('[name="back"]')!;
    expect(back.querySelectorAll("option").map(option => [option.value, option.textContent]))
      .toEqual([["", "Previous shown screen"], ["lgs_ready", "Ready"], [":stay", "Stay on this screen"]]);
    const address = paywall!.querySelector('[name="address"]')!;
    expect(address.getAttribute("aria-label")).toBe("Address name for Paywall");
    expect(address.closest("label")!.textContent.trim()).toBe("Address name");
    back.value = ":stay";
    address.value = " payment ";
    ready!.querySelector('[name="address"]')!.value = "ready";
    expect(await save()).toEqual({ v: 1, screens: [
      { section: "lgs_ready", address: "ready" },
      { section: "lgs_paywall", stay: true, address: "payment" },
    ] });
  });

  it("shows saved choices and keeps them on save", async () => {
    const { panel, save } = await open(stayPaywall);
    const paywall = panel.querySelector('[data-l12-screen="lgs_paywall"]')!;
    expect(paywall.querySelector('[name="back"]')!.value).toBe(":stay");
    expect(paywall.querySelector('[name="address"]')!.value).toBe("payment");
    expect(await save()).toEqual(stayPaywall);
  });
});

// ---- visitor page: built packs on real markup ----

type Hooks = {
  boot?: (engine: unknown) => void; back?: () => unknown; screenEnter?: (...args: unknown[]) => void;
};
const parts = [
  { type: "HeaderBar", question_id: "hb", props: { back: true, backLabel: "Back" } },
  { type: "BackButton", question_id: "bb", props: {} },
  { type: "QuestionHeadline", question_id: "h", props: { text: "Your plan" } },
];

function page(start: string) {
  const sections = ids.map((_id, i) =>
    `<section data-lg-index="${i}"${i ? " hidden" : ""}>${renderSectionComponents(parts as never, defaultFunnelDesign)}</section>`);
  const document = Object.assign(miniDocument(
    `<html><head></head><body><div data-lg-root>${sections.join("")}</div><script id="lg-config"></script></body></html>`), {
    readyState: "interactive", visibilityState: "visible", referrer: "", cookie: "",
  });
  // A browser's session history for this tab: the entries and the one on view.
  const entries: Array<{ state: unknown; href: string }> = [{ state: null, href: start }];
  let at = 0;
  const events = new EventTarget();
  const location = { get href() { return entries[at]!.href; }, get search() { return new URL(entries[at]!.href).search; },
    get origin() { return new URL(entries[at]!.href).origin; } };
  const history = {
    get state() { return entries[at]!.state; },
    pushState(state: unknown, _t: string, href?: string) {
      entries.splice(at + 1, entries.length, { state, href: new URL(href ?? location.href, location.href).href });
      at++;
    },
    replaceState(state: unknown, _t: string, href?: string) {
      entries[at] = { state, href: new URL(href ?? location.href, location.href).href };
    },
  };
  const browserBack = () => {
    at--;
    events.dispatchEvent(new Event("popstate"));
  };
  return { document, location, history, entries, events, browserBack, position: () => at };
}

function runPack(name: string, view: ReturnType<typeof page>, config: unknown, loadPack = vi.fn(async (_url: string) => undefined)) {
  const registered: Record<string, Hooks> = {};
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
      removeItem: (k: string) => { m.delete(k); }, get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null };
  };
  view.document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const window = {
    localStorage: memory(), sessionStorage: memory(), location: view.location, history: view.history,
    __LG_DYN__: { register: (lane: string, hooks: Hooks) => { registered[lane] = hooks; }, loadPack, c: () => undefined },
    addEventListener: view.events.addEventListener.bind(view.events), dispatchEvent: view.events.dispatchEvent.bind(view.events),
    crypto: { randomUUID: () => "test-visitor" },
  };
  runInNewContext(LG_DYN_PACKS[name]!.js, {
    ...window, window, document: view.document, Date, URL, URLSearchParams, CustomEvent, Event, console: { warn: () => undefined },
    setTimeout: () => 0, queueMicrotask, CSS: { escape: (v: string) => v },
  });
  return { registered, loadPack };
}

function engine(config: { sections: unknown[] }, start: number) {
  let current = start;
  return {
    config, answers: () => ({}), next: () => undefined, sectionEl: () => null,
    current: () => current, goTo: vi.fn((i: number) => { current = i; }), set(i: number) { current = i; },
  };
}

function quoteConfig(settings: L12Settings) {
  return {
    quote_id: "lgq_walk", funnel_variant_id: "lgn_1", section_order_hash: "h", content_version: 1,
    sections: ids.map(id => ({ section_public_id: id, components: parts })),
    dyn: { quote: { flow: flowArea.project(settings) } },
  };
}

describe("Stay on this screen on the visitor page (built l12 pack)", () => {
  it("answers Back on the Stay screen without moving and loads the screen pack", async () => {
    const view = page("https://quote.example/lg/walk");
    const config = quoteConfig(stayPaywall);
    const { registered, loadPack } = runPack("l12", view, config);
    const fake = engine(config, 2);
    registered.l12!.boot!(fake);
    expect(registered.l12!.back!()).toBe(true);
    await Promise.resolve();
    expect(fake.goTo).not.toHaveBeenCalled();
    expect(fake.current()).toBe(2);
    expect(loadPack.mock.calls).toEqual([[(config.dyn.quote.flow as { nav_pack: string }).nav_pack]]);
  });

  it("keeps Back and loads nothing extra for a quote without these settings", async () => {
    const view = page("https://quote.example/lg/walk");
    const config = quoteConfig({ v: 1, screens: [{ section: "lgs_paywall", report_name: "paywall" }] });
    const { registered, loadPack } = runPack("l12", view, config);
    registered.l12!.boot!(engine(config, 2));
    expect(registered.l12!.back!()).toBeUndefined();
    expect(loadPack).not.toHaveBeenCalled();
  });
});

describe("Stay on this screen and address names on the visitor page (built l12-nav pack)", () => {
  function boot(start: string, at: number, settings = stayPaywall) {
    const view = page(start);
    const config = quoteConfig(settings);
    const { registered } = runPack("l12-nav", view, config);
    const fake = engine(config, at);
    const hooks = registered["l12-nav"]!;
    hooks.boot!(fake);
    hooks.screenEnter!(fake.current());
    const root = view.document.documentElement;
    const hiddenBacks = () => {
      const css = view.document.getElementById("lg-l12-nav")?.textContent ?? "";
      const selector = css.endsWith("{display:none!important}") ? css.slice(0, css.indexOf("{")) : "";
      return selector ? view.document.querySelectorAll(selector) : [];
    };
    return { view, fake, hooks, root, hiddenBacks };
  }

  it("hides the rendered back buttons and shows the address name on the Stay screen", () => {
    const { view, root, hiddenBacks } = boot("https://quote.example/lg/walk?utm_source=fb", 2);
    expect(root.hasAttribute("data-l12-stay")).toBe(true);
    const backs = view.document.querySelectorAll("[data-lg-back]");
    expect(backs.length).toBe(6);
    expect(hiddenBacks()).toEqual(backs);
    expect(view.location.href).toBe("https://quote.example/lg/walk?utm_source=fb&screen=payment");
    // One added entry keeps browser Back on this page.
    expect(view.entries.map(entry => entry.href)).toEqual([
      "https://quote.example/lg/walk?utm_source=fb", "https://quote.example/lg/walk?utm_source=fb&screen=payment",
    ]);
  });

  it("keeps browser Back on the Stay screen every time it is pressed", () => {
    const { view, fake } = boot("https://quote.example/lg/walk", 2);
    for (let press = 0; press < 4; press++) {
      view.browserBack();
      expect(view.position()).toBe(1);
      expect(view.location.href).toBe("https://quote.example/lg/walk?screen=payment");
      expect(fake.current()).toBe(2);
    }
    expect(view.entries).toHaveLength(2);
  });

  it("writes the address name of other screens, removes it on a screen without one and shows the back buttons again", () => {
    const { view, fake, hooks, root, hiddenBacks } = boot("https://quote.example/lg/walk?screen=blue", 0);
    // A link's own "screen" parameter that is not an address name stays.
    expect(view.location.href).toBe("https://quote.example/lg/walk?screen=blue");
    expect(root.hasAttribute("data-l12-stay")).toBe(false);
    expect(hiddenBacks()).toEqual([]);
    fake.set(1);
    hooks.screenEnter!(fake.current());
    expect(view.location.href).toBe("https://quote.example/lg/walk?screen=ready");
    fake.set(0);
    hooks.screenEnter!(fake.current());
    expect(view.location.href).toBe("https://quote.example/lg/walk");
    expect(view.entries).toHaveLength(1);
  });

  it("only writes the address when no screen stays", () => {
    const { view, root } = boot("https://quote.example/lg/walk", 2, { v: 1, screens: [{ section: "lgs_paywall", address: "payment" }] });
    expect(root.hasAttribute("data-l12-stay")).toBe(false);
    expect(view.document.getElementById("lg-l12-nav")).toBeNull();
    expect(view.entries.map(entry => entry.href)).toEqual(["https://quote.example/lg/walk?screen=payment"]);
  });
});
