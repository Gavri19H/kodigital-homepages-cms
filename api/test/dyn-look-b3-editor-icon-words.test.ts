// S0, 24 December, "the editor draws otherwise than the page", point 8: an icon list keeps an older plain text beside its items. The
// visitor sees the items; the drawing behind "Jump to screen" and "Open in a new tab" showed the older text. Expected: in every
// place the words the visitor reads, and never the older ones.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, text, WIDTHS, type Both } from "./helpers/dyn-look-editor-page";

const item = (emoji: string, title: string, line: string) => ({ icon: { kind: "emoji", emoji }, title, line });
const LIST = text("q_list", "Older words one\nOlder words two", { dyn: { icon_list: { items: [item("🚶", "First benefit", "A line about it"), item("🌙", "Second benefit", "Another line")] } } });
const read = (id: string) => {
  const e = (globalThis as any).document.querySelector(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`);
  return e?.getClientRects().length ? (e.innerText as string).split("\n").map(s => s.trim()).filter(Boolean) : null;
};
const words = (lines: string[]) => lines.join(" ");

describe("the words of an icon list", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); await both.show([LIST, next()]); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const width of WIDTHS) {
    it(`the page shows the items, ${width}`, async () => {
      const page = words(await both.measure("page", width, read, "q_list"));
      for (const w of ["First benefit", "A line about it", "Second benefit", "Another line"]) expect(page).toContain(w);
      expect(page).not.toContain("Older words");
    }, 120_000);
    for (const where of ["canvas", "preview", "other screen"] as const) it(`${where}, ${width}: the words the visitor reads`, async () => {
      const page = await both.measure("page", width, read, "q_list"), editor = await both.measure(where, width, read, "q_list");
      console.log("B3 words", where, width, JSON.stringify({ page, editor }));
      expect(words(editor)).toBe(words(page));
    }, 120_000);
  }
});
