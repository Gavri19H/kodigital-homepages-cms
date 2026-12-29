// T342.2 and T342.4: Keys and test, Payment, the list of product offers. What a press does; the design cases stand in dyn-t342-b-design.
import { describe, expect, it } from "vitest";
import { FOLDS, fold, forecastAddress, showPayment } from "./helpers/dyn-t283-payment";
import { addRate } from "./helpers/dyn-t242-offer";
import { nap, pressSave, rateBox } from "./helpers/dyn-t275-number";
import { LISTS, choose, menuFaults, openList, openMenu, read, rowOf, trial, until } from "./helpers/dyn-t233-pick";
import { ADDRESS, atChoice, inNew, keyboardAt, saveNew, NAMES, N, OWN, cards, checkButton, dates, forecast, answers, idTable, inOffer, LONG_PLAN, old, oneLine, opensWhole, REASON, keyRows, keysFor, pick, redLines, row, sayer, newForecast, pickNew, showNewForecast, showForecast, showKeys, statusOf, tableFits, touchOn, times, within, type Any } from "./helpers/dyn-t342-b";

const T = 100_000, SHARED = "Shared key · ends in ture";
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  it(`T342.2 line 1 names ${width}`, inOffer("offer-keys", "T342.2 line 1 names", width, async ({ page }, say) => {
    await showKeys(page);
    for (const set of ["Test", "Live"] as const) {
      await keysFor(page, set); const rows = await keyRows(page), n = await times(page, NAMES);
      say(`${set}: the names`, N(NAMES), rows.map(r => r.name), N(rows.map(r => r.name)) === N(NAMES));
      say(`${set}: each name once`, "1 each", n, n.every(x => x[1] === 1));
      say(`${set}: the lonely name above the card`, "gone", await times(page, ["Publishable key"]), (await times(page, ["Publishable key"]))[0]![1] === 0);
      say(`${set}: the lines of the keys`, N([SHARED, SHARED, "Not set"]), rows.map(r => r.status), N(rows.map(r => r.status)) === N([SHARED, SHARED, "Not set"]));
      say(`${set}: each on one line`, "1", rows.map(r => r.lines), rows.length === 3 && rows.every(r => r.lines === 1));
    }
  }), T);
  it(`T342.2 line 1 date ${width}`, inOffer("offer-keys", "T342.2 line 1 date", width, async ({ page }, say) => {
    await showKeys(page); const r = (await keyRows(page))[0]!, none = await dates(page);
    say("the date before pointing", "no date in sight", none, none === 0); say("pointing", "a title with the date", r.title, /20\d\d/.test(r.title));
    await statusOf(page, 0).click(); say("a press on the line", "the date in sight", await dates(page), await within(async () => await dates(page) > none, 1500));
    await page.reload(); await showKeys(page); const start = await dates(page); await row(page, 0).locator("input").click(); let there = false;
    for (let i = 0; i < 2 && !there; i++) { await page.keyboard.press("Tab"); there = await page.evaluate("/^\\s*(Set|Shared key)\\b/.test(document.activeElement.innerText||'')") as boolean; }
    say("Tab from the box", "the focus on the line of the key", there, there); if (there) await page.keyboard.press("Enter");
    say("Enter", "the date in sight", await dates(page), there && await within(async () => await dates(page) > start, 1500));
  }), T);
  it(`T342.2 line 1 own ${width}`, inOffer("offer-keys", "T342.2 line 1 own", width, async ({ page }, say) => {
    await showKeys(page); await keysFor(page, "Test"); await row(page, 0).locator("input").fill(OWN); await row(page, 0).getByRole("button", { name: "Save key" }).click();
    const own = async () => (await keyRows(page))[0]!; await within(async () => /1234/.test((await own()).status), 5000);
    say("Save key", "Set · ends in 1234, one line", await own(), (await own()).status === "Set · ends in 1234" && (await own()).lines === 1);
    await page.reload(); await showKeys(page); await keysFor(page, "Test"); say("reload", "Set · ends in 1234", (await own()).status, (await own()).status === "Set · ends in 1234");
    await keysFor(page, "Live"); say("Live", SHARED, (await own()).status, (await own()).status === SHARED);
    await keysFor(page, "Test"); await row(page, 0).getByRole("button", { name: "Remove key" }).click(); await within(async () => !/1234/.test((await own()).status), 5000);
    await page.reload(); await showKeys(page); await keysFor(page, "Test"); say("Remove key, reload", SHARED, (await own()).status, (await own()).status === SHARED);
  }), T);
  it(`T342.2 line 2 check ${width}`, inOffer("offer-keys", "T342.2 line 2 check", width, async ({ page }, say) => {
    await showKeys(page); const name = (await checkButton(page).innerText()).trim(); say("the button", "Check IDs", name, name === "Check IDs");
    await checkButton(page).focus(); await page.keyboard.press("Enter"); await within(async () => (await idTable(page))?.rows.length, 6000); const t = await idTable(page);
    if (!say("Enter on it", "a table with one result", t?.rows.length ?? 0, t?.rows.length === 1)) return;
    say("the heads (DESIGN.md, The one table)", "9.5px 700, faint, no ground", t.heads, t.heads.every((h: Any) => h.size === "9.5px" && h.weight === "700" && h.colour === "rgb(138, 147, 163)" && h.white));
    say("the rows", "white, no stripes", t.rows.map((r: Any) => r.white), t.rows.every((r: Any) => r.white));
    say("the cells", "11.5px", t.rows[0].cells.map((c: Any) => c.size), t.rows[0].cells.every((c: Any) => c.size === "11.5px"));
    await tableFits(page, say, 1); say("the table", "inside the window", t.wide, t.wide);
    say("head and cell (decision 28: a fold starts with its arrow)", "one left edge", [t.heads.map((h: Any) => h.left), t.rows[0].cells.map((c: Any) => c.left)], t.rows[0].cells.every((c: Any, i: number) => Math.abs(c.left - t.heads[i]?.left) <= 1));
    const at = await page.evaluate("(document.activeElement.innerText||document.activeElement.tagName).trim()") as string; if (at === name) say("the focus after the press", name, at, true); else old("offer-keys", `T342.2 line 2 check ${width}`, "the focus after the press", at, "the keyboard is lost after Check IDs, on the version before as well (decision 18)");
  }), T);
  it(`T342.2 line 3 cards ${width}`, inOffer("offer-payment", "T342.2 line 3 cards", width, async ({ page }, say) => {
    const LABELS = "Purchase labels", END = 9;
    await showPayment(page); const shut = await cards(page), ref = shut[0]!, near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;
    for (const c of shut) say(`${c.name}, closed`, `a card like Currency display: ${ref.look}, ${Math.round(ref.bottom - ref.top)} px high`, [c.card, c.look, Math.round(c.bottom - c.top)], c.card && c.look === ref.look && c.left === ref.left && near(c.bottom - c.top, ref.bottom - ref.top));
    const gaps = shut.slice(1).map((c, i) => Math.round((c.top - shut[i]!.bottom) * 10) / 10); say("between the cards", "one gap", gaps, gaps.every(g => near(g, gaps[0]!)));
    for (const f of FOLDS) await fold(page, f); const open = await cards(page), forecastCard = open.find(c => c.name === "Value forecast")!, row = forecastCard.rows.find(r => r[0] === "Cache seconds")?.[1] ?? NaN;
    for (const c of open.filter(c => c.name !== LABELS)) say(`${c.name}, its end`, `${END} px`, c.end, near(c.end, END));
    old("offer-payment", `T342.2 line 3 cards ${width}`, `${LABELS}, its end`, open.find(c => c.name === LABELS)?.end, "a table of its own, as before this batch (decision 13)");
    const rates = await rateBox(page).count(); say("SET-UP: Currency display as it opens", "no rate", rates, rates === 0); await addRate(page).click(); await within(async () => await rateBox(page).count() > 0, 3000);
    const rate = await rateBox(page).count(), filled = (await cards(page)).find(c => c.name === "Currency display")!; say("Currency display with one rate, its end", `${END} px`, [filled.end, rate], rate === 1 && near(filled.end, END));
    for (const c of open.filter(c => c.name !== "Apple Pay domains")) say(`${c.name}, above each name`, `${row} px as above Cache seconds`, c.rows, c.rows.length > 0 && c.rows.every(r => r[1] >= row - 1.5 && r[1] <= row + 4) || c.name === "Purchase labels" && !c.rows.length);
  }), T);
  it(`T342.2 line 4 forecast ${width}`, inOffer("offer-payment", "T342.2 line 4 forecast", width, async (w, say) => {
    const { page } = w, name = `T342.2 line 4 forecast ${width}`, is = async (step: string, word: string, closed: boolean, text: string) => { const f = await forecast(page), want = { picked: [word], closed, text }; say(step, N(want), f, N(f) === N(want)); };
    const save = async (step: string) => { const n = await pressSave(w), red = await redLines(page); say(step, "one request, no red line", [n, red], n === 1 && !red.length); };
    const again = async () => { await w.reload(); await showForecast(page); }, kept = async (step: string) => say(step, "the address in the store", N(await w.stored()).includes(ADDRESS), N(await w.stored()).includes(ADDRESS));
    await showForecast(page); await pick(page, "Off"); await is("Off, no address", "Off", true, "");
    await pick(page, "On"); await is("On", "On", false, ""); await forecastAddress(page).fill(ADDRESS);
    await pick(page, "Off"); await is("Off, with an address", "Off", true, ADDRESS); await save("Save with Off"); await kept("Save with Off"); await again(); await is("reload", "Off", true, ADDRESS);
    await pick(page, "On"); await is("On after the reload", "On", false, ADDRESS); await save("Save with On"); await again(); await is("reload with On", "On", false, ADDRESS);
    await pick(page, "Offer forecast"); await is("Offer forecast", "Offer forecast", true, ADDRESS); await save("Save with Offer forecast"); await again(); old("offer-payment", name, "reload with Offer forecast", await forecast(page), "Offer forecast drops the address on Save (decision 17)");
    await pick(page, "On"); await forecastAddress(page).fill(ADDRESS); await pick(page, "Off"); await is("Off again", "Off", true, ADDRESS);
    const on = page.getByRole("group", { name: "Payment value forecast", exact: true }).filter({ visible: true }).getByText("On", { exact: true });
    if (await on.count()) { await on.focus(); await page.keyboard.press("Space"); await is("Space on ‘On’", "On", false, ADDRESS); const at = await page.evaluate("document.activeElement.innerText||document.activeElement.value||document.activeElement.tagName") as string; say("the focus after Space", "On", at, /^\s*on\s*$/i.test(at)); }
  }), T);
  it(`T342.2 line 4 repair ${width}`, inOffer("offer-payment", "T342.2 line 4 repair", width, async (w, say) => {
    const { page } = w; await showForecast(page); await pick(page, "On"); await forecastAddress(page).fill("nonsense"); await pick(page, "Off"); const before = N(await w.stored()), n = await pressSave(w), red = await redLines(page);
    say("a wrong address in the closed box, Save", "refused with its sentence, nothing sent", [n, red], n === 0 && red.some(t => t.startsWith("Payment forecast address: ")));
    const at = await keyboardAt(page);
    say("the keyboard after the refusal (decision 23)", "at the choice Off / On", at, atChoice(at));
    say("the store", "as before", N(await w.stored()) === before, N(await w.stored()) === before); if (!await forecastAddress(page).isVisible()) await fold(page, "Payment settings");
    await pick(page, "On"); const f = await forecast(page); say("On", "open for repair, the text kept", f, !f.closed && f.text === "nonsense");
    await forecastAddress(page).fill(ADDRESS); await pick(page, "Off"); const m = await pressSave(w); say("repaired, Save", "one request, stored", [m, N(await w.stored()).includes(ADDRESS)], m === 1 && N(await w.stored()).includes(ADDRESS));
  }), T);

  it(`T342.2 line 4 new offer ${width}`, inNew("offer-new", "T342.2 line 4 new offer", width, async (w, say) => {
    const { page } = w, writes = () => [...w.sent, ...w.others], sent = writes().length;
    await page.locator('[data-l8-issue-path="payment_settings"] > details:not([open]) > summary').click();
    if (!await showNewForecast(page)) { const names = await page.evaluate(`[...document.querySelectorAll("input, select, textarea")].filter(e => e.checkVisibility()).map(e => e.name || e.getAttribute("aria-label") || e.id)`); say("the choice Off / On of the forecast in a new offer", "there", names, false); return; }
    await pickNew(page, "On"); await forecastAddress(page).fill("nonsense"); await pickNew(page, "Off");
    await saveNew(page).first().click(); await nap(1500); const red = await redLines(page), at = await keyboardAt(page), f = await newForecast(page), now = writes().slice(sent), here = new URL(page.url()).pathname.endsWith("/new");
    say("a wrong address in the closed box, Save offer", "refused by the page with its sentence, nothing sent", { now, red, here }, !now.length && here && red.some(t => t.startsWith("Payment forecast address: ")));
    say("the keyboard after the refusal (decision 23)", "at the choice Off / On", at, atChoice(at)); say("the choice and the address", "Off, closed, the typed address kept", f, N(f) === N({ picked: ["Off"], closed: true, text: "nonsense" }));
    await pickNew(page, "On"); await forecastAddress(page).fill(ADDRESS); await pickNew(page, "Off"); const from = w.sent.length; await saveNew(page).first().click(); await within(async () => !new URL(page.url()).pathname.endsWith("/new"), 12_000);
    say("repaired, Save offer", "one new offer sent, taken by the server", { sent: w.sent.length - from, refused: w.refused, at: new URL(page.url()).pathname.replace(/lgpo_\w+/, "lgpo_…") }, w.sent.length - from === 1 && !w.refused && !new URL(page.url()).pathname.endsWith("/new"));
  }), T);
  it(`T342.2 leave keys ${width}`, inOffer("offer-keys", "T342.2 leave keys", width, async (w, say) => {
    const { page } = w; await showForecast(page); await pick(page, "On"); await forecastAddress(page).fill(ADDRESS); const offer = N(await w.stored());
    await showKeys(page); await keysFor(page, "Test"); const box = row(page, 0).locator("input"), save = row(page, 0).getByRole("button", { name: "Save key" }), was = w.others.length;
    await page.route("**/dyn/vault/**", r => r.fulfill({ status: 400, contentType: "application/json", body: "{}" })); await box.fill(OWN); await save.click(); await nap(1200);
    const no = (await keyRows(page))[0]!; say("Save key, refused", "what was typed stays, no 1234 on the line", [await box.inputValue() === OWN, no.status], await box.inputValue() === OWN && !/ends in 1234/.test(no.status));
    await page.unroute("**/dyn/vault/**"); await save.click(); await within(async () => /1234/.test((await keyRows(page))[0]!.status), 5000);
    say("Save key again", "ends in 1234", (await keyRows(page))[0]!.status, /^Set · ends in 1234/.test((await keyRows(page))[0]!.status));
    const put = w.others.slice(was); say("what was sent", "two PUT for test_stripe_secret_key", put, put.length === 2 && put.every(p => /^PUT .*\/test_stripe_secret_key$/.test(p)));
    say("the offer in the store", "as before, its Save not pressed", N(await w.stored()) === offer, N(await w.stored()) === offer);
    const asked: string[] = []; page.on("request", r => { if (/id-check/.test(r.url())) asked.push(r.method() + " " + new URL(r.url()).pathname.replace(/lgpo_\w+/, "ID")); });
    await checkButton(page).click(); await within(async () => (await idTable(page))?.rows.length, 6000); say("the ID check asks", "GET …/ID/id-check once", asked, asked.length === 1 && /^GET .*\/offers\/ID\/id-check$/.test(asked[0]!));
    say("the test link", "one of each", await times(page, ["Force this offer", "Test link"]), (await times(page, ["Force this offer", "Test link"])).every(x => x[1] === 1));
    await showForecast(page); const f = await forecast(page); say("the typed address of the offer", "still there", f, f.text === ADDRESS && f.picked[0] === "On");
  }), T);
  it(`T342.2 leave answers ${width}`, inOffer("offer-payment", "T342.2 leave answers", width, async (w, say) => {
    const { page } = w, red = () => redLines(page), LOST = "Save not confirmed. Try again."; await showForecast(page); await pick(page, "On"); await forecastAddress(page).fill(ADDRESS); const before = N(await w.stored());
    w.hold(async () => new Response("{}", { status: 400 })); await pressSave(w); say("refused", "Not saved. Try again.", await red(), (await red()).includes("Not saved. Try again."));
    say("refused, the page and the store", "typed stays, nothing stored", [(await forecast(page)).text, N(await w.stored()) === before], (await forecast(page)).text === ADDRESS && N(await w.stored()) === before);
    w.hold(async () => new Response("{}", { status: 503 })); await pressSave(w); say("a 503", LOST, await red(), (await red()).includes(LOST) && N(await w.stored()) === before);
    await pressSave(w); say("the next press", "stored, no red line", await red(), !(await red()).length && N(await w.stored()).includes(ADDRESS));
    await forecastAddress(page).fill(ADDRESS + "2"); w.hold(async run => { await run(); return null; }); await pressSave(w); await nap(1500); await w.reload(); await showForecast(page);
    const f = await forecast(page); say("stored, the answer lost, reload", "the new address, no red line", [f, await red()], f.text === ADDRESS + "2" && !(await red()).length);
  }), T);
  it(`T342.2 leave offline ${width}`, inOffer("offer-payment", "T342.2 leave offline", width, async (w, say) => {
    const { page } = w, LOST = "Save not confirmed. Try again."; await showForecast(page); await pick(page, "On"); await forecastAddress(page).fill(ADDRESS); const before = N(await w.stored());
    await page.route("**/api/**", r => r.abort()); await pressSave(w); await nap(1500); say("no connection", LOST, await redLines(page), (await redLines(page)).includes(LOST) && N(await w.stored()) === before);
    await page.unroute("**/api/**"); await nap(2500); say("the connection is back, nothing pressed", "the line stays, what was typed too", [await redLines(page), (await forecast(page)).text], (await redLines(page)).includes(LOST) && (await forecast(page)).text === ADDRESS);
    const n = await pressSave(w); say("the next press", "one request, stored, no red line", [n, await redLines(page)], n === 1 && !(await redLines(page)).length && N(await w.stored()).includes(ADDRESS));
    await forecastAddress(page).fill(ADDRESS + "2"); const sent = w.sent.length; w.hold(async run => { await run(); return null; }); await pressSave(w); await nap(1500); await pressSave(w);
    say("stored, the answer lost, pressed again", "stored as typed, no red line after the second press (decision 19)", [w.sent.length - sent, (await forecast(page)).text, await redLines(page)], (await forecast(page)).text === ADDRESS + "2" && !(await redLines(page)).length && N(await w.stored()).includes(ADDRESS + "2"));
  }), T);
  it(`T342.2 leave key answers ${width}`, inOffer("offer-keys", "T342.2 leave key answers", width, async ({ page }, say) => {
    await showKeys(page); await keysFor(page, "Test"); const box = row(page, 0).locator("input"), other = (await keyRows(page))[1]!.status;
    for (const [what, status, line] of [["refused", 400, "Could not save the key. Try again."], ["a 500", 500, "Could not save the key. Try again."], ["no connection", 0, "No answer from the server. Reload the offer to see whether the key is saved."]] as const) {
      await page.route("**/dyn/vault/**", r => status ? r.fulfill({ status, contentType: "application/json", body: "{}" }) : r.abort()); await box.fill(OWN); await row(page, 0).getByRole("button", { name: "Save key" }).click(); await within(async () => (await redLines(page)).includes(line), 5000);
      say(`Save key, ${what}`, line, await redLines(page), N(await redLines(page)) === N([line])); say(`${what}, the box`, "the typed key stays", await box.inputValue() === OWN, await box.inputValue() === OWN);
      say(`${what}, the next key's line`, other, (await keyRows(page))[1]!.status, (await keyRows(page))[1]!.status === other); await page.unroute("**/dyn/vault/**"); }
  }), T);
  it(`T342.2 leave address ${width}`, inOffer("offer-keys", "T342.2 leave address", width, async ({ page }, say) => {
    await showKeys(page); const at = await page.evaluate("[...document.querySelectorAll('[data-insp-control]')].filter(e=>/publishable/i.test(e.getAttribute('data-insp-control'))).map(e=>[e.getAttribute('data-insp-control'),e.getBoundingClientRect().height>0])") as [string, boolean][];
    say("the address of ‘Publishable key’", "on the page, on a control in sight", at, at.some(a => /\/publishable-key$/.test(a[0]) && a[1]));
  }), T);
  it(`T342.2 line 2 answers ${width}`, inOffer("offer-keys", "T342.2 line 2 answers", width, async (w, say) => {
    const { page } = w; await answers(w); const touch = width === 390 ? await touchOn(page) : null; await page.reload(); await showKeys(page); await checkButton(page).click(); await within(async () => (await idTable(page))?.rows.length >= 5, 6000); const t = await idTable(page), cells = (t?.rows ?? []).flatMap((r: Any) => r.cells) as Any[];
    if (!say("five answers", "five results, the long name", [t?.rows.length ?? 0, cells[0]?.t], t?.rows.length === 5 && N(cells.map(c => c.t + c.title)).includes(LONG_PLAN))) return;
    const words = t.rows.map((r: Any) => r.cells.map((c: Any) => c.t).join(" | ")); say("not found, not checked", "said in their rows", words, [1, 2].every(i => /not found/i.test(words[i])) && [3, 4].every(i => /not checked/i.test(words[i])));
    await tableFits(page, say, 5); say("the long reason", "in the text or the title", N(cells.map(c => c.t + c.title)).includes(REASON), N(cells.map(c => c.t + c.title)).includes(REASON));
    await opensWhole(page, say, 1, touch); say("the table", "inside the window", t.wide, t.wide);
  }), T);
  if (width === 1280) it("T342.2 widths between", inOffer("offer-keys", "T342.2 widths", width, async ({ page }, say) => {
    await showKeys(page); await checkButton(page).click(); await within(async () => (await idTable(page))?.rows.length, 6000);
    for (const w of [641, 768, 900, 1024]) { await page.setViewportSize({ width: w, height: 900 }); await nap(400); const o = await oneLine(page), lines = (await keyRows(page)).map(r => [r.status, r.lines]), broken = [...o.names, ...lines, ...o.table, ...(o.button ? [o.button] : [])].filter((x: Any) => x[1] !== 1);
      say(`${w}: names, lines, button, table`, "one line each", broken, o.names.length === 3 && lines.length === 3 && !!o.button && o.table.length >= 6 && !broken.length); say(`${w}: past the edge`, "nothing", o.past, !o.past.length); }
  }), T);
  it(`T342.2 leave domains ${width}`, inOffer("offer-payment", "T342.2 leave domains", width, async ({ page }, say) => {
    await showPayment(page); await fold(page, "Apple Pay domains"); const all = ["Sites", "Site", "File", "File text from Stripe"], n = await times(page, all);
    say("what opens inside Apple Pay domains", all.join(", "), n, n.every(x => x[1] >= 1));
  }), T);

  const list = (name: string, run: (w: Any, say: ReturnType<typeof sayer>) => Promise<void>) => it(`${name} ${width}`, async () => {
    const mine: string[] = [], say = sayer("offers-list", `${name} ${width}`, mine);
    const bad = await trial(width, async w => { try { await run(w, say); } catch (error) { say("the case runs to its end", "no error", String(error).slice(0, 400), false); } }); expect([...mine, ...bad], mine.join("\n")).toEqual([]);
  }, T);
  const LOOK = ["size", "weight", "colour", "over", "line", "corner", "h", "l", "t"], part = (b: Any) => b && Object.fromEntries(LOOK.filter(k => b[k] !== undefined && b[k] !== null).map(k => [k, typeof b[k] === "number" ? Math.round(b[k]) : b[k]]));
  const create = (w: Any, word: string) => w.p.locator("main").locator("a:visible, button:visible, summary:visible").filter({ hasText: word }).first().evaluate((e: Any) => { const s = (globalThis as Any).getComputedStyle(e), r = e.getBoundingClientRect(); return [s.fontSize, s.fontWeight, s.color, s.backgroundColor, s.borderRadius, Math.round(r.height), Math.round(r.top)].join(" "); });
  list("T342.4 line 1 look", async (w, say) => {
    const a = await openList(w, "offers"), button = await create(w, "+ New offer"), b = await openList(w, "products"), mine = await create(w, "+ New product offer");
    say("the name", N(part(a.title)), part(b.title), N(part(a.title)) === N(part(b.title))); say("the button", button, mine, button === mine);
    say("the search", N(part(a.search)), part(b.search), N(part(a.search)) === N(part(b.search)));
    const want = part(a.filters[0].box); delete want.l; delete want.t;
    b.filters.forEach((f: Any, i: number) => { const got = part(f.box); delete got.l; delete got.t; say("the filter " + LISTS.products.filters[i]!.words[0], N(want), got, N(want) === N(got)); });
  });
  list("T342.4 line 2 filters", async (w, say) => {
    const start = await openList(w, "products"), count = (s: Any) => parseInt(s.count.text); say("the row", width === 1280 ? "bars" : "lists", rowOf("products", start), start.filters.every((f: Any) => !!f.bar.length === (width === 1280)));
    for (const [i, filter] of LISTS.products.filters.entries()) {
      const all = filter.words[0]!; let sum = 0;
      if (width === 390) { const s = await openMenu(w, "products", i), bad = menuFaults("products", i, s, all, ""), b = s.filters[i].box; say(`${all}, opened`, "the menu under its button, whole", bad, !bad.length); const m = s.filters[i].menu, q = s.search; say(`${all}, its menu`, "the search uncovered", m && [m.t, q.b].map(Math.round), !!m && !(m.t < q.b && m.b > q.t && m.l < q.r && m.r > q.l)); const seen = await w.p.evaluate(`(()=>{const e=document.elementFromPoint(${(b.l + b.r) / 2},${(b.t + b.b) / 2});return (e.innerText||e.value||"").trim()+" "+!!e.closest("[open],[aria-expanded=true]")})()`) as string;
        say(`${all}, its button`, "in sight and marked as open", seen, seen.includes(all) && seen.endsWith("true")); await w.p.keyboard.press("Escape"); await nap(200); if ((await read(w, "products")).filters[i].menu) await openList(w, "products"); }
      for (const word of filter.words.slice(1)) { await choose(w, "products", i, word); const s = await until(w, "products", word + " picked", q => q.filters[i].picked[0] === word && q.count); sum += count(s);
        say(`pick ${word}`, "its offers alone, their number on top", [s.count.text, s.names], s.names.length === Math.min(25, count(s)) && s.names.every((x: string) => start.names.includes(x) || count(start) > 25));
        const field = ["provider", "mode", "status"][i]!, own = await w.p.evaluate(`(async()=>{const ids=[...new Set([...document.querySelectorAll('a[href*=lgpo_]')].filter(e=>e.getBoundingClientRect().height).map(e=>e.href.match(/lgpo_\\w+/)[0]))];return Promise.all(ids.map(async id=>{const o=await (await fetch('/api/admin/leadgen/dyn/l8/offers/'+id)).json();return o.name+': '+o.${field}}))})()`) as string[];
        say(`pick ${word}, the offers' own ${field}`, `${word} each`, own, own.length === s.names.length && own.every(o => o.toLowerCase().endsWith(": " + word.toLowerCase()))); }
      say(`${all}: the choices together`, `${count(start)} offers`, sum, sum === count(start) || i === 2 && sum >= count(start)); await openList(w, "products");
    }
  });
});
