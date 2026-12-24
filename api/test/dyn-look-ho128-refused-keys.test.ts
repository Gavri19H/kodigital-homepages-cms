// HO-128: the settings the save refused when a whole page's looks were applied again. A picture's width has its own file
// (dyn-look-b5-picture-width-bar.test.ts); here are the space above a picture that follows a given kind of part, and a button's
// layout. Stored N is drawn as exactly N (CONTRACT §22, X29), at both levels, in page, canvas, Preview and Play, at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import { lookKeyOffered, validateLook } from "../src/public/leadgen/look/shape";
import { ROOT, closePages, measure, part, real, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
real.pictures = true;
const PLACES = ["page", "canvas", "preview", "play"], EVERYWHERE = PLACES.flatMap(place => [390, 1280].map(width => `${place} ${width}`));
/** The 15 of the list, by kind (known-red.tsv lines 77 to 91). */
const REFUSED: [string, string, unknown, "theme" | "part"][] = [
  ["button", "place.layout", "row", "theme"], ["picture", "place.above_after.headline@desktop", 24, "theme"],
  ["picture", "place.above_after.highlight@desktop", 24, "theme"], ["picture", "place.above_after.info_card@desktop", 24, "theme"],
  ["picture", "place.above_after.sub_line", 24, "theme"], ["picture", "size.width", "200px", "part"], ["picture", "size.width@desktop", "200px", "part"],
];

/** Runs in the page. For each root: the drawn box, how far it stands under the drawn box before it, and what makes that space. */
const read = ({ roots }: { roots: string[] }) => {
  const g = globalThis as any, d = g.document, px = (n: number) => String(Math.round(n * 10) / 10);
  const drawn = (el: any) => el && el.getClientRects().length > 0;
  return roots.map(root => {
    const el = d.querySelector(root); if (!drawn(el)) return null;
    const own = el.matches(".lg-image-block") ? el : el.querySelector(".lg-image-block") ?? el, box = own.getBoundingClientRect();
    const all = [...d.querySelectorAll(roots.join(","))].filter(drawn), at = all.indexOf(el), before = at > 0 ? all[at - 1] : null;
    const chain: string[] = [];
    for (let up = own; up && !(before && up.contains(before)); up = up.parentElement) {
      const s = g.getComputedStyle(up), p = up.previousElementSibling, ps = p && g.getComputedStyle(p);
      chain.push(`${up.tagName}.${up.className}#${up.getAttribute("data-question-id") ?? ""} mt ${s.marginTop} pt ${s.paddingTop} | before ${p ? `${p.tagName}.${p.className} mb ${ps.marginBottom} pb ${ps.paddingBottom} h ${px(p.getBoundingClientRect().height)}` : "-"} | in ${up.parentElement?.tagName}.${up.parentElement?.className} gap ${up.parentElement && g.getComputedStyle(up.parentElement).rowGap}`);
    }
    const inside = [...own.querySelectorAll("svg,span,img")].filter(drawn).map((e: any) => { const r = e.getBoundingClientRect(); return `${e.tagName} ${px(r.left - box.left)} ${px(r.top - box.top)} ${px(r.width)} ${px(r.height)}`; });
    const s = g.getComputedStyle(own);
    return { box: [[px(box.left), px(box.top), px(box.width), px(box.height)]], gap: [[before ? px(box.top - before.getBoundingClientRect().bottom) : "-"]],
      style: [[s.display, s.flexDirection, s.position, s.bottom, s.justifyContent, s.alignItems, String(g.innerHeight - box.bottom)]], inside: [inside], why: [chain] };
  });
};
type Seen = { box: number[]; gap: string; style: string[]; inside: string[]; why: string[] };
async function seen(ids: string[], fixture: Obj): Promise<Record<string, Seen[]>> {
  const all = await measure(ids.map(ROOT), lookFixture(fixture), read as never) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => [where, ids.map((id, i) => {
    const one = all[where]?.[i] as Record<string, string[][]> | null;
    expect(one, `${where}: ${id} is drawn`).toBeTruthy();
    return { box: one!.box![0]!.map(Number), gap: one!.gap![0]![0]!, style: one!.style![0]!, inside: one!.inside![0]!, why: one!.why![0]! };
  })]));
}

it.each(REFUSED)("%s %s is accepted by the save", (role, key, value, level) => {
  expect([lookKeyOffered(role, key), validateLook({ [role]: { [key]: value } }, level)]).toEqual([true, []]);
});

