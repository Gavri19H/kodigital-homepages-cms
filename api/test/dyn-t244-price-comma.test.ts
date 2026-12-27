import { afterEach, describe, it } from "vitest";
import type { Locator } from "playwright";
import { breakIt, judge, noteBreak, picture, type Finding, type Region } from "./helpers/cms-design";
import {
  addExtra, check, clean, doubled, ELSEWHERE, faults, firstPrice, form, groups, inSale, judgeAll, keepBreaks, least, like, LONG, look, most, newList, listPrice,
  openWorld, paint, regular, report, rules, saveButton, showPayment, showPlans, showPrices, STOP, toTop, trial, twoDecimals, typeIn, until, WAIT, without,
  type Screen, type Target, type Trial, type Want, type World,
} from "./helpers/dyn-t244-offer";

// T244: a price typed with a comma is stored as the amount that was typed, or the Save stops at its box (S0:PRICE-COMMA).
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const right = (shown: string): Want => ({ shown, cents: Math.round(Number(shown) * 100) });
const boxes: [string, () => Target][] = [["Regular price", () => regular()], ["First price", () => firstPrice()], ["Sale price", () => inSale()]];
const TAKEN: [typed: string, shown: string, paste: boolean][] = [
  ["29,99", "29.99", false], ["1.299,00", "1299.00", false], ["2,499.00", "2499.00", true], [" 29,99 ", "29.99", true]];
const REFUSED: [typed: string, said: (box: string) => string][] = [
  ["1,299", like], ["12,50,00", like], ["$29.99", like], ["12,34.56", like], ["1.000", twoDecimals], ["29.999", twoDecimals], ["-5", least], ["90071992547410", most]];
