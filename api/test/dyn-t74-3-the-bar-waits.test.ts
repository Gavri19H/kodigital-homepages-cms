// T74.3: a bar pinned to the top waits for its own moment, then stands there. From the page tasks/T74-tester.md alone: the wait
// is typed in the real editor, and the page measures itself, frame by frame, from the moment Pay becomes the current screen.
import { exactWait } from "./helpers/page-ready";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, emailQuestion, FOUR_PLAN, go, hasBrowser, picture, plansOnly, startShop, text, WIDTHS, type Obj, type Shop, type Visit } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Seen { pay: number; bar: number; special: number; digits: number; early: string[]; clock: string; paint: string }

/** Runs in the page: writes down the first frame in which each of the three can be seen, counted from Pay's first frame. */
function watch() {
  const w = globalThis, seen: Obj = w.__seen = { pay: 0, bar: 0, special: 0, digits: 0, early: [], clock: "", paint: "" };
  const at = (id: string): Obj | null => {
    const special = w.document.querySelector('[data-question-id="s_special"]'), bar = special?.closest('[data-lg-stick], [data-component-type="Stack"]') ?? null;
    if (id === "s_bar") return bar;
    if (id !== "s_timer") return w.document.querySelector(`[data-question-id="${id}"]`);
    return bar ? (bar as Obj).querySelector("[data-lg-timer-digits]") : null;
  };
  w.__t74at = at;
  const visible = (e: Obj | null) => {
    if (!e?.isConnected || !e.checkVisibility({ visibilityProperty: true })) return false;
    let clear = 1; for (let one: Obj | null = e; one; one = one.parentElement) clear *= Number(w.getComputedStyle(one).opacity);
    const box = e.getBoundingClientRect();
    return clear > 0.01 && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < w.innerHeight && box.right > 0 && box.left < w.innerWidth;
  };
  const frame = (now: number) => {
    const words = at("p_words");
    if (!seen.pay && words?.checkVisibility()) seen.pay = now;
    if (seen.pay) {
      for (const [name, id] of [["bar", "s_bar"], ["special", "s_special"], ["digits", "s_timer"]] as const) if (!seen[name] && visible(at(id))) {
        seen[name] = now;
        if (name === "digits") seen.clock = at(id)!.innerText.replace(/\s+/g, "");
        if (name === "bar") seen.paint = w.getComputedStyle(at(id)).backgroundColor;
      }
    }
    w.requestAnimationFrame(frame);
  };
  w.requestAnimationFrame(frame);
}

