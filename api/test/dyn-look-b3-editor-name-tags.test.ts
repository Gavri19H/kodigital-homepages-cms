// S0, 24 December, "the editor draws otherwise than the page", point 7: the editor writes the names Card, Group and Columns on
// its boxes. They may lie over the drawing, but take no room in it: each box, what stands in it and what comes after it
// have to stand as on the visitor's page. Expected values: the visitor's page of the same stored section, nothing typed here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { holds, next, startBoth, text, WIDTHS, type Both } from "./helpers/dyn-look-editor-page";

const BOXES = { q_card: "q_card_text", q_group: "q_group_text", q_columns: "q_columns_text" } as const;
const read = ([boxes, bare]: readonly [Record<string, string>, boolean]) => {
  const w = globalThis as any, d = w.document, chips = [...d.querySelectorAll(".studio-container-chip")] as any[];
  // Taken out, not hidden: a hidden name is still the box's first child, and "every part after the first" then has its space.
  if (bare) for (const chip of chips.splice(0)) chip.remove();
  const of = (id: string) => ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).find(e => e.getClientRects().length)?.getBoundingClientRect();
  const seen: Record<string, { height: number; inside: number; toNext: number }> = {}, ids = [...Object.keys(boxes), "q_next"], round = (n: number) => Math.round(n);
  for (const [i, id] of ids.slice(0, -1).entries()) {
    const box = of(id), child = of(boxes[id]!), after = of(ids[i + 1]!);
    if (!box || !child || !after) return null;
    seen[id] = { height: round(box.height), inside: round(child.top - box.top), toNext: round(after.top - box.bottom) };
  }
  const card = [...d.querySelectorAll('[data-question-id="q_card"],[data-lg-dyn-id="q_card"]')].find((e: any) => e.getClientRects().length) as any;
  return { seen, tags: chips.filter(e => e.getClientRects().length).length, padding: w.getComputedStyle(card).padding };
};

describe("the names on Card, Group and Columns in the editor", () => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    await both.show([
      holds("CardPanel", "q_card", [text("q_card_text", "In the card")], { padding: "m" }),
      holds("Stack", "q_group", [text("q_group_text", "In the group")]),
      holds("Columns", "q_columns", [text("q_columns_text", "Left"), text("q_columns_right", "Right")], { ratio: "50/50" }), next(),
    ]);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const width of WIDTHS) {
    it(`canvas, ${width}: the names take no room`, async () => {
      const named = await both.measure("canvas", width, read, [BOXES, false] as const), bare = await both.measure("canvas", width, read, [BOXES, true] as const);
      expect(named.tags, "the names are there, or this case says nothing").toBe(3);
      expect(bare.tags).toBe(0);
      expect(named.seen).toEqual(bare.seen);
    }, 120_000);
    for (const where of ["canvas", "preview"] as const) it(`${where}, ${width}: every box stands as on the page`, async () => {
      const page = await both.measure("page", width, read, [BOXES, false] as const), editor = await both.measure(where, width, read, [BOXES, false] as const);
      console.log("B3 tags", where, width, JSON.stringify({ page, editor }));
      for (const [id, box] of Object.entries(page.seen)) for (const [what, px] of Object.entries(box)) {
        const is = editor.seen[id]![what as keyof typeof box];
        expect.soft(Math.abs(is - px), `${id} ${what}: page ${px}, ${where} ${is}`).toBeLessThanOrEqual(2);
      }
    }, 120_000);
  }

  // 60, not 40: on a card with its own padding 40 comes out as high as no space at all (24 + 16), so it said nothing.
  // A name at the END of the box must not count as its last part: the space a person set below the real last part stays drawn.
  it.each(WIDTHS)("canvas, %s: the space below the last part of a Card is the page's", async width => {
    const rest = (space?: number) => both.show([holds("CardPanel", "q_card", [text("q_first", "First"),
      { ...text("q_last", "Last"), ...(space !== undefined && { look: { body_text: { "place.below": space } } }) }], { padding: "m" }), next()]);
    const below = () => {
      const of = (id: string) => ([...(globalThis as any).document.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).find(e => e.getClientRects().length)?.getBoundingClientRect();
      const card = of("q_card"), first = of("q_first"), last = of("q_last"), after = of("q_next");
      return card && first && last && after ? { height: Math.round(card.height), between: Math.round(last.top - first.bottom), below: Math.round(card.bottom - last.bottom), toNext: Math.round(after.top - card.bottom) } : null;
    };
    await rest();
    const bare = await both.measure("page", width, below, undefined);
    await rest(60);
    const page = await both.measure("page", width, below, undefined), canvas = await both.measure("canvas", width, below, undefined);
    console.log("B3 last", width, JSON.stringify({ bare, page, canvas }));
    expect(page.below, "the page draws the space, or this case says nothing").not.toBe(bare.below);
    for (const [what, px] of Object.entries(page)) expect.soft(Math.abs(canvas[what as keyof typeof page] - px), `${what}: page ${px}, canvas ${canvas[what as keyof typeof page]}`).toBeLessThanOrEqual(2);
  }, 120_000);
});
