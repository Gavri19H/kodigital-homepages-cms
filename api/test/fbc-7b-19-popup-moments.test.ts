import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { POPUP_ENDED_EVENT, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { assets = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function question(id: string, field: string, key?: string): LgComponentConfig {
  return { type: "FreeTextQuestion", question_id: id, internal_field: field, question_key: key, props: {} };
}
const start = question("start-q", "start_field", "start");
const pace = question("pace-q", "daily_pace", "pace");
const note = question("note-q", "comment");
// This screen key happens to be the storage field of a differently keyed pop-up question.
const behind = question("behind-q", "screen_pace", "daily_pace");
const offer = question("offer-q", "offer_choice");
const paceError: LgComponentConfig = { type: "ValidationError", question_id: "pace-error", internal_field: "daily_pace", props: {} };
const name: LgComponentConfig = { type: "NameFieldsGroup", question_id: "name-q", props: { fields: ["given", "family"] } };
const address: LgComponentConfig = { type: "AddressAutocompleteQuestion", question_id: "address-q", props: {} };
const askRule: PopupRule = { id: "pause", popup: "ask", where: ["screen"], once: false,
  trigger: { kind: "after_answer", question: "start", value: "yes" } };
const pause = { popup: "ask", rule: "pause", source: "rule:pause" };
const moments = ["popup_shown", "popup_answered", "popup_closed", "popup_converted", POPUP_ENDED_EVENT] as const;

function visit(rules: PopupRule[] = [askRule]) {
  const sections = structuredClone([
    { section_public_id: "screen", components: [start, behind] },
    { section_public_id: "ask", display_mode: "popup", components: [pace, paceError, note, name, address] },
    { section_public_id: "exit", display_mode: "popup", components: [offer] },
  ]);
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-section-id="screen">
      <div data-lg-question="start-q" data-lg-field="start_field"></div>
      <div data-lg-question="behind-q" data-lg-field="screen_pace"></div>
    </section>
    <section data-lg-section data-lg-section-id="ask" hidden>
      <div data-lg-question="pace-q" data-lg-field="daily_pace"></div>
      <p data-lg-error-for="daily_pace"></p>
      <div data-lg-question="note-q" data-lg-field="comment"></div>
      <div data-lg-question="name-q"><input data-name-field="first"></div>
      <div data-lg-question="address-q"><label data-lg-field="home_city"><input data-lg-input></label></div>
    </section>
    <section data-lg-section data-lg-section-id="exit" hidden><div data-lg-question="offer-q" data-lg-field="offer_choice"></div></section>
    </main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  document.readyState = "loading";
  document.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el) });
  };
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    old.parentNode = null;
    child.parentNode = root;
  } });
  const panels = root.querySelectorAll("[data-lg-section]");
  const window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout });
  const context = createContext({
    document, window, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String },
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }),
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const pack of ["l7", "l7-triggers"]) runInContext(assets.packs[pack]!.js, context);
  const enter = vi.fn(), leave = vi.fn();
  runtime.register("observe-relay", { screenEnter: enter, screenLeave: leave });
  const stored: Record<string, unknown> = {};
  const events: [string, Record<string, unknown>][] = [];
  const atAnswer: Record<string, unknown>[] = [];
  for (const moment of moments) window.addEventListener(moment, event => {
    events.push([moment, { ...(event as CustomEvent<Record<string, unknown>>).detail }]);
    if (moment === "popup_answered") atAnswer.push({ ...stored });
  });
  runtime.c("boot", {
    config: { sections, quote_id: "popup-moments", dyn: { quote: { popups: { rules } } } },
    current: () => 0, sectionEl: (index: number) => panels[index], answers: () => stored,
  } as unknown as LgDynEngineApi);
  enter.mockClear();

  // Same order and key as the engine's post-store hooks (engine.ts:1505–1507, 1855–1857).
  function answer(part: LgComponentConfig, value: unknown, field = part.internal_field!) {
    stored[field] = value;
    runtime.c("answer", part.question_key || field, value);
  }
  const close = (converted = false) => runtime.actions[ACTION_CLOSE_POPUP]!({ converted });
  return { sections, panels, runtime, enter, leave, answer, close, events, atAnswer };
}

it("reports each stored answer in the open rule's section and relays the marked section to its parts", () => {
  const p = visit();
  p.answer(start, "yes");
  expect(p.enter).toHaveBeenCalledExactlyOnceWith(1, p.sections[1], p.panels[1]);
  expect(p.enter.mock.calls[0]![1].display_mode).toBe("popup");
  p.answer(behind, "screen edit");
  p.answer(offer, "closed pop-up");
  p.answer(pace, "slow");
  p.answer(pace, "steady");
  p.answer(note, "after work");
  p.close();
  p.answer(note, "during dismissal");
  vi.advanceTimersByTime(200);
  p.answer(note, "after dismissal");
  expect(p.events).toStrictEqual([
    ["popup_shown", pause], ["popup_answered", pause], ["popup_answered", pause], ["popup_answered", pause],
    ["popup_closed", { ...pause, reason: "action" }],
  ]);
  expect(p.atAnswer.map(values => [values.daily_pace, values.comment])).toEqual([
    ["slow", undefined], ["steady", undefined], ["steady", "after work"],
  ]);
  expect(p.leave).toHaveBeenCalledExactlyOnceWith(1, p.sections[1]);
});

it("uses the stored field for an unkeyed grouped question inside the pop-up", () => {
  const p = visit();
  p.answer(start, "yes");
  p.answer(name, "Ada", "given");
  p.answer(address, "York", "home_city");
  expect(p.events).toStrictEqual([["popup_shown", pause], ["popup_answered", pause], ["popup_answered", pause]]);
});

it("attributes the answer before its rule replaces the pop-up and preserves both opening sources", () => {
  const p = visit([askRule, { id: "follow-up", popup: "exit", where: ["screen"], once: false,
    if_another_open: "replace", trigger: { kind: "after_answer", question: "pace" } }]);
  p.answer(start, "yes");
  p.answer(pace, "fast");
  p.close(true);
  vi.advanceTimersByTime(200);
  const followUp = { popup: "exit", rule: "follow-up", source: "rule:follow-up" };
  expect(p.events).toStrictEqual([
    ["popup_shown", pause], ["popup_answered", pause], ["popup_closed", { ...pause, reason: "replaced" }],
    ["popup_shown", followUp], ["popup_converted", followUp], [POPUP_ENDED_EVENT, { ...followUp, reason: "action" }],
  ]);
});

it("keeps a stacked action's source, omits its absent rule, and ignores answers in the covered pop-up", () => {
  const p = visit();
  p.answer(start, "yes");
  p.runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit", via: "offer-link", stack: true });
  p.answer(pace, "covered");
  p.answer(offer, "claim");
  p.close(true);
  vi.advanceTimersByTime(400);
  const link = { popup: "exit", source: "offer-link" };
  expect(p.events).toStrictEqual([
    ["popup_shown", pause], ["popup_shown", link], ["popup_answered", link], ["popup_converted", link],
    [POPUP_ENDED_EVENT, { ...link, reason: "action" }], ["popup_closed", { ...pause, reason: "action" }],
  ]);
});
