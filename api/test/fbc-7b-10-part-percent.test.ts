import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { POPUP_ENDED_EVENT, projectPopups, validatePopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { conditionMet } from "../src/public/leadgen/runtime/dependencies";

const loader = "walk-plan";
const other = "next-screen";
const trigger = { kind: "part_percent", part: "Plan_loader-1", percent: 40 } as const;
const rule: PopupRule = { id: "ask", popup: "activity-question", trigger, where: [loader], once: false };

// The existing offer-rule and trigger fixtures from dyn-l7-model.test.ts.
const offer: PopupRule = {
  id: "offer-rule", popup: "lgs_Offer", trigger: { kind: "manual" }, where: ["lgs_Paywall"], once: false,
};

describe("part reaches N % in the pop-up rule list", () => {
  it.each([
    { part: "x", percent: 1 }, { part: trigger.part, percent: 40 }, { part: "Z".repeat(64), percent: 99 },
  ])("publishes the stored part and threshold ($percent%) alongside an existing rule", fields => {
    const settings = { rules: [offer, { ...rule, trigger: { ...trigger, ...fields } }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(JSON.stringify(projectPopups(settings))).toBe(JSON.stringify(settings));
  });

  it.each([
    { field: "part", values: [undefined, "", "Z".repeat(65), "part id", "a/b", 12] },
    { field: "percent", values: [undefined, 0, 100, 3.5, NaN, Infinity, "40", null] },
  ])("pinpoints an invalid $field and explains how to fix it", ({ field, values }) => {
    for (const value of values) {
      const settings = { rules: [offer, { ...rule, trigger: { ...trigger, [field]: value } }] };
      expect(validatePopups(settings)).toEqual([{
        path: "rules[1].trigger." + field, code: expect.any(String),
        message: "Rule 2: Choose the part and a percent from 1 to 99.",
      }]);
      expect(projectPopups(settings)).toEqual({ rules: [] });
    }
  });

  it("rejects a key from another trigger", () => {
    const settings = { rules: [{ ...rule, trigger: { ...trigger, seconds: 3 } }] };
    expect(validatePopups(settings)).toMatchObject([{ path: "rules[0].trigger.seconds", code: "unknown_key" }]);
    expect(projectPopups(settings)).toEqual({ rules: [] });
  });

  it("preserves the projected bytes of the eight existing kinds and the defaults for sparse rules", () => {
    const existing: PopupRule["trigger"][] = [
      { kind: "after_answer", question: "Membership_1", value: false }, { kind: "leave" },
      { kind: "time_on_screen", seconds: 15 }, { kind: "timer_end", timer: "timer:Offer_1-a" },
      { kind: "condition", condition: { when: "answer:membership", op: "eq", value: "member" } },
      { kind: "manual" }, { kind: "leave_pointer" }, { kind: "back_press" },
    ];
    const sparse = { id: "any-answer", popup: offer.popup, trigger: { kind: "after_answer" } };
    for (const legacyTrigger of existing) {
      const saved = { ...offer, trigger: legacyTrigger };
      const settings = { rules: [sparse, saved] };
      expect(validatePopups(settings)).toEqual([]);
      expect(JSON.stringify(projectPopups(settings))).toBe(JSON.stringify({
        rules: [{ ...sparse, where: [], once: true }, saved],
      }));
    }
  });
});

const sections = [
  { section_public_id: loader }, { section_public_id: other }, { section_public_id: rule.popup, display_mode: "popup" },
];
let triggerPack: string;
beforeAll(async () => { triggerPack = (await buildDynamicRuntime()).packs["l7-triggers"]!.js; });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function visit(rules: PopupRule[] = [rule], loaderBootsFirst = false) {
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: {}, setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem: vi.fn() },
  });
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  const open = vi.fn(() => true);
  const isOpen = vi.fn(() => false);
  const answers: Record<string, unknown> = {};
  const current = vi.fn(() => 0);
  const engine = { config: { quote_id: "walk-fit", sections, dyn: { quote: { popups: { rules } } } }, current, answers: () => answers };
  const document = { getElementById(id: string) {
    if (id === "lg-config") return { textContent: JSON.stringify(engine.config) };
    if (id === "lg-funnel-root") return { getAttribute: () => loaderBootsFirst ? null : "1" };
    return null;
  } };
  const context = createContext({ window, document, engine, popup: { open, isOpen, conditionMet }, Date });
  runInContext(triggerPack, context);
  function start(section: string) {
    window.dispatchEvent(new CustomEvent("visual_started", { detail: { part: trigger.part, section, kind: "ring" } }));
    percent(100, trigger.part, section);
  }
  if (loaderBootsFirst) start(loader);
  const hooks: {
    screenEnter(index: number, section: typeof sections[number]): void;
    screenLeave(index: number, section: typeof sections[number]): void;
    dispose(): void;
  } = runInContext("window.__LG_DYN__.createL7Triggers(engine, popup)", context);
  function enter(index: number) {
    current.mockReturnValue(index);
    hooks.screenEnter(index, sections[index]!);
  }
  function percent(value: number, part: string = trigger.part, section = loader) {
    window.dispatchEvent(new CustomEvent("part_percent", { detail: { part, section, percent: value } }));
  }
  return { window, add, remove, hooks, enter, start, percent, current, answers, open, isOpen };
}

