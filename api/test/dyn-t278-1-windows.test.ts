// T278.1: a product offer open in two windows. Whoever saves second is told, nothing is overwritten and what was typed stays.
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { field, noteBreak } from "./helpers/dyn-t242-offer";
import { LINE, LOST, PLACES, SAVED, STOP, WAIT, copy, judged, lineWrong, openTwo, planA, press, rowNamed, setPriceA, settled, standing, storedWrong, tell, typedWrong, until,
  type Asked, type Place, type Two, type Whole } from "./helpers/dyn-t278";

const LONG = 140_000;
const requestsWrong = (sent: number, want: number) => sent === want ? [] : [`${sent} requests instead of ${want}`];
const statusWrong = (sent: Asked[], want: number) => sent.filter(a => a.status !== want).map(a => `answered ${a.status} instead of ${want}`);
const others = (place: Place) => ({ what: place.thereWhat, holds: place.thereHolds });
const OFFER_NAME = { what: "the Offer name There", holds: (o: Whole) => o.name === "There" };
const PLAN_NAME = { what: "Plan A's name There", holds: (o: Whole) => o.products?.[0]?.name === "There" };

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let two: Two | undefined;
  afterEach(async () => {
    if (!two) return;
    const unknown = [...two.shop.unknown];
    await two.close();
    two = undefined;
    judged(unknown, "unexpected requests");
  }, WAIT);

  async function type(place: Place, first: boolean) {
    const page = two!.page;
    await place.type(page);
    const dot = await until(page, async () => (await standing(page)).dot, n => n > 0, STOP);
    const wrong = typedWrong(await place.typed(page), place.want);
    tell(`Here typed ${place.what}: dot ${dot}${wrong.length ? "; " + wrong.join(" ; ") : ""}`);
    if (first && (!dot || wrong.length)) throw new Error(`SET-UP: ${place.what} is not typed: dot ${dot} ${wrong.join(" ; ")}`);
    if (!first) judged(dot ? wrong : [...wrong, "typed anew, but no dot: nothing counts as changed"], `after the reload, ${place.what} typed`);
  }
  /** The money: the whole stored offer against what has to stand there. */
  async function whole(why: string, want: Whole, more: Parameters<typeof storedWrong>[2] = {}) {
    const saw = await two!.stored(), wrong = storedWrong(saw, want, more);
    tell(`${why}, stored: ${JSON.stringify({ name: saw.name, plans: (saw.products as Whole[]).map(p => [p.name, p.regular_cents]), sale: (saw.price_lists as Whole[])[0]?.items })}; ${wrong.length ? "NOT as wanted" : "as wanted"}`);
    judged(wrong, why + ", the whole stored offer");
  }
  const typedStays = async (place: Place, why: string) => judged(await settled(two!.page, async () => typedWrong(await place.typed(two!.page), place.want)), why);

  // ---- planted faults: each has to be named by the same reading, with its own words
  function red(row: string, what: string, says: string[], like: RegExp) {
    const said = says.find(s => like.test(s));
    tell(`plant ${row} ${width}, ${what}: ${said ? "red: " + said : "NOT NOTICED " + JSON.stringify(says)}`);
    if (said) noteBreak(`${row} ${width}`, what, said); else judged([`planted "${what}" was not noticed: ${JSON.stringify(says)}`], row);
  }
  /** On the real LINE; where none stands, on a right one put there for the plants alone. */
  async function plantLine(row: string, page: Page) {
    const own = (await standing(page)).count === 0;
    if (own) await page.evaluate(`(() => { const top=e=>e.getBoundingClientRect(), seen=e=>e.checkVisibility() && top(e).height>1;
      const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(seen);
      const tabs=[...document.querySelectorAll('button,[role=tab],a')].filter(e=>/^\\s*(Plans|Prices|Payment)\\s*$/.test(e.innerText||'') && seen(e)).map(e=>top(e).top);
      const e=document.createElement('div'); e.id='__t278stand'; e.setAttribute('role','alert'); e.textContent=${JSON.stringify(LINE)};
      e.style.cssText='position:fixed;z-index:99999;left:0;right:0;overflow:hidden;font-size:11px;top:'+top(save).bottom+'px;height:'+Math.max(3,Math.min(16,Math.min(...tabs)-top(save).bottom))+'px';
      document.body.append(e); })()`);
    const right = lineWrong(await standing(page));
    tell(`${row} ${width}: LINE for the plants is ${own ? "a stand-in" : "the page's own"}; read as ${right.length ? right.join(" ; ") : "right"}`);
    if (own && right.length) judged(right, `${row}: the stand-in for LINE is not read as right`);
    const line = `[...document.querySelectorAll('body *')].find(e=>(e.innerText||'').replace(/\\s+/g,' ').trim()===${JSON.stringify(LINE)} && e.checkVisibility() && ![...e.children].some(c=>(c.innerText||'').replace(/\\s+/g,' ').trim()===${JSON.stringify(LINE)}))`;
    await page.evaluate(`(() => { const e=document.createElement('div'); e.id='__t278twice'; e.setAttribute('role','alert'); e.textContent=${JSON.stringify(LINE)};
      e.style.cssText='position:fixed;z-index:99999;left:0;bottom:0'; document.body.append(e); })()`);
    red(row, "LINE twice", lineWrong(await standing(page)), /^LINE stands 2 times/);
    await page.evaluate("document.getElementById('__t278twice')?.remove()");
    await page.evaluate(`(() => { window.__t278roles=[]; for (let e=${line}; e; e=e.parentElement) if (e.getAttribute('role')==='alert') { window.__t278roles.push(e); e.removeAttribute('role'); } })()`);
    red(row, "LINE without alert", lineWrong(await standing(page)), /^LINE is no alert/);
    await page.evaluate("(window.__t278roles||[]).forEach(e=>e.setAttribute('role','alert'))");
    if (own) await page.evaluate("document.getElementById('__t278stand')?.remove()");
  }
  async function plantTyped(row: string, place: Place, page: Page) {
    const box = place.key === "a" ? field(planA(page), "Regular price") : place.key === "b" ? field(page, "Offer name")
      : place.key === "d" ? field(page, "Badge text") : (await rowNamed(page, "Plan Here"))?.locator("[name=product_name]");
    if (!box || !await box.count()) { judged(["what was typed has no box on the page"], `${row}: plant "what was typed is gone"`); return; }
    const box1 = await box.first().elementHandle();
    const old = await box1!.evaluate(e => { const b = e as unknown as { value: string }, was = b.value; b.value = ""; return was; });
    red(row, "what was typed is gone", typedWrong(await place.typed(page), place.want), /^what was typed is gone/);
    await box1!.evaluate((e, was) => { (e as unknown as { value: string }).value = was; }, old);
  }
  /** One more Save of this page; its content is refused, so nothing is stored. */
  async function plantRequest(row: string, page: Page, sent: number, want: number) {
    const before = two!.asked.length;
    const status = await page.evaluate(`fetch('/api/admin/leadgen/dyn/l8/offers/'+location.pathname.split('/').pop(),{method:'PUT',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.status)`);
    tell(`${row}: the planted request was answered ${String(status)}`);
    red(row, "one request too many", requestsWrong(want + two!.asked.length - before, want), new RegExp(`^${want + 1} requests instead of ${want}`));
    if (sent !== want) tell(`${row}: before the plant ${sent} of ${want} requests`);
  }
  /** Last of all, really stored: the other window's change undone; Plan Here gone; Plan Here twice. */
  async function plantStored(row: string, there: { what: string; holds(o: Whole): boolean }, put: (o: Whole) => void, undo: (o: Whole) => void, planHere: boolean) {
    const one = (o: Whole) => { let had = false; o.products = (o.products as Whole[]).filter(p => p.name !== "Plan Here" || !had && (had = true)); };
    const good = await two!.store(o => { put(o); one(o); }, "plants: the right state"), want = copy(good);
    want.products = (want.products as Whole[]).filter(p => p.name !== "Plan Here");
    const read = async () => storedWrong(await two!.stored(), want, { planHere, there });
    judged(await read(), `${row}: the right state before the plants`);
    await two!.store(undo, "plant: There's change undone");
    red(row, "There's change overwritten", await read(), /^overwritten: /);
    await two!.store(put, "plants: the right state again");
    if (!planHere) return;
    await two!.store(o => { const p = copy((o.products as Whole[]).find(x => x.name === "Plan Here")!); delete p.id; p.key = "new_9"; p.app_plan_id = "app_plan_c"; o.products.push(p); }, "plant: Plan Here twice");
    red(row, "Plan Here twice", await read(), /^the plan Plan Here is stored 2 times/);
    await two!.store(o => { o.products = (o.products as Whole[]).filter(p => p.name !== "Plan Here"); }, "plant: one plan missing");
    red(row, "one plan missing", await read(), /^the plan Plan Here is missing/);
  }

  for (const place of PLACES) it(`T278.1 row 1 (${place.key}) ${width}: ${place.what} here, ${place.thereWhat} there`, async () => {
    two = await openTwo(width);
    const { page, asked } = two, row = `row 1 (${place.key})`;
    await type(place, true);
    const theirs = await two.store(place.there, place.thereWhat);
    if (!place.thereHolds(theirs)) throw new Error("SET-UP: There's change is not stored");
    for (const turn of ["first", "second"]) {
      const why = `${row} ${width}, ${turn} press`, sent = await press(two, why, LINE);
      judged([...requestsWrong(sent.length, 1), ...statusWrong(sent, 412)], why + ", its request");
      await whole(why, theirs, { there: others(place) });
      await typedStays(place, why + ", what Here typed");
    }
    const sent = asked.length;
    judged(requestsWrong(sent, 2), `${row} ${width}, both presses together`);
    await plantLine(row, page);
    await plantTyped(row, place, page);
    await plantRequest(row, page, sent, 2);
    await two.reload();
    const after = await standing(page);
    judged(after.count ? [`LINE stands ${after.count} times after the reload`] : [], `${row} ${width}, after the reload`);
    await type(place, false);
    const why = `${row} ${width}, Save after the reload`;
    judged(statusWrong(await press(two, why, SAVED), 200), why + ", its request");
    const both = copy(theirs);
    place.here(both);
    await whole(why, both, { there: others(place), planHere: place.planHere });
    await plantStored(row, others(place), place.there, o => {
      if (place.key === "a") o.products[0].name = "Plan A";
      else if (place.key === "d") o.price_lists[0].items[0].price_cents = 1999;
      else o.products[0].regular_cents = 2499;
    }, place.planHere);
  }, LONG);

  it(`T278.1 row 2 ${width}: Here alone saves three times, then There stores`, async () => {
    two = await openTwo(width);
    const { page, asked } = two, start = await two.stored();
    const at = (cents: number, from = start) => { const o = copy(from); o.products[0].regular_cents = cents; return o; };
    for (const [value, cents, twice] of [["19.99", 1999, false], ["18.99", 1899, false], ["17.99", 1799, true]] as const) {
      const why = `row 2 ${width}, ${value}${twice ? " pressed twice at once" : ""}`;
      await setPriceA(page, value);
      judged(statusWrong(await press(two, why, SAVED, { twice }), 200), why + ", its request");
      await whole(why, at(cents));
    }
    const sent = asked.length;
    judged(requestsWrong(sent, 3), `row 2 ${width}, Here alone`);
    const theirs = await two.store(o => { o.products[0].name = "There"; }, PLAN_NAME.what);
    const why = `row 2 ${width}, 16.99 after There`;
    await setPriceA(page, "16.99");
    judged(statusWrong(await press(two, why, LINE), 412), why + ", its request");
    const want = at(1799);
    want.products[0].name = "There";
    judged(storedWrong(theirs, want), `row 2 ${width}, There stored on 17.99`);
    await whole(why, want, { there: PLAN_NAME });
    await plantRequest("row 2", page, sent, 3);
    await plantStored("row 2", PLAN_NAME, o => { o.products[0].name = "There"; }, o => { o.products[0].name = "Plan A"; }, false);
  }, LONG);

  for (const place of PLACES.filter(p => p.key === "a" || p.key === "c")) it(`T278.1 row 3 (${place.key}) ${width}: the answer is lost, then Save again; ${place.what}`, async () => {
    two = await openTwo(width);
    const { page, asked } = two, row = `row 3 (${place.key})`, want = await two.stored(), planHere = place.planHere;
    await type(place, true);
    two.loseNext();
    const lost = await press(two, `${row} ${width}, the lost Save`, LOST);
    if (!lost[0]?.lost || lost[0].status !== 200) throw new Error("SET-UP: the first Save was not stored and cut: " + JSON.stringify(asked));
    place.here(want);
    await whole(`${row} ${width}, the lost Save`, want, { planHere });
    await press(two, `${row} ${width}, Save again`, SAVED);
    await whole(`${row} ${width}, Save again`, want, { planHere });
    await setPriceA(page, "18.99");
    want.products[0].regular_cents = 1899;
    await press(two, `${row} ${width}, 18.99`, SAVED);
    await whole(`${row} ${width}, 18.99`, want, { planHere });
    await two.store(o => { o.name = "There"; }, OFFER_NAME.what);
    want.name = "There";
    await whole(`${row} ${width}, There`, want, { planHere, there: OFFER_NAME });
    await setPriceA(page, "17.99");
    const why = `${row} ${width}, 17.99 after There`, end = await press(two, why, LINE);
    judged(end.at(-1)?.status === 412 ? [] : [`answered ${end.at(-1)?.status ?? "nothing"} instead of 412`], why + ", its request");
    await whole(why, want, { planHere, there: OFFER_NAME });
    await plantStored(row, OFFER_NAME, o => { o.name = "There"; }, o => { o.name = "Shop"; }, planHere);
  }, LONG);
});
