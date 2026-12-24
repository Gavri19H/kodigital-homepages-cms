// NT-26 / TR-060: a picture's width and a pinned bar's layout are offered and draw as stored, on the page, in the canvas, in Preview
// and in Play, at 390 and 1280. A picture's percentage counts once: on the box, which the picture fills.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROOT, closePages, measure, part, real, type Drawing } from "./helpers/dyn-look-p05-draw";
import { next, startBoth, text, type Both } from "./helpers/dyn-look-editor-page";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";

type Obj = Record<string, any>;
real.pictures = true;
const EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
/** Runs in the page: left, top and width of the box, of what it stands in, and of the named things inside it. */
const read = ({ roots }: { roots: string[] }) => roots.map(root => {
  const g = globalThis as any, list = [...g.document.querySelectorAll(root)].flatMap((el: any) => [el, ...el.querySelectorAll("*")]);
  const at = (name: string, el: any) => { const r = el.getBoundingClientRect(); return [name, ...[r.left, r.top, r.width].map(n => String(Math.round(n * 10) / 10))]; };
  const box = list.find((el: any) => el.matches(".lg-image-block,[data-lg-stick]")); if (!box) return { all: [] };
  const inside = box.matches(".lg-image-block") ? [...box.querySelectorAll(".lg-image-block-img")] : [...box.children].filter((el: any) => el.getClientRects().length);
  let around = box.parentElement; while (g.getComputedStyle(around).display === "contents") around = around.parentElement;
  const s = g.getComputedStyle(around), room = around.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  return { all: [at("box", box), ["room", String(Math.round((around.getBoundingClientRect().left + parseFloat(s.paddingLeft)) * 10) / 10), "0", String(Math.round(room * 10) / 10)], ...inside.map((el: any) => at("inside", el))] };
});
type Seen = { box: number[]; room: number[]; inside: number[][] };
async function seen(node: Obj): Promise<Record<string, Seen>> {
  const all = await measure([ROOT(node.question_id)], lookFixture({ parts: [node, part("part-text", 9) as Obj] }), read as never) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => {
    const rows = (all[where]?.[0]?.all ?? []) as string[][], of = (name: string) => rows.filter(r => r[0] === name).map(r => r.slice(1).map(Number));
    expect(of("box"), `${where}: the part is drawn`).toHaveLength(1);
    return [where, { box: of("box")[0]!, room: of("room")[0]!, inside: of("inside") }];
  }));
}
const picture = (set: Obj): Obj => {
  const node = part("part-picture", 1) as Obj;
  node.props = { ...node.props, logoMediaId: "check7/option-0.webp" };
  if (set.old) node.design_overrides = { size: { width: set.old } };
  if (set.align) node.layout = { align: set.align };
  if (set.look) node.look = { picture: set.look };
  return node;
};
const near = (a: number, b: number) => Math.abs(a - b) <= 1;

it("both are offered", () => {
  expect(lookKeyOffered("picture", "size.width")).toBe(true);
  for (const key of ["place.layout", "place.columns"]) expect(lookKeyOffered("pinned_bar", key), key).toBe(true);
});

it("the full editor's drawings carry a pinned group's mark, the first one and every redraw; the page and the classic Studio do not", () => {
  ensureDynamicRegistered();
  const bar = { type: "Stack", question_id: "q_bar", props: { dyn: { stick: { to: "top" } } }, children: [text("q_a", "One")] } as never;
  const design = getFunnelDesign(null), words = { headline_text: "", subheadline_text: null }, mark = 'data-lg-stick="top"';
  expect(studioCanvasDocument({ components: [bar] }, design, words as never)).toContain(mark);
  expect(renderSectionComponents([bar], design, { ...words, classic_studio: false } as never)).toContain(mark);
  expect(studioCanvasDocument({ components: [bar] }, design, words as never, undefined, true)).not.toContain(mark);
  expect(renderSectionComponents([bar], design, words as never)).not.toContain(mark);
  const button = { type: "ContinueButton", question_id: "q_go", props: { label: "Go", dyn: { stick: { to: "bottom" } } } } as never;
  expect(studioCanvasDocument({ components: [button] }, design, words as never)).toContain('data-lg-stick="bottom"');
  expect(renderSectionComponents([button], design, words as never)).not.toContain('data-lg-stick="bottom"');
});

