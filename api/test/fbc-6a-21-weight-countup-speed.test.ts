import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as highlight from "../src/public/leadgen/dynamic/highlight";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { countUpEase, countUpInTurn, countUpText, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { parseDom } from "./helpers/leadgen-visible-paint";

beforeAll(() => registerDynamicLanes([l3, highlight]));
afterAll(__resetDynamicRegistryForTests);
afterEach(() => vi.unstubAllGlobals());

const headline = { type: "QuestionHeadline", question_id: "title", props: { text: "Count to 100" } };
const bigNumber = { type: "BigNumber", question_id: "total", props: { number: { num: 100 } } };

function withDyn(node: DynamicComponentNode, dyn: Record<string, unknown>) {
  return { ...node, props: { ...node.props, dyn } };
}

describe("Headline Weight", () => {
  it.each([["regular", "400"], ["bold", "700"], ["extra_bold", "800"]])(
    "saves %s and renders font-weight %s on the headline itself", (weight, css) => {
      const node = withDyn(headline, { text_look: { weight } });
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      const [root] = parseDom(renderComponent(node, design));
      expect(root?.tag).toBe("h1");
      expect(root?.inline.get("font-weight")).toBe(css);
    },
  );

  it("preserves the renderer's HTML and public config for an absent weight or Theme", () => {
    for (const dyn of [{}, { text_look: {} }, { text_look: { weight: "theme" } }]) {
      const node = withDyn(headline, dyn);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(renderComponent(node, design)).toBe(renderComponent(headline, design));
      expect(toPublicComponent(node)).toStrictEqual(toPublicComponent(headline));
    }
  });

  it("combines Weight with the existing band and preserves the band bytes for Theme", () => {
    const band = { look: "band" };
    const html = renderComponent(withDyn(headline, { text_look: band }), design);
    expect(renderComponent(withDyn(headline, { text_look: { ...band, weight: "theme" } }), design)).toBe(html);
    const [root] = parseDom(renderComponent(withDyn(headline, { text_look: { ...band, weight: "bold" } }), design));
    expect(Object.fromEntries(root!.inline)).toEqual({ ...Object.fromEntries(parseDom(html)[0]!.inline), "font-weight": "700" });
  });

  it("rejects an unknown weight and a weight on Subheadline at the saved field", () => {
    for (const [type, weight] of [["QuestionHeadline", "heavy"], ["Subheadline", "bold"]] as const) {
      const base = { ...headline, type };
      const node = withDyn(base, { text_look: { weight } });
      expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.dyn.text_look.weight",
      }));
      expect(renderComponent(node, design)).toBe(renderComponent(base, design));
    }
  });
});

describe("Count-up Speed", () => {
  it.each([headline, bigNumber])("saves and projects Speed in the existing count_up group on $type", part => {
    const custom = { from: 7, seconds: 2, in_turn: true };
    for (const [options, nonDefaults] of [[{}, {}], [{ from: 0, seconds: 1.5, in_turn: false }, {}], [custom, custom]] as const) {
      const before = toPublicComponent(withDyn(part, { count_up: options }));
      for (const speed of ["slows_end", "steady"]) {
        const node = withDyn(part, { count_up: { ...options, speed } });
        expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
        const config = toPublicComponent(node);
        if (speed === "slows_end") expect(JSON.stringify(config)).toBe(JSON.stringify(before));
        else expect(config.dyn?.count_up).toStrictEqual({ on: true, ...nonDefaults, speed });
      }
    }
  });

  it("keeps absent, unknown-only and invalid-only groups off, and preserves valid sibling fields", () => {
    expect(toPublicComponent(headline).dyn).toBeUndefined();
    for (const options of [{ unknown: true }, { speed: "fast" }]) {
      const node = withDyn(headline, { count_up: options });
      expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.dyn.count_up." + Object.keys(options)[0],
      }));
      expect(toPublicComponent(node).dyn).toBeUndefined();
    }
    const mixed = withDyn(headline, { count_up: { speed: "fast", seconds: 2 } });
    expect(toPublicComponent(mixed).dyn?.count_up).toStrictEqual({ on: true, seconds: 2 });
  });

  // a1019481 weights the starting value by the remaining fraction directly.
  // The extra decimal places make a round trip through 1 - eased observable.
  const text = "Score 50.000000000000000";
  const tokens = parseNumberTokens(text);
  const from = -50;
  const chain = ["At 40", " then 100 units"].map(original => ({ original, tokens: parseNumberTokens(original) }));
  function chainAt(value: number) {
    return value < 40 ? [`At ${value.toFixed(0)}`, ""] : [chain[0]!.original, ` then ${value.toFixed(0)} units`];
  }

  it("keeps each default and Slows at the end frame identical to the original quadratic", () => {
    for (let tenth = 1; tenth <= 9; tenth++) {
      const progress = tenth / 10;
      const remaining = (1 - progress) ** 2;
      const eased = countUpEase(progress);
      expect(eased).toBe(1 - remaining);
      expect(countUpEase(progress, "slows_end")).toBe(eased);
      const expected = "Score " + (from * remaining + tokens[0]!.value * eased).toFixed(15);
      for (const speed of [undefined, "slows_end"] as const) {
        expect(countUpText(text, tokens, from, progress, speed)).toBe(expected);
        expect(countUpInTurn(chain, 0, progress, speed)).toEqual(chainAt(100 * eased));
      }
    }
  });

  it("counts at linear progress in both modes for Steady", () => {
    for (let tenth = 1; tenth <= 9; tenth++) {
      const progress = tenth / 10;
      const value = from * (1 - progress) + tokens[0]!.value * progress;
      expect(countUpText(text, tokens, from, progress, "steady")).toBe("Score " + value.toFixed(15));
      expect(countUpInTurn(chain, 0, progress, "steady")).toEqual(chainAt(100 * progress));
      expect(countUpEase(progress, "steady")).toBe(progress);
    }
  });

  it.each([false, true])("uses the projected Steady speed on the animation clock (in_turn=%s)", async inTurn => {
    const component = toPublicComponent(withDyn(headline, { count_up: { seconds: 1, in_turn: inTurn, speed: "steady" } }));
    const host = { dataset: {}, querySelectorAll: () => [], removeEventListener() {} };
    const textNode = { data: headline.props.text };
    const { countUpHooks } = await vi.importActual<{ countUpHooks: {
      decorateComponent(part: typeof component, element: typeof host): void;
      screenEnter(index: number, section: object, root: { contains(el: unknown): boolean }): void;
      screenLeave(index: number): void;
    } }>("../src/public/leadgen/dynamic/l3/client/count-up");
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("document", { createTreeWalker() {
      const nodes = [textNode].values();
      return { nextNode: () => nodes.next().value ?? null };
    } });
    let frame: (time: number) => void;
    vi.stubGlobal("requestAnimationFrame", (draw: typeof frame) => { frame = draw; return 1; });
    countUpHooks.decorateComponent(component, host);
    countUpHooks.screenEnter(0, {}, { contains: el => el === host });
    frame!(0);
    frame!(500);
    expect(textNode.data).toBe("Count to 50");
    frame!(1000);
    expect(textNode.data).toBe(headline.props.text);
    countUpHooks.screenLeave(0);
  });
});