describe("part_percent from the loader", () => {
  it("keeps the reduced-motion loader's only report when its first-screen pack boots before L7", async () => {
    const h = visit([rule], true);
    h.enter(0);
    const departed = visit([rule], true);
    departed.enter(0);
    departed.hooks.screenLeave(0, sections[0]!);
    departed.enter(0);
    await Promise.resolve(); // The registry has finished binding the first screen and the question pop-up.
    expect(h.open).toHaveBeenCalledExactlyOnceWith(rule.popup, "rule:ask", rule.id);
    expect(departed.open).not.toHaveBeenCalled();
    h.percent(100);
    expect(h.open).toHaveBeenCalledTimes(1);
  });

  it("opens on an immediate report when the loader's screenEnter runs before the pop-up hook", () => {
    const h = visit([{ ...rule, where: [other] }]);
    h.enter(0);
    h.hooks.screenLeave(0, sections[0]!);
    h.current.mockReturnValue(1);
    h.start(other);
    expect(h.open).toHaveBeenCalledExactlyOnceWith(rule.popup, "rule:ask", rule.id);
    h.enter(1);
    h.percent(100, trigger.part, other);
    expect(h.open).toHaveBeenCalledTimes(1);
  });

  it("opens synchronously on the first matching crossing and re-arms only on a new visit", () => {
    const h = visit();
    h.enter(0);
    h.percent(39);
    h.percent(40, "another-part");
    h.percent(40, trigger.part, other);
    expect(h.open).not.toHaveBeenCalled();
    h.percent(40);
    expect(h.open).toHaveBeenCalledExactlyOnceWith(rule.popup, "rule:ask", rule.id);

    h.hooks.screenEnter(2, sections[2]!); // Opening a pop-up leaves the loader's visit in progress.
    h.hooks.screenLeave(2, sections[2]!);
    h.enter(0);
    h.percent(40);
    h.percent(86);
    h.hooks.screenLeave(0, sections[0]!);
    h.percent(100);
    expect(h.open).toHaveBeenCalledTimes(1);
    h.enter(0);
    h.percent(58); // The first report can already be above the threshold.
    h.percent(100);
    expect(h.open).toHaveBeenCalledTimes(2);
  });

  it("checks where, Only when and once per visitor at the crossing", () => {
    const h = visit([{ ...rule, once: true, show_when: { when: "member", op: "eq", value: true } }]);
    h.answers.member = true;
    h.enter(1);
    h.percent(40, trigger.part, other);
    h.answers.member = false;
    h.enter(0);
    h.percent(40);
    h.answers.member = true;
    h.percent(41);
    expect(h.open).not.toHaveBeenCalled();
    h.hooks.screenLeave(0, sections[0]!);
    h.enter(0);
    h.percent(100); // Reduced motion can report only the final percent.
    expect(h.open).toHaveBeenCalledTimes(1);
    h.hooks.screenLeave(0, sections[0]!);
    h.enter(0);
    h.percent(40);
    expect(h.open).toHaveBeenCalledTimes(1);
  });

  it("uses each rule's overlap choice at the crossing and drains a waiting rule once", async () => {
    const h = visit([
      { ...rule, id: "skip", if_another_open: "skip_time" },
      { ...rule, id: "wait", if_another_open: "wait_then_open" },
    ]);
    h.enter(0);
    h.isOpen.mockReturnValue(true);
    h.percent(40);
    h.percent(45);
    expect(h.open).not.toHaveBeenCalled();
    h.isOpen.mockReturnValue(false);
    h.window.dispatchEvent(new CustomEvent(POPUP_ENDED_EVENT, { detail: { popup: "other-popup", reason: "answer" } }));
    await vi.advanceTimersByTimeAsync(0);
    h.percent(70);
    expect(h.open).toHaveBeenCalledExactlyOnceWith(rule.popup, "rule:wait", "wait");
  });

  it("subscribes only for this kind and removes its listener on dispose", () => {
    for (const rules of [[], [offer], [{ ...offer, trigger: { kind: "after_answer", value: "part_percent" } }]] as PopupRule[][]) {
      const h = visit(rules, true);
      h.enter(0);
      expect(h.add.mock.calls.map(([name]) => name)).not.toContain("part_percent");
      expect(h.add.mock.calls.map(([name]) => name)).not.toContain("visual_started");
      h.hooks.dispose();
    }
    const h = visit();
    h.enter(0);
    const listeners = h.add.mock.calls.filter(([name]) => name === "part_percent");
    expect(listeners).toHaveLength(1);
    h.hooks.dispose();
    expect(h.remove).toHaveBeenCalledWith(...listeners[0]!);
    expect(h.remove).toHaveBeenCalledWith("visual_started", expect.any(Function));
    h.percent(40);
    expect(h.open).not.toHaveBeenCalled();
  });
});