describe.skipIf(!hasSqlite)("a picture's width", () => {
  afterAll(closePages);
  it.each<[string, string, Obj]>([["Small", "s", { "size.width": "64px" }], ["Medium", "m", { "size.width": "160px" }], ["Large", "l", { "size.width": "300px" }]])(
    "%s: the look draws as the older setting", async (name, old, look) => {
      const before = await seen(picture({ old })), now = await seen(picture({ look }));
      console.log("PICTURE", name, JSON.stringify({ before: before["page 390"], now: now["page 390"], wide: now["page 1280"] }));
      for (const where of EVERYWHERE) expect.soft({ box: now[where]!.box, inside: now[where]!.inside }, where).toEqual({ box: before[where]!.box, inside: before[where]!.inside });
    }, 300_000);
  it.each([["50%", 0.5], ["100%", 1], ["2000px", 1]] as const)("%s is a share of the room it has, counted once, never wider", async (value, share) => {
    const now = await seen(picture({ look: { "size.width": value } }));
    console.log("PICTURE", value, JSON.stringify(now["page 390"]), JSON.stringify(now["page 1280"]));
    for (const where of EVERYWHERE) {
      const { box, room, inside } = now[where]!;
      expect.soft(near(box[2]!, room[2]! * share), `${where}: box ${box[2]} of ${room[2]}`).toBe(true);
      expect(inside.length, where).toBeGreaterThan(0);
      for (const img of inside) expect.soft(near(img[2]!, box[2]!), `${where}: picture ${img[2]}, box ${box[2]}`).toBe(true);
    }
  }, 300_000);
  it("a width for one screen size leaves the other as it was; fill takes the room it has", async () => {
    const was = await seen(picture({})), desktop = await seen(picture({ look: { "size.width@desktop": "120px" } })), phone = await seen(picture({ look: { "size.width@phone": "120px" } }));
    const fill = await seen(picture({ look: { "size.width": "fill" } }));
    for (const where of EVERYWHERE) {
      const wide = where.endsWith("1280");
      expect.soft(desktop[where]!.box, `${where}: only for the computer`).toEqual(wide ? [expect.any(Number), was[where]!.box[1], 120] : was[where]!.box);
      expect.soft(phone[where]!.box, `${where}: only for the phone`).toEqual(wide ? was[where]!.box : [expect.any(Number), was[where]!.box[1], 120]);
      expect.soft(near(fill[where]!.box[2]!, fill[where]!.room[2]!), `${where}: fill ${fill[where]!.box[2]} of ${fill[where]!.room[2]}`).toBe(true);
    }
  }, 300_000);
  // The role also draws the header's logo, whose width is a setting of its own.
  it.each(["300px", "100%"])("%s for every picture of the funnel or the theme leaves the header's logo alone", async width => {
    const pic = picture({}), logo = ".lg-frame-header img.lg-logo-img";
    const box = ({ roots }: { roots: string[] }) => roots.map(root => {
      const el = (globalThis as any).document.querySelector(root); if (!el || !el.getClientRects().length) return null;
      const r = el.getBoundingClientRect(); return { box: [[r.left, r.top, r.width, r.height].map(n => String(Math.round(n * 10) / 10))] };
    });
    const draw = async (more: Obj) => await measure([ROOT(pic.question_id), logo], lookFixture({ parts: [pic, part("part-text", 9) as Obj],
      frame: { header: { enabled: true, logo_source: "manual", logo_media_id: "check7/logo.webp" } }, ...more }), box as never) as Record<string, (Drawing | null)[]>;
    const was = await draw({}), funnel = await draw({ funnelLooks: { picture: { "size.width": width } } }), theme = await draw({ theme: { looks: { picture: { "size.width": width } } } });
    for (const where of EVERYWHERE.filter(place => !place.startsWith("canvas"))) { // the canvas draws the screen without its header
      console.log("LOGO", width, where, JSON.stringify([was[where]?.[1], funnel[where]?.[1], theme[where]?.[1], funnel[where]?.[0]]));
      expect(was[where]?.[1], `${where}: the logo is drawn`).toBeTruthy();
      expect.soft(funnel[where]![1], `${where}: the funnel's width`).toEqual(was[where]![1]);
      expect.soft(theme[where]![1], `${where}: the theme's width`).toEqual(was[where]![1]);
      // The sample's picture has no width of its own and fills its line already: 100% is the same box, 300px a narrower one.
      const line = (seen: Drawing | null) => Number(seen!.box![0]![2]);
      expect.soft(line(funnel[where]![0]!), `${where}: the screen's picture does take it`).toBe(width === "300px" ? 300 : line(was[where]![0]!));
    }
  }, 300_000);
  it.each(["start", "end"])("a part sent to the %s keeps its side with a width", async align => {
    const before = await seen(picture({ old: "m", align })), now = await seen(picture({ look: { "size.width": "160px" }, align }));
    for (const where of EVERYWHERE) expect.soft(now[where]!.box, where).toEqual(before[where]!.box);
  }, 300_000);
});

describe.skipIf(!hasSqlite)("a pinned bar's layout, in the real editor and on the page", () => {
  const bar = (id: string, look?: Obj): Obj => ({ type: "Stack", question_id: id, props: { dyn: { stick: { to: "top" } } }, ...(look && { look: { pinned_bar: look } }), children: ["a", "b", "c"].map(n => text(`${id}_${n}`, "Word")) });
  /** How many of the bar's three words stand on each line, from the top. */
  const lines = (id: string) => {
    const g = globalThis as any, words = ["a", "b", "c"].map(n => [...g.document.querySelectorAll(`[data-question-id="${id}_${n}"]`)].find((e: any) => e.getClientRects().length));
    if (words.some(w => !w)) return null;
    const tops = words.map(w => Math.round(w.getBoundingClientRect().top)), seen = [...new Set(tops)].sort((x, y) => x - y);
    return { lines: seen.map(top => tops.filter(x => x === top).length), pinned: !!words[0].closest("[data-lg-stick]") };
  };
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  it.each<[string, Obj, number[]]>([
    ["stack", { "place.layout": "stack" }, [1, 1, 1]],
    ["row", { "place.layout": "row" }, [3]],
    ["grid of two", { "place.layout": "grid", "place.columns": 2 }, [2, 1]],
    ["grid of three", { "place.layout": "grid", "place.columns": 3 }, [3]],
  ])("%s", async (name, look, want) => {
    await both.show([bar("q_bar", look), text("q_more", "More"), next()]);
    for (const width of [390, 1280] as const) for (const where of ["page", "canvas", "preview", "other screen"] as const) {
      const got = await both.measure(where, width, lines, "q_bar");
      console.log("BAR", name, where, width, JSON.stringify(got));
      expect.soft(got.lines, `${where} ${width}`).toEqual(want);
    }
  }, 300_000);
});
