// C1 · A choice that writes fewer values than the one before it leaves none of that one's behind, and takes no value that was set by hand.
import { describe, expect, it } from "vitest";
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
      // Stored alike: "Outline only" with a border of its own that is the very same one. The panel shows Outline then (the table below).
      const both: Obj = { ...row.options[String(a)], ...theirs };
      if (Object.values(row.options).some(o => Object.keys(theirs).every(key => key in o) && Object.entries(o).every(([key, value]) => both[key] === value))) continue;
      if (a === b || Object.keys(row.options[String(b)] ?? {}).some(key => key in theirs)) continue;
      const first = pick(nodeOf(row.entry), row, a), node = { ...first, look: { ...first.look, [row.role]: { ...first.look?.[row.role], ...theirs } } };
      expect(pick(node, row, b).look[row.role], `${row.control}: ${a} to ${b} beside ${other.control}`).toMatchObject(theirs);
    }
  }
});

/** Card in the real panel: opened with what is stored, pressed, saved. One panel for all, as in the Studio: opening another part, coming
 *  back, Undo and a loaded page all fill the same panel again. */
let page: { document: ReturnType<typeof miniDocument>; inspector: any } | undefined;
function panel(stored: Obj, draft?: Obj) {
  // A copy: the panel writes into the record it is given.
  const node = structuredClone(draft ?? (partReadBack({ components: [stored] }) as { components: Obj[] }).components[0]!);
  if (!page) {
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-card"] })), window = {} as { __LG_INSPECTOR__: any };
    new Script(inspectorClientScript()).runInNewContext({ window, document });
    page = { document, inspector: window.__LG_INSPECTOR__ };
  }
  const { document, inspector } = page;
  inspector.populate("part-card", node);
  const options = (name: string) => document.querySelector(`[data-insp-control="part-card/style/${name}"]`)!.querySelectorAll("[data-insp-option]");
  const draftNow = (): Obj => structuredClone(inspector.collect(node).record);
  return { shows: (name: string) => options(name).filter(o => o.getAttribute("aria-pressed") === "true").map(o => o.getAttribute("data-insp-option")).join(),
    press: (name: string, label: string) => options(name).find(o => o.getAttribute("data-insp-option") === label)!.click(), draft: draftNow,
    save: (): Obj => { const before = { components: [stored] }, sent = { components: [draftNow()] };
      return (writePartEdits(partWithoutEchoes(before, sent), partLookEdits(before, sent, undefined, true)) as { components: Obj[] }).components[0]!; } };
}
/** What the two settings mean together, in words of the panel, written here by hand: a border of its own over the one Outline brings. */
const CLEAR = { "box.fill.colour": "#00000000" }, NEUTRAL = { "box.border.width": 1, "box.border.style": "solid", "box.border.colour": "border" };
const FILL: Obj = { Card: {}, "Outline only": { ...CLEAR, ...NEUTRAL }, None: CLEAR }, EDGE: Obj = { "Card colour": undefined, None: { "box.border.width": 0, "box.border.style": "none" }, Neutral: NEUTRAL };
const meant = (fill: string, edge: string): Obj => EDGE[edge] ? { ...(fill === "Card" ? {} : CLEAR), ...EDGE[edge] } : FILL[fill];
const card = (look: Obj): Obj => ({ type: "CardPanel", question_id: "q", ...(Object.keys(look).length && { look: { info_card: look } }) });
/** The Card's fill said out loud is the same picture as none. */
const drawn = (node: Obj): Obj => { const look = { ...node.look?.info_card }; if (look["box.fill.colour"] === "card_background") delete look["box.fill.colour"]; return look; };

describe("Card: Background and Border, every order", () => {
  const PRESSES = [["background", "Card"], ["background", "Outline only"], ["background", "None"], ["border", "None"], ["border", "Neutral"], ["border", "Card colour"]] as const;
  const WAYS = ["same visit", "left and back", "Undo", "Undo and Redo", "saved and loaded again"] as const;
  const STORED = [["nothing", {}], ["Card", { "box.fill.colour": "card_background" }], ["Outline", FILL["Outline only"]], ["None with Neutral", meant("None", "Neutral")]] as const;
  it.each(STORED.flatMap(([name, look]) => WAYS.map(way => [name, way, look] as const)))("stored %s, %s", (_name, way, look) => {
    for (const first of PRESSES) for (const second of PRESSES) {
      const label = `${first.join(" ")}, then ${second.join(" ")}`;
      let stored = card(look), ui = panel(stored);
      const opened = ui.draft();
      // Fills the panel again, so nothing is pressed after it in the same visit.
      const check = (when: string) => {
        const shows = [ui.shows("background"), ui.shows("border")] as const, saved = ui.save();
        expect(drawn(saved), `${label}, ${when}: shows ${shows.join(" + ")}`).toEqual(meant(...shows));
        const again = panel(saved);
        expect(meant(again.shows("background"), again.shows("border")), `${label}, ${when}: opened again`).toEqual(drawn(saved));
        expect(drawn(again.save()), `${label}, ${when}: saved again without a press`).toEqual(drawn(saved));
        return saved;
      };
      ui.press(first[0], first[1]);
      expect(ui.shows(first[0]), label).toBe(first[1]);
      if (way !== "same visit") {
        const pressed = ui.draft(), saved = check("first press");
        if (way === "left and back") ui = panel(stored, pressed);
        if (way === "Undo" || way === "Undo and Redo") ui = panel(stored, opened);
        if (way === "Undo and Redo") { check("undone"); ui = panel(stored, pressed); }
        if (way === "saved and loaded again") { stored = saved; ui = panel(stored); }
      }
      ui.press(second[0], second[1]);
      expect(ui.shows(second[0]), label).toBe(second[1]);
      check("second press");
    }
  });
});
it("Card: a border of another kind stays when the background changes, and goes with a press on Border", () => {
  for (const own of [{ ...NEUTRAL, "box.border.colour": "brand_primary" }, { ...NEUTRAL, "box.border.width": 3 }, { ...NEUTRAL, "box.border.colour": "#123456" }]) {
    for (const [fill, look] of [["Card", {}], ["Soft wash", { "box.fill.colour": "surface_wash" }], ["Outline only", CLEAR]] as const) {
      const ui = panel(card({ ...CLEAR, ...own }));
      ui.press("background", "Soft wash");
      ui.press("background", fill);
      expect(drawn(ui.save()), `${JSON.stringify(own)} ${fill}`).toEqual({ ...look, ...own });
      ui.press("border", "Accent");
      expect(drawn(ui.save())).toEqual({ ...look, ...NEUTRAL, "box.border.colour": "accent" });
    }
  }
});
