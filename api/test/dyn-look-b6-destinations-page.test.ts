// A screen that an answer leads to was deleted. In the real editor, at 390 and 1280: every other edit of the section is still saved and
// Checks names the dead destination; a newly picked one that is gone by now is refused, Checks names the part and Save goes to it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const SAYS = "goes to a screen that no longer exists. Choose another one.", WIDE = 120_000;
const poll = <T>(read: () => T | Promise<T>, options: { message?: string } = {}) => expect.poll(read, { timeout: 15_000, ...options });
const goal = (go_to: Record<string, string>): Obj => ({ type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
  props: { label: "Your goal", dyn: { after_answer: { then: "go_to", go_to } } },
  choices: ["yes", "no"].map(value => ({ label: value, value, analytics_id: "a_" + value })) });

describe("an answer that leads to a deleted screen", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); both.editor.on("dialog", d => { d.accept().catch(() => {}); }); }, WIDE);
  afterAll(async () => { await both?.stop(); });

  const row = (id: string) => both.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) as Obj;
  const part = () => JSON.parse(row(SEC.a).content_json).components[0] as Obj;
  /** A screen that exists, belongs to the funnel and can be deleted. */
  const screen = async (name: string) => {
    const made = await call(both.db, "POST", "/api/admin/leadgen/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, content_json: { components: [text("q_" + name.replace(/\W/g, "_"), name)] } });
    expect(made.status, JSON.stringify(made.json).slice(0, 300)).toBe(201);
    const { id, public_id } = both.db.prepare("SELECT id, public_id FROM leadgen_sections WHERE section_name = ?").get(name) as Obj;
    both.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (61, ?, (SELECT MAX(position) + 1 FROM leadgen_funnel_variant_sections WHERE variant_id = 61))").run(id);
    return public_id as string;
  };
  const remove = (id: string) => {
    both.db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id = (SELECT id FROM leadgen_sections WHERE public_id = ?)").run(id);
    both.db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(id);
  };
  const open = async (width: number) => {
    const page = both.editor;
    await page.setViewportSize({ width, height: 900 });
    await page.goto("about:blank");
    await page.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
    await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio);
    await poll(async () => {
      await page.locator('[data-outline-qid="q_goal"] [data-outline-row]').first().evaluate((el: any) => el.click());
      return page.locator('[data-insp-entry="part-choice"]:visible').count();
    }).toBeGreaterThan(0);
  };
  const save = async () => {
    const page = both.editor, all = page.locator("[data-insp-save-all]");
    const sent = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/"));
    sent.catch(() => {});
    await page.locator("#lg-section-save").click();
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    return (await sent).status();
  };

  describe.each(WIDTHS)("at %i", width => {
    it("stored before: an answer's words can still be changed, and Checks names the part with the dead destination", async () => {
      const gone = await screen(`Gone ${width}`);
      await both.show([goal({ yes: gone }), next()]);
      remove(gone);
      await open(width);
      const label = both.editor.locator('[data-insp-entry="part-choice"] [data-inspector-choices] [data-choice-field="label"]').first();
      await label.fill(`New words ${width}`);
      await label.blur();
      expect(await save()).toBe(200);
      expect([part().choices[0].label, part().props.dyn.after_answer]).toEqual([`New words ${width}`, { then: "go_to", go_to: { yes: gone } }]);
      // T147 keeps successful-save advisories in Checks.
      await both.editor.locator("[data-studio-validation-chip]").click();
      const warning = both.editor.locator('[data-studio-check-panel] [data-check-rule="deleted_destination"][data-level="warning"]:visible [data-check-said]');
      await poll(() => warning.allInnerTexts()).toContain(`“Your goal”: The answer “New words ${width}” ${SAYS}`);
    }, WIDE);

    it("picked now, but deleted in the meantime: refused with the reason on the part, and the record stays", async () => {
      const page = both.editor, first = await screen(`First ${width}`), then = await screen(`Then ${width}`);
      await both.show([goal({ "*": first }), next()]);
      const before = row(SEC.a).content_json;
      await open(width);
      const pick = page.locator('[data-insp-entry="part-choice"] [data-insp-control="part-choice/action/next-screen-per-answer"] select[data-m06-key="*"]').first();
      // The list is read once the row is on the screen.
      for (const tab of await page.locator('[data-insp-entry="part-choice"] [data-insp-tab-btn]').all()) {
        await tab.evaluate((el: any) => el.click());
        await pick.evaluate((el: any) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
        if (await pick.isVisible()) break;
      }
      expect(await pick.isVisible(), "a tab shows the row").toBe(true);
      await pick.scrollIntoViewIfNeeded();
      await poll(() => pick.locator(`option[value="${then}"]`).count(), { message: "the list offers it" }).toBe(1);
      await pick.selectOption(then);
      remove(then);
      expect(await save()).toBe(400);
      await poll(() => page.locator('[data-outline-qid="q_goal"] [data-outline-issue]').first().textContent(), { message: "T118 marks the part with a blocking issue" }).toBe("Check this part.");
      const checks = page.locator("[data-studio-check-panel]");
      if (!await checks.isVisible()) await page.locator("[data-studio-validation-chip]").click();
      await poll(() => checks.locator('[data-level="block"]:visible').allInnerTexts()).toEqual(expect.arrayContaining([expect.stringContaining(`An answer ${SAYS}`)]));
      expect(row(SEC.a).content_json).toBe(before);
      expect(await page.locator("#lg-section-save").isEnabled(), "the button is back").toBe(true);
    }, WIDE);
  });
});
