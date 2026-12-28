// T53.1: two windows of the section editor (Question, Yes / No, Content, 'Answer message') save into the saved
// theme. Every row in both orders; a case's line names the row, the requests with their times, and what was wrong.
import { afterAll, beforeAll, describe } from "vitest";
import { START, close, empty, funnelLook, funnelOwn, openWindow, pick, place, row, rows, save, shows, start, staysFor, themeLook, themeStays, themesPage, type Kit } from "./helpers/dyn-t53-two";
import { openParents, studioControl } from "./helpers/part-style";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SOLID = { style: "Solid" }, OUTLINE = { style: "Outline" }, SQUARE = { corners: "Square" };

// T115 closes Answer message when the part panel is prepared. The shared
// driver still tries the old caption. Handle the actual fold during its
// selection loop, including on a sibling page and the fresh reload check.
async function startSectionWindows() {
  const kit = await start();
  const prepare = async (page: Awaited<ReturnType<Kit["open"]>>) => {
    const summary = page.locator('details[data-insp-group$="/message-after-an-answer"]:not([open]) > summary:visible')
      .filter({ hasText: /^\s*Answer message\b/ });
    await page.addLocatorHandler(summary, async title => { await title.click(); });
  };
  return { ...kit, open: async (...args: Parameters<Kit["open"]>) => {
    const page = await kit.open(...args);
    await prepare(page);
    page.context().on("page", prepare);
    return page;
  } };
}

