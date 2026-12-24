// R7-084: corners set as a look cut the picture as the older settings do, in the editor and on the page, at 390 and 1280.
// Measured on the box and on the picture: the corner, and whether what stands past it is cut off.
import { afterAll, describe, expect, it } from "vitest";
import { ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
/** Runs in the page: the box and the picture of the part, each with its corners and what it does with the rest. */
const read = ({ roots }: { roots: string[] }) => roots.map(root => {
  const g = globalThis as any, list = [...g.document.querySelectorAll(root)].flatMap((el: any) => [el, ...el.querySelectorAll("*")]);
  return { all: [...new Set(list)].filter((el: any) => /lg-image-block/.test(el.className)).map((el: any) => {
    const s = g.getComputedStyle(el);
    return [`${el.matches("img,video") ? "picture" : "box"} ${s.borderTopLeftRadius} ${s.borderBottomRightRadius} ${s.overflowX} ${s.overflowY}`];
  }) };
});
async function drawn(set: Obj): Promise<Record<string, string[]>> {
  const node = part("part-picture", 1) as Obj;
  node.props = { ...node.props, logoMediaId: "check7/option-0.webp", dyn: { ...node.props?.dyn, ...set.dyn } };
  if (set.design) node.design_overrides = set.design;
  if (set.look) node.look = { picture: set.look };
  const all = await measure([ROOT(node.question_id)], lookFixture({ parts: [node, part("part-text", 2) as Obj] }), read as never) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => [where, (all[where]?.[0]?.all ?? []).map(v => v[0]!)]));
}

describe.skipIf(!hasSqlite)("Corners of a Picture cut it", () => {
  afterAll(closePages);
  it.each<[string, Obj, Obj]>([
    ["Corner radius 24", { dyn: { picture_radius_px: 24 } }, { "box.corners.all": 24 }],
    ["Corners Round", { design: { corners: "pill" } }, { "box.corners.all": 20 }],
    ["Corners Sharp", { design: { corners: "sharp" } }, { "box.corners.all": 0 }],
  ])("%s: the look draws the box and the picture as the older setting", async (name, old, look) => {
    const before = await drawn(old), now = await drawn({ look }), plain = await drawn({});
    console.log("CORNERS", name, JSON.stringify({ plain: plain["page 390"], before, now }));
    for (const where of EVERYWHERE) {
      expect(now[where]!.filter(t => t.startsWith("box ")), where).toHaveLength(1);
      expect.soft(now[where]!.find(t => t.startsWith("box ")), where).toMatch(/hidden hidden$/);
      expect.soft(now[where], where).toEqual(before[where]);
    }
  }, 300_000);
  it("a picture with another look keeps its box open", async () => {
    const plain = await drawn({}), now = await drawn({ look: { "place.above": 24 } });
    for (const where of EVERYWHERE) expect(now[where], where).toEqual(plain[where]);
  }, 300_000);
});
