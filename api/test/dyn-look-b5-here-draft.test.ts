// S0 row 3995 (P10 row 3992): what is typed in "Different here" is part of the open section. One Save, one unsaved mark, one
// question when leaving; Undo takes it back, the canvas draws it before saving. Pressed in the real editor in Chromium.
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import { addSite, hasSqlite } from "./helpers/x06-a2-sqlite";

const PART = "part-headline", ROLE = "headline", KEY = "text.size";
describe.skipIf(!hasSqlite).each([390, 1280])("Different here is part of the section, at %i", width => {
  let editor: Editor;
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.type()); d.accept().catch(() => {}); });
  }, 180_000);
  afterAll(() => editor?.stop());

  const panel = () => editor.page.locator('[data-studio-module="different-here"]');
  const box = (key = KEY) => panel().locator(`[data-look-key="${key}"] input[type="number"]`).first();
  const ready = async () => { await panel().locator("[data-look-key]").first().waitFor({ state: "attached" }); await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe(""); };
  const open = async () => {
    asked.length = 0;
    await editor.open(PART, width);
    const part = editor.part(PART); delete part.look; editor.setPart(PART, part);
    await editor.open(PART, width);
    await editor.tab("Style");
    await ready();
    expect(await panel().locator("[data-here-role]").inputValue()).toBe(ROLE);
    editor.writes.length = 0;
  };
  /** Typed as a person does; the tab that holds the row is opened first. */
  const type = async (value: string, leave = true, key = KEY) => {
    const field = box(key);
    if (!await field.isVisible()) await panel().locator(`[data-look-tab-toggle="${key.split(".")[0]}"]`).evaluate((el: any) => el.click());
    await field.fill(value);
    if (leave) await field.blur();
  };
  const patches = () => editor.writes.filter(w => w.method === "PATCH");
  const stored = () => editor.part(PART).look?.[ROLE]?.[KEY];
  // The words of this part are the section's own headline.
  const headline = () => (editor.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[PART]!) as { headline_text: string }).headline_text;
  const saveOn = () => editor.page.locator("#lg-section-save").isEnabled();

  it("has no Save of its own; a value alone turns the Save at the top on, and that one stores it", async () => {
    await open();
    expect(await panel().locator("[data-look-save]").count()).toBe(0);
    expect(await saveOn()).toBe(false);
    await type("31");
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect([stored(), patches().length]).toEqual([31, 1]);
    await editor.open(PART, width); await ready();
    expect(await box().inputValue()).toBe("31");
  }, 90_000);

  it("Save pressed straight from the field, nothing left it yet: stored", async () => {
    await open();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(stored()).toBe(33);
  }, 90_000);

  // From dyn-look-p01-save-keep ("press straight after typing", Different here), with the Save that is left.
  it("Save pressed straight after a number: nothing moves under the pointer, one request, one write", async () => {
    await open();
    await type("12", false);
    const save = editor.page.locator("#lg-section-save");
    await save.scrollIntoViewIfNeeded(); // on a phone the top bar has scrolled away
    const at = (await save.boundingBox())!;
    const under = () => editor.page.evaluate(([x, y]) => (globalThis as any).document.elementFromPoint(x, y)?.closest("button")?.id, [at.x + at.width / 2, at.y + at.height / 2] as const);
    const plans = () => editor.writes.filter(w => w.path.endsWith("/looks/plan") && JSON.parse(w.body).changes);
    expect(await save.isEnabled(), "the first press must reach Save").toBe(true);
    await editor.page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await editor.page.mouse.down();
    await editor.page.waitForTimeout(400);
    // The Save that is left stands in the top bar: it stays where it was, and nothing is worked out or redrawn until it is let go.
    expect([await save.boundingBox(), await under(), plans().length]).toEqual([at, "lg-section-save", 0]);
    expect([await save.isEnabled(), patches().length]).toEqual([true, 0]);
    const loaded = editor.page.waitForEvent("load"), all = editor.page.locator("[data-insp-save-all]");
    await editor.page.mouse.up();
    if (await Promise.race([loaded.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    await loaded;
    expect(plans().map(w => JSON.parse(w.body).changes)).toEqual([{ [KEY]: 12 }]);
    expect([patches().length, stored()]).toEqual([1, 12]);
    await editor.open(PART, width); await editor.tab("Style"); await ready();
    const row = panel().locator(`[data-look-key="${KEY}"]`);
    expect([await box().inputValue(), await row.locator("[data-look-reset]").evaluate((el: any) => el.hidden), await row.locator("[data-here-dot]").count()]).toEqual(["12", false, 1]);
  }, 90_000);

  const pickPart = (which: "first" | "last") => editor.page.locator("[data-outline-qid] [data-outline-row]")[which]().evaluate((el: any) => el.click());
  it("a refused value, then two other parts: Save is stopped, says why, goes back to it, and the right one is stored", async () => {
    await open();
    await type("999", false);
    await pickPart("last");
    await editor.page.waitForTimeout(500);
    await pickPart("first");
    await editor.page.waitForTimeout(500);
    expect(await saveOn()).toBe(true);
    await editor.page.locator("#lg-section-save").click();
    await editor.page.locator("#lg-section-error").filter({ hasText: /^Different here: .*size/i }).waitFor();
    await editor.tab("Style");
    await expect.poll(() => box().inputValue()).toBe("999");
    expect([patches(), stored()]).toEqual([[], undefined]);
    await type("27");
    await editor.save();
    expect(stored()).toBe(27);
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ }).waitFor();
  }, 90_000);

  it("Undo pressed straight from the field takes the number back, not the words before it", async () => {
    await open();
    await editor.tab("Content");
    const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
    await words.fill("Kept words");
    await words.blur();
    await editor.tab("Style"); await ready();
    const was = await box().inputValue();
    await type("31", false);
    await editor.page.locator('[data-studio-act="undo"], [data-studio-undo], [data-act="undo"]').first().evaluate((el: any) => { el.ownerDocument.activeElement.blur(); el.click(); });
    await expect.poll(() => box().inputValue()).toBe(was);
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.redo());
    await expect.poll(() => box().inputValue()).toBe("31");
    await editor.save();
    expect([stored(), headline()]).toEqual([31, "Kept words"]);
  }, 90_000);

  // S0 4137: beside values already stored, twice and back, back to the theme, and a request that breaks.
  it("beside stored values: twice, Undo, reload, Reset, a broken request; the neighbours stay", async () => {
    await open();
    const whole = editor.part(PART), others = { "text.weight": 700, "text.italic": true };
    editor.setPart(PART, { ...whole, look: { [ROLE]: { ...others, [KEY]: 20 } } });
    const look = () => editor.part(PART).look?.[ROLE], again = async () => { await editor.open(PART, width); await editor.tab("Style"); await ready(); };
    await again();
    expect(await box().inputValue()).toBe("20");
    await type("25"); await expect.poll(saveOn).toBe(true);
    await type("26"); await editor.page.waitForTimeout(500);
    await editor.page.locator('[data-studio-act="undo"]').first().evaluate((el: any) => el.click());
    await expect.poll(() => box().inputValue()).toBe("25");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 25 });
    await again();
    expect(await box().inputValue()).toBe("25");
    // A request that breaks: said, the value stays, Save is not locked, and the next Save takes it along.
    await editor.page.route("**/looks/plan", route => route.abort());
    await type("28");
    await panel().locator("[data-look-status]").filter({ hasText: /\S/ }).waitFor();
    await editor.page.locator("#lg-section-save").click();
    await editor.page.locator("#lg-section-error").filter({ hasText: /^Different here: / }).waitFor();
    expect([await box().inputValue(), await saveOn(), look()]).toEqual(["28", true, { ...others, [KEY]: 25 }]);
    await editor.page.unroute("**/looks/plan");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 28 });
    await again();
    await panel().locator(`[data-look-key="${KEY}"] [data-look-reset]`).first().evaluate((el: any) => el.click());
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(look()).toEqual(others);
  }, 120_000);

  it("Edit a copy asks the same: a refused value stops it, and no copy is made", async () => {
    // Only a section of a live funnel has the button.
    if (!editor.db.prepare("SELECT 1 FROM sites WHERE id = 'here-live'").get()) {
      addSite(editor.db, "here-live", "Example", "finance");
      editor.db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('here-live', 'here-live.example', 'active')").run();
      editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) SELECT 'here-live', id, 1 FROM leadgen_quotes WHERE public_id = ?").run(editor.ids.quote);
    }
    await open();
    await type("999");
    const copies = () => editor.writes.filter(w => w.path.endsWith("/duplicate"));
    await editor.page.locator("[data-insp-edit-copy]").waitFor();
    await editor.page.locator("[data-insp-edit-copy]").evaluate((el: any) => el.click());
    const choice = editor.page.locator("[data-insp-copy-variants] button").first();
    if (await choice.count()) await choice.evaluate((el: any) => el.click());
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: /^Different here: .*size/i }).waitFor();
    expect(copies()).toEqual([]);
  }, 90_000);

  it("a section saved elsewhere meanwhile: Save sends the opened version, is refused and the value stays", async () => {
    await open();
    await type("25");
    await expect.poll(saveOn).toBe(true);
    const other = editor.part(PART); other.props = { ...other.props, dyn: { ...other.props?.dyn } }; other.look = { [ROLE]: { [KEY]: 19 } };
    editor.setPart(PART, other);
    const sent = editor.page.waitForResponse(res => res.request().method() === "PATCH");
    await editor.page.locator("#lg-section-save").click();
    const all = editor.page.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    const reply = await sent;
    expect([reply.status(), !!reply.request().headers()["if-match"]]).toEqual([412, true]);
    await editor.page.locator("#lg-section-error").filter({ hasText: SECTION_CHANGED_MESSAGE }).waitFor();
    expect([stored(), await box().inputValue()]).toEqual([19, "25"]);
  }, 90_000);

  it("a number typed and taken back leaves nothing to save and asks nothing", async () => {
    await open();
    const was = await box().inputValue();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await type(was);
    await expect.poll(saveOn).toBe(false);
    expect([stored(), editor.writes.filter(w => w.method === "PATCH" || JSON.parse(w.body || "{}").changes)]).toEqual([undefined, []]);
  }, 90_000);

  it("words changed above and a value here, typed as a person does: both stored", async () => {
    await open();
    await editor.tab("Content");
    const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
    await words.fill("Other words");
    await words.blur();
    await editor.tab("Style");
    await ready();
    await type("29");
    await editor.save();
    expect([stored(), headline(), patches().length]).toEqual([29, "Other words", 1]);
  }, 90_000);

  it("a setting of the panel above and a value here, one Save: both stored", async () => {
    await open();
    const row = editor.page.locator(`[data-insp-control="${PART}/style/alignment"]:visible`);
    await row.locator("[data-insp-option]").last().click();
    await type("35");
    await editor.save();
    const part = editor.part(PART);
    expect([stored(), JSON.stringify(part).match(/"(right|end)"/)?.[1] !== undefined, patches().length]).toEqual([35, true, 1]);
  }, 90_000);

  it("another element, then another part, one Save: every value stored", async () => {
    await open();
    await type("37");
    const roles = await panel().locator("[data-here-role] option").evaluateAll((els: any[]) => els.map(el => el.value as string));
    await panel().locator("[data-here-role]").selectOption(roles.find(role => role !== ROLE)!);
    await expect.poll(() => panel().locator("[data-look-key]").count()).toBeGreaterThan(0);
    await panel().locator("[data-here-role]").selectOption(ROLE);
    await ready();
    expect(await box().inputValue()).toBe("37");
    const other = await editor.page.locator("[data-outline-qid] [data-outline-row]").count();
    expect(other).toBeGreaterThan(1);
    await editor.page.locator("[data-outline-qid] [data-outline-row]").last().evaluate((el: any) => el.click());
    await editor.page.waitForTimeout(500);
    await editor.save();
    expect(stored()).toBe(37);
  }, 90_000);

  it("the canvas draws it before saving, Undo takes it back there and in the panel, and leaving asks", async () => {
    await open();
    const drawn = () => editor.page.frames().filter(frame => frame !== editor.page.mainFrame()).length
      ? Promise.all(editor.page.frames().map(frame => frame.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize)).catch(() => [] as string[]))).then(all => all.flat())
      : editor.page.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize));
    await type("41");
    await expect.poll(drawn, { timeout: 15_000 }).toContain("41px");
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
    await expect.poll(() => box().inputValue()).not.toBe("41");
    await expect.poll(drawn, { timeout: 15_000 }).not.toContain("41px");
    await type("43");
    await expect.poll(saveOn).toBe(true);
    await editor.page.goto("https://studio.test/admin/leadgen/sections").catch(() => {});
    expect([asked, patches()]).toEqual([["beforeunload"], []]);
  }, 90_000);
});