describe.skipIf(!hasSqlite)("T53.1 the section editor saves the shared theme", () => {
  let kit: Kit;
  beforeAll(async () => { kit = await startSectionWindows(); }, 60_000);
  afterAll(() => kit?.close());
  const { bothKept, firstStays, two, took, requests, stands, refused } = rows("section", () => kit);

  row("T53.1 set-up: the Themes page shows Soft and Rounded", async c => c.is("the Themes page shows", await themesPage(kit, await place(kit)), START));
  row("T53.1-1 A Solid, then B Square", c => bothKept(c, { first: SOLID, second: SQUARE, sameBrowser: true }));
  row("T53.1-1 B Square, then A Solid", c => bothKept(c, { first: SQUARE, second: SOLID, sameBrowser: false, swap: true }));
  row("T53.1-2 A Solid, then B Outline", c => firstStays(c, { first: SOLID, second: OUTLINE, sameBrowser: true }));
  row("T53.1-2 B Outline, then A Solid", c => firstStays(c, { first: OUTLINE, second: SOLID, sameBrowser: false, swap: true }));
  row("T53.1-3 A Solid, then B Outline, a double press on Save for all", c => firstStays(c, { first: SOLID, second: OUTLINE, sameBrowser: true, how: "spot" }));
  row("T53.1-3 B Outline, then A Solid, Save and Save for all again", c => firstStays(c, { first: OUTLINE, second: SOLID, sameBrowser: false, swap: true, how: "again" }));
  row("T53.1-4 B's Square is held until A's Solid is stored", c => bothKept(c, { first: SOLID, second: SQUARE, sameBrowser: true, held: true }));
  row("T53.1-4 A's Solid is held until B's Square is stored", c => bothKept(c, { first: SQUARE, second: SOLID, sameBrowser: false, swap: true, held: true }));
  row("T53.1-5 both Solid, A first", c => bothKept(c, { first: SOLID, second: SOLID, sameBrowser: true }));
  row("T53.1-5 both Solid, B first", c => bothKept(c, { first: SOLID, second: SOLID, sameBrowser: false, swap: true }));
  // Ordered after the build: a new press after the refusal was read stores this window's choice, and only that one.
  row("T53.1-2 again: A Solid and Square, B Outline refused, B presses Save anew", c => firstStays(c, { first: { ...SOLID, ...SQUARE }, second: OUTLINE, sameBrowser: true, again: true }));
  row("T53.1-2 again: B Outline and Square, A Solid refused, A presses Save anew", c => firstStays(c, { first: { ...OUTLINE, ...SQUARE }, second: SOLID, sameBrowser: false, swap: true, again: true }));
  row("T53.1-2 asks once: the refusal asks to save again one time", async c => {
    const { a, b } = await two(c, true);
    await pick(a, SOLID); await pick(b, OUTLINE);
    took(c, a, await save(a));
    const s = await save(b);
    c.ok("no refusal came", s.refused.length > 0, s.fresh);
    c.is(`times 'save again' in ${JSON.stringify(s.refused)}`, (s.refused.join(" ").match(/save again/gi) ?? []).length, 1);
    await close(a, b);
  });
  // Ordered after the review: something else read the theme again between the pick and Save; the pick was made on Soft.
  row("T53.1-2 another press between: B picks Outline, A saves Solid, B uses a look for every button, B saves", async c => {
    const { at, a, b } = await two(c, false), p = b.page;
    await pick(b, OUTLINE); await pick(a, SOLID);
    took(c, a, await save(a));
    await p.locator('[data-outline-qid="b_q"] [data-outline-row]:visible').first().click(); await p.waitForTimeout(400);
    await p.locator('[data-insp-tab-btn="Style"]:visible').first().click(); await p.waitForTimeout(400);
    // T115 keeps Look in the open and folds Whole funnel look under More.
    await studioControl(p.locator('[data-insp-control="part-button/style/look"]')).pick("Outline");
    await p.waitForTimeout(400);
    const box = p.locator('[data-insp-control="part-button/style/look-for-the-whole-funnel"]');
    await openParents(box);
    const use = box.getByRole("button", { name: "Use for whole funnel", exact: true });
    const before = b.sent.length;
    await use.click();
    const question = p.locator("dialog.studio-confirm:visible");
    b.asked.push(await question.locator("b").innerText());
    await question.getByRole("button", { name: "Use", exact: true }).click();
    await p.waitForTimeout(2500);
    c.note(`B was asked ${JSON.stringify(b.asked)}, sent then ${JSON.stringify(b.sent.slice(before).map(s => `${s.method} ${s.path} ${s.status}`))}`);
    c.ok("set-up: B wasn't asked about every button", b.asked.some(q => /look for every button/.test(q)), b.asked);
    const own = await funnelOwn(kit, at);
    c.note(`the funnel holds ${JSON.stringify(own)}`);
    c.ok("set-up: the press stored nothing for the funnel", Object.keys(own).length > 0, own);
    // Selecting another part closed the message's settings; the pick must still be waiting for Save.
    c.is("set-up: the store before B's Save", await themeLook(kit, at), { ...START, ...SOLID });
    const s = await save(b);
    c.note(`B says ${JSON.stringify(s.fresh)}`);
    c.ok("B doesn't say that somebody else changed it", s.refused.length > 0);
    c.is("the saved theme holds", await themeLook(kit, at), { ...START, ...SOLID });
    c.is("the funnel's own message settings", await funnelLook(kit, at), {});
    c.is("what the button's press stored", await funnelOwn(kit, at), own);
    await close(a, b);
  });
  row("T53.1-2 given back: the funnel's own Solid over Outline, A presses 'Follow the theme', B saves Soft", async c => {
    const at = await place(kit, undefined, { style: "outline", own: { style: "solid", corner: "rounded" } });
    const a = await openWindow(kit, at, "section", "A"), b = await openWindow(kit, at, "section", "B");
    c.is("set-up: both show the funnel's Solid", [await shows(a), await shows(b)], [{ ...START, ...SOLID }, { ...START, ...SOLID }]);
    await a.page.locator("button:visible").filter({ hasText: /^\s*Follow the theme\s*$/ }).first().click(); await a.page.waitForTimeout(2000);
    c.is("set-up: the funnel has nothing of its own now", await funnelLook(kit, at), {});
    await pick(b, { style: "Soft" });
    const s = await save(b), theme = await themeLook(kit, at), own = await funnelLook(kit, at);
    c.note(`B says ${JSON.stringify(s.fresh)}, theme ${JSON.stringify(theme)}, own ${JSON.stringify(own)}, B sent ${JSON.stringify(b.sent.map(r => `${r.method} ${r.path.split("/")[1]} ${r.status}`))}`);
    c.ok("no refusal came", s.refused.length > 0, s.fresh);
    c.ok("'Saved.' stands there, but Soft isn't stored", !s.saved);
    c.is("the saved theme holds", theme, { ...START, ...OUTLINE });
    c.is("the funnel's own message settings", own, {});
    await close(a, b);
  });
  // Ordered after the build: a setting emptied in one window, another one changed in the other.
  for (const emptyFirst of [true, false]) row(`T53.1-1 cleared: ${emptyFirst ? "A empties Stays for, then B Square" : "B Square, then A empties Stays for"}`, async c => {
    const { at, a, b } = await two(c, emptyFirst, 5);
    c.is("set-up: Stays for", [await staysFor(a), await staysFor(b)], ["5", "5"]);
    await empty(a); await pick(b, SQUARE);
    for (const w of emptyFirst ? [a, b] : [b, a]) took(c, w, await save(w));
    requests(c, at, a, b);
    c.is("Stays for on the saved theme", await themeStays(kit, at), null);
    const w = await openWindow(kit, at, "section", "afresh");
    c.is("Stays for after a reload", await staysFor(w), "");
    await close(w);
    await stands(c, at, { ...START, ...SQUARE });
    await close(a, b);
  });
});
