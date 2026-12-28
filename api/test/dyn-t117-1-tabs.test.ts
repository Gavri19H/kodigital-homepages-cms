// T117.1 Five tabs and the row below: seven rows at 390 and 1280, expected values from the page of the task only.
import { afterEach, describe, expect, it } from "vitest";
import { fromMenu } from "./helpers/quote-tabs";
import { FIRST, FIVE, PLACES, ROWS, SECOND, all, byEdit, field, openChecks, panel, pick, press, region, say, settle, startWorld, top, type World } from "./helpers/dyn-t117-editor";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 240_000 };

/** First page shows the same board as Pages, as at 5dac4f693 ("the five panel tabs already there"): named in the report, not judged here. */
const same = (label: string, other: string) => label === "First page" && /Pages$/.test(other);
/** The rows as they must stand with this destination open. */
async function stands(page: Page, tab: string, label: string, why: string) {
  await expect.poll(async () => { const t = await top(page).catch((e: Error) => e.message); return typeof t === "string" ? t : JSON.stringify([t.line, t.picked]); }, { message: why, timeout: 8000 }).toBe(JSON.stringify([[tab], label ? [label] : []]));
  const t = await top(page);
  expect(JSON.stringify({ tabs: t.tabs, lines: t.lines, row: t.row, rowLines: t.rowLines, other: t.other }), why).toBe(JSON.stringify({ tabs: FIVE, lines: 1, row: ROWS[tab], rowLines: label ? 1 : 0, other: [] }));
  if (tab !== "Screens" && label) expect(t.round, why + ": round labels").toBe(true);
}
const shownFunnel = async (page: Page) => JSON.stringify((await page.evaluate("T117.chosen()") as string[]).filter(t => /First way|Second way/.test(t)));

