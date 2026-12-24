// Text alignment of an answer whose picture stands on the right ("Picture on the right"): Left, Center and Right move the words inside their own
// column. The tick and the picture stay where they are and the card stays as high as it is. All four kinds that have this look.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROOT, WIDTHS, closePages, counts, differences, measure, measureDocs, part, withScripts, type Drawing } from "./helpers/dyn-look-p05-draw";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
type Card = { column: [number, number]; lines: [number, number][]; tick: string; picture: string; height: number };
const LONG = "A very long answer that needs more than one line on a telephone, and on the computer as well, because it does not stop early";
const ALIGNS = ["left", "center", "right"] as const;

function base(entry: string, type?: string): Obj {
  const node = part(entry, 1);
  if (type) node.type = type;
  if (entry === "part-picture-answers") for (const choice of node.choices) choice.imageMediaId = "hero.webp";
  node.props = { ...node.props, dyn: { ...node.props.dyn, choice_look: { look: "picture_right" } } };
  if (type || entry === "part-choice") node.props.dyn.answer_media = { place: "right", size: "m", items: Object.fromEntries(node.choices.map((c: Obj) => [String(c.value), { kind: "emoji", emoji: "🍎" }])) };
  delete node.props.choice_text;
  return node;
}
const MULTI = () => base("part-multi-select"), BUTTONS = () => base("part-choice", "ButtonAnswerGroup"), ICONS = () => base("part-choice", "IconCardAnswerGrid"), PICTURES = () => base("part-picture-answers");
const but = (make: () => Obj, change: (node: Obj) => void) => () => { const node = make(); change(node); return node; };
const second = (n: Obj) => { for (const c of n.choices) c.subtitle = "Two words"; n.props.dyn.choice_look.subtitles = true; };
const long = (n: Obj) => { n.choices[0].label = LONG; if (n.choices[0].title) n.choices[0].title = LONG; };
const CASES: Record<string, () => Obj> = {
  "Multi-select": MULTI, "Multi-select, long words": but(MULTI, long), "Multi-select, a second line": but(MULTI, second),
  "Multi-select, outline without a tick": but(MULTI, n => { n.props.selected_marker = "outline"; }),
  "Buttons": BUTTONS, "Buttons, long words": but(BUTTONS, long), "Buttons, a second line": but(BUTTONS, second),
  "Buttons, one answer without a picture": but(BUTTONS, n => { delete n.props.dyn.answer_media.items[String(n.choices[0].value)]; }),
  "Buttons, exact card height": but(BUTTONS, n => { n.props.dyn.choice_look.card_height = 120; }),
  // Icon cards with a second line stood on the wrong side: the picture in the middle, the words to its right, with or without an alignment.
  "Icon cards": ICONS, "Icon cards, long words": but(ICONS, long), "Icon cards, a second line": but(ICONS, second),
  "Picture answers": PICTURES, "Picture answers, long words": but(PICTURES, long), "Picture answers, a second line": but(PICTURES, second),
};
const NAMES = Object.keys(CASES);
/** The part of this case with an alignment for the whole part, or "one answer": the part says Left and its first answer Right; "only center", "only right": the part says nothing. */
const nodes = (align?: string) => NAMES.map((name, i) => {
  const node = structuredClone(CASES[name]!());
  node.id = node.question_id = `q_side_${i}`;
  if (align === "one answer") { node.props.choice_text = { align: "left" }; node.choices[0].style = { ...node.choices[0].style, align: "right" }; }
  else if (align?.startsWith("only ")) node.choices[0].style = { ...node.choices[0].style, align: align.slice(5) };
  else if (align) node.props.choice_text = { align };
  return node;
});

