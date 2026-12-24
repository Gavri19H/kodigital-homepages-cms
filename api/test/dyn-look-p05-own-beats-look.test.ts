// A part's own old setting wins over the funnel's look of the same setting ("part > funnel's own > saved theme"), asked of the
// drawn page and never of the map: the funnel gives the setting another value on EVERY kind of element, and what the part's own
// value changes on the page must stay as it was. dyn-look-b2-precedence puts the funnel's value where the map points, so a row
// that points at an element the page does not draw passed there.
import { afterAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import { validateLook } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import * as project from "../src/public/leadgen/look/project";
import { LOOK_ROLES, type Looks, type LookValues } from "../src/public/leadgen/look/shape";
import { captures, closePages, differences, measureDocs, part, PROPS, put, ROOT, valuesOf, WIDTHS, type Drawing } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const { oldFieldOf } = project;
interface Case { name: string; plain: Obj; own: Obj; other: LookValues; found: { own: Obj; look: LookValues }[]; cells: Map<string, string>[]; }

const captured = captures(), json = JSON.stringify;
const looksOf = (row: MapRow, plain: Obj): { own: Obj; look: LookValues }[] => {
  const values = valuesOf(row, captured);
  return (typeof values === "string" ? [] : values).flatMap(({ writes }) => {
    if (writes.some(w => w.owner !== "part")) return [];
    const own = structuredClone(plain);
    for (const w of writes) put(own, w.path, w.value);
    const look = oldFieldOf(row, own)?.look;
    return look && Object.keys(look).length ? [{ own, look }] : [];
  });
};
/** Written out here, not read from the map: a map that forgets a kind must turn this test red. */
const TEXT_KINDS = [undefined, "heading", "body", "helper", "category_label"];
/** Each stored setting of a part, on each kind of text the part can be. */
const ASKED = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && r.binding.path).flatMap((mapped, at) =>
  (mapped.entry === "part-text" ? TEXT_KINDS : [undefined]).map((kind, k) => {
    const plain = part(mapped.entry, 1000 + at * 10 + k) as Obj;
    if (mapped.entry === "part-text") { plain.props = { ...plain.props }; delete plain.props.role; if (kind) plain.props.role = kind; }
    return { name: `${mapped.control}${mapped.entry === "part-text" ? `, ${kind ?? "no kind"}` : ""}`, plain, found: looksOf(project.rowFor?.(mapped, plain) ?? mapped, plain).sort((x, y) => Number(json(x.own) === json(plain)) - Number(json(y.own) === json(plain))) };
  }));
/** Another value for each key: the setting's own second value, else one that another setting stores for the same key. */
const pool = new Map<string, unknown[]>();
for (const { found } of ASKED) for (const { look } of found) for (const [key, value] of Object.entries(look)) pool.set(key, [...pool.get(key) ?? [], value]);
const otherOf = (look: LookValues, found: { look: LookValues }[]) => {
  const others = Object.entries(look).flatMap(([key, value]) => {
    const other = [...found.map(f => (f.look as Obj)[key]), ...pool.get(key) ?? []].find(v => v !== undefined && json(v) !== json(value));
    return other === undefined ? [] : [[key, other]]; // every setting stores this key with one value: there is nothing to compare
  });
  return Object.fromEntries(others.length ? others : Object.entries(look).filter(([, v]) => typeof v === "number").map(([key, v]) => [key, (v as number) + 8])) as LookValues;
};
const CASES: Case[] = ASKED.flatMap(({ name, plain, found }) => found.length ? [{ name, plain, own: found[0]!.own, other: otherOf(found[0]!.look, found), found, cells: [] }] : []);
/** A look on another element AROUND or INSIDE the words, not on the words: whether it may win is a question of its own (S0). */
const BESIDE: [RegExp, string[]][] = [
  [/^part-button\/style\/label-(size|weight)$/, ["button"]],
  [/^part-choice\/style\/(exact-answer-text-size|answer-text-weight|more-style\/answer-text-colour)$/, ["answer_card", "answer_tick"]],
  [/^part-iconlist\/style\/text-size$/, ["highlight", "list_icon"]], // an icon size for the whole funnel is meant for icons (S0, line 4131 (6))
];
const besideOf = (name: string) => BESIDE.find(([control]) => control.test(name))?.[1] ?? [];
const everywhere = (look: LookValues, beside: string[]): Looks => Object.fromEntries(LOOK_ROLES
  .filter(role => !beside.includes(role) && !validateLook({ [role]: look }, "funnel").length).map(role => [role, look]));
