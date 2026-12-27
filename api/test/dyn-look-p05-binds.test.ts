import { chooseElement, openParents } from "./helpers/part-style";
// P05 W22 · R7-452, R7-238 (PLAN-P05 §5.1 W22): in the real editor, on every part, no Style or Animation control says
// "Not available yet", as a row or on an option, and a Choice part on a live funnel's section opens editable.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const NOT_YET = /not available yet/i;
// The funnel's part defaults stand on the Themes screen and have no Style or Animation tab.
const ENTRIES = fixture().screens.map(s => s.entry).filter(e => e.startsWith("part-") && e !== "part-defaults");
const TABS = ["Style", "Animation"] as const;

type Row = { id: string; says: string; off: boolean };
/** Every control of one tab as the editor holds it, folded groups included: its words, hover titles and state. */
const read = (editor: Editor, entry: string, tab: string) => editor.page.evaluate(({ entry, tab }) => {
  const root = (globalThis as any).document.querySelector(`[data-insp-entry="${entry}"]`);
  return [...root.querySelectorAll(`[data-insp-control^="${entry}/${tab.toLowerCase()}/"]`)].map((el: any) => {
    const fields = [...el.querySelectorAll("input,select,textarea,button")];
    return { id: el.getAttribute("data-insp-control"), says: [el.textContent, ...[el, ...el.querySelectorAll("[title]")].map((x: any) => x.title)].join(" "),
      off: fields.length > 0 && fields.every((f: any) => f.disabled || f.readOnly) };
  });
}, { entry, tab }) as Promise<Row[]>;

/** Two switches that mark the canvas: since P07 M2 (WI-03) the developer page draws them, no part panel (inspector/render.ts:306). */
const DEVELOPER_PAGE = ["part-answers-table/style/show-saved-values-on-the-preview-editor-only", "part-answers-table/style/show-which-offer-each-answer-reaches-editor-only"];
const inCatalogue = (entry: string, tab: string) => {
  const ids: string[] = [];
  (function walk(v: any): void {
    if (!v || typeof v !== "object") return;
    // Group headings and notes are words, not controls.
    if (typeof v.id === "string" && v.tab === tab && v.id.startsWith(`${entry}/`) && v.t !== "group" && v.t !== "note" && !DEVELOPER_PAGE.includes(v.id)) ids.push(v.id);
    Object.values(v).forEach(walk);
  })(CATALOGUE.find(e => e.id === entry));
  return ids;
};

describe.skipIf(!hasSqlite)("every Style and Animation control works", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());

  it.each(ENTRIES)("R7-452 · %s: nothing says \"Not available yet\"", async entry => {
    for (const width of [375, 1280]) {
      await editor.open(entry, width);
      for (const tab of TABS) {
        const rows = await read(editor, entry, tab), ids = new Set(rows.map(r => r.id));
        expect(inCatalogue(entry, tab).filter(id => !ids.has(id)), `${tab} at ${width}: every control of the design is there`).toEqual([]);
        expect(rows.filter(r => NOT_YET.test(r.says)).map(r => r.id), `${tab} at ${width}`).toEqual([]);
      }
    }
    expect(editor.errors.splice(0)).toEqual([]);
  }, 60_000);

  it("R7-238 · a Choice part on a section that a live funnel uses opens editable", async () => {
    // Live = the quote is switched on for a site. The row is written here: the switch itself also asks for a full funnel.
    editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT 'main', id, 1, 'all-parts' FROM leadgen_quotes WHERE public_id = ?")
      .run(editor.ids.quote);
    const usage = JSON.parse((await editor.call("GET", `/sections/${editor.ids.sections["part-choice"]}/usage`)).text);
    expect(usage.live_funnels, "the product counts the funnel as live").toBe(1);
    await editor.open("part-choice", 1280);
    // "Leave the row" is off with its reason beside it: this part stands in no row.
    const off = (await Promise.all(TABS.map(tab => read(editor, "part-choice", tab)))).flat().filter(r => r.off);
    expect(off.filter(r => !/Not in a row\. Use Beside next part\./.test(r.says)).map(r => r.id)).toEqual([]);
    // One setting really changes and can be saved.
    await editor.tab("Style");
    const style = editor.page.locator('[data-insp-entry="part-choice"] [data-insp-tab="Style"]');
    await chooseElement(style, "answer_card");
    const look = style.locator('[data-look-preset="part-choice/style/look"] [data-look-control="chips"]');
    await look.waitFor({ state: "attached" });
    await openParents(look);
    const pills = look.locator('[data-look-chip="Pills"]');
    const list = look.locator("select[data-insp-list]:visible");
    await list.or(pills.filter({ visible: true })).first().waitFor();
    expect(await pills.getAttribute("aria-pressed")).toBe("false");
    expect(await editor.page.locator("#lg-section-save").isDisabled()).toBe(true);
    if (await list.isVisible()) await list.selectOption({ label: "Pills" });
    else await pills.click();
    await expect.poll(() => pills.getAttribute("aria-pressed")).toBe("true");
    await editor.page.waitForFunction(() => !(globalThis as any).document.querySelector("#lg-section-save").disabled);
  }, 60_000);
});
