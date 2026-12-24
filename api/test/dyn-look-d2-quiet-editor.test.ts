// An editor nobody touches rests. A part with rules reports a change of its own when the open section is read (INT-M19,
// ui-section-studio.ts), so a reader that answers every change by reading again never ends. In the real editor, an unsaved
// rule on the open part: after it settled, 3 seconds without a hand bring no change and no new drawing.
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const EDIT = "https://studio.test/admin/leadgen/sections";
const part = "q_ruled";
type Kind = "without an input" | "with an input";
let editor: Editor;
const sections = {} as Record<Kind, string>;
beforeAll(async () => {
  editor = await startEditor();
  const { activity, verticals } = fixture().quote as { activity: string; verticals: string[] };
  for (const kind of ["without an input", "with an input"] as const) {
    const made = await editor.call("POST", "/sections", { activity, vertical: verticals[0], section_name: kind, headline_text: "A headline", content_json: { components: [
      kind === "with an input" ? { type: "EmailInputQuestion", question_id: "q_email", internal_field: "quiet_email", answer_type: "string" } : { type: "TextBlock", question_id: "q_first", props: { text: "First" } },
      { type: "TextBlock", question_id: part, props: { text: "Shown by a rule" } }, { type: "TextBlock", question_id: "q_other", props: { text: "Beside it" } }] } });
    expect(made.status, made.text).toBeLessThan(300);
    sections[kind] = JSON.parse(made.text).public_id;
  }
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// A page that never comes to rest gives no answer at all: that is said, and not waited for until the time limit.
const answer = <T>(asked: Promise<T>, what: string) => Promise.race([asked, new Promise<never>((_, no) => setTimeout(no, 10_000, new Error(`the page gives no answer: ${what}`)))]);
const ask = <T>(what: string, read: () => T) => answer(editor.page.evaluate(read), what) as Promise<T>;
const NOTE = "A note that has to stay.";

/** The section with its second part open; counts what the Studio reports and what it draws from then on. */
async function open(kind: Kind, developer = false) {
  const { page } = editor, seen = { drawn: 0, complaints: [] as string[] };
  const count = (r: { url(): string }) => { if (new URL(r.url()).pathname.endsWith("/sections/preview")) seen.drawn++; };
  const complain = (m: { type(): string; text(): string }) => { if (m.type() === "error" && m.text().includes("Studio event")) seen.complaints.push(m.text().slice(0, 200)); };
  page.on("request", count);
  page.on("console", complain);
  onTestFinished(() => { page.off("request", count); page.off("console", complain); });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(developer ? `https://studio.test/admin/leadgen/developer?section=${sections[kind]}&quote_id=${editor.ids.quote}` : `${EDIT}/${sections[kind]}/edit?q=${part}&quote_id=${editor.ids.quote}`);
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

const PLACES = ["the editor", "the developer page with the Test tools open"] as const;
it.each((["without an input", "with an input"] as const).flatMap(kind => PLACES.flatMap(place => (["a rule", "no rule"] as const).map(rules => [kind, place, rules] as const))))("a section %s, in %s, %s just made: at rest nothing changes and nothing is drawn again", async (kind, place, rules) => {
  const developer = place !== "the editor", ruled = rules === "a rule";
  const { page } = editor, seen = await open(kind, developer);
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
  await open("without an input");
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

it.each(["without an input", "with an input"] as const)("a real edit of a rule in a section %s marks the section unsaved and is saved, also a second time and emptied", async kind => {
  const { page } = editor, save = page.locator("#lg-section-save");
  const stored = async () => JSON.parse((await editor.call("GET", `/sections/${sections[kind]}`)).text).content_json.components[1].conditional;
  await open(kind);
  await page.waitForTimeout(1500);
  expect(await save.isDisabled(), "nothing is changed yet").toBe(true);
  await rule();
  await expect.poll(() => save.isDisabled()).toBe(false);
  await editor.save();
  const first = await stored();
  expect(first).toMatchObject({ op: "gt" });
  // Opened again it stands as stored, and reading it is no change.
  await open(kind);
  await page.waitForTimeout(1500);
  expect(await save.isDisabled(), "a stored rule is no change").toBe(true);
  await set("value", "4");
  await expect.poll(() => save.isDisabled()).toBe(false);
  await editor.save();
  expect(await stored()).toEqual({ ...first, value: 4 });
  await open(kind);
  await set("when", "");
  await expect.poll(() => save.isDisabled()).toBe(false);
  await editor.save();
  expect(await stored()).toBeUndefined();
}, 90_000);

it("a value changed and set back by hand counts each time: as a change, in Undo, and what is stored in the end is the old rule", async () => {
  const { page } = editor, save = page.locator("#lg-section-save");
  const undo = () => ask("Undo", () => (globalThis as any).__LG_INSPECTOR__.studio.undo());
  await open("without an input");
  await rule();
  await editor.save();
  await open("without an input");
  await page.waitForTimeout(1500);
  const old = await stands(), from = await changes();
  await set("value", "4");
  await expect.poll(() => save.isDisabled()).toBe(false);
  await page.waitForTimeout(1500);
  const once = await changes();
  expect(once).toBeGreaterThan(from);
  await set("value", "3");
  expect(await changes(), "set back is an edit too").toBeGreaterThan(once);
  expect(await stands()).toEqual(old);
  await page.waitForTimeout(1500);
  await undo();
  await page.waitForTimeout(500);
  expect(await stands(), "Undo goes back to 4, or behind both edits of the same field").not.toBeUndefined();
  await set("value", "3");
  if (!(await save.isDisabled())) await editor.save();
  expect(JSON.parse((await editor.call("GET", `/sections/${sections["without an input"]}`)).text).content_json.components[1].conditional).toEqual(old);
}, 90_000);

it("two parts opened one after the other: the same rule on the second is a change of its own, and each keeps its own", async () => {
  const { page } = editor;
  const pick = (id: string) => answer(page.evaluate(name => (globalThis as any).__LG_INSPECTOR__.studio.select(name), id), "picking " + id);
  const rules = () => ask("reading the parts", () => (globalThis as any).__LG_INSPECTOR__.studio.draftSection().content.components.slice(1).map((c: any) => c.conditional ?? null)) as Promise<any[]>;
  await open("with an input");
  await rule();
  await page.waitForTimeout(1500);
  const [first] = await rules();
  await pick("q_other");
  await page.waitForTimeout(1000);
  expect(await rules(), "opening the second part takes no rule along").toEqual([first, null]);
  const before = await changes();
  await rule();
  expect(await changes(), "the same rule on the second part is a change").toBeGreaterThan(before);
  await page.waitForTimeout(1500);
  expect(await rules()).toEqual([first, first]);
  await set("value", "5");
  await pick(part);
  await page.waitForTimeout(1000);
  expect(await rules()).toEqual([first, { ...first, value: 5 }]);
  const rest = await changes();
  await page.waitForTimeout(2000);
  expect(await changes(), "back on the first part the editor rests").toBe(rest);
  await editor.save();
  expect(JSON.parse((await editor.call("GET", `/sections/${sections["with an input"]}`)).text).content_json.components.slice(1).map((c: any) => c.conditional)).toEqual([first, { ...first, value: 5 }]);
}, 90_000);
