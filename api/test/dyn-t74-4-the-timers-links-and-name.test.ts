import { chooseOption, timerActions } from "./helpers/shop-panel";
// T74.4: a timer names its price list and its pop-up, for the quote it is opened from, and a partner hears its report name.
// From the page tasks/T74-tester.md alone: two quotes share the screen Clock; the real editor at 390 and 1280, the real page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, EARLY, emailQuestion, FOUR_PLAN, go, hasBrowser, LOG, picture, plansOnly, startShop, text, wait, WIDTHS, type Obj, type Operator, type Shop } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const CONNECTOR = "11111111-1111-4111-8111-111111111111";
type Quote = Awaited<ReturnType<Shop["quote"]>>; type Screen = Awaited<ReturnType<Shop["screen"]>>;

describe.skipIf(!hasBrowser).each(WIDTHS)("T74.4 The timer's links and report name, at %i", width => {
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
  const sale = () => op.page.locator('[data-insp-control="part-timer/content/timer-from-funnel-values"]:visible select[aria-label="Timer"]'), name = () => op.control("Name in reports").locator("input").first();

  it("row 1: Sale and the name offer_clock are saved before activation: Timer reopens with both", async () => {
    await openTimer(north().quote);
    await chooseOption(sale(), "Sale");
    await op.unfold(/^\s*After\s*$/); await op.type("Name in reports", "offer_clock");
    expect(await op.save(), "the save's answer").toBe(200);
    await openTimer(north().quote); await op.unfold(/^\s*After\s*$/);
    expect([((await sale().locator("option:checked").innerText()) as string).trim(), await name().inputValue()]).toEqual(["Sale", "offer_clock"]);
  }, 90_000);

  // GitHub runs this file in two pieces and row 5 starts the second: it puts both on the site itself when row 2 hasn't.
  let isLive = false;
  const bothLive = async () => {
    if (isLive) return;
    // Row 2 and the link cases also run without the save in row 1.
    const components = shop.stored(clock);
    components[0]!.question_key = "offer_clock";
    components[0]!.props.timer_id = "t1";
    await shop.send("PATCH", "/sections/" + clock.id, { content_json: { components } });
    // North's connection and event, then both on the site. The plan keeps a picked part by its id; its list calls this one offer_clock.
    const at = `/dyn/l11/quotes/${north().quote.ref}/connectors`, now = await shop.send("GET", at);
    await shop.send("PUT", at, { v: 1, connectors: [{ id: CONNECTOR, name: "Log", kind: "web", web: { method: "POST", url: LOG, headers: [], body: "json" } }],
      plan: [{ moment: "part_seen", cells: [{ key: "seen", connector_id: CONNECTOR, event: "Seen", rules: { screens: [clock.ref], parts: ["c_timer"] },
        fields: [{ name: "clock", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_part_name" } } } }, { name: "number", source: { event: "event_id" } }] }] }], ...("revision" in now && { revision: now.revision }) });
    for (const one of Object.values(quotes)) shop.live(one.quote);
    isLive = true;
  };

  it("row 2: both live, Clock reloaded: offer_clock is locked, with Unlock…", async () => {
    await bothLive();
    await openTimer(north().quote); await op.unfold(/^\s*After\s*$/);
    const box = name(), locked = await box.evaluate((one: Obj) => one.disabled || one.readOnly);
    await op.control("Name in reports").scrollIntoViewIfNeeded(); await picture(op.page, "4-name-locked");
    expect([await box.inputValue(), locked]).toEqual(["offer_clock", true]);
    expect(await op.page.getByRole("button", { name: /^Unlock/ }).filter({ visible: true }).allInnerTexts()).toEqual([expect.stringMatching(/^\s*Unlock(…|\.\.\.)\s*$/)]);
  }, 90_000);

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
  it.each(["North", "South"] as const)("row 3: opened from %s: only its own price list and its own pop-up", async which => {
    const all = await links(quotes[which]!.quote);
    await all.first().scrollIntoViewIfNeeded(); await picture(op.page, "4-links-" + which.toLowerCase());
    expect(((await all.allInnerTexts()) as string[]).map(one => one.replace(/\s+/g, " ").trim()).sort()).toEqual(there[which]);
  }, 90_000);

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
  it.each(["North", "South"] as const)("row 4: from %s: the pop-up's link leads to that quote's pop-up rules, at the named pop-up", async which => {
    const { quote, popup } = quotes[which]!, seen = await follow(which, there[which][1]!);
    expect(seen.url).toMatch(new RegExp(`/quotes/(${quote.num}|${quote.ref})/edit`)); expect(seen.words).toContain(which + " ");
    expect(seen.picks).toContain(popup.name); expect(seen.picks).toContain("A timer ends");
    expect(seen.picks, "the other quote's pop-up isn't picked").not.toContain(which === "North" ? "Sun" : "Snow");
  }, 60_000);
  // T82: the link names its list, so the offer opens on Prices with that list in view.
  it.each(["North", "South"] as const)("row 4: from %s: the price list's link leads to that offer's price lists", async which => {
    const seen = await follow(which, there[which][0]!);
    expect(seen.url).toContain(quotes[which]!.offer.id);
    expect(seen.names, "the list Early is in view").toContain("Early"); expect(seen.heads.join(" | ")).toMatch(/price lists/i);
  }, 60_000);

  it("row 5: North's Clock with the whole Timer in view: Log gets exactly one POST: Seen, offer_clock, a number", async () => {
    await bothLive();
    const from = shop.log.length, visit = await shop.visitor(north().quote, width);
    try {
      await visit.typeInto("q_email", visit.email); await visit.press("Continue");
      const timer = visit.page.getByText(/^\s*\d{1,2}\s*:\s*\d{2}\s*$/).filter({ visible: true }).first(); await timer.waitFor();
      const box = (await timer.boundingBox())!; expect([box.y >= 0, box.y + box.height <= 900], "SET-UP: fully visible").toEqual([true, true]);
      for (let n = -1, still = 0; still < 5; still++) { await wait(1000); if (shop.log.length !== n) { n = shop.log.length; still = 0; } }
      await picture(visit.page, "4-clock-visitor");
      const got = shop.log.slice(from); process.stdout.write(`\n[T74.4 row 5 ${width}] ${JSON.stringify(got)}\n`);
      expect(got.map(one => [one.method, one.url])).toEqual([["POST", LOG]]);
      const body = JSON.parse(got[0]!.body); expect(body).toMatchObject({ event: "Seen", clock: "offer_clock" }); expect(String(body.number ?? "")).not.toBe("");
    } finally { await visit.close(); }
  }, 90_000);
});
