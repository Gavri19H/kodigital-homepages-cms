import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { startBoth, next, type Both } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";

let both: Both;
const area = JSON.stringify({ v: 1, calcs: [
  { id: "c1", label: "Old sum", tree: { op: "add", args: [{ var: "answer:pw" }, { num: 1 }] } },
  { id: "c2", label: "Old words", tree: { op: "answer_words", args: [{ var: "answer:pw" }], lookup: { words: { a: "b" }, when_empty: "none" } } },
], timers: [], samples: {} });
beforeAll(async () => {
  both = await startBoth();
  await both.show([
    { type: "MultiChoiceCardGroup", question_id: "q_h", question_key: "hobbies", internal_field: "hobbies", props: { label: "Hobbies" }, choices: [{ value: "swim", label: "Swim", analytics_id: "swim" }, { value: "run", label: "Run", analytics_id: "run" }] },
    { type: "FreeTextQuestion", question_id: "q_n", question_key: "nick", internal_field: "nick", props: { label: "Nick" } },
    { type: "FreeTextQuestion", question_id: "q_p", question_key: "pw", internal_field: "pw", props: { label: "Password", dyn: { hidden_typing: { min_length: 1 }, secret: true } } },
    next(),
  ]);
  both.db.prepare("UPDATE leadgen_sections SET headline_text = 'You like {{v:s1}}', dyn_json = ?, content_json = ? WHERE public_id = ?").run(
    JSON.stringify({ vars_section: { spans: { s1: { var: "answer:hobbies" } } } }),
    JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q_title", props: {} }, { type: "TextBlock", question_id: "q_t", props: { role: "body", text: "Words" } }] }), SEC.b);
  both.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, 'variables', ?)").run(area);
}, 120_000);
afterAll(async () => { await both?.stop(); });

const NOTE = "Could not load the answer list";
async function openTitle(fail: boolean) {
  const { editor } = both;
  await editor.unroute("**/dyn/l1/variables?*").catch(() => {});
  if (fail) await editor.route("**/dyn/l1/variables?*answer_refs=1*", r => r.fulfill({ status: 500, body: "{}" }));
  await editor.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.b}/edit?quote_id=61`);
  await pressTitle();
}
async function pressTitle() {
  const { editor } = both;
  await editor.locator("#lg-studio-canvas-frame").waitFor();
  for (let i = 0; i < 40 && !(await editor.locator('[data-p06-format="s1"]').count()); i++) {
    await editor.locator('[data-outline-qid="q_title"] [data-outline-row]').first().evaluate((el: any) => el.click());
    await editor.waitForTimeout(250);
  }
  await editor.waitForTimeout(1500);
}
const titleState = () => both.editor.evaluate(() => {
  const el = (globalThis as any).document.querySelector('[data-p06-format="s1"]');
  return { options: [...el.options].map((o: any) => o.textContent), row: el.parentNode.parentNode.textContent as string };
});
it("(a) the Headline offers the list formats", async () => {
  await openTitle(false);
  const seen = await titleState(); console.log("TITLE", JSON.stringify(seen.options));
  expect(seen.options).toContain("A, B and C"); expect(seen.row).not.toContain(NOTE);
}, 120_000);
it("(a) a note when only the answer list fails, gone when opened afresh", async () => {
  await openTitle(true);
  const seen = await titleState(); console.log("FAILED", JSON.stringify(seen.options));
  expect(seen.row).toContain(NOTE); expect(seen.options).not.toContain("A, B and C");
  await both.editor.unroute("**/dyn/l1/variables?*answer_refs=1*");
  // afresh in the same page: another place, then the title again
  await both.editor.locator('[data-outline-qid="q_t"] [data-outline-row]').first().evaluate((el: any) => el.click());
  await both.editor.waitForTimeout(500);
  await both.editor.locator('[data-outline-qid="q_title"] [data-outline-row]').first().evaluate((el: any) => el.click());
  await pressTitle();
  const again = await titleState(); console.log("AGAIN", JSON.stringify(again.options));
  expect(again.row).not.toContain(NOTE); expect(again.options).toContain("A, B and C");
}, 120_000);

async function values() {
  const { editor, db } = both;
  const quote = (db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = 61").get() as any).public_id;
  await editor.goto(`https://editor.invalid/admin/leadgen/quotes/${quote}/edit?inspector=2`);
  await editor.locator('[data-tab="dyn-variables"]').first().evaluate((el: any) => el.click());
  await editor.waitForFunction(() => { const b = (globalThis as any).document.querySelector("[data-l1-new-calc]"); return b && !b.disabled; });
}
const press = (words: string, within: string) => both.editor.evaluate(([w, s]) => {
  const b = [...(globalThis as any).document.querySelectorAll(s + " button")].find((x: any) => x.textContent.trim() === w || x.getAttribute("aria-label") === w) as any;
  if (!b) throw new Error("no button " + w + ": " + [...(globalThis as any).document.querySelectorAll(s + " button")].map((x: any) => x.textContent).join("|"));
  b.click();
}, [words, within] as const);
const body = () => both.editor.evaluate(() => {
  const b = (globalThis as any).document.querySelector("[data-l1-calc-body]");
  return { selects: [...b.querySelectorAll("select")].map((s: any) => ({ value: s.value, shown: s.selectedOptions[0]?.textContent, options: [...s.options].map((o: any) => o.textContent) })), text: b.textContent as string };
});
for (const kind of ["Arithmetic", "Words for each answer", "Total of points", "If … then … else"]) it(`(b) ${kind} leaves the password out`, async () => {
  await values(); await press("+ New calculation", "[data-l1-vars]"); await press(kind, "[data-l1-calc-editor]");
  const seen = await body(); console.log("NEW", kind, JSON.stringify(seen).slice(0, 900));
  expect(seen.text).toContain("Nick"); expect(seen.text).not.toContain("Password");
}, 120_000);
it("(b) old calculations open readable and unchanged", async () => {
  await values();
  console.log("LIST", await both.editor.evaluate(() => (globalThis as any).document.querySelector("[data-l1-calcs]").textContent));
  for (const n of [0, 1]) {
    await both.editor.evaluate(i => ([...(globalThis as any).document.querySelectorAll("[data-l1-calcs] button")].filter((b: any) => /edit/i.test(b.textContent + b.getAttribute("aria-label")))[i] as any).click(), n);
    const seen = await body(); console.log("OLD", n, JSON.stringify(seen).slice(0, 900));
    const kept = seen.selects.find(s => s.value === "answer:pw");
    expect(kept?.shown).toBe("Password");
    if (!n) {
      await press("+ Step", "[data-l1-calc-body]");
      expect((await body()).selects.at(-1)!.options).not.toContain("Password");
    }
    await press("Cancel", "[data-l1-calc-editor]");
  }
  expect((both.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 61 AND area = 'variables'").get() as any).json).toBe(area);
}, 120_000);
