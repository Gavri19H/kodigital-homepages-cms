// T65.1: back from the PayPro shop to a freshly loaded page, the buyer pays without waiting, and never twice.
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser } from "./helpers/t07-checkout";
import { button, FAILED, MEMBER, PAY, wait, walk, words, type Seat, type Standing } from "./helpers/dyn-t65-shop";

afterAll(closeBrowser, 30_000);
const LIMIT = 90_000, once = ["24.99 USD"];

describe.skipIf(!hasBrowser)("T65.1 same-tab retry", () => {
  // Not a row: a page the browser kept (it gets the two events of being put away and brought back) replaces its attempt
  // already, so that what the rows below ask of a replacement is known to be seen.
  it("set-up: a kept page's second press is seen as one replacement and one payment", () => walk({ stays: true }, async v => {
    await v.toPay(v.page); await v.press(v.page);
    await expect.poll(() => v.openings.length, { timeout: 12_000 }).toBe(1);
    await v.page.evaluate(() => {
      const w = globalThis as any;
      for (const name of ["pagehide", "pageshow"]) w.dispatchEvent(new w.PageTransitionEvent(name, { persisted: true }));
    });
    await v.press(v.page);
    await expect.poll(() => v.openings.length, { timeout: 12_000 }).toBe(2);
    await v.quiet();
    expect(v.replacement()).toEqual([]);
    expect(v.facts()).toEqual({ issued: 2, openings: 2, charges: once, purchases: 0 });
  }), LIMIT);

  it("row 1: RETURN, Pay is ready and the shop was opened once", () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); await v.back();
    await v.ready(v.page);
    await v.quiet();
    expect(await button(v.page, PAY).isEnabled()).toBe(true);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: [], purchases: 0 });
  }), LIMIT);

  for (const twice of [false, true]) it(`row 2: Pay tapped ${twice ? "twice quickly, the address three seconds late" : "once"}`, () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); await v.back();
    if (twice) v.line.delay = 3000;
    await v.press(v.page, PAY, twice);
    await expect.poll(() => v.openings.length, { timeout: 12_000 }).toBeGreaterThan(1);
    await v.atShop(v.page);
    await v.quiet();
    expect(v.facts()).toEqual({ issued: 2, openings: 2, charges: once, purchases: 0 });
    expect(v.replacement()).toEqual([]);
    expect(v.page.url()).toBe(v.issued[1]!.url.href);
    expect(v.page.context().pages()).toEqual([v.page]);
  }), LIMIT);

  it("row 3: the replacement's reply is cut midway", () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); await v.back();
    v.line.cut = true;
    await v.press(v.page);
    await expect.poll(() => v.cuts, { timeout: 12_000 }).toBeGreaterThan(0);
    await words(v.page, FAILED).waitFor();
    await v.quiet();
    expect(await words(v.page, FAILED).count()).toBe(1);
    expect(v.facts()).toEqual({ issued: 2, openings: 1, charges: [], purchases: 0 });
    expect(v.replacement()).toEqual([]);
  }), LIMIT);

  for (const standing of ["pending order", "receipt alone"] satisfies Standing[]) it(`row 4: ${standing}, then Pay`, () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); v.stand(standing); await v.back();
    // Pay may already be closed here; where it can be pressed, it is.
    const open = await v.ready(v.page).then(() => true, () => false);
    if (open) await v.press(v.page);
    await v.quiet(4000);
    console.error(`T65.1 row 4, ${standing}: Pay ${open ? "pressed" : "couldn't be pressed"}; ${await v.story()}`);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: [], purchases: 0 });
  }), LIMIT);

  it("row 5: paid before RETURN, then Pay", () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); v.stand("paid"); await v.back();
    const told = words(v.page, MEMBER);
    await told.or(button(v.page, PAY)).first().waitFor();
    if (!await told.count()) await v.press(v.page);
    await told.waitFor();
    // The message's own Continue is the one nearest to it, not the screen's.
    const near = told.locator("xpath=ancestor::*[.//button[normalize-space()='Continue']][1]").getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first();
    await near.tap();
    await words(v.page, "That is all.").waitFor();
    await v.quiet();
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: once, purchases: 0 });
    // The ear itself works: a purchase event of the page's own reaches it.
    await v.page.evaluate(() => (globalThis as any).__LG_DYN__.emit("purchase", { transaction_id: "control", first_purchase: "first", kind: "plan" }));
    await expect.poll(() => v.purchases.length, { timeout: 5000, message: "SET-UP: the ear for purchase events" }).toBe(1);
  }), LIMIT);

  for (const order of ["the returning window first", "the returning window first, paid only after the other's press", "the other window first"]) it(`row 6: two windows, ${order}`, () => walk({}, async v => {
    const other: Seat = await v.another(), mine = v.seat;
    try {
      await v.toPay(v.page); await v.toPay(other.page); await v.ready(other.page);
      await v.leave(); await v.back();
      const others = async () => { if (await v.ready(other.page).then(() => true, () => false)) await v.press(other.page); await v.quiet(4000); };
      if (order === "the other window first") await others();
      expect({ mine: mine.opened.length, other: other.opened.length, issued: v.issued.length }).toEqual({ mine: 1, other: 0, issued: 1 });
      const late = order.includes("only after");
      v.line.paysAtOnce = !late;
      await v.press(v.page);
      await expect.poll(() => mine.opened.length, { timeout: 12_000 }).toBeGreaterThan(1);
      await v.atShop(v.page);
      if (order !== "the other window first") await others();
      if (late) v.openings.slice(1).forEach(v.charge);
      await v.quiet();
      expect({ mine: mine.opened.length, other: other.opened.length }).toEqual({ mine: 2, other: 0 });
      expect(v.facts()).toEqual({ issued: 2, openings: 2, charges: once, purchases: 0 });
      expect(v.replacement()).toEqual([]);
    } catch (error) {
      if (error instanceof Error) error.message += "\nOTHER WINDOW " + await Promise.race([v.story(other.page), wait(3000)]);
      throw error;
    } finally { await other.page.context().close(); }
  }), LIMIT);
});
