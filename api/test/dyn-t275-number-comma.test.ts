import { describe, it } from "vitest";
import { keepBreaks, openWorld, type World } from "./helpers/dyn-t244-offer";
import { fresh as newPage, openWorld as openNew, press, save as saveOffer, stopFaults, type World as NewWorld } from "./helpers/dyn-t258-new-offer";
import { cancel, isOpen, release, enter } from "./helpers/dyn-t128-page";
import {
  ABOVE, FEWER, N, NAME, SHAPE, START, TWO, back, box, cancelEdit, each, edit, field, mark, middle, nap, newRate, notWhole, pressRule, pressSave, print, rateBox, rateStored, ratesOf, redLines,
  reopen, restore, ruleStored, ruleWorld, saveButton, sentence, shot, showRates, startRate, still, stopped, stoppedRule, tellAll, toTop, typeKeys, within, type Finding, type Rules,
} from "./helpers/dyn-t275-number";
import { fresh, marks, measure, model, plantAll, type Place, type Screen } from "./helpers/dyn-t275-design";

// T275: a number that is no price, typed with a comma, is stored as typed or stops at its box (S0:NUMBER-COMMA).
const T = 150_000, RATES: [string, string, number][] = [["0,8", "0.8", 0.8], ["1,0850", "1.0850", 1.085], ["0,125", "0.125", 0.125], ["1.299", "1.299", 1.299], ["15.700,5", "15700.5", 15700.5], ["1,299.5", "1299.5", 1299.5]];
const LONG_NUMBER = "0,12345678901234567890";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const offer = (run: (w: World, misses: string[]) => Promise<void>) => async () => { const w = await openWorld(width), misses: string[] = []; try { await run(w, misses); } finally { await w.close(); } tellAll(misses); };
  const rule = (run: (w: Rules, misses: string[]) => Promise<void>, o = {}) => async () => { const w = await ruleWorld(width, o), misses: string[] = []; try { await run(w, misses); } finally { await w.close(); } tellAll(misses); };
  const fresher = (run: (w: NewWorld, misses: string[]) => Promise<void>) => async () => { const w = await openNew(width), misses: string[] = []; try { await run(w, misses); } finally { await w.close(); } tellAll(misses); };
  const at = (row: string, name: string, typed: string) => `${row} ${width} ${name}, typed ${N(typed)}`;

  it("T275.1 row 1 Rate: a comma is the decimal sign, stored and shown again [S0:NUMBER-COMMA]", offer(async (w, misses) => {
    const { page } = w; await startRate(w);
    for (const [typed, shown, number] of RATES) await each(misses, at("T275.1 row 1", "Rate", typed), async () => {
      const bad: string[] = []; await showRates(page); await back(w); await typeKeys(page, rateBox(page), typed); await page.keyboard.press("Tab"); await nap(200);
      const left = await rateBox(page).inputValue(); if (left !== shown) bad.push(`after Tab the box shows ${N(left)} instead of ${N(shown)}`);
      const n = await pressSave(w), now = await rateStored(w); if (n !== 1) bad.push(`${n} requests instead of one`); if (now !== number) bad.push(`stored ${N(now)} instead of ${number}`);
      await w.reload(); await showRates(page); const again = await rateBox(page).inputValue(); if (again !== String(number)) bad.push(`after the reload ${N(again)} instead of ${N(String(number))}`);
      return bad;
    });
  }), T);

  it("T275.1 row 2 Rate: what can't be read stops at the box, then 0,8 is stored [S0:NUMBER-COMMA]", offer(async (w, misses) => {
    const { page } = w; await startRate(w);
    for (const [typed, words] of [["1,299", TWO], ["1,2,3", SHAPE], ["$1.5", SHAPE], ["0", ABOVE], ["-5", ABOVE], [LONG_NUMBER, FEWER]] as const) await each(misses, at("T275.1 row 2", "Rate", typed), async () => {
      const said = "Rate: " + words; await showRates(page); await back(w); await typeKeys(page, rateBox(page), typed);
      return stopped(w, typed, said, await pressSave(w, said));
    });
    await each(misses, at("T275.1 row 2", "Rate", "0,8 after the reload"), async () => {
      const bad: string[] = []; await back(w); await w.reload(); await showRates(page); const lines = await redLines(page), shown = await rateBox(page).inputValue();
      if (shown !== "1.5") bad.push(`after the reload ${N(shown)} instead of "1.5"`); if (lines.length) bad.push("red lines after the reload: " + N(lines));
      await typeKeys(page, rateBox(page), "0,8"); const n = await pressSave(w), now = await rateStored(w); if (n !== 1 || now !== 0.8) bad.push(`${n} requests, stored ${N(now)} instead of 0.8`);
      return bad;
    });
  }), T);

  it("T275.1 row 3 new offer, Rate: 1,299 makes no offer, 0,8 makes one [S0:NUMBER-COMMA]", fresher(async (w, misses) => {
    const { page } = w, said = "Rate: " + TWO; await newRate(page, "DE", "EUR", "1,299");
    await each(misses, at("T275.1 row 3", "Rate", "1,299"), async () => { const t = await press(w, rateBox(page), "1,299", said); return [...stopFaults(t, said), ...(t.made.length ? [`an offer was made with the rate ${N(ratesOf(t.stored))}`] : [])]; });
    await each(misses, at("T275.1 row 3", "Rate", "0,8"), async () => {
      if (page.url().endsWith("/new")) await typeKeys(page, rateBox(page), "0,8"); else { await newPage(w); await newRate(page, "DE", "EUR", "0,8"); }
      const t = await press(w, rateBox(page), "0,8", ""), rates = ratesOf(t.stored);
      return t.made.length === 1 && t.requests === 1 && t.opened && N(rates) === "[0.8]" ? [] : [`${t.requests} requests, ${t.made.length} offers made, opened ${t.opened}, rates ${N(rates)} instead of [0.8]`];
    });
  }), T);

  for (const rate of ["1.299", "0.0000001"]) it(`T275.1 row 4 Rate stored as ${rate}: into the box and out, Decimals 3, SAVE [S0:NUMBER-COMMA]`, offer(async (w, misses) => {
    const { page } = w; await startRate(w, rate); await w.reload(); await showRates(page);
    await each(misses, at("T275.1 row 4", "Rate", rate), async () => {
      await rateBox(page).click(); await page.keyboard.press("Tab"); await typeKeys(page, field(page, "Decimals"), "3");
      const n = await pressSave(w), now = await rateStored(w), lines = await redLines(page);
      return n === 1 && now === Number(rate) && !lines.length ? [] : [`${n} requests, stored ${N(now)}, red lines ${N(lines)}`];
    });
  }), T);

  it("T275.1 row 4 Rate 0,8, SAVE pressed twice at once [S0:NUMBER-COMMA]", offer(async (w, misses) => {
    const { page } = w; await startRate(w); await typeKeys(page, rateBox(page), "0,8");
    await each(misses, at("T275.1 row 4 twice", "Rate", "0,8"), async () => {
      w.hold(async run => { const answer = await run(); await nap(500); return answer; }); // the second press falls while the first Save is out
      const n = await pressSave(w, "", () => saveButton(page).dblclick({ timeout: 4000 })), now = await rateStored(w), lines = await redLines(page);
      return n === 1 && now === 0.8 && !lines.length ? [] : [`${n} requests, stored ${N(now)} instead of 0.8, red lines ${N(lines)}`];
    });
  }), T);

  for (const key of ["multiplier", "percent"] as const) {
    const name = NAME[key], own = key === "multiplier" ? ["15.700,5", "15700.5", 15700.5] as const : ["12,5", "12.5", 12.5] as const;
    it(`T275.2 row 1 ${name}: a comma is the decimal sign, in SENTENCE and stored [S0:NUMBER-COMMA]`, rule(async (w, misses) => {
      const { page } = w;
      for (const [typed, shown, number] of [["0,8", "0.8", 0.8], ["1,0850", "1.085", 1.085], ["0,125", "0.125", 0.125], ["1.299", "1.299", 1.299], own] as const) await each(misses, at("T275.2 row 1", name, typed), async () => {
        const bad: string[] = [], last = typed === own[0]; await reopen(w); await typeKeys(page, await mark(page, key), typed); await nap(250);
        const says = await sentence(page), want = key === "multiplier" ? `×\\s?${shown}(?![\\d.]*\\d)` : `(?<![\\d.,])${shown}\\s?%`;
        if (!new RegExp(want.replace(/(\d)\.(\d)/g, "$1\\.$2")).test(says)) bad.push(`SENTENCE says ${N(says)} instead of ${shown}`);
        if (last) { w.hold = true; setTimeout(() => release(w), 700); }
        const n = await pressRule(w, "", last ? { twice: true } : {}), now = ruleStored(w, key); if (n !== 1) bad.push(`${n} requests instead of one`); if (now !== number) bad.push(`stored ${N(now)} instead of ${number}`);
        if (await isOpen(page)) return [...bad, "the window stays open: " + N(await redLines(page))];
        await edit(w); const again = await (await mark(page, key)).inputValue(); if (again !== String(number)) bad.push(`Edit shows ${N(again)} instead of ${N(String(number))}`);
        return bad;
      });
    }), T);

    it(`T275.2 row 2 ${name}: what can't be read stops at the box, then 0,8 is stored [S0:NUMBER-COMMA]`, rule(async (w, misses) => {
      const { page } = w;
      for (const [typed, words] of [["1,299", TWO], ["1,2,3", SHAPE], ["$1.5", SHAPE], [LONG_NUMBER, FEWER]] as const) await each(misses, at("T275.2 row 2", name, typed), async () => {
        if (!await isOpen(page) || ruleStored(w, key) !== START[key]) await reopen(w); await typeKeys(page, await mark(page, key), typed);
        const said = `${name}: ${words}`; return stoppedRule(w, key, typed, said, await pressRule(w, said));
      });
      await each(misses, at("T275.2 row 2", name, "0,8 after Cancel and Edit"), async () => {
        const bad: string[] = []; if (!await isOpen(page) || ruleStored(w, key) !== START[key]) await reopen(w); await cancelEdit(w);
        const shown = await (await mark(page, key)).inputValue(), lines = await redLines(page); if (shown !== String(START[key])) bad.push(`after Cancel and Edit ${N(shown)}`); if (lines.length) bad.push("red lines " + N(lines));
        await typeKeys(page, await mark(page, key), "0,8"); await pressRule(w); const now = ruleStored(w, key); if (now !== 0.8) bad.push(`stored ${N(now)} instead of 0.8`);
        return bad;
      });
    }), T);
  }

  it("T275.2 row 3 the window's own refusals of FB multiplier and Redirect % [S0]", rule(async (w, misses) => {
    const { page } = w, above = "Enter a number above 0.", range = "Redirect % is 0 to 100.", needs = "A redirect needs both Redirect % and Redirect target.";
    for (const [key, typed, said] of [["multiplier", "0", above], ["multiplier", "-5", above], ["multiplier", "", above], ["percent", "-5", range], ["percent", "101", range], ["percent", "", needs]] as const)
      await each(misses, at("T275.2 row 3", NAME[key], typed), async () => {
        if (typed === "-5" && key === "percent" || !await isOpen(page)) await reopen(w); await typeKeys(page, await mark(page, key), typed);
        return stoppedRule(w, key, typed, said, await pressRule(w, said), true);
      });
    await each(misses, at("T275.2 row 3", NAME.percent, "0"), async () => { await typeKeys(page, await mark(page, "percent"), "0"); await pressRule(w); const now = ruleStored(w, "percent"); return now === 0 ? [] : [`stored ${N(now)} instead of 0, red lines ${N(await redLines(page))}`]; });
  }), T);

  // ---- the design of the refused state: red is what is new after the press; what stood there before is written down
  async function design(misses: string[], screen: Screen, page: import("playwright").Page, make: () => Promise<{ place: Place; at: import("playwright").Locator }>, refuse: () => Promise<unknown>, pictures: () => Promise<void>, typeAgain: () => Promise<unknown>) {
    let { place, at: it } = await make(); await still(it); await marks(page, place, it); const older = await measure(page, place, false);
    for (const f of older) print(`T275 | OLDER | ${screen} ${width} | ${f.rule} | ${f.says}`);
    await refuse(); const lined = (await redLines(page)).includes(place.said);
    if (lined) await still(it); await pictures();
    if (!lined) { misses.push(`Design ${screen} ${width}: 1,299 is not refused, no line ‘${place.said}’; red lines: ${N(await redLines(page))}`); await typeAgain(); ({ place, at: it } = await make()); }
    await marks(page, place, it);
    if (!lined) { place = { ...place, typed: await it.inputValue() }; await model(page, place); print(`T275 | ${screen} ${width} | right lines put in by hand`); }
    const found: Finding[] = fresh(await measure(page, place), older); misses.push(...found.map(f => `Design ${f.rule} ${screen} ${width}${lined ? "" : " (lines by hand)"}: ${f.says}`));
    if (lined && !(await marks(page, place, it)).focus) misses.push(`Design Clear ${screen} ${width}: the box has no focus`);
    await keepBreaks(async () => { misses.push(...(await plantAll(page, place)).map(m => `Design ${screen} ${width}: ${m}`)); });
  }

  it(`Design offer-payment-rates ${width}: Layout, One place, Words, Controls, Look, Minimal, Phone and computer, Clear (DESIGN.md)`, offer(async (w, misses) => {
    const { page } = w, said = "Rate: " + TWO; await startRate(w);
    await design(misses, "offer-payment-rates", page, async () => { await showRates(page); await typeKeys(page, rateBox(page), "1,299");
      return { at: rateBox(page), place: { screen: "offer-payment-rates", name: "Rate", said, typed: "1,299", common: ["Country", "Currency", "Rate", "Decimals"].map(n => field(page, n)), saver: saveButton(page), root: await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body" } }; },
    () => pressSave(w, said), async () => { await middle(rateBox(page)); await shot(page, "offer-payment-rates"); await toTop(page); await shot(page, "offer-payment-rates-top"); }, () => back(w));
  }), T);

  it(`Design offer-new-rate ${width}: Layout, One place, Words, Controls, Look, Minimal, Phone and computer, Clear (DESIGN.md)`, fresher(async (w, misses) => {
    const { page } = w, said = "Rate: " + TWO; await newRate(page, "DE", "EUR", "1,299");
    await design(misses, "offer-new-rate", page, async () => ({ at: rateBox(page), place: { screen: "offer-new-rate", name: "Rate", said, typed: "1,299", common: ["Country", "Currency", "Rate", "Decimals"].map(n => n === "Rate" ? rateBox(page) : field(page, n)), saver: saveOffer(page), root: "body" } }),
      () => press(w, rateBox(page), "1,299", said), async () => { if (page.url().endsWith("/new")) { await middle(rateBox(page)); await shot(page, "offer-new-rate"); await middle(saveOffer(page)); await shot(page, "offer-new-rate-save"); } },
      async () => { await newPage(w); await newRate(page, "DE", "EUR", "1,299"); });
  }), T);

  it(`Design screens-rule-multiplier ${width}: Layout, One place, Words, Controls, Look, Minimal, Phone and computer, Clear (DESIGN.md)`, rule(async (w, misses) => {
    const { page } = w, said = "FB multiplier: " + TWO;
    // The window may be drawn anew by the refusal: its boxes are named again then.
    const tag = () => page.evaluate("T128.dialog(); for (const k of ['multiplier','percent','redirect']) { document.querySelectorAll('[data-t275p='+k+']').forEach(e=>e.removeAttribute('data-t275p')); T128.actionBox(k).setAttribute('data-t275p',k); }");
    await design(misses, "screens-rule-multiplier", page, async () => { await typeKeys(page, await mark(page, "multiplier"), "1,299"); await tag();
      const kept = (n: string) => page.locator(`[data-t275p=${n}]`);
      return { at: kept("multiplier"), place: { screen: "screens-rule-multiplier", name: "FB multiplier", said, typed: "1,299", common: ["multiplier", "percent", "redirect"].map(kept), saver: page.locator("button:visible").filter({ hasText: /^\s*Save rule\s*$/ }), root: "[data-t128=dialog]" } }; },
    async () => { await pressRule(w, said); if (await isOpen(page)) await tag(); }, async () => { if (await isOpen(page)) await middle(await mark(page, "multiplier")); await shot(page, "screens-rule-multiplier"); }, () => reopen(w));
  }), T);

  it(`Design FULLEST-rule ${width}: all actions but Only this offer, both boxes refused (DESIGN.md)`, rule(async (w, misses) => {
    const { page } = w; restore(w, `, target_funnel_id = ${w.west.id}`); await enter(w); await edit(w);
    await typeKeys(page, await mark(page, "multiplier"), "1,299"); await typeKeys(page, await mark(page, "percent", "second"), LONG_NUMBER);
    const said = ["FB multiplier: " + TWO, "Redirect %: " + FEWER], n = await pressRule(w, said[1]); if (n) misses.push(`FULLEST-rule ${width}: ${n} request(s), stored ${N([ruleStored(w, "multiplier"), ruleStored(w, "percent")])}`);
    if (!await isOpen(page)) misses.push("the window has closed"); else {
      await box(page, "second").evaluate((e: any) => { for (let p = e.parentElement; p; p = p.parentElement) p.scrollTop = p.scrollHeight; }); await nap(300); await shot(page, "FULLEST-rule");
      for (const words of [...said, "Cancel", "Save rule"]) { const it = page.getByText(words, { exact: true }).filter({ visible: true }), count = await it.count(); const cut = count === 1 ? await notWhole(it) : `it stands ${count} times`; if (cut) misses.push(`FULLEST-rule ${width}: ${words}: ${cut}`); }
      const wide = await page.evaluate("[document.documentElement.scrollWidth, T128.box(T128.panel()).width, innerWidth]") as number[]; if (wide[0]! > wide[2]! + 1 || wide[1]! > wide[2]!) misses.push(`FULLEST-rule ${width}: page, window, screen are ${N(wide)} px wide`);
      await cancel(page);
    }
  }, { long: true }), T);

  it(`Design FULLEST-rates ${width}: two rates, the second refused (DESIGN.md)`, offer(async (w, misses) => {
    const { page } = w, said = "Rate: " + TWO; await startRate(w); await newRate(page, "GB", "GBP", "1,299", 1); const n = await pressSave(w, said, undefined, 1);
    misses.push(...(await stopped(w, "1,299", said, n, 1)).map(m => `FULLEST-rates ${width}, second Rate: ${m}`)); await middle(rateBox(page, 1)); await shot(page, "FULLEST-rates");
    for (const nth of [0, 1]) { await middle(rateBox(page, nth)); const cut = await notWhole(rateBox(page, nth)); if (cut) misses.push(`FULLEST-rates ${width}: Rate ${nth + 1}: ${cut}`); }
    if (await within(async () => (await redLines(page)).includes(said), 200)) for (const it of await page.getByText(said, { exact: true }).filter({ visible: true }).all()) { await middle(it); const cut = await notWhole(it); if (cut) misses.push(`FULLEST-rates ${width}: a line: ${cut}`); }
  }), T);
});