// Orders of their own: the header LeadGen, the five round tabs, the spoken name of the way back.
const KNOWN = /LeadGen|Lead offers|Product offers/;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await openWorld(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  /** One amount; a trial that ends by itself is a finding too and the next amount is still tried. */
  async function one(world: World, row: string, name: string, typed: string, run: () => Promise<Trial>): Promise<string> {
    try { return report(world, row, name, await run()); }
    catch (error) {
      const why = `${name}, typed ${JSON.stringify(typed)}: the trial ended early: ${String(error).slice(0, 400)}`;
      console.log(`T244 | ${row} | ${width} | ${why} | WRONG`);
      return why;
    }
  }

  for (const [name, make] of boxes) {
    it(`T244.1 row 1 ${name}: a comma is taken as the decimal point (S0:PRICE-COMMA)`, async () => {
      const world = await open(), target = make(), findings: string[] = [];
      await target.prepare(world.page);
      for (const [typed, shown, paste] of TAKEN)
        findings.push(await one(world, "row 1", target.name, typed, () => trial(world, target, typed, right(shown), { paste, reload: true })));
      judgeAll(findings);
    }, LONG);

    it(`T244.1 row 2 ${name}: what can't be read stops at the box, then 29,99 is saved (S0:PRICE-COMMA)`, async () => {
      const world = await open(), target = make(), findings: string[] = [];
      await target.prepare(world.page);
      for (const [typed, said] of REFUSED)
        findings.push(await one(world, "row 2", target.name, typed, () => trial(world, target, typed, { said: said(target.name) })));
      const gone = [like, twoDecimals, least, most].map(said => said(target.name));
      findings.push(await one(world, "row 2", target.name, "29,99", () => trial(world, target, "29,99", right("29.99"), { gone, reload: true })));
      judgeAll(findings);
    }, LONG);
  }

  it("T244.1 row 3 Regular price: Enter, two presses at once, the same again (S0:PRICE-COMMA)", async () => {
    const world = await open(), { page } = world, target = regular(), findings: string[] = [];
    const dots = async () => { await nap(600); return (await look(page, target.box(page), "")).dot; };
    // Enter, and what stands before the box is left.
    findings.push(await one(world, "row 3 Enter", target.name, "29,99", () => trial(world, target, "29,99", right("29.99"), { stay: true, press: () => page.keyboard.press("Enter") })));
    await page.keyboard.press("Tab");
    const left = { dot: await dots(), shown: await target.box(page).inputValue(), requests: world.sent.length };
    if (left.dot || left.shown !== "29.99" || left.requests !== 1) findings.push("after Enter the box was left; one request, 29.99 and no dot expected, saw " + JSON.stringify(left));
    // The answer is held, so the second press falls while the first Save is out.
    findings.push(await one(world, "row 3 twice", target.name, "19,99", () => trial(world, target, "19,99", right("19.99"), { press: async () => {
      world.hold(async run => { const answer = await run(); await nap(500); return answer; });
      const at = (await saveButton(page).boundingBox())!;
      await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
    } })));
    const before = world.sent.length;
    await typeIn(page, target.box(page), "19,99");
    await page.keyboard.press("Tab");
    const again = { dot: await dots(), saveOn: await saveButton(page).isEnabled(), shown: await target.box(page).inputValue(), requests: world.sent.length - before };
    if (again.dot || again.saveOn || again.shown !== "19.99" || again.requests) findings.push("19,99 typed again and left; no dot, Save off, 19.99 and no request expected, saw " + JSON.stringify(again));
    judgeAll(findings);
  }, LONG);

  it("T244.1 row 4 new product Extra B: Regular price 9,99 and First price 8,99 (S0:PRICE-COMMA)", async () => {
    const world = await open(), { page } = world, second = firstPrice(1);
    await showPlans(page);
    await addExtra(page);
    await typeIn(page, regular(1).box(page), "9,99");
    const t = await trial(world, second, "8,99", right("8.99"), { reload: true });
    const found = [report(world, "row 4 new", "Extra B First price", t)], stored = regular(1).cents(await world.stored()), shown = await regular(1).box(page).inputValue();
    if (stored !== 999 || shown !== "9.99") found.push(`Extra B Regular price, typed 9,99: stored ${stored} instead of 999, after a reload the box shows ${JSON.stringify(shown)}`);
    judgeAll(found);
  }, LONG);

  it("T244.1 row 4 stored list Sale: 14,99 for Plan A, 7,99 for Extra B (S0:PRICE-COMMA)", async () => {
    const world = await open(), { page } = world, findings: string[] = [];
    await showPlans(page);
    await addExtra(page);
    await newList(page, ["SALE1", "SALE2"]);
    await listPrice(page, 1).fill("5.00");
    const ready = await trial(world, inSale(0), "20.00", right("20.00"), { reload: true });
    if (faults("Price", ready).length) throw new Error("SET-UP: the list Sale was not stored: " + JSON.stringify(ready));
    for (const [plan, typed, shown] of [[0, "14,99", "14.99"], [1, "7,99", "7.99"]] as const)
      findings.push(await one(world, "row 4 list", (plan ? "Extra B" : "Plan A") + " Price", typed, () => trial(world, inSale(plan), typed, right(shown), { reload: true })));
    judgeAll(findings);
  }, LONG);

  it("T244.1 planted faults Regular price: each one is noticed", async () => {
    // 29.999 is refused on the version before too: the checks are proven on both.
    const world = await open(), { page } = world, target = regular(), said = twoDecimals(target.name);
    const good = await trial(world, target, "29.999", { said }), missed: string[] = [];
    if (faults(target.name, good).length) throw new Error("nothing to plant in, 29.999 is not STOPPED: " + faults(target.name, good).join("; "));
    const noticed = (what: string, t: Trial, words: RegExp) => {
      const saw = faults(target.name, t), ok = saw.some(one => words.test(one));
      console.log(`T244 | planted | ${width} | ${what} | ${ok ? "red: " + saw.join("; ") : "NOT NOTICED"}`);
      if (!ok) missed.push(what + " was not noticed, saw " + JSON.stringify(saw));
    };
    const box = target.box(page);
    await box.evaluate((el: any) => { el.value = "29.998"; });
    noticed("a wrong amount in the box", { ...good, seen: await look(page, box, said) }, /^the box holds/);
    await box.evaluate((el: any) => { el.value = "29.999"; });
    noticed("no line under the box", { ...good, seen: await without(page, "under", box, said) }, /^no line under the box/);
    noticed("no line at Save", { ...good, seen: await without(page, "atSave", box, said) }, /^no line at Save/);
    noticed("no dot", { ...good, seen: await without(page, "dot", box, said) }, /^0 dots/);
    const twice = await trial(world, target, "29.98", right("29.98"), { during: () => page.evaluate("fetch(location.pathname+'-planted',{method:'PUT',body:'{}'}).then(()=>0,()=>0)") });
    noticed("a second request", twice, /^2 requests/);
    if (faults(target.name, twice).length > 1) missed.push("29.98 has more wrong than the planted request: " + faults(target.name, twice).join("; "));
    judgeAll(missed);
  }, LONG);

  const screens: { screen: Screen; sentence: string; arrive(world: World): Promise<Locator>; other(world: World): Promise<string[][]> }[] = [
    { screen: "offer-plans", sentence: like("Regular price"),
      async arrive({ page }) { await showPlans(page); await typeIn(page, regular().box(page), "1,299"); return regular().box(page); },
      async other({ page }) { await showPayment(page); return groups(page); } },
    { screen: "offer-prices-more", sentence: like("Price"),
      async arrive({ page }) { await newList(page); await typeIn(page, listPrice(page), "1,299"); return listPrice(page); },
      async other({ page }) { await showPlans(page); return groups(page, true); } },
  ];
  const plant = (html: string, style = "") => `(() => { const el=(document.querySelector('[data-builder]')||document.body).appendChild(document.createElement('div'));
    el.id='t244-plant'; el.innerHTML='${html}'; el.style.cssText='position:fixed!important;top:7px!important;transition:none!important;display:block!important;z-index:99999!important;${style}';
    return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); })()`;
  const judged = {
    Words: ["four word label", plant("<label>Choose this price again</label>")],
    Controls: ["native slider", plant("<input type=range>")],
    Look: ["magenta text", plant("Bad ink", "color:#ff00ff!important")],
    "Phone and computer": ["box beyond the right edge", plant("Outside", "left:calc(100vw + 10px)!important")],
  } as const;
  const own = {
    Layout: ["Save hidden", "document.querySelector('button[data-insp-host-save]').style.setProperty('display','none','important')"],
    "One place": ["two boxes for one price", "root.insertAdjacentHTML('beforeend','<input name=RepeatedPrice><input name=RepeatedPrice>')"],
    Minimal: ["common settings below the window", "for (const [k,v] of [['transition','none'],['position','relative'],['top','200vh']]) root.style.setProperty(k,v,'important')"],
  } as const;

  for (const { screen, sentence, arrive, other } of screens) for (const rule of rules) {
    it(`Design ${rule} ${screen} ${width} (DESIGN.md, ${rule})`, async () => {
      const world = await open(), { page } = world, elsewhere = rule === "One place" ? await other(world) : [];
      const box = await arrive(world), findings: Finding[] = [];
      await saveButton(page).click();
      // Any word at Save or at a box ends the wait; the rule Look alone says whether it is the right one.
      const seen = await until(page, () => look(page, box, sentence), s => !!s.status && !/Saving/.test(s.status), STOP);
      if (!seen.status) findings.push({ rule, says: "no word after Save: " + JSON.stringify(seen) });
      if (rule === "Look") {
        await until(page, () => look(page, box, sentence), s => s.copies.length > 1 && s.focus, STOP);
        if (screen === "offer-prices-more") await showPrices(page);
        await box.scrollIntoViewIfNeeded().catch(error => findings.push({ rule, says: "the box is not in view: " + String(error).slice(0, 200) }));
        await paint(page);
        await picture(page, screen).catch(error => findings.push({ rule, says: String(error) }));
      }
      const scrolled = await toTop(page);
      if (scrolled.length) findings.push({ rule, says: "still scrolled: " + scrolled.join(", ") });
      const root = await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body";
      const tabs = (await page.locator(root + " [role=tab]:visible").allTextContents()).map(clean);
      const region: Region = { root, tables: true, panelSpacing: true, tabs };
      const measure = async () => rule === "One place" ? doubled(await groups(page, screen === "offer-prices-more"), elsewhere) : form(page, screen, sentence);
      findings.push(...await measure());
      if (rule in judged) findings.push(...(await judge(page, region)).filter(f => !KNOWN.test(f.says)));
      check(findings.filter(f => f.rule === rule && !ELSEWHERE.test(f.says)), [], `Design ${rule} ${screen} ${width}`);
      const where = `${screen} ${width} `;
      await keepBreaks(async () => {
        if (rule in judged) {
          const [fault, put] = judged[rule as keyof typeof judged];
          check(await breakIt(page, region, rule, where + fault, put, "document.getElementById('t244-plant').remove()"), true, `${rule} noticed ${fault}`);
        } else {
          const [fault, put] = own[rule as keyof typeof own];
          await page.evaluate(`(() => { const root=document.querySelector('${root}'); ${put}; })()`);
          await paint(page);
          const red = (await measure()).find(f => f.rule === rule && !findings.some(old => old.says === f.says));
          if (red) noteBreak(rule, where + fault, red.says);
          check(!!red, true, `${rule} noticed ${fault}`);
        }
      });
    }, WAIT);
  }
});
