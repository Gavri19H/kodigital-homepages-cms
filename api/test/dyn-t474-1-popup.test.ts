// Fixture from dyn-l7-popup.test.ts (local visit and capture-phase click).
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { visibleSectionIndexes } from "../src/public/leadgen/runtime/dependencies";
import type { LgComponentConfig, LgConditional, LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

// Load the browser renderer in the same Node DOM environment as the runtime suites.
const renderModule = "../src/public/leadgen/runtime/render";
let render: {
  sectionElementAt(root: MiniNode, index: number): MiniNode | null;
  showPageSections(root: MiniNode, indices: number[]): MiniNode[];
};
beforeAll(async () => { render = await import(/* @vite-ignore */ renderModule); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const question = { when: "membership", op: "eq", value: "member" } as const;
const ready = { when: "dyn:test:ready", op: "eq", value: true } as const;
const details = { match: "any", conditions: [ready, question] };
const allowed = { when: "offer", op: "eq", value: true } as const;
const gate = { when: "dyn:l7:gate", op: "eq", value: true };
const openHost = ".lg-dyn-popup-host[data-lg-dyn-popup-open]";
const popupMarkup = `
  <div data-lg-question="survey" hidden><button>Survey</button></div>
  <p data-lg-node="details" hidden>Thanks for sharing!</p>
  <a id="terms" href="#terms">Terms</a>
  <button id="apply"><span>Apply offer</span></button>
  <button data-lg-dyn-close>Dismiss</button>
  <button data-question-id="go" data-lg-continue hidden><span>Continue</span></button>`;

function sections(): LgSectionConfig[] {
  const parts: LgComponentConfig[] = [
    { type: "FreeTextQuestion", question_id: "survey", props: {}, conditional: question },
    { type: "TextBlock", question_id: "details", props: {}, conditional: details as unknown as LgConditional },
    { type: "ContinueButton", question_id: "go", props: {}, conditional: allowed },
  ];
  return ["start", "notice", "next", "empty", "end"].map((id, index) => ({
    section_public_id: id, section_index: index, headline: id, continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
    components: id === "notice" ? parts : [], ...(id === "notice" || id === "empty" ? { display_mode: "popup" } : {}),
  }));
}

// MiniNode supplies selectors, attributes and tree moves. Add comment replacement,
// focus and capture listeners locally. A click keeps its path even if L7 moves the section.
function popupDocument(config: LgSectionConfig[], fallback: boolean) {
  const markup = config.map((section, i) => `<section data-lg-section data-lg-index="${i}"
    data-lg-section-id="${section.section_public_id}"${i ? " hidden" : ""}>
    ${i === 0 ? '<button id="opener">Open</button>' : i === 1 ? popupMarkup : ""}
  </section>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="${fallback ? "frame" : "lg-funnel-root"}">
    <article>${markup}</article><footer></footer></main></body></html>`), {
    activeElement: null as MiniNode | null,
    focusOptions: undefined as { preventScroll?: boolean } | undefined,
    createComment: () => new MiniNode("#comment", 8),
  });
  function wire(el: MiniNode) {
    return Object.assign(el, {
      dataset: {}, tabIndex: ["A", "BUTTON", "INPUT"].includes(el.tagName) ? 0 : -1,
      focus: (options?: { preventScroll?: boolean }) => { doc.activeElement = el; doc.focusOptions = options; },
      remove: () => el.parentNode?.removeChild(el),
      replaceChild(child: MiniNode, old: MiniNode) {
        child.parentNode?.removeChild(child);
        const at = el.childNodes.indexOf(old);
        if (at < 0) throw new Error("Missing child");
        el.childNodes.splice(at, 1, child);
        old.parentNode = null;
        child.parentNode = el;
        return old;
      },
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
      },
    });
  }
  doc.root.all().forEach(wire);
  doc.createElement = tag => wire(new MiniNode(tag));
  doc.readyState = "loading";
  return doc;
}

function click(target: MiniNode) {
  const path: MiniNode[] = [];
  for (let el: MiniNode | null = target; el; el = el.parentNode) path.push(el);
  let stopped = false;
  const event: MiniEvent = {
    type: "click", target, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; },
  };
  for (const [phase, nodes] of [["capture:click", path.slice().reverse()], ["click", path]] as const) {
    for (const el of nodes) {
      for (const listener of el.listeners.get(phase) ?? []) listener(event);
      if (stopped) return;
    }
  }
}

interface Options {
  late?: boolean;
  fallback?: boolean;
  reduced?: boolean;
  // T5 G12: the viewport width the pop-up sees (default narrow).
  width?: number;
  theme?: Record<string, string>;
  rules?: PopupRule[];
  flow?: { screens: { section: string; background: string; background_role: string }[] };
}

