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


for (const width of [390, 1280]) it("by hand 2 at " + width, async () => {
  const at = async (shot: string) => { await editor.locator("#l9-timed-list").scrollIntoViewIfNeeded(); await editor.waitForTimeout(300); await picture(editor, `hand2-${shot}-${width}`, false); };
  await listAlone();
  await editor.setViewportSize({ width, height: 900 });
  await openCheckout(editor, rig, checkout.public_id, quote.id); await at("waiting");
  const timers = await rig.api("GET", "/quotes/" + quote.id); void timers;
  await editor.goto(`${rig.editor}/admin/leadgen/quotes/${quote.id}/edit`);
  await editor.locator('[data-tab="dyn-variables"]').click(); await editor.locator("[data-l1-new-timer]").click();
  await editor.getByLabel("Timer name").locator("visible=true").fill("Ten minutes");
  await editor.getByLabel("Starts when").locator("visible=true").selectOption({ label: "Checkout first shows" });
  await editor.getByLabel("Minutes", { exact: true }).locator("visible=true").fill("10"); await editor.getByLabel("Seconds", { exact: true }).locator("visible=true").fill("0");
  await editor.locator("[data-l1-save-timer]").click();
  const sent = editor.waitForResponse(res => res.request().method() !== "GET" && res.ok()); await editor.locator("[data-l1-save]").click(); await sent;
  await openCheckout(editor, rig, checkout.public_id, quote.id);
  await editor.locator("#l9-timed-timer").selectOption({ label: "Ten minutes" }); await editor.waitForTimeout(400); await at("timer"); await saveSection(editor);
  const { page } = await rig.visitor(width, true);
  await page.clock.install();
  await page.goto(quote.address); await page.getByText("See the plans").click(); await page.getByText("$12.49").first().waitFor(); await page.waitForTimeout(800);
  await picture(page, `hand2-visitor-${width}`, false);
  await page.clock.fastForward("10:05"); await page.waitForTimeout(2500);
  await picture(page, `hand2-visitor-ended-${width}`, false);
  console.error(`HAND2 ${width} after ten minutes: ` + await seen(page));
}, 150_000);
void waiting; void buys; void coupons; void OTHER_WORDS; void picked;
