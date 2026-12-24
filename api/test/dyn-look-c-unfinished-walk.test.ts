// EMPTY PARTS (S0-0090, S0-0095) by hand: in the real editor a part of each kind is added, typed into, erased and saved; a finished Text is
// emptied in the panel and on the canvas; a visitor then walks the funnel from start to end. The rules are in dyn-look-c-unfinished-parts.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

let both: Both;
beforeAll(async () => { both = await startBoth(); }, 120_000);
afterAll(async () => { await both?.stop(); });
const put = async (section: string, components: Obj[], more: Obj = {}) => {
  const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + section, { content_json: { components }, continue_timing: null, ...more });
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
};
const stored = (section: string = SEC.a) => JSON.parse((both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(section) as Obj).content_json).components as Obj[];
beforeEach(async () => {
  await put(SEC.a, [text("q_words", "Some words"), next()]);
  await put(SEC.b, [text("q_two", "Screen two"), next("q_on_two")]);
  await put(SEC.c, [text("q_three", "Screen three"), next("q_on_three")]);
});

async function open() {
  const { editor } = both;
  await editor.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
  await editor.locator("[data-outline-path]").first().waitFor();
  await editor.waitForTimeout(1_500); // the panels read their records first
}
async function save(status = 200) {
  const { editor } = both, sent = editor.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(SEC.a)), all = editor.locator("[data-insp-save-all]:visible");
  sent.catch(() => {});
  await editor.locator("#lg-section-save").first().evaluate((e: any) => e.click());
  await Promise.race([sent, all.waitFor().then(() => all.click())]).catch(() => {});
  const res = await sent;
  expect(res.status(), (await res.text().catch(() => "")).slice(0, 400)).toBe(status);
}
const field = (control: string) => both.editor.locator(`[data-insp-control="${control}"]`).locator("textarea, input").first();
async function typeAndErase(box: ReturnType<typeof field>) {
  await box.click();
  await box.pressSequentially("a");
  await box.press("Backspace");
}
const canvas = () => both.editor.frameLocator("#lg-studio-canvas-frame");

/** Per kind: its tile, where its words are typed (a list: the button that adds a row first), and what is stored after typing and erasing. */
const KINDS: [string, string, string | RegExp, (props: Obj) => unknown, unknown][] = [
  ["Text", "part-text", "part-text/content/text", p => p.text, ""],
  ["Fine print", "part-legal", "part-legal/content/text", p => p.html, ""],
  ["Icon list", "part-iconlist", /^\+ Add item$/, p => p.dyn.icon_list.items, [{ title: "" }]],
  ["Loading steps", "part-loading-steps", /^\+ Add step$/, p => p.steps, [""]],
  ["Plan stages", "part-plan-stages", /^\+ Add stage$/, p => p.stages, [{ tab: "", title: "", text: "" }]],
  ["Story", "part-story", /^\+ Add slide$/, p => p.slides, [{ text: "" }]],
  ["Reviews", "part-reviews", /^\+ Add review$/, p => p.reviews, [{ stars: 5, text: "", name: "" }]],
];
it.each(KINDS)("%s: added, typed, erased, saved; the page is as if it weren't there", async (_name, tile, where, read, want) => {
  const { editor } = both;
  const page = () => both.measure("page", 1280, () => { const s = [...(globalThis as any).document.querySelectorAll("[data-lg-section]")].find((e: any) => e.getClientRects().length > 0) as any; return s ? s.innerHTML : null; }, undefined);
  const before = await page();
  await open();
  await editor.locator(`[data-part-id="${tile}"]`).first().evaluate((e: any) => e.click());
  await editor.waitForFunction(id => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id !== id, "q_next");
  if (typeof where === "string") await typeAndErase(field(where));
  else {
    const add = editor.locator("[data-insp-entry]:visible button").filter({ hasText: where }).first();
    await add.scrollIntoViewIfNeeded();
    await add.click();
    // The new row's first words: a text box, not its time, stars or picture.
    await typeAndErase(editor.locator("[data-insp-entry]:visible").locator('textarea:visible, input[type="text"]:visible:not([readonly]), [data-p05-items] input:visible').and(
      editor.locator(tile === "part-story" ? '[data-p08-column="text"]' : tile === "part-plan-stages" ? '[data-p08-column="tab"]' : tile === "part-iconlist" ? '[aria-label="Title"]' : tile === "part-reviews" ? '[aria-label^="Text"], [aria-label^="Review text"]' : "input, textarea")).first());
  }
  await expect.poll(() => canvas().locator("[data-lg-studio-unfinished]").count(), { timeout: 10_000 }).toBe(1);
  await save();
  const part = stored().find(node => !["q_words", "q_next"].includes(node.question_id))!;
  expect(read(part.props), JSON.stringify(part)).toEqual(want);
  expect(await page()).toBe(before);
}, 90_000);