describe.skipIf(!hasBrowser).each(WIDTHS)("T74.3 The bar waits for its turn, at %i", width => {
  let shop: Shop, quote: Awaited<ReturnType<Shop["quote"]>>, pay: Awaited<ReturnType<Shop["screen"]>>, visit: Visit | undefined;
  /** 'Extra wait before it starts' of the Sticky bar, typed and saved in the editor. */
  async function saveWait(seconds: string) {
    const op = await shop.editor(width);
    await op.open(pay.ref, quote.ref); await op.layer(/Sticky bar/); await op.tab("Animation");
    // T235 merges Entrance into the look list. The bar's own Arrives choice stays under More.
    const animation = op.page.locator('[data-insp-entry="part-sticky"] [data-insp-tab="Animation"]:visible');
    const entrance = animation.locator('[data-look-key="motion.in.type"] select:visible');
    const timing = op.page.locator('[data-part-start="s_bar"]:visible');
    const wait = timing.locator("[data-timing-wait] input:enabled");
    await entrance.selectOption({ label: "None" });
    // T115 moves the wait to Timing. A positive wait from the screen is shown as At time.
    await animation.locator("[data-part-timing]").click();
    await wait.fill(seconds);
    await wait.press("Tab");
    await picture(op.page, `3-bar-editor-${seconds}`);
    expect(await op.save(), "SET-UP: saved").toBe(200);
    await op.open(pay.ref, quote.ref); await op.layer(/Sticky bar/); await op.tab("Animation");
    const enter = await entrance.evaluate((el: Obj) => el.selectedOptions[0].text);
    const arrival = animation.locator('[data-insp-control="part-sticky/animation/arrives"]');
    if (!await arrival.isVisible()) await animation.locator('[data-part-fold="More"] > summary').click();
    const arrives = await arrival.locator('[data-insp-option][aria-pressed=true]:visible, select:visible').evaluate((el: Obj) =>
      el.selectedOptions ? el.selectedOptions[0].text : el.innerText.trim());
    await animation.locator("[data-part-timing]").click();
    // T226.3 draws Starts as a list or a choice bar according to the space available.
    const kept = await wait.inputValue();
    const starts = await timing.locator('select[data-timing-starts]:visible, [data-timing-starts] + [data-choice-bar] button[aria-pressed=true]:visible')
      .evaluate((el: Obj) => el.selectedOptions ? el.selectedOptions[0].text : el.innerText.trim());
    expect([kept, enter, starts, arrives], "SET-UP: what the editor shows after loading again").toEqual([seconds, "None", "At time", "Already there"]);
    await op.page.context().close();
  }
  beforeAll(async () => {
    shop = await startShop();
    quote = await shop.quote("Bar");
    const club = await shop.offer("Club", [FOUR_PLAN]);
    const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, go("e_go")]);
    const bare = await shop.screen("Pay", [text("p_words", "Pick a plan."), go("p_go")]);
    pay = bare;
    await shop.lay(quote, email, [pay, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
    await shop.timers(quote, [{ id: "t1", label: "Sale", start: pay.ref, seconds: 600 }]);
    await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [
      { type: "Stack", question_id: "s_bar", props: { dyn: { stick: { to: "top" } } }, children: [text("s_special", "Special"), { type: "Timer", question_id: "s_timer", props: { timer_id: "t1" } }] },
      text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout", props: { mode: "buy", source: { offer: club.id }, show: plansOnly, plans_look: "theme", price_shown: "total" } },
      ...Array.from({ length: 12 }, (_, i) => text("p_long" + i, "What the plan holds, week by week, and what to expect. ".repeat(width < 768 ? 12 : 28))), go("p_go")] } });
    shop.live(quote);
    await saveWait("11.4");
  }, 180_000);
  afterEach(async () => { await visit?.close(); visit = undefined; });
  afterAll(async () => { await shop?.close(); await closeBrowser(); }, 60_000);

  const seen = () => visit!.page.evaluate(() => globalThis.__seen) as Promise<Seen>;
  async function openPay() {
    visit = await shop.visitor(quote, width, page => page.addInitScript(watch));
    await visit.typeInto("q_email", visit.email); await visit.press("Continue");
    await visit.page.locator('[data-question-id="p_words"]').waitFor();
    return visit.page;
  }
  /** Until all three have been seen; if they never are, what stood there instead. */
  async function allSeen() {
    const { page } = visit!, end = Date.now() + 20_000;
    for (;;) {
      const one = await seen();
      if (Math.min(one.bar, one.special, one.digits) > 0) return one;
      if (Date.now() > end) throw new Error("never all three: " + JSON.stringify(one) + " " + await page.evaluate(() => { const e = globalThis.__t74at("s_special"), bar = globalThis.__t74at("s_bar"); return e ? (bar ?? e.parentElement).outerHTML.slice(0, 1500) : "no Special: " + globalThis.document.body.innerText.slice(0, 200); }));
      await page.waitForTimeout(200);
    }
  }
  /** All three within 50 ms of the wait, none before it. */
  function moment(one: Seen, ms: number) {
    const after = { bar: one.bar - one.pay, special: one.special - one.pay, digits: one.digits - one.pay };
    process.stdout.write(`\n[T74.3 ${width}] wait ${ms}: ${JSON.stringify(after)} clock ${one.clock} bar ${one.paint}\n`);
    for (const [name, at] of Object.entries(after)) { expect(at, name + " not before").toBeGreaterThan(ms - 50); expect(at, name + " not after").toBeLessThan(ms + 50); }
  }

  it("rows 1 and 2: at 11.4 seconds all three; the timer reads about 9:49 and falls; one screen down the bar is still at the top", async () => {
    const page = await openPay();
    await exactWait(page, 4000);
    expect(await seen()).toMatchObject({ bar: 0, special: 0, digits: 0 });
    await picture(page, "3-bar-before");
    const one = await allSeen(); moment(one, 11_400);
    expect(await page.evaluate(() => globalThis.scrollY), "SET-UP: not scrolled").toBe(0);
    const secs = (said: string) => { const [, m, s] = /(\d+)\D+(\d{2})/.exec(said) ?? []; return Number(m) * 60 + Number(s); };
    expect(Math.abs(secs(one.clock) - 589), one.clock).toBeLessThanOrEqual(1);
    await exactWait(page, 3000);
    const later = await page.evaluate(() => String(globalThis.__t74at("s_timer")?.innerText ?? "").replace(/\s+/g, "")) as string;
    expect(secs(one.clock) - secs(later), `${one.clock} and then ${later}`).toBeGreaterThanOrEqual(2);
    await picture(page, "3-bar-after");
    // Row 2.
    await page.mouse.move(width / 2, 600); await page.mouse.wheel(0, 900);
    await expect.poll(() => page.evaluate(() => globalThis.scrollY), { timeout: 5000 }).toBeGreaterThan(850);
    await page.waitForTimeout(500);
    const bar = await page.evaluate(() => globalThis.__t74at("s_bar").getBoundingClientRect().top as number);
    expect([Math.round(bar), await page.locator('[data-question-id="s_special"]').isVisible()], "row 2").toEqual([0, true]);
    await picture(page, "3-bar-scrolled");
  }, 90_000);

  it("row 3: Pay afresh after the wait is saved as 2 s: all three at two seconds", async () => {
    await saveWait("2");
    const page = await openPay();
    moment(await allSeen(), 2000);
    await page.waitForTimeout(0);
  }, 90_000);
});
