// T327, the design of a lead offer's What it sends: at rest and with 'Changed in another window…' standing; each rule is broken once per width.
import type { Page } from "playwright";
import { afterEach, describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { drawn, heard, inWorld, look, PRESS } from "./helpers/dyn-t253";
import { storeCity, T, trial, WIDTHS, type Book } from "./helpers/dyn-t327-offers";

process.env.DESIGN_PICS ??= process.env.D2_PICS;
const ROOT = "[data-builder]", REGION = { root: ROOT, tables: true, panelSpacing: true, fits: true };
/** Not known to the shared judge: Save in the head, in sight; both buttons there; no wide page. */
const own = (p: Page) => p.evaluate(`(() => { const out = [], seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, save = [...document.querySelectorAll("[data-insp-host-save]")].find(seen);
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (scrollY === 0 && save.getBoundingClientRect().top > innerHeight) out.push({ rule: "Clear", says: "Save must be searched" });
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push({ rule: "Phone and computer", says: "the page scrolls sideways" });
  const tabs = [...document.querySelectorAll("[data-insp-tab-btn]")].filter(seen).map(e => e.getBoundingClientRect()), n = k => new Set(tabs.map(r => Math.round(r[k]))).size;
  if (n("top") > 1) out.push({ rule: "Side panel", says: "the tabs stand in " + n("top") + " rows" });
  if (n("height") > 1) out.push({ rule: "Side panel", says: "the tabs have " + n("height") + " heights" });
  return out; })()`) as Promise<Finding[]>;
// What the START version (44786ac7a) already shows at rest, taken from its lines: printed as OLD, never red. Everything else is red.
const OLD_BOTH = [
  "One place: name stands there 2 times",
  "One place: advanced stands there 2 times",
  "Words: a paragraph of 15 words: The JSON key. The tree position decides the full path — no d",
  "Words: a paragraph of 32 words: A visitor's answer fills this field. WHICH question fills it",
  "Words: a paragraph of 27 words: No question maps this field yet — nothing will be sent for i",
  "Words: label of 6 words: Free text (no fixed answer list)",
  "Words: a paragraph of 30 words: Free text: the value-map table and valid-values chips are of",
  "Words: a paragraph of 25 words: Text that is too long or does not match the pattern is INVAL",
  "Words: a paragraph of 33 words: Stored as the transform pipeline (formatCurrency / toNumber ",
  "Words: a paragraph of 13 words: Sent to the provider as: (exactly these JSON bytes — quotes ",
  "Words: label of 6 words: When it has no value, send",
  "Words: label of 6 words: When it is not valid, send",
  "Words: label of 5 words: Send this field only when",
  "Words: a paragraph of 26 words: Need OR (either / or)? Create a second field with its own co",
  "Words: a paragraph of 19 words: No question maps this field yet — map it in the Section's Of",
  "Words: label of 11 words: Blocking error codes (Save and Test stay blocked while any exists)",
  "Words: label of 5 words: Example of what is sent",
  "Words: label of 12 words: Show the whole list as it will be sent, chosen field highlighted",
  "Look: head in 11 px instead of 9.5: Version in use",
  "Look: head in 11 px instead of 9.5: Add",
  "Look: button in 13 px instead of 11.5: + Field",
  "Look: corner 8px instead of 7: + Field",
  "Look: button in 13 px instead of 11.5: + Group",
  "Look: corner 8px instead of 7: + Group",
  "Look: button in 13 px instead of 11.5: + List",
  "Look: corner 8px instead of 7: + List",
  "Look: head in 11 px instead of 9.5: Find a field",
  "Look: box inside 5px x 8px instead of 6 x 8: Search payload fields",
  "Look: corner 8px instead of 7: Search payload fields",
  "Look: head in 11 px instead of 9.5: Fields",
  "Look: ground in #f9fafb: div",
  "Look: font ui-monospace: Aa",
  "Look: button in 13 px instead of 11.5: zip",
  "Look: corner 8px instead of 7: zip",
  "Look: font ui-monospace: zip",
  "Look: words in #166534: mapped",
  "Look: ground in #f0fdf4: mapped",
  "Look: line in #86efac: mapped",
  "Look: words in #854d0e: note",
  "Look: ground in #fffbeb: note",
  "Look: line in #fde68a: note",
  "Look: corner 8px instead of 7: ⧉",
  "Look: corner 8px instead of 7: ↑",
  "Look: corner 8px instead of 7: ↓",
  "Look: corner 8px instead of 7: ✕",
  "Look: button in 13 px instead of 11.5: city",
  "Look: corner 8px instead of 7: city",
  "Look: font ui-monospace: city",
  "Look: head in 11 px instead of 9.5: Name",
  "Look: box in 13 px instead of 11.5: Field name",
  "Look: box inside 5px x 8px instead of 6 x 8: Field name",
  "Look: corner 8px instead of 7: Field name",
  "Look: box inside 5px x 8px instead of 6 x 8: Field label",
  "Look: corner 8px instead of 7: Field label",
  "Look: box in 13 px instead of 11.5: Field type",
  "Look: box inside 5px x 8px instead of 6 x 8: Field type",
  "Look: corner 8px instead of 7: Field type",
  "Look: head in 11 px instead of 9.5: Value from",
  "Look: box in 13 px instead of 11.5: Field value source",
  "Look: box inside 5px x 8px instead of 6 x 8: Field value source",
  "Look: corner 8px instead of 7: Field value source",
  "Look: words in #92400e: No question maps this field yet — nothin",
  "Look: ground in #fef3c7: No question maps this field yet — nothin",
  "Look: corner 8px instead of 5: Free text max length",
  "Look: box in 13 px instead of 11.5: Free text pattern preset",
  "Look: box inside 5px x 8px instead of 6 x 8: Free text pattern preset",
  "Look: corner 8px instead of 7: Free text pattern preset",
  "Look: box inside 5px x 8px instead of 6 x 8: Output format",
  "Look: corner 8px instead of 7: Output format",
  "Look: box in 13 px instead of 11.5: Sample input value",
  "Look: box inside 5px x 8px instead of 6 x 8: Sample input value",
  "Look: corner 8px instead of 7: Sample input value",
  "Look: font ui-monospace: 170000 → \"170000\"",
  "Look: ground in #f9fafb: 170000 → \"170000\"",
  "Look: font ui-monospace: \"170000\"",
  "Look: ground in #f9fafb: \"170000\"",
  "Look: box in 13 px instead of 11.5: Default mode",
  "Look: box inside 5px x 8px instead of 6 x 8: Default mode",
  "Look: corner 8px instead of 7: Default mode",
  "Look: box in 13 px instead of 11.5: Fallback mode",
  "Look: box inside 5px x 8px instead of 6 x 8: Fallback mode",
  "Look: corner 8px instead of 7: Fallback mode",
  "Look: button in 13 px instead of 11.5: + Add condition",
  "Look: corner 8px instead of 7: + Add condition",
  "Look: head in 11 px instead of 9.5: Notes",
  "Look: box inside 5px x 8px instead of 6 x 8: Field notes",
  "Look: corner 8px instead of 7: Field notes",
  "Look: label in 13 px instead of 10.5 or 11.5: Raw field data",
  "Look: button in 13 px instead of 11.5: Duplicate",
  "Look: corner 8px instead of 7: Duplicate",
  "Look: button in 13 px instead of 11.5: Move up",
  "Look: corner 8px instead of 7: Move up",
  "Look: button in 13 px instead of 11.5: Move down",
  "Look: corner 8px instead of 7: Move down",
  "Look: words in #a3302a: Delete field",
  "Look: button in 13 px instead of 11.5: Delete field",
  "Look: corner 8px instead of 7: Delete field",
  "Look: head in 11 px instead of 9.5: Checks",
  "Look: font monospace: answer_not_mapped",
  "Look: button in 13 px instead of 11.5: Jump",
  "Look: corner 8px instead of 7: Jump",
  "Look: label in 13 px instead of 10.5 or 11.5: Blocking error codes (Save and Test stay",
  "Look: head in 11 px instead of 9.5: Example of what is sent",
  "Look: font monospace: { \"zip\": \"text\", \"city\": \"text\" }",
  "Look: ground in #f3f4f6: { \"zip\": \"text\", \"city\": \"text\" }",
  "Look: head in 11 px instead of 9.5: Show the whole list as it will be sent, ",
  "Look: head in 11 px instead of 9.5: Last test",
  "Look: button in 13 px instead of 11.5: Open Test tab",
  "Look: corner 8px instead of 7: Open Test tab",
  "Look: head in 11 px instead of 9.5: Save",
];
const OLD: Record<number, readonly string[]> = { 1280: [...OLD_BOTH, ...[
  "Minimal: ends 1254 px under the window",
]], 390: [...OLD_BOTH, ...[
  "Words: a hint on 2 lines: Only Sections whose activity + vertical match this Offer can",
  "Phone and computer: buttons in several rows: Duplicate, Move up, Move down, Delete field",
  "Phone and computer: buttons in several rows: Save a new version, Copy as code, Open the Test tab",
  "Phone and computer: cut off: zip",
  "Minimal: ends 2118 px under the window",
]] };
const name = (f: Finding) => `${f.rule}: ${f.says}`.replace(/\s+/g, " ");
/** "ends N px under the window" counts from where the page is scrolled to: the same old finding as long as N is no more than at rest on the start version. */
const px = (s: string) => Number(/^Minimal: ends (\d+) px under the window$/.exec(s)?.[1] ?? NaN);
const isOld = (f: Finding, width: number) => OLD[width]!.some(o => o === name(f) || px(name(f)) <= px(o));
function sift(b: Book, what: string, width: number, found: Finding[], near: Finding[] = []) {
  for (const f of found) if (isOld(f, width)) b.old(name(f));
  const fresh = found.filter(f => !isOld(f, width));
  for (const f of fresh) b.that(what, "nothing new", name(f) + (near.length ? ` (before the sentence: ${near.filter(o => o.rule === f.rule).map(o => o.says).join("; ") || "nothing of this rule"})` : ""), false);
  if (!fresh.length) b.that(what, "nothing new", "nothing new", true);
}
const read = async (p: Page) => [...await own(p), ...twice(await labels(p, ROOT)), ...await judge(p, REGION)];
const add = (html: string) => `document.querySelector("${ROOT}").insertAdjacentHTML("beforeend", ${JSON.stringify(`<div id="t327plant">${html}</div>`)})`;
const SAVE = `document.querySelectorAll("[data-insp-host-save]")`;
const PLANT: [string, string][] = [
  ["Layout", `${SAVE}.forEach(e => { e.style.display = "none"; })`],
  ["Minimal", add('<div style="height:1800px">.</div>')],
  ["Side panel", `[...document.querySelectorAll("[data-insp-tab-btn]")].filter(e => e.checkVisibility())[1].style.cssText = "height:77px;margin-top:9px"`],
  ["One place", add("<label>Planted twice</label><label>Planted twice</label>")],
  ["Words", add("<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>")],
  ["Controls", add('<input type="file">')],
  ["Look", `${SAVE}.forEach(e => { e.style.background = "#ff69b4"; e.style.fontSize = "17px"; })`],
  ["Clear", `scrollTo(0, 0); ${SAVE}.forEach(e => { e.style.position = "relative"; e.style.top = "3000px"; })`],
  ["Phone and computer", add('<div style="width:2000px">wide</div>')],
];
const UNDO = `document.getElementById("t327plant")?.remove(); document.querySelectorAll("[data-insp-tab-btn]").forEach(e => e.removeAttribute("style")); ${SAVE}.forEach(e => e.removeAttribute("style"))`;

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it(`Design lead-offer-sends ${width}`, () => trial("Design lead-offer-sends", width, b => inWorld(width, async (_w, h) => {
    const found = await read(h.p); sift(b, "at rest: the rules", width, found);
    await picture(h.p, "lead-offer-sends");
  })), T);
  it(`Design lead-offer-sends-changed ${width}`, () => trial("Design lead-offer-sends-changed", width, b => inWorld(width, async (w, h) => {
    await h.type("Here"); await storeCity(w, width); const before = (await look(h.p)).said, old = await read(h.p); await h.press(PRESS.b);
    const l = await look(h.p), words = [...heard(l, "b", before), ...await drawn(h.p, l, "b", width)]; b.that("the sentence", "once, red, at its button", words, !words.length);
    await picture(h.p, "lead-offer-sends-changed");
    const found = (await read(h.p)).filter(f => !old.some(o => o.rule === f.rule && o.says === f.says)); sift(b, "the sentence brings no new fault", width, found, old);
  })), T);
  it(`Design lead-offer-sends-planted ${width}`, () => trial("Design lead-offer-sends-planted", width, b => inWorld(width, async (_w, h) => {
    for (const [rule, put] of PLANT) {
      const old = (await read(h.p)).map(f => f.says); await h.p.evaluate(put); const red = (await read(h.p)).find(f => f.rule === rule && !old.includes(f.says)); await h.p.evaluate(UNDO);
      if (red) noteBreak(rule, `lead-offer-sends ${width}`, red.says); b.that(`planted against '${rule}'`, "heard", red?.says ?? "not heard", !!red);
    }
    const seen = await h.p.evaluate(`(() => { const on = e => e.checkVisibility(), five = ["Screens", "Look", "Logic", "Data", "Launch"]; return { tabs: [...document.querySelectorAll("[data-insp-tab-btn]")].filter(on).map(e => e.getAttribute("data-insp-tab-btn")).join(", "),
      five: [...document.querySelectorAll("[data-insp-tab-btn], [role=tab]")].filter(e => on(e) && five.includes(e.innerText.trim())).length, canvas: [...document.querySelectorAll("canvas, iframe, [data-canvas], [class*=canvas]")].filter(on).length }; })()`) as { tabs: string; five: number; canvas: number };
    b.that("no funnel editor and no canvas here", "0 and 0", seen, !seen.five && !seen.canvas);
    b.notHere(`Funnel editor: an offer's page, its tabs are ${seen.tabs}`); b.notHere("Canvas: What it sends shows no canvas and no part of a page");
  })), T);
});