describe.skipIf(!hasSqlite)("the space above a picture after a given kind", () => {
  afterAll(closePages);
  const picture = (look?: Obj): Obj => {
    const node = part("part-picture", 2);
    node.props = { ...node.props, logoMediaId: "check7/option-0.webp" };
    if (look) node.look = { picture: look };
    return node;
  };
  const BEFORE: Record<string, Obj> = {
    headline: { ...part("part-text", 1), props: { role: "heading", text: "Sample heading" } },
    // The part's own words: the binding to the section's line is for the screen's one subheading.
    sub_line: { ...part("part-subheadline", 1), bind: undefined, props: { text: "Sample line" } },
    // A card without anything in it is hidden, so it holds a line.
    info_card: { ...part("part-card", 1), children: [{ ...part("part-text", 5), props: { role: "body", text: "In the card" } }] },
    body_text: { ...part("part-text", 1), props: { role: "body", text: "Sample words" } },
  };
  const draw = (kind: string, look: { part?: Obj; theme?: Obj; funnel?: Obj } = {}) => {
    const first = BEFORE[kind]!, pic = picture(look.part);
    return seen([first.question_id, pic.question_id], { parts: [first, pic, part("part-text", 9)],
      ...(look.theme && { theme: { looks: { picture: look.theme } } }), ...(look.funnel && { funnelLooks: { picture: look.funnel } }) });
  };

  it.each(["headline", "sub_line", "info_card"])("after %s: stored 24 is drawn as 24, from the funnel and from the part", async kind => {
    const key = "place.above_after." + kind;
    for (const [level, look] of [["funnel", { funnel: { [key]: 24 } }], ["theme", { theme: { [key]: 24 } }], ["part", { part: { [key]: 24 } }]] as const) {
      const now = await draw(kind, look);
      for (const where of EVERYWHERE) {
        if (now[where]![1]!.gap !== "24") console.log("ABOVE", kind, level, where, JSON.stringify(now[where]![1]));
        expect.soft(now[where]![1]!.gap, `${level} ${where}`).toBe("24");
      }
    }
  }, 300_000);

  it("only for the computer: 390 stays as it was; after another kind nothing changes; the part's own value beats the funnel's", async () => {
    const was = await draw("headline"), now = await draw("headline", { funnel: { "place.above_after.headline@desktop": 24 } });
    for (const where of EVERYWHERE) expect.soft(now[where]![1]!.gap, where).toBe(where.endsWith("1280") ? "24" : was[where]![1]!.gap);
    const other = await draw("body_text"), still = await draw("body_text", { funnel: { "place.above_after.headline": 24 } });
    for (const where of EVERYWHERE) expect.soft(still[where]![1]!.gap, where).toBe(other[where]![1]!.gap);
    const own = await draw("headline", { funnel: { "place.above_after.headline": 24 }, part: { "place.above_after.headline": 40 } });
    for (const where of EVERYWHERE) expect.soft(own[where]![1]!.gap, where).toBe("40");
  }, 300_000);

  // A setting's own value counts before a look of the funnel or the theme, whichever of the older fields holds it.
  it.each([
    ["a step", { design_overrides: { size: { width: "m" } } }], ["an exact number", { design_overrides: { size: { width: { custom_px: 210 } } } }],
    ["Full", { design_overrides: { size: { width: "full" } } }], ["Edge to edge", { props: { dyn: { picture: { edge_to_edge: true } } } }],
    ["Column width, edge", { props: { dyn: { picture: { column_width: "edge" } } } }],
  ] as [string, Obj][])("the part's own older Width, %s, stays under a funnel's and a theme's width, for every screen and for the computer", async (_name, old) => {
    const pic = picture();
    Object.assign(pic, old, { props: { ...pic.props, ...old.props } });
    const draw = (more: Obj) => seen([pic.question_id], { parts: [pic, part("part-text", 9)], ...more }), was = await draw({});
    for (const [name, more] of [["funnel", { funnelLooks: { picture: { "size.width": "120px" } } }], ["theme", { theme: { looks: { picture: { "size.width": "120px" } } } }],
      ["funnel, computer", { funnelLooks: { picture: { "size.width@desktop": "120px" } } }]] as [string, Obj][]) {
      const now = await draw(more);
      for (const where of EVERYWHERE) expect.soft(now[where]![0]!.box, `${name} ${where}`).toEqual(was[where]![0]!.box);
    }
  }, 300_000);
});

describe.skipIf(!hasSqlite)("a button's layout", () => {
  afterAll(closePages);
  const button = (look?: Obj, dyn: Obj = {}): Obj => ({ ...part("part-button", 3), ...(look && { look: { button: look } }),
    props: { label: "Next", dyn: { button_action: { do: "continue", icon: { name: "arrow-right", place: "right" } }, ...dyn } } });
  const draw = (look?: Obj, dyn?: Obj) => { const b = button(look, dyn); return seen([b.question_id], { parts: [part("part-text", 9), b] }); };

  it("row draws as a button without a layout; stack puts the icon under the words", async () => {
    const was = await draw(), row = await draw({ "place.layout": "row" }), stack = await draw({ "place.layout": "stack" });
    for (const where of EVERYWHERE) {
      console.log("BUTTON", where, JSON.stringify([was[where]![0], row[where]![0]!.inside, stack[where]![0]]));
      expect.soft({ box: row[where]![0]!.box, inside: row[where]![0]!.inside }, where).toEqual({ box: was[where]![0]!.box, inside: was[where]![0]!.inside });
      const s = stack[where]![0]!;
      expect.soft([s.style[1], s.box[3]! > was[where]![0]!.box[3]!], where).toEqual(["column", true]);
    }
  }, 300_000);

  it.each(["row", "stack"])("pinned to the bottom, layout %s: it stays pinned", async layout => {
    const pin = { stick: { to: "bottom" } }, was = await draw(undefined, pin), now = await draw({ "place.layout": layout }, pin);
    for (const where of EVERYWHERE) {
      console.log("PINNED", layout, where, JSON.stringify([was[where]![0]!.style, was[where]![0]!.box, now[where]![0]!.style, now[where]![0]!.box]));
      const [a, b] = [was[where]![0]!, now[where]![0]!];
      expect.soft([b.style[2], b.style[3], b.box[0], b.box[2]], where).toEqual([a.style[2], a.style[3], a.box[0], a.box[2]]);
      expect.soft(Math.abs(Number(b.style[6]) - Number(a.style[6])), `${where}: distance to the bottom`).toBeLessThanOrEqual(1);
    }
  }, 300_000);
});