const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 12) }, (_, i) => list.slice(i * 12, i * 12 + 12));
/** The browser names one value in two ways. */
const SAME: Record<string, string> = { start: "flex-start", end: "flex-end" };
const alike = (moved: string, size: number) => { const [a, b] = moved.split(" → ").map(v => SAME[v] ?? v) as [string, string]; return a === b || (/px$/.test(a) && /^[\d.]+$/.test(b) && Math.abs(parseFloat(a) - parseFloat(b) * size) < 0.1); };

const draw = async (parts: Obj[], funnelLooks?: Looks) => {
  const { page } = await drawFourPlaces(lookFixture({ parts, funnelLooks }), 390);
  return Object.values(await measureDocs(parts.map(p => ROOT(p.question_id)), { page })) as (Drawing | null)[][];
};
/** The font size of the element a cell stands on, for a line height written as a share of it. */
const sizeAt = (d: Drawing, cell: string) => { const [, key, i] = /^\S+ on (.*)#(\d+)$/.exec(cell.replace(/^::\w+ /, "")) ?? []; return parseFloat(d[key!]?.[Number(i)]?.[PROPS.indexOf("font-size")] ?? "0"); };
/** Not this test's: they lose today on 8155aa9a too. The visible number field with units is built by the page's script and
 *  can stand without its look (its own repair); the space around Yes/No is with S0. Take a repaired one off this list. */
const KNOWN = [
  "part-number/style/number-colour", "part-number/style/number-size",
  "part-yes-no/style/more-style/space-above-and-below-overrides-the-section-gap",
];
afterAll(closePages);
describe("a part's own old setting wins over the funnel's look", () => {
  it("every setting is asked", () => {
    expect(CASES.length).toBeGreaterThan(230);
    expect(ASKED.filter(a => !CASES.some(c => c.name === a.name && Object.keys(c.other).length)).map(a => a.name)).toEqual([]);
  });

  it("what a part's own value changes on the page stays when the funnel gives every element another value", async () => {
    // The first of its values that the page shows on the sample part. A screen draws one button only, so equal parts stand apart.
    const screens = Math.ceil(CASES.length / 12);
    for (const group of Array.from({ length: screens }, (_, k) => CASES.filter((_c, i) => i % screens === k))) {
      const plain = await draw(group.map(c => c.plain));
      for (let n = 0; n < 5; n++) {
        const left = group.filter(c => !c.cells.length && c.found[n]);
        if (!left.length) break;
        const own = await draw(group.map(c => left.includes(c) ? c.found[n]!.own : c.own));
        for (const c of left) {
          const at = group.indexOf(c), cells = own.map((parts, w) => parts[at] && plain[w]![at] ? differences(plain[w]![at]!, parts[at]!) : new Map<string, string>());
          if (cells.some(set => set.size)) Object.assign(c, { own: c.found[n]!.own, other: otherOf(c.found[n]!.look, c.found), cells });
        }
      }
    }
    const seen = CASES.filter(c => c.cells.length), byLook: Record<string, Case[]> = {}, lost: Obj = {};
    for (const c of seen) (byLook[json([c.other, besideOf(c.name)])] ??= []).push(c);
    for (const group of Object.values(byLook).flatMap(chunks)) {
      const own = await draw(group.map(c => c.own)), under = await draw(group.map(c => c.own), everywhere(group[0]!.other, besideOf(group[0]!.name)));
      group.forEach((c, i) => own.forEach((parts, w) => {
        const where = `${c.name} at ${WIDTHS[w]}`;
        if (!parts[i] || !under[w]![i]) return void (lost[where] = "not drawn");
        for (const [cell, change] of differences(parts[i]!, under[w]![i]!)) {
          const mine = c.cells[w]!.get(cell)?.split(" → ")[1], now = change.split(" → ")[1]!;
          // A field can have the cursor in one of the drawings: the own value drawn again is no loss.
          if (mine !== undefined && mine !== now && !alike(change, sizeAt(parts[i]!, cell))) (lost[where] ??= {})[cell] = change;
        }
      }));
    }
    console.log(`SEEN ${seen.length} of ${CASES.length}; not shown by the sample part: ${CASES.filter(c => !c.cells.length).map(c => c.name).join(" | ")}`);
    expect(seen.length).toBeGreaterThanOrEqual(170);
    for (const [where, cells] of Object.entries(lost)) console.log("LOST", where, json(cells));
    expect([...new Set(Object.keys(lost).map(where => where.replace(/ at \d+$/, "")))].filter(name => !KNOWN.includes(name)).sort()).toEqual([]);
  }, 1_800_000);
});
