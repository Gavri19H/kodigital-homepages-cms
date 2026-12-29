// CRB-006 (INT §21; REQUESTS "P06'S REVIEW OF CRB-006"): "An option that switches the part type is a Content setting of the
// part, never a look option." Answer type itself is dyn-look-p05-answer-type.test.ts; this file is Choice's Style > Look
// beside it, in the real editor at 390 and 1280:
//   1. a part with Buttons and a look, switched to Icon cards: Look still shows that look as chosen, also after save and reload;
//   2. a part with Icon cards: a press on a look keeps the type, stores that look and nothing else, one Undo takes it back, and
//      after save and reload the visitor page draws it at both widths. The same from one look to another;
//   3. only the options Buttons and Icon cards of that row set the type, and they clear the look;
//   4. Circle side shows only while List with circles is picked, on both types (S0, REQUESTS line 2409).
// Control, green without the fix: a look given through the Studio's own swap, which can keep the type, passes the same checks.
// Planted: a press that changes the type, stores nothing or leaves the old look behind is caught; a page without the look too.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { studioControl } from "./helpers/part-style";
import { sectionControl } from "./dyn-section-control";
import { ROOT, closePages, differences, measure, part as plain } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const ENTRY = "part-choice", CARDS = "IconCardAnswerGrid", BUTTONS = "ButtonAnswerGroup";
/** What each look stores: old data, and (below) the value a save writes today, from the map row of part-choice/style/look. */
const LOOKS: Record<string, Obj> = {
  Pills: { choice_look: { look: "pills" } },
  "List with circles": { choice_look: { look: "list_circles" } },
  "Picture on the right": { choice_look: { look: "picture_right" } },
  "Tall cards": { answer_style: { look: "tall_cards" } },
};
const SAVED: Record<string, string> = { Pills: "pills", "List with circles": "list", "Picture on the right": "picture_right", "Tall cards": "cards" };
/** The row's two options without a look: they set the type. */
const PLAIN: Record<string, string> = { Buttons: BUTTONS, "Icon cards": CARDS };
const NAMES = Object.keys(LOOKS), MEDIA = { answer_media: { place: "left", size: "s", items: { answer_1: { kind: "picture", media: "hero.webp", alt: "Hero" } } } };
const choice = (type: string, look?: string): Obj => ({
  ...plain(ENTRY, 1), type,
  choices: ["shield", "umbrella", "lock"].map((icon, i) => ({ label: `Answer ${i + 1}`, value: `answer_${i + 1}`, analytics_id: `answer_id_${i + 1}`, icon })),
  props: { dyn: { ...MEDIA, ...(look && structuredClone(LOOKS[look]!)) } },
});
const text = (v: unknown) => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);

/** What is wrong with the part after a press on `look`: only the look may have changed, and the type for the two plain options. */
function faults(before: Obj, after: Obj, look: string): string[] {
  const out: string[] = [];
  if (after.type !== (PLAIN[look] ?? before.type)) out.push(`CRB-006: the look changed the type to ${after.type}`);
  const props = { ...before.props, dyn: MEDIA }, want = SAVED[look] && { answer_card: { "place.variant": SAVED[look] } };
  if (text(after.look) !== text(want)) out.push(`the stored look is ${text(after.look)}, not ${text(want)}`);
  if (text(after.props) !== text(props)) out.push(`props are ${text(after.props)}, not ${text(props)}`);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!["type", "props", "look"].includes(key) && text(after[key]) !== text(before[key])) out.push(`${key} is ${text(after[key])}`);
  }
  return out;
}

it("planted, CRB-006: a look that changes the type, is not stored, or leaves the old look behind is caught", () => {
  const before = choice(CARDS), old = choice(CARDS, "Pills"), good: Obj = { ...before, look: { answer_card: { "place.variant": "pills" } } };
  expect(faults(before, good, "Pills")).toEqual([]);
  expect(faults(old, good, "Pills")).toEqual([]);
  expect(faults(before, { ...good, type: BUTTONS }, "Pills")).toEqual([`CRB-006: the look changed the type to ${BUTTONS}`]);
  expect(faults(before, before, "Pills"), "not stored").toHaveLength(1);
  expect(faults(old, { ...old, look: { answer_card: { "place.variant": "cards" } } }, "Tall cards"), "the old look stays behind").toHaveLength(1);
  expect(faults(before, { ...good, choices: good.choices.slice(1) }, "Pills")).toHaveLength(1);
  expect(faults(old, before, "Icon cards")).toEqual([]);
  expect(faults(old, { ...before, type: BUTTONS }, "Buttons")).toEqual([]);
  expect(faults(old, before, "Buttons")).toHaveLength(1);
  expect(faults(old, old, "Icon cards"), "the look is not cleared").toHaveLength(1);
});