/** Per answer, in pixels from the card's left edge: its column for the words, every line of its words, its tick and its picture. */
function cardsInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any, r = (n: number) => Math.round(n * 10) / 10;
  return roots.map(root => {
    const own = w.document.querySelector(root);
    return own && { answers: [...(own.closest(".lg-el") ?? own).querySelectorAll("button[data-lg-choice]")].map((card: any) => {
      const box = card.getBoundingClientRect(), css = w.getComputedStyle(card), gap = parseFloat(css.columnGap) || 0;
      let at = parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft), column = [NaN, NaN];
      for (const [, name, size] of css.gridTemplateColumns.matchAll(/\[(\w+)\] ([\d.]+)px/g)) { if (name === "label") column = [r(at), r(at + Number(size))]; at += Number(size) + gap; }
      const marks = ".lg-check-hollow,.lg-check-badge,.lg-card-check", media = ".lg-l2-media,.lg-card-img,.lg-card-icon", lines: number[][] = [];
      const walk = (node: any) => { for (const child of node.childNodes) {
        if (child.nodeType === 3 && child.data.trim()) { const range = w.document.createRange(); range.selectNodeContents(child); for (const l of range.getClientRects()) if (l.width > 1) lines.push([r(l.left - box.left), r(l.right - box.left)]); }
        if (child.nodeType === 1 && !child.matches(`${marks},${media}`) && w.getComputedStyle(child).position !== "absolute") walk(child);
      } };
      walk(card);
      const place = (what: string) => { const el = [...card.querySelectorAll(what)].find((e: any) => e.getBoundingClientRect().width > 0); if (!el) return "none"; // an icon card keeps an empty icon box
        const b = el.getBoundingClientRect(); return [b.left - box.left, b.top - box.top, b.width, b.height].map(r).join(" "); };
      return [JSON.stringify({ column, lines, tick: place(marks), picture: place(media), height: r(box.height) })];
    }) };
  });
}

// "Other" is a card in the same list. It has no picture and no tick: its words and the small arrow move together, from one end of the card to the other.
// A Multi-select has no "Other" (content-schema.ts refuses it).
const OTHERS: Record<string, () => Obj> = Object.fromEntries(Object.entries({ "Buttons": BUTTONS, "Icon cards": ICONS, "Picture answers": PICTURES })
  .map(([name, make]) => [name, but(make, n => { n.props.other = { enabled: true, label: "Something else", choices: [{ label: "More", value: "more" }] }; })]));
/** The "Other" card: the inside of the card from left to right, and its words with the arrow as one group. */
function otherInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any, r = (n: number) => Math.round(n * 10) / 10;
  return roots.map(root => {
    const own = w.document.querySelector(root), card = (own?.closest(".lg-el") ?? own)?.querySelector("button[data-lg-other-trigger]");
    if (!card) return null;
    const box = card.getBoundingClientRect(), css = w.getComputedStyle(card), side = (s: string) => parseFloat(css.getPropertyValue(`border-${s}-width`)) + parseFloat(css.getPropertyValue(`padding-${s}`));
    const words: any[] = [], walk = (node: any) => { for (const child of node.childNodes) {
      if (child.nodeType === 3 && child.data.trim()) { const range = w.document.createRange(); range.selectNodeContents(child); words.push(range.getBoundingClientRect()); }
      else if (child.nodeType === 1 && !/svg/i.test(child.tagName)) walk(child);
    } };
    walk(card);
    const arrow = card.querySelector("svg")?.getBoundingClientRect(), all = [...words, ...(arrow ? [arrow] : [])];
    return { other: [[JSON.stringify({ inside: [r(side("left")), r(box.width - side("right"))], group: [r(Math.min(...all.map(b => b.left)) - box.left), r(Math.max(...all.map(b => b.right)) - box.left)],
      gap: arrow ? r(arrow.left - Math.max(...words.map(b => b.right))) : null, height: r(box.height) })]] };
  });
}

