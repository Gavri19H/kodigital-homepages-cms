// T238.2: Warnings, one short row each. From the page tasks/T238-tester.md alone, in the real editor at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, hasBrowser } from "./helpers/dyn-t74-shop";
import { pressAndHear, line, settle } from "./helpers/dyn-t238-pieces";
import { CHECK, checks, design, folds, LONG_NAME, only, open, shoot, shutOthers, warnings, withWorld, type Name, type World } from "./helpers/dyn-t238-shop";

const EMAIL = "No email question before it", INK = "rgb(138, 90, 0)", BANG = `14x14 round ${INK} on rgb(251, 241, 220)`;
const LONG = ["No payment keys: " + LONG_NAME, EMAIL, "3 ids not checked"], IDS = ["price_four", "price_guide", "price_calendar"];
/** Opens the section and its More, and waits until the panel has heard the section's own check. */
async function more(w: World, name: Name, width: number, before?: (p: Page) => Promise<unknown>) { let heard = 0;
  const p = await open(w, name, width, async at => { at.on("response", r => { const u = new URL(r.url()); if (CHECK.test(u.pathname) && u.searchParams.get("scope") !== "quotes") heard++; }); await before?.(at); });
  await only(p, ["More"], false); for (let i = 0; i < 100 && !heard; i++) await p.waitForTimeout(50); await p.waitForTimeout(700); await settle(p); return p; }
function judgeRows(width: number, who: string, saw: Awaited<ReturnType<typeof warnings>>, want: string[], ids: string[], link = /^Fix ?›$/): string[] { const miss: string[] = [];
  if (JSON.stringify(saw.rows.map(r => r.words).sort()) !== JSON.stringify([...want].sort())) miss.push(`${who}: the rows are ${JSON.stringify(saw.seen)}`);
  if (saw.rows.length !== want.length) miss.push(`${who}: ${saw.rows.length} rows, not ${want.length}`);
  for (const r of saw.rows) { const at = `${who}, "${r.words.slice(0, 40)}"`;
    // T152 (620424ba3) wraps Check text on phones. Only the long payment warning needs a second line.
    const lines = width === 390 && r.words === LONG[0] ? 2 : 1;
    if (r.lines !== lines || !r.sameLine) miss.push(`${at}: ${r.lines} lines, Fix on the same line: ${r.sameLine}`);
    if (r.bang !== BANG) miss.push(`${at}: the ! is ${r.bang}`);
    if (r.text !== `11.5px 400 ${INK}`) miss.push(`${at}: the words are ${r.text}`);
    if (!link.test(r.link) || r.linkLook !== "11.5px 600 rgb(42, 93, 147)") miss.push(`${at}: ${r.link} is ${r.linkLook}`);
    if (!(r.inside >= 0 && r.inside <= 6)) miss.push(`${at}: ${r.link} ends ${r.inside} px before the right edge, not 0 to 6`);
    if (!["first", "rgb(238, 241, 246)"].includes(r.lineAbove)) miss.push(`${at}: the line above it is ${r.lineAbove}`);
    if (!r.whole && (!r.dots || r.title !== r.words)) miss.push(`${at}: it doesn't fit, … at the end: ${r.dots}, its title: ${r.title}`);
    if (/ids not checked/.test(r.words)) for (const id of ids) if (!r.title.includes(id)) miss.push(`${at}: its title doesn't name ${id}: ${r.title}`); }
  if (new Set(saw.rows.map(r => r.inside)).size > 1) miss.push(`${who}: the links end at different places: ${saw.rows.map(r => r.inside).join(", ")} px before the right edge`);
  return miss; }
const none = (saw: Awaited<ReturnType<typeof warnings>>) => saw.named || saw.rows.length || saw.seen[0] === "More isn't open" ? ["NONE: More stands there without Warnings, but saw " + JSON.stringify(saw.seen)] : [];

