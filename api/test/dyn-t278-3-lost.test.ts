// T278, repair 1: a Save whose answer never came, then Save again. The repeat overwrites nobody and stores nothing twice.
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { noteBreak } from "./helpers/dyn-t242-offer";
import { LINE, LOST, PLACES, SAVED, STOP, WAIT, copy, differences, judged, lineWrong, openTwo, press, saysWrong, setPriceA, settled, standing, storedWrong, tell, typedWrong, until,
  type Asked, type Place, type Two, type Whole } from "./helpers/dyn-t278";

const LONG = 140_000;
/** The status written down for a Save that never reached the server. */
const NEVER = -1;
const place = (key: Place["key"]) => PLACES.find(p => p.key === key)!;
const statusWrong = (sent: Asked[], want: number) => sent.length ? sent.filter(a => a.status !== want).map(a => `answered ${a.status} instead of ${want}`) : ["no request"];
interface Others { what: string; holds(o: Whole): boolean; put(o: Whole): void; undo(o: Whole): void }
const PRICE: Others = { what: "Plan A's Regular price 34.99", holds: o => o.products?.[0]?.regular_cents === 3499,
  put: o => { o.products[0].regular_cents = 3499; }, undo: o => { o.products[0].regular_cents = 2499; } };
const NAME: Others = { what: "the Offer name There", holds: o => o.name === "There", put: o => { o.name = "There"; }, undo: o => { o.name = "Shop"; } };
const plansHere = (o: Whole) => (o.products as Whole[]).filter(p => p.name === "Plan Here");
/** Is Plan Here still the plan that the lost Save stored? */
function samePlan(saw: Whole, kept: Whole): string[] {
  const now = plansHere(saw)[0];
  if (!now) return ["the plan Plan Here is missing"];
  return [...["key", "id"].filter(k => now[k] !== kept[k]).map(k => `Plan Here has another ${k}: ${JSON.stringify(now[k])} instead of ${JSON.stringify(kept[k])}`),
    ...differences({ ...now, key: 0, id: 0 }, { ...kept, key: 0, id: 0 }, "Plan Here")];
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let two: Two | undefined;
  afterEach(async () => {
    if (!two) return;
    const unknown = [...two.shop.unknown];
    await two.close();
    two = undefined;
    judged(unknown, "unexpected requests");
  }, WAIT);

  /** Here's next Save fails on its way: the server never sees it. */
  async function offlineNext() {
    let cut = true;
    await two!.page.route(/\/api\/admin\/leadgen\/dyn\/l8\/offers\//, async route => {
      const request = route.request();
      if (!cut || request.method() === "GET") return route.fallback();
      cut = false;
      two!.asked.push({ status: NEVER, match: "if-match" in request.headers(), lost: true });
      await route.abort("internetdisconnected");
    });
  }
  async function type(it: Place) {
    const page = two!.page;
    await it.type(page);
    const dot = await until(page, async () => (await standing(page)).dot, n => n > 0, STOP), wrong = typedWrong(await it.typed(page), it.want);
    tell(`Here typed ${it.what}: dot ${dot}${wrong.length ? "; " + wrong.join(" ; ") : ""}`);
    if (!dot || wrong.length) throw new Error(`SET-UP: ${it.what} is not typed: dot ${dot} ${wrong.join(" ; ")}`);
  }
  /** The money: the whole stored offer against what has to stand there. */
  async function whole(why: string, want: Whole, more: Parameters<typeof storedWrong>[2] = {}, kept?: Whole) {
    const saw = await two!.stored(), wrong = [...storedWrong(saw, want, more), ...(kept ? samePlan(saw, kept) : [])];
    tell(`${why}, stored: ${JSON.stringify({ name: saw.name, plans: (saw.products as Whole[]).map(p => [p.name, p.regular_cents, p.key, p.id]), sale: (saw.price_lists as Whole[])[0]?.items })}; ${wrong.length ? "NOT as wanted" : "as wanted"}`);
    judged(wrong, why + ", the whole stored offer");
    return saw;
  }
  const stays = async (it: Place, why: string) => judged(await settled(two!.page, async () =>
    [...typedWrong(await it.typed(two!.page), it.want), ...((await standing(two!.page)).dot ? [] : ["the dot is gone"])]), why + ", what Here typed and the dot");
  /** The first Save: "Save not confirmed. Try again."; `status`: what the server did with it. */
  async function lose(why: string, status: number) {
    if (status === NEVER) await offlineNext(); else two!.loseNext();
    const sent = await press(two!, `${why}, the lost Save`, LOST);
    if (sent.length !== 1 || !sent[0]?.lost) throw new Error("SET-UP: the first Save was not cut: " + JSON.stringify(two!.asked));
    judged(statusWrong(sent, status), `${why}, the lost Save, its request`);
  }
  async function again(why: string, says: typeof LINE | typeof SAVED) {
    judged(statusWrong(await press(two!, `${why}, Save again`, says), says === LINE ? 412 : 200), `${why}, Save again, its request`);
  }

  // ---- planted faults: each has to be named by the same reading, with its own words
  function red(row: string, what: string, says: string[], like: RegExp) {
    const said = says.find(s => like.test(s));
    tell(`plant ${row}, ${what}: ${said ? "red: " + said : "NOT NOTICED " + JSON.stringify(says)}`);
    if (said) noteBreak(row, what, said); else judged([`planted "${what}" was not noticed: ${JSON.stringify(says)}`], row);
  }
  const standIn = (page: Page) => page.evaluate(`(() => { const top=e=>e.getBoundingClientRect(), seen=e=>e.checkVisibility() && top(e).height>1;
    const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(seen);
    const tabs=[...document.querySelectorAll('button,[role=tab],a')].filter(e=>/^\\s*(Plans|Prices|Payment)\\s*$/.test(e.innerText||'') && seen(e)).map(e=>top(e).top);
    const e=document.createElement('div'); e.id='__t278stand'; e.setAttribute('role','alert'); e.textContent=${JSON.stringify(LINE)};
    e.style.cssText='position:fixed;z-index:99999;left:0;right:0;overflow:hidden;font-size:11px;top:'+top(save).bottom+'px;height:'+Math.max(3,Math.min(16,Math.min(...tabs)-top(save).bottom))+'px';
    document.body.append(e); })()`);
  const dropStandIn = (page: Page) => page.evaluate("document.getElementById('__t278stand')?.remove()");
  /** The real LINE taken away; where none stands, a right one put there for the plant alone. */
  async function plantNoLine(row: string) {
    const page = two!.page, own = (await standing(page)).count === 0;
    if (own) await standIn(page);
    const right = lineWrong(await standing(page));
    tell(`${row}: LINE for the plant is ${own ? "a stand-in" : "the page's own"}; read as ${right.length ? right.join(" ; ") : "right"}`);
    if (own) judged(right, `${row}: the stand-in for LINE is not read as right`);
    await page.evaluate(`(() => { const said=${JSON.stringify(LINE)}, text=e=>(e.innerText||'').replace(/\\s+/g,' ').trim();
      for (const e of [...document.querySelectorAll('body *')].filter(e=>text(e).includes(said) && ![...e.children].some(c=>text(c).includes(said)))) e.style.display='none'; })()`);
    red(row, "LINE missing", lineWrong(await standing(page)), /^LINE does not stand/);
    if (own) await dropStandIn(page);
  }
  /** Really stored: the other window's change undone. */
  async function plantOverwritten(row: string, there: Others) {
    const good = await two!.store(there.put, "plants: the right state");
    judged(storedWrong(good, good, { there }), `${row}: the right state before the plant`);
    await two!.store(there.undo, "plant: There's change undone");
    red(row, `${there.what} overwritten`, storedWrong(await two!.stored(), good, { there }), /^overwritten: /);
  }
  /** Really stored: Plan Here twice, then Plan Here as a new plan. */
  async function plantPlan(row: string) {
    const page1 = (o: Whole) => { let had = false; o.products = (o.products as Whole[]).filter(p => p.name !== "Plan Here" || !had && (had = true)); };
    const anew = (o: Whole, key: string) => { const p = copy(plansHere(o)[0]!); delete p.id; p.key = key; p.app_plan_id = "app_plan_c"; return p; };
    const good = await two!.store(page1, "plants: the right state"), kept = plansHere(good)[0], want = copy(good);
    if (!kept) { judged(["Plan Here is not stored, its plants can't be made"], row); return; }
    want.products = (want.products as Whole[]).filter(p => p.name !== "Plan Here");
    const read = async () => { const saw = await two!.stored(); return [...storedWrong(saw, want, { planHere: true }), ...samePlan(saw, kept)]; };
    judged(await read(), `${row}: the right state before the plants`);
    await two!.store(o => { o.products.push(anew(o, "new_9")); }, "plant: Plan Here twice");
    red(row, "Plan Here twice", await read(), /^the plan Plan Here is stored 2 times/);
    await two!.store(page1, "plants: the right state again");
    await two!.store(o => { const p = anew(o, "new_8"); o.products = [...(o.products as Whole[]).filter(x => x.name !== "Plan Here"), p]; }, "plant: Plan Here with another key");
    red(row, "Plan Here with another key", await read(), /^Plan Here has another key/);
  }

  for (const [name, key, status, how] of [["L1", "b", NEVER, "never reaches the server"], ["L2", "d", 412, "is refused and the answer cut off"]] as const)
    it(`T278 ${name} ${width}: There stores 34.99, Here's Save of ${place(key).what} ${how}, Save again`, async () => {
      two = await openTwo(width);
      const why = `${name} ${width}`, mine = place(key), want = await two.stored();
      await two.store(PRICE.put, PRICE.what);
      PRICE.put(want);
      await whole(`${why}, There`, want, { there: PRICE });
      await type(mine);
      await lose(why, status);
      await whole(`${why}, the lost Save`, want, { there: PRICE });
      await stays(mine, `${why}, the lost Save`);
      await again(why, LINE);
      await whole(`${why}, Save again`, want, { there: PRICE });
      await stays(mine, `${why}, Save again`);
      await plantNoLine(why);
      await plantOverwritten(why, PRICE);
    }, LONG);

  it(`T278 L3 ${width}: Here's Save of 19.99 never reaches the server, nobody else saves, Save again`, async () => {
    two = await openTwo(width);
    const why = `L3 ${width}`, mine = place("a"), want = await two.stored();
    await type(mine);
    await lose(why, NEVER);
    await whole(`${why}, the lost Save`, want);
    await stays(mine, `${why}, the lost Save`);
    await again(why, SAVED);
    mine.here(want);
    await whole(`${why}, Save again`, want);
    await standIn(two.page);
    red(why, "LINE although nobody else saved", saysWrong(await standing(two.page), SAVED), /^LINE stands 1 times and should not/);
    await dropStandIn(two.page);
    await two.store(o => { o.products[0].regular_cents = 2499; }, "plant: 19.99 is not stored");
    red(why, "19.99 not stored", storedWrong(await two.stored(), want), /^offer\.products\[0\]\.regular_cents is 2499 instead of 1999/);
  }, LONG);

  for (const [name, more] of [["L4", false], ["L6", true]] as const)
    it(`T278 ${name} ${width}: Here's Save of the new Plan Here is stored, its answer lost${more ? ", Here types Plan A 18.99" : ""}, Save again`, async () => {
      two = await openTwo(width);
      const why = `${name} ${width}`, mine = place("c"), want = await two.stored();
      await type(mine);
      await lose(why, 200);
      const kept = plansHere(await whole(`${why}, the lost Save`, want, { planHere: true }))[0];
      if (!kept?.key || !kept.id) throw new Error(`SET-UP: Plan Here is not stored with a key and an id: ${JSON.stringify(kept)}`);
      await stays(mine, `${why}, the lost Save`);
      if (more) { await setPriceA(two.page, "18.99"); want.products[0].regular_cents = 1899; tell("Here typed Plan A's Regular price 18.99"); }
      await again(why, SAVED);
      await whole(`${why}, Save again`, want, { planHere: true }, kept);
      judged(typedWrong(await mine.typed(two.page), mine.want), `${why}, Save again, Plan Here on the page`);
      await plantPlan(why);
    }, LONG);

  it(`T278 L5 ${width}: Here's Save of 19.99 is stored, its answer lost, There stores the Offer name, Save again`, async () => {
    two = await openTwo(width);
    const why = `L5 ${width}`, mine = place("a"), want = await two.stored();
    await type(mine);
    await lose(why, 200);
    mine.here(want);
    await whole(`${why}, the lost Save`, want);
    await two.store(NAME.put, NAME.what);
    NAME.put(want);
    await whole(`${why}, There`, want, { there: NAME });
    await again(why, LINE);
    await whole(`${why}, Save again`, want, { there: NAME });
    await stays(mine, `${why}, Save again`);
    await plantNoLine(why);
    await plantOverwritten(why, NAME);
  }, LONG);
});