const WHERE = PLACES.flatMap(place => WIDTHS.map(width => `${place} ${width}`));
let drawn: Record<string, Record<string, (Drawing | null)[]>> = {}, others: typeof drawn = {};
const cards = (align: string, where: string, name: string): Card[] => {
  const found = drawn[align]?.[where]?.[NAMES.indexOf(name)]?.["answers"] ?? [];
  expect(found.length, `${name}: answers drawn at ${where}`).toBeGreaterThan(1);
  return found.map(([json]) => JSON.parse(json!));
};
/** Every line of the words stands at this side of the column, to a pixel. */
function stands(card: Card, align: string, what: string) {
  expect(card.lines.length, `${what}: lines of words`).toBeGreaterThan(0);
  const [from, to] = card.column;
  for (const [left, right] of card.lines) {
    const off = align === "left" ? left - from : align === "right" ? to - right : (left + right) / 2 - (from + to) / 2;
    expect(Math.abs(off), `${what}: ${align}, a line from ${left} to ${right} in a column from ${from} to ${to}`).toBeLessThanOrEqual(1.5);
    expect(left, `${what}: inside the column`).toBeGreaterThanOrEqual(from - 1.5);
    expect(right, `${what}: inside the column`).toBeLessThanOrEqual(to + 1.5);
  }
}

