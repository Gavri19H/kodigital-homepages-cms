// T79.1: coming back from the PayPro shop inside Checkout adds no visit. Written from the page alone (tasks/T79-tester.md),
// before any product code was read. The set-up, and how views are counted per window, stand in helpers/t79-shop.ts.
// Rows 3 to 7 look at the same visit: each is a case of its own, so that a red row 3 doesn't hide row 4.
// Controls for a count of zero: row 11 for row 10; for row 3 the case "row 3 (control)", the plain link in that same frame.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, deliver, GO, hasBrowser, openShop, PAY, returnInFrame, STATUS, THANKS, until, wait, type Returned, type Shop, type Status } from "./helpers/t79-shop";

const LONG = 90_000, AWAITING = "Your PayPro order is awaiting payment confirmation.";
let open: Shop | undefined;
const shopOf = async (options?: Parameters<typeof openShop>[0]) => open = await openShop(options);
afterEach(async () => { await open?.close(); open = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

/** One line per row in the run's log; a red one tells every request that matters. */
function line(row: string, shop: Shop, got: unknown, want: unknown, note = "") {
  const right = JSON.stringify(got) === JSON.stringify(want);
  console.error(`T79.1 row ${row} | ${right ? "RIGHT" : "WRONG"} | got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)} | ${note}${shop.errors.length ? " | errors: " + shop.errors.join("; ") : ""}${right ? "" : "\n" + shop.story()}`);
  expect(got).toEqual(want);
}
/** The set-up itself: every tracking request was understood, /lg/attempt was answered at once. */
function sound(shop: Shop) {
  expect(shop.errors.filter(one => /tracking|crashed|elsewhere/.test(one)), "SET-UP").toEqual([]);
  expect(shop.lines.filter(one => one.what === "attempt" && (one.ms > 1000 || one.status >= 400)).map(one => `${one.path} ${one.status} ${one.ms} ms`), "SET-UP: /lg/attempt").toEqual([]);
}

describe.runIf(hasBrowser)("T79.1 the shop inside the page", () => {
  it("row 1: the public link is one view of the main window", async () => {
    const shop = await shopOf();
    await shop.open(); await wait(3000);
    sound(shop);
    line("1", shop, { main: shop.views("main"), frame: shop.views("frame") }, { main: 1, frame: 0 });
  }, LONG);

  it("row 2: two taps on the same spot within 300 ms open one shop", async () => {
    const shop = await shopOf();
    await shop.open(); await shop.toPay();
    await shop.named(PAY).scrollIntoViewIfNeeded(); await wait(300);
    const box = (await shop.named(PAY).boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    shop.slow.payment = 3000;
    const was = (await shop.page.evaluate("window.__t79.presses.length")) as number;
    await Promise.all([shop.page.touchscreen.tap(x, y), wait(100).then(() => shop.page.touchscreen.tap(x, y))]);
    await until(() => shop.side.opened.length > 0, 20_000);
    await wait(5000); // a second shop would come from an answer that is 3 s late
    const presses = ((await shop.page.evaluate("window.__t79.presses")) as number[][]).slice(was);
    expect(presses.length, "SET-UP: two taps").toBe(2);
    expect(presses[1]![0]! - presses[0]![0]!, "SET-UP: the taps' distance in ms").toBeLessThan(300);
    line("2", shop, shop.side.opened.length, 1, `taps ${Math.round(presses[1]![0]! - presses[0]![0]!)} ms apart; ${shop.page.frames().length - 1} frame(s)`);
  }, LONG);

  describe.each(Object.keys(STATUS) as Status[])("return %s in the frame", status => {
    let shop: Shop, back: Returned, stopped: unknown;
    const visit = async () => {
      if (stopped) throw stopped;
      if (!back) try { shop = await openShop(); back = await returnInFrame(shop, status); await shop.picture(`1-return-${status}`); } catch (error) { stopped = error; throw error; }
      return back;
    };
    afterAll(async () => { await shop?.close(); }, 30_000);

    it(`row 3: ${status} adds no view`, async () => {
      const got = await visit();
      sound(shop);
      expect(shop.lines.filter(one => one.what === "return").length, "SET-UP: one return").toBe(1);
      line(`3 ${status}`, shop, { main: got.mainViews, frame: got.frameViews }, { main: 1, frame: 0 }, `back at ${got.location}`);
    }, LONG);

    it(`row 4: ${status} tells the page once, ${STATUS[status]}`, async () => {
      const got = await visit();
      line(`4 ${status}`, shop, got.messages.map(one => [/"(completed|declined|waiting|review)"/.exec(one.data)?.[1] ?? one.data, one.origin]), [[STATUS[status], shop.site]], got.messages.map(one => one.data).join(" "));
    }, LONG);

    if (status === "Declined") it("row 5: declined offers Try again", async () => {
      await visit();
      const early = await shop.named("Try again").isVisible();
      expect(await deliver(shop), "SET-UP: a held message").toBeGreaterThan(0);
      const there = await until(() => shop.named("Try again").isVisible(), 10_000);
      await shop.picture("1-try-again");
      line("5", shop, { before: early, after: there }, { before: false, after: true }, (await shop.reads()).replace(/\s+/g, " ").slice(0, 300));
    }, LONG);

    if (status === "Processed") {
      it("row 6: completed says that the order awaits its confirmation", async () => {
        await visit();
        expect(await deliver(shop), "SET-UP: a held message").toBeGreaterThan(0);
        const there = await until(async () => (await shop.reads()).includes(AWAITING), 10_000);
        await shop.picture("1-awaiting");
        line("6", shop, { said: there, thanks: (await shop.reads()).includes(THANKS) }, { said: true, thanks: false }, (await shop.reads()).replace(/\s+/g, " ").slice(0, 300));
      }, LONG);
      it("row 7: once the account reports the order, Thanks opens", async () => {
        await visit();
        if (!shop.side.opened.at(-1)?.searchParams.get("x-planId")) throw new Error("SET-UP: the shop was opened without x-planId: " + [...shop.side.opened.at(-1)?.searchParams.keys() ?? []].join(","));
        const early = (await shop.reads()).includes(THANKS), asked = shop.side.asked29.length;
        shop.side.payproPaid = true;
        const there = await until(async () => (await shop.reads()).includes(THANKS), 45_000);
        await shop.picture("1-thanks");
        line("7", shop, { before: early, after: there }, { before: false, after: true }, `account asked ${shop.side.asked29.slice(asked).filter(one => /status$/.test(one.line)).length} more time(s); ${(await shop.reads()).replace(/\s+/g, " ").slice(0, 200)}`);
      }, LONG);
    }
    if (status === "Waiting") it("row 3 (control): the plain link in that same frame is counted", async () => {
      await visit();
      const was = shop.views("frame"), frame = shop.page.frames().find(one => one !== shop.page.mainFrame() && one.url().startsWith(shop.site));
      if (!frame) throw new Error("SET-UP: the return isn't in a frame any more");
      await frame.goto(shop.address); await wait(3000);
      line("3 control", shop, shop.views("frame") - was, 1);
    }, LONG);
  });

  // Outside the table: nothing is held and the buyer does nothing.
  it("extra: a return that nobody holds back: one message, the shop's frame goes, the checkout goes on", async () => {
    const shop = await shopOf(), back = await returnInFrame(shop, "Processed", false);
    sound(shop);
    const frames = await Promise.all(shop.page.frames().filter(one => one !== shop.page.mainFrame()).map(async one => (await one.locator("body").innerText().catch(() => "")).trim()));
    const said = (await shop.reads()).includes(AWAITING);
    shop.side.payproPaid = true;
    const thanks = await until(async () => (await shop.reads()).includes(THANKS), 45_000);
    line("extra", shop, { messages: back.messages.length, words: frames.join(""), said, thanks, main: shop.views("main"), frame: shop.views("frame") }, { messages: 1, words: "", said: true, thanks: true, main: 1, frame: 0 }, `${frames.length} frame(s) left`);
  }, LONG);

  it("row 8: a declined return in the main window is a second view", async () => {
    const shop = await shopOf({ delivery: "redirect" });
    await shop.open(); await shop.toPay();
    await shop.named(PAY).click();
    await shop.page.getByText("The stand-in shop").waitFor({ timeout: 20_000 });
    const was = shop.views("main");
    await shop.page.getByRole("button", { name: "Declined", exact: true }).click();
    await shop.page.waitForURL(url => url.origin === shop.site, { timeout: 15_000 });
    await until(() => shop.views("main") > was, 5000); await wait(3000);
    sound(shop);
    line("8", shop, { before: was, main: shop.views("main"), frame: shop.views("frame") }, { before: 1, main: 2, frame: 0 });
  }, LONG);

  it("row 9: a reload is a second view", async () => {
    const shop = await shopOf();
    await shop.open(); await wait(1500);
    const was = shop.views("main");
    await shop.page.reload(); await shop.named(GO).waitFor(); await wait(3000);
    sound(shop);
    line("9", shop, { before: was, main: shop.views("main"), frame: shop.views("frame") }, { before: 1, main: 2, frame: 0 });
  }, LONG);

  /** A blank page of the same site in a fresh window, with an address framed in it: what that window sent. */
  async function framed(shop: Shop, address: string) {
    const page = await shop.fresh(false), from = shop.lines.length;
    await page.goto(shop.blank);
    await page.evaluate(src => { const doc = (globalThis as unknown as { document: any }).document, frame = doc.createElement("iframe"); frame.src = src; frame.width = "360"; frame.height = "600"; doc.body.append(frame); }, address); // eslint-disable-line @typescript-eslint/no-explicit-any
    const loaded = await until(() => shop.lines.slice(from).some(one => one.what === "page" && one.from === "frame" && one.status === 200), 10_000);
    await page.waitForLoadState("networkidle").catch(() => {}); await wait(3000);
    expect(loaded, "SET-UP: the framed page came\n" + shop.story()).toBe(true);
    return { main: shop.views("main", from), frame: shop.views("frame", from) };
  }
  it("row 10: the marked return address in a frame, without a payment, is no view", async () => {
    const shop = await shopOf();
    const { location } = await returnInFrame(shop, "Review");
    expect(location, "SET-UP: the redirect's address").toMatch(/lg_pp_return=1&outcome=review/);
    const got = await framed(shop, new URL(location, shop.site).href);
    sound(shop);
    line("10", shop, got, { main: 0, frame: 0 }, location);
  }, LONG);
  it("row 11: the plain public link in a frame is one view", async () => {
    const shop = await shopOf();
    const got = await framed(shop, shop.address);
    sound(shop);
    line("11", shop, got, { main: 0, frame: 1 });
  }, LONG);
});
