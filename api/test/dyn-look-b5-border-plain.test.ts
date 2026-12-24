// S0's REQUESTS record 3897 (4): a typed border width draws a plain line unless a style is chosen, whatever level holds the width or the
// style. Measured on the button in the editor, Preview, Play and on the page, at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import { lookCss } from "../src/public/leadgen/look/css";
import { ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
/** Runs in the page: style and width of the button's four sides (top, right, bottom, left). */
const read = ({ roots }: { roots: string[] }) => roots.map(root => {
  const g = globalThis as any, own = g.document.querySelector(root), button = own?.matches("button") ? own : own?.querySelector("button");
  if (!button) return null;
  const s = g.getComputedStyle(button);
  return { line: [["Top", "Right", "Bottom", "Left"].map(side => `${s[`border${side}Style`]} ${s[`border${side}Width`]}`)] };
});
async function drawn(o: { saved?: Obj; funnel?: Obj; part?: Obj }): Promise<Record<string, string>> {
  const node = part("part-button", 1) as Obj;
  if (o.part) node.look = { button: o.part };
  const fixture = lookFixture({ parts: [node], theme: { looks: o.saved && { button: o.saved } as never }, funnelLooks: o.funnel && { button: o.funnel } as never });
  const all = await measure([ROOT(node.question_id)], fixture, read as never) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => [where, [...new Set(all[where]?.[0]?.line?.[0] ?? [])].join(", ")]));
}
const WIDTH = { "box.border.width": 3 }, both = (line: string) => [line, line] as const;

describe.skipIf(!hasSqlite)("A typed border width", () => {
  afterAll(closePages);
  it.each<[string, Parameters<typeof drawn>[0], readonly [string, string]]>([
    ["on the part, nothing else", { part: WIDTH }, both("solid 3px")],
    ["in the saved theme, nothing else", { saved: WIDTH }, both("solid 3px")],
    ["on the funnel, nothing else", { funnel: WIDTH }, both("solid 3px")],
    ["with side All and a colour", { part: { ...WIDTH, "box.border.sides": "all", "box.border.colour": "#FF0000" } }, both("solid 3px")],
    ["with one side", { part: { ...WIDTH, "box.border.sides": "bottom" } }, both("solid 0px, solid 3px")],
    ["another one on the computer", { part: { ...WIDTH, "box.border.width@desktop": 5 } }, ["solid 3px", "solid 5px"]],
    ["with a style on the part", { part: { ...WIDTH, "box.border.style": "dashed" } }, both("dashed 3px")],
    ["with the style None", { part: { ...WIDTH, "box.border.style": "none" } }, both("none 0px")],
    ["on the part, the style in the saved theme", { saved: { "box.border.style": "dashed" }, part: WIDTH }, both("dashed 3px")],
    ["on the part, the style on the funnel", { funnel: { "box.border.style": "dotted" }, part: WIDTH }, both("dotted 3px")],
    ["on the part, a style in the theme for the computer only", { saved: { "box.border.style@desktop": "dashed" }, part: WIDTH }, ["solid 3px", "dashed 3px"]],
    ["in the theme, the style on the part", { saved: WIDTH, part: { "box.border.style": "dashed" } }, both("dashed 3px")],
  ])("%s", async (_name, set, [phone, computer]) => {
    const all = await drawn(set);
    console.log("BORDER", _name, JSON.stringify(all));
    for (const where of EVERYWHERE) expect.soft(all[where], where).toBe(where.endsWith("390") ? phone : computer);
  }, 300_000);
  it("no width stored, or 0: no style is written; a width in a state has its line too", () => {
    const css = (look: Obj) => lookCss("#x", { button: look } as never, { desktopMin: "768px" } as never);
    expect(css({ "box.border.colour": "#FF0000" })).not.toContain("border-style");
    expect(css({ "box.border.width": 0 })).not.toContain("border-style");
    expect(css({ "state.hover.border_width": 2 })).toMatch(/:hover\{[^}]*border-style:solid/);
    expect(css({ "state.hover.border_width": 2, "box.border.style": "dashed" })).not.toContain("border-style:solid");
  });
});
