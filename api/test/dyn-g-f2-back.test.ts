import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBack, OPENED_WITH_BACK, screenPlan } from "../src/public/leadgen/dynamic/l12/client/back";
import { visibleSectionIndexes, type LgConditionGroup } from "../src/public/leadgen/runtime/dependencies";
import type { LgConditional, LgSectionConfig } from "../src/public/leadgen/runtime/state";

// Live funnel: S18 shows going forward only with a date; S37 results is never reached
// going forward; Back from S19 opens S18 and Back from S38 opens S37.
const openedWithBack: LgConditional = { when: OPENED_WITH_BACK, op: "eq", value: "yes" };
const onlyWithDate: LgConditionGroup = {
  match: "any", conditions: [{ when: "date_mode", op: "eq", value: "date" }, openedWithBack],
};
function section(id: string, conditional?: LgConditional | LgConditionGroup): LgSectionConfig {
  return {
    section_public_id: id,
    components: [{ type: "TextBlock", question_id: id + "_text", ...(conditional && { conditional }) }],
  } as unknown as LgSectionConfig;
}
const sections = [
  section("s17"), section("s18", onlyWithDate), section("s19"), section("s36"), section("s37", openedWithBack), section("s38"),
];
const at = (id: string) => sections.findIndex(entry => entry.section_public_id === id);
const answers = { date_mode: "none" };

let ruleValue: (id: string) => unknown = () => undefined;
const scope = globalThis as unknown as { __LG_DYN__?: unknown; window?: unknown };
beforeAll(() => {
  // The real rule evaluator asks the dynamic runtime for dyn: fields (dependencies.ts conditionMet).
  scope.__LG_DYN__ = true;
  scope.window = { __LG_DYN__: { c: (_hook: string, id: string) => ruleValue(id) } };
});
afterAll(() => {
  delete scope.__LG_DYN__;
  delete scope.window;
});

// The engine's goTo (engine.ts:843-849) refuses a screen its rules hide, and Next
// (engine.ts advance) asks beforeNext, then goes to the next shown screen.
function engine(start: string, hooks: { beforeNext?: () => void; leave?: (index: number) => void } = {}) {
  let current = at(start);
  const visible = () => visibleSectionIndexes(sections, answers);
  return {
    current: () => current,
    goTo(i: number) {
      if (i === current || !visible().includes(i)) return;
      hooks.leave?.(current);
      current = i;
    },
    next() {
      hooks.beforeNext?.();
      const target = visible().find(i => i > current);
      if (target === undefined) return;
      hooks.leave?.(current);
      current = target;
    },
    visible: () => visible().map(i => sections[i]!.section_public_id),
    on: () => sections[current]!.section_public_id,
  };
}

function setup(start: string, options: { flow?: Parameters<typeof screenPlan>[1]; byBack?: boolean; busy?: boolean } = {}) {
  const tasks: Array<() => void> = [];
  const hooks: { beforeNext?: () => void; leave?: (index: number) => void } = {};
  const fake = engine(start, hooks);
  const nav = createBack({
    engine: fake, back: screenPlan(sections, options.flow ?? {}).back, busy: () => options.busy === true,
    purchased: () => false, defer: task => { tasks.push(task); }, byBack: options.byBack ?? true,
  });
  hooks.beforeNext = nav.next;
  hooks.leave = nav.leave;
  ruleValue = id => id === OPENED_WITH_BACK ? (nav.opened() ? "yes" : "no") : undefined;
  const settle = () => tasks.splice(0).forEach(task => task());
  const press = () => {
    const handled = nav.back();
    settle();
    return handled;
  };
  return { fake, nav, press, settle };
}

describe('Rule field "Opened with Back"', () => {
  it("makes a screen hidden going forward the Back target, and Next skips it again", () => {
    const { fake, press, nav } = setup("s17");
    expect(nav.opened()).toBe(false);
    fake.next();
    expect(fake.on()).toBe("s19");
    expect(fake.visible()).not.toContain("s18");
    expect(press()).toBe(true);
    expect(fake.on()).toBe("s18");
    expect(nav.opened()).toBe(true);
    // While the visitor is on S18, its own rules keep it shown.
    expect(fake.visible()).toContain("s18");
    expect(press()).toBe(true);
    expect(fake.on()).toBe("s17");
    expect(nav.opened()).toBe(true);
    fake.next();
    expect(fake.on()).toBe("s19");
    expect(nav.opened()).toBe(false);
  });

  it("opens the live results screen S37 from S38 by the screen order or by a Back goes to choice", () => {
    for (const flow of [{}, { screens: [{ section: "s38", back: "s37" }] }]) {
      const { fake, press } = setup("s36", { flow });
      fake.next();
      expect(fake.on()).toBe("s38");
      press();
      expect(fake.on()).toBe("s37");
      press();
      expect(fake.on()).toBe("s36");
      fake.next();
      expect(fake.on()).toBe("s38");
    }
  });

  it("is No for a screen reached forward and leaves Back to the engine when no rule uses it", () => {
    const { fake, press, nav } = setup("s19", { byBack: false });
    expect(press()).toBeUndefined();
    expect(fake.on()).toBe("s19");
    expect(nav.opened()).toBe(false);
  });

  it("stays Yes when Next is refused and turns No when the visitor leaves another way", () => {
    const { fake, press, nav, settle } = setup("s19");
    press();
    expect(fake.on()).toBe("s18");
    // Another part refused Next: the visitor is still on the screen opened by Back.
    nav.next();
    expect(nav.opened()).toBe(false);
    settle();
    expect(nav.opened()).toBe(true);
    nav.leave(at("s18"));
    expect(nav.opened()).toBe(false);
  });

  it("does not claim the Back press while a pop-up owns it", () => {
    const { fake, press } = setup("s19", { busy: true });
    expect(press()).toBeUndefined();
    expect(fake.on()).toBe("s19");
  });
});

