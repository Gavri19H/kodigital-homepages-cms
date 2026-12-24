// R7-267 (WI-04): show/hide rules offer the funnel's variables however the section was opened, also when the funnel is
// chosen in the section editor's own Funnel list. In the real editor, with a real save.
import { afterAll, beforeAll, expect, it, onTestFailed, onTestFinished } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const EDIT = "https://studio.test/admin/leadgen/sections";
const SHOTS = process.env.X1_SHOTS;
let editor: Editor, section: string, part: string, other: string;
beforeAll(async () => {
  editor = await startEditor();
  // A section that no funnel uses.
  const id = Object.values(editor.ids.sections)[0]!;
  const copy = await editor.call("POST", `/sections/${id}/duplicate`, {});
  section = JSON.parse(copy.text).public_id;
  part = JSON.parse((await editor.call("GET", `/sections/${section}`)).text).content_json.components[1].question_id;
  // A second funnel, with no variables of its own.
  const quote = await editor.call("POST", "/quotes", { quote_name: "Plain quiz", activity: "quote_funnel", verticals: ["life"] });
  const own = JSON.parse((await editor.call("GET", `/quotes/${JSON.parse(quote.text).public_id}/funnels`)).text).items[0];
  other = own.public_id;
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// A case that runs into its time limit says why: what the page reported, what it still waits for, and whether it answers at all.
// A Studio listener that fails reports on the console (emitStudioEvent catches it), so an endless change shows there, not as a page error.
function watch() {
  const { page } = editor, from = Date.now(), log: string[] = [], waiting = new Map<unknown, string>();
  const say = (text: string) => { if (log.length < 80) log.push(`${Date.now() - from} ms ${text.slice(0, 400)}`); };
  const on = {
    pageerror: (e: Error) => say("page error: " + (e.stack ?? e.message)),
    console: (m: any) => { if (m.type() === "error") say("console: " + m.text()); },
    // Playwright closes a dialog by itself only while nobody listens.
    dialog: (d: any) => { say(`dialog (${d.type()}): ${d.message()}`); void d.dismiss().catch(() => {}); },
    framenavigated: (f: any) => { if (f === page.mainFrame()) say("page " + f.url()); },
    request: (r: any) => { waiting.set(r, r.method() + " " + r.url()); },
    requestfinished: (r: any) => { waiting.delete(r); },
    requestfailed: (r: any) => { say("failed: " + waiting.get(r)); waiting.delete(r); },
  };
  for (const [name, listen] of Object.entries(on)) page.on(name as any, listen as any);
  const beat = setInterval(async () => {
    const asked = Date.now(), silent = new Promise<string>(done => setTimeout(done, 4000, "gives no answer in 4 s"));
    const state = await Promise.race([page.evaluate("1").then(() => `answers after ${Date.now() - asked} ms`, e => "refused: " + e.message), silent]);
    say(`the page ${state}; open requests: ${[...waiting.values()].slice(0, 4).join(", ") || "none"}`);
  }, 5000);
  onTestFailed(() => console.log("What the page did:\n" + log.join("\n")));
  return () => { clearInterval(beat); for (const [name, listen] of Object.entries(on)) page.off(name as any, listen as any); };
}

const offered = () => editor.page.locator('[data-inspector-cond="when"] optgroup option').evaluateAll(all => all.map((o: any) => [o.value, o.textContent]));
async function open(query = "") {
  await editor.page.goto(`${EDIT}/${section}/edit?q=${part}${query}`);
  await editor.page.waitForFunction(() => { const list = (globalThis as any).document.querySelector("[data-preview-in]"); return list && !list.disabled && list.options.length === 2; });
}

it.each([1280, 390])("at %i: the list is the one the funnel's own link gives, and a rule made with it is stored", async width => {
  onTestFinished(watch());
  await editor.page.setViewportSize({ width, height: 1000 });
  await open(`&quote_id=${editor.ids.quote}`);
  const fromFunnel = await offered();
  await open();
  const list = editor.page.locator("[data-preview-in]");
  if (!(await list.isVisible())) await editor.page.locator("summary:visible", { hasText: "⋯" }).first().click();
  await list.selectOption(other);
  await expect.poll(offered, { timeout: 8000 }).not.toEqual(fromFunnel);
  const without = await offered();
  expect(fromFunnel.length).toBeGreaterThan(without.length);
  await list.selectOption(editor.ids.funnel);
  await expect.poll(offered, { timeout: 8000 }).toEqual(fromFunnel);
  if (SHOTS) await editor.page.screenshot({ path: `${SHOTS}/r7-267-list-${width}.png` });

  // The same on a fresh page: the list keeps the chosen funnel, and so do the rules.
  await open();
  await expect.poll(offered, { timeout: 8000 }).toEqual(fromFunnel);

  // Pressed by script: the rows' place in the panel is another test's matter.
  const when = fromFunnel.find(([id]) => !without.some(([other]) => other === id))!;
  await editor.page.evaluate(id => {
    const doc = (globalThis as any).document, win = globalThis as any;
    const set = (key: string, value: string) => { const el = doc.querySelector(`[data-inspector-cond="${key}"]`); el.value = value; el.dispatchEvent(new win.Event("input", { bubbles: true })); el.dispatchEvent(new win.Event("change", { bubbles: true })); };
    set("when", id); set("op", "gt"); set("value", "3");
  }, when[0]);
  await editor.save();
  const stored = JSON.parse((await editor.call("GET", `/sections/${section}`)).text).content_json.components[1].conditional;
  expect(stored.when).toBe(when[0]);

  // The stored rule keeps its row when the other funnel is chosen.
  await open();
  if (!(await list.isVisible())) await editor.page.locator("summary:visible", { hasText: "⋯" }).first().click();
  await list.selectOption(other);
  await expect.poll(async () => (await offered()).length, { timeout: 8000 }).toBe(without.length + 1);
  await expect.poll(() => editor.page.locator('[data-inspector-cond="when"]').evaluate((el: any) => el.value)).toBe(when[0]);
  if (SHOTS) await editor.page.screenshot({ path: `${SHOTS}/r7-267-rule-${width}.png` });
  expect(editor.errors).toEqual([]);

  const plain = JSON.parse((await editor.call("GET", `/sections/${section}`)).text);
  delete plain.content_json.components[1].conditional;
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(plain.content_json), section);
}, 120_000);
