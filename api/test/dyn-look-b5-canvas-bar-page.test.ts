// B5, S0's records 3343 (3) and 3345: a bar stuck to the bottom looks in the editor and in Preview as on the visitor's page: its
// height, its colours, the fade above it, its place. Expected values: the page of the same stored section, nothing typed here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { holds, next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const stick = { stick: { to: "bottom" } }, words = text("q_words", "Words on the screen");
const CASES: Record<string, { parts: Obj[]; bar: string; fade: boolean }> = {
  "a Group with a text": { parts: [words, next(), holds("Stack", "q_bar", [text("q_in", "Words in the bar")], { dyn: stick })], bar: "q_bar", fade: false },
  "a Group with Continue": { parts: [words, holds("Stack", "q_bar", [next()], { dyn: stick })], bar: "q_bar", fade: false },
  "Continue itself, with the fade": { parts: [words, next("q_next", { ...stick, button_look: { fade: true } })], bar: "", fade: true },
  "Continue itself, without the fade": { parts: [words, next("q_next", stick)], bar: "", fade: false },
};
const LOOK = ["background-color", "background-image", "box-shadow", "border-top-width", "border-top-color", "padding-top", "padding-bottom", "opacity", "position"];
const read = ([id, look]: readonly [string, readonly string[]]) => {
  const w = globalThis as any, d = w.document, round = Math.round;
  const bar = [...d.querySelectorAll(id ? `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]` : "[data-lg-continue]")].find((el: any) => el.getClientRects().length) as any;
  const section = bar?.closest("[data-lg-section]") ?? bar?.closest(".lg-preview");
  if (!section) return null;
  const r = bar.getBoundingClientRect(), s = section.getBoundingClientRect(), css = w.getComputedStyle(bar), before = w.getComputedStyle(section, "::before");
  const fade = before.content !== "none" && before.content !== "normal" && before.backgroundImage !== "none";
  return {
    px: { height: round(r.height), below: round(w.innerHeight - r.bottom), left: round(r.left - s.left), right: round(s.right - r.right), fade: fade ? round(parseFloat(before.height)) : 0 },
    look: { ...Object.fromEntries(look.map(p => [p, css.getPropertyValue(p)])), fade: fade ? before.backgroundImage : "none" } as Record<string, string>,
  };
};

describe("a bar stuck to the bottom, beside the visitor's page", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const [name, { parts, bar, fade }] of Object.entries(CASES)) for (const width of WIDTHS) for (const where of ["canvas", "preview"] as const) {
    it(`${name}, ${where}, ${width}`, async () => {
      await both.show(parts);
      const arg = [bar, LOOK] as const, page = await both.measure("page", width, read, arg);
      // The canvas in the width the editor gives it: the bar is measured against its own section, and the words fit on one line.
      const editor = await both.measure(where, width, read, arg, where === "canvas");
      console.log("B5 bar page", name, where, width, JSON.stringify({ page, editor }));
      expect(page.look.position, "the bar is stuck on the page, or this case says nothing").toBe("fixed");
      expect(page.px.fade > 0, "the page draws the fade").toBe(fade);
      for (const [what, px] of Object.entries(page.px)) expect.soft(Math.abs(editor.px[what as keyof typeof page.px] - px), `${what}: page ${px}, ${where} ${editor.px[what as keyof typeof page.px]}`).toBeLessThanOrEqual(2);
      expect.soft(editor.look).toEqual(page.look);
    }, 120_000);
  }
});
