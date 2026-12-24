// The Continue button's own old "Space above and below", as a person sees it: the distance from the button to the part above and below it.
// A funnel's space on the button, on the slot around it or on both must leave that distance as it is on the page without any funnel look:
// not lost, and not counted twice (once on the button, once on its slot). The neighbours hold their own slots at 0, so only the button's space counts.
import { afterAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import type { Looks } from "../src/public/leadgen/look/shape";
import { distancesOf } from "./helpers/dyn-look-distance";
import { closePages, part, WIDTHS } from "./helpers/dyn-look-p05-draw";

type Obj = Record<string, any>;
const FUNNEL = { "place.above": 4, "place.below": 4 };
const FUNNELS: [string, Looks | undefined][] = [["no look", undefined], ["button", { button: FUNNEL } as Looks], ["slot", { slot: FUNNEL } as Looks], ["both", { button: FUNNEL, slot: FUNNEL } as Looks]];
const button = (step?: string): Obj => { const node = part("part-button", 1) as Obj; return { ...node, props: { ...node.props, dyn: step ? { spacing: { space_above_below: step } } : {} } }; };
afterAll(closePages);

it.each([["None", "none"], ["Medium", "m"], ["Extra large", "xl"], ["not set", undefined]])("%s: the distance above and below stays beside a space of the funnel's, at 390 and 1280", async (name, step) => {
  const seen: Record<string, string[][]> = {};
  for (const [who, looks] of FUNNELS) {
    seen[who] = await distancesOf(button(step), looks);
    seen[who].forEach((d, i) => console.log(`distance ${name} | funnel: ${who} | ${WIDTHS[i]} | above ${d[0]} below ${d[1]} | button ${d[2]} | slot ${d[3]}`));
  }
  const between = (who: string) => seen[who]!.map(d => d.slice(0, 2));
  expect(between("no look").flat(), "all three parts are drawn").not.toContain("none");
  if (step) expect(Object.fromEntries(FUNNELS.map(([who]) => [who, between(who)]))).toEqual(Object.fromEntries(FUNNELS.map(([who]) => [who, between("no look")])));
}, 240_000);
