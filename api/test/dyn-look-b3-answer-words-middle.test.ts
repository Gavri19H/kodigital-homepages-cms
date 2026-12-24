// Card 007 (REQUESTS records 2881 and 3041): an answer card that is taller than its words keeps them in its middle, whatever made it
// taller: the exact card height, the minimum height, the height Large or a longer answer beside it. Page and editor, 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import { ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
// Card 007 itself: a Multi-select in the looks Buttons and Icon cards, plain, with a second line, and with an emoji at every place.
const extra = (node: Obj, name: string) => {
  const [look, more] = name.split(", ");
  delete node.props.dyn.answer_media;
  delete node.props.dyn.choice_look;
  delete node.props.selected_marker;
  if (look === "Buttons") node.props.dyn.multi_style = { buttons: true }; else node.design_overrides = { ...node.design_overrides, columns: 3 };
  if (more === "a second line") for (const choice of node.choices) choice.subtitle = "Two words";
  else if (more) node.props.dyn.answer_media = { place: more.split(" ")[1], size: "m", items: Object.fromEntries((more.endsWith("on one answer") ? node.choices.slice(0, 1) : node.choices).map((c: Obj) => [String(c.value), { kind: "emoji", emoji: "🍎" }])) };
};
const CARD_007 = ["Buttons", "Icon cards"].flatMap(look => ["", ", a second line", ", emoji left", ", emoji right", ", emoji top", ", emoji left on one answer", ", emoji top on one answer"].map(more => look + more));
// "Text alignment" stands across the card; only in a card with the picture above the words that is align-items.
const ALIGNS = [undefined, "left", "right", "left on one answer"];
const LOOKS: Record<string, (string | undefined)[]> = {
  "part-choice": [undefined, "list_circles", "picture_right", "pills"],
  "part-choice as IconCardAnswerGrid": [undefined, "list_circles", "picture_right", "list_circles, Other", "picture_right, Other", "tall_cards", ...CARD_007.filter(name => name.startsWith("Icon cards"))],
  "part-multi-select": [undefined, "list_circles", "list_ticks", "list_ticks, Other", "picture_right", "pills", ...CARD_007],
  "part-picture-answers": [undefined, "picture_right"],
  "part-yes-no": [undefined, "side_by_side", "stacked", "big_cards", "pills"],
};
const WAYS: Record<string, (node: Obj) => void> = {
  "Exact card height": n => { n.props.dyn.choice_look = { ...n.props.dyn.choice_look, card_height: 160 }; },
  "Minimum answer height": n => { n.props.dyn.choice_look = { ...n.props.dyn.choice_look, min_height: 160 }; },
  "Answer height Large": n => { n.design_overrides = { ...n.design_overrides, size: { ...n.design_overrides?.size, height: "large" } }; },
  "a longer answer beside it": n => { const list = n.choices ?? n.props.choices; if (list?.[0]) list[0].label = "A much longer answer that needs several lines in its own card ".repeat(3); },
};
// 4 px: an icon card without a picture keeps the 4 px gap before its empty icon, with any alignment and in any height.
/** Per answer: the free space above and below what stands in it (words, picture, icon), in pixels. A tick in the corner stands apart. */
function gapsInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any;
  return roots.map(root => {
    const own = w.document.querySelector(root);
    if (!own) return null;
    const box = own.closest(".lg-el") ?? own, out: string[][] = [];
    for (const card of box.querySelectorAll("button")) {
      const { top, bottom, height, left } = card.getBoundingClientRect();
      if (!height) continue;
      let from = Infinity, to = -Infinity, words = NaN, side = NaN;
      const take = (r: any) => { if (r.width && r.height) { from = Math.min(from, r.top); to = Math.max(to, r.bottom); } };
      const walk = (node: any) => {
        for (const child of node.childNodes) {
          if (child.nodeType === 3 && child.data.trim()) { const range = w.document.createRange(); range.selectNodeContents(child); for (const r of range.getClientRects()) { take(r); if (!(words <= r.top)) words = r.top; if (!(side <= r.left)) side = r.left; } }
          if (child.nodeType !== 1) continue;
          const css = w.getComputedStyle(child);
          if (css.display === "none" || css.visibility === "hidden" || css.position === "absolute") continue;
          if (/^(IMG|svg|PICTURE)$/.test(child.tagName)) take(child.getBoundingClientRect()); else walk(child);
        }
      };
      walk(card);
      for (const tick of card.querySelectorAll(".lg-card-check")) if (w.getComputedStyle(tick).position !== "absolute") take(tick.getBoundingClientRect()); // room for the tick is no free space
      const css = w.getComputedStyle(card);
      out.push([...[from - top, bottom - to, height, words - top, side - left].map(n => String(Math.round(n))), css.display, css.flexDirection, css.alignItems, css.alignContent, css.justifyContent]);
    }
    return { answers: out };
  });
}

