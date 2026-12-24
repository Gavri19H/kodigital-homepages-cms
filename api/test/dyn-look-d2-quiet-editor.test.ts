// An editor nobody touches rests. A part with rules reports a change of its own when the open section is read (INT-M19,
// ui-section-studio.ts), so a reader that answers every change by reading again never ends. In the real editor, an unsaved
// rule on the open part: after it settled, 3 seconds without a hand bring no change and no new drawing.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const EDIT = "https://studio.test/admin/leadgen/sections";
let editor: Editor, section: string, part: string;
beforeAll(async () => {
  editor = await startEditor();
  const copy = await editor.call("POST", `/sections/${Object.values(editor.ids.sections)[0]!}/duplicate`, {});
  section = JSON.parse(copy.text).public_id;
  part = JSON.parse((await editor.call("GET", `/sections/${section}`)).text).content_json.components[1].question_id;
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// A page that never comes to rest gives no answer at all: that is said, and not waited for until the time limit.
const answer = <T>(asked: Promise<T>, what: string) => Promise.race([asked, new Promise<never>((_, no) => setTimeout(no, 10_000, new Error(`the page gives no answer: ${what}`)))]);

it.each(["with a rule, Preview", "with a rule, Test tools open", "without a rule, Preview", "without a rule, Test tools open"])("%s: at rest nothing changes and nothing is drawn again", async name => {
  const { page } = editor, complaints: string[] = [];
  let drawn = 0;
  const count = (r: { url(): string }) => { if (new URL(r.url()).pathname.endsWith("/sections/preview")) drawn++; };
  const complain = (m: { type(): string; text(): string }) => { if (m.type() === "error" && m.text().includes("Studio event")) complaints.push(m.text().slice(0, 200)); };
  page.on("request", count);
  page.on("console", complain);
  try {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(`${EDIT}/${section}/edit?q=${part}&quote_id=${editor.ids.quote}`);
    await expect.poll(() => page.locator('[data-inspector-cond="when"] optgroup option').count()).toBeGreaterThan(0);
    await answer(page.evaluate(() => { const win = globalThis as any; win.changes = 0; win.__LG_INSPECTOR__.studio.on("change", () => { win.changes++; }); }), "opening");
    if (name.includes("Test tools")) await answer(page.locator("#lg-test-tools-tab").evaluate(el => (el as unknown as { click(): void }).click()), "opening the Test tools");
    if (name.startsWith("with a rule")) {
      await answer(page.evaluate(() => {
        const win = globalThis as any, doc = win.document;
        const set = (key: string, value: string) => { const el = doc.querySelector(`[data-inspector-cond="${key}"]`); el.value = value; el.dispatchEvent(new win.Event("input", { bubbles: true })); el.dispatchEvent(new win.Event("change", { bubbles: true })); };
        set("when", doc.querySelector('[data-inspector-cond="when"] optgroup option').value); set("op", "gt"); set("value", "3");
      }), "making the rule");
      expect(await answer(page.evaluate(() => (globalThis as any).changes), "after the rule"), "the rule is a change").toBeGreaterThan(0);
    }
    await page.waitForTimeout(3000);
    const changes = await answer(page.evaluate(() => (globalThis as any).changes), "before the rest"), before = drawn;
    await page.waitForTimeout(3000);
    expect({ changes: await answer(page.evaluate(() => (globalThis as any).changes), "after the rest") - changes, drawn: drawn - before, complaints })
      .toEqual({ changes: 0, drawn: 0, complaints: [] });
  } finally {
    page.off("request", count);
    page.off("console", complain);
  }
}, 60_000);
