// T289.1 rows 1 and 2, the three pictures and the design rules of the window of an offer rule, at 390 and 1280.
// From the page of the order and its rulings alone. Every case has its own world; all findings of a state are collected before a case fails.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { RULES, type Screen } from "./helpers/dyn-t275-design";
import { settle } from "./helpers/dyn-t275-number";
import type { Here } from "./helpers/dyn-t249";
import { STATES, here, newRule, pick, pickOffer, pickType, setMore, world, type World289 } from "./helpers/dyn-t289";
import { EIGHT, PICS, ROW1, ROW1_MORE, ROW2, judgeView, mark, placeOf, places, plant, rowFindings, write, type View } from "./helpers/dyn-t289d";

const SCREENS: { screen: Screen; state: keyof typeof STATES; view: View; extra: string[] }[] = [
  { screen: "offer-rule-new", state: "NEW", view: "new", extra: [] },
  { screen: "offer-rule-redirect", state: "REDIRECT", view: "redirect after", extra: ["bar-when", "box-seconds", "box-offer", "box-percent"] },
  { screen: "offer-rule-edit", state: "EDIT", view: "edit", extra: [] },
];
/** At rest: no pointer over the window, everything drawn, the marks new. */
async function rest(p: Page) { await p.mouse.move(2, 2); await settle(p); await mark(p); }

/** One case: its own world, its misses told together. A step that ends early is a miss too and the next one still runs. */
async function trial(what: string, width: number, body: (h: Here, w: World289, step: (name: string, run: () => Promise<string[]>) => Promise<void>) => Promise<void>) {
  const w = await world();
  try {
    const misses: string[] = [], h = await here(w, width);
    await body(h, w, async (name, run) => {
      let bad: string[]; try { bad = await run(); } catch (error) { bad = ["ended early: " + String(error).slice(0, 400)]; }
      for (const one of bad) { misses.push(`${name}: ${one}`); write("old.txt", `T289 MISS | ${what} ${width} | ${name}: ${one}`); }
    });
    expect(misses, `${what} at ${width}`).toEqual([]);
  } finally { await w.close(); }
}
async function rows(h: Here, view: View) {
  await rest(h.p); await places(h.p, view); return (await rowFindings(h.p, view)).map(f => f.says);
}

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  it(`T289.1 row 1 ${width}`, () => trial("row 1", width, async (h, _w, step) => {
    const { p } = h; await newRule(p);
    await step("New rule", () => rows(h, "new"));
    await step("More opened", async () => { await setMore(p, true); const bad = await rows(h, "new, More opened"); await setMore(p, false); return bad; });
    for (const type of ["Eligibility", "Disqualification", "Auction entry", "Redirect to offer"] as const)
      await step("the line of " + type, async () => { await pickType(p, type); await rest(p); return (await rowFindings(p, type === "Redirect to offer" ? "redirect before" : "new")).filter(f => /line.* under Rule type/i.test(f.says)).map(f => f.says); });
    await step("planted faults", async () => { await again(h); await rest(p); return plant(p, placeOf(p, "offer-rule-new"), "new", ROW1, false); });
    await step("planted faults, More opened", async () => { await setMore(p, true); await rest(p); return plant(p, placeOf(p, "offer-rule-new"), "new, More opened", ROW1_MORE, false); });
  }));

  it(`T289.1 row 2 ${width}`, () => trial("row 2", width, async (h, w, step) => {
    const { p } = h; await newRule(p); await pickType(p, "Redirect to offer"); await pickOffer(p, w.offers.long);
    await step("Before the auction", () => rows(h, "redirect before"));
    await step("After the offer", async () => { await pick(p, "When to redirect", "After the offer"); return rows(h, "redirect after"); });
    await step("the cut name", async () => { if (width > 390) return []; // the set-up's name is longer than the narrower list
      const room = await p.evaluate(`((e) => { const s = getComputedStyle(e), c = document.createElement("canvas").getContext("2d"); c.font = [s.fontWeight, s.fontSize, s.fontFamily].join(" "); return c.measureText(e.selectedOptions[0].text.trim()).width - e.clientWidth; })(document.querySelector("[data-t289d-box-offer]"))`) as number;
      return room > 0 ? [] : [`SET-UP: the long name isn't cut, ${Math.round(-room)} px are free`]; });
    await step("planted faults", async () => { await rest(p); return plant(p, placeOf(p, "offer-rule-redirect"), "redirect after", ROW2, false); });
  }));

  for (const { screen, state, view, extra } of SCREENS) it(`T289 design ${screen} ${width}`, () => trial(`design ${screen}`, width, async (h, w, step) => {
    const { p } = h; await (STATES[state] as (h: Here, w: World289) => Promise<void>)(h, w); if (state === "REDIRECT") await pickOffer(p, w.offers.long); await rest(p);
    if (PICS) { mkdirSync(PICS, { recursive: true }); await p.screenshot({ path: join(PICS, `${screen}-${width}.png`) }); }
    await places(p, screen); const place = placeOf(p, screen, extra);
    await step("the rules", async () => { const told = await judgeView(p, place, view); for (const rule of RULES) write("old.txt", `T289 RULE ${rule} | ${screen} ${width} | ${told.filter(f => f.rule === rule).length} findings`); return told.map(f => `${f.rule} | ${f.says}`); });
    if (state === "EDIT") await step("planted faults", () => plant(p, place, view, EIGHT));
  }));
});

/** The window from the start: the page loaded again, + New rule. */
async function again(h: Here) { await h.load(); await newRule(h.p); }