/** Per answer: where its tick, its words and its picture begin, and how high the card is, in pixels from the card's corner. */
function columnsInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any;
  return roots.map(root => {
    const own = w.document.querySelector(root);
    return own && { answers: [...(own.closest(".lg-el") ?? own).querySelectorAll("button.lg-card-multi")].map((card: any) => {
      const box = card.getBoundingClientRect();
      return [...[".lg-check-hollow", ".lg-card-title", ".lg-l2-media"].map(part => String(Math.round(card.querySelector(part).getBoundingClientRect().left - box.left))), String(Math.round(box.height))];
    }) };
  });
}

/** Every kind of answer card with this text alignment, made taller this way (or left as high as its words). */
const cards = (align: string | undefined, way?: string) => Object.entries(LOOKS).flatMap(([entry, looks], e) => looks.map((look, i) => {
  const [id, type] = entry.split(" as "), node = structuredClone(part(id!, e * 20 + i + 1)) as Obj;
  if (type) node.type = type;
  node.props.dyn = { ...node.props.dyn };
  const [name, other] = (look ?? "").split(", ");
  if (/^[A-Z]/.test(name!)) extra(node, look!);
  else if (name === "tall_cards") { extra(node, "Icon cards, emoji left"); node.props.dyn.answer_style = { look: name }; } // the place stays stored when the look changes
  else if (name) node.props.dyn.choice_look = { look: name };
  if (other === "Other") node.props.other = { enabled: true, label: "Something else", choices: [{ label: "More", value: "more" }] };
  if (id === "part-picture-answers") for (const choice of node.choices) choice.imageMediaId = "hero.webp";
  if (way) WAYS[way]!(node);
  if (align === "left on one answer") { const [first] = node.choices ?? node.props.choices ?? []; if (first) first.style = { ...first.style, align: "left" }; }
  else if (align) node.props.choice_text = { ...node.props.choice_text, align };
  return { name: `${entry} ${node.type} ${look ?? "as it comes"}`, node };
}));
const drawn = async (parts: { node: Obj }[]) =>
  await measure(parts.map(p => ROOT(p.node.question_id)), lookFixture({ parts: parts.map(p => p.node) }), gapsInPage) as Record<string, (Drawing | null)[]>;

