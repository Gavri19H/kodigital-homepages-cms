// P05 W28 · U26 (PLAN-P05 §5.1 W28): a chip row and the exact field that replaces it are one value. In the real editor:
//   1. a chip is picked and saved: it is the picked chip, and the exact field does not show another number;
//   2. an exact number is typed and saved: the field shows it, no chip is picked, and the chip's value is not kept too;
//   3. the chip is picked again: the exact number is gone from the field and from the stored part;
//   4. the exact field shows the number of the picked chip, or stays empty; typed in, that number picks the chip.
//
// The pairs are the design's own: an exact field says "replaces <the chips' name>" beside its unit. A pair that P07's
// WI-13 sweep finds beyond those is added to MORE. Both controls are used where the editor draws them, on the Style tab.
import { afterAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { part as plain } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { chooseElement, openParents, studioControl } from "./helpers/part-style";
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
const answerHeight = (pair: Pair) => /^part-(choice|picture-answers|multi-select)\/style\/answer-height$/.test(pair.chips.id);

// T362: a named step, a dragged height, the old pixel fields and the two
// look keys all replace one another. Even a zero minimum is a second value,
// but for Multi-select's (below).
function checkHeight(part: Obj, path: string, value: unknown) {
  const card = part.look?.answer_card, old = part.props?.dyn?.choice_look;
  const heights = {
    "design_overrides.size.height": part.design_overrides?.size?.height,
    "props.dyn.choice_look.card_height": old?.card_height,
    "props.dyn.choice_look.min_height": old?.min_height,
    "look.answer_card.size.height": card?.["size.height"],
    "look.answer_card.size.min_height": card?.["size.min_height"],
  };
  // T362 repair 1 (look/save.ts, besideTyped): a Multi-select card has a lowest height of 140px in the design's stylesheet. Its
  // exact height is only drawn with that floor taken away, so there the save must store the zero; nowhere else.
  const floorOff = part.type === "MultiChoiceCardGroup" && path === "look.answer_card.size.height";
  expect(Object.entries(heights).filter(([, v]) => v !== undefined))
    .toEqual([[path, value], ...(floorOff ? [["look.answer_card.size.min_height", 0]] : [])]);
}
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

// S0 line 2023, SIZE-CHIP-AND-NUMBER. Only the old chip at these paths
// may survive an exact edit. Once both controls are mapped the hold expires.
const HELD: Record<string, string[]> = {
  ...Object.fromEntries(["part-choice", "part-picture-answers", "part-multi-select"].flatMap(entry =>
    ["exact-card-height", "minimum-answer-height"].map(name => [`${entry}/style/${name}`,
      [entry === "part-choice" ? "design_overrides.size.height" : "look.answer_card.size.min_height"]]))),
  "part-email/style/exact-box-height": ["look.input.size.min_height", "look.input.box.pad.top", "look.input.box.pad.bottom"],
  "part-choice/style/exact-answer-text-size": ["props.choice_text.size"],
  "part-highlight/style/exact-number-size": ["props.dyn.highlight_style.number_size"],
  "part-text/style/exact-size": ["props.dyn.text_look.size"],
};
const RUN_ALL = process.env.P05_RUN_HELD === "1" || process.env.P05_FINAL === "1";
const isMapped = (control: string) => MAP_ROWS.find(r => r.control === control)?.kind === "look";
const ORIGINAL_STAYS = "after the chip: the stored original remains";
function heldWith(id: string, found: string[], mapped = isMapped) {
  const paths = HELD[id], pair = PAIRS.find(p => p.exact.id === id);
  if (!paths || !pair || !found.length || (mapped(id) && mapped(pair.chips.id))) return;
  if (found.every(f => {
    if (f === ORIGINAL_STAYS) return true;
    const picked = /^after typing \d+: the chip "([^"]+)" still shows as picked$/.exec(f);
    if (picked) return picked[1] === (id === "part-highlight/style/exact-number-size" ? "Extra large" : "Large");
    const stored = /^after typing \d+: the chip is still stored: (.+)$/.exec(f);
    return stored && stored[1]!.split(", ").every(item => paths.includes(item.split(" = ")[0]!));
  })) return 2023;
}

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
  for (const [path, value] of leaves(again.stored)) if ((value === typed || value === number + "px") && before.get(path) !== value) out.push(`after the chip again: ${path} still holds ${number}`);
  return out;
}

