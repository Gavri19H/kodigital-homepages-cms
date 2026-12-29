// CRB-006 (PLAN-P05 §5.1 W11, INT §21; REQUESTS lines 742, 2037): "Buttons" and "Icon cards" switch the type of a Choice
// part. They are one Content setting of the part, not looks. In the real editor, at 390 and 1280:
//   1. the setting shows the part's type, whatever its look is;
//   2. the other option changes the type and nothing else, the part stays selected, and one Undo brings the old part back
//      byte for byte;
//   3. saved and loaded again, the new option is the picked one;
//   4. the picked option pressed again changes nothing: no step to undo, nothing to save;
//   5. the old look of the part stays, in both directions. Only "Show each answer's small line" goes with the switch to
//      icon cards, which always show it, and does not come back.
//   6. saved as icon cards, the visitor page draws icon cards; answers without an icon get a star, and one Undo takes it away;
//   7. a switch that is refused (S0, line 2190) leaves the picked option on the old type and the part as it was. Nothing in the
//      product refuses between these two types, so the refusal is planted: the Studio's swapType answers no.
// Fails while the setting is missing. Planted: the setting writes a look key.
import { revealSetting } from "./helpers/dyn-look-style-fields";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { ROOT, closePages, measure, part as plain } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const ENTRY = "part-choice", CONTROL = "part-choice/content/answer-type", TAB = "Content";
const TYPES: Record<string, string> = { Buttons: "ButtonAnswerGroup", "Icon cards": "IconCardAnswerGrid" };

/** Every answer has an icon of its own (icon cards need one), and the first also has a picture. */
const choice = (option: string, dyn: Obj = {}): Obj => ({
  ...plain(ENTRY, 1), type: TYPES[option],
  choices: ["shield", "umbrella", "lock"].map((icon, i) => ({ label: `Answer ${i + 1}`, value: `answer_${i + 1}`, analytics_id: `answer_id_${i + 1}`, icon })),
  props: { dyn: { ...dyn,
    answer_media: { place: "left", size: "s", items: { answer_1: { kind: "picture", media: "hero.webp", alt: "Hero" } } } } },
  look: { answer_card: { "box.border.colour": "accent" } },
});

/** What a press on `option` did to the part beyond its type. */
function faults(before: Obj, after: Obj, option: string): string[] {
  const out: string[] = [], text = (v: unknown) => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
  if (after.type !== TYPES[option]) out.push(`the type is ${after.type}`);
  if (text(after.look) !== text(before.look)) out.push(`CRB-006: the setting wrote a look key: ${text(after.look)}`);
  for (const [i, a] of (before.choices as Obj[]).entries()) if (text(a) !== text(after.choices?.[i])) out.push(`answer ${i + 1} is ${text(after.choices?.[i])}`);
  if (after.choices?.length !== before.choices.length) out.push(`${after.choices?.length} answers`);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!["type", "look", "choices"].includes(key) && text(after[key]) !== text(before[key])) out.push(`${key} is ${text(after[key])}`);
  }
  return out;
}

it("planted, CRB-006: a setting that writes a look key, or loses an answer's value or picture, is caught", () => {
  const before = choice("Buttons"), good = { ...before, type: "IconCardAnswerGrid" };
  expect(faults(before, good, "Icon cards")).toEqual([]);
  expect(faults(before, before, "Icon cards")).toEqual(["the type is ButtonAnswerGroup"]);
  expect(faults(before, { ...good, look: { answer_card: { ...before.look.answer_card, "place.variant": "icon_cards" } } }, "Icon cards")[0]).toMatch(/^CRB-006: the setting wrote a look key/);
  expect(faults(before, { ...good, choices: before.choices.slice(1) }, "Icon cards")).toHaveLength(4);
  expect(faults(before, { ...good, choices: before.choices.map(({ analytics_id: _gone, ...c }: Obj) => c) }, "Icon cards")).toHaveLength(3);
  expect(faults(before, { ...good, props: {} }, "Icon cards")).toEqual(["props is {}"]);
});

