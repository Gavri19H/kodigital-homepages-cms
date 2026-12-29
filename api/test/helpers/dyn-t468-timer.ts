import { beforeAll,afterAll,describe,it,expect } from "vitest";
import { chooseOption, timerActions } from "./shop-panel";
import { closeBrowser, EARLY, emailQuestion, FOUR_PLAN, go, hasBrowser, LOG, picture, plansOnly, startShop, text, wait, WIDTHS, type Obj, type Operator, type Shop } from "./dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Quote = Awaited<ReturnType<Shop["quote"]>>; type Screen = Awaited<ReturnType<Shop["screen"]>>;
for (const [i,width] of WIDTHS.entries()) describe("piece "+(8+i),()=> {

  let shop: Shop, clock: Screen, op: Operator;
  const quotes: Record<string, { quote: Quote; offer: Obj; popup: Screen }> = {};
  beforeAll(async () => {
    shop = await startShop();
    clock = await shop.screen("Clock", [text("c_words", "The sale runs."), go("c_go")]);
    for (const [name, offerName, popupName] of [["North", "Club", "Snow"], ["South", "Lake", "Sun"]] as const) {
      const quote = await shop.quote(name), offer = await shop.offer(offerName, [FOUR_PLAN], [EARLY]);
      const email = await shop.screen(name + " Email", [text("e_words", "Your address."), emailQuestion, go("e_go")]);
      const pay = await shop.screen(name + " Pay", [text("p_words", "Pick a plan."), go("p_go")]);
      const popup = await shop.screen(popupName, [text("x_words", "The sale is over."), go("x_close", "Close", { do: "popup_close" })], { display_mode: "popup" });
      await shop.lay(quote, email, [clock, pay, await shop.screen(name + " Thanks", [text("t_words", "Thank you."), go("t_go")])]);
      // Sale is the first timer; Other gives the operator something to pick Sale from.
      await shop.timers(quote, [{ id: "t1", label: "Sale", start: clock.ref, seconds: 600 }, { id: "t2", label: "Other", start: clock.ref, seconds: 900 }]);
      await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout",
        props: { mode: "buy", source: { offer: offer.id }, show: plansOnly, plans_look: "theme", price_shown: "total", timed_list: { list: shop.listKey(offer, "Early"), timer: "t1" } } }, go("p_go")] } });
      await shop.popupRules(quote, [{ id: "ended", popup: popup.ref, trigger: { kind: "timer_end", timer: "timer:t1" }, where: [], once: true }]);
      quotes[name] = { quote, offer, popup };
    }
    await shop.send("PATCH", "/sections/" + clock.id, { content_json: { components: [{ type: "Timer", question_id: "c_timer", props: { timer_id: "t2" } }, text("c_words", "The sale runs."), go("c_go")] } });
    op = await shop.editor(width);
  }, 180_000);
  afterAll(async () => { await shop?.close(); await closeBrowser(); }, 60_000);

  const north = () => quotes.North!, openTimer = async (quote: Quote) => { await op.open(clock.ref, quote.ref); await op.layer(/Timer/); await op.tab("Content"); };
  /** The links under 'Timer actions', as they stand there once loaded. */
  async function links(quote: Quote) {
    await openTimer(quote);
    // No fold of its own: it stands as a heading inside Content › After.
    await op.unfold(/^\s*After\s*$/);
    const all = timerActions(op.page).getByRole("link").filter({ visible: true });
    await expect.poll(() => all.count(), { timeout: 8000 }).toBeGreaterThan(0);
    await op.page.waitForTimeout(800);
    return all;
  }
  const there = { North: ["Club · Early", "Pop-up when this timer ends · Snow"], South: ["Lake · Early", "Pop-up when this timer ends · Sun"] };
  /** Follows one link and says where it led: the address, the headings and the choices in view. */
  async function follow(which: "North" | "South", link: string) {
    const one = (await links(quotes[which]!.quote)).filter({ hasText: link }).first(), [tab] = await Promise.all([op.page.context().waitForEvent("page", { timeout: 4000 }).catch(() => null), one.click()]), page = tab ?? op.page;
    await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500);
    const seen = await page.evaluate(() => {
      const doc = globalThis.document, inView = (e: Obj) => { const b = e.getBoundingClientRect(); return e.checkVisibility() && b.height > 0 && b.bottom > 0 && b.top < globalThis.innerHeight; };
      return { url: globalThis.location.pathname + globalThis.location.search + globalThis.location.hash, words: String(doc.body.innerText).replace(/\s+/g, " "),
        heads: ([...doc.querySelectorAll("h1,h2,h3,h4,h5,legend,summary,strong,.form-label")] as Obj[]).filter(inView).map(e => String(e.innerText).trim()),
        names: ([...doc.querySelectorAll("input:not([type=hidden])")] as Obj[]).filter(inView).map(e => String(e.value)), picks: ([...doc.querySelectorAll("select")] as Obj[]).filter(inView).map(e => String(e.selectedOptions[0]?.text ?? "").trim()) };
    });
    await picture(page, `4-link-${which.toLowerCase()}-${/Pop-up/.test(link) ? "pop-up" : "list"}`);
    if (tab) await tab.close();
    process.stdout.write(`\n[T74.4 row 4 ${which} ${width}] ${JSON.stringify({ ...seen, words: undefined })}\n`);
    return seen;
  }
  const sale = () => op.page.locator('[data-insp-control="part-timer/content/timer-from-funnel-values"]:visible select[aria-label="Timer"]'), name = () => op.control("Name in reports").locator("input").first();
  it(`T468.1-16 P10:R8-159 Values timer only and both at-zero destinations ${width}`, async()=>{
    const q=north().quote;
    const before=shop.stored(clock);
    await openTimer(q);
    expect((await sale().locator("option").allInnerTexts()).map((s:string)=>s.trim()).filter((s:string)=>/Sale|Other/.test(s))).toEqual(["Sale","Other"]);
    await chooseOption(sale(),"Sale");
    expect(await op.save()).toBe(200);
    const expected=structuredClone(before);
    expected[0]!.props.timer_id="t1";
    expect(shop.stored(clock)).toEqual(expected);
    const both=await links(q);
    expect((await both.allInnerTexts()).map((s:string)=>s.trim()).sort()).toEqual(there.North);
    const list=await follow("North",there.North[0]!);
    expect.soft(list.names).toContain("Early"); expect.soft(list.url).toContain(north().offer.id);
    const pop=await follow("North",there.North[1]!);
    expect.soft(pop.picks).toEqual(expect.arrayContaining(["Snow","A timer ends"]));
    await shop.timers(q,[{id:"t1",label:"Updated Sale",start:clock.ref,seconds:800},{id:"t2",label:"Other",start:clock.ref,seconds:900}]);
    await openTimer(q);
    expect(await sale().locator("option:checked").innerText()).toContain("Updated Sale");
    expect(shop.stored(clock)).toEqual(expected);
  },120000);
});
