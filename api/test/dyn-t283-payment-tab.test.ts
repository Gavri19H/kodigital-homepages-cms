import { describe, it } from "vitest";
import { keepBreaks, look, openWorld, print, saveButton, toTop, type World } from "./helpers/dyn-t244-offer";
import { lineCount, middle, notWhole, shot } from "./helpers/dyn-t258-new-offer";
import { pressSave, showRates, startRate, tellAll, typeKeys } from "./helpers/dyn-t275-number";
import {
  COMMON, FOLDS, IDS_HINT, N, QUOTE_HINT, REFUSED, all, choose, dots, edge, fold, foldNames, forecastAddress, ids, isOpen, kept, older, picked, plantAll,
  redLines, refuse, settingsNow, showPayment, tabNow, template, title, within, type Screen,
} from "./helpers/dyn-t283-payment";

// T283: on a saved product offer the tab Payment opens with the common settings alone; its rare ones stand in Payment settings, in short words.
const T = 120_000, IDS = "buyer_1, Buyer-2";
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const offer = (row: string, run: (w: World, miss: (bad: string) => void) => Promise<void>) => async () => {
    const w = await openWorld(width), misses: string[] = [], miss = (bad: string) => { misses.push(`${row} ${width}: ${bad}`); };
    try { await showPayment(w.page); await run(w, miss); } catch (error) { miss("the trial ended early: " + String(error).slice(0, 400)); } finally { await w.close(); }
    tellAll(misses);
  };
  const near = (seen: number | null | undefined, want: number) => typeof seen === "number" && Math.abs(seen - want) <= 1;

  it("T283.1 row 1 Payment opens with the common settings, then six closed folds [S0:OFFER-TEST-USERS-FOLD]", offer("T283.1 row 1", async (w, miss) => {
    const now = await tabNow(w.page), want = [...COMMON, ...FOLDS];
    if (now.order.join() !== want.join()) miss(`from top to bottom ${N(now.order)} instead of ${N(want)}`);
    if (now.folds.length !== 6) miss(`${now.folds.length} folds instead of six: ${N(now.folds)}`);
    if (now.open.length) miss(`open folds ${N(now.open)}`);
    if (now.ids) miss("Test user IDs is in sight"); if (now.hint.length) miss(`its hint is in sight: ${N(now.hint)}`);
  }), T);

  it("T283.1 row 2 Payment settings and Value forecast: words, kinds and gaps [S0:OFFER-PAYMENT-SETTINGS-WORDS, S0:FORECAST-LABELS]", offer("T283.1 row 2", async (w, miss) => {
    const { page } = w, three = ["Provider default", "Embedded checkout", "Redirect to PayPro"]; await fold(page, "Payment settings"); const s = await settingsNow(page);
    if (s.first?.[0] !== "Fallback offer" || !near(s.first?.[1], 9)) miss(`under the title stands ${N(s.first)} px instead of Fallback offer 9 px`);
    if (width === 1280 ? N(s.bar?.words) !== N(three) || s.bar?.rows !== 1 || !!s.list : N(s.list) !== N(three) || !!s.bar) miss(`PayPro delivery is bar ${N(s.bar)}, list ${N(s.list)} instead of one ${width === 1280 ? "bar" : "list"} of ${N(three)}`);
    const says = await picked(page, "PayPro delivery"); if (N(says) !== N(["Provider default"])) miss(`PayPro delivery says ${N(says)}`);
    const from = s.names.indexOf("PayPro delivery"), next = s.names.slice(from, from + 4), want = ["PayPro delivery", "Test user IDs", IDS_HINT, "PayPro page template"];
    if (from < 0 || N(next) !== N(want)) miss(`from PayPro delivery on ${N(next)} instead of ${N(want)}`);
    if (!near(s.under, 6) || N(s.hints) !== N([IDS_HINT])) miss(`the hint under Test user IDs: ${N(s.under)} px, words ${N(s.hints)}, instead of 6 px, ${N(IDS_HINT)}`);
    if (s.quote[0]?.[0] !== QUOTE_HINT) miss(`below the quote list ${N(s.quote)} instead of ${N(QUOTE_HINT)}`);
    await fold(page, "Value forecast"); const names = await foldNames(page, "Value forecast"), four = ["Use forecast", "Forecast address", "Cache seconds", "Longest wait (ms)"];
    if (N(names.filter(t => four.includes(t))) !== N(four)) miss(`Value forecast names ${N(names)} instead of ${N(four)}`);
  }), T);

  it("T283.1 row 3 Test user IDs and PayPro delivery are saved, changed, taken back and emptied [S0:OFFER-TEST-USERS-FOLD]", offer("T283.1 row 3", async (w, miss) => {
    const { page } = w, stored = async () => { const o = await w.stored(); return { ids: kept(o, "test_user_ids"), delivery: kept(o, "paypro").flatMap(p => kept(p, "delivery")) }; };
    const save = async (why: string) => { const n = await pressSave(w); if (n !== 1) miss(`${why}: ${n} requests instead of one`); if (!/Saved\./.test(await page.locator("body").innerText())) miss(`${why}: no ‘Saved.’, red lines ${N(await redLines(page))}`); };
    const again = async () => { await w.reload(); await showPayment(page); await fold(page, "Payment settings"); };
    await fold(page, "Payment settings"); await typeKeys(page, ids(page), IDS); await choose(page, "PayPro delivery", "Redirect to PayPro");
    if (!await within(() => template(page).isEnabled(), 3000)) miss("PayPro page template is closed after the choice");
    else { await typeKeys(page, template(page), "t283"); const took = await template(page).inputValue(); if (took !== "t283") miss(`PayPro page template takes ${N(took)} instead of t283`); await typeKeys(page, template(page), ""); }
    await save("first SAVE"); const first = await stored();
    if (N(first) !== N({ ids: [["buyer_1", "Buyer-2"]], delivery: ["redirect"] })) miss(`stored ${N(first)} instead of two IDs and redirect`);
    await again(); const seen = [await ids(page).inputValue(), await picked(page, "PayPro delivery")];
    if (N(seen) !== N([IDS, ["Redirect to PayPro"]])) miss(`after the reload ${N(seen)}`);
    if (await dots(page)) miss("the unsaved dot stands there after the reload");
    await typeKeys(page, ids(page), "other"); if (!await within(async () => await dots(page) === 1, 3000)) miss(`‘other’ brings ${await dots(page)} unsaved dots instead of one`);
    await typeKeys(page, ids(page), IDS); if (!await within(async () => await dots(page) === 0, 3000)) miss("the old words don't take the unsaved dot away");
    await typeKeys(page, ids(page), ""); await choose(page, "PayPro delivery", "Provider default"); await save("last SAVE"); await again();
    const last = await stored(), end = [await ids(page).inputValue(), await picked(page, "PayPro delivery")];
    if (last.ids.length || last.delivery.length) miss(`at the end still stored: ${N(last)}`);
    if (N(end) !== N(["", ["Provider default"]])) miss(`at the end the page shows ${N(end)}`);
  }), T);

  it("T283.1 row 4 a wrong Payment forecast address in the closed fold is refused at its box [S0]", offer("T283.1 row 4", async (w, miss) => {
    const { page } = w, n = await refuse(w, true); if (n) miss(`${n} request(s) sent instead of none`);
    if (!await isOpen(page, "Payment settings")) { miss(`Payment settings stays closed, red lines ${N(await redLines(page))}`); return; }
    const s = await look(page, forecastAddress(page), REFUSED), hidden = await notWhole(forecastAddress(page));
    if (!s.focus) miss("the box has no focus"); if (s.value !== "nonsense") miss(`the box holds ${N(s.value)}`); if (hidden) miss("the box is not in sight: " + hidden);
    if (!s.under) miss("no line under the box"); if (!s.atSave) miss("no line on top");
    if (s.copies.length !== 2) miss(`‘${REFUSED}’ stands ${s.copies.length} times instead of 2, red lines ${N(await redLines(page))}`);
  }), T);

  const plus = (page: World["page"]) => page.locator('button[data-dyn-var-target="l8-predicted_value_var"]:visible').first();
  const design = (screen: Screen, open: (w: World) => Promise<void>, pictures: (w: World) => Promise<void>) =>
    it(`Design ${screen} ${width}: Layout, One place, Words, Controls, Look, Minimal, Phone and computer, Clear (DESIGN.md)`, offer(`Design ${screen}`, async (w, miss) => {
      const { page } = w; await open(w); await pictures(w); await older(page, screen);
      for (const f of await all(page, screen)) miss(`${f.rule}: ${f.says}`);
      await keepBreaks(async () => { for (const m of await plantAll(page, screen)) miss(m); });
    }), T);
  design("offer-payment", async () => {}, async ({ page }) => { await toTop(page); await shot(page, "offer-payment"); });
  design("offer-payment-settings", ({ page }) => fold(page, "Payment settings"), async ({ page }) => {
    await edge(title(page, "Payment settings"), "start"); await shot(page, "offer-payment-settings"); await edge(plus(page), "end"); await shot(page, "offer-payment-settings-end"); });
  design("offer-payment-forecast", ({ page }) => fold(page, "Value forecast"), async ({ page }) => { await edge(title(page, "Value forecast"), "start"); await shot(page, "offer-payment-forecast"); });
  design("offer-payment-rates", async w => { await startRate(w); await w.reload(); await showRates(w.page); }, async ({ page }) => { await edge(title(page, "Currency display"), "start"); await shot(page, "offer-payment-rates"); });

  it(`Design FULLEST ${width}: two test IDs, Redirect to PayPro, the forecast address refused (DESIGN.md)`, offer("FULLEST", async (w, miss) => {
    const { page } = w; await fold(page, "Payment settings"); await typeKeys(page, ids(page), IDS); await choose(page, "PayPro delivery", "Redirect to PayPro"); await refuse(w, false);
    if (!(await redLines(page)).includes(REFUSED)) miss(`the address is not refused, red lines ${N(await redLines(page))}`);
    await middle(forecastAddress(page)); await shot(page, "FULLEST"); await edge(plus(page), "end"); await shot(page, "FULLEST-end");
    for (const line of await page.getByText(REFUSED, { exact: true }).filter({ visible: true }).all()) {
      await middle(line); const cut = await notWhole(line), n = await lineCount(line); if (cut) miss("a red line: " + cut); if (n > (width === 390 ? 2 : 1)) miss(`a red line on ${n} lines`); }
    for (const box of [ids(page), forecastAddress(page), plus(page), saveButton(page)]) { await middle(box); const cut = await notWhole(box); if (cut) miss("a box: " + cut); }
    for (const f of await all(page, "offer-payment-settings", REFUSED)) miss(`${f.rule}: ${f.says}`);
  }), T);

  it(`Design FULLEST-folds ${width}: all six folds open, nothing cut, no sideways scrolling (DESIGN.md)`, offer("FULLEST-folds", async (w, miss) => {
    const { page } = w; for (const name of FOLDS) await fold(page, name);
    for (const f of await all(page, "offer-payment")) if (f.rule === "Phone and computer") {
      // These two folds are left out by the plan owner: what stands in them is written down.
      if (/inside (Purchase labels|Apple Pay domains):/.test(f.says)) print(`T283 | OLDER | FULLEST-folds ${width} | ${f.rule} | ${f.says}`); else miss(`${f.rule}: ${f.says}`);
    }
    // One picture of all six: the window is as high as they need.
    await page.setViewportSize({ width, height: 3200 }); await toTop(page); const end = await title(page, "Static labels").locator("..").boundingBox();
    await page.setViewportSize({ width, height: Math.ceil(end!.y + end!.height + 40) }); await toTop(page); await shot(page, "FULLEST-folds");
  }), T);
});