describe.skipIf(!hasSqlite)("the words of an answer stand in the middle of a card that is taller than they are", () => {
  afterAll(closePages);
  it.each(Object.keys(WAYS).flatMap(way => ALIGNS.map(align => [way, align] as const)))("%s, text alignment %s", async (way, align) => {
    // Tall cards start at the top by their own design, with or without an alignment; the last two cases hold them.
    const parts = cards(align, way).filter(p => !p.name.endsWith("tall_cards"));
    const all = await drawn(parts);
    const off: string[] = [];
    for (const [where, seen] of Object.entries(all)) parts.forEach(({ name }, i) => {
      const answers = seen[i]?.answers;
      if (!answers?.length) { off.push(`${where} | ${name} | no answer drawn`); return; }
      if (answers.some(([above, below]) => Math.abs(Number(above) - Number(below)) > 4)) off.push(`${where} | ${name} | above/below/height ${answers.map(a => a.join("/")).join(" ")}`);
    });
    console.log(`MIDDLE ${way} ${align}\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 300_000);
  // S0's record 3130: a card no taller than what stands in it. Its words stand as high as with no text alignment at all.
  it.each(["left", "center", "right", "left on one answer"])("a card as high as its words, text alignment %s: nothing moves up or down", async align => {
    const parts = cards(align), [plain, aligned] = [await drawn(cards(undefined)), await drawn(parts)], off: string[] = [];
    for (const where of Object.keys(plain)) parts.forEach(({ name }, i) => {
      const [a, b] = [plain, aligned].map(all => (all[where]![i]?.answers ?? []).map(x => `${x[2]}/${x[3]}`).join(" "));
      if (!a || a !== b) off.push(`${where} | ${name} | card height/words from its top: without alignment ${a}, with it ${b}`);
    });
    console.log(`AS HIGH AS ITS WORDS ${align}\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 300_000);
  // S0's record 3322: an alignment wrote two columns over the three of "Picture on the right" (tick, words, picture): the tick lay on
  // the words and the words slid under the picture. The three stand side by side, in the same places as without an alignment.
  it.each(["left", "center", "right", "left on one answer"])("Picture on the right with a tick, text alignment %s: tick, words and picture stay in their columns", async align => {
    const parts = (a: string | undefined) => cards(a).filter(p => /^part-multi-select \S+ (as it comes|picture_right)$/.test(p.name));
    const seen = async (a: string | undefined) => await measure(parts(a).map(p => ROOT(p.node.question_id)), lookFixture({ parts: parts(a).map(p => p.node) }), columnsInPage) as Record<string, (Drawing | null)[]>;
    const [plain, aligned] = [await seen(undefined), await seen(align)];
    expect(parts(align).length).toBe(2);
    for (const [where, all] of Object.entries(plain)) for (const drawing of all) for (const [tick, words, picture] of drawing?.answers ?? [[]]) {
      expect(Number(words), `${where}: tick ${tick}, words ${words}, picture ${picture}`).toBeGreaterThan(Number(tick));
      expect(Number(picture), where).toBeGreaterThan(Number(words));
    }
    console.log(`COLUMNS ${align} ${JSON.stringify(aligned)}`);
    expect(aligned).toEqual(plain);
  }, 300_000);
  // Two cards stay columns although a place at the side is stored: an answer without an emoji beside one that has it, and Tall cards.
  // There "Left" and "Right" keep their own meaning.
  it.each(["left", "right"])("a card with nothing beside its words, text alignment %s: the words stand at that side", async align => {
    const card = (id: number, look: string, tall = false) => {
      const node = structuredClone(part("part-choice", id)) as Obj;
      node.type = "IconCardAnswerGrid"; node.props.dyn = { ...node.props.dyn };
      extra(node, look); WAYS["Exact card height"]!(node); node.props.choice_text = { ...node.props.choice_text, align };
      if (tall) node.props.dyn.answer_style = { look: "tall_cards" };
      return { node };
    };
    const all = await drawn([card(1, "Icon cards, emoji left on one answer"), card(2, "Icon cards"), card(3, "Icon cards, emoji left", true), card(4, "Icon cards, emoji top", true)]), off: string[] = [];
    for (const [where, seen] of Object.entries(all)) {
      const [mixed, plain, tall, tallTop] = seen.map(d => (d?.answers ?? []).map(a => a[4])); // from the card's left edge
      if (!mixed?.[1] || mixed[1] !== plain?.[1]) off.push(`${where} | second answer, no emoji: ${mixed?.[1]}, in a part without any emoji ${plain?.[1]}`);
      if (!tall?.length || `${tall}` !== `${tallTop}`) off.push(`${where} | tall cards: ${tall}, with the place on top ${tallTop}`);
    }
    console.log(`SIDE ${align}\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 300_000);
});