afterAll(closeBrowser);
describe.skipIf(!hasBrowser).each([390, 1280])("%ipx", width => {
  it("T238.2 row 1 one short row for each warning [S0:CMS-DESIGN-PASS]", () => withWorld(async w => {
    const miss: string[] = [];
    for (const [name, want, ids] of [["BUY", [EMAIL, "2 ids not checked"], IDS.slice(0, 2)], ["LONGBUY", LONG, IDS], ["BARE", ["No offer yet. Pick one."], []], ["SPARE", ["No active offer in Spare"], []]] as [Name, string[], string[]][]) {
      const p = await more(w, name, width); miss.push(...judgeRows(width, name, await warnings(p), want, ids)); await p.context().close(); }
    const n = await more(w, "BUY", width, at => checks(at, route => route.fulfill({ json: { findings: [] } }))); miss.push(...none(await warnings(n))); await n.context().close();
    const p = await more(w, "BUY", width); await p.locator("#l9-source:visible").selectOption({ label: await p.locator("#l9-source:visible option").evaluateAll((all: any[], name) => all.map(o => o.text).find(t => t.includes(name)) ?? "", LONG_NAME) }); await p.waitForTimeout(500);
    const said = await pressAndHear(p, p.locator("#lg-section-save"), (m, path) => m === "PATCH" && /\/sections\/lgs_\w+$/.test(path), line(p, "Saved.")); if (said) miss.push("BUY with LONG, Save: " + said.slice(0, 200));
    if (JSON.stringify(w.checkout("BUY").props.source) !== JSON.stringify({ offer: w.long })) miss.push("BUY with LONG: stored is " + JSON.stringify(w.checkout("BUY").props.source));
    await only(p, ["More"], false); await p.waitForTimeout(1500); miss.push(...judgeRows(width, "BUY with LONG", await warnings(p), LONG, IDS));
    expect(miss, miss.join("\n")).toEqual([]);
  }), 170_000);
  it("T238.2 row 2 the checks don't answer, then Try again twice [S0:CMS-DESIGN-PASS]", () => withWorld(async w => {
    const miss: string[] = [], state = { good: false }; let asked: string[] = [];
    const p = await more(w, "BUY", width, async at => { asked = await checks(at, async route => { if (!state.good) return route.fulfill({ status: 500, json: {} }); await new Promise(done => setTimeout(done, 1000)); return route.fallback(); }); });
    const lost = await warnings(p); miss.push(...judgeRows(width, "LOST", lost, ["Warnings not loaded"], [], /^Try again$/));
    const again = p.locator("[data-insp-root]:visible").getByText("Try again", { exact: true }).filter({ visible: true });
    if (await again.count() !== 1) miss.push("LOST: Try again stands " + await again.count() + " times");
    else { state.good = true; const before = asked.length; await again.dblclick(); await p.waitForTimeout(2800); await settle(p);
      if (asked.length - before !== 1) miss.push(`LOST: ${asked.length - before} requests went out`);
      const saw = await warnings(p); if (JSON.stringify(saw.rows.map(r => r.words).sort()) !== JSON.stringify([EMAIL, "2 ids not checked"].sort())) miss.push("LOST, after Try again: the rows are " + JSON.stringify(saw.seen)); }
    expect(miss, miss.join("\n")).toEqual([]);
  }));
  for (const [screen, name] of [["checkout-spare", "SPARE"], ["checkout-long", "LONGBUY"], ["checkout-bare", "BARE"], ["checkout-lost", "BUY"]] as [string, Name][])
    it(`Design ${screen} [DESIGN.md]`, () => withWorld(async w => {
      const p = await more(w, name, width, screen === "checkout-lost" ? at => checks(at, route => route.fulfill({ status: 500, json: {} })) : undefined);
      if (screen === "checkout-spare" || screen === "checkout-long") { if (!(await folds(p)).some(one => one.name.startsWith("Payment methods"))) await only(p, ["After"]); await only(p, ["Payment methods"]); await shutOthers(p, ["More", "After", "Payment methods"]); }
      await shoot(p, screen, width);
      const miss = await design(p, screen);
      if (!(await folds(p)).some(one => one.name === "More")) miss.unshift("no fold More to open");
      // T152 wraps the long check. The generic hint check reports its first 60 characters.
      const wrapped = width === 390 && screen === "checkout-long";
      if (wrapped) expect(judgeRows(width, name, await warnings(p), LONG, IDS)).toEqual([]);
      expect(miss, miss.join("\n")).toEqual(wrapped ? [`Words: a hint on 2 lines: ${LONG[0]!.slice(0, 60)}`] : []);
    }));
});
