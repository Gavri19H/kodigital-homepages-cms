// T290.1: an auction's Offer rules, what stands above the list: short names, each 3 above what it names, the next 9 lower (S0:OFFER-RULES-TOP).
// Written from the page of the order alone, before any product code was read. Every test stands alone in a world of its own.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { WINDOW, inRow, inWindow, nameBox, picture, row, settle, until, withEvidence, world, type Here } from "./helpers/dyn-t249";
import { rest, tell } from "./helpers/dyn-t257";
import { LINE } from "./helpers/dyn-t268";
import { LIST, middle, seen, sideways } from "./helpers/dyn-t285";
import { measureVariant as measure, namesFor } from "./helpers/offer-rules-variant";
import { hintFaults, HINTS } from "./helpers/dyn-t305";
import { NAMES, SETTINGS, TOOLS, linkFaults, nameFaults, older, open, outside, plantAll, read, steps, top, type State } from "./helpers/dyn-t290";

const N = JSON.stringify, FROM = "[S0:OFFER-RULES-TOP]";
async function trial(name: string, width: number, state: State, run: (h: Here, quote: string) => Promise<string[]>) {
  const w = await world({ full: true });
  try {
    const h = await open(w, width, state);
    await withEvidence(h.p, `${name}-${width}`, async () => { const wrong = await run(h, w.quote); tell(`T290 | ${name} | ${width} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"}`); expect(wrong, `T290.1 ${name} at ${width}`).toEqual([]); });
  } finally { await w.close(); }
}

const names = (state: State, width: number) => trial(`row-1-${state}`, width, state, async ({ p }, quote) => {
  const t = await read(p, namesFor(state)), wrong = [...nameFaults(t), ...(state === "offer-rules-none" ? await hintFaults(p, HINTS.one) : linkFaults(t, quote))];
  tell(`T290 | steps | ${state} | ${width} | ${steps(t)} | links ${N(t.links)}`);
  if (state === "offer-rules") wrong.push(...await sideways(p));
  if (state === "offer-rules-not-loaded" && await p.getByText(LINE, { exact: true }).filter({ visible: true }).count() !== 1) wrong.push("the red line doesn't stand there once");
  return wrong;
});

