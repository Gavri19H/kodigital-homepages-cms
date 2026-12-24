// The Continue button's own old "Space above and below", as a person sees it: the distance from the button to the part above and below it.
// A funnel's space on the button, on the slot around it or on both must leave that distance as it is on the page without any funnel look:
// not lost, and not counted twice (once on the button, once on its slot). The neighbours hold their own slots at 0, so only the button's space counts.
import { afterAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import type { Looks } from "../src/public/leadgen/look/shape";
import { closePages, measureDocs, part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const FUNNEL = { "place.above": 4, "place.below": 4 };
const FUNNELS: [string, Looks | undefined][] = [["no look", undefined], ["button", { button: FUNNEL } as Looks], ["slot", { slot: FUNNEL } as Looks], ["both", { button: FUNNEL, slot: FUNNEL } as Looks]];
const beside = (serial: number): Obj => ({ ...part("part-text", serial) as Obj, look: { slot: { "place.above": 0, "place.below": 0 } } });
const button = (step?: string): Obj => { const node = part("part-button", 1) as Obj; return { ...node, props: { ...node.props, dyn: step ? { spacing: { space_above_below: step } } : {} } }; };
/** [above, below, the button's margins, its slot's margins], in px; "none" where the page doesn't draw the part. */
const distances = ({ roots }: { roots: string[] }) => {
  const w = globalThis as any, box = (e: any) => e && e.getClientRects().length ? e.getBoundingClientRect() : null;
  const [above, own, below] = roots.map(r => w.document.querySelector(r)), button = own && (own.matches(".lg-continue") ? own : own.querySelector(".lg-continue")), b = box(button), slot = own?.closest(".lg-el");
  const margins = (e: any) => { if (!e) return "none"; const css = w.getComputedStyle(e); return css.marginTop + " " + css.marginBottom; }, px = (n: number) => String(Math.round(n));
  const a = box(above), c = box(below);
  return [{ distance: [[a && b ? px(b.top - a.bottom) : "none", b && c ? px(c.top - b.bottom) : "none", margins(button), margins(slot)]] }];
};
const measured = async (node: Obj, funnelLooks?: Looks): Promise<string[][]> => {
  const parts = [beside(2), node, beside(3)], { page } = await drawFourPlaces(lookFixture({ parts, funnelLooks }), 390);
  const read = await measureDocs(parts.map(p => `[data-question-id="${p.question_id}"], [data-lg-dyn-id="${p.question_id}"]`), { page }, distances as never);
  return Object.values(read).map(d => (d as Obj[])[0]!.distance[0]);
};
afterAll(closePages);

it.each([["None", "none"], ["Medium", "m"], ["Extra large", "xl"], ["not set", undefined]])("%s: the distance above and below stays beside a space of the funnel's, at 390 and 1280", async (name, step) => {
  const seen: Record<string, string[][]> = {};
  for (const [who, looks] of FUNNELS) {
    seen[who] = await measured(button(step), looks);
    seen[who].forEach((d, i) => console.log(`distance ${name} | funnel: ${who} | ${WIDTHS[i]} | above ${d[0]} below ${d[1]} | button ${d[2]} | slot ${d[3]}`));
  }
  const between = (who: string) => seen[who]!.map(d => d.slice(0, 2));
  expect(between("no look").flat(), "all three parts are drawn").not.toContain("none");
  if (step) expect(Object.fromEntries(FUNNELS.map(([who]) => [who, between(who)]))).toEqual(Object.fromEntries(FUNNELS.map(([who]) => [who, between("no look")])));
}, 240_000);
it("a space the funnel gives for phones or computers alone lifts nothing", () => {
  for (const width of ["@phone", "@desktop"]) expect((nodesWithOldLooks([button("xl")], { funnel: { button: { ["place.above" + width]: 4 } } as Looks })[0] as Obj).look).toBeUndefined();
});
