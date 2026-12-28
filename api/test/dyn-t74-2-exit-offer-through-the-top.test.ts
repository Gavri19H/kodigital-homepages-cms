import { revealSetting } from "./helpers/dyn-look-style-fields";
// T74.2: leaving through the top opens one exit offer; its claim lowers the price and the lower price stays. From the page
// tasks/T74-tester.md alone, in the real page with a real mouse, at 390 and 1280. Every branch is a visit of its own.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, EARLY, emailQuestion, EXIT, FOUR_PLAN, go, hasBrowser, nickname, picture, plansOnly, startShop, text, title, wait, WIDTHS, type Obj, type Shop, type Visit } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const OFFER = "/lg/dyn/l8/offer";

describe.skipIf(!hasBrowser).each(WIDTHS)("T74.2 Leave through the top, at %i", width => {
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
    await picture(op.page, "2-exit-offer-editor");
    expect(await op.save(), "SET-UP: the pop-up is saved").toBe(200);
    await op.page.context().close();
    shop.live(quote);
  }, 180_000);
  afterEach(async () => { await visit?.close(); visit = undefined; });
  afterAll(async () => { await shop?.close(); await closeBrowser(); }, 60_000);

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

  it("row 1: through the side, halfway down: no sheet", async () => {
    await toPay();
    expect(await visit!.page.evaluate(() => [globalThis.matchMedia("(hover: hover)").matches, globalThis.matchMedia("(pointer: fine)").matches]), "SET-UP: a hovering mouse").toEqual([true, true]);
    await leave(width + 10, 450); await wait(1500); expect(await claim().count(), "right").toBe(0);
    await leave(-10, 450); await wait(1500); expect(await claim().count(), "left").toBe(0);
  }, 60_000);

  it("row 2: through the top: one bottom sheet, 'Wait, Jo', Claim and an underlined No thanks", async () => {
    const { page } = await opened();
    await picture(page, "2-exit-offer-open");
    const seen = await page.evaluate(() => {
      const shown = (e: Obj) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }), doc = globalThis.document;
      const sheets = ([...doc.querySelectorAll('[role="dialog"], dialog')] as Obj[]).filter(shown);
      const no = ([...doc.querySelectorAll("button, a, [role=button]")] as Obj[]).filter(e => shown(e) && e.innerText.trim() === "No thanks");
      // The sheet itself: the largest box around Claim that doesn't fill the window (the dialog around it holds the dimmed page).
      let panel = ([...doc.querySelectorAll("button")] as Obj[]).find(e => shown(e) && e.innerText.trim() === "Claim");
      while (panel?.parentElement && panel.parentElement.getBoundingClientRect().height < globalThis.innerHeight - 1) panel = panel.parentElement;
      const box = panel?.getBoundingClientRect();
      return { sheets: sheets.length, words: sheets[0]?.innerText.replace(/\s+/g, " ").trim(), gap: box && Math.round(globalThis.innerHeight - box.bottom), above: box && box.top > 100,
        no: no.length, line: no.some(e => [e, ...e.querySelectorAll("*")].some((one: Obj) => globalThis.getComputedStyle(one).textDecorationLine.includes("underline"))) };
    });
    expect(seen).toMatchObject({ sheets: 1, gap: 0, above: true, no: 1, line: true });
    expect(seen.words).toContain("Wait, Jo"); expect(seen.words).toContain("Claim");
  }, 60_000);

  it("rows 3 and 4: No thanks closes it on Pay at $19.99; the top again: no second sheet", async () => {
    const { page } = await opened();
    await visit!.press("No thanks"); await closed(); await onPay(); await now("$19.99");
    await wait(500); await top(); await wait(2000);
    expect(await claim().count(), "row 4").toBe(0);
    await onPay(); expect(await prices()).toEqual(["$19.99"]);
    await page.waitForTimeout(0);
  }, 60_000);

  async function claimed(times: 1 | 2) {
    const { page } = await opened(), box = (await claim().boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.evaluate(() => { globalThis.__down = []; globalThis.document.addEventListener("pointerdown", () => globalThis.__down.push(performance.now()), true); });
    await page.mouse.move(x, y);
    if (times === 1) await page.mouse.click(x, y);
    else await page.evaluate(() => 0).then(async () => { const from = Date.now(); await page.mouse.click(x, y); await wait(Math.max(0, 80 - (Date.now() - from))); await page.mouse.click(x, y); });
    await closed(); await now("$12.49"); await onPay();
    await wait(1500); expect(await prices(), "it stays").toEqual(["$12.49"]);
    return page;
  }
  it("row 5: Claim once: the sheet closes, $19.99 becomes exactly $12.49", async () => { await picture(await claimed(1), "2-exit-offer-claimed"); }, 60_000);
  it("row 5: Claim twice, 80 ms apart at the same spot: the same", async () => {
    const page = await claimed(2), [first, second] = await page.evaluate(() => globalThis.__down as number[]);
    expect(second! - first!, "SET-UP: two presses about 80 ms apart").toBeGreaterThan(40); expect(second! - first!).toBeLessThan(200);
  }, 60_000);
  it("row 6: reloaded after the claim: Pay still shows $12.49", async () => {
    const page = await claimed(1); await page.reload(); await page.locator('[data-question-id="p_words"]').waitFor();
    await now("$12.49"); await wait(1500); expect(await prices()).toEqual(["$12.49"]);
  }, 60_000);
  it("row 7: Back to Email after the claim, and Continue: still $12.49", async () => {
    const page = await claimed(1);
    await visit!.press("Back"); await page.locator('[data-question-id="e_words"]').waitFor(); await page.locator('[data-question-id="p_words"]').waitFor({ state: "hidden" });
    await visit!.press("Continue"); await page.locator('[data-question-id="p_words"]').waitFor();
    await now("$12.49"); await wait(1500); expect(await prices()).toEqual(["$12.49"]);
  }, 60_000);
  it("row 8: the first prices are held: Claim is pressed before they come, and counts when they do", async () => {
    let began = 0, done = 0, release = () => {}, held = "";
    const gate = new Promise<void>(open => { release = open; });
    await toPay(false, page => page.route(url => url.pathname === OFFER, async route => {
      const asks = route.request().url() + " " + (route.request().postData() ?? "");
      if (route.request().method() !== "POST" || began || /reached"?[=:]"?(1|true)/.test(asks)) return route.fallback();
      began = Date.now(); held = asks.slice(-300); await gate; done = Date.now(); return route.fallback();
    }));
    await expect.poll(() => began, { timeout: 8000, message: "SET-UP: the first request for prices is held" }).toBeGreaterThan(0);
    await top(); await claim().waitFor(); await visit!.page.waitForTimeout(500);
    expect(done, "SET-UP: still held").toBe(0);
    await visit!.press("Claim"); await wait(2000); release();
    await expect.poll(() => done).toBeGreaterThan(0);
    expect(done - began, "SET-UP: within 15 seconds: " + held).toBeLessThan(15_000);
    await closed(); await now("$12.49"); await onPay();
    await wait(1500); expect(await prices()).toEqual(["$12.49"]);
  }, 60_000);
});
