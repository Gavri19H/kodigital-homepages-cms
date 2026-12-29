// B5, S0's records 3343 (3) and 3344: a bar stuck to the bottom of the screen in the section editor, as the visitor sees it. The editor
// drew it right under the last part, in its own colours. Expected, from the page's own rules in l3/client/stick.ts: as wide as
// the section, --lg-space-sm above the screen's lower edge, never over the last words. On the walked visitor page of card 003 it is the
// same: the bar ends at 836 of 844 (editor-vs-page run op1, 24 Dec).
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

type Obj = Record<string, any>;
const LAST = "Last words before the bar", BAR = "Words in the bar";
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const bar = (stick: Obj): Obj => { const node = part("part-group", 4) as Obj; return { ...node, props: { ...node.props, dyn: { ...node.props?.dyn, stick } }, children: [text(5, BAR)] }; };

const read = ([last, words]: readonly [string, string]) => {
  const w = globalThis as any, d = w.document;
  const leaf = (t: string) => [...d.querySelectorAll("p,div,span")].filter((el: any) => el.textContent.trim() === t && el.getClientRects().length).at(-1) as any;
  const a = leaf(last), b = leaf(words)?.closest(".lg-stack"), section = b?.closest("[data-lg-section],.lg-preview");
  if (!a || !b) return null;
  const probe = d.createElement("div"); probe.style.cssText = "position:absolute;visibility:hidden;height:var(--lg-space-sm)"; section.appendChild(probe);
  const small = probe.getBoundingClientRect().height; probe.remove();
  const r = b.getBoundingClientRect(), s = section.getBoundingClientRect(), round = Math.round;
  // The page is as high as the visitor's screen, or as its last frame part and the room the bar takes behind it.
  const page = section.closest("#lg-funnel-root") ?? section, after = w.getComputedStyle(page, "::after");
  const end = Math.max(...[...page.children].filter((el: any) => el.getClientRects().length && w.getComputedStyle(el).position !== "absolute" && w.getComputedStyle(el).position !== "fixed").map((el: any) => el.getBoundingClientRect().bottom)) + (after.content === "none" ? 0 : parseFloat(after.height) || 0);
  return { screen: w.innerHeight, end: Math.round(end), below: round(w.innerHeight - r.bottom - small), left: round(r.left - s.left), width: round(r.width - s.width), clear: r.top >= a.getBoundingClientRect().bottom - 1, position: w.getComputedStyle(b).position, seen: w.getComputedStyle(b).visibility };
};
const stands = { below: 0, left: 0, width: 0, clear: true, position: "fixed", seen: "visible" };

describe("a bar stuck to the bottom, in the editor", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.setDefaultTimeout(60_000); }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  async function show(stick: Obj, width: number, many = 0): Promise<Frame> {
    const id = editor.ids.sections["part-text"]!;
    const stored = JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json);
    stored.components = [stored.components[0], { ...text(1, "First words"), question_id: stored.components[1].question_id },
      ...Array.from({ length: many }, (_, i) => text(20 + i, `Line ${i}`)), text(2, LAST), bar(stick)];
    editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(stored), id);
    await editor.open("part-text", 1280);
    await editor.page.locator(`[data-canvas-viewport="${width === 390 ? "mobile" : "desktop"}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    await expect.poll(() => frame.evaluate(words => (globalThis as any).document.body?.textContent.includes(words), BAR),
      { timeout: 60_000 }).toBe(true);
    return frame;
  }
  /** Two equal readings, half a second apart: the editor draws again after the button. */
  async function rest(frame: Frame) {
    let last = "";
    for (let i = 0; i < 20; i++) {
      const seen = await frame.evaluate(read, [LAST, BAR] as const);
      if (seen && JSON.stringify(seen) === last) return seen;
      last = JSON.stringify(seen);
      await editor.page.waitForTimeout(500);
    }
    throw new Error("the editor doesn't come to rest: " + last);
  }

  for (const width of WIDTHS) {
    for (const [name, stick, many] of [["a short screen", { to: "bottom" }, 0], ["a screen longer than the device", { to: "bottom" }, 40], ["it appears after the first part", { to: "bottom_after_first" }, 0],
      ["on the page it hides at the end, here it can be picked", { to: "bottom", hide: "scrolls_end" }, 0]] as const) {
      it(`${name}, ${width}: at the lower edge, as wide as the section, not over the last words`, async () => {
        const seen = await rest(await show(stick, width, many));
        console.log("B5 bar", name, width, JSON.stringify(seen));
        expect(seen).toMatchObject(stands);
        // 844 and 900 are the visitor's screens of the example cards; this sample's frame can be higher than that.
        if (!many) {
          // fc4cd3ce6 also fills the bezel, measured in unscaled page pixels.
          const pane = await editor.page.locator("#lg-studio-canvas-frame").evaluate((frame: any) => {
            const parent = frame.parentElement, style = frame.ownerDocument.defaultView.getComputedStyle(parent);
            const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const scale = available > 0 ? Math.min(1, available / frame.offsetWidth) : 1;
            return Math.ceil(frame.closest("[data-studio-canvas]").parentElement.clientHeight / scale);
          });
          // 2ae7a22e5 keeps 9 px free over the page, so the outline of a part right under the page's stuck header stands whole.
          const above = await editor.page.locator("#lg-studio-canvas-frame").evaluate((frame: any) => parseFloat(frame.contentWindow.getComputedStyle(frame.contentDocument.body).paddingTop));
          expect([0, 9], "room over the page").toContain(above);
          expect(Math.abs(seen.screen - above - Math.max(width === 390 ? 844 : 900, pane, seen.end - above))).toBeLessThanOrEqual(2);
        }
      }, 240_000);
    }
    it(`laying the canvas out again keeps it there, with one style sheet, ${width}`, async () => {
      const frame = await show({ to: "bottom" }, width);
      await rest(frame);
      await editor.page.evaluate(() => { const w = globalThis as any; w.dispatchEvent(new w.Event("resize")); });
      const again = await rest(frame);
      expect(again).toMatchObject(stands);
      expect(await frame.evaluate(() => (globalThis as any).document.querySelectorAll("#lg-l3-stick").length)).toBe(1);
    }, 240_000);
  }
  it("a screen without a bar gets nothing from it", async () => {
    const frame = await show({ to: "top" }, 390);
    await rest(frame);
    expect(await frame.evaluate(() => (globalThis as any).document.querySelectorAll("#lg-l3-stick,[data-lg-stick-fixed]").length)).toBe(0);
  }, 240_000);
});