it.each(["panel", "canvas"])("a finished Text emptied in the %s is stored empty: no line on the page, Checks names it", async where => {
  const { editor } = both;
  await open();
  await editor.locator('[data-outline-qid="q_words"] [data-outline-row="part"]').first().click();
  if (where === "panel") {
    const box = field("part-text/content/text");
    await box.click();
    await box.press("ControlOrMeta+a");
    await box.press("Backspace");
  } else {
    const line = canvas().locator('[data-question-id="q_words"]').first();
    await line.dblclick();
    await canvas().locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first().waitFor();
    await editor.keyboard.press("ControlOrMeta+a");
    await editor.keyboard.press("Backspace");
    await editor.keyboard.press("Enter");
  }
  await save();
  expect(stored()[0]).toMatchObject({ question_id: "q_words", props: { role: "body", text: "" } });
  const { findings } = (await call(both.db, "GET", `/api/admin/leadgen/dyn/check/section/${SEC.a}`)).json as Obj;
  expect(findings.filter((f: Obj) => f.rule === "unfinished_part").map((f: Obj) => [f.qid, f.level, f.message])).toEqual([["q_words", "warning", "This Text has no words yet. Type them, or remove it."]]);
  expect(await both.measure("page", 1280, () => (globalThis as any).document.querySelector("[data-lg-section]") ? (globalThis as any).document.querySelectorAll('[data-question-id="q_words"]').length : null, undefined)).toBe(0);
}, 90_000);

it("a finished Fine print emptied in the panel is refused, and what was typed stays", async () => {
  await put(SEC.a, [{ type: "LegalNote", question_id: "q_small", props: { html: "Small print" } }, next()]);
  await open();
  await both.editor.locator('[data-outline-qid="q_small"] [data-outline-row="part"]').first().click();
  const box = field("part-legal/content/text");
  await box.click();
  await box.press("ControlOrMeta+a");
  await box.press("Backspace");
  await save(400);
  expect(stored()[0]!.props.html).toBe("Small print");
  expect(await box.inputValue()).toBe("");
}, 90_000);

it("a row changed and an empty one added in one save: one line that says which slide", async () => {
  await put(SEC.a, [{ type: "Story", question_id: "q_story", props: { slides: [{ text: "One" }, { text: "Two" }] } }, next()]);
  const { editor } = both;
  await open();
  await editor.locator('[data-outline-qid="q_story"] [data-outline-row="part"]').first().click();
  const last = editor.locator('[data-p08-column="text"]:visible').nth(1);
  await last.click();
  await last.press("End");
  await last.pressSequentially(" more");
  await editor.locator("[data-insp-entry]:visible button").filter({ hasText: /^\+ Add slide$/ }).first().click();
  await save(400);
  const line = "Slide 3 is empty. Fill it in or remove it, then save.";
  await editor.getByText(line).first().waitFor({ state: "attached" });
  expect(await editor.locator("[data-save-problem-path]").allTextContents()).toEqual([expect.stringContaining(line)]);
}, 90_000);

const loads = (id: string, steps: string[]): Obj => ({ type: "LoadingSteps", question_id: id, props: { steps, step_seconds: steps.map(() => 0.3) } });
it("a visitor walks from start to end: past an unfinished part with Continue, and over a screen that goes on when its finished part ends", async () => {
  await put(SEC.a, [text("q_words", "Some words"), loads("q_empty", []), next()]);
  await put(SEC.b, [text("q_two", "Screen two"), loads("q_load", ["One"]), loads("q_new", [""]), { type: "Story", question_id: "q_tale", props: { slides: [] } }], { continue_timing: { mode: "visual" } });
  const { page } = both, seen = (words: string) => page.getByText(words, { exact: true }).and(page.locator(":visible")).first();
  await both.measure("page", 390, () => (globalThis as any).document.readyState, undefined);
  await seen("Some words").waitFor();
  expect(await page.locator('[data-lg-dyn="Story"], [data-lg-dyn-id="q_empty"], [data-lg-dyn-id="q_new"]').count(), "the unfinished parts").toBe(0);
  await page.locator('[data-question-id="q_next"]:visible, [data-question-id="q_next"] button:visible').first().click();
  await seen("Screen two").waitFor();
  await seen("Screen three").waitFor(); // nobody pressed anything
}, 90_000);

it("on this live funnel a page that would wait only for an unfinished part isn't saved, and the editor shows the sentence at the part", async () => {
  await put(SEC.a, [loads("q_load", ["One"])], { continue_timing: { mode: "visual" } });
  const { editor } = both;
  await open();
  await editor.locator('[data-part-id="part-loading-steps"]').first().evaluate((e: any) => e.click());
  await editor.evaluate(() => { const studio = (globalThis as any).__LG_INSPECTOR__.studio; studio.select("q_load"); });
  await editor.locator('[data-outline-act="delete"]').first().evaluate((e: any) => e.click());
  await save(400);
  const line = "Visitors could not go on from Page 1. Fill in Loading steps, or add a Continue button.";
  await editor.getByText(line).first().waitFor({ state: "attached" });
  expect(await editor.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.type)).toBe("LoadingSteps");
  expect(await editor.locator("[data-save-problem-path]").allTextContents()).toEqual([expect.stringContaining(line)]);
  expect(stored().map(node => node.question_id)).toEqual(["q_load"]);
}, 90_000);