describe.skipIf(!hasSqlite)("Text alignment with Picture on the right", () => {
  beforeAll(async () => {
    for (const align of ["not set", ...ALIGNS, "one answer", "only center", "only right"]) {
      const parts = nodes(align === "not set" ? undefined : align);
      drawn[align] = await measure(parts.map(n => ROOT(n.question_id)), lookFixture({ parts }), cardsInPage) as Record<string, (Drawing | null)[]>;
    }
    for (const align of ["not set", ...ALIGNS, "one answer"]) {
      const parts = Object.values(OTHERS).map((make, i) => { const node = structuredClone(make()); node.id = node.question_id = `q_other_${i}`; if (align === "one answer") node.choices[0].style = { ...node.choices[0].style, align: "right" }; else if (align !== "not set") node.props.choice_text = { align }; return node; });
      others[align] = await measure(parts.map(n => ROOT(n.question_id)), lookFixture({ parts }), otherInPage) as Record<string, (Drawing | null)[]>;
    }
  }, 400_000);
  afterAll(closePages);

  // The four live sections with this look, their settings with neutral words: three say Left, one says nothing. Nobody may see a change there.
  const STORED: Record<string, (n: Obj) => void> = {
    "Buttons, Left, wide pictures": n => { n.props.dyn.choice_look = { look: "picture_right", min_height: 72, picture_height: 56, picture_width: 72 }; n.props.dyn.answer_media.size = "l"; n.props.choice_text = { align: "left", emphasis: "strong" }; n.design_overrides = { buttonBackground: "button_primary_bg", size: { height: "medium" } }; },
    "Buttons, Left, a second line, small icons": n => { second(n); n.props.dyn.choice_look = { label: "hidden", look: "picture_right", no_border: true, subtitles: true, min_height: 84, card_colour: "own_ffffff" }; n.props.dyn.answer_media.size = "s"; n.props.choice_text = { align: "left", emphasis: "strong", text_color_role: "own_2d2d2d" }; n.design_overrides = { columns: 1, size: { height: "large" }, iconColor: "own_dc4b4b" }; },
    "Picture answers, Left, pictures to the edge": n => { n.props.dyn.choice_look = { label: "hidden", look: "picture_right", corner_radius: 12, no_border: true, min_height: 96, picture_height: 92, picture_width: 100, card_colour: "own_ffffff" }; n.props.dyn.answer_media = { place: "right", size: "xl", bleed: true }; n.props.choice_text = { align: "left", emphasis: "strong", text_color_role: "own_2d2d2d" }; n.design_overrides = { columns: 1, size: { height: "large" } }; },
    "Buttons, not set, large words": n => { n.props.dyn.choice_look = { look: "picture_right", no_border: true, min_height: 80, card_colour: "own_ffffff" }; n.props.choice_text = { emphasis: "strong", size: "l" }; n.design_overrides = { size: { height: "large" }, columns: 1 }; },
  };
  it("the four stored settings are drawn as the live version draws them, page, Play, preview and canvas at 390 and 1280", async () => {
    const parts = Object.entries(STORED).map(([name, change], i) => { const n = structuredClone((name.startsWith("Picture") ? PICTURES : BUTTONS)()); change(n); n.id = n.question_id = `q_live_${i}`; return n; });
    const fixture = lookFixture({ parts }), roots = parts.map(n => ROOT(n.question_id)), now = await drawFourPlaces(fixture, 390), was: Obj = {};
    for (const place of PLACES) was[place] = withScripts(await drawAtBase(fixture, place, 390), now[place]);
    const [before, after] = [await measureDocs(roots, was), await measureDocs(roots, now)], off: string[] = [];
    for (const where of WHERE) Object.keys(STORED).forEach((name, i) => {
      const [a, b] = [before[where]?.[i], after[where]?.[i]];
      if (!a || !b) off.push(`${where} | ${name} | not drawn`);
      else off.push(...counts(a, b).map(c => `${where} | ${name} | ${c}`), ...[...differences(a, b)].map(d => `${where} | ${name} | ${d.join(": ")}`));
    });
    expect(off).toEqual([]);
  }, 300_000);

  describe.each(WHERE)("%s", where => {
    it.each(NAMES)("%s: not set and Left are one picture, the words at the left end of their column", name => {
      const plain = cards("not set", where, name);
      expect(cards("left", where, name)).toEqual(plain);
      plain.forEach((card, i) => {
        stands(card, "left", `answer ${i + 1}`);
        if (card.picture !== "none") expect(Number(card.picture.split(" ")[0]), `answer ${i + 1}: the picture stands right of the words' column`).toBeGreaterThanOrEqual(card.column[1]);
      });
    });
    it.each(NAMES.flatMap(name => (["center", "right"] as const).map(align => [name, align] as const)))("%s, %s: the words move in their column, tick, picture and height stay", (name, align) => {
      const plain = cards("not set", where, name);
      cards(align, where, name).forEach((card, i) => {
        stands(card, align, `answer ${i + 1}`);
        const { tick, picture, height, column } = plain[i]!;
        expect({ tick: card.tick, picture: card.picture, height: card.height, column: card.column }).toEqual({ tick, picture, height, column });
      });
    });
    it.each(Object.keys(OTHERS))("%s, the Other card: Left as not set, Center and Right move its words and its arrow together", name => {
      const at = (align: string) => { const json = others[align]?.[where]?.[Object.keys(OTHERS).indexOf(name)]?.["other"]?.[0]?.[0]; expect(json, `${name}: the Other card at ${where}, ${align}`).toBeDefined(); return JSON.parse(json!) as { inside: [number, number]; group: [number, number]; gap: number | null; height: number }; };
      const plain = at("not set"), mid = ([a, b]: [number, number]) => (a + b) / 2, off = (align: string, by: number) => { const { gap, height, inside } = at(align); expect(Math.abs(by), `${align}: ${JSON.stringify(at(align))}`).toBeLessThanOrEqual(1.5); expect({ gap, height, inside }).toEqual({ gap: plain.gap, height: plain.height, inside: plain.inside }); };
      expect(at("left")).toEqual(plain);
      expect(at("one answer"), "an alignment of one answer is not the Other card's").toEqual(plain);
      off("left", at("left").group[0] - plain.inside[0]);
      off("center", mid(at("center").group) - mid(plain.inside));
      off("right", at("right").group[1] - plain.inside[1]);
    });
    it.each(NAMES.flatMap(name => (["center", "right"] as const).map(align => [name, align] as const)))("%s: one answer says %s, the part says nothing: only its words move", (name, align) => {
      const plain = cards("not set", where, name), now = cards(`only ${align}`, where, name);
      stands(now[0]!, align, "answer 1");
      expect({ ...now[0]!, lines: null }).toEqual({ ...plain[0]!, lines: null });
      expect(now.slice(1)).toEqual(plain.slice(1));
    });
    it.each(NAMES)("%s: one answer says Right, the part says Left", name => {
      cards("one answer", where, name).forEach((card, i) => stands(card, i === 0 ? "right" : "left", `answer ${i + 1}`));
    });
  });
});
