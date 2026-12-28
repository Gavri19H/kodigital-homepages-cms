// T295: an auction's Offer rules: each setting once, links in blue (S0:OFFER-RULES-TAB-STRIP, S0:OFFER-RULES-LINK-COLOUR, S0:OFFER-RULES-RING-CUT).
// Written from the page of the order alone. Set-up and views are dyn-t290's. Every test stands alone in a world of its own.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inRow, inWindow, nameBox, picture, settle, until, withEvidence, world, type Here } from "./helpers/dyn-t249";
import { newButton, rest, tell } from "./helpers/dyn-t257";
import { LINE } from "./helpers/dyn-t268";
import { middle, sideways } from "./helpers/dyn-t285";
import { namesFor } from "./helpers/offer-rules-variant";
import { hintFaults, HINTS } from "./helpers/dyn-t305";
import { NAMES, nameFaults, open, outside, plantAll, read, top, type State } from "./helpers/dyn-t290";
import { BASIC, REDIRECT, SETTINGS, TOOLS, above, aboveFaults, colourOf, linkOf, linkStates, markHead, picks, plantOwn, rules, windowLacks } from "./helpers/dyn-t295";

const N = JSON.stringify, TABS = "[S0:OFFER-RULES-TAB-STRIP]", BLUE = "[S0:OFFER-RULES-LINK-COLOUR]";
async function trial(name: string, width: number, state: State, run: (h: Here) => Promise<string[]>) {
  const w = await world({ full: true });
  try {
    const h = await open(w, width, state);
    await withEvidence(h.p, `${name}-${width}`, async () => { const wrong = await run(h); tell(`T295 | ${name} | ${width} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"}`); if (wrong.length) throw new Error(`T295 ${name} at ${width}: ${wrong.join(" || ")}`); });
  } finally { await w.close(); }
}

const strip = (state: State, width: number) => trial(`row-1-${state}`, width, state, async ({ p }) => {
  const a = await above(p), t = await read(p, namesFor(state)), wrong = aboveFaults(a);
  tell(`T295 | above | ${state} | ${width} | HEAD ${a.head} Quote ${a.quote}`);
  // from Quote on every step is as before: the names 3 above, the next 9 lower, Quote to Rules 263
  wrong.push(...nameFaults(t)); wrong.push(...await sideways0(p));
  if (state === "offer-rules") { const down = t.rows.at(-1)!.top - t.rows[0]!.top; tell(`T295 | Quote to Rules | ${width} | ${down}`); if (Math.abs(down - 263) > 1) wrong.push(`from Quote to Rules ${down} instead of 263`); }
  if (state === "offer-rules-not-loaded" && await p.getByText(LINE, { exact: true }).filter({ visible: true }).count() !== 1) wrong.push("the red line doesn't stand there once");
  return wrong;
});
const sideways0 = async (p: Here["p"]) => await p.locator("[data-frr-row]").count() ? sideways(p) : [];

const once = (width: number) => trial("row-2", width, "offer-rules", async h => {
  const { p } = h, wrong: string[] = [], writes = h.writes().length;
  await middle(inRow(p, "Winter", "Edit")); await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await settle(p);
  wrong.push(...(await windowLacks(p, BASIC)).map(s => "Edit: " + s));
  await inWindow(p, "Cancel").click(); if (await until(p, () => nameBox(p).isVisible(), v => !v, 3000)) wrong.push("Edit: Cancel doesn't close the window");
  await middle(newButton(p).first()); await newButton(p).first().click(); await nameBox(p).waitFor(); await settle(p);
  const type = p.locator("#lg-frr-modal select").filter({ visible: true }).filter({ has: p.locator("option").filter({ hasText: /^Redirect to offer$/ }) });
  await type.selectOption({ label: "Redirect to offer" }); await rest(h, 3000);
  wrong.push(...(await windowLacks(p, [...BASIC, ...REDIRECT])).map(s => "New, redirect: " + s));
  await inWindow(p, "Cancel").click(); if (await until(p, () => nameBox(p).isVisible(), v => !v, 3000)) wrong.push("New: Cancel doesn't close the window");
  // HEAD: Auction with its eight tabs, then Offer rules
  await top(p); const head = await markHead(p), tab = (words: string) => head.locator("button, a, [role=tab]").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`), visible: true });
  await tab("Auction").click(); await until(p, () => p.locator("#lg-frr-quote").isVisible(), v => !v, 5000); await rest(h, 4000);
  const eight = ["Offers", "Who goes where", "Try a visitor", "Settings", "Card look", "Used by", "Reports", "List"];
  const roles = (await p.getByRole("tab").filter({ visible: true }).allInnerTexts()).map(s => s.trim()).filter(s => s !== "Auction" && s !== "Offer rules");
  tell(`T295 | row-2 | ${width} | Auction tabs ${N(roles)}`);
  if (N(roles) !== N(eight)) wrong.push(`Auction's tabs: ${N(roles)} instead of ${N(eight)}`);
  await markHead(p); await tab("Offer rules").click(); await p.locator("#lg-frr-quote").filter({ visible: true }).waitFor(); await rest(h, 4000); await top(p);
  wrong.push(...aboveFaults(await above(p)).map(s => "Offer rules again: " + s));
  const kept = await picks(p); if (N(kept) !== N(["Fresh start", "Fresh start", "A"])) wrong.push(`the three picks now ${N(kept)}`);
  if (h.writes().length !== writes) wrong.push(`something was stored: ${N(h.writes().slice(writes))}`);
  return wrong;
});

