import { afterEach, describe, it } from "vitest";
import { check, keepBreaks, like, LONG, most, print, twoDecimals, WAIT } from "./helpers/dyn-t244-offer";
import { BOX as PRICE_BOX } from "./helpers/dyn-t265-lead";
import { cardBox, hold, openLead, PRICE, saveTwice, showCard, type Lead } from "./helpers/dyn-t270";
import {
  BOX, boxFaults, clickAway, clickInput, closeFold, emptyIt, filled, judgeAll, leftHere, press, q, reload, savedFaults, showClick, stopFaults, storeClick, tell, typeIn, widthFaults, widthOf,
} from "./helpers/dyn-t277";
import { plantedFaults, refusedClick } from "./helpers/dyn-t277d";

// T277: Fixed value per click of a stored lead offer is stored as typed, or Save stops at the box; empty stays allowed.
const LIKE = like(BOX), TWO = twoDecimals(BOX), MOST = most(BOX), ABOVE = `${BOX}: enter a price above 0.`;
const REFUSED = [["1,299", LIKE], ["12,50,00", LIKE], ["$29.99", LIKE], ["0.299,00", LIKE], ["1.000", TWO], ["29.999", TWO], ["0", ABOVE], ["-5", ABOVE], ["90071992547410", MOST]] as const;
const LONG_NAME = "Life insurance leads for the long autumn campaign, second partner, evening hours and weekends, all states";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: Lead | undefined;
  const open = async (): Promise<Lead> => { const l = await openLead(width); w = l; await showClick(l); return l; };
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  const note = (row: string, bad: string[]) => { print(`T277 | ${row} | ${width} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`); return bad.length ? `${row}: ${bad.join("; ")}` : ""; };
  const type = async (l: Lead, typed: string) => { await showClick(l); await typeIn(l.page, clickInput(l.page), typed); };
  /** One amount here that has to be stored; the price stays. */
  async function saves(l: Lead, row: string, typed: string, click: number, how?: () => Promise<unknown>): Promise<string> {
    const t = await press(l, clickInput(l.page), typed, "", how);
    return tell(l, row, t, "", savedFaults(t, PRICE, click));
  }

  it(`T277.1 row 1 ${width}: a comma is taken as the decimal point and stored so [S0:PRICE-COMMA-CLICK-VALUE]`, async () => {
    const l = await open(), { page } = l, findings: string[] = [];
    for (const [typed, key, shown, click] of [["1.299,00", "Tab", "1299.00", 1299], ["2,499.00", "Enter", "2499.00", 2499], ["29,99", "", "", 29.99], ["19,99", "twice", "", 19.99]] as const) {
      await type(l, typed);
      if (shown) {
        const count = l.sent.length;
        await page.keyboard.press(key);
        let value = await clickInput(page).inputValue();
        for (const end = Date.now() + 1500; value !== shown && Date.now() < end; await page.waitForTimeout(40)) value = await clickInput(page).inputValue();
        await page.waitForTimeout(1000);
        const bad = value === shown ? [] : [`the box shows ${q(value)} instead of ${q(shown)}`];
        if (l.sent.length > count) bad.push(`${l.sent.length - count} requests after ${key}, before SAVE`);
        findings.push(note(`row 1 ${typed} after ${key}`, bad));
      }
      const release = key === "twice" ? await hold(l) : undefined;
      findings.push(await saves(l, "row 1", typed, click, release && (() => saveTwice(l, release))));
      await reload(l, click);
      findings.push(note(`row 1 ${typed} after the reload`, await boxFaults(l, click)));
    }
    judgeAll(findings);
  }, LONG);

  it(`T277.1 row 2 ${width}: what can't be read stops at the box, then 29,99 is stored [S0:PRICE-COMMA-CLICK-VALUE]`, async () => {
    const l = await open(), findings: string[] = [];
    for (const [typed, said] of REFUSED) {
      await type(l, typed);
      const t = await press(l, clickInput(l.page), typed, said);
      findings.push(tell(l, "row 2", t, said, stopFaults(t, said)));
    }
    await type(l, "29,99");
    findings.push(await saves(l, "row 2 end", "29,99", 29.99));
    judgeAll(findings);
  }, LONG);

  it(`T277.1 row 3 ${width}: two wrong boxes, the first one stops in its opened fold, then the other on Card [S0:PRICE-COMMA-CLICK-VALUE]`, async () => {
    const l = await open(), { page } = l, findings: string[] = [];
    await type(l, "1,299");
    await closeFold(l);
    await showCard(l);
    await filled(cardBox(page));
    const wide = await widthOf(cardBox(page));
    await typeIn(page, cardBox(page), "1,299");
    const here = await press(l, clickInput(page), "1,299", LIKE);
    findings.push(tell(l, "row 3 both", here, LIKE, stopFaults(here, LIKE)));
    await type(l, "29,99");
    const said = like(PRICE_BOX), card = await press(l, cardBox(page), "1,299", said);
    findings.push(tell(l, "row 3 Card", card, said, stopFaults(card, said)));
    if (await cardBox(page).count()) findings.push(note("row 3 the box on Card", widthFaults(wide, await widthOf(cardBox(page)))));
    const early = await leftHere(l);
    await showClick(l);
    const left = [...early, ...await leftHere(l)];
    findings.push(note("row 3 left on Partner", left.length ? [`a line is left: ${q(left)}`] : []));
    judgeAll(findings);
  }, LONG);

  it(`T277.1 row 4 ${width}: an old value nobody edits stays, an emptied one is none [S0:PRICE-COMMA-CLICK-VALUE]`, async () => {
    const l = await open(), { page } = l, findings: string[] = [];
    await storeClick(l, 1.299);
    await clickInput(page).click();
    await clickAway(l, clickInput(page));
    findings.push(note("row 4 after the click out", await boxFaults(l, 1.299)));
    /** The price typed on Card and saved. */
    const price = async (typed: string, amount: number, click: number | null) => {
      await showCard(l);
      await filled(cardBox(page));
      await typeIn(page, cardBox(page), typed);
      const t = await press(l, cardBox(page), typed, "");
      findings.push(tell(l, "row 4 price", t, "", savedFaults(t, amount, click)));
    };
    await price("19.99", 19.99, 1.299);
    await showClick(l);
    await emptyIt(l);
    const t = await press(l, clickInput(page), "", "");
    findings.push(tell(l, "row 4 emptied", t, "", savedFaults(t, 19.99, null)));
    await reload(l, null);
    findings.push(note("row 4 after the reload", await boxFaults(l, null)));
    await price("29.99", 29.99, null);
    judgeAll(findings);
  }, LONG);

  it(`T277.1 planted faults ${width}: the judges of the rows see each of them`, async () => {
    const l = await open();
    await type(l, "1,299");
    judgeAll(await plantedFaults(l, await press(l, clickInput(l.page), "1,299", LIKE), LIKE));
  }, LONG);

  it(`T277 design lead-offer-click-refused ${width}`, async () => {
    const l = await open();
    const findings = await keepBreaks(() => refusedClick(l, LONG_NAME, "90071992547410", MOST, "lead-offer-click-refused"));
    note("design lead-offer-click-refused", findings.filter(Boolean));
    judgeAll(findings);
  }, LONG);
});