for (const width of [390, 1280]) describe(`T117.1 at ${width}`, () => {
  it(`T117.1 row 1 ${width} the plain address: five tabs, the line under Screens, the five labels, each opens its panel`, T, async () => {
    w = await startWorld(width); await byEdit(w);
    expect(new URL(w.page.url()).pathname).toBe(new URL(w.edit).pathname);
    await stands(w.page, "Screens", "Funnel", "as it opens");
    const seen = new Map<string, string>();
    for (const label of ROWS.Screens!) {
      await press(w.page, label, "[data-t117=row]"); await settle(w.page);
      await stands(w.page, "Screens", label, "after pressing " + label); const words = await panel(w.page);
      expect([...seen].filter(([l, x]) => x === words && !same(label, l)).map(([l]) => l), `${label} shows its own panel`).toEqual([]); seen.set(label, words);
      if (label === "Name") expect(await (await field(w.page, "Name")).inputValue()).toBe("Member cover");
    }
  });

  it(`T117.1 row 2 ${width} each tab, a later label, the same tab again: one line follows, the first label is open again`, T, async () => {
    w = await startWorld(width); await byEdit(w);
    const seen = new Map<string, string>();
    for (const tab of FIVE) {
      const labels = ROWS[tab]!, first = labels[0] ?? "";
      await pick(w.page, tab); const words = await panel(w.page); await stands(w.page, tab, first, tab + " picked");
      for (const label of labels.length ? labels : [""]) {
        if (label !== first) await pick(w.page, tab, label); const now = label === first ? words : await panel(w.page);
        await stands(w.page, tab, label, `${tab}, ${label}`);
        expect([...seen].filter(([l, x]) => x === now && !same(label, l)).map(([l]) => l), `${tab} ${label} opens its own panel`).toEqual([]); seen.set(tab + " " + label, now);
        const place = PLACES.find(p => p.tab === tab && p.label === label);
        if (place) expect(now, `${tab} ${label}`).toMatch(place.shows);
      }
      await press(w.page, tab, "[data-t117=tabs]"); await settle(w.page);
      await stands(w.page, tab, first, tab + " picked again");
    }
  });

  it(`T117.1 row 3 ${width} each old bookmark opens its destination under the right tab`, T, async () => {
    w = await startWorld(width);
    const wrong: string[] = [], seen = new Map<string, string>();
    for (const p of PLACES) {
      const page = await w.fresh("#tab=" + p.old), words = await all(page);
      say(`row 3 ${width} ${p.old}`, words.slice(0, 500));
      await stands(page, p.tab, p.label, "#tab=" + p.old).catch((e: Error) => wrong.push(e.message.slice(0, 500)));
      if (!p.shows.test(words)) wrong.push(`${p.old} doesn't show ${p.shows}: ${words.slice(0, 300)}`);
      for (const [o, x] of seen) if (x === words) wrong.push(`${p.old} shows the same as ${o}`);
      seen.set(p.old, words); await page.context().close();
    }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  for (const [what, tab, label, src] of [["theme", "Look", "Themes", "theme"], ["template", "Look", "Templates", "template"], ["A/B", "Launch", "A/B", "ab"]] as const)
    it(`T117.1 row 4 and row 5 ${width} the second funnel's ${what} label opens ${label} for that funnel, also after a reload`, T, async () => {
      w = await startWorld(width, { second: true }); await byEdit(w);
      // T133 puts these shortcuts in Funnel options on the named column.
      const column = w.page.locator("[data-funnel-col]").filter({ has: w.page.locator("[data-funnel-name]").filter({ hasText: SECOND }) });
      const id = await column.getAttribute("data-funnel-public-id");
      expect(id, "the second funnel has its own options").toBeTruthy();
      await fromMenu(w.page, id!, src); await settle(w.page);
      say(`row 4 ${width} ${what}`, [await w.page.evaluate("T117.chosen()"), (await all(w.page)).slice(0, 700)]);
      for (const when of ["row 4", "row 5, reloaded"]) {
        await stands(w.page, tab, label, when);
        const f = await shownFunnel(w.page);
        expect(f, when + ": the funnel shown").toContain(SECOND); expect(f, when + ": the funnel shown").not.toContain(FIRST);
        if (when === "row 4") { await w.page.reload(); await settle(w.page); }
      }
    });

  it(`T117.1 row 5 ${width} a reload keeps each of the ten destinations`, T, async () => {
    w = await startWorld(width); await byEdit(w);
    for (const p of PLACES) {
      const before = (await pick(w.page, p.tab, p.label)).join(" | "); await stands(w.page, p.tab, p.label, p.old);
      await w.page.reload(); await settle(w.page); await stands(w.page, p.tab, p.label, p.old + " reloaded");
      await expect.poll(() => all(w.page), { message: p.old + " reloaded shows its own panel", timeout: 15_000 }).toMatch(p.shows); expect(before).toMatch(p.shows);
    }
  });

  it(`T117.1 row 6 ${width} browser Back after Edit and Flow: the Funnels list`, T, async () => {
    w = await startWorld(width); await byEdit(w); await pick(w.page, "Logic", "Flow"); await stands(w.page, "Logic", "Flow", "Flow open");
    await w.page.goBack(); await settle(w.page);
    expect(new URL(w.page.url()).pathname).toBe(new URL(w.list).pathname); expect(await all(w.page)).toContain("Member cover");
  });

  it(`T117.1 row 7 ${width} Checks, step 8, Open step: Activation under Launch`, T, async () => {
    w = await startWorld(width); await byEdit(w);
    const root = await openChecks(w.page);
    await w.page.locator(root).getByText(/^\s*(step )?8\b/i).filter({ visible: true }).first().click(); await settle(w.page); await region(w.page, "checks");
    // Each step may hold an Open step of its own: the one of step 8 is the last that stands there.
    await w.page.locator(root).locator("button, a").filter({ hasText: /^\s*Open step\b/, visible: true }).last().click(); await settle(w.page);
    await stands(w.page, "Launch", "Activation", "after Open step");
  });
});