describe.skipIf(!hasSqlite)("CRB-006: Choice's Look beside its answer type", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });

  // T115 presents the Look preset and the two type shortcuts in one bar.
  const setting = (id: string) => id === LOOK
    ? editor.page.locator(`[data-look-preset="${ENTRY}/${id}"] [data-look-control="chips"]`)
    : editor.page.locator(`[data-insp-control="${ENTRY}/${id}"]`).first();
  const LOOK = "style/look", TYPE = "content/answer-type";
  const picked = (id: string) => id === LOOK ? studioControl(setting(id)).selected() : setting(id).locator('[data-insp-option][aria-pressed="true"]').evaluateAll(els => els.map(el => el.getAttribute("data-insp-option")));
  const press = (id: string, option: string) => sectionControl(setting(id), option);
  const selected = () => editor.page.evaluate(() => JSON.stringify((globalThis as any).__LG_INSPECTOR__.studio.selected()));
  const undo = () => editor.page.locator('[data-studio-act="undo"]').first().evaluate(el => (el as unknown as { click(): void }).click()); // at 390 it stands in a menu
  const show = async (width: number, tab: "Content" | "Style") => {
    await editor.open(ENTRY, width);
    await editor.tab(tab);
    expect(await setting(tab === "Style" ? LOOK : TYPE).count(), `the setting is on the ${tab} tab`).toBe(1);
  };
  // A clean section save navigates. A stored section with non-blocking
  // problems stays here. Wait for this press's PATCH and its own completion
  // before the next show() opens the editor again.
  const saveChoice = async () => {
    const { page } = editor;
    const sent = page.waitForResponse(res => res.request().method() === "PATCH" &&
      new URL(res.url()).pathname.endsWith("/sections/" + editor.ids.sections[ENTRY]));
    const loaded = page.waitForEvent("load");
    void loaded.catch(() => {});
    void sent.catch(() => {});
    await page.locator("#lg-section-save").click();
    const all = page.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    const response = await sent;
    expect(response.status()).toBe(200);
    // The previous document's response body may already be gone on reload.
    const summary = page.locator("[data-studio-save-problems] [data-save-problems-summary]");
    const outcome = await Promise.any([
      loaded.then(() => "loaded"),
      summary.waitFor().then(() => "remarks"),
    ]);
    if (outcome === "remarks") {
      expect(await summary.innerText()).toMatch(/^Saved — with [1-9]\d* things? worth checking:$/);
    }
    await page.locator("body:not([inert]) #lg-section-save").waitFor();
    await page.waitForLoadState("load");
  };
  const start = (part: Obj) => {
    const old = editor.part(ENTRY);
    editor.setPart(ENTRY, { ...part, question_id: old.question_id, internal_field: old.internal_field });
    return () => editor.setPart(ENTRY, old);
  };
  /** The part on the visitor page at both widths. */
  const visitor = async (part: Obj) => {
    const seen = await measure([ROOT(part.question_id)], lookFixture({ parts: [part] }));
    return ["page 390", "page 1280"].map(where => { expect(seen[where as keyof typeof seen]?.[0], `drawn on ${where}`).toBeTruthy(); return (seen as Obj)[where][0]; });
  };
  /** Where the page of `stored` is not the page of `wanted`. */
  const unlike = async (stored: Obj, wanted: Obj) => {
    const [a, b] = [await visitor(stored), await visitor(wanted)];
    return a.flatMap((drawn: any, i: number) => [...differences(drawn, b[i]).keys()].map(what => `${[390, 1280][i]}: ${what}`));
  };

  for (const width of [390, 1280]) {
    it.each(NAMES)(`Buttons with the look %s, then Icon cards, at ${width}: Look still shows it`, async look => {
      const back = start(choice(BUTTONS, look));
      try {
        await show(width, "Style");
        expect(await picked(LOOK), "with Buttons").toEqual([look]);
        await editor.tab("Content");
        await press(TYPE, "Icon cards");
        await expect.poll(() => picked(TYPE)).toEqual(["Icon cards"]);
        await editor.tab("Style");
        expect.soft(await picked(LOOK), "after the switch").toEqual([look]);
        await saveChoice();
        const now = editor.part(ENTRY);
        expect(now.type, "the saved type").toBe(CARDS);
        await show(width, "Style");
        expect.soft(await picked(LOOK), "after a reload").toEqual([look]);
        expect.soft(await unlike(now, { ...choice(CARDS, look), question_id: now.question_id }), "the visitor page draws the look on icon cards").toEqual([]);
      } finally { back(); }
    }, 90_000);

    // What the row says when the part is opened, and while the look changes under it.
    it.each([["Buttons", BUTTONS], ["Icon cards", CARDS]])(`%s at ${width}: Circle side shows only while List with circles is picked`, async (_name, type) => {
      const circleSide = async () => {
        await editor.page.locator(`[data-insp-control="${ENTRY}/style/circle-side"]`).evaluateAll(els => els.forEach(el => { for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; }));
        return editor.page.locator(`[data-insp-control="${ENTRY}/style/circle-side"]`).filter({ visible: true }).count();
      };
      for (const look of ["none", ...NAMES]) {
        const back = start(choice(type, look === "none" ? undefined : look));
        try {
          await show(width, "Style");
          expect.soft(await circleSide(), `opened with the look ${look}`).toBe(look === "List with circles" ? 1 : 0);
        } finally { back(); }
      }
      const back = start(choice(type));
      try {
        await show(width, "Style");
        for (const look of ["List with circles", "Pills", "List with circles", "Tall cards"]) {
          await press(LOOK, look);
          await expect.poll(() => picked(LOOK)).toEqual([look]);
          expect.soft(await circleSide(), `after a press on ${look}`).toBe(look === "List with circles" ? 1 : 0);
        }
        expect.soft(JSON.parse(await selected()).type, "the type").toBe(type);
      } finally { back(); }
    }, 120_000);

    // From no look, and from another look: Tall cards is stored elsewhere than the others, so both directions of it are here.
    it.each<[string, string]>([...NAMES.map((n): [string, string] => ["none", n]), ["Pills", "Tall cards"], ["Tall cards", "Pills"], ["Pills", "List with circles"],
      ["Tall cards", "Icon cards"], ["Pills", "Icon cards"], ["Pills", "Buttons"], ["Tall cards", "Buttons"]])(
      `Icon cards with the look %s, a press on %s, at ${width}: stored and drawn, and only Buttons changes the type`, async (from, look) => {
        const back = start(choice(CARDS, from === "none" ? undefined : from));
        try {
          await show(width, "Style");
          const before = await selected(), stored = editor.part(ENTRY);
          await press(LOOK, look);
          await expect.poll(() => picked(LOOK), { message: "chosen after the press" }).toEqual([look]);
          await editor.tab("Content");
          expect.soft(await picked(TYPE), "Answer type").toEqual([look === "Buttons" ? "Buttons" : "Icon cards"]);
          await undo();
          await expect.poll(selected, { message: "one Undo takes the look back" }).toBe(before);
          await editor.tab("Style");
          await press(LOOK, look);
          await saveChoice();
          expect.soft(faults(stored, editor.part(ENTRY), look), "the saved part").toEqual([]);
          await show(width, "Style");
          expect.soft(await picked(LOOK), "after a reload").toEqual([look]);
          const now = editor.part(ENTRY), wanted = { ...stored, type: PLAIN[look] ?? CARDS, props: { dyn: { ...MEDIA, ...LOOKS[look] } } };
          expect.soft(await unlike(now, wanted), "the visitor page draws the look").toEqual([]);
          expect.soft((await unlike(now, stored)).length, "and it is not the page from before").toBeGreaterThan(0);
        } finally { back(); }
      }, 120_000);
  }

  it.each(NAMES.filter(n => n !== "Tall cards"))("control: the look %s given to icon cards through the Studio's swap, the type kept, passes the same checks", async look => {
    const back = start(choice(CARDS));
    try {
      await show(1280, "Style");
      const stored = editor.part(ENTRY);
      expect(await editor.page.evaluate(([type, value]) => { const { studio } = (globalThis as any).__LG_INSPECTOR__; return studio.swapType(studio.selected(), { type, look: value }); },
        [CARDS, LOOKS[look]!.choice_look.look] as const)).toBe(true);
      await saveChoice();
      const now = editor.part(ENTRY);
      expect.soft(faults(stored, now, look), "the saved part").toEqual([]);
      expect.soft(await unlike(now, { ...stored, props: { dyn: { ...MEDIA, ...LOOKS[look] } } }), "the visitor page draws the look").toEqual([]);
    } finally { back(); }
  }, 120_000);

  it.each(NAMES)("planted: the visitor page of Icon cards without the look %s is not the page with it", async look => {
    expect((await unlike(choice(CARDS), choice(CARDS, look))).length).toBeGreaterThan(0);
  }, 90_000);
});
