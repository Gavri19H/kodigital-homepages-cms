// The space around a part as a person sees it: the distance to the part above and below it on the visitor's page. A margin alone doesn't tell:
// beside a funnel's look the same space can stand on the box around the part, and its own margin is 0 then.
import type { Looks } from "../../src/public/leadgen/look/shape";
import { measureDocs, part } from "./dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./dyn-look-places";

type Obj = Record<string, any>;
const NONE = { "place.above": 0, "place.below": 0 };
/** The neighbours hold their own space at 0, on the words and on the box around them, so only the part's own space counts. */
const beside = (serial: number): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, role: "body" }, look: { slot: NONE, body_text: NONE } }; };
/** In the page. [above, below, the part's margins, its box's margins], in px; "none" where the page doesn't draw it. */
const distances = ({ roots }: { roots: string[] }) => {
  const w = globalThis as any, box = (e: any) => e && e.getClientRects().length ? e.getBoundingClientRect() : null;
  const [above, own, below] = roots.map(r => w.document.querySelector(r)), drawn = own && (own.matches(".lg-continue") ? own : own.querySelector(".lg-continue") ?? own), b = box(drawn), slot = own?.closest(".lg-el");
  const margins = (e: any) => { if (!e) return "none"; const css = w.getComputedStyle(e); return css.marginTop + " " + css.marginBottom; }, px = (n: number) => String(Math.round(n));
  const a = box(above), c = box(below);
  return [{ distance: [[a && b ? px(b.top - a.bottom) : "none", b && c ? px(c.top - b.bottom) : "none", margins(drawn), margins(slot)]] }];
};
/** At 390 and at 1280. */
export async function distancesOf(node: Obj, funnelLooks?: Looks): Promise<string[][]> {
  const parts = [beside(8002), node, beside(8003)], { page } = await drawFourPlaces(lookFixture({ parts, funnelLooks }), 390);
  const read = await measureDocs(parts.map(p => `[data-question-id="${p.question_id}"], [data-lg-dyn-id="${p.question_id}"]`), { page }, distances as never);
  return Object.values(read).map(d => (d as Obj[])[0]!.distance[0]);
}
