// P05 W28 · U26 (PLAN-P05 §5.1 W28): a chip row and the exact field that replaces it are one value. In the real editor:
//   1. a chip is picked and saved: it is the picked chip, and the exact field does not show another number;
//   2. an exact number is typed and saved: the field shows it, no chip is picked, and the chip's value is not kept too;
//   3. the chip is picked again: the exact number is gone from the field and from the stored part;
//   4. the exact field shows the number of the picked chip, or stays empty; typed in, that number picks the chip.
//
// The pairs are the design's own: an exact field says "replaces <the chips' name>" beside its unit. A pair that P07's
// WI-13 sweep finds beyond those is added to MORE. Both controls are used where the editor draws them, on the Style tab.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { part as plain } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Control = { id: string; label: string; tab: string; unit?: string; options?: { label: string }[] };
const controls: Control[] = [];
(function walk(v: unknown): void {
  if (!v || typeof v !== "object") return;
  const o = v as Partial<Control>;
  if (typeof o.id === "string" && typeof o.label === "string" && typeof o.tab === "string") controls.push(o as Control);
  Object.values(v).forEach(walk);
})(CATALOGUE);
const entryOf = (control: string) => control.split("/")[0]!;

type Pair = { chips: Control; exact: Control; low: number; high: number };
/** Exact fields that name chips their part does not have. */
const ALONE: string[] = [];
const PAIRS: Pair[] = controls.flatMap(exact => {
  const m = /\((\d+)–(\d+), replaces ([^)]+)\)/.exec(exact.unit ?? "");
  if (!m) return [];
  const chips = controls.find(c => entryOf(c.id) === entryOf(exact.id) && c.tab === exact.tab && c.label === m[3] && c.options?.length);
  if (!chips) { ALONE.push(exact.id); return []; }
  return [{ chips, exact, low: Number(m[1]), high: Number(m[2]) }];
});
/** [chips, exact field, lowest, highest] of pairs the design does not mark (REQUESTS lines 20 and 622). */
const MORE: [string, string, number, number][] = [];
for (const [chips, exact, low, high] of MORE) PAIRS.push({ chips: controls.find(c => c.id === chips)!, exact: controls.find(c => c.id === exact)!, low, high });

/** Fields the editor never shows beside their chips: a Car part has no type that has both. */
const ONE_SHOWN = ["part-car/style/exact-card-height", "part-car/style/exact-answer-text-size"];
/** The part a pair is tried on, where the plain part of the add menu does not show it. A single badge is a text part. */
const TRIED_ON: Record<string, Obj> = { "part-trust": { type: "TextBlock", props: { role: "reassurance", text: "Secure checkout" } } };

/** The stored values of a part, by path. */
function leaves(v: unknown, path = ""): Map<string, unknown> {
  if (!v || typeof v !== "object") return new Map([[path, v]]);
  return new Map(Object.entries(v).flatMap(([k, x]) => [...leaves(x, path ? `${path}.${k}` : k)]));
}

/** What is wrong with a pair after the four steps. `shown` = what the editor shows after each step's reload. */
interface Step { picked: string[]; field: string; stored: Obj }
function faults(chip: string, typed: number, start: Obj, [first, exact, again]: [Step, Step, Step?]): string[] {
  const out: string[] = [], number = String(typed);
  if (first.picked.join() !== chip) out.push(`after the chip "${chip}": picked is "${first.picked.join()}"`);
  if (exact.field !== number) out.push(`after typing ${number}: the field shows "${exact.field}"`);
  if (exact.picked.length) out.push(`after typing ${number}: the chip "${exact.picked.join()}" still shows as picked`);
  const before = leaves(start), now = leaves(exact.stored);
  // A chip may set more than the number's property (a box height sets its padding too), so only a whole chip counts.
  const chips = [...leaves(first.stored)].filter(([path, value]) => before.get(path) !== value);
  if (chips.length && chips.every(([path, value]) => now.get(path) === value)) {
    out.push(`after typing ${number}: the chip is still stored: ${chips.map(([path, value]) => `${path} = ${JSON.stringify(value)}`).join(", ")}`);
  }
  if (!again) return out;
  if (again.picked.join() !== chip) out.push(`after the chip again: picked is "${again.picked.join()}"`);
  if (again.field === number) out.push(`after the chip again: the field still shows ${number}`);
  for (const [path, value] of leaves(again.stored)) if (value === typed && before.get(path) !== value) out.push(`after the chip again: ${path} still holds ${number}`);
  return out;
}