const ways = (width: number) => trial("row-2", width, "offer-rules", async (h, quote) => {
  const { p } = h, wrong: string[] = [], list = async () => N((await seen(p)).map(s => [s.name, s.priority, s.type, s.label])), before = await list(), writes = h.writes().length;
  // Edit and Cancel: the window over the list, the list after it as before
  await middle(inRow(p, "Winter", "Edit")); await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await settle(p);
  const name = await until(p, () => nameBox(p).inputValue(), v => v === "Winter", 3000); if (name !== "Winter") wrong.push(`the window opens with the name ${N(name)}`);
  const over = await p.evaluate(`(() => { const e = [...document.querySelectorAll("[data-frr-row]")].find(r => r.innerText.includes("Winter")), b = e.getBoundingClientRect(), hit = document.elementFromPoint((b.left + b.right) / 2, Math.min(innerHeight - 2, Math.max(2, (b.top + b.bottom) / 2))); return !!hit && !!hit.closest(${N(WINDOW)}); })()`);
  if (!over) wrong.push("the window doesn't lie over the list");
  await inWindow(p, "Cancel").click(); if (await until(p, () => nameBox(p).isVisible(), v => !v, 3000)) wrong.push("Cancel doesn't close the window");
  await settle(p); if (await list() !== before) wrong.push(`the list after Cancel: ${await list()}`); if (await row(p, LIST[0]!.name).count() !== 1) wrong.push("Winter is gone");
  // The two links, found by where they lead; row 1 says under which name they stand
  const follow = async (words: string, i: 0 | 1) => {
    const t = await read(p, NAMES), href = t.links[i]!.href, link = p.locator("[data-t290]").getByRole("link", { name: words, exact: true }).filter({ visible: true });
    if (await link.count() !== 1) { wrong.push(`the link ${words} stands there ${await link.count()} times`); return; }
    await middle(link); const want = new URL(href, p.url()), answer = p.waitForResponse(r => r.request().isNavigationRequest() && new URL(r.url()).pathname === want.pathname, { timeout: 10_000 }).then(r => r.status(), () => 0);
    await link.click(); const status = await answer; await p.waitForLoadState("domcontentloaded"); await rest(h, 4000); const now = new URL(p.url());
    tell(`T290 | row-2 | ${width} | ${words} | ${status} ${now.pathname}${now.search}`);
    if (status !== 200 || now.pathname !== want.pathname || i === 0 && !now.pathname.includes(quote) || i === 1 && !now.search.includes(quote)) wrong.push(`${words} opens ${status} ${now.pathname}${now.search} instead of ${href}`);
    if (i === 1 && !await until(p, () => p.getByText(LIST[0]!.name, { exact: true }).filter({ visible: true }).count(), n => n === 1, 5000)) wrong.push("Funnel rules doesn't show the rule Winter");
    if (i === 0 && !await until(p, () => p.getByText("Fresh start").filter({ visible: true }).count(), n => n > 0, 5000)) wrong.push("the funnel's page doesn't show the funnel");
  };
  const funnel = await p.locator("#lg-frr-funnel").inputValue();
  const variant = await p.locator("#lg-frr-variant").inputValue();
  await follow(SETTINGS, 0); await p.goBack(); await p.locator("#lg-frr-quote").filter({ visible: true }).waitFor();
  if (!/\/auction\/[^/]+\/edit$/.test(new URL(p.url()).pathname)) wrong.push(`back leads to ${p.url()}`);
  // T305 only draws the two links for a picked variant. Back reopens the auction without that selection.
  await p.locator("#lg-frr-quote").selectOption(quote);
  await p.locator("#lg-frr-funnel").selectOption(funnel);
  await p.locator("#lg-frr-variant").selectOption(variant);
  await rest(h, 4000);
  wrong.push(...linkFaults(await read(p, NAMES), quote));
  await follow(TOOLS, 1); if (h.writes().length !== writes) wrong.push(`something was stored: ${N(h.writes().slice(writes))}`);
  return wrong;
});

const design = (state: State, width: number) => trial(`design-${state}`, width, state, async ({ p }) => {
  await picture(p, state); const all = await measure(p, state), old = [...all.filter(older), ...await outside(p, all)]; await top(p);
  for (const f of old) tell(`T290 | OLDER | ${state} ${width} | ${f.rule}: ${f.says.replace(/^OLDER /, "").replace(/\s+/g, " ").slice(0, 220)}`);
  return all.filter(f => !older(f)).map(f => `${f.rule}: ${f.says}`);
});

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T290.1 row 1 with LIST: the names 3 above, the next 9 lower, Rules too, the links as now ${FROM}`, () => names("offer-rules", width));
  it(`T290.1 row 1 a list that isn't loaded: the names 3 above, the next 9 lower, the links as now ${FROM}`, () => names("offer-rules-not-loaded", width));
  it(`T290.1 row 1 the Quote but no version picked: the names 3 above, the next 9 lower, the links as now ${FROM}`, () => names("offer-rules-none", width));
  it(`T290.1 row 2: Edit and Cancel over the list, each link opens the page it opens today ${FROM}`, () => ways(width));
  it("T290.1 design offer-rules: the measured rules [DESIGN.md]", () => design("offer-rules", width));
  it("T290.1 design offer-rules-not-loaded: the measured rules [DESIGN.md]", () => design("offer-rules-not-loaded", width));
  it("T290.1 design offer-rules-none: the measured rules [DESIGN.md]", () => design("offer-rules-none", width));
  it("T290.1 design planted faults: each of the eight rules goes red on offer-rules [DESIGN.md]", () => trial("planted", width, "offer-rules", ({ p }) => plantAll(p, width)));
});
