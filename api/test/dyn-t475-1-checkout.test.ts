import { revealSetting } from "./helpers/dyn-look-style-fields";
// T74.2: leaving through the top opens one exit offer; its claim lowers the price and the lower price stays. From the page
// tasks/T74-tester.md alone, in the real page with a real mouse, at 390 and 1280. Every branch is a visit of its own.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser as closeExit, EARLY, emailQuestion, EXIT, FOUR_PLAN, go, hasBrowser, nickname, picture, plansOnly, startShop, text, title, wait, WIDTHS, type Obj, type Shop, type Visit } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const OFFER = "/lg/dyn/l8/offer";

describe("piece 6", () => { for (const width of WIDTHS) { describe(String(width), () => {
  let shop: Shop, quote: Awaited<ReturnType<Shop["quote"]>>, visit: Visit | undefined;
  beforeAll(async () => {
    shop = await startShop();
    quote = await shop.quote("Leave");
    const club = await shop.offer("Club", [FOUR_PLAN], [EARLY, EXIT]);
    const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, nickname, go("e_go")]);
    const pay = await shop.screen("Pay", [text("p_words", "Pick a plan."), go("p_go")]);
    const popup = await shop.screen("Exit pop-up", [title("x_title"), go("x_claim", "Claim", { do: "price_list", list: shop.listKey(club, "Exit"), close_popup: true }), go("x_no", "No thanks", { do: "popup_close" })],
      { headline_text: "Wait, {{v:s1}}", display_mode: "popup", dyn: { vars_section: { spans: { s1: { var: "answer:nick" } } } } });
    await shop.lay(quote, email, [pay, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
    await shop.timers(quote, [{ id: "t1", label: "Sale", start: pay.ref, seconds: 600 }]);
    await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout",
      props: { mode: "buy", source: { offer: club.id }, show: plansOnly, plans_look: "theme", price_shown: "total", timed_list: { list: shop.listKey(club, "Early"), timer: "t1" } } }, go("p_go")] } });
    await shop.popupRules(quote, [{ id: "leaving", popup: popup.ref, trigger: { kind: "leave_pointer" }, where: [pay.ref], once: true, shape: "sheet" }]);
    // Edit this pop-up › Exit offer › Decline as Text link, by hand.
    const op = await shop.editor(width);
    await op.open(popup.ref, quote.ref);
    await op.layer(/Exit offer/);
    const offer = op.page.locator('[data-insp-entry="part-exit-offer"]:visible');
    await offer.locator('[data-insp-tab-btn="Style"]').click();
    // T115 folds secondary Style settings, including Decline as.
    await revealSetting(offer.locator('[data-insp-control="part-exit-offer/style/decline-as"]'));
    await op.choose("Decline", "Text link");
  
    expect(await op.save(), "SET-UP: the pop-up is saved").toBe(200);
    await op.page.context().close();
    shop.live(quote);
  }, 180_000);
  afterEach(async () => { await visit?.close(); visit = undefined; });
  afterAll(async () => { await shop?.close(); await closeExit(); }, 60_000);

  const claim = () => visit!.named("Claim");
  /** The prices a person sees, without the crossed ones. */
  const prices = () => visit!.page.evaluate(() => {
    const price = (e: Obj) => /^\$\d+\.\d\d$/.test(String(e.innerText ?? "").trim()), all = [...globalThis.document.body.querySelectorAll("*")] as Obj[];
    const crossed = (e: Obj) => { for (let at: Obj | null = e; at; at = at.parentElement) if (globalThis.getComputedStyle(at).textDecorationLine.includes("line-through")) return true; return false; };
    return all.filter(e => price(e) && ![...e.children].some(price) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !crossed(e)).map(e => String(e.innerText).trim());
  }) as Promise<string[]>;
  const now = (cents: string) => expect.poll(prices, { timeout: 15_000 }).toEqual([cents]);
  async function toPay(price = true, before?: (page: Visit["page"]) => Promise<unknown>) {
    visit = await shop.visitor(quote, width, before);
    await visit.typeInto("q_email", visit.email); await visit.typeInto("q_nick", "Jo");
    await visit.page.mouse.move(width / 2, 450);
    await visit.press("Continue");
    await visit.page.locator('[data-question-id="p_words"]').waitFor();
    if (price) await now("$19.99");
    return visit;
  }
  async function leave(x: number, y: number) {
    const { page } = visit!, n = await page.evaluate(() => globalThis.__left.length);
    await page.mouse.move(width / 2, 450); await page.waitForTimeout(100);
    // Towards the edge, over it, and out.
    await page.mouse.move(Math.min(Math.max(x, 2), width - 2), Math.min(Math.max(y, 2), 898), { steps: 8 }); await page.mouse.move(x, y);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => globalThis.__left.length), "SET-UP: the page heard the pointer leave").toBeGreaterThan(n);
  }
  const top = () => leave(width / 2, -10);
  async function opened() { await toPay(); await top(); await claim().waitFor(); await visit!.page.waitForTimeout(600); return visit!; }
  const closed = () => claim().waitFor({ state: "hidden" });
  const onPay = async () => expect(await visit!.page.locator('[data-question-id="p_words"]').isVisible()).toBe(true);


  it(`T475.1-10 P10:R7-436 leave at $19.99, see the exit price before Claim and pay it after ${width}`, async () => {
    const {page} = await opened();
    const sheet = page.locator("[data-lg-dyn-popup-open]:visible");
    expect.soft(await sheet.innerText(), "sheet before Claim must already show the offered price").toContain("$12.49");
    await claim().click();
    await closed();
    await now("$12.49");
    await onPay();
  });
}); } });

