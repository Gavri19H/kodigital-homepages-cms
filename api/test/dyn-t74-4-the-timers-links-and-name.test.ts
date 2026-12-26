// T74.4: a timer names its price list and its pop-up, for the quote it is opened from, and a partner hears its report name.
// From the page tasks/T74-tester.md alone: two quotes share the screen Clock; the real editor at 390 and 1280, the real page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, EARLY, emailQuestion, FOUR_PLAN, go, hasBrowser, LOG, picture, plansOnly, startShop, text, wait, WIDTHS, type Obj, type Operator, type Shop } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FOLD = /Also when this timer runs or ends \(set where they live\)/, CONNECTOR = "11111111-1111-4111-8111-111111111111";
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
      await shop.lay(quote, email, [clock, pay, await shop.screen(name + " Thanks", [text("t_words", "Thank you."), go("t_go")])], [popup]);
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
  const sale = () => op.control("Timer (from Funnel › Values)").locator("select").first(), name = () => op.control("Name in reports").locator("input").first();

  it("row 1: Sale and the name offer_clock are saved before activation: Timer reopens with both", async () => {
    await openTimer(north().quote);
    await op.choose("Timer (from Funnel › Values)", "Sale");
    await op.unfold(/^\s*After\s*$/); await op.type("Name in reports", "offer_clock");
    expect(await op.save(), "the save's answer").toBe(200);
    await openTimer(north().quote); await op.unfold(/^\s*After\s*$/);
    expect([((await sale().locator("option:checked").innerText()) as string).trim(), await name().inputValue()]).toEqual(["Sale", "offer_clock"]);
  }, 90_000);

  it("row 2: both live, Clock reloaded: offer_clock is locked, with Unlock…", async () => {
    // North's connection and event, then both on the site.
    const at = `/dyn/l11/quotes/${north().quote.ref}/connectors`, now = await shop.send("GET", at);
    await shop.send("PUT", at, { v: 1, connectors: [{ id: CONNECTOR, name: "Log", kind: "web", web: { method: "POST", url: LOG, headers: [], body: "json" } }],
      plan: [{ moment: "part_seen", cells: [{ key: "seen", connector_id: CONNECTOR, event: "Seen", rules: { screens: [clock.ref], parts: ["offer_clock"] },
        fields: [{ name: "clock", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_part_name" } } } }, { name: "number", source: { event: "event_id" } }] }] }], ...("revision" in now && { revision: now.revision }) });
    for (const one of Object.values(quotes)) shop.live(one.quote);
    await openTimer(north().quote); await op.unfold(/^\s*After\s*$/);
    const box = name(), locked = await box.evaluate((one: Obj) => one.disabled || one.readOnly);
    await op.control("Name in reports").scrollIntoViewIfNeeded(); await picture(op.page, "4-name-locked");
    expect([await box.inputValue(), locked]).toEqual(["offer_clock", true]);
    expect(await op.page.getByRole("button", { name: /^Unlock/ }).filter({ visible: true }).allInnerTexts()).toEqual([expect.stringMatching(/^\s*Unlock(…|\.\.\.)\s*$/)]);
  }, 90_000);

  /** The links under 'Also when this timer runs or ends', as they stand there once loaded. */
  async function links(quote: Quote) {
    await openTimer(quote);
    if (!await op.page.getByText(FOLD).filter({ visible: true }).count()) for (const tab of ["Action", "Content"]) { await op.tab(tab); if (await op.page.getByText(FOLD).filter({ visible: true }).count()) break; }
    const summary = op.page.locator("summary:visible").filter({ hasText: FOLD });
    if (await summary.count()) await op.unfold(FOLD);
    const all = op.page.locator("details, [data-insp-control], section, fieldset").filter({ hasText: FOLD }).filter({ visible: true }).last().getByRole("link").filter({ visible: true });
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

  it.each(["North", "South"] as const)("row 4: from %s: each link leads to where it is set", async which => {
    const { quote, offer, popup } = quotes[which]!, landed: Obj[] = [];
    for (const link of there[which]) {
      const one = (await links(quote)).filter({ hasText: link }).first(), context = op.page.context(), [tab] = await Promise.all([context.waitForEvent("page", { timeout: 4000 }).catch(() => null), one.click()]);
      const page = tab ?? op.page;
      await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500);
      landed.push(await page.evaluate(([list, rules]) => {
        const doc = globalThis.document, inView = (e: Obj) => { const b = e.getBoundingClientRect(); return e.checkVisibility() && b.height > 0 && b.bottom > 0 && b.top < globalThis.innerHeight; };
        const all = [...doc.querySelectorAll("h1,h2,h3,h4,legend,summary,label,strong,button,.card-title,.form-label")] as Obj[];
        return { url: globalThis.location.pathname + globalThis.location.search + globalThis.location.hash, lists: all.some(e => new RegExp(list!, "i").test(e.textContent) && inView(e)), rules: all.some(e => new RegExp(rules!, "i").test(e.textContent) && inView(e)),
          names: ([...doc.querySelectorAll("input")] as Obj[]).filter(e => e.type !== "hidden" && inView(e)).map(e => e.value), picks: ([...doc.querySelectorAll("select")] as Obj[]).filter(inView).map(e => e.selectedOptions[0]?.text.trim()) };
      }, ["Price lists", "Pop-up rules"]));
      await picture(page, `4-link-${which.toLowerCase()}-${/Pop-up/.test(link) ? "pop-up" : "list"}`);
      if (tab) await tab.close();
    }
    process.stdout.write(`\n[T74.4 row 4 ${which} ${width}] ${JSON.stringify(landed)}\n`);
    expect(landed[0]!.url).toContain(offer.id); expect(landed[0]).toMatchObject({ lists: true });
    expect(landed[1]!.url).toContain(quote.ref); expect(landed[1]).toMatchObject({ rules: true });
    expect(landed[1]!.picks.join(" | ")).toContain(popup.name);
  }, 120_000);

  it("row 5: North's Clock with the whole Timer in view: Log gets exactly one POST: Seen, offer_clock, a number", async () => {
    const from = shop.log.length, visit = await shop.visitor(north().quote, width);
    try {
      await visit.typeInto("Email", visit.email); await visit.press("Continue");
      const timer = visit.page.locator('[data-question-id="c_timer"]'); await timer.waitFor();
      const box = (await timer.boundingBox())!; expect([box.y >= 0, box.y + box.height <= 900], "SET-UP: fully visible").toEqual([true, true]);
      for (let n = -1, still = 0; still < 5; still++) { await wait(1000); if (shop.log.length !== n) { n = shop.log.length; still = 0; } }
      await picture(visit.page, "4-clock-visitor");
      const got = shop.log.slice(from); process.stdout.write(`\n[T74.4 row 5 ${width}] ${JSON.stringify(got)}\n`);
      expect(got.map(one => [one.method, one.url])).toEqual([["POST", LOG]]);
      const body = JSON.parse(got[0]!.body); expect(body).toMatchObject({ event: "Seen", clock: "offer_clock" }); expect(String(body.number ?? "")).not.toBe("");
    } finally { await visit.close(); }
  }, 90_000);
});
