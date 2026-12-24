// Card 009 (3) (REQUESTS records 3010 and 3012): what is stored around a picture (space above and below, left and right, a move)
// counts once, whatever box the picture stands in. Page and editor, 390 and 1280.
import { afterAll, describe, expect, it, vi } from "vitest";
import { ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
// The test's own site has no logo, and without one the part draws words instead of a picture.
vi.mock("../src/leadgen/branding", async actual => {
  const real = await actual<typeof import("../src/leadgen/branding")>(), logo = { logo_url: "/media/logo.webp" };
  return { ...real,
    resolveSiteBranding: async (...a: Parameters<typeof real.resolveSiteBranding>) => ({ ...await real.resolveSiteBranding(...a), ...logo }),
    siteBrandingFromSettings: async (...a: Parameters<typeof real.siteBrandingFromSettings>) => ({ ...await real.siteBrandingFromSettings(...a), ...logo }) };
});
/** Where the drawn image stands (not its box): from the top of the question card, from the left, and how far the next part stands below it.
 *  Not from the top of the screen, a centred card moves up by half of what its content grows; only a picture at the very top
 *  has no card edge above it (its space moves the card along), so there it is the screen, the last number. */
function placeInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any, [own, next] = roots.map(root => w.document.querySelector(root));
  const box = own?.closest(".lg-image-block") ?? own?.querySelector(".lg-image-block") ?? own, card = own?.closest(".lg-question-card");
  const image = box?.querySelector("img,video");
  if (!image || !card || !next) throw new Error(`no picture drawn: ${own?.outerHTML.slice(0, 600)}`); // never measured as if it were one
  const { top, bottom, left } = image.getBoundingClientRect();
  const at = [top - card.getBoundingClientRect().top, left, next.getBoundingClientRect().top - bottom, top, left - box.getBoundingClientRect().left].map(n => String(Math.round(n * 10) / 10));
  return roots.map(() => ({ at: [at] }));
}
// Only a screen with nothing above it but the progress row lets its first picture reach the top edge.
const FRAME = { header: { enabled: false }, back: { style: "hidden" }, footer: { enabled: false }, trust_strip: { enabled: false } };
const BOXES: Record<string, Obj> = {
  "as on card 009": { image_fit: "cover", dyn: { picture: { column_width: "edge", edge_to_edge: true, desktop_height_px: 320 } } },
  "with the column width edge to edge": { dyn: { picture: { column_width: "edge" } } },
  "edge to edge": { dyn: { picture: { edge_to_edge: true } } },
  "edge to edge, cropped": { dyn: { picture: { edge_to_edge: true, crop: { w: 4, h: 3 } } } },
  "as it comes": {},
  "cropped": { dyn: { picture: { crop: { w: 4, h: 3 } } } },
  "rounded": { dyn: { picture_radius_px: 20 } },
  "before and after": { dyn: { compare: { right: "right.webp", height_px: 240 } } }, // three elements of the role, one inside the other
  "with the site's logo": { source: "auto_logo", logoUrl: "/media/logo.webp" }, // the visitor page of the test asks no site
};
const picture = (box: string, look: Obj): Obj[] => {
  const node = structuredClone(part(box === "before and after" ? "part-beforeafter" : "part-picture", 1)) as Obj;
  node.props = { ...node.props, source: "media", logoMediaId: "hero.webp", ...BOXES[box] };
  if (box === "as on card 009") node.design_overrides = { corners: "sharp", size: { height: { custom_px: 338, exact: true } } };
  node.look = look;
  return [node, structuredClone(part("part-text", 2)) as Obj];
};
const draw = async (parts: Obj[]) =>
  await measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts, frame: FRAME }), placeInPage) as Record<string, (Drawing | null)[]>;
// [key, what the stored number going from 8 to 16 adds above the picture, to its left, and between it and the next part]
const KEYS: [string, number, number, number][] = [
  ["place.above", 8, 0, 0], ["place.below", 0, 0, 8], ["slot place.above", 8, 0, 0], ["place.left", 0, 8, 0], ["place.offset_x", 0, 8, 0], ["place.offset_y", 8, 0, -8],
];

describe.skipIf(!hasSqlite)("what is stored around a picture counts once", () => {
  afterAll(closePages);
  it.each(Object.keys(BOXES))("a picture %s", async box => {
    const off: string[] = [];
    for (const [key, top, left, next] of KEYS) {
      const drawn: Record<string, (Drawing | null)[]>[] = [];
      for (const stored of [8, 16]) {
        const [role, name] = key.includes(" ") ? key.split(" ") : ["picture", key];
        // A move is stored per screen size.
        drawn.push(await draw(picture(box, { [role!]: { [name!]: stored, ...(name!.startsWith("place.offset") && { [`${name}@phone`]: stored }) } })));
      }
      for (const where of Object.keys(drawn[0]!)) {
        const [from, to] = drawn.map(d => (d[where]?.[0]?.at?.[0] ?? []).map(Number)), got = [box.startsWith("edge to edge") ? 3 : 0, 1, 2].map(i => Math.round(to![i]! - from![i]!) + 0);
        if (`${got}` !== `${[top, left, next]}`) off.push(`${where} | ${key} 8 to 16 | above ${got[0]}, left ${got[1]}, below ${got[2]} | expected ${top}, ${left}, ${next}`);
      }
    }
    console.log(`ONCE ${box}\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 300_000);
  // "auto" on a side moves the box; what stands inside the box stays where it was in it.
  it.each(["as it comes", "before and after", "with the site's logo"])("a side space of auto moves the box alone, a picture %s", async box => {
    const inside = async (look: Obj) => Object.fromEntries(Object.entries(await draw(picture(box, { picture: look }))).map(([where, d]) => [where, d[0]?.at?.[0]?.[4]]));
    for (const width of [{}, { "size.max_width": 120 }]) {
      const before = await inside(width);
      expect(Object.values(before).every(x => x !== undefined)).toBe(true);
      expect(await inside({ ...width, "place.left": "auto" })).toEqual(before);
    }
  }, 300_000);
});
