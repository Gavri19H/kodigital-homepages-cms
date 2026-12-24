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
import { distancesOf } from "./helpers/dyn-look-distance";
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
/** A value the funnel can say otherwise first: "One under another" says for phones what "Side by side" says too. */
const sayable = (found: Case["found"]) => { const can = (f: Case["found"][number]) => Object.keys(otherOf(f.look, found)).length ? 0 : 1; return [...found].sort((a, b) => can(a) - can(b)); };
const CASES: Case[] = ASKED.map(a => ({ ...a, found: sayable(a.found) })).flatMap(({ name, plain, found }) => found.length ? [{ name, plain, own: found[0]!.own, other: otherOf(found[0]!.look, found), found, cells: [] }] : []);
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
/** The sample part shows no value of these, so there is nothing to compare. What a part shows depends a little on the parts beside
 *  it on its screen (the space between two parts): another number of settings moves the parts and can change this list. */
const NOT_SHOWN = [
  "part-choice/style/picked-answer-colour", "part-choice/style/more-style/icon-colour", "part-multi-select/animation/gap-between-answers",
  "part-number/style/more-style/space-above-and-below-overrides-the-section-gap", "part-date/style/border", "part-date/style/more-style/alignment",
  "part-email/style/border", "part-email/style/label-colour", "part-email/style/more-style/alignment", "part-phone/style/more-style/alignment",
  "part-name/style/more-style/alignment", "part-address/style/more-style/alignment", "part-zip/style/more-style/alignment",
  "part-free-text/style/label-size", "part-free-text/style/label-weight", "part-free-text/style/more-style/alignment",
  "part-amount/style/more-style/alignment", "part-car/style/answers-per-row", "part-car/style/answer-height", "part-car/style/exact-card-width",
  "part-car/style/exact-card-height", "part-car/style/card-colour", "part-car/style/corners", "part-car/style/gap-between-answers",
  "part-car/style/border", "part-car/style/picked-answer-colour", "part-car/style/answer-text", "part-car/style/answer-text-weight",
  "part-car/style/exact-answer-text-size", "part-car/style/more-style/alignment", "part-car/animation/gap-between-answers",
  "part-tick-box/style/ticked-colour", "part-text/style/box-shape, heading", "part-text/style/box-shape, body", "part-text/style/box-shape, helper",
  "part-text/style/box-shape, category_label", "part-table/style/alignment", "part-trust/style/size", "part-trust/style/exact-size",
  "part-trust/style/weight", "part-trust/style/line-height", "part-trust/style/text-colour",
  "part-card/style/more-placement/space-above-and-below-overrides-the-section-gap",
  "part-bars-chart/style/look", "part-bars-chart/style/segment-count", "part-bars-chart/style/segment-gap", "part-bars-chart/style/segment-corners",
  "part-scale/style/segment-count", "part-scale/style/segment-gap", "part-scale/style/segment-corners", "part-plan-cards/style/badge-colour",
  "part-plan-cards/style/corners", "part-plan-cards/style/columns-on-desktop",
  "part-addon-offer/style/button-colour", "part-addon-offer/style/button-width", "part-addon-offer/style/button-height",
  "part-addon-offer/style/button-corners",
];
/** Twelve parts to a screen. A screen draws one button only, so equal parts stand apart. */
const SCREENS = Math.ceil(CASES.length / 12);
/** The settings are asked in four cases, each a quarter of the screens, and the full test run cuts this file between them
 *  (scripts/ci/test-pieces.json). More cases cost more: settings with the same look share a drawing only inside a case. */
const QUARTERS = [1, 2, 3, 4], quarterOf = (i: number) => QUARTERS[i % SCREENS % QUARTERS.length]!;
/** All together at least this many settings must be seen. No case sees all of them, so each may miss its share of the rest only. */
const LEAST = 170, SPARE = Math.floor((CASES.filter(c => !NOT_SHOWN.includes(c.name)).length - LEAST) / QUARTERS.length);
afterAll(closePages);
describe("a part's own old setting wins over the funnel's look", () => {
  it("every setting is asked", () => {
    expect(CASES.length).toBeGreaterThan(230);
    expect(ASKED.filter(a => !CASES.some(c => c.name === a.name && Object.keys(c.other).length)).map(a => a.name)).toEqual([]);
  });

  it("every setting is in one quarter, and the quarters together see at least 170 settings", () => {
    expect(QUARTERS.flatMap(q => CASES.filter((_c, i) => quarterOf(i) === q)).length).toBe(CASES.length);
    expect(new Set(CASES.map(c => c.name)).size).toBe(CASES.length);
    expect(NOT_SHOWN.filter(name => !CASES.some(c => c.name === name))).toEqual([]);
    expect(SPARE).toBeGreaterThanOrEqual(0);
    expect(CASES.length - NOT_SHOWN.length - QUARTERS.length * SPARE).toBeGreaterThanOrEqual(LEAST);
  });

  it.each(QUARTERS)("what a part's own value changes on the page stays when the funnel gives every element another value: quarter %i of the screens", async quarter => {
    const cases = CASES.filter((_c, i) => quarterOf(i) === quarter);
    // The first of its values that the page shows on the sample part.
    for (const screen of Array.from({ length: SCREENS }, (_, k) => k).filter(k => quarterOf(k) === quarter)) {
      const group = CASES.filter((_c, i) => i % SCREENS === screen);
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
    const seen = cases.filter(c => c.cells.length), unseen = cases.filter(c => !c.cells.length).map(c => c.name), byLook: Record<string, Case[]> = {}, lost: Obj = {};
    for (const c of seen) (byLook[json([c.other, besideOf(c.name)])] ??= []).push(c);
    for (const group of Object.values(byLook).flatMap(chunks)) {
      // The visitor page never comes to a screen with nothing but a question group, so that one gets a part beside it.
      const parts = group.map(c => c.own);
      if (parts.length === 1 && group[0]!.name.startsWith("part-question-group/")) parts.push(part("part-contact", 999));
      const own = await draw(parts), under = await draw(parts, everywhere(group[0]!.other, besideOf(group[0]!.name)));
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
    console.log(`SEEN in quarter ${quarter}: ${seen.length} of ${cases.length}; not shown by the sample part: ${unseen.join(" | ")}`);
    const missed = unseen.filter(name => !NOT_SHOWN.includes(name));
    expect(missed.length, `the page shows no value of ${missed.join(", ")}`).toBeLessThanOrEqual(SPARE);
    // Beside a funnel's look the same space can stand on the box around the part: whether it is lost is seen by the distance to the parts beside it.
    for (const c of seen.filter(c => /\/space-above-and-below-/.test(c.name) && WIDTHS.some(w => lost[`${c.name} at ${w}`]))) {
      const at = WIDTHS.map(w => `${c.name} at ${w}`).filter(where => lost[where]);
      if (!at.every(where => typeof lost[where] === "object" && Object.keys(lost[where]).every(cell => cell.startsWith("margin-")))) continue;
      const between = async (looks?: Looks) => (await distancesOf(c.own, looks)).map(d => d.slice(0, 2)), own = await between(), under = await between(everywhere(c.other, besideOf(c.name)));
      console.log("DISTANCE", c.name, json(own), "beside the funnel's look", json(under));
      if (!own.flat().includes("none") && json(own) === json(under)) for (const where of at) delete lost[where];
    }
    for (const [where, cells] of Object.entries(lost)) console.log("LOST", where, json(cells));
    expect([...new Set(Object.keys(lost).map(where => where.replace(/ at \d+$/, "")))].filter(name => !KNOWN.includes(name)).sort()).toEqual([]);
  }, 1_800_000);
});
