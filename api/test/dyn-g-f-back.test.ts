import { describe, expect, it } from "vitest";
import { createBack, screenPlan } from "../src/public/leadgen/dynamic/l12/client/back";

const sections = ["s16", "s17", "s18", "s19", "s36", "s37", "s38", "s40"].map(id => ({ section_public_id: id }));
const index = (id: string) => sections.findIndex(section => section.section_public_id === id);

// A stand-in for the engine's goTo: it refuses hidden screens, like the real engine.
function engine(start: string, hidden: string[] = []) {
  let current = index(start);
  const visits: number[] = [];
  return {
    current: () => current,
    goTo(i: number) {
      if (i === current || hidden.includes(sections[i]!.section_public_id)) return;
      visits.push(i);
      current = i;
    },
    at: () => sections[current]!.section_public_id,
    visits,
    set(id: string) { current = index(id); },
  };
}

function setup(flow: Parameters<typeof screenPlan>[1], start: string, options: { hidden?: string[]; busy?: boolean; purchased?: boolean } = {}) {
  const fake = engine(start, options.hidden);
  const tasks: Array<() => void> = [];
  const plan = screenPlan(sections, flow);
  const nav = createBack({
    engine: fake, back: plan.back, busy: () => options.busy === true, purchased: () => options.purchased === true,
    defer: task => { tasks.push(task); },
  });
  const press = () => {
    const handled = nav.back();
    tasks.splice(0).forEach(task => task());
    return handled;
  };
  return { fake, plan, press, nav, tasks };
}

describe("Flow > Screens > Back goes to", () => {
  it("maps saved screen ids to page positions and ignores screens that are not on this page", () => {
    const plan = screenPlan(sections, { screens: [
      { section: "s38", back: "s37", report_name: "paywall" },
      { section: "s19", back: "s18" },
      { section: "gone", back: "s16", report_name: "x" },
      { section: "s40", back: "gone", report_name: "get_app" },
    ] });
    expect([...plan.back]).toEqual([[index("s38"), index("s37")], [index("s19"), index("s18")]]);
    expect([...plan.names]).toEqual([[index("s38"), "paywall"], [index("s40"), "get_app"]]);
  });

  it("leaves Back to the engine when no screen has a Back choice", () => {
    const { press, fake } = setup({ screens: [{ section: "s38", report_name: "paywall" }] }, "s38");
    expect(press()).toBeUndefined();
    expect(fake.at()).toBe("s38");
  });

  it("goes to the picked screen and then keeps the screen order for later Backs", () => {
    const { press, fake } = setup({ screens: [{ section: "s38", back: "s37" }] }, "s38");
    expect(press()).toBe(true);
    expect(fake.at()).toBe("s37");
    // The engine's own list now holds s38 on top; the pack answers instead.
    expect(press()).toBe(true);
    expect(fake.at()).toBe("s36");
  });

  it("uses the engine's list on a screen without a choice until the first jump", () => {
    const { press, fake } = setup({ screens: [{ section: "s38", back: "s37" }] }, "s36");
    expect(press()).toBeUndefined();
    expect(fake.at()).toBe("s36");
  });

  it("falls back to the nearest earlier shown screen when the picked screen is hidden", () => {
    const { press, fake } = setup({ screens: [{ section: "s19", back: "s18" }] }, "s19", { hidden: ["s18"] });
    expect(press()).toBe(true);
    expect(fake.at()).toBe("s17");
  });

  it("does nothing while another part owns the Back press", () => {
    const { press, fake } = setup({ screens: [{ section: "s38", back: "s37" }] }, "s38", { busy: true });
    expect(press()).toBeUndefined();
    expect(fake.at()).toBe("s38");
  });

  it("does not move when another part moved the visitor during the same Back press", () => {
    const { nav, tasks, fake } = setup({ screens: [{ section: "s38", back: "s37" }] }, "s38");
    expect(nav.back()).toBe(true);
    fake.set("s40");
    tasks.splice(0).forEach(task => task());
    expect(fake.at()).toBe("s40");
    expect(fake.visits).toEqual([]);
  });

  it("after a purchase moves only to an operator's own Back choice", () => {
    const flow = { screens: [{ section: "s38", back: "s37" }, { section: "s40", back: "s36" }] };
    const { press, fake } = setup(flow, "s38", { purchased: true });
    press();
    expect(fake.at()).toBe("s37");
    // s37 has no choice: after a purchase the checkout guard keeps the visitor there.
    press();
    expect(fake.at()).toBe("s37");
    fake.set("s40");
    press();
    expect(fake.at()).toBe("s36");
  });
});

describe("the built l12 pack", () => {
  it("answers Back from the operator's choice and fills Screen name for reports for the screen on view", async () => {
    const { build } = await import("esbuild");
    const { runInNewContext } = await import("node:vm");
    const result = await build({
      entryPoints: ["src/public/leadgen/dynamic/l12/client/pack.ts"], define: { __LG_DYN__: "true" },
      bundle: true, format: "iife", platform: "browser", target: "es2019", write: false, logLevel: "silent",
    });
    const config = {
      quote_id: "lgq_walk", funnel_variant_id: "lgn_walk", section_order_hash: "h", content_version: 1,
      sections: sections.map(section => ({ ...section, components: [] })),
      dyn: { quote: { flow: { v: 1, screens: [{ section: "s38", back: "s37", report_name: "paywall" }] } } },
    };
    let hooks: Record<string, (...args: unknown[]) => unknown> = {};
    const fake = engine("s38");
    const listeners: Record<string, Array<(event: unknown) => void>> = {};
    const storage = () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {}, length: 0, key: () => null });
    const window: Record<string, unknown> = {
      location: { search: "", origin: "https://walk.example", href: "https://walk.example/lg" },
      history: { state: null, replaceState: () => {} },
      crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000000" },
      localStorage: storage(), sessionStorage: storage(),
      addEventListener: (name: string, fn: (event: unknown) => void) => { (listeners[name] ??= []).push(fn); },
      dispatchEvent: () => true,
      __LG_DYN__: { register: (_lane: string, h: typeof hooks) => { hooks = h; }, c: () => undefined },
    };
    const document = {
      getElementById: (id: string) => id === "lg-config" ? { textContent: JSON.stringify(config) } : null,
      querySelector: () => null, cookie: "", referrer: "", addEventListener: () => {},
    };
    const tasks: Array<() => void> = [];
    runInNewContext(result.outputFiles[0]!.text, {
      window, document, CustomEvent: class { constructor(public type: string, public init?: unknown) {} },
      URL, URLSearchParams, setTimeout, queueMicrotask: (task: () => void) => { tasks.push(task); }, console,
    });
    hooks.boot!({ config, ...fake, answers: () => ({}), next: () => {}, sectionEl: () => null });
    const ready = window.__LG_DYN_READY__ as Record<string, unknown>;
    expect(ready["ready:screen_report_name"]).toBe("paywall");
    expect(hooks.back!()).toBe(true);
    tasks.splice(0).forEach(task => task());
    expect(fake.at()).toBe("s37");
    expect(ready["ready:screen_report_name"]).toBeUndefined();
  });
});
