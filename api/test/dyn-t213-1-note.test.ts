import { afterAll, beforeAll, describe, it } from "vitest";
import { valueButtons } from "./helpers/dyn-value-button";
import { foldOf, frame, press, reload, stageAt, typeOver, visible, type Page, type Stage } from "./helpers/dyn-t181-page";
import { check, design, focusMore, inspect, limit, more, panel, pre, question, trial, unfold } from "./helpers/dyn-t213-page";

// innerText includes all unpicked options of a closed select. Start at
// the actual last setting and read only what follows on screen.
const afterPick = (p: Page) => pre(p).evaluate((box: any) => {
  const walk = box.ownerDocument.createTreeWalker(box.closest("details"), 4), result: string[] = [];
  while (walk.nextNode()) {
    const n = walk.currentNode, el = n.parentElement;
    if (!(box.compareDocumentPosition(n) & 4) || el.closest("select,style,script") || !el.checkVisibility()) continue;
    if (n.data.trim()) result.push(n.data.trim());
  }
  return result;
});

// S0 14:54Z. The existing names and choices are frozen, including the
// overlapping format lists. Compare the visible control at each width.
const todayOptions = [
  ["As answered", "Number", "Date", "Words"],
  ["Don’t round", "Whole", "1 decimal", "2 decimals"],
  ["None", "From the question", "In the visitor’s unit"],
  ["As answered", "Lower case", "Capitalised", "CAPITALS"],
  ["As is", "Whole number", "1 decimal", "2 decimals", "Two digits (07)", "Percent (0.15 → 15%)", "12,345", "Short (500K)",
    "kg shown in lbs", "lbs shown in kg", "cm shown in inches", "cm shown in ft + in", "In the visitor's unit", "March 1",
    "Mar 1", "March 1, 2027", "Mar 01, 2027", "Monday", "March", "2027", "$12.34", "$12", "07:04", "1:02:03", "7 min",
    "As words", "Yes / No", "A, B and C", "A and B and C", "lower case", "Capitalised", "CAPITALS", "Country name (IL → Israel)"],
];
async function formats(p: Page, when: string) {
  const settings = visible(more(p), "[data-l1-span]");
  const names = await visible(settings, ".form-label,summary").evaluateAll((list: any[]) => list.map(x => x.innerText.trim()));
  check(when + " settings", names, ["Show it as", "Round to", "Unit", "Letters", "If there is no answer, show", "More formats"]);
  const expand = visible(settings, "summary").first();
  if (!await expand.count()) return;
  await press(p, expand);
  await frame(p);
  const options = await visible(settings, "select, [role=group]").evaluateAll((list: any[]) => list.map(x =>
    [...(x.options || x.querySelectorAll("button"))].filter((o: any) => x.options || o.checkVisibility()).map((o: any) => o.textContent.trim())));
  check(when + " choices", options.filter(a => a.length), todayOptions);
  await inspect(p, "note-formats-" + when);
  await press(p, expand);
}
async function read(p: Page, held: boolean, when: string) {
  await unfold(p);
  const body = more(p);
  await focusMore(p);
  await inspect(p, "note-" + when);
  const words = await afterPick(p);
  const plus = await body.getByText(/^\+\s*Variable$/).filter({ visible: true }).allInnerTexts();
  check(when + " + Variable in " + JSON.stringify(words), plus.length, held ? 1 : 0);
  check(when + " sentence", (await body.innerText()).match(/\bquote\b|variable names/ig) ?? [], []);
  if (held) {
    const chip = await visible(panel(p), '[data-insp-control$="/question-label"] [data-l1-box-chips]').allInnerTexts();
    check(when + " label " + JSON.stringify(chip), chip.some(s => /Suits you\s*Today/.test(s)), true);
    const tail = words.slice(words.findIndex(x => /^\+\s*Variable$/.test(x)) + 1);
    check(when + " immediately to Today's settings " + JSON.stringify(tail),
      /^(?:Today|ready:today)$/i.test(tail[0] ?? "") && tail[1] === "Show it as" && tail.at(-1) === "More formats", true);
    check(when + " heading immediately after Pre-picked answer", words[0], "+ Variable");
    await formats(p, when);
  } else {
    const bottom = await pre(p).evaluate((e: any) => e.getBoundingClientRect().bottom);
    const after = await foldOf(p, "After").evaluate((el: any) => el.parentElement.getBoundingClientRect().top);
    const gap = after - bottom;
    check(when + " Pre-picked answer to After " + gap + "px", gap >= -0.99 && gap <= 16, true);
    check(when + " after Pre-picked answer", words, []);
  }
  const label = panel(p).locator('[data-insp-control$="/question-label"]');
  await valueButtons(label);
  const buttons = await visible(label, "button").evaluateAll((l: any[]) => l.map(e => e.innerText.trim()));
  check(when + " Question label buttons " + JSON.stringify(buttons), buttons.includes("Format"), true);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  let s: Stage;
  beforeAll(async () => { s = await stageAt(width); }, limit);
  afterAll(async () => { await s?.close(); });
  for (const mode of ["ALONE", "LINKED"] as const)
    it("T213.1 row 1 " + mode + " ends at Pre-picked answer", () => trial(s, width, mode, p => read(p, false, mode)), limit);
  it("T213.1 row 2 HELD, reload, replace Today", () => trial(s, width, "HELD", async p => {
    await read(p, true, "Today");
    await reload(p);
    await read(p, true, "reloaded");
    await typeOver(p, question(p), "Plain words");
    await p.keyboard.press("Tab");
    await frame(p);
    await unfold(p);
    check("Question label", await question(p).evaluate((e: any) => e.value ?? e.innerText), "Plain words");
    await focusMore(p);
    check("after replacement", await afterPick(p), []);
    await inspect(p, "note-plain");
  }), limit);
  design(() => s, width, "panel-more");
  design(() => s, width, "panel-variable");
});
