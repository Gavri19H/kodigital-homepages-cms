import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { POPUP_ENDED_EVENT, projectPopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

const checkoutExit: PopupRule = { id: "checkout-exit", popup: "checkout-offer", where: ["checkout"], once: false, trigger: { kind: "back_press" } };
const paywallExit: PopupRule = { id: "paywall-exit", popup: "paywall-offer", where: ["paywall"], once: "screen_visit", trigger: { kind: "leave" } };
const returned: PopupRule = { ...paywallExit, id: "payment-return", trigger: { kind: "condition",
  condition: { when: "dyn:l9:back_from_payment", op: "eq", value: "yes" } } };
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;

beforeAll(async () => {
  registerDynamicLanes([l4]);
  assets = await buildDynamicRuntime();
});
afterAll(() => __resetDynamicRegistryForTests());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function button(id: string, label: string, action: Record<string, string>): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: id, props: { label, dyn: { button_action: action } } };
}

interface VisitOptions {
  decline?: "popup_close" | "go_to";
  rules?: PopupRule[];
  reducedMotion?: boolean;
  deferContinue?: boolean;
}

async function visit({ decline = "popup_close", rules = [checkoutExit, paywallExit, returned],
  reducedMotion = false, deferContinue = false }: VisitOptions = {}) {
  const parts = [
    button("claim", "Claim my discount", { do: "price_list", list: "discount", then_screen: "paywall" }),
    button("decline", "No thanks", decline === "go_to" ? { do: "go_to", screen: "paywall" } : { do: "popup_close", then_screen: "paywall" }),
  ];
  const ids = ["paywall", "checkout", "checkout-offer", "paywall-offer"];
  const sections = ids.map((id, i) => ({ section_public_id: id, section_index: i,
    components: projectSectionComponents(i === 2 ? parts : []), ...(i >= 2 && { display_mode: "popup" }) }));
  const markup = ids.map((id, i) => `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"${i === 1 ? "" : " hidden"}>` +
    (i === 2 ? renderSectionComponents(parts, defaultFunnelDesign) : "") + "</section>").join("");
  const doc = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + markup + "</main></body></html>"), {
    createComment: () => new MiniNode("#comment", 8),
  });
  doc.readyState = "loading";
  Object.assign(doc, { removeEventListener: doc.root.removeEventListener.bind(doc.root) });
  for (const node of doc.root.all()) Object.assign(node, { dataset: {} });
  // MiniNode bubbles clicks. Keep the real L7 dialog capture handler ahead of the L4 button handler.
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node),
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(node, capture ? "capture:" + type : type, listener);
      } });
  };
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements = root.querySelectorAll("[data-lg-section]");
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const window = Object.assign(new EventTarget(), {
    history: { state: null as unknown, pushState(state: unknown) { this.state = state; }, back: vi.fn() },
    localStorage: storage, sessionStorage: storage, setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: (query: string) => ({ matches: query.includes("pointer: fine") || (reducedMotion && query === "(prefers-reduced-motion: reduce)") }),
  });
  const warn = vi.fn();
  const context = createContext({ window, document: doc, Date, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    localStorage: storage, sessionStorage: storage, console: { warn }, CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode,
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }) });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of ["l4", "l7", "l7-triggers", "l9-memory"]) runInContext(assets.packs[name]!.js, context);
  const emit = vi.spyOn(runtime, "emit");
  const answers: Record<string, string> = {};
  let current = 1;
  function go(index: number) {
    current = index;
    // enterPage applies new section defaults before showPageSections relays visibility.
    if (index === 0 && answers.plan === undefined) {
      answers.plan = "monthly";
      runtime.c("answer", "plan", answers.plan);
    }
    elements.forEach((el, i) => {
      if (el.hidden !== (i === index)) return;
      (el as MiniNode & { lgShow(shown: boolean): void }).lgShow(i === index);
      el.hidden = i !== index;
    });
  }
  const beforeNext = () => runtime.c("beforeNext", current);
  const engine = { config: { sections, quote_id: "walk", dyn: { quote: { popups: projectPopups({ rules }) } } },
    current: () => current, sectionEl: (index: number) => elements[index], answers: () => answers,
    goTo: go, next: () => deferContinue ? window.setTimeout(beforeNext, 1500) : beforeNext() };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  // The engine installs the Back hook immediately after boot. The L7 guard listens after it.
  window.addEventListener("popstate", () => runtime.c("back"));
  await Promise.resolve();
  storage.setItem("lg_dyn_l9_pending", JSON.stringify({ quote: "walk", sectionIndex: 1, mode: "buy" }));
  const back = () => window.dispatchEvent(new Event("popstate"));
  function click(selector: string) {
    const host = root.querySelector("[data-lg-dyn-popup-open]")!;
    const target = host.querySelector(selector)!;
    host.fire("capture:click", { target });
    target.click();
  }
  const shown = () => emit.mock.calls.filter(([moment]) => moment === "popup_shown").map(([, detail]) => detail.rule);
  const leave = () => doc.root.fire("mouseleave", { clientY: 0 } as Partial<MiniEvent>);
  return { runtime, window, emit, warn, back, click, leave, shown, go, storage, elements };
}

