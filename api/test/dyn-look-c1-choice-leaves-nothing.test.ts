// C1 · A choice that writes fewer values than the one before it leaves none of that one's behind, and takes no value that was set by hand.
import { expect, it } from "vitest";
import { Script } from "node:vm";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
const nodeOf = (entry: string): Obj => { const [key] = Object.entries(PART_ENTRIES).find(([k, v]) => v === entry && !k.includes("?")) ?? Object.entries(PART_ENTRIES).find(([, v]) => v === entry)!;
  const [type, terms] = key.split("?"), node: Obj = { type, question_id: "q" };
  for (const term of terms?.split("&") ?? []) if (!term.startsWith("!")) { const [path, value] = term.split("="); put(node, path!, value === undefined ? {} : value === "false" ? false : value === "true" ? true : value); }
  return node; };
function put(node: Obj, path: string, value: unknown) { const segs = path.split("."), leaf = segs.pop()!; segs.reduce((o: Obj, k) => o[k] ??= {}, node)[leaf] = value; }
/** The setting's own field set to a choice, saved by the Studio over what is stored. */
function pick(node: Obj, row: MapRow, stored: unknown): Obj {
  const before = { components: [node] }, view = structuredClone(partReadBack(before)) as { components: Obj[] };
  put(view.components[0]!, row.binding.path!, stored);
  return (writePartEdits(partWithoutEchoes(before, view), partLookEdits(before, view, undefined, true)) as { components: Obj[] }).components[0]!;
}
const ROWS = MAP_ROWS.filter(r => r.kind === "look" && r.look_kind === "preset" && r.binding.owner === "part" && r.binding.kind === "scalar" && r.binding.path && !r.binding.fields
  && new Set(Object.values(r.options).map(o => Object.keys(o).sort().join())).size > 1);
/** The keys another setting of the part writes too: whose they are can't be told, so no choice takes them (Card's Background and Border). */
const shared = (row: MapRow) => new Set(MAP_ROWS.filter(r => r.entry === row.entry && r.control !== row.control && r.kind === "look" && r.role === row.role).flatMap(r => [...r.look, ...Object.keys(r.companions ?? {})] as string[]));

it("there are such settings", () => expect(ROWS.map(r => r.control)).toEqual(expect.arrayContaining(["part-plan-cards/style/columns-on-desktop", "part-card/style/background"])));
it.each(ROWS.map(r => [r.control, r] as const))("%s: every choice after every other stores what it stores on an untouched part", (_control, row) => {
  const values = row.binding.valueMap.map(v => v.stored).filter(v => Object.keys(row.options[typeof v === "string" ? v : JSON.stringify(v)] ?? {}).length);
  for (const a of values) for (const b of values) if (a !== b) {
    const theirs = shared(row), alone = pick(nodeOf(row.entry), row, b).look?.[row.role], after = pick(pick(nodeOf(row.entry), row, a), row, b).look?.[row.role];
    const own = (look: Obj) => Object.fromEntries(Object.entries(look).filter(([key]) => key in alone || !theirs.has(key)));
    expect(own(after), `${a}, then ${b}`).toEqual(alone);
  }
});
it("every value of a neighbour survives every choice", () => {
  for (const row of ROWS) for (const other of MAP_ROWS.filter(r => r.entry === row.entry && r.control !== row.control && r.kind === "look" && r.role === row.role)) {
    const values = row.binding.valueMap.map(v => v.stored).filter(v => Object.keys(row.options[typeof v === "string" ? v : JSON.stringify(v)] ?? {}).length);
    for (const theirs of Object.values(other.options).filter(o => Object.keys(o).length)) for (const a of values) for (const b of values) {
      if (a === b || Object.keys(row.options[String(b)] ?? {}).some(key => key in theirs)) continue;
      const first = pick(nodeOf(row.entry), row, a), node = { ...first, look: { ...first.look, [row.role]: { ...first.look?.[row.role], ...theirs } } };
      expect(pick(node, row, b).look[row.role], `${row.control}: ${a} to ${b} beside ${other.control}`).toMatchObject(theirs);
    }
  }
});

/** Card in the real panel: opened with what is stored, pressed, saved. */
function panel(stored: Obj) {
  const node = (partReadBack({ components: [stored] }) as { components: Obj[] }).components[0]!;
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-card"] })), window = {} as { __LG_INSPECTOR__: any };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  window.__LG_INSPECTOR__.populate("part-card", node);
  const options = (name: string) => document.querySelector(`[data-insp-control="part-card/style/${name}"]`)!.querySelectorAll("[data-insp-option]");
  return { pressed: (name: string) => options(name).filter(o => o.getAttribute("aria-pressed") === "true").map(o => o.getAttribute("data-insp-option")).join(),
    press: (name: string, label: string) => options(name).find(o => o.getAttribute("data-insp-option") === label)!.click(),
    save: () => { const before = { components: [stored] }, sent = { components: [window.__LG_INSPECTOR__.collect(node).record] };
      return (writePartEdits(partWithoutEchoes(before, sent), partLookEdits(before, sent, undefined, true)) as { components: Obj[] }).components[0]!.look?.info_card; } };
}
const OUTLINE = MAP_ROWS.find(r => r.control === "part-card/style/background")!.options.outline!, NEUTRAL = MAP_ROWS.find(r => r.control === "part-card/style/border")!.options.neutral!;

it("Card: the border that Outline brought goes in sight of the person, and can be pressed again at once", () => {
  const stored: Obj = { type: "CardPanel", question_id: "q", look: { info_card: { ...OUTLINE } } };
  let ui = panel(stored);
  expect([ui.pressed("background"), ui.pressed("border")]).toEqual(["Outline only", "Neutral"]);
  ui.press("background", "Card");
  expect(ui.pressed("border"), "seen before Save").toBe("Card colour");
  expect(ui.save(), "Card is the default: nothing is stored").toBeUndefined();
  ui.press("border", "Neutral");
  expect(ui.save(), "pressed again in the same visit").toEqual(NEUTRAL);
  ui.press("border", "Brand");
  expect(ui.save()).toEqual({ ...NEUTRAL, "box.border.colour": "brand_primary" });
  ui = panel(stored);
  ui.press("background", "Card"); ui.press("background", "Soft wash"); ui.press("background", "Outline only");
  expect([ui.pressed("border"), ui.save()], "back to Outline").toEqual(["Neutral", OUTLINE]);
});
it("Card: a border of another kind stays when the background changes", () => {
  for (const own of [{ ...NEUTRAL, "box.border.colour": "brand_primary" }, { ...NEUTRAL, "box.border.width": 3 }, { ...NEUTRAL, "box.border.colour": "#123456" }]) {
    const ui = panel({ type: "CardPanel", question_id: "q", look: { info_card: { "box.fill.colour": "#00000000", ...own } } });
    ui.press("background", "Card");
    expect(ui.save()).toEqual(own);
    ui.press("background", "Soft wash");
    expect(ui.save()).toEqual({ "box.fill.colour": "surface_wash", ...own });
  }
});
