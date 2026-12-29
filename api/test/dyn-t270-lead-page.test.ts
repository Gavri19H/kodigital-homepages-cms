import { afterEach, describe, it } from "vitest";
import { check, judgeAll, like, LONG, most, print, twoDecimals, typeIn, WAIT } from "./helpers/dyn-t244-offer";
import { BOX, box, fresh, madeFaults, openWorld, plantedStops, press as pressCreate, stopFaults as windowFaults, tell as tellWindow, type World } from "./helpers/dyn-t265-lead";
import {
  boxFaults, CLICK, cardBox, clickAway, clickBox, hold, idleFaults, newLead, openLead, press, PRICE, reload, savedFaults, saveTwice, showPartner, showRequest, stopFaults, tell, type Lead,
} from "./helpers/dyn-t270";
import { plantedFaults } from "./helpers/dyn-t270-lead-page-plants";

// T270: a lead offer's Fixed price (bid) is stored as typed, or Save stops at the box; a thousands group that begins with 0 is refused.
const LIKE = like(BOX), TWO = twoDecimals(BOX), MOST = most(BOX), ABOVE = `${BOX}: enter a price above 0.`;
const REFUSED = [["1,299", LIKE], ["12,50,00", LIKE], ["$29.99", LIKE], ["0.299,00", LIKE], ["1.000", TWO], ["29.999", TWO], ["0", ABOVE], ["-5", ABOVE], ["90071992547410", MOST]] as const;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: { close(): Promise<string[]> } | undefined;
  const openWindow = async (): Promise<World> => { const it = await openWorld(width); w = it; return it; };
  const open = async (price?: number): Promise<Lead> => { const it = await openLead(width, price); w = it; return it; };
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  /** One amount on the page that has to stop. */
  async function stops(l: Lead, row: string, typed: string, said: string, between?: () => Promise<unknown>): Promise<string> {
    await typeIn(l.page, cardBox(l.page), typed);
    await between?.();
    const t = await press(l, typed, said);
    return tell(l, row, t, said, stopFaults(t, said));
  }
  /** One amount on the page that has to be stored. */
  async function saves(l: Lead, row: string, typed: string, price: number, how?: () => Promise<unknown>): Promise<string> {
    await typeIn(l.page, cardBox(l.page), typed);
    const t = await press(l, typed, "", how);
    return tell(l, row, t, "", savedFaults(t, price));
  }
  const note = (row: string, bad: string[]) => { print(`T270 | ${row} | ${width} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`); return bad.length ? `${row}: ${bad.join("; ")}` : ""; };

  it(`T270.1 row 1 ${width}: a group that begins with 0 stops at the box, then 1.299,00 makes the offer [S0:PRICE-GROUP-LEADING-ZERO]`, async () => {
    const world = await openWindow(), { page } = world, findings: string[] = [];
    for (const typed of ["0.299,00", "0,299.00", "012.345,00"]) {
      await typeIn(page, box(page), typed);
      const t = await pressCreate(world, box(page), typed, LIKE);
      findings.push(tellWindow(world, "T270.1 row 1", t, LIKE, windowFaults(t, LIKE)));
      if (t.made.length || !t.seen) await fresh(world);
    }
    await typeIn(page, box(page), "1.299,00");
    const t = await pressCreate(world, box(page), "1.299,00", "");
    findings.push(tellWindow(world, "T270.1 row 1 end", t, "", madeFaults(t, 1299)));
    judgeAll(findings);
  }, LONG);

  it(`T270.2 row 1 ${width}: a comma is taken as the decimal point and stored so [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(), { page } = l, findings: string[] = [];
    for (const [typed, key, shown, price] of [["1.299,00", "Tab", "1299.00", 1299], ["2,499.00", "Enter", "2499.00", 2499], ["29,99", "", "", 29.99]] as const) {
      await typeIn(page, cardBox(page), typed);
      if (key) {
        const count = l.sent.length;
        await page.keyboard.press(key);
        let value = await cardBox(page).inputValue();
        for (const end = Date.now() + 1500; value !== shown && Date.now() < end; await page.waitForTimeout(40)) value = await cardBox(page).inputValue();
        await page.waitForTimeout(1000);
        const bad = value === shown ? [] : [`the box shows ${JSON.stringify(value)} instead of ${JSON.stringify(shown)}`];
        if (l.sent.length > count) bad.push(`${l.sent.length - count} requests after ${key}, before SAVE`);
        findings.push(note(`row 1 ${typed} after ${key}`, bad));
      }
      const t = await press(l, typed, "");
      findings.push(tell(l, "row 1", t, "", savedFaults(t, price)), note(`row 1 ${typed} after SAVE`, await boxFaults(l, price)));
      await reload(l);
      findings.push(note(`row 1 ${typed} after the reload`, await boxFaults(l, price)));
    }
    judgeAll(findings);
  }, LONG);

  it(`T270.2 row 2 ${width}: what can't be read stops at the box, then 29,99 is stored [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(), findings: string[] = [];
    for (const [typed, said] of REFUSED) findings.push(await stops(l, "row 2", typed, said));
    findings.push(await saves(l, "row 2 end", "29,99", 29.99));
    judgeAll(findings);
  }, LONG);

  it(`T270.2 row 3 ${width}: SAVE on another tab opens Card at the box; a reload brings the stored price back [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(), findings = [await stops(l, "row 3 Request", "1,299", LIKE, async () => {
      // T303 puts Request in Offer actions on phones.
      if (width === 390) await l.page.locator(".offer-head summary[title='Offer actions']").click();
      await showRequest(l);
    })];
    await newLead(l);
    findings.push(await stops(l, "row 3 reload", "1,299", LIKE));
    await reload(l);
    const { seen, after } = await press(l, "", "", async () => {}); // nothing is pressed: only read what stands there
    const bad = await boxFaults(l, PRICE);
    if (after.price !== PRICE) bad.push(`stored ${after.price} instead of ${PRICE}`);
    if (Number(after.click) !== CLICK) bad.push(`Fixed value per click ${JSON.stringify(after.click)}`);
    if (seen.red.length || seen.failed) bad.push(`a red line: ${JSON.stringify(seen.red)}`);
    findings.push(note("row 3 after the reload", bad));
    judgeAll(findings);
  }, LONG);

  it(`T270.2 row 4 ${width}: two presses at once store once [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(), release = await hold(l);
    judgeAll([await saves(l, "row 4", "19,99", 19.99, () => saveTwice(l, release))]);
  }, LONG);

  it(`T270.2 row 5 ${width}: an old price nobody edits stays and stops nothing [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(1.299), { page } = l;
    await cardBox(page).click();
    await clickAway(l);
    const findings = [note("row 5 after the click out", await boxFaults(l, 1.299))];
    await showPartner(l);
    await typeIn(page, await clickBox(l), "19.99");
    const t = await press(l, "19.99 per click", "");
    findings.push(tell(l, "row 5", t, "", savedFaults(t, 1.299, 19.99)));
    judgeAll(findings);
  }, LONG);

  it(`T270.2 U1 ${width}: 1.300 over a stored 1.3 stops; 1.3 typed back is an untouched box [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(1.3), findings: string[] = [];
    const untouched = await press(l, "", ""); // SAVE with nothing touched: what 1.3 typed back is held against
    findings.push(tell(l, "U1 untouched", untouched, "", idleFaults(untouched)), await stops(l, "U1", "1.300", TWO));
    await typeIn(l.page, cardBox(l.page), "1.3");
    const back = await press(l, "1.3", ""), bad = [...idleFaults(back), ...await boxFaults(l, 1.3)];
    if (back.seen.status !== untouched.seen.status || back.seen.closed !== untouched.seen.closed) bad.push(`SAVE says ${JSON.stringify(back.seen.status)}, on an untouched box ${JSON.stringify(untouched.seen.status)}`);
    findings.push(tell(l, "U1 back", back, "", bad));
    judgeAll(findings);
  }, LONG);

  it(`T270.2 U2 ${width}: 12.500 over a stored 12.5 stops; 12.50 is nothing to store [S0:PRICE-COMMA-REST-2]`, async () => {
    const l = await open(), findings = [await stops(l, "U2", "12.500", TWO)];
    await typeIn(l.page, cardBox(l.page), "12.50");
    const back = await press(l, "12.50", "");
    findings.push(tell(l, "U2 back", back, "", [...idleFaults(back), ...await boxFaults(l, 12.5)]));
    judgeAll(findings);
  }, LONG);

  it(`T270.1 planted faults ${width}: the judge of the window sees each of them`, async () => {
    const world = await openWindow(), { page } = world;
    await typeIn(page, box(page), "29.999");
    judgeAll(await plantedStops(world, await pressCreate(world, box(page), "29.999", TWO), TWO));
  }, LONG);

  it(`T270.2 planted faults ${width}: the judges of the page see each of them`, async () => {
    const l = await open();
    await typeIn(l.page, cardBox(l.page), "1,299");
    judgeAll(await plantedFaults(l, await press(l, "1,299", LIKE), LIKE));
  }, LONG);
});
