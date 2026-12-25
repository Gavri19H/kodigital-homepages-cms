// T31.1 (X125, X97 13): the cursor stays in 'Different here' while a save runs.
// Written from the contract page alone. Everything about how the editor is built sits in helpers/dyn-t31-section.ts.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeSectionBench, openSectionBench, startSectionBench, type SectionBench } from "./helpers/dyn-t31-section";

const LONG = 120_000;

describe("T31.1 the cursor stays in 'Different here' while a save runs", () => {
  let b: SectionBench;
  beforeAll(startSectionBench, LONG);
  afterAll(closeSectionBench, LONG);
  afterEach(async () => { await b?.close(); });

  /** Headline changed, Save pressed, the save stands held at the server's door. */
  async function saveHeld(headline = "Made up headline A") {
    b = await openSectionBench();
    await b.pick("first");
    await b.openStyle();
    expect(await b.corner().inputValue(), "set-up: the number starts empty").toBe("");
    await b.typeHeadline(headline);
    await b.openStyle();
    const save = await b.holdNextSave();
    await b.pressSave();
    await save.arrived;
    return save;
  }
  /** The second save, then what the store and a freshly loaded editor say. */
  async function saveAndReload() {
    expect(await b.canSave(), "Save can be pressed").toBe(true);
    await b.pressSaveAndWait();
    const stored = await b.stored();
    await b.reload();
    await b.pick("first");
    await b.openStyle();
    return { stored, corner: await b.corner().inputValue(), headline: await b.headlineShown() };
  }
  async function row1() {
    const save = await saveHeld();
    await b.corner().click();
    await b.keys("1");
    await save.release();
    await b.saveAnswered(save);
    await b.keys("2");
  }

  it("row 1: '1' while the save runs, '2' straight on after the answer: 12, and 12 is stored", async () => {
    await row1();
    expect(await b.corner().inputValue(), "the field after typing straight on").toBe("12");
    const after = await saveAndReload();
    expect(after.stored).toEqual({ corner: 12, headline: "Made up headline A" });
    expect(after.corner).toBe("12");
  }, LONG);

  it("row 2: one more letter in the headline, cursor into the number, '12' after the answer: both are stored", async () => {
    const save = await saveHeld();
    await b.headlineEnd();
    await b.keys("B");
    await b.openStyle();
    await b.corner().click();
    await save.release();
    await b.saveAnswered(save);
    await b.keys("12");
    expect(await b.corner().inputValue(), "the field after typing straight on").toBe("12");
    const after = await saveAndReload();
    expect(after.stored).toEqual({ corner: 12, headline: "Made up headline AB" });
    expect(after.corner).toBe("12");
    expect(after.headline).toBe("Made up headline AB");
  }, LONG);

  it("row 3: '12' typed and left with Tab while the save runs: not in the first request, stored by the next", async () => {
    const save = await saveHeld();
    await b.corner().click();
    await b.keys("12");
    await b.page.keyboard.press("Tab");
    expect(save.corner(), "the number in the first save's request").toBeUndefined();
    expect(save.headline()).toBe("Made up headline A");
    await save.release();
    await b.saveAnswered(save);
    expect(await b.stored(), "stored by the first save").toEqual({ corner: undefined, headline: "Made up headline A" });
    expect(await b.corner().inputValue(), "the field after the answer").toBe("12");
    const after = await saveAndReload();
    expect(after.stored).toEqual({ corner: 12, headline: "Made up headline A" });
    expect(after.corner).toBe("12");
  }, LONG);

  it("row 4: row 1, another part picked and the first again: 12 stands, the other part shows its own", async () => {
    await row1();
    await b.pick("second");
    await b.openStyle();
    expect(await b.corner().inputValue(), "the other part's own number").toBe(b.secondCorner);
    await b.pick("first");
    await b.openStyle();
    expect(await b.corner().inputValue(), "the first part's number again").toBe("12");
    await b.pressSaveAndWait();
    expect(await b.stored()).toEqual({ corner: 12, headline: "Made up headline A" });
    expect(await b.storedSecondCorner(), "the other part in the store").toBe(Number(b.secondCorner));
  }, LONG);

  it("row 5: row 1, then Undo: the number goes back, no other value changes", async () => {
    await row1();
    expect(await b.corner().inputValue(), "the field after typing straight on").toBe("12");
    const before = await b.otherValues();
    await b.pressUndo();
    const once = await b.corner().inputValue();
    expect(["", "1"], "one press of Undo takes back typing in the number").toContain(once);
    expect(await b.otherValues(), "everything but the number").toEqual(before);
    if (once !== "") await b.pressUndo();
    expect(await b.corner().inputValue(), "the number as it was").toBe("");
    expect(await b.otherValues(), "everything but the number").toEqual(before);
    expect(await b.headlineShown()).toBe("Made up headline A");
  }, LONG);

  it("row 6: Save with the cursor outside: the area shows the stored values", async () => {
    b = await openSectionBench();
    await b.pick("first");
    await b.openStyle();
    await b.corner().click();
    await b.keys("7");
    await b.typeHeadline("Made up headline C");
    await b.pressSaveAndWait();
    expect(await b.stored()).toEqual({ corner: 7, headline: "Made up headline C" });
    await b.pick("first");
    await b.openStyle();
    expect(await b.corner().inputValue(), "the area after the save").toBe("7");
    await b.pick("second");
    await b.openStyle();
    expect(await b.corner().inputValue(), "the other part after the save").toBe(b.secondCorner);
  }, LONG);
});
