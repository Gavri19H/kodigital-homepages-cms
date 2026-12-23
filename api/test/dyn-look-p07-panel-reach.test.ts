// P07 M3 (WI-37, WI-13): every setting of a panel can be reached, and the panel comes to rest. In the real Studio, at 1280 and 390.
// Source: reviews/P07-M3-e90b264f.md, blockers 1 and 2. On 4192a550 (P07 M2) both work.
// Red on e90b264f: inspector/layout.ts counts a row whose field stands inside its label as empty and hides it, and on a Car
// question it and the watcher in inspector/adapter.ts wake each other without end, so the page never answers.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

afterAll(async () => { await closePages(); });

/** A frozen page answers nothing: after `ms` that is the result, and the run goes on. */
const within = <T>(ms: number, what: string, work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  work.catch(() => {});
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms); })])
    .finally(() => clearTimeout(timer));
};
const row = (editor: Editor, id: string) => editor.page.locator(`[data-insp-control="${id}"]`);

describe("Free text, Hide typing on: its five settings can be reached", () => {
  const GROUP = "part-free-text/content/hide-what-the-visitor-types-passwords";
  const ROWS = ["show-a-show-hide-button", "at-least", "message-when-it-is-too-short", "must-match", "message-when-they-don-t-match"];
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); });

  for (const width of [1280, 390]) it(`at ${width}`, async () => {
    await editor.open("part-free-text", width);
    await editor.tab("Content");
    const toggle = row(editor, `${GROUP}/hide-typing`).locator("input[type=checkbox]").first();
    expect(await toggle.isChecked(), "off in the fixture").toBe(false);
    await toggle.click();
    const seen: Record<string, boolean> = {};
    for (const id of ROWS) {
      const field = row(editor, `${GROUP}/${id}`).locator("input, select").first();
      seen[id] = await field.waitFor({ timeout: 3_000 }).then(() => field.isEnabled(), () => false);
    }
    expect(seen).toEqual(Object.fromEntries(ROWS.map(id => [id, true])));
    const message = row(editor, `${GROUP}/message-when-it-is-too-short`).locator("input").first();
    await message.fill("Longer, please");
    expect(await message.inputValue()).toBe("Longer, please");
    expect(editor.errors).toEqual([]);
  }, 60_000);
});

describe("Car: the editor opens, its panel can be used and comes to rest", () => {
  // A frozen page can't be used again, so each width has its own editor.
  let editor: Editor;
  beforeEach(async () => { editor = await startEditor(); }, 120_000);
  afterEach(async () => { await editor?.stop(); }, 30_000);

  for (const width of [1280, 390]) it(`at ${width}`, async () => {
    await within(10_000, "opening the Car screen", editor.open("part-car", width));
    await within(5_000, "the tab Content", editor.tab("Content"));
    await within(10_000, "a field in the Car panel", (async () => {
      // Asking for the year opens the setting that says which question gives the make.
      const asks = (name: string) => row(editor, "part-car/content/this-question-asks-for").locator("button", { hasText: name });
      const make = row(editor, "part-car/content/the-make-comes-from").locator("select").first();
      expect(await asks("Make").getAttribute("aria-pressed")).toBe("true");
      expect(await make.isVisible(), "closed while the question asks for the make").toBe(false);
      await asks("Year").click();
      await make.waitFor();
      expect(await asks("Year").getAttribute("aria-pressed")).toBe("true");
      expect(await make.isEnabled()).toBe(true);
    })());
    // At rest = nothing in the panel changes for half a second, within 5 seconds.
    const changes = await within(8_000, "coming to rest", editor.page.evaluate(async () => {
      let n = 0;
      const page = globalThis as any;
      new page.MutationObserver((list: unknown[]) => { n += list.length; })
        .observe(page.document.querySelector("[data-insp-root]"), { subtree: true, childList: true, characterData: true, attributes: true });
      for (let i = 0; i < 10; i++) {
        n = 0;
        await new Promise(done => setTimeout(done, 500));
        if (!n) break;
      }
      return n;
    }));
    expect(changes, "changes in the last half second").toBe(0);
    expect(editor.errors).toEqual([]);
  }, 60_000);
});
