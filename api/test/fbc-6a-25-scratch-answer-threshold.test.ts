// L6a-25 (K6a-38, K6a-40): part-scratch › Animation › "Opens fully when scratched"
// (a whole percentage; absent = 50 = today) and › Action › "Saved as" (the reveal is
// sent as the one moment `scratch_revealed` from shared/moments.ts). Real save gate,
// real public config, real server markup and the BUILT l3-scratch pack in a mini DOM
// with a canvas stand-in, driven the way test/dyn-g-t5-scratch.test.ts drives it.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const stack = (scratch?: Fields): Node => ({
  type: "Stack", question_id: "card", children: [{ type: "TextBlock", question_id: "gift", props: { role: "body", text: "75%" } }],
  props: { ...(scratch && { dyn: { scratch: { cover: "success", ...scratch } } }) },
}) as Node;
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

describe("K6a-38 / K6a-40 save gate and published config", () => {
  it("publishes a set percentage other than 50 and the Saved as name", () => {
    const node = stack({ reveal_at_percent: 30, saved_as: "Gift revealed" });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "success", reveal_at_percent: 30, saved_as: "Gift revealed" } });
    const half = stack({ reveal_at_percent: 50, saved_as: "" });
    expect(errors(half)).toEqual([]);
    expect(toPublicComponent(half).dyn).toEqual({ scratch: { cover: "success" } });
    for (const n of [10, 90]) expect(errors(stack({ reveal_at_percent: n }))).toEqual([]);
  });

  it("refuses 5, 95.5, a typed number and a 65-character name with plain messages", () => {
    for (const bad of [5, 95.5, 91, "30"]) {
      const found = errors(stack({ reveal_at_percent: bad }));
      expect(found.map(e => e.path)).toEqual(["components[0].props.dyn.scratch.reveal_at_percent"]);
      expect(found[0]!.message).toBe("Opens fully when scratched must be a whole percentage from 10 to 90.");
    }
    const long = errors(stack({ saved_as: "x".repeat(65) }));
    expect(long.map(e => e.path)).toEqual(["components[0].props.dyn.scratch.saved_as"]);
    expect(long[0]!.message).toBe("Use up to 64 characters for Saved as.");
    expect(errors(stack({ saved_as: "x".repeat(64) }))).toEqual([]);
    expect(errors(stack({ saved_as: 3 })).map(e => e.path)).toEqual(["components[0].props.dyn.scratch.saved_as"]);
  });

  it("uses the one moment list (moment owned by lane 9b)", () => {
    expect(DYN_MOMENTS).toContain("scratch_revealed");
  });
});

// Real server markup in a small DOM; a 300x400 card has 25 x 34 = 850 cells of 12 px.
function card(node: Node) {
  const box = { width: 300, height: 400 };
  const document = miniDocument(`<html><head></head><body><section>${renderComponent(node, defaultFunnelDesign)}</section></body></html>`);
  function wire(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    return Object.assign(el, {
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      getBoundingClientRect: () => ({ left: 10, top: 20, right: 10 + box.width, bottom: 20 + box.height, ...box }),
      getContext: () => (el.tagName === "CANVAS" ? new Proxy({}, { get: (_t, key) => key === "measureText" ? () => ({ width: 1 }) : () => {} }) : null),
      setPointerCapture() {},
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const getComputedStyle = () => ({
    color: "rgb(0, 0, 0)", position: "static", fontSize: "16px", fontFamily: "Inter", transitionDuration: "0.4s", getPropertyValue: () => "",
  });
  const emit = vi.fn();
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void }[] = [];
  const sandbox = createContext({
    document, getComputedStyle, devicePixelRatio: 1, Math, matchMedia: () => ({ matches: false }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), actions: { [ACTION_OPEN_POPUP]: vi.fn() }, emit },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-scratch"]!.js, sandbox);
  const host = document.querySelector('[data-question-id="card"]')!;
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host);
  const cover = () => host.querySelector("[data-lg-scratch-cover]")!;
  const revealed = () => cover().hasAttribute("data-lg-scratch-revealed");
  // Scratch whole rows from the top (36 px apart): 100, 175, 250, 325, 400, 475 ... of 850 cells.
  const rows = (from: number, to: number) => {
    for (let row = from; row < to; row++) {
      const y = 18 + row * 36;
      cover().fire("pointerdown", { clientX: 10, clientY: y + 20, pointerId: 1 } as never);
      cover().fire("pointermove", { clientX: 310, clientY: y + 20, pointerId: 1 } as never);
      cover().fire("pointerup");
    }
  };
  return { cover, revealed, rows, emit };
}

describe("K6a-38 / K6a-40 on the page (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("a card set to 30 opens at 30 % scratched, not before", () => {
    const ui = card(stack({ reveal_at_percent: 30 }));
    ui.rows(0, 3); // 250 of 850 cells: 29.4 %
    expect(ui.revealed()).toBe(false);
    ui.rows(3, 4); // 325 of 850: 38.2 %
    expect(ui.revealed()).toBe(true);
  });

  it("absent still opens at half", () => {
    const ui = card(stack({}));
    ui.rows(0, 4); // 38.2 %
    expect(ui.revealed()).toBe(false);
    ui.rows(4, 5); // 47.1 %
    expect(ui.revealed()).toBe(false);
    ui.rows(5, 6); // 55.9 %
    expect(ui.revealed()).toBe(true);
  });

  it("Saved as sends scratch_revealed once at reveal with the part and the name", () => {
    const ui = card(stack({ saved_as: "Gift revealed" }));
    ui.rows(0, 2);
    expect(ui.emit).not.toHaveBeenCalled();
    ui.cover().fire("keydown", { key: "Enter" });
    expect(ui.emit).toHaveBeenCalledTimes(1);
    expect(ui.emit).toHaveBeenCalledWith("scratch_revealed", { part: "card", saved_as: "Gift revealed" });
    ui.rows(0, 11);
    ui.cover().fire("keydown", { key: "Enter" });
    vi.advanceTimersByTime(2000);
    expect(ui.emit).toHaveBeenCalledTimes(1);
  });

  it("a card without the keys emits nothing", () => {
    const ui = card(stack({}));
    ui.cover().fire("keydown", { key: "Enter" });
    vi.advanceTimersByTime(2000);
    expect(ui.revealed()).toBe(true);
    expect(ui.emit).not.toHaveBeenCalled();
  });
});
