import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { roleById, validateLook } from "../src/public/leadgen/look";
import { sectionControl } from "./dyn-section-control";
import { studioControl } from "./helpers/part-style";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { ROOT, closePages, measure, differences, part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";

const entry = "part-choice";
const types = [
  [entry, "ButtonAnswerGroup"], [entry, "IconCardAnswerGrid"],
  ["part-picture-answers", "ImageCardAnswerGrid"], ["part-multi-select", "MultiChoiceCardGroup"],
] as const;
const order = { left: "before", right: "after", top: "above", background: "behind" };
const places = ["canvas", "page", "preview", "play"];
const layouts = [
  ["Tall cards", "cards", "answer_style", "tall_cards"],
  ["List with circles", "list", "choice_look", "list_circles"],
  ["Picture on the right", "picture_right", "choice_look", "picture_right"],
  ["Pills", "pills", "choice_look", "pills"],
] as const;

function question(kind: string, type: string, n: number): Obj {
  return { ...part(kind, n), type, choices: ["shield", "umbrella", "lock"].map((icon, i) => ({
    label: "Answer " + i, value: "a" + i, analytics_id: "id_" + i, icon,
    ...(type === "ImageCardAnswerGrid" && { imageMediaId: "hero.webp" }),
  })), props: { dyn: { answer_media: { size: "s", items: { a0: { kind: "emoji", emoji: "☀" } } } } } };
}

for (const [index, [, type]] of types.slice(0, 2).entries()) describe("piece " + (4 + index), () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); });
  afterAll(async () => { await editor?.stop(); await closePages(); });
  for (const width of WIDTHS) for (const [label, value, group, stored] of layouts) {
    it(`T476.1-17 P10:CRA-130 ${type} → ${label} ${width}`, async () => {
      const old = editor.part(entry);
      const start = question(entry, type, 1);
      start.internal_field = old.internal_field;
      start.props.dyn.answer_media.place = "left";
      editor.setPart(entry, start);
      const row = editor.page.locator('[data-look-preset="part-choice/style/look"] [data-look-control="chips"]');
      const open = async () => { await editor.open(entry, width); await editor.tab("Style"); };
      try {
        await open();
        await sectionControl(row, label);
        expect.soft(await studioControl(row).selected(), "pressed " + label).toEqual([label]);
        await editor.save();
        const saved = editor.part(entry);
        expect.soft(saved.type, "saved answer type").toBe(type);
        expect.soft(saved.look?.answer_card?.["place.variant"], "saved variant for " + label).toBe(value);
        await open();
        expect.soft(await studioControl(row).selected(), "reopened " + label).toEqual([label]);
        const legacy = { ...start, question_id: saved.question_id,
          props: { dyn: { ...start.props.dyn, [group]: { look: stored } } } };
        const draw = (node: Obj) => measure([ROOT(node.question_id)], lookFixture({ parts: [node] }));
        const actual: Obj = await draw(saved), reference: Obj = await draw(legacy);
        for (const place of places) {
          const where = place + " " + width;
          const a = actual[where]?.[0], b = reference[where]?.[0];
          const seen = a && b ? [...differences(a, b)].slice(0, 1) : ["missing drawing"];
          expect.soft(seen, `Pressed ${label}, ${where} saw ${JSON.stringify(seen)}, expected legacy ${stored}`).toEqual([]);
        }
      } finally { editor.setPart(entry, old); }
    }, 120_000);
  }
});

// Read the actual button, including the child inserted by the visitor pack.
function boxes({ roots }: { roots: string[] }) {
  return roots.map(root => {
    const group = document.querySelector(root);
    const media = group?.querySelector('[data-lg-choice="a0"] > .lg-l2-media') as HTMLElement | null;
    if (!media) return null;
    const button = media.parentElement!, b = button.getBoundingClientRect(), m = media.getBoundingClientRect();
    const range = document.createRange(), walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (node.textContent?.includes("Answer 0")) break;
    if (!node) return null;
    range.selectNodeContents(node);
    const t = range.getBoundingClientRect();
    const direction = getComputedStyle(media).position === "absolute" ? "background"
      : m.bottom <= t.top + 1 ? "top" : m.right <= t.left + 1 ? "left" : m.left >= t.right - 1 ? "right" : "overlap";
    return { box: [[direction, ...[m.width, m.height, m.x-b.x, m.y-b.y, b.width, b.height,
      t.x-b.x, t.y-b.y, t.width, t.height].map(v => String(Math.round(v * 10) / 10))]] };
  });
}

