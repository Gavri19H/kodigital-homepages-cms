import { afterAll, expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";

// B4 (CONTRACT §8): an explicit Yes/No "Side by side" draws side by side in every theme.
vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
ensureDynamicRegistered();
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
const group = dynOptionGroups().find(def => def.key === "choice_look")!;
const { css } = await vi.importActual<{ css: string }>("../src/public/leadgen/dynamic/l2/client/choice-look");
const card = resolveTokens(defaultFunnelDesign, { button_defaults: { layout: "card", selected: "mark" } }).design as typeof defaultFunnelDesign;
const yesNo = (dyn?: object) => ({ type: "TwoButtonYesNo", question_id: "q_yes", props: { question: "Ready?", ...(dyn && { dyn }) } });

it("explicit side_by_side draws two columns under a card theme; absent look unchanged", () => {
  const value = { look: "side_by_side" };
  const node = yesNo({ choice_look: value });
  expect(group.serverAttrs!(value, node)).toEqual({ "data-l2-look": "side_by_side" });
  // The card theme stacks the pair through --lg-cols:1; the marked look sets the tracks it reads first.
  expect(renderComponent(node as never, card)).toContain('data-l2-look="side_by_side"');
  expect(renderComponent(node as never, card)).toContain("--lg-cols:1");
  expect(css).toContain('.lg-yesno[data-l2-look="side_by_side"]{--lg-tracks:repeat(2,minmax(0,1fr))}');
  // Nothing stored: no marker, the drawing stays as today.
  expect(renderComponent(yesNo() as never, card)).not.toContain("data-l2-look");
  expect(group.serverAttrs!({ look: "pills" }, yesNo({ choice_look: { look: "pills" } }))).toEqual({});
});