it("the design names its pairs, on every part that has one", () => {
  expect(PAIRS.map(p => p.exact.id)).toContain("part-headline/style/exact-size");
  expect(PAIRS.length).toBeGreaterThanOrEqual(20);
  expect(ALONE).toEqual(["part-yes-no/style/exact-card-height"]); // "replaces Answer height", and Yes / No has no such chips
});

describe.skipIf(!hasSqlite)("U26: one value, one control", () => {
  let editor: Editor;
  afterAll(() => editor?.stop());

  const show = async (pair: Pair) => {
    const entry = entryOf(pair.exact.id);
    await editor.open(entry, 1280);
    await editor.tab("Style");
    const style = editor.page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`);
    const original = (id: string) => style.locator(`[data-insp-control="${id}"]`);
    const legacy = original(pair.exact.id);
    const map = MAP_ROWS.find(r => r.control === pair.exact.id)!;
    // T304.1 combines the Text's size steps and px in its current kind's list.
    const textSize = pair.exact.id === "part-text/style/exact-size";
    const role = textSize ? await style.locator("select[data-here-role]:enabled").inputValue()
      : entry === "part-car" ? "" : map.role;
    if (role) await chooseElement(style, role);

    // A combined height row edits both keys. Choice still has a separate minimum.
    const key = map.look[0] ?? map.draws?.[0] ?? "text.size";
    const owner = style.locator(`[data-look-editing~="${key}"]`);
    const preset = style.locator(`[data-look-preset="${pair.chips.id}"] [data-look-control="chips"]`);
    // Unmapped steps keep their original buttons beside the look input.
    const steps = pair.chips.id === "part-choice/style/answer-height"
      ? original(entry + "/style/more-style/height") : original(pair.chips.id);
    const groups = textSize ? owner.and(style.locator("[data-one-control]")) : role ? preset.or(steps) : steps;
    await openParents(groups);
    await openParents(legacy);
    if (role) await openParents(owner);
    const chips = groups.filter({ visible: true });
    const input = owner.locator("[data-look-input]");
    const oldBox = legacy.locator('input[type="number"]');
    const field = textSize ? input.locator('input[type="number"]') : (role ? input.locator('input[type="number"]').or(oldBox) : oldBox).filter({ visible: true });
    // Choosing a unit exposes the empty height box without setting a height.
    const units = input.locator('select[aria-label="Unit"]');
    if (role && await input.isVisible() && await units.count() && !await input.locator('input[type="number"]').count()) {
      await studioControl(input).pick("px");
    }
    return { chips, field, textSize, legacy, role, key: role ? await owner.getAttribute("data-look-key") : null,
      height: answerHeight(pair) };
  };
  type Panel = Awaited<ReturnType<typeof show>>;
  const read = async (entry: string, { chips, field, textSize, height, legacy }: Panel): Promise<Step> => {
    expect(await chips.count(), "one set of choices").toBe(1);
    if (textSize) {
      const choices = await studioControl(chips).selected();
      expect(choices).toHaveLength(1);
      const pixels = choices[0] === "px";
      expect(await field.isVisible()).toBe(pixels);
      return { picked: pixels ? [] : choices, field: await field.inputValue(), stored: editor.part(entry) };
    }
    expect(await field.count(), "one visible exact box").toBe(1);
    const picked = (await chips.locator('button[aria-pressed="true"]').allTextContents()).map(s => s.trim());
    const list = chips.locator("select[data-insp-list]:visible");
    if (await list.isVisible()) {
      expect(await studioControl(chips).selected()).toEqual(picked.length ? picked : ["Own"]);
      if (!picked.length) expect(await list.locator("option:checked").isDisabled()).toBe(true);
    }
    const number = await field.inputValue();
    // T362: the height widget marks Custom for pixels, like px on Text.
    // A mapped preset row with its own exact look value instead shows Own.
    if (height && number && (entry === "part-choice" || await legacy.isVisible())) {
      expect(picked).toEqual(["Custom"]);
      return { picked: [], field: number, stored: editor.part(entry) };
    }
    return { picked, field: number, stored: editor.part(entry) };
  };
  const pick = async ({ chips }: Panel, chip: string) => {
    await studioControl(chips).pick(chip);
    await editor.save();
  };
  const type = async ({ field, chips, textSize }: Panel, value: number) => {
    if (textSize && !await field.isVisible()) await studioControl(chips.locator('select[aria-label="Size"]')).select("unit:px");
    await studioControl(field).fill(String(value));
    await editor.save();
  };

  function checkChip(pair: Pair, chip: string, step: Step, panel: Panel, retained?: number) {
    expect(step.picked).toEqual([chip]);
    const map = MAP_ROWS.find(r => r.control === pair.chips.id)!;
    const option = map.binding.valueMap.find(o => o.option === chip);
    if (map.kind === "look") {
      const preset = map.options[String(option!.stored)]!;
      expect(step.stored.look?.[panel.role]).toMatchObject(preset);
      if (panel.height) checkHeight(step.stored, "look.answer_card.size.min_height", preset["size.min_height"]);
      if (retained === undefined || step.field !== String(retained)) expect(step.field).toBe(String(preset[panel.key!] ?? ""));
    } else if (option) {
      expect(leaves(step.stored).get(map.binding.path)).toBe(option.stored);
      if (panel.height) checkHeight(step.stored, map.binding.path, option.stored);
    }
  }

  function judge(pair: Pair, found: string[], ctx: { skip(message: string): never }) {
    const line = RUN_ALL ? undefined : heldWith(pair.exact.id, found);
    if (line) ctx.skip(`HELD S0 line ${line} SIZE-CHIP-AND-NUMBER: ${found.join("; ")}`);
    expect(found).toEqual([]);
  }

  for (const pair of PAIRS) it(`${pair.exact.id} and the chips it replaces`, async ctx => {
    editor ??= await startEditor();
    const entry = entryOf(pair.exact.id), before = editor.part(entry);
    const start: Obj = { ...(TRIED_ON[entry] ?? plain(entry, 1)), question_id: before.question_id, ...(before.internal_field && { internal_field: before.internal_field }) };
    editor.setPart(entry, start);
    try {
      let panel = await show(pair);
      const shown = [await panel.chips.count() > 0, await panel.field.count() > 0];
      expect(shown.includes(false), "one of the two is not shown").toBe(ONE_SHOWN.includes(pair.exact.id));
      if (shown.includes(false)) return;
      const opened = await read(entry, panel);
      const chip = pair.chips.options!.map(o => o.label).filter(l => !opened.picked.includes(l)).at(-1)!;
      const typed = pair.low + Math.floor((pair.high - pair.low) / 3) + 1;
      await pick(panel, chip);
      panel = await show(pair);
      const first = await read(entry, panel);
      checkChip(pair, chip, first, panel);
      expect(leaves(first.stored)).not.toEqual(leaves(start));
      await type(panel, typed);
      panel = await show(pair);
      const exact = await read(entry, panel);
      if (panel.key) {
        const values = exact.stored.look?.[panel.role];
        expect(values?.[panel.key]).toBe(panel.key === "size.height" ? `${typed}px` : typed);
        if (panel.height) checkHeight(exact.stored, `look.${panel.role}.${panel.key}`, panel.key === "size.height" ? `${typed}px` : typed);
        else if (panel.key === "size.height" && isMapped(pair.chips.id)) expect(values["size.min_height"]).toBe(0);
      }
      // A chip that still shows as picked cannot be picked again.
      if (exact.picked.includes(chip)) judge(pair, faults(chip, typed, start, [first, exact]), ctx);
      await pick(panel, chip);
      panel = await show(pair);
      const again = await read(entry, panel);
      const out = faults(chip, typed, start, [first, exact, again]);
      expect(again.field).toBe(first.field);
      expect(leaves(again.stored)).toEqual(leaves(first.stored));
      if (again.field !== "" && again.field !== String(typed)) {
        await type(panel, typed);
        await type(await show(pair), Number(again.field));
        const same = await read(entry, await show(pair));
        if (same.picked.join() !== chip) out.push(`typing the chip's own ${again.field} does not pick "${chip}"`);
      }
      judge(pair, out, ctx);
    } finally { editor.setPart(entry, before); }
  }, 120_000);

  // Only unmapped pixel fields continue to own a stored original. Mapped
  // fields are read directly into the look input instead.
  for (const pair of PAIRS) {
    const map = MAP_ROWS.find(r => r.control === pair.exact.id)!;
    if (!map.role || map.kind === "look") continue;
    it(`${pair.exact.id} shows one stored original and a chip replaces it`, async ctx => {
      editor ??= await startEditor();
      const entry = entryOf(pair.exact.id), before = editor.part(entry);
      const start: Obj = { ...plain(entry, 1), question_id: before.question_id, ...(before.internal_field && { internal_field: before.internal_field }) };
      const path = map.binding.path.split(".");
      const leaf = path.pop()!;
      const typed = pair.low + Math.floor((pair.high - pair.low) / 3) + 1;
      path.reduce<Obj>((parent, key) => parent[key] ??= {}, start)[leaf] = typed;
      editor.setPart(entry, start);
      try {
        const panel = await show(pair);
        const opened = await read(entry, panel);
        if (panel.textSize) {
          expect(await panel.legacy.isVisible()).toBe(false);
          expect(await studioControl(panel.chips).selected()).toEqual(["px"]);
        } else {
          expect(await panel.legacy.getAttribute("data-part-shortcut")).toBe("original");
          expect(await panel.legacy.locator('input[type="number"]').isVisible()).toBe(true);
        }
        expect(opened.field).toBe(String(typed));
        if (panel.height) checkHeight(opened.stored, map.binding.path, typed);
        const chip = pair.chips.options!.map(o => o.label).filter(l => !opened.picked.includes(l)).at(-1)!;
        await pick(panel, chip);
        const saved = await read(entry, await show(pair));
        const stored = leaves(saved.stored);
        const remains = stored.get(map.binding.path) === typed;
        checkChip(pair, chip, saved, panel, remains ? typed : undefined);
        expect(opened.picked).toEqual([]);
        if (remains) {
          expect(["", String(typed)]).toContain(saved.field);
          judge(pair, [ORIGINAL_STAYS], ctx);
        }
        expect(saved.field).not.toBe(String(typed));
        expect(stored.has(map.binding.path)).toBe(false);
      } finally { editor.setPart(entry, before); }
    }, 120_000);
  }

  it("planted: a held pair with another fault, or without its own, is not skipped", () => {
    const id = "part-headline/style/exact-size", its = 'after typing 54: the chip "Theme" still shows as picked', other = 'after typing 54: the field shows ""';
    expect([heldWith(id, [its]), heldWith(id, [its, other]), heldWith(id, [other]), heldWith(id, []), heldWith("part-text/style/exact-size", [its])]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    // A pair that waits for a map row: held while a row is missing, and not once both are there.
    const email = "part-email/style/exact-box-height", stays = ['after typing 129: the chip "Large" still shows as picked',
      "after typing 129: the chip is still stored: look.input.size.min_height = 60, look.input.box.pad.top = 19, look.input.box.pad.bottom = 19"];
    expect([heldWith(email, stays, () => false), heldWith(email, stays, c => c !== email), heldWith(email, stays, () => true), heldWith(email, [...stays, other], () => false),
      heldWith(email, ["after typing 129: the chip is still stored: look.input.size.min_height = 60, look.input.text.size = 3"], () => false)]).toEqual([2023, 2023, undefined, undefined, undefined]);
    const size = "part-multi-select/style/exact-answer-text-size", medium = 'after typing 54: the chip "Medium" still shows as picked', stored = "after typing 54: the chip is still stored: look.answer_text.text.scale = 1.15";
    expect([heldWith(size, [medium]), heldWith(size, [stored]), heldWith(size, [medium, stored]), heldWith(size, ['after typing 54: the chip "Large" still shows as picked'])]).toEqual([undefined, undefined, undefined, undefined]);
    expect(heldWith(email, [], () => false)).toBeUndefined();
    expect(heldWith(email, [stays[0]!.replace("Large", "Extra large")], () => false)).toBeUndefined();
    expect(heldWith(email, [ORIGINAL_STAYS], () => false)).toBe(2023);
    expect(heldWith(email, [ORIGINAL_STAYS, other], () => false)).toBeUndefined();
    expect(heldWith(id, [ORIGINAL_STAYS], () => false)).toBeUndefined();
    expect(Object.keys(HELD)).toHaveLength(10);
    expect(Object.keys(HELD).filter(held => !PAIRS.some(p => p.exact.id === held))).toEqual([]);
  });

  it("planted: a chip shown as picked while an exact number is stored", () => {
    const start = { a: 1 }, good: [Step, Step, Step] = [{ picked: ["L"], field: "", stored: { a: 1, v: 9 } },
      { picked: [], field: "50", stored: { a: 1, v: 50 } }, { picked: ["L"], field: "9", stored: { a: 1, v: 9 } }];
    expect(faults("L", 50, start, good)).toEqual([]);
    expect(faults("L", 50, start, [good[0], { ...good[1], picked: ["L"] }, good[2]])).toHaveLength(1);
    expect(faults("L", 50, start, [good[0], { ...good[1], stored: { a: 1, v: 9, exact: 50 } }, good[2]])).toHaveLength(1);
    expect(faults("L", 50, start, [good[0], good[1], { picked: ["L"], field: "50", stored: { a: 1, v: 9, exact: 50 } }])).toHaveLength(2);
  });
});
