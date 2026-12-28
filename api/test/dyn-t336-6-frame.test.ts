// T336.4: a colour picked for the page frame (Background, Free text, Redirect) is the one the visitor sees.
import { describe, it } from "vitest";
import { control, go, openFolds, press, put } from "./helpers/dyn-t127-page";
import { RD, badSave, colourWalk, open, redirect, type Thing, type Walk } from "./helpers/dyn-t336-frame";
const T = { timeout: 280_000 }, WORDS = "Oak words here";
const run = async (k: Walk, prepare?: Parameters<typeof open>[0], first?: (w: Awaited<ReturnType<typeof open>>) => Promise<void>) => { const w = await open(prepare); try { await first?.(w); await colourWalk(w, k); } finally { await w.close(); } };
describe("T336 frame", () => {
  it("Background: Colour", T, () => run({ screen: "Background", name: "Colour", place: "Layout Background", control: /^Colour$/, thing: { kind: "ground", words: "Continue" } }));
  it("Free text: Colour", T, () => run({ screen: "Free text", name: "Colour", place: "Layout Free text", control: /colour/i, thing: { kind: "words", words: WORDS }, before: w => openFolds(w.page) }, undefined, async w => {
    const { save } = await import("./helpers/dyn-t127-page"); await go(w, "Layout Free text"); await press(w, await control(w.page, /add text/i, /button/)); await w.page.waitForTimeout(400); await openFolds(w.page); await put(w, await control(w.page, /text|words/i, /text/), WORDS); await w.page.waitForTimeout(300); await save(w);
  }));
  const RED: [string, RegExp, Thing][] = [["Background", /^Background$/, { kind: "box", words: RD.headline }], ["Border", /^Border$/, { kind: "box", border: true, words: RD.headline }], ["Badge text", /^Badge text$/, { kind: "words", words: RD.badge_text }], ["Badge fill", /^Badge fill$/, { kind: "box", words: RD.badge_text }],
    ["Headline", /^Headline$/, { kind: "words", words: RD.headline }], ["Text", /^Text$/, { kind: "words", words: RD.message }], ["Animation colour", /^Colour$/, { kind: "art", words: RD.headline }], ["Animation track", /^Track$/, { kind: "art", words: RD.headline }]];
  for (const [name, re, thing] of RED) it(`Redirect: ${name}`, T, () => run({ screen: "Redirect", name, place: "Layout Redirect", control: re, thing }, redirect));
  for (const [as, words] of [["500", "Not saved. Try again."], ["lost", "Save not confirmed. Try again."]] as const) it(`Background: Save answered ${as}`, T, async () => { const w = await open(); try { await badSave(w, "Layout Background", /^Colour$/, "Accent", as, words); } finally { await w.close(); } });
});
