// An editor nobody touches rests. A part with rules reports a change of its own when the open section is read (INT-M19,
// ui-section-studio.ts), so a reader that answers every change by reading again never ends. In the real editor, an unsaved
// rule on the open part: after it settled, 3 seconds without a hand bring no change and no new drawing.
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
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
const ask = <T>(what: string, read: () => T) => answer(editor.page.evaluate(read), what) as Promise<T>;
const NOTE = "A note that has to stay.";

/** The section with its second part open; counts what the Studio reports and what it draws from then on. */
async function open(developer = false) {
  const { page } = editor, seen = { drawn: 0, complaints: [] as string[] };
  const count = (r: { url(): string }) => { if (new URL(r.url()).pathname.endsWith("/sections/preview")) seen.drawn++; };
  const complain = (m: { type(): string; text(): string }) => { if (m.type() === "error" && m.text().includes("Studio event")) seen.complaints.push(m.text().slice(0, 200)); };
  page.on("request", count);
  page.on("console", complain);
  onTestFinished(() => { page.off("request", count); page.off("console", complain); });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(developer ? `https://studio.test/admin/leadgen/developer?section=${section}&quote_id=${editor.ids.quote}` : `${EDIT}/${section}/edit?q=${part}&quote_id=${editor.ids.quote}`);
  await page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio);
  if (developer) await answer(page.evaluate(id => (globalThis as any).__LG_INSPECTOR__.studio.select(id), part), "picking the part");
  await expect.poll(() => page.locator('[data-inspector-cond="when"] optgroup option').count()).toBeGreaterThan(0);
  await ask("opening", () => { const win = globalThis as any; win.changes = 0; win.__LG_INSPECTOR__.studio.on("change", () => { win.changes++; }); });
  return seen;
}
/** One setting of the rule, as a person sets it. */
const set = (key: string, value: string | null) => answer(editor.page.evaluate(([name, wanted]) => {
  const win = globalThis as any, el = win.document.querySelector(`[data-inspector-cond="${name}"]`);
  el.value = wanted ?? el.querySelector("optgroup option").value;
  el.dispatchEvent(new win.Event("input", { bubbles: true }));
  el.dispatchEvent(new win.Event("change", { bubbles: true }));
}, [key, value] as const), "setting " + key);
async function rule() { await set("when", null); await set("op", "gt"); await set("value", "3"); }
const changes = () => ask("counting", () => (globalThis as any).changes as number);
const stands = () => ask("reading the part", () => (globalThis as any).__LG_INSPECTOR__.studio.draftSection().content.components[1].conditional);

it.each([[true, false], [false, false], [true, true], [false, true]])("with a rule: %s, on the developer page with the Test tools open: %s: at rest nothing changes and nothing is drawn again", async (ruled, developer) => {
  const { page } = editor, seen = await open(developer);
  if (developer) await answer(page.locator("#lg-test-tools-tab").evaluate(el => (el as unknown as { click(): void }).click()), "opening the Test tools");
  await page.waitForTimeout(1500);
  const opened = seen.drawn;
  if (ruled) {
    await rule();
    expect(await changes(), "the rule is a change").toBeGreaterThan(0);
  }
  await page.waitForTimeout(3000);
  if (ruled) expect(seen.drawn, "the rule is drawn").toBeGreaterThan(opened);
  const before = await changes(), drawn = seen.drawn;
  await page.waitForTimeout(3000);
  expect({ changes: await changes() - before, drawn: seen.drawn - drawn, complaints: seen.complaints }).toEqual({ changes: 0, drawn: 0, complaints: [] });
}, 60_000);

it("with an unsaved rule open, a note stays on the screen, each edit is one change of its own, and Undo and Redo go through them", async () => {
  const { page } = editor;
  await open();
  await rule();
  const made = await stands();
  expect(made).toMatchObject({ op: "gt" });
  await page.waitForTimeout(1500);
  await answer(page.evaluate(text => { const note = (globalThis as any).document.querySelector("[data-studio-drop-refusal]"); note.hidden = false; note.textContent = text; }, NOTE), "showing a note");
  await page.waitForTimeout(2000);
  expect(await page.locator("[data-studio-drop-refusal]").textContent()).toBe(NOTE);
  await set("value", "4");
  expect((await stands()).value).not.toEqual(made.value);
  await page.waitForTimeout(1500);
  await ask("Undo", () => (globalThis as any).__LG_INSPECTOR__.studio.undo());
  await page.waitForTimeout(1500);
  const undone = await stands();
  expect(undone).not.toEqual({ ...made, value: 4 });
  await ask("Redo", () => (globalThis as any).__LG_INSPECTOR__.studio.redo());
  await page.waitForTimeout(1500);
  expect((await stands()).value).toEqual(4);
  // Emptied: the rule goes, once, and the editor rests again.
  await set("when", "");
  await page.waitForTimeout(1500);
  expect(await stands()).toBeUndefined();
  const before = await changes();
  await page.waitForTimeout(2000);
  expect(await changes()).toBe(before);
}, 60_000);