describe.skipIf(!hasSqlite)("CRB-006: Choice's answer type is one Content setting", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });
  /** What the visitor page draws for a stored part, at both widths: how many icon cards, and how many plain buttons. */
  const visitor = async (part: Obj) => {
    const seen = await measure([ROOT(part.question_id)], lookFixture({ parts: [part] }));
    return Object.fromEntries(Object.entries(seen).filter(([where]) => where.startsWith("page ")).map(([where, [drawn]]) => {
      const count = (name: string) => Object.entries(drawn ?? {}).filter(([key]) => key.split(" ")[1]!.split(".").includes(name)).reduce((n, [, list]) => n + list.length, 0);
      return [where, { cards: count("lg-card"), buttons: count("lg-btn-answer") }];
    }));
  };

  const setting = () => editor.page.locator(`[data-insp-control="${CONTROL}"]`).first();
  const picked = async () => {
    await revealSetting(setting());
    return setting().locator('[data-insp-option][aria-pressed="true"]').evaluateAll(els => els.map(el => el.getAttribute("data-insp-option")));
  };
  const press = async (option: string) => {
    await revealSetting(setting());
    await setting().locator(`[data-insp-option="${option}"]`).click();
  };
  /** The part that is selected in the page, as the page holds it now. */
  const selected = () => editor.page.evaluate(() => JSON.stringify((globalThis as any).__LG_INSPECTOR__.studio.selected()));
  const undo = () => editor.page.locator('[data-studio-act="undo"]').first();
  const canUndo = () => undo().evaluate(el => !(el as unknown as { disabled: boolean }).disabled);
  const unsaved = () => editor.page.locator("[data-studio-dirty-indicator]").first().getAttribute("data-dirty");
  const show = async (width: number) => {
    await editor.open(ENTRY, width);
    await editor.tab(TAB);
    expect(await setting().count(), `the setting ${CONTROL} is on the ${TAB} tab`).toBe(1);
    await revealSetting(setting());
    await setting().scrollIntoViewIfNeeded();
  };
  const start = (part: Obj) => {
    const old = editor.part(ENTRY);
    editor.setPart(ENTRY, { ...part, question_id: old.question_id, internal_field: old.internal_field });
    return () => editor.setPart(ENTRY, old);
  };

  for (const width of [390, 1280]) {
    it.each([["Buttons", "Icon cards"], ["Icon cards", "Buttons"]])(`%s to %s at ${width}`, async (from, to) => {
      const back = start(choice(from));
      try {
        await show(width);
        expect(await picked(), "picked when opened").toEqual([from]);
        const before = await selected(), qid = JSON.parse(before).question_id;
        expect(await canUndo(), "a step to undo before the press").toBe(false);
        await press(to);
        await expect.poll(picked, { message: "picked after the press" }).toEqual([to]);
        const after = await selected();
        expect(JSON.parse(after)?.question_id, "the part stays selected").toBe(qid);
        expect(faults(JSON.parse(before), JSON.parse(after), to)).toEqual([]);

        // Pressed by script: at 390 Undo stands in a menu.
        await undo().evaluate(el => (el as unknown as { click(): void }).click());
        await expect.poll(selected, { message: "one Undo brings the old part back" }).toBe(before);
        expect(await canUndo(), "one step was all").toBe(false);
        await editor.tab(TAB);
        await expect.poll(picked, { message: "picked after Undo" }).toEqual([from]);

        const stored = editor.part(ENTRY);
        await press(to);
        await expect.poll(picked).toEqual([to]);
        await editor.save();
        expect(faults(stored, editor.part(ENTRY), to), "the saved part").toEqual([]);
        await show(width);
        expect(await picked(), "picked after a reload").toEqual([to]);
        const draws = to === "Icon cards" ? { cards: 3, buttons: 0 } : { cards: 0, buttons: 3 };
        expect(await visitor(editor.part(ENTRY)), "drawn on the visitor page").toEqual({ "page 390": draws, "page 1280": draws });
      } finally { back(); }
    }, 90_000);

    it(`answers without icons to Icon cards at ${width}: each gets a star, one of its own stays, and one Undo brings the old part back`, async () => {
      const part = choice("Buttons");
      for (const c of part.choices.slice(1)) delete c.icon;
      const back = start(part);
      try {
        await show(width);
        const before = await selected();
        await press("Icon cards");
        await expect.poll(picked).toEqual(["Icon cards"]);
        const after = JSON.parse(await selected()) as Obj;
        expect(after.type).toBe(TYPES["Icon cards"]);
        expect(after.choices.map((c: Obj) => c.icon)).toEqual(["shield", "★", "★"]);
        await undo().evaluate(el => (el as unknown as { click(): void }).click());
        await expect.poll(selected, { message: "one Undo brings the old part back" }).toBe(before);
      } finally { back(); }
    }, 60_000);

    it(`planted refusal at ${width}: the Studio says no to the switch; the picked option stays Buttons and the part stays as it was`, async () => {
      const back = start(choice("Buttons"));
      try {
        await show(width);
        const before = await selected(), stored = JSON.stringify(editor.part(ENTRY));
        await editor.page.evaluate(() => { const { studio } = (globalThis as any).__LG_INSPECTOR__; studio.swapType = () => { studio.p05Asked = true; return false; }; });
        await press("Icon cards");
        await editor.page.waitForTimeout(500);
        expect(await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.p05Asked), "the setting asked the Studio").toBe(true);
        expect(await picked(), "picked").toEqual(["Buttons"]);
        expect(await selected(), "the part").toBe(before);
        expect(await unsaved(), "something to save").toBe("false");
        expect(JSON.stringify(editor.part(ENTRY)), "the stored part").toBe(stored);
      } finally { back(); }
    }, 60_000);

    it.each([["Buttons", undefined], ["Icon cards", undefined], ["Buttons", "pills"], ["Icon cards", "pills"]] as [string, string | undefined][])(`%s with the look %s at ${width}: shows its type, and the picked option pressed again changes nothing`, async (type, look) => {
      const back = start(choice(type, look ? { choice_look: { look } } : undefined));
      try {
        await show(width);
        expect(await picked()).toEqual([type]);
        const before = await selected();
        await press(type);
        await editor.page.waitForTimeout(500);
        expect(await picked(), "still picked").toEqual([type]);
        expect(await selected(), "the part").toBe(before);
        expect(await canUndo(), "a step to undo").toBe(false);
        expect(await unsaved(), "something to save").toBe("false");
      } finally { back(); }
    }, 60_000);

    it.each<[string, Obj, Obj]>([
      ["choice_look.look pills", { choice_look: { look: "pills" } }, { choice_look: { look: "pills" } }],
      ["answer_style.look tall_cards", { answer_style: { look: "tall_cards" } }, { answer_style: { look: "tall_cards" } }],
      ["choice_look.look pills beside the small line", { choice_look: { look: "pills", subtitles: true } }, { choice_look: { look: "pills" } }],
    ])(`Buttons to Icon cards, saved, and back at ${width}: %s`, async (_name, dyn, kept) => {
      const part = choice("Buttons", dyn), back = start(part);
      try {
        await show(width);
        // The part as it must be after each press, its type apart.
        const want = { ...editor.part(ENTRY), props: choice("Buttons", kept).props };
        const now = async () => JSON.parse(await selected()) as Obj;
        await press("Icon cards");
        await expect.poll(picked).toEqual(["Icon cards"]);
        expect(faults(want, await now(), "Icon cards"), "as icon cards").toEqual([]);
        await editor.save();
        expect(faults(want, editor.part(ENTRY), "Icon cards"), "the saved part").toEqual([]);
        await show(width);
        await press("Buttons");
        await expect.poll(picked).toEqual(["Buttons"]);
        expect(faults(want, await now(), "Buttons"), "back as buttons").toEqual([]);
      } finally { back(); }
    }, 90_000);
  }
});