import { closeBrowser } from "./helpers/t07-checkout";
import { openCheckout, inspect } from "./helpers/dyn-t475-checkout";

describe("piece 7", () => {
  afterAll(closeBrowser, 15000);
  for (const width of [375,390,1280]) {
    it(`T475.1-11 P10:R7-433 pick another plan in buy mode, update summary and payment ${width}`, async () => {
      const c = await openCheckout(width,"two-plans", {
        show:{plans:true,payment:true,summary:true,guarantee:true}, plans_look:"cards",
        price_shown:"per_day", cross_unit:true, show_save_line:true, only_on_discount:false,
        texts:{discount_line:"List {list} less {%} or {amount}"}
      });
      try {
        await c.enter();
        const cards = c.page.locator("[data-l9-plan]:visible");
        expect(await cards.count()).toBe(2);
        expect(await cards.first().getAttribute("aria-checked")).toBe("true");
        const before = await inspect(c);
        await cards.last().tap();
        await expect.poll(async () => (await inspect(c)).total).not.toBe(before.total);
        expect(await cards.last().getAttribute("aria-checked")).toBe("true");
        const view = await inspect(c);
        expect.soft(view.summary).not.toMatch(/\{(?:list|%|amount)\}/);
        expect.soft(view.summary).toContain("List");
        expect.soft(view.total).toContain("$20.00");
        expect.soft(view.button).toContain("$20.00");
        expect.soft(view.crossed.length).toBeGreaterThanOrEqual(4);
        await c.enabled();
      } finally { await c.close(); }
    }, 30000);
    it(`T475.1-13 P10:R7-329 change summary box, legal and secure lines separately on visitor ${width}`, async () => {
      const baseline = await openCheckout(width,"unlinked");
      const targets = ["[data-l9-summary]:visible","[data-l9-checkout]:visible","[data-l9-checkout]:visible"];
      const shots: Buffer[] = [];
      try {
        await baseline.enter();
        for (const target of targets) shots.push(await baseline.page.locator(target).first().screenshot());
      } finally { await baseline.close(); }
      const edits = [
        {summary_look:{summary_look:"boxed"}},
        {pay_look:{card_fields:"boxed",legal_line_above:"Terms apply today"}},
        {pay_look:{card_fields:"boxed",secure_line:"Secure payment here"}}
      ];
      for (const [i,edit] of edits.entries()) {
        const c = await openCheckout(width,"unlinked",edit);
        try {
          await c.enter();
          const target = c.page.locator(targets[i]!).first();
          const copy = ["","Terms apply today","Secure payment here"][i]!;
          if (copy) expect.soft(await target.innerText()).toContain(copy);
          expect.soft((await target.screenshot()).equals(shots[i]!),JSON.stringify(edit)).toBe(false);
        } finally { await c.close(); }
      }
    }, 60000);
  }
});

describe("piece 8", () => {
  afterAll(closeBrowser,15000);
  for (const width of [390,1280]) {
    it(`T475.1-14 P10:R8-114 measure live checkout timer from first second through expiry ${width}`, async () => {
      const c = await openCheckout(width,"sale");
      try {
        await c.enter();
        const start = performance.now();
        const initial = await c.remaining();
        expect(initial).toBeGreaterThanOrEqual(58);
        await c.page.waitForFunction("window.saleEnded === true", undefined, {timeout:63000});
        const elapsed = (performance.now() - start)/1000;
        console.table([{control:"t1", stored:60, initial, elapsed}]);
        expect(Math.abs(elapsed-initial)).toBeLessThan(1.5);
        expect((await inspect(c)).total).toContain("$29.99");
      } finally {await c.close();}
    },75000);
  }
});
