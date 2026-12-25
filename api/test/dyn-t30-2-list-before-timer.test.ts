// T30.2: a timer's price list that is saved before the timer exists. The real section editor, the funnel's Variables tab and
// a visitor who pays with the stand-in of the card company, all 390 wide.
import type { Page } from "playwright";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openCheckout, picked, picture, plan, seen, startRig, type Obj, type Rig } from "./helpers/dyn-t30-rig";
import { saveSection } from "./helpers/dyn-look-section-save";

const COUPON = "FIXTURE_TIMER", THANKS = "Your plan is on its way.", OTHER_WORDS = "Pay and start";
const B = plan(1, "Plan B", 4, 2499);
let rig: Rig, editor: Page, checkout: Obj, quote: Awaited<ReturnType<Rig["quote"]>>;
beforeEach(async () => {
  rig = await startRig([B]);
  rig.side.coupon(COUPON, 1250);
  const offer = await rig.offer("Card shop", "stripe", [rig.product(B, "new_1")],
    { price_lists: [{ key: "new_9", name: "Timer price", kind: "extra", items: [{ product: "new_1", price_cents: 1249, provider_ref: COUPON }] }] });
  const welcome = await rig.screen("Welcome", [rig.words("shop_welcome", "Hello."), rig.go("shop_go", "See the plans")]);
  checkout = await rig.screen("Checkout", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: false, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", products: [offer.products[0].key], picked_first: offer.products[0].key } }]);
  quote = await rig.quote("plans", welcome, [checkout, await rig.screen("Thanks", [rig.words("shop_thanks", THANKS)])]);
  editor = (await rig.visitor(390, false)).page;
}, 120_000);
afterEach(() => rig.stop());

/** Row 1: the list is picked, 'Timer' is left alone, saved. */
async function listAlone() {
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  await editor.locator("#l9-timed-list").selectOption({ label: "Timer price" });
  await editor.waitForTimeout(400);
  await saveSection(editor);
}
const part = () => JSON.parse((rig.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(checkout.public_id) as Obj).content_json).components[0] as Obj;

async function waiting() {
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  expect(await picked(editor, "#l9-timed-list")).toBe("Timer price");
  expect(await picked(editor, "#l9-timed-timer")).toBe("Waiting for a timer");
  // 'Pick a timer' stands below the timer's list, in words a person sees.
  const box = (await editor.locator("#l9-timed-timer").boundingBox())!;
  const below = await editor.getByText(/^\s*Pick a timer/).evaluateAll((all: Obj[]) => all.filter(el => el.tagName !== "OPTION" && el.checkVisibility({ visibilityProperty: true })).map(el => el.getBoundingClientRect().top));
  expect(below.length, "'Pick a timer' is shown").toBeGreaterThan(0);
  const gap = Math.min(...below.filter(top => top >= box.y + box.height - 1)) - box.y - box.height;
  expect(gap).toBeLessThan(60);
}

/** A new visitor opens the checkout, reads it and pays. */
async function buys() {
  const visit = await rig.visitor(390, true), page = visit.page;
  await page.goto(quote.address);
  await page.getByText("See the plans").click();
  const pay = page.locator("[data-lg-pay-confirm]");
  await pay.waitFor();
  await expect.poll(() => pay.isEnabled()).toBe(true);
  await page.waitForTimeout(1500);
  const shown = await seen(page);
  await picture(page, "2-visitor-" + (shown.includes("12.49") ? "timer" : "full"), false);
  await pay.click();
  await page.getByText(THANKS).waitFor();
  await page.waitForTimeout(1500);
  const purchases = rig.side.purchases();
  await visit.context.close();
  return { shown, purchases, charged: rig.side.charges.map(one => one.cents) };
}
const coupons = (purchase: Obj) => Object.entries(purchase).filter(([key]) => /coupon|discount|promotion/i.test(key) && !key.startsWith("metadata")).map(([, value]) => value);

it("row 1: the list still says 'Timer price' after a reload, and 'Timer' waits for a timer", async () => {
  await listAlone();
  await waiting();
}, 90_000);

it("row 2: a visitor pays the plan's own price, without a coupon", async () => {
  await listAlone();
  expect(JSON.stringify(part()), "the list is kept in the store").toContain("timer_price");
  const { shown, purchases, charged } = await buys();
  expect(shown).toContain("$24.99");
  expect(shown).not.toContain("12.49");
  expect(purchases).toHaveLength(1);
  expect(coupons(purchases[0]!)).toEqual([]);
  expect(JSON.stringify(purchases)).not.toContain(COUPON);
  expect(charged).toEqual([2499]);
}, 90_000);

it("row 3: another text of the Checkout is changed and saved, and the list still stands there", async () => {
  await listAlone();
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  // Another text of the Checkout: the first of its own text boxes the panel shows, whatever tab and group it stands in.
  const box = editor.locator('textarea[id^="l9-"][data-dyn-spans]:visible').first();
  for (const tab of await editor.locator("[data-insp-tab-btn]:visible").all()) {
    if (await box.count()) break;
    await tab.click();
const closed = editor.locator("xpath=//*[@id='l9-timed-list']/following::details[not(@open)]/summary").locator("visible=true");
    for (let i = 0; i < 25 && !await box.count() && await closed.count(); i++) await closed.first().click({ timeout: 1500 }).catch(() => {});
  }
  if (!await box.count()) {
    await editor.locator('[data-insp-tab-btn="Content"]:visible').click();
    const why = await editor.locator('textarea[id^="l9-"][data-dyn-spans]').evaluateAll((all: Obj[]) => all.filter(el => !el.id.startsWith("l9-item")).map(el => { const out = []; for (let up = el; up; up = up.parentElement) if (up.hidden || up.tagName === "DETAILS" && !up.open || (globalThis as Obj).getComputedStyle(up).display === "none") out.push(up.outerHTML.slice(0, 90)); return el.id + ": " + out.join(" < "); }));
    console.error("T30.2 why: " + why.join("\n T30.2 ").slice(0, 6000));
    await picture(editor, "2-no-words", true); throw new Error("no text of the Checkout is shown: " + (await seen(editor)).slice(-900)); }
  const words = editor.locator("#" + await box.getAttribute("id") + "[data-dyn-spans]");
  console.error("T30.2 the other text: " + await box.getAttribute("id"));
  await words.fill(OTHER_WORDS);
  await editor.waitForTimeout(400);
  await saveSection(editor);
  expect(JSON.stringify(part()), "the other text is saved").toContain(OTHER_WORDS);
  await waiting();
}, 90_000);

it("row 4: with a timer of 10 minutes a new visitor sees $12.49 and the purchase carries the list's coupon", async () => {
  await listAlone();
  await editor.goto(`${rig.editor}/admin/leadgen/quotes/${quote.id}/edit`);
  await editor.locator('[data-tab="dyn-variables"]').click();
  await editor.locator("[data-l1-new-timer]").click();
  await editor.getByLabel("Timer name").locator("visible=true").fill("Ten minutes");
  const starts = editor.getByLabel("Starts when").locator("visible=true");
  await expect.poll(() => starts.evaluate((el: Obj) => el.options.length)).toBeGreaterThan(0);
  console.error("T30.2 starts when: " + await starts.evaluate((el: Obj) => [...el.options].map((o: Obj) => o.value + ":" + o.text).join(" ; ")));
  await starts.selectOption({ index: await starts.evaluate((el: Obj) => { const at = [...el.options].findIndex((o: Obj) => o.value && /open|start|page|first/i.test(o.text)); return at < 0 ? el.options.length - 1 : at; }) });
  await editor.getByLabel("Minutes", { exact: true }).locator("visible=true").fill("10");
  await editor.getByLabel("Seconds", { exact: true }).locator("visible=true").fill("0");
  const save = editor.locator("[data-l1-save-timer]");
  await picture(editor, "2-timer-form", false);
  await save.click();
  const all = editor.locator("[data-l1-save]");
  await editor.waitForTimeout(500);
  await picture(editor, "2-timer-kept", false);
  const sent = editor.waitForResponse(res => res.request().method() !== "GET" && res.ok());
  await all.click();
  await sent;
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  expect(await picked(editor, "#l9-timed-list")).toBe("Timer price");
  await editor.locator("#l9-timed-timer").selectOption({ label: "Ten minutes" });
  await editor.waitForTimeout(400);
  await saveSection(editor);
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  expect([await picked(editor, "#l9-timed-list"), await picked(editor, "#l9-timed-timer")]).toEqual(["Timer price", "Ten minutes"]);
  const { shown, purchases, charged } = await buys();
  expect(shown).toContain("$12.49");
  expect(purchases).toHaveLength(1);
  expect(coupons(purchases[0]!)).toEqual([COUPON]);
  expect(charged).toEqual([1249]);
}, 120_000);
