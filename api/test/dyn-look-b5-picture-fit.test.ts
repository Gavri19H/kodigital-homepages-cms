// NT-51b: the fit chosen last is the one drawn. A press on Fit takes the older setting away; before, the older one stayed beside the look
// and won. Picture and picture answers, in the editor, Preview, Play and on the page, at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { mergedLooks, planLookSave, removeLeaf } from "../src/public/leadgen/look/save";
import { ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
const PARTS = [["part-picture", "picture", ".lg-image-block-img"], ["part-picture-answers", "answer_picture", ".lg-card-img"]] as const;
/** Runs in the page: how each picture of the part fills its box. */
const read = ({ roots }: { roots: string[] }) => roots.map(root => {
  const g = globalThis as any, list = [...g.document.querySelectorAll(root)].flatMap((el: any) => [...el.querySelectorAll(".lg-image-block-img,.lg-card-img")]);
  return { fit: [...new Set(list)].map((el: any) => [g.getComputedStyle(el).objectFit]) };
});
const drawn = async (node: Obj) => {
  const all = await measure([ROOT(node.question_id)], lookFixture({ parts: [node, part("part-text", 2) as Obj] }), read as never) as Record<string, (Drawing | null)[]>;
  return EVERYWHERE.map(where => `${where} ${[...new Set((all[where]?.[0]?.fit ?? []).flat())].join(",")}`);
};
const made = (entry: string, old?: string): Obj => {
  const node = part(entry, 1) as Obj;
  node.props = { ...node.props, ...(entry === "part-picture" && { logoMediaId: "check7/option-0.webp" }) };
  if (entry === "part-picture") node.design_overrides = { size: { height: { custom_px: 200, exact: true } } }; // a box the picture has to fill
  else for (const choice of node.choices) choice.imageMediaId = "hero.webp";
  delete node.props.image_fit;
  if (old) node.props.image_fit = old;
  return node;
};
/** The part as the look panel stores it after Fit was set to this. */
const pressed = (node: Obj, role: string, fit: string | null): Obj => {
  const plan = planLookSave({ scope: "part", targetId: node.question_id, current: { section: { content_json: { components: [node] } }, nodePath: [0] }, rows: MAP_ROWS, role: role as never, changes: { "box.fit": fit } as never });
  const next = structuredClone(node);
  next.look = mergedLooks(node.look, plan.looks);
  for (const field of plan.clear) removeLeaf(next, field.path);
  return next;
};

describe.skipIf(!hasSqlite)("The fit chosen last is drawn", () => {
  afterAll(closePages);
  it.each(PARTS.flatMap(([entry, role]) => [["cover", "contain"], ["contain", "cover"]].map(([old, now]) => [entry, role, old!, now!] as const)))("%s (%s): older setting %s, then the look %s", async (entry, role, old, now) => {
    const before = made(entry, old), after = pressed(before, role, now);
    // Picture answers keep the older setting beside the look (no map row: it does nothing on cropped cards); the look is drawn all the same.
    expect(after.props.image_fit).toBe(entry === "part-picture" ? undefined : old);
    expect.soft(await drawn(before)).toEqual(EVERYWHERE.map(where => `${where} ${old}`));
    expect.soft(await drawn(after)).toEqual(EVERYWHERE.map(where => `${where} ${now}`));
  }, 300_000);
  // Saved before the press took the older setting away. The record doesn't say which came last: the look is drawn.
  it.each(PARTS.flatMap(([entry, role]) => [["cover", "contain"], ["contain", "cover"]].map(([old, now]) => [entry, role, old!, now!] as const)))("%s (%s): both stored, older %s and look %s: the look is drawn", async (entry, role, old, now) => {
    expect(await drawn({ ...made(entry, old), look: { [role]: { "box.fit": now } } })).toEqual(EVERYWHERE.map(where => `${where} ${now}`));
  }, 300_000);
  it.each(PARTS)("%s (%s): the older setting alone is drawn as before", async entry => {
    expect(await drawn(made(entry, "contain"))).toEqual(EVERYWHERE.map(where => `${where} contain`));
  }, 300_000);
});
