// L6a-26 (K6a-34, K6a-37): part-scratch › Content › "Under the cover" (Text /
// Picture / Parts I add) and › Style › "Size" (Small / Medium / Full width).
// Real save gate, real public config, real server markup and the BUILT l3-scratch
// pack in a mini DOM with a canvas stand-in (as test/dyn-g-t5-scratch.test.ts).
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
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const text = (id: string): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: "75% off" } });
const picture = (id: string): Node => ({ type: "ImageBlock", question_id: id, props: { logoMediaId: `pictures/${id}.jpg` } }) as Node;
const stack = (children: Node[], scratch?: Fields): Node =>
  ({ type: "Stack", question_id: "card", children, props: { ...(scratch && { dyn: { scratch } }) } }) as Node;
const all = () => [picture("cover"), text("gift"), picture("prize")];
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

describe("K6a-34 / K6a-37 save gate and published config", () => {
  it("publishes Text, Picture, Small and Medium; Parts I add and Full width are today and publish nothing", () => {
    const node = stack(all(), { cover: "picture", under_cover: "picture", size: "small" });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "picture", under_cover: "picture", size: "small" } });
    const textNode = stack(all(), { cover: "accent", under_cover: "text", size: "medium" });
    expect(errors(textNode)).toEqual([]);
    expect(toPublicComponent(textNode).dyn).toEqual({ scratch: { cover: "accent", under_cover: "text", size: "medium" } });
    const today = stack(all(), { cover: "accent", under_cover: "parts_i_add", size: "full_width" });
    expect(errors(today)).toEqual([]);
    expect(toPublicComponent(today).dyn).toEqual({ scratch: { cover: "accent" } });
  });

  it("refuses Picture without a picture that is not the cover, Text without a text part, and unknown values", () => {
    const path = (node: Node) => errors(node).map(e => e.path.replace("components[0].props.dyn.scratch.", ""));
    const onePicture = stack([picture("cover"), text("gift")], { cover: "picture", under_cover: "picture" });
    expect(path(onePicture)).toEqual(["under_cover"]);
    expect(errors(onePicture)[0]!.message).toBe("Add a picture under the cover (not the cover picture) to show a picture.");
    expect(toPublicComponent(onePicture).dyn).toEqual({ scratch: { cover: "picture" } });
    expect(path(stack([text("gift")], { cover: "accent", under_cover: "picture" }))).toEqual(["under_cover"]);
    // With a colour cover the first picture is under the cover.
    expect(errors(stack([picture("prize")], { cover: "accent", under_cover: "picture" }))).toEqual([]);
    const noText = stack([picture("prize")], { cover: "accent", under_cover: "text" });
    expect(path(noText)).toEqual(["under_cover"]);
    expect(errors(noText)[0]!.message).toBe("Add a text part under the cover to show text.");
    expect(path(stack(all(), { cover: "accent", under_cover: "video" }))).toEqual(["under_cover"]);
    expect(errors(stack(all(), { cover: "accent", size: "large" }))[0]!.message).toBe("Choose Small, Medium or Full width for the size.");
  });
});

function card(node: Node) {
  const document = miniDocument(`<html><head></head><body><section>${renderComponent(node, defaultFunnelDesign)}</section></body></html>`);
  function wire(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    return Object.assign(el, {
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400 }),
      getContext: () => (el.tagName === "CANVAS" ? new Proxy({}, { get: (_t, key) => key === "measureText" ? () => ({ width: 1 }) : () => {} }) : null),
      setPointerCapture() {},
      ...(el.tagName === "IMG" && { complete: true, naturalWidth: 600, naturalHeight: 400 }),
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const getComputedStyle = () => ({
    color: "rgb(0, 0, 0)", position: "static", fontSize: "16px", fontFamily: "Inter", transitionDuration: "0.4s", getPropertyValue: () => "",
  });
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void }[] = [];
  const sandbox = createContext({
    document, getComputedStyle, devicePixelRatio: 1, Math, matchMedia: () => ({ matches: false }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), actions: { [ACTION_OPEN_POPUP]: vi.fn() } },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-scratch"]!.js, sandbox);
  const host = document.querySelector('[data-question-id="card"]')!;
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host);
  const cover = () => host.querySelector("[data-lg-scratch-cover]")!;
  const shown = () => ["cover", "gift", "prize"].filter(id => {
    for (let at: MiniNode | null = host.querySelector(`[data-question-id="${id}"]`); at && at !== host; at = at.parentNode) {
      if (at.hidden) return false;
    }
    return true;
  });
  const reveal = () => cover().fire("keydown", { key: "Enter" });
  return { host, cover, shown, reveal };
}

describe("K6a-34 / K6a-37 on the page (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("Under the cover shows only those parts after the reveal", () => {
    const cases: [Fields, string[]][] = [
      [{ cover: "picture", under_cover: "text" }, ["gift"]],
      [{ cover: "picture", under_cover: "picture" }, ["prize"]],
      [{ cover: "picture", under_cover: "parts_i_add" }, ["gift", "prize"]],
      [{ cover: "picture" }, ["gift", "prize"]],
      // A colour cover: every own picture is under it ("cover" is only this picture's id).
      [{ cover: "accent", under_cover: "picture" }, ["cover", "prize"]],
      [{ cover: "accent", under_cover: "text" }, ["gift"]],
      [{ cover: "accent" }, ["cover", "gift", "prize"]],
    ];
    for (const [scratch, visible] of cases) {
      const ui = card(stack(all(), scratch));
      ui.reveal();
      vi.advanceTimersByTime(1000);
      expect(ui.shown(), JSON.stringify(scratch)).toEqual(visible);
    }
  });

  it("Small and Medium centre the card at 60 % and 80 %; the cover fills the card box", () => {
    for (const [size, width] of [["small", "60%"], ["medium", "80%"]] as const) {
      const ui = card(stack(all(), { cover: "accent", size }));
      expect(ui.host.style.width).toBe(width);
      expect(ui.host.style.marginLeft).toBe("auto");
      expect(ui.host.style.marginRight).toBe("auto");
      expect(ui.cover().style.cssText).toContain("position:absolute;inset:0;z-index:2;width:100%;height:100%");
    }
  });

  it("Full width and absent leave the host as today", () => {
    for (const scratch of [{ cover: "accent", size: "full_width" }, { cover: "accent" }]) {
      const ui = card(stack(all(), scratch));
      expect(Object.keys(ui.host.style)).toEqual(["position"]);
      expect(ui.shown()).toEqual(["cover", "gift", "prize"]);
    }
  });
});