describe("piece 6", () => {
  afterAll(closePages);
  const samples = types.flatMap(([kind, type]) => Object.entries(order).map(([place, value], i) => {
    const row = MAP_ROWS.find(r => r.control === kind + "/style/pictures-and-icons-on-the-answers/place");
    const role = row?.role === "answer_card" && (row.kind || kind === "part-multi-select") ? "answer_card" : "answer_picture";
    const node = question(kind, type, 1 + i + 4 * types.findIndex(t => t[1] === type));
    const old = structuredClone(node);
    old.props.dyn.answer_media.place = place;
    node.look = { [role]: { "place.order": value } };
    return { kind, type, place, value, row, role, old, node };
  }));
  const draw = (parts: Obj[]) => measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts }), boxes);
  const compare = async () => ({ legacy: await draw(samples.map(s => s.old)), own: await draw(samples.map(s => s.node)) });
  let result: ReturnType<typeof compare>;
  const read = () => result ??= compare();

  for (const width of WIDTHS) {
    it(`T476.1-18 P10:CRA-131 real answer media bindings and rendered positions ${width}`, async () => {
      const failures: string[] = [];
      for (const { kind, row, place, role, node, value } of samples) {
        if (row?.kind !== "look" || row.role !== role || row.options[place]?.["place.order"] !== value ||
          bindingProblems(row).length || validateLook(node.look, "part").length)
          failures.push(`${kind} ${place} saw ${row?.kind || "unmapped"}, expected ${role}.place.order=${value}`);
      }
      const { own }: Obj = await read();
      for (const where of ["page", "canvas"]) samples.forEach(({ type, place }, i) => {
        const seen = own[where + " " + width]?.[i]?.box?.[0]?.[0];
        if (seen !== place) failures.push(`${where} ${type} saw ${seen}, expected ${place}`);
      });
      expect(failures.length, "Set placement. " + failures.slice(0, 3).join(", ")).toBe(0);
    }, 120_000);

    it(`T476.1-19 P10:ST-208 own order vs stored placement in all four drawings ${width}`, async () => {
      const { legacy, own }: Obj = await read();
      const failures: string[] = [];
      for (const place of places) samples.forEach(({ type, place: expected }, i) => {
        const where = place + " " + width;
        const a = legacy[where]?.[i]?.box?.[0], b = own[where]?.[i]?.box?.[0];
        if (a?.[0] !== expected || JSON.stringify(a) !== JSON.stringify(b))
          failures.push(`${where} ${type} set ${expected}, own=${b}, expected old=${a}`);
      });
      expect(failures.length, failures.slice(0, 3).join(", ")).toBe(0);
    }, 120_000);
  }
});

describe("piece 7", () => {
  afterAll(closePages);
  const parts = types.flatMap(([kind, type], i) => ["left", "top"].map((place, j) => {
    const node = question(kind, type, 1 + i * 2 + j);
    node.props.dyn.answer_media.place = place;
    return node;
  }));
  const draw = () => measure(parts.map(p => ROOT(p.question_id)),
    lookFixture({ parts, theme: { looks: { answer_picture: { "size.width": "43px", "size.height": "37px" } } } }), boxes);
  let result: ReturnType<typeof draw>;
  for (const width of WIDTHS) it(`T476.1-24 P10:HO-157 inserted emoji picture box on eight examples ${width}`, async () => {
    const seen: Obj = await (result ??= draw());
    expect.soft(roleById("answer_picture")?.elements.some(e => e.selector.includes("lg-l2-media")),
      "Looked up answer_picture, expected inserted media selector").toBe(true);
    for (const where of ["page", "canvas"]) parts.forEach((node, i) => {
      const size = seen[where + " " + width]?.[i]?.box?.[0]?.slice(1, 3);
      expect.soft(size, `Set emoji size on ${node.type} ${where}, saw ${size}, expected 43×37`).toEqual(["43", "37"]);
    });
  }, 120_000);
});