const blue = (state: State, width: number) => trial(`links-${state}`, width, state, async ({ p }) => {
  const wrong = [];
  if (state === "offer-rules-none") {
    wrong.push(...await hintFaults(p, HINTS.one));
    await p.locator("#lg-frr-funnel").selectOption({ label: "Fresh start" });
    await p.locator("#lg-frr-variant").selectOption({ label: "A" });
    await read(p, NAMES);
    await linkOf(p, SETTINGS).waitFor();
    await linkOf(p, TOOLS).waitFor();
  }
  await read(p, NAMES);
  return [...wrong, ...await linkStates(p, SETTINGS), ...await linkStates(p, TOOLS)];
});

const ownPage = (width: number) => trial("own-page", width, "offer-rules", async h => {
  const { p } = h; await read(p, NAMES); const link = linkOf(p, TOOLS);
  await middle(link); await link.click(); await p.waitForURL(u => u.pathname.includes("scr-funnel-offer-rules") && !u.pathname.includes("/auction/"), { timeout: 10_000 });
  await p.getByText("Winter", { exact: true }).filter({ visible: true }).first().waitFor(); await rest(h, 4000); await top(p); await picture(p, "funnel-rules");
  const wrong: string[] = [];
  for (const words of ["← Back to the editor", SETTINGS, TOOLS, "Edit", "+ New rule"]) wrong.push(...await colourOf(p, words, "blue"));
  await p.locator("a, button").filter({ hasText: /^\s*\+ New rule\s*$/, visible: true }).first().click();
  await p.locator("a, button").filter({ hasText: /^\s*Save rule\s*$/, visible: true }).first().waitFor(); await rest(h, 3000); await p.mouse.move(2, 2); await settle(p);
  wrong.push(...await colourOf(p, "Cancel", "navy"), ...await colourOf(p, "+ Add condition", "navy"), ...await colourOf(p, "Save rule", "white"));
  return wrong;
});

const design = (state: State, width: number) => trial(`design-${state}`, width, state, async ({ p }) => {
  await read(p, NAMES); await picture(p, state); const all = await rules(p, state), old = await outside(p, all); await top(p);
  for (const f of old) tell(`T295 | OLDER outside | ${state} ${width} | ${f.rule}: ${f.says.replace(/\s+/g, " ").slice(0, 220)}`);
  return all.map(f => `${f.rule}: ${f.says}`);
});

const planted = (width: number) => trial("planted", width, "offer-rules", async ({ p }) => [...await plantAll(p, width), ...await plantOwn(p, width)]);

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T295.1 row 1 with LIST: nothing between HEAD and Quote, 10 apart, from Quote on as before ${TABS}`, () => strip("offer-rules", width));
  it(`T295.1 row 1 a list that isn't loaded: nothing between HEAD and Quote, 10 apart ${TABS}`, () => strip("offer-rules-not-loaded", width));
  it(`T295.1 row 1 the Quote but no Variant picked: nothing between HEAD and Quote, 10 apart ${TABS}`, () => strip("offer-rules-none", width));
  it(`T295.1 row 2: the window has every setting, Auction keeps its eight tabs, Offer rules none and its picks ${TABS}`, () => once(width));
  it(`T295.2 row 1 with LIST: the two links blue untouched, pointed at, by Tab ${BLUE}`, () => blue("offer-rules", width));
  it(`T295.2 row 1 a list that isn't loaded: the two links blue untouched, pointed at, by Tab ${BLUE}`, () => blue("offer-rules-not-loaded", width));
  it(`T295.2 row 1 the Quote but no Variant picked: the two links blue untouched, pointed at, by Tab ${BLUE}`, () => blue("offer-rules-none", width));
  it(`T295.2 row 2: Funnel rules' own page: links blue, Cancel and + Add condition navy, Save rule white ${BLUE}`, () => ownPage(width));
  it("T295.1 Design offer-rules: the eight measured rules [DESIGN.md]", () => design("offer-rules", width));
  it("T295.1 Design offer-rules-not-loaded: the eight measured rules [DESIGN.md]", () => design("offer-rules-not-loaded", width));
  it("T295.1 Design offer-rules-none: the eight measured rules [DESIGN.md]", () => design("offer-rules-none", width));
  it("T295.1 Design planted faults: each check goes red on offer-rules [DESIGN.md]", () => planted(width));
});
