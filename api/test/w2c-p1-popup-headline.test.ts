// W2-C3: walk P1 (exit pop-up) — the goal headline variants all stayed hidden although dyn:l1:calc_c23 was
// "confidence". L7 wraps each pop-up part as [step-walk gate, own rule]; the gate is always closed, and the
// calculation pack re-applied those wrapped rules when the opened pop-up's screen entered.
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LgDynEngineApi } from "../src/public/leadgen/dynamic/client/hooks";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import fixture from "./fixtures/w2c-walk-p1-section.json";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Hooks = Partial<{
  boot(api: LgDynEngineApi): void;
  ruleValue(field: string): unknown;
  screenEnter(index: number, section: object, el: MiniNode): void;
}>;

it("shows the headline for the visitor's goal when the exit pop-up opens", () => {
  const document = miniDocument(`<html><body><main id="lg-funnel-root">${fixture.html}</main></body></html>`);
  const el = document.querySelector("section")!;
  const section = structuredClone(fixture.section) as { display_mode: string; components: { question_id: string }[] };
  const hooks: Array<[string, Hooks]> = [];
  const c = (name: string, ...args: unknown[]) => {
    for (const [lane, h] of hooks) {
      const value = (h as Record<string, (...a: unknown[]) => unknown>)[name]?.(...args);
      if (value !== undefined) return value;
      void lane;
    }
    // The page's own calculation (read live on screen 38: "confidence").
    if (name === "ruleValue" && args[0] === "dyn:l1:calc_c23") return "confidence";
  };
  const runtime = { register: (lane: string, h: Hooks) => hooks.push([lane, h]), c, vars: () => undefined, emit: vi.fn(), actions: {} };
  const window = { __LG_DYN__: runtime, addEventListener: () => undefined, dispatchEvent: () => true, matchMedia: () => ({ matches: false }) };
  const sandbox = createContext({ document, window, CSS: { escape: (s: string) => s }, CustomEvent, Event, setTimeout, clearTimeout });
  for (const name of ["l7", "l1-calc"]) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  const engine = {
    config: { sections: [section] }, answers: () => ({}), current: () => 0,
    sectionEl: () => el, goTo: () => undefined, next: () => undefined,
  } as unknown as LgDynEngineApi;
  for (const [, h] of hooks) h.boot?.(engine);
  // What L7's open() does before relaying the screen: mark the section opened, reveal by own rules.
  Object.assign(section, { lgPopupOpened: true });
  for (const id of ["q_mxege6lm_j72", "q_mxegedeh_7lzu", "q_mxegejz7_evwf", "q_mxegeqo4_4fhm"]) {
    el.querySelector(`[data-lg-node="${id}"]`)!.removeAttribute("hidden");
  }
  for (const [, h] of hooks) h.screenEnter?.(0, section, el);
  const shown = ["q_mxege6lm_j72", "q_mxegedeh_7lzu", "q_mxegejz7_evwf", "q_mxegeqo4_4fhm"]
    .filter(id => !el.querySelector(`[data-lg-node="${id}"]`)!.hasAttribute("hidden"));
  expect(shown).toEqual(["q_mxege6lm_j72"]);
  expect(el.querySelector('[data-lg-node="q_mxege6lm_j72"]')!.textContent).toContain("You were this close to feeling confident again.");
});
