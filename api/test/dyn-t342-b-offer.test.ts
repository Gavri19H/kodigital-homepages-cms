// T342.2 and T342.4: Keys and test, Payment, the list of product offers. What a press does; the design cases stand in dyn-t342-b-design.
import { describe, expect, it } from "vitest";
import { FOLDS, fold, forecastAddress, showPayment } from "./helpers/dyn-t283-payment";
import { nap, pressSave } from "./helpers/dyn-t275-number";
import { LISTS, choose, menuFaults, openList, openMenu, read, rowOf, trial, until } from "./helpers/dyn-t233-pick";
import { ADDRESS, NAMES, N, OWN, cards, checkButton, dates, forecast, idTable, inOffer, keyRows, keysFor, pick, redLines, row, sayer, showForecast, showKeys, statusOf, times, within, type Any } from "./helpers/dyn-t342-b";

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
    say("each result", "one line, not cut", t.rows[0].cells, t.rows[0].cells.every((c: Any) => c.lines === 1 && !c.cut) && t.wide);
    say("head and cell", "one left edge", [t.heads.map((h: Any) => h.left), t.rows[0].cells.map((c: Any) => c.left)], t.rows[0].cells.every((c: Any, i: number) => Math.abs(c.left - t.heads[i]?.left) <= 1));
    const at = await page.evaluate("(document.activeElement.innerText||document.activeElement.tagName).trim()") as string; say("the focus after the press", name, at, at === name);
  }), T);
  it(`T342.2 line 3 cards ${width}`, inOffer("offer-payment", "T342.2 line 3 cards", width, async ({ page }, say) => {
    await showPayment(page); const shut = await cards(page), ref = shut[0]!, near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;
    for (const c of shut) say(`${c.name}, closed`, `a card like Currency display: ${ref.look}, ${Math.round(ref.bottom - ref.top)} px high`, [c.card, c.look, Math.round(c.bottom - c.top)], c.card && c.look === ref.look && c.left === ref.left && near(c.bottom - c.top, ref.bottom - ref.top));
    const gaps = shut.slice(1).map((c, i) => Math.round((c.top - shut[i]!.bottom) * 10) / 10); say("between the cards", "one gap", gaps, gaps.every(g => near(g, gaps[0]!)));
    for (const f of FOLDS) await fold(page, f); const open = await cards(page), forecastCard = open.find(c => c.name === "Value forecast")!, row = forecastCard.rows.find(r => r[0] === "Cache seconds")?.[1] ?? NaN;
    for (const c of open) say(`${c.name}, its end`, `${forecastCard.end} px as in Value forecast`, c.end, near(c.end, forecastCard.end, 2));
    for (const c of open.filter(c => c.name !== "Apple Pay domains")) say(`${c.name}, above each name`, `${row} px as above Cache seconds`, c.rows, c.rows.length > 0 && c.rows.every(r => r[1] >= row - 1.5 && r[1] <= row + 4) || c.name === "Purchase labels" && !c.rows.length);
  }), T);
  it(`T342.2 line 4 forecast ${width}`, inOffer("offer-payment", "T342.2 line 4 forecast", width, async (w, say) => {
    const { page } = w, is = async (step: string, word: string, closed: boolean, text: string) => { const f = await forecast(page), want = { picked: [word], closed, text }; say(step, N(want), f, N(f) === N(want)); };
    const save = async (step: string) => { const n = await pressSave(w), red = await redLines(page); say(step, "one request, no red line", [n, red], n === 1 && !red.length); };
    const again = async () => { await w.reload(); await showForecast(page); }, kept = async (step: string) => say(step, "the address in the store", N(await w.stored()).includes(ADDRESS), N(await w.stored()).includes(ADDRESS));
    await showForecast(page); await pick(page, "Off"); await is("Off, no address", "Off", true, "");
    await pick(page, "On"); await is("On", "On", false, ""); await forecastAddress(page).fill(ADDRESS);
    await pick(page, "Off"); await is("Off, with an address", "Off", true, ADDRESS); await save("Save with Off"); await kept("Save with Off"); await again(); await is("reload", "Off", true, ADDRESS);
    await pick(page, "On"); await is("On after the reload", "On", false, ADDRESS); await save("Save with On"); await again(); await is("reload with On", "On", false, ADDRESS);
    await pick(page, "Offer forecast"); await is("Offer forecast", "Offer forecast", true, ADDRESS); await save("Save with Offer forecast"); await kept("Save with Offer forecast"); await again(); await is("reload with Offer forecast", "Offer forecast", true, ADDRESS);
    const on = page.getByRole("group", { name: "Payment value forecast", exact: true }).filter({ visible: true }).getByText("On", { exact: true });
    if (await on.count()) { await on.focus(); await page.keyboard.press("Space"); await is("Space on ‘On’", "On", false, ADDRESS); const at = await page.evaluate("document.activeElement.innerText||document.activeElement.value||document.activeElement.tagName") as string; say("the focus after Space", "On", at, /^\s*on\s*$/i.test(at)); }
  }), T);
  it(`T342.2 line 4 repair ${width}`, inOffer("offer-payment", "T342.2 line 4 repair", width, async (w, say) => {
    const { page } = w; await showForecast(page); await pick(page, "On"); await forecastAddress(page).fill("nonsense"); await pick(page, "Off"); const before = N(await w.stored()), n = await pressSave(w), red = await redLines(page);
    say("a wrong address in the closed box, Save", "refused with its sentence, nothing sent", [n, red], n === 0 && red.some(t => t.startsWith("Payment forecast address: ")));
    say("the store", "as before", N(await w.stored()) === before, N(await w.stored()) === before); if (!await forecastAddress(page).isVisible()) await fold(page, "Payment settings");
    await pick(page, "On"); const f = await forecast(page); say("On", "open for repair, the text kept", f, !f.closed && f.text === "nonsense");
    await forecastAddress(page).fill(ADDRESS); await pick(page, "Off"); const m = await pressSave(w); say("repaired, Save", "one request, stored", [m, N(await w.stored()).includes(ADDRESS)], m === 1 && N(await w.stored()).includes(ADDRESS));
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
      if (width === 390) { const s = await openMenu(w, "products", i), bad = menuFaults("products", i, s, all, ""), b = s.filters[i].box; say(`${all}, opened`, "the menu under its button, whole", bad, !bad.length); const seen = await w.p.evaluate(`(()=>{const e=document.elementFromPoint(${(b.l + b.r) / 2},${(b.t + b.b) / 2});return (e.innerText||e.value||"").trim()+" "+!!e.closest("[open],[aria-expanded=true]")})()`) as string;
        say(`${all}, its button`, "in sight and marked as open", seen, seen.includes(all) && seen.endsWith("true")); await w.p.keyboard.press("Escape"); await nap(200); if ((await read(w, "products")).filters[i].menu) await openList(w, "products"); }
      for (const word of filter.words.slice(1)) { await choose(w, "products", i, word); const s = await until(w, "products", word + " picked", q => q.filters[i].picked[0] === word && q.count); sum += count(s);
        say(`pick ${word}`, "its offers alone, their number on top", [s.count.text, s.names], s.names.length === Math.min(25, count(s)) && s.names.every((x: string) => start.names.includes(x) || count(start) > 25)); }
      say(`${all}: the choices together`, `${count(start)} offers`, sum, sum === count(start) || i === 2 && sum >= count(start)); await openList(w, "products");
    }
  });
});
