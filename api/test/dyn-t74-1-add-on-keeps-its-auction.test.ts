// T74.1: each one-tap add-on keeps the auction it was saved with. From the page tasks/T74-tester.md alone: two add-ons, on the
// screens 41 and 42, in the real editor at 390 and 1280; the rows run in order on each.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, emailQuestion, FOUR_PLAN, go, GUIDE, hasBrowser, picture, plansOnly, startShop, text, wait, WIDTHS, type Obj, type Operator, type Shop } from "./helpers/dyn-t74-shop";

const addOn = (id: string, auction: string): Obj => ({ type: "Checkout", question_id: id, props: { mode: "one_tap", source: { auction }, show: plansOnly, plans_look: "theme", price_shown: "total" } });

describe.skipIf(!hasBrowser).each(WIDTHS)("T74.1 Save each one-tap add-on, at %i", width => {
  let shop: Shop, main: string, spare: string, quote: Awaited<ReturnType<Shop["quote"]>>;
  const screens: Record<string, Awaited<ReturnType<Shop["screen"]>>> = {};
  beforeAll(async () => {
    shop = await startShop();
    quote = await shop.quote("Addons");
    const club = await shop.offer("Club", [FOUR_PLAN, GUIDE]), lake = await shop.offer("Lake", [FOUR_PLAN, GUIDE]);
    main = await shop.auction("Main", quote, club.id); spare = await shop.auction("Spare", quote, lake.id);
    const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, go("e_go")]);
    const pay = await shop.screen("Pay", [text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout", props: { mode: "buy", source: { offer: club.id }, show: plansOnly, plans_look: "theme", price_shown: "total" } }, go("p_go")]);
    for (const name of ["41", "42"]) screens[name] = await shop.screen("Section " + name, [text(`a${name}_words`, "One more thing."), addOn(`a${name}_addon`, main), go(`a${name}_go`)]);
    await shop.lay(quote, email, [pay, screens["41"]!, screens["42"]!, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
  }, 180_000);
  afterAll(async () => { await shop?.close(); await closeBrowser(); }, 60_000);

  describe.each(["41", "42"])("section %s", name => {
    let op: Operator;
    beforeAll(async () => { op = await shop.editor(width); }, 60_000);
    const offerFrom = () => op.page.locator("#l9-source:visible");
    const picked = async () => ((await offerFrom().locator("option:checked").innerText()) as string).trim();
    const mode = async () => { const out: string[] = []; for (const one of ["Buy", "One-tap add-on"]) if (await op.page.locator("[data-checkout-mode]:visible").getByRole("button", { name: one, exact: true }).getAttribute("aria-pressed") === "true") out.push(one); return out; };
    const buttonText = () => op.control("Button text").locator("input, textarea").first();
    const reopen = async () => { await op.open(screens[name]!.ref, quote.ref); await op.layer(/Add-on offer/); await op.tab("Content"); await offerFrom().waitFor(); };
    const source = () => shop.stored(screens[name]!).find(one => one.type === "Checkout")!.props.source;

    it("row 1: Add-on offer in the outline: Mode One-tap add-on, Offer from 'Auction · Main'", async () => {
      await reopen();
      await expect.poll(picked, { timeout: 8000 }).toBe("Auction · Main");
      expect(await mode()).toEqual(["One-tap add-on"]);
      if (name === "41") await picture(op.page, "1-add-on-main");
    }, 60_000);

    it("row 2: only Button text is changed to 'Add guide': saved, with Main selected", async () => {
      await op.unfold(/^\s*After\s*$/);
      await buttonText().fill("Add guide"); await buttonText().press("Tab");
      expect(await op.save(), "the save's answer").toBe(200);
      expect(source(), "what is stored").toEqual({ auction: main });
      await op.layer(/Add-on offer/); await op.tab("Content");
      await expect.poll(picked, { timeout: 8000 }).toBe("Auction · Main");
    }, 60_000);

    it("row 3: reloaded and reopened: Add guide and Auction · Main", async () => {
      await reopen(); await op.unfold(/^\s*After\s*$/);
      expect(await buttonText().inputValue()).toBe("Add guide");
      await expect.poll(picked, { timeout: 8000 }).toBe("Auction · Main");
    }, 60_000);

    it("row 4: Auction · Spare is picked and saved: it replaces Main", async () => {
      await offerFrom().selectOption({ label: "Auction · Spare" }); await op.page.waitForTimeout(400);
      expect(await op.save(), "the save's answer").toBe(200);
      expect(source(), "what is stored").toEqual({ auction: spare });
      await op.layer(/Add-on offer/); await op.tab("Content");
      await expect.poll(picked, { timeout: 8000 }).toBe("Auction · Spare");
    }, 60_000);

    it("row 5: the lists come two seconds late, the part is opened before: Auction · Spare on arrival", async () => {
      shop.slow.path = /\/checkout-sources$/; shop.slow.ms = 2000; shop.slow.answered = [];
      // Start the two-second delay only after the part is open, even on slow workers.
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const hold = async (route: import("playwright").Route) => { await gate; await route.fallback(); };
      await op.page.route(shop.slow.path, hold);
      try {
        await op.page.goto("about:blank");
        await op.page.goto(op.path(screens[name]!.ref, quote.ref), { waitUntil: "domcontentloaded" });
        await op.layer(/Add-on offer/);
        const opened = Date.now();
        expect(shop.slow.answered, "SET-UP: opened before the lists came").toEqual([]);
        release();
        await expect.poll(() => shop.slow.answered.length, { timeout: 8000 }).toBeGreaterThan(0);
        expect(shop.slow.answered[0]!).toBeGreaterThan(opened);
        await wait(500);
        expect(await picked()).toBe("Auction · Spare");
        // It stays so, also for the store: opening alone changes nothing.
        await op.settle();
        expect([await picked(), source()]).toEqual(["Auction · Spare", { auction: spare }]);
        if (name === "41") await picture(op.page, "1-add-on-spare-after-delay");
      } finally {
        release();
        await op.page.unroute(/\/checkout-sources$/, hold);
        shop.slow.path = undefined;
      }
    }, 60_000);
  });
  it("set-up: no write was refused", () => { expect(shop.writes.filter(one => one.status >= 400)).toEqual([]); });
});
