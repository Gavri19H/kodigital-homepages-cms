// The Continue button's own old "Space above and below" counts before a space the funnel gives the button, its slot, or both.
// The first cases read the looks the page is drawn from; the last ones measure the drawn page (they need a browser).
import { afterAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import type { Looks } from "../src/public/leadgen/look/shape";
import { closePages, measureDocs, part, PROPS, ROOT, WIDTHS, type Drawing } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const FUNNEL = { "place.above": 4, "place.below": 4 };
const LEVELS: [string, Looks][] = [["the button alone", { button: FUNNEL } as Looks], ["the slot alone", { slot: FUNNEL } as Looks], ["both", { button: FUNNEL, slot: FUNNEL } as Looks]];
const button = (step?: string, look?: Obj): Obj => { const node = part("part-button", 1) as Obj; return { ...node, props: { ...node.props, dyn: step ? { spacing: { space_above_below: step } } : {} }, ...(look && { look }) }; };
const STEPS: [string, unknown][] = [["none", 0], ["xs", "xs"], ["xl", "xl"]];

describe.each(["funnel", "saved"] as const)("from the %s's looks", level => {
  it.each(STEPS)("%s is lifted onto the element the funnel names, the button; nothing is lifted where nothing competes", (step, value) => {
    const own = (looks: Looks) => (nodesWithOldLooks([button(step)], { [level]: looks })[0] as Obj).look;
    expect(own(LEVELS[0]![1]).button).toEqual({ "place.above": value, "place.below": value });
    expect(own(LEVELS[2]![1]).button).toEqual({ "place.above": value, "place.below": value });
    expect(own(LEVELS[1]![1])?.button).toBeUndefined();
    expect(own({ headline: FUNNEL } as Looks)).toBeUndefined();
  });
  it("only the edge the funnel names is lifted; a space of the button's own look stays; a button without the old field takes the funnel's", () => {
    const own = (node: Obj, looks: Looks) => (nodesWithOldLooks([node], { [level]: looks })[0] as Obj).look;
    expect(own(button("xl"), { button: { "place.above": 4 } } as Looks).button).toEqual({ "place.above": "xl" });
    expect(own(button("xl", { button: { "place.above": 12 } }), LEVELS[0]![1]).button).toEqual({ "place.above": 12, "place.below": "xl" });
    expect(own(button(), LEVELS[0]![1])).toBeUndefined();
  });
});

afterAll(closePages);
const margins = async (node: Obj, funnelLooks?: Looks): Promise<string[][]> => {
  const { page } = await drawFourPlaces(lookFixture({ parts: [part("part-text", 2), node], funnelLooks }), 390);
  const drawn = Object.values(await measureDocs([ROOT(node.question_id)], { page })) as (Drawing | null)[][];
  return drawn.map(([d]) => { const cells = Object.entries(d!).find(([key]) => /lg-continue/.test(key))![1]![0]!; return ["margin-top", "margin-bottom"].map(p => cells[PROPS.indexOf(p)]!); });
};
it.each(LEVELS)("drawn at 390 and 1280: XL on the button stays XL beside a space the funnel gives %s", async (_name, looks) => {
  const own = await margins(button("xl"));
  expect(own).toHaveLength(WIDTHS.length);
  expect(await margins(button("xl"), looks)).toEqual(own);
  if (looks.button) expect(await margins(button(), looks), "the funnel's space reaches a button without one").not.toEqual(await margins(button()));
}, 240_000);