it.each([false, true])("declines with Close then paywall without showing the return offer on entry or a later poll (reduced motion %s)", async reduced => {
  const page = await visit({ reducedMotion: reduced });
  page.back();
  expect(page.shown()).toEqual(["checkout-exit"]);
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(2100);
  expect(page.warn.mock.calls).toEqual([]);
  expect(page.elements[0]!.hidden).toBe(false);
  expect(page.runtime.c("ruleValue", "dyn:l9:back_from_payment")).toBe("yes");
  expect(page.emit).toHaveBeenCalledWith("popup_closed", expect.objectContaining({ rule: checkoutExit.id, reason: "action" }));
  expect(page.shown()).toEqual(["checkout-exit"]);
});

it("opens the paywall's leave rule on a fresh Back after a decline", async () => {
  const page = await visit();
  page.back();
  // A Back delivered inside the close still belongs to the dismissal.
  page.window.addEventListener("popup_closed", page.back, { once: true });
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(2100);
  expect(page.shown()).toEqual(["checkout-exit"]);
  page.back();
  expect(page.shown()).toEqual(["checkout-exit", "paywall-exit"]);
});

it("keeps Go to as a conversion and lets the payment-return rule open", async () => {
  const page = await visit({ decline: "go_to" });
  page.back();
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(2100);
  expect(page.warn.mock.calls).toEqual([]);
  expect(page.elements[0]!.hidden).toBe(false);
  expect(page.emit.mock.calls.map(([moment]) => moment)).toContain(POPUP_ENDED_EVENT);
  expect(page.shown()).toEqual(["checkout-exit", "payment-return"]);
});

const automatic: PopupRule[] = [
  returned,
  { ...returned, id: "elapsed", trigger: { kind: "time_on_screen", seconds: 2 } },
  { ...returned, id: "timer", trigger: { kind: "timer_end", timer: "timer:sale" } },
  { ...returned, id: "default-answer", trigger: { kind: "after_answer", question: "plan" }, if_another_open: "replace" },
];
it.each(automatic)("suppresses $id for the landing visit and leaves it eligible on a later visit", async rule => {
  const page = await visit({ rules: [checkoutExit, rule] });
  page.runtime.vars = () => 0;
  page.back();
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(5000);
  expect(page.shown()).toEqual(["checkout-exit"]);
  expect(page.storage.getItem("lg-dyn-l7:walk")).toBeNull();
  page.go(1);
  page.go(0);
  if (rule.trigger.kind === "after_answer") page.runtime.c("answer", "plan", "annual");
  await vi.advanceTimersByTimeAsync(2000);
  expect(page.shown()).toEqual(["checkout-exit", rule.id]);
});

it.each(["x", "backdrop", "back"])("drops a waiting rule on an unconverted %s and accepts a later pointer exit", async reason => {
  const waiting: PopupRule = { ...returned, id: "waiting", where: ["checkout"],
    trigger: { kind: "time_on_screen", seconds: 1 }, if_another_open: "wait_then_open" };
  const page = await visit({ rules: [checkoutExit, waiting, { ...paywallExit, where: ["checkout"] }] });
  page.back();
  await vi.advanceTimersByTimeAsync(1000);
  if (reason === "back") page.back();
  else page.click(reason === "x" ? "[data-lg-dyn-popup-x]" : ".lg-dyn-popup-backdrop");
  await vi.advanceTimersByTimeAsync(1200);
  expect(page.emit).toHaveBeenCalledWith("popup_closed", expect.objectContaining({ rule: checkoutExit.id, reason }));
  expect(page.shown()).toEqual(["checkout-exit"]);
  page.leave();
  expect(page.shown()).toEqual(["checkout-exit", "paywall-exit"]);
});

it.each([false, true])("also guards Close then paywall from a timed rule when navigation is deferred (reduced motion %s)", async reduced => {
  const timed: PopupRule = { ...checkoutExit, id: "timed", trigger: { kind: "time_on_screen", seconds: 1 } };
  const waiting: PopupRule = { ...timed, id: "waiting", popup: "paywall-offer", if_another_open: "wait_then_open" };
  const page = await visit({ rules: [timed, waiting, returned], reducedMotion: reduced, deferContinue: true });
  await vi.advanceTimersByTimeAsync(1000);
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(2100);
  expect(page.shown()).toEqual(["timed"]);
  expect(page.elements[0]!.hidden).toBe(false);
});

it("leaves a button-opened dialog outside the rule dismissal guard", async () => {
  const page = await visit();
  page.runtime.actions[ACTION_OPEN_POPUP]!({ section: checkoutExit.popup });
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(2100);
  expect(page.shown()).toEqual([undefined, "payment-return"]);
});

it("honours the rule's Only when Exit discount claimed is No after the visitor claims a list", async () => {
  const unclaimed = { when: "dyn:l9:exit_claimed", op: "eq", value: "no" };
  const page = await visit({ rules: [{ ...checkoutExit, show_when: unclaimed }] });
  page.storage.setItem("lg_dyn_l9_list:walk", "discount");
  expect(page.runtime.c("ruleValue", "dyn:l9:exit_claimed")).toBe("yes");
  page.back();
  expect(page.shown()).toEqual([]);
});
