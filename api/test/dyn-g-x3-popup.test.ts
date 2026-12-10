import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { L4_KEYS } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

// X3 P6 (drive B4 problem 6). The live exit offer sends "converted" for Claim
// only and "dismissed" for No thanks only (scout/funnel controller.ts:1835,
// :1874-1875). The real L4 button pack decorates the real rendered buttons and
// the real L7 pack counts the taps: no hand-built markers on either side.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const claim = { type: "ContinueButton" as const, question_id: "claim",
  props: { label: "Claim my discount", dyn: { [L4_KEYS.action]: { do: "price_list", list: "exit" } } } };
const noThanks = { type: "ContinueButton" as const, question_id: "no_thanks",
  props: { label: "No thanks", dyn: { [L4_KEYS.action]: { do: "popup_close" } } } };

function page() {
  const popupParts = projectSectionComponents([claim, noThanks]);
  const sections = [
    { section_public_id: "paywall", section_index: 0, components: [] },
    { section_public_id: "exit", section_index: 1, components: popupParts, display_mode: "popup" },
  ].map(section => ({ ...section, headline: section.section_public_id, continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1" }));
  const buttons = [claim, noThanks].map(node => renderContinueButton(node, defaultFunnelDesign)).join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root"><article>
    <section data-lg-section data-lg-index="0" data-lg-section-id="paywall"></section>
    <section data-lg-section data-lg-index="1" data-lg-section-id="exit" hidden>${buttons}</section>
    </article></main></body></html>`), {
    activeElement: null as MiniNode | null,
    createComment: () => new MiniNode("#comment", 8),
  });
  const wire = (el: MiniNode) => Object.assign(el, {
    dataset: {}, tabIndex: el.tagName === "BUTTON" ? 0 : -1, ownerDocument: document,
    focus: () => { document.activeElement = el; },
    remove: () => el.parentNode?.removeChild(el),
    replaceChild(child: MiniNode, old: MiniNode) {
      child.parentNode?.removeChild(child);
      el.childNodes.splice(el.childNodes.indexOf(old), 1, child);
      old.parentNode = null;
      child.parentNode = el;
      return old;
    },
    addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
      MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
    },
  });
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  const window = {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false }),
  };
  const getComputedStyle = () => ({ getPropertyValue: () => "", animationDuration: "0.2s" });
  const sandbox = createContext({ document, window, getComputedStyle, Event, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String } });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  vi.stubGlobal("window", window);
  const emit = vi.fn<LgDynRuntime["emit"]>();
  runtime.emit = emit;
  const priceList = vi.fn();
  const root = document.querySelector("main")!;
  const el = (index: number) => root.querySelectorAll("[data-lg-section]").find(s => s.getAttribute("data-lg-index") === String(index)) ?? null;
  const api = {
    config: { sections, quote_id: "x3" }, current: () => 0, sectionEl: el, answers: () => ({}),
    next: vi.fn(), goTo: vi.fn(),
  };
  runInContext(LG_DYN_PACKS.l7!.js, sandbox);
  runInContext(LG_DYN_PACKS.l4!.js, sandbox);
  runtime.actions[ACTION_APPLY_PRICE_LIST] = priceList;
  runtime.c("boot", api as unknown as LgDynEngineApi);
  return {
    emit, priceList,
    open: () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit", via: "exit_intent" }),
    button: (id: string) => document.querySelector(`[data-question-id="${id}"]`)!,
  };
}

// Capture runs top-down (L7 counts there), then the click bubbles to L4's own handler.
function click(target: MiniNode) {
  const path: MiniNode[] = [];
  for (let node: MiniNode | null = target; node; node = node.parentNode) path.push(node);
  let stopped = false;
  const event: MiniEvent = {
    type: "click", target, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; },
  };
  for (const [phase, nodes] of [["capture:click", path.slice().reverse()], ["click", path]] as const) {
    for (const node of nodes) {
      for (const listener of node.listeners.get(phase) ?? []) listener(event);
      if (stopped) return;
    }
  }
}

const moments = (emit: ReturnType<typeof page>["emit"]) => emit.mock.calls.map(([name]) => name as string);

it("sends dismissed only (never converted) when the visitor taps the pop-up's No thanks close button", () => {
  const h = page();
  h.open();
  click(h.button("no_thanks"));
  vi.advanceTimersByTime(200);
  expect(moments(h.emit)).toEqual(["popup_shown", "button_tapped", "popup_closed"]);
  expect(h.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "exit", source: "exit_intent", reason: "action" }); // contract pop-up moments, L7b-19 (L7b-INT3-1)
});

it("sends converted only (never dismissed) when Claim applies the price list and closes the pop-up", () => {
  const h = page();
  h.open();
  click(h.button("claim"));
  vi.advanceTimersByTime(200);
  expect(h.priceList).toHaveBeenCalledExactlyOnceWith({ list: "exit" });
  expect(moments(h.emit)).not.toContain("popup_closed");
  expect(moments(h.emit)).toEqual(["popup_shown", "popup_converted", "button_tapped", "lg-dyn-popup-ended"]);
});