describe("the built l12 pack with a rule that uses Opened with Back", () => {
  type Hooks = Record<string, ((...args: unknown[]) => unknown) | undefined>;
  async function load(config: Record<string, unknown>, assignment?: Record<string, unknown>) {
    const { build } = await import("esbuild");
    const result = await build({
      entryPoints: ["src/public/leadgen/dynamic/l12/client/pack.ts"], define: { __LG_DYN__: "true" },
      bundle: true, format: "iife", platform: "browser", target: "es2019", write: false, logLevel: "silent",
    });
    let hooks: Hooks = {};
    const storage = () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {}, length: 0, key: () => null });
    const window: Record<string, unknown> = {
      location: { search: "", origin: "https://walk.example", href: "https://walk.example/lg" },
      history: { state: null, replaceState: () => {} },
      crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000000" },
      localStorage: storage(), sessionStorage: storage(),
      addEventListener: () => {}, dispatchEvent: () => true,
      __LG_DYN__: { register: (_lane: string, registered: Hooks) => { hooks = registered; }, c: () => undefined },
      ...(assignment && { __LG_ASSIGNMENT__: assignment }),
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
    return { hooks: () => hooks, tasks, ready: () => window.__LG_DYN_READY__ as Record<string, unknown> };
  }
  const page = { quote_id: "lgq_walk", funnel_variant_id: "lgn_a", variant_label: "A", section_order_hash: "h", content_version: 1 };

  it("answers Back with the hidden S37 and reports the field to the engine's rules", async () => {
    const config = { ...page, sections, dyn: { quote: { flow: { v: 1 } } } };
    const pack = await load(config);
    const fake = engine("s38");
    pack.hooks().boot!({ config, ...fake, answers: () => answers, next: () => {}, sectionEl: () => null });
    const hooks = pack.hooks();
    ruleValue = id => hooks.ruleValue!(id);
    expect(hooks.ruleValue!(OPENED_WITH_BACK)).toBe("no");
    expect(hooks.ruleValue!("dyn:l9:has_purchased")).toBeUndefined();
    expect(hooks.back!()).toBe(true);
    pack.tasks.splice(0).forEach(task => task());
    expect(fake.on()).toBe("s37");
    expect(hooks.ruleValue!(OPENED_WITH_BACK)).toBe("yes");
    expect(hooks.beforeNext!(at("s37"))).toBeUndefined();
    expect(hooks.ruleValue!(OPENED_WITH_BACK)).toBe("no");
  });

  it("adds no Back or rule hooks for a quote whose rules do not use the field", async () => {
    const config = { ...page, sections: [section("s1"), section("s2")], dyn: { quote: { flow: { v: 1 } } } };
    const pack = await load(config);
    pack.hooks().boot?.({ config, ...engine("s38"), answers: () => answers, next: () => {}, sectionEl: () => null });
    expect(Object.keys(pack.hooks()).sort()).toEqual([]);
  });

  it.each<[string, Record<string, unknown> | undefined, unknown, string]>([
    ["the page's version name", undefined, [{ variant: "lgn_a", name: "control" }], "control"],
    ["the assigned version's name", { funnel_variant_id: "lgn_b", variant_label: "B" },
      [{ variant: "lgn_a", name: "control" }, { variant: "lgn_b", name: "twelve_default" }], "twelve_default"],
    ["the version label without a name", { funnel_variant_id: "lgn_b", variant_label: "B" },
      [{ variant: "lgn_a", name: "control" }], "B"],
    ["the version label without Flow names", undefined, undefined, "A"],
  ])("fills A/B version name for reports with %s", async (_name, assignment, names, expected) => {
    const flow = names ? { v: 1, ab_names: names } : { v: 1 };
    const pack = await load({ ...page, sections: [section("s1")], dyn: { quote: { flow } } }, assignment);
    expect(pack.ready()["ready:ab_report_name"]).toBe(expected);
  });
});