function page({ late = false, fallback = false, reduced = false, width = 390, theme = {}, rules, flow }: Options = {}) {
  const config = sections();
  const document = popupDocument(config, fallback);
  const root = document.querySelector("main")!;
  const el = (index: number) => render.sectionElementAt(root, index)!;
  const answers = { membership: "guest", ready: true, offer: true, "dyn:l7:gate": true };
  const getComputedStyle = vi.fn((element: MiniNode) => ({
    getPropertyValue: (name: string) => theme[name.replace(/^--lg-dyn-popups-/, "")] ?? "",
    animationDuration: element.style.animationDuration ?? "0.2s",
  }));
  const window = {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: (query: string) => {
      const min = /^\(min-width: (\d+)px\)$/.exec(query);
      return { matches: min ? width >= Number(min[1]) : reduced && query === "(prefers-reduced-motion: reduce)" };
    },
  };
  const sandbox = createContext({ document, window, getComputedStyle, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String } });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("window", window);
  const emit = vi.fn<LgDynRuntime["emit"]>();
  runtime.emit = emit;
  const enter = vi.fn(), leave = vi.fn();
  runtime.register("probe", { screenEnter: enter, screenLeave: leave, ruleValue: field => field === ready.when ? answers.ready : undefined });
  let current = late ? 1 : 0;
  function show(index: number) {
    current = index;
    render.showPageSections(root, [index]);
  }
  const visible = () => visibleSectionIndexes(config, answers);
  const next = vi.fn(() => {
    if (runtime.c("beforeNext", current) === false) return;
    const to = visible().find(i => i > current);
    if (to !== undefined) show(to);
  });
  const api = {
    config: { sections: config, quote_id: "popup-test", dyn: (rules || flow) && { quote: { popups: rules && { rules }, flow } } },
    current: () => current, sectionEl: el, answers: () => answers, next, goTo: show,
  };
  const boot = () => runtime.c("boot", api as unknown as LgDynEngineApi);
  const open = (section = "notice", via?: string) => runtime.actions[ACTION_OPEN_POPUP]!({ section, via });
  const close = (arg?: unknown) => runtime.actions[ACTION_CLOSE_POPUP]!(arg);
  const find = (selector: string) => document.querySelector(selector)!;
  return { sandbox, config, document, root, el, runtime, getComputedStyle, emit, enter, leave, answers, next, show, visible, boot, open, close, find };
}

function visit(options: Options = {}) {
  const h = page(options);
  const register = vi.spyOn(h.runtime, "register");
  if (options.late) {
    h.show(1);
    h.boot();
  }
  runInContext(LG_DYN_PACKS.l7!.js, h.sandbox);
  if (options.rules) runInContext(LG_DYN_PACKS["l7-triggers"]!.js, h.sandbox);
  if (!options.late) h.boot();
  expect(register).toHaveBeenCalledWith("l7", expect.any(Object));
  h.enter.mockClear();
  h.leave.mockClear();
  return h;
}

describe("piece 1", () => {
  for (const width of [390, 1280]) {
    for (const action of ["X", "backdrop", "Escape", "Back", "Dismiss", "Continue"]) {
      it(`T474.1-23 P10:R7-420 answer → ${action} ${width}`, () => {
        const h = visit({ width });
        h.runtime.register("on-answer", { answer: () => h.open("notice", "answer") });
        h.runtime.c("answer", "membership", "member");
        expect(!!h.find(openHost), "answer should open notice").toBe(true);
        expect(h.runtime.c("beforeNext", 0), "answer should hold automatic next").toBe(false);
        vi.advanceTimersByTime(500);
        expect(h.next.mock.calls.length, "while open expected zero advances").toBe(0);
        if (action === "Escape") h.document.root.fire("keydown", { key: "Escape" });
        else if (action === "Back") h.runtime.c("back");
        else if (action === "Dismiss") {
          // The button action is normally dispatched by the root's delegated action handler.
          const dismiss = h.find("[data-lg-dyn-close]");
          dismiss.addEventListener("click", () => h.close());
          click(dismiss);
        }
        else click(h.find(action === "X" ? "[data-lg-dyn-popup-x]" :
          action === "backdrop" ? ".lg-dyn-popup-backdrop" :
          "[data-lg-continue] span"));
        vi.runAllTimers();
        const seen = [!!h.find(openHost), h.next.mock.calls.length, !h.el(2).hidden, !h.el(4).hidden].join("/");
        expect(seen, `answer → ${action}: saw open/advances/next/end ${seen}, expected false/1/true/false`).toBe("false/1/true/false");
      });
    }
  }
});

// INT-M17 / L7b-23 records the ruling in int-f9-popup-scratch-saved-as.
import { visit as typed } from "./helpers/dyn-t474-typed";
describe("piece 4",()=>{
  for(const width of [390,1280]){
    it(`T474.1-21 P10:R6B-20 type inside opened popup ${width}`,async()=>{
      const v = await typed({email:true,width});
      await vi.advanceTimersByTimeAsync(1000);
      expect(v.opened()).toBe(true);
      const email="walk@example.org";
      const field=v.find('[data-lg-field="contact_email"]');
      field.value=email;
      field.fire("input");
      field.fire("change");
      v.clickNext("ask");
      await vi.advanceTimersByTimeAsync(250);
      if(v.current()===0) v.clickNext("loader");
      const saved = v.savedAnswers().contact_email;
      expect(saved,"typed email must persist with its popup and question").toMatchObject({section_public_id:"ask",question_id:"email",value:email});
      v.clickNext("finish");
      expect(v.auctions,"typed email must be sent once").toMatchObject([{contact_email:{value:email}}]);
    });
  }
});
