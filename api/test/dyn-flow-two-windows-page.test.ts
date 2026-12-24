// The Flow tab in two real windows, and what a stored record nobody can read does to the screens that ask for it. Needs Chromium.
// (The same rules without a browser, with many more cases: dyn-flow-two-windows.test.ts, fbc-10-44-untouched-saves.test.ts.)
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { startBoth, type Both } from "./helpers/dyn-look-editor-page";
import { closePages } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test/admin/leadgen";

describe("the Flow tab in two windows", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 200_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });
  const flow = async () => JSON.parse((await editor.call("GET", `/dyn/l12/flow?quote_id=${editor.ids.quote}`)).text);
  const open = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit#tab=dyn-flow`);
    await page.reload();
    const tab = page.locator("[data-l12-flow]");
    await tab.locator("> fieldset:not([disabled])").waitFor();
    return { tab,
      async link(screen: string) { await tab.locator("[data-l12-add]").click(); await tab.locator('[data-l12-link] [name="section"]').last().selectOption(screen); },
      end: (screen: string) => tab.locator(`[data-l12-screen="${screen}"] [name="quiz_end"]`).check(),
      name: (screen: string, words: string) => tab.locator(`[data-l12-screen="${screen}"] [name="report_name"]`).fill(words),
      async save() {
        // The press empties the status at once; the next words are the answer. (Not the fieldset: every screen row has one of its own, which
        // stays on while the save runs.)
        await tab.locator("[data-l12-save]").click();
        const status = tab.locator("[data-l12-status]");
        await expect.poll(async () => (await status.innerText()).trim(), { timeout: 15_000 }).not.toBe("");
        await tab.locator("> fieldset:not([disabled])").waitFor();
        return (await status.innerText()).trim();
      } };
  };

  it.each([1280, 390])("at %i: a link from each window, one setting in both, and the end of the quiz", async width => {
    const page = editor.page, other = await page.context().newPage();
    editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'flow'").run();
    const screens = (await flow()).screens as { public_id: string; name: string }[], [one, two] = screens as [typeof screens[0], typeof screens[0]];
    const a = await open(page, width), b = await open(other, width);
    await a.link(one.public_id);
    expect(await a.save()).toBe("Saved");
    await b.link(two.public_id);
    expect(await b.save()).toBe("Saved");
    expect((await flow()).settings.links.map((link: any) => link.section)).toEqual([one.public_id, two.public_id]);
    await a.name(one.public_id, "Theirs");
    expect(await a.save()).toBe("Saved");
    expect((await flow()).settings.screens).toEqual([{ section: one.public_id, report_name: "Theirs" }]);
    await page.waitForTimeout(1500);
    expect(await a.tab.locator("[data-l12-status]").innerText(), "the word stays for the person to read").toBe("Saved");
    await b.name(one.public_id, "Mine");
    expect(await b.save()).toBe(`Someone else changed Name in reports on "${one.name}". Save again to use yours.`);
    expect(await b.tab.locator(`[data-l12-screen="${one.public_id}"] [name="report_name"]`).inputValue()).toBe("Mine");
    expect(await b.save()).toBe("Saved");
    await a.end(one.public_id);
    expect(await a.save()).toBe("Saved");
    await b.end(two.public_id);
    expect(await b.save()).toBe(`Someone else changed The quiz ends after this screen on "${one.name}". Save again to use yours.`);
    expect(await b.save()).toBe("Saved");
    // What a person finds after a reload is what is stored.
    const again = await open(page, width);
    const ends = again.tab.locator('[name="quiz_end"]:checked');
    expect([await ends.count(), await again.tab.locator(`[data-l12-screen="${two.public_id}"] [name="quiz_end"]`).isChecked()]).toEqual([1, true]);
    expect(await again.tab.locator(`[data-l12-screen="${one.public_id}"] [name="report_name"]`).inputValue()).toBe("Mine");
    expect(await again.tab.locator("[data-l12-link]").count()).toBe(2);
    expect(editor.errors).toEqual([]);
    await other.close();
  }, 120_000);

  it("a second link to the same screen, and a link removed in the other window", async () => {
    const page = editor.page, other = await page.context().newPage();
    editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'flow'").run();
    const [one, two] = (await flow()).screens as { public_id: string; name: string }[], a = await open(page, 1280), b = await open(other, 1280);
    await a.link(one!.public_id);
    expect(await a.save()).toBe("Saved");
    await b.link(one!.public_id);
    const who = b.tab.locator('[data-l12-link] [name="who"]').last(), choices = await who.locator("option").evaluateAll(all => all.map(option => (option as unknown as { value: string }).value));
    const mine = choices.at(-1)!;
    await who.selectOption(mine);
    const theirs = (await flow()).settings.links[0].who;
    if (theirs === mine) expect(await b.save()).toBe("Saved");
    else {
      expect(await b.save()).toBe(`Someone else changed the link to "${one!.name}". Save again to use yours.`);
      expect(await b.save()).toBe("Saved");
    }
    expect((await flow()).settings.links).toMatchObject([{ section: one!.public_id, who: mine }]);
    const c = await open(page, 1280);
    await c.tab.locator("[data-l12-link] [data-l12-remove]").first().click();
    expect(await c.save()).toBe("Saved");
    await b.tab.locator('[data-l12-link] [name="section"]').last().selectOption(two!.public_id);
    expect(await b.save()).toBe(`Someone else removed the link to "${one!.name}". Save again to put yours back.`);
    expect(await b.save()).toBe("Saved");
    expect((await flow()).settings.links).toMatchObject([{ section: two!.public_id }]);
    expect(editor.errors).toEqual([]);
    await other.close();
  }, 120_000);

  it.each(["theme", "funnel"] as const)("custom styling of a %s: the second window is told, keeps its text, and its next Save stores it", async scope => {
    const page = editor.page, other = await page.context().newPage(), { ids } = editor;
    const address = scope === "theme" ? `${ORIGIN}/themes?embed=1&theme=${encodeURIComponent(ids.theme)}&screen=part-defaults`
      : `${ORIGIN}/quotes/${ids.quote}/edit?screen=part-defaults&funnel=${encodeURIComponent(ids.funnel)}#tab=templates&funnel=${encodeURIComponent(ids.funnel)}`;
    const box = async (window: Page) => {
      await window.setViewportSize({ width: 1440, height: 1000 });
      const mark = () => window.evaluate(() => (globalThis as any).lgOpenedBefore === true);
      await window.evaluate(() => { (globalThis as any).lgOpenedBefore = true; });
      await window.goto(address);
      console.log("styling", scope, "goto kept the page that was open:", await mark());
      await window.reload(); // goto doesn't load an address with a # again when it is open already
      expect(await mark(), "a page loaded anew").toBe(false);
      await window.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Answers"]').click();
      const details = window.locator("details[data-lg-custom-styling]");
      await details.locator("summary").click();
      const save = details.locator("[data-lg-custom-styling-save]");
      await expect.poll(() => save.isEnabled(), { timeout: 15_000 }).toBe(true);
      return { text: details.locator("textarea"), async save(text?: string) {
        if (text !== undefined) await details.locator("textarea").fill(text);
        await save.click();
        await expect.poll(() => save.isEnabled(), { timeout: 15_000 }).toBe(true);
        return (await details.locator("[data-lg-custom-styling-status]").innerText()).trim();
      } };
    };
    const stored = async () => JSON.parse((await editor.call("POST", "/looks/plan", { scope, targetId: scope === "theme" ? ids.theme : ids.funnel })).text).customStyling;
    const [first, second] = [".lg-btn{letter-spacing:1px}", ".lg-btn{letter-spacing:2px}"], a = await box(page), b = await box(other);
    expect(await a.save(first)).toBe("Saved.");
    expect(await b.save(second)).toBe("Someone else changed this setting. Save again to use yours.");
    expect([await stored(), await b.text.inputValue()]).toEqual([first, second]);
    expect(await b.save()).toBe("Saved.");
    expect(await stored()).toBe(second);
    expect(await (await box(page)).text.inputValue()).toBe(second);
    await other.close();
  }, 120_000);

  it("a pop-up opened from the Sections list: one funnel's broken record doesn't hide the other's rule; when none is left, the funnel is named", async () => {
    const make = async (path: string, body: unknown) => { const reply = await editor.call("POST", path, body); if (reply.status > 299) throw new Error(`SETUP (not a red): ${path} ${reply.status} ${reply.text.slice(0, 300)}`); return JSON.parse(reply.text); };
    const popup = await make("/sections", { section_name: "Shared pop-up", activity: "Sample", vertical: "Sample", headline_text: "Hello", status: "active", display_mode: "popup",
      content_json: { components: [{ type: "TextBlock", question_id: "q_words", props: { role: "body", text: "Hello" } }] } });
    const funnels = [];
    for (const name of ["A broken one", "B good one"]) {
      const quote = await make("/quotes", { quote_name: name, funnel_name: name, activity: "Sample", verticals: ["Sample"], status: "active" });
      const rules = JSON.stringify({ rules: [{ id: "offer", popup: popup.public_id, trigger: { kind: "leave" }, where: [], once: true }] });
      editor.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) SELECT id, 'popups', ? FROM leadgen_quotes WHERE public_id = ?").run(name[0] === "A" ? rules.slice(0, -3) : rules, quote.public_id);
      funnels.push(quote);
    }
    const { page } = editor, body = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const show = async () => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${ORIGIN}/sections/${popup.public_id}/edit`);
      await page.locator('[data-outline-view="part-popup"]').first().waitFor({ state: "attached" });
      await page.locator('[data-outline-view="part-popup"]').first().evaluate(el => (el as unknown as { click(): void }).click());
      await page.locator('[data-insp-entry="part-popup"]:visible').first().waitFor();
      await expect.poll(body, { timeout: 15_000 }).not.toContain("Loading the pop-up rule");
    };
    await show();
    expect(await body()).not.toContain("can't be read");
    editor.db.prepare("UPDATE leadgen_dyn_quote_settings SET json = '{\"rules\":[{' WHERE area = 'popups' AND quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?)").run(funnels[1].public_id);
    await show();
    const named = page.locator('[data-insp-entry="part-popup"]').getByText(/The stored pop-up rules of the funnel “A broken one” can't be read/);
    await expect.poll(() => named.count(), { timeout: 15_000 }).toBeGreaterThan(0);
  }, 120_000);
});

it.each([1280, 390])("Play at %i starts although pop-up rules and values can't be read, as a visitor gets the page", async width => {
  const both: Both = await startBoth();
  try {
    const saved = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { headline_text: "Plays", content_json: { components: [
      { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } }] } });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    for (const area of ["popups", "variables"]) both.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, ?, '{\"rules\":[{')").run(area);
    const read = () => { const d = (globalThis as any).document, screen = d.querySelector('#lg-funnel-root[data-lg-ready="1"] [data-lg-section]:not([hidden])'); return screen ? screen.innerText.replace(/\s+/g, " ").trim() : null; };
    expect(await both.measure("play", width as 1280 | 390, read, undefined, false, SEC.a)).toContain("Plays");
  } finally { await both.stop(); }
}, 200_000);
