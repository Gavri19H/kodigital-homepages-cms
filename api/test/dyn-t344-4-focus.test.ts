// T344.4: a refused Save in the section editor puts the cursor in the box to correct. The real page over a fresh database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { designSection } from "./helpers/dyn-t344-design";
import { ACTIVITY, LOST, REFUSED, SAVED, START, TITLE, VERTICAL, control, cursor, nap, openSection, pick, toScreenSettings, type, type Section } from "./helpers/dyn-t344-section";

const LONG = 190_000, CONFLICT = "Changed in another window. Copy your change, reload, then save again.";
describe.each([390, 1280] as const)("%ipx", width => {
  let s: Section, p: Page;
  beforeEach(async () => { s = await openSection(width); p = s.page; }, LONG);
  afterEach(() => s.close());
  afterAll(() => vi.unstubAllGlobals());
  const title = async (text: string) => { await pick(p, "Title"); await type(p, control(p, TITLE), text); };
  const empty = async (id: string) => { await toScreenSettings(p); await control(p, id).selectOption(""); };
  /** Refused by the server, nothing stored, and the cursor in the named box, empty and in sight. */
  async function led(name: RegExp) {
    const got = await s.save(REFUSED), at = await cursor(p);
    expect(got, "the Save").toEqual({ status: [400], said: true });
    expect(await s.stored(), "nothing stored").toEqual(START);
    expect({ field: at.field, right: name.test(at.at), why: at.why, value: at.value }, "the cursor stands at " + at.at).toEqual({ field: true, right: true, why: "", value: "" });
    expect(await mark(), "the refused box is marked, with its words under it in sight").toEqual({ marked: 1, here: true, words: true, inSight: true, under: true });
  }
  /** On a phone the line under the bar leaves the screen, so the box itself says it (repair 1). */
  const mark = () => p.evaluate(`(() => { const all = [...document.querySelectorAll('[aria-invalid="true"]')].filter(e => e.checkVisibility()), box = document.activeElement, line = document.getElementById(box.getAttribute("aria-errormessage") || ""), r = line && line.getBoundingClientRect(), b = box.getBoundingClientRect();
    return { marked: all.length, here: all[0] === box, words: !!line && line.textContent.trim().length > 3, inSight: !!r && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, under: !!r && r.top >= b.bottom - 1 && r.top - b.bottom < 12 }; })()`);
  async function keeps(want: Partial<typeof START>) {
    expect(await s.save(SAVED), "the corrected Save").toEqual({ status: [200], said: true });
    expect(await p.locator('[aria-invalid="true"]').filter({ visible: true }).count(), "the mark is gone").toBe(0);
    expect(await s.stored(), "stored").toEqual({ ...START, ...want });
    await s.open();
  }

  it("T344.4 line 1 an empty title: the cursor stands in a title box in sight", async () => { await title(""); await led(/headline/); }, LONG);
  it("T344.4 line 1 an empty title, Save pressed with another part open", async () => {
    await title(""); await p.keyboard.press("Tab"); await pick(p, "Next"); await led(/headline/);
  }, LONG);
  it("T344.4 line 2 an empty activity: the cursor stands in that list, in sight", async () => { await empty(ACTIVITY); await led(/activity/); }, LONG);
  it("T344.4 line 2 an empty vertical: the cursor stands in that list, in sight", async () => { await empty(VERTICAL); await led(/vertical/); }, LONG);
  it("T344.4 line 2 an empty vertical, Save pressed with another part open", async () => {
    await empty(VERTICAL); await pick(p, "Next"); await led(/vertical/);
  }, LONG);

  it("T344.4 line 3 the title put right where the cursor stands", async () => {
    await title(""); await led(/headline/); await p.keyboard.type("Corrected title"); await keeps({ headline_text: "Corrected title" });
    await pick(p, "Title"); expect(await control(p, TITLE).inputValue(), "after the reload").toBe("Corrected title");
  }, LONG);
  it("T344.4 line 3 the activity put right where the cursor stands, the vertical picked again", async () => {
    await empty(ACTIVITY); await led(/activity/); await p.locator(":focus").selectOption("Insurance");
    await p.locator("#lg-section-vertical:visible").or(control(p, VERTICAL)).first().selectOption("travel"); await keeps({ activity: "Insurance", vertical: "travel" });
    await toScreenSettings(p); expect([await control(p, ACTIVITY).inputValue(), await control(p, VERTICAL).inputValue()], "after the reload").toEqual(["Insurance", "travel"]);
  }, LONG);
  it("T344.4 line 3 the vertical put right where the cursor stands", async () => {
    await empty(VERTICAL); await led(/vertical/); await p.locator(":focus").selectOption("travel"); await keeps({ vertical: "travel" });
    await toScreenSettings(p); expect(await control(p, VERTICAL).inputValue(), "after the reload").toBe("travel");
  }, LONG);

  it("T344.4 line 4 the answer is lost: the cursor isn't moved and the title stays empty", async () => {
    await title(""); await s.lose(); const got = await s.save(LOST), at = await cursor(p);
    expect(got.said, LOST).toBe(true); expect(at.field, "the cursor went to " + at.at).toBe(false);
    expect(await control(p, TITLE).inputValue(), "the title box").toBe("");
  }, LONG);

  it("T344.4 leave alone 1 another window's change moves no cursor", async () => {
    const other = await s.window(); await pick(other, "Title"); await type(other, control(other, TITLE), "Theirs");
    expect(await s.save(SAVED, other), "the other window").toEqual({ status: [200], said: true });
    await title("Mine"); const got = await s.save(CONFLICT), at = await cursor(p);
    expect(got.said, CONFLICT).toBe(true); expect(at.field, "the cursor went to " + at.at).toBe(false);
    expect((await s.stored()).headline_text, "stored").toBe("Theirs"); expect(await control(p, TITLE).inputValue(), "typed").toBe("Mine");
  }, LONG);
  it("T344.4 leave alone 2 the title typed last is stored, in the Section after the Title part", async () => {
    await title("First"); await p.keyboard.press("Tab"); await p.locator('[data-outline-row="section"]:visible').first().click();
    await type(p, p.locator("#lg-section-headline:visible"), "Second"); await p.keyboard.press("Tab"); await keeps({ headline_text: "Second" });
  }, LONG);
  it("T344.4 leave alone 2 the title typed last is stored, in the Title part after the Section", async () => {
    await p.locator('[data-outline-row="section"]:visible').first().click(); await type(p, p.locator("#lg-section-headline:visible"), "First"); await p.keyboard.press("Tab");
    await title("Second"); await keeps({ headline_text: "Second" });
  }, LONG);
  it("T344.4 leave alone 3 a refused value of a part keeps its line and its place in Checks", async () => {
    const reason = "This label is too long", label = control(p, "part-button/content/label");
    await pick(p, "Next"); await type(p, label, "A longer label");
    // The answer of the server about this one field; everything else is the real page.
    await p.route("**/api/admin/leadgen/sections/" + s.id, r => r.request().method() === "PATCH"
      ? r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ fields: { "content.components[2].props.label": reason } }) }) : r.fallback());
    await p.locator("#lg-section-save").click(); await p.getByText(REFUSED, { exact: true }).filter({ visible: true }).first().waitFor(); await nap(500);
    const places = () => p.evaluate(`[...document.querySelectorAll("body *")].filter(e => !e.children.length && e.textContent.includes(${JSON.stringify(reason)}) && e.checkVisibility()).map(e => e.closest("[data-insp-control]")?.dataset.inspControl || e.parentElement.className || e.parentElement.tagName)`) as Promise<string[]>;
    expect(await label.inputValue(), "typed").toBe("A longer label");
    await p.getByRole("button", { name: /^Checks/ }).filter({ visible: true }).first().click(); await nap(500);
    // Seen on the start version at both widths: one line, in the list behind Checks, none beside the box.
    expect(await places(), "its line, once, in Checks").toEqual(["LI"]);
  }, LONG);
});
describe.each([390, 1280] as const)("%ipx", width => {
  it("T344.4 design section-layers", async () => { expect(await designSection(width)).toEqual([]); }, LONG);
});