it("the design names its pairs, on every part that has one", () => {
  expect(PAIRS.map(p => p.exact.id)).toContain("part-headline/style/exact-size");
  expect(PAIRS.length).toBeGreaterThanOrEqual(20);
  expect(ALONE).toEqual(["part-yes-no/style/exact-card-height"]); // "replaces Answer height", and Yes / No has no such chips
});

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("U26: one value, one control", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());

  const row = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`).first();
  const show = async (entry: string) => {
    await editor.open(entry, 1280);
    await editor.tab("Style");
    // Folded groups are opened: this is not a test of folding.
    await editor.page.evaluate(() => (globalThis as any).document.querySelectorAll("[data-insp-entry] details").forEach((d: any) => { d.open = true; }));
  };
  const state = async (entry: string, pair: Pair): Promise<Step> => {
    await show(entry);
    return {
      picked: await row(pair.chips.id).locator('[data-insp-option][aria-pressed="true"]').evaluateAll(els => els.map(el => el.getAttribute("data-insp-option")!)),
      field: await row(pair.exact.id).locator("input").first().inputValue(), stored: editor.part(entry),
    };
  };
  const pick = async (pair: Pair, chip: string) => { await row(pair.chips.id).locator(`[data-insp-option="${chip}"]`).click(); await editor.save(); };
  const type = async (pair: Pair, value: number) => {
    const field = row(pair.exact.id).locator("input").first();
    await field.fill(String(value));
    await field.blur();
    await editor.save();
  };

  it.each(PAIRS.map(p => [p.exact.id, p] as const))("%s and the chips it replaces", async (_name, pair) => {
    const entry = entryOf(pair.exact.id), before = editor.part(entry);
    const start: Obj = { ...(TRIED_ON[entry] ?? plain(entry, 1)), question_id: before.question_id, ...(before.internal_field && { internal_field: before.internal_field }) };
    editor.setPart(entry, start);
    try {
      const opened = await state(entry, pair);
      const shown = [await row(pair.chips.id).isVisible(), await row(pair.exact.id).isVisible()];
      // Where the part shows only one of the two, there is one control already.
      expect(shown.includes(false), "one of the two is not shown").toBe(ONE_SHOWN.includes(pair.exact.id));
      if (shown.includes(false)) return;
      const chip = pair.chips.options!.map(o => o.label).filter(l => !opened.picked.includes(l)).at(-1)!;
      const typed = pair.low + Math.floor((pair.high - pair.low) / 3) + 1;
      await pick(pair, chip);
      const first = await state(entry, pair);
      await type(pair, typed);
      const exact = await state(entry, pair);
      // A chip that still shows as picked cannot be picked again.
      expect(exact.picked.includes(chip) ? faults(chip, typed, start, [first, exact]) : []).toEqual([]);
      await pick(pair, chip);
      const again = await state(entry, pair);
      const out = faults(chip, typed, start, [first, exact, again]);
      if (again.field !== "" && again.field !== String(typed)) {
        await type(pair, typed);
        await show(entry);
        await type(pair, Number(again.field));
        const same = await state(entry, pair);
        if (same.picked.join() !== chip) out.push(`typing the chip's own ${again.field} does not pick "${chip}"`);
      }
      expect(out).toEqual([]);
    } finally { editor.setPart(entry, before); }
  }, 120_000);

  it("planted: a chip shown as picked while an exact number is stored", () => {
    const start = { a: 1 }, good: [Step, Step, Step] = [{ picked: ["L"], field: "", stored: { a: 1, v: 9 } },
      { picked: [], field: "50", stored: { a: 1, v: 50 } }, { picked: ["L"], field: "9", stored: { a: 1, v: 9 } }];
    expect(faults("L", 50, start, good)).toEqual([]);
    expect(faults("L", 50, start, [good[0], { ...good[1], picked: ["L"] }, good[2]])).toHaveLength(1);
    expect(faults("L", 50, start, [good[0], { ...good[1], stored: { a: 1, v: 9, exact: 50 } }, good[2]])).toHaveLength(1);
    expect(faults("L", 50, start, [good[0], good[1], { picked: ["L"], field: "50", stored: { a: 1, v: 9, exact: 50 } }])).toHaveLength(2);
  });
});
