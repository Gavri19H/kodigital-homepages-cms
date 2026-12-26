import { afterAll, it } from "vitest";
import { offerPage, screenPage, says } from "./helpers/t29-operator";
import { closeBrowser, GO, openShop, SKIP, THANKS, type Setup, type Shop } from "./helpers/t29-shop";
afterAll(closeBrowser);
const out = (s: string) => process.stdout.write("HAND " + s.replace(/\n+/g, " | ").slice(0, 900) + "\n");
const walk = async (name: string, setup: Setup, go: (s: Shop) => Promise<void>) => { const s = await openShop(setup); try { await go(s); } catch (e: any) { out(`STOPPED ${name} ${setup.width}: ${e.message}`); await s.picture(name + "-stopped").catch(() => {}); } finally { out(`${name} ${setup.width} errors ${JSON.stringify(s.errors)}`); await s.close(); } };
for (const width of [390, 1280]) {
  it("1 " + width, () => walk("t1", { width, planId: true, source: "app_account" }, async s => {
    const p = await offerPage(s, width);
    await p.tab.getByRole("button", { name: "Add product", exact: true }).click(); await p.allMore();
    await p.type("Product name", 1, "Extra class"); await p.field("Add-on", 1).check(); await p.type("Regular price", 1, "9.99"); await p.type("Provider price or product ID", 1, "price_fixtureextra");
    out("t1 save " + JSON.stringify(await p.save()));
    await p.tab.waitForTimeout(400); const line = p.tab.getByText("With App account pricing", { exact: false }).filter({ visible: true }); out("t1 lines " + JSON.stringify(await line.allInnerTexts()) + " in view " + JSON.stringify(await line.evaluateAll(all => all.map(e => { const r = (e as any).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }))));
    await s.picture("t1-editor-refused", p.tab); if (process.env.HAND_PICTURES) await p.tab.screenshot({ path: `${process.env.HAND_PICTURES}/t1-editor-refused-as-seen-${width}.png` });
    await p.type("App plan ID", 1, "100000000000000000000003"); out("t1 save again " + JSON.stringify(await p.save())); await p.reload(); await s.picture("t1-editor-saved", p.tab); }), 90_000);
  it("1b " + width, () => walk("t1b", { width, provider: "paypro", signedIn: true }, async s => { await s.open(); await s.picture("t1-email"); await s.toCheckout(); await s.picture("t1-paypro-checkout"); await s.press(/^Pay/); await s.page.frameLocator("iframe").getByRole("button").waitFor(); await s.page.waitForTimeout(500); await s.picture("t1-paypro-open"); await s.payAtPayPro(); await s.sees(THANKS); await s.picture("t1-thanks"); }), 90_000);
  it("2 " + width, () => walk("t2", { width, checkout: { texts: { pay: "Pagar" } } }, async s => {
    s.side.declines = 1; await s.open(); await s.toCheckout(/Pagar/); out("t2 " + await s.reads()); await s.picture("t2-pagar"); s.side.slowCards = 3000; await s.press(/Pagar/); await s.page.waitForTimeout(700); out("t2 waits " + await s.reads()); await s.picture("t2-waits");
    await s.sees(/declined/i); await s.picture("t2-declined"); out("t2 declined " + await s.reads()); await s.press("Try again"); await s.payReady(/Pagar/); await s.picture("t2-again"); await s.press(/Pagar/); await s.sees(THANKS);
    const p = await screenPage(s, s.screens.checkout, "shop_checkout", width); await p.tab.locator("summary:visible").filter({ hasText: /^\s*After\s*$/ }).first().click(); await p.tab.waitForTimeout(300);
    for (const f of [/^\s*Payment methods/, /^\s*(More|Texts|Messages)/]) for (const one of await p.tab.locator("summary:visible").filter({ hasText: f }).all()) await one.click({ timeout: 2000 }).catch(() => {});
    const edits = p.tab.locator("button:visible").filter({ hasText: /^\s*Edit (?!a copy)/ }); out("t2 edits " + JSON.stringify(await edits.allInnerTexts())); await edits.first().click({ timeout: 3000 }).catch(e => out(e.message.slice(0, 100))); await p.tab.waitForTimeout(500);
    out("t2 field visible " + await p.tab.locator("#l9-payment-pay:visible").count() + " value " + JSON.stringify(await p.tab.locator("#l9-payment-pay:visible").first().inputValue({ timeout: 1000 }).catch(() => "-"))); await s.picture("t2-editor-texts", p.tab); }), 110_000);
  it("3 " + width, () => walk("t3", { width, identity: "app_account", signedIn: true, planId: true, extra: { planId: "100000000000000000000003", route: "special", screen: true } }, async s => {
    s.side.special = [[402, { error: { type: "card_error" } }], [402, { success: false, message: "No saved card." }]];
    await s.open(); await s.toCheckout(); await s.press(/^Pay/); await s.sees("Add to my plan"); await s.picture("t3-extra"); await s.press("Add to my plan"); await s.sees(/declined/); await s.page.waitForTimeout(500); await s.picture("t3-declined"); await s.press("Try again"); await s.sees(/card is saved/); await s.page.waitForTimeout(500); await s.picture("t3-no-card"); out("t3 " + await s.reads()); await s.press(SKIP); await s.sees(THANKS); await s.picture("t3-thanks"); }), 90_000);
  it("4 " + width, () => walk("t4", { width, asksCountry: true, pounds: true }, async s => {
    const p = await screenPage(s, s.screens.country, "shop_country", width), box = p.whenPicked("UK", "Price country");
    await box.fill("G1"); await box.press("Tab"); out("t4 save " + JSON.stringify(await p.save())); await p.tab.waitForTimeout(400); const line = p.tab.getByText("Enter a two-letter country code", { exact: false }).filter({ visible: true }); out("t4 lines " + JSON.stringify(await line.allInnerTexts()) + (await says(p.tab)).slice(0, 200)); await s.picture("t4-editor-refused", p.tab);
    await box.fill("GB"); await box.press("Tab"); out("t4 save again " + JSON.stringify(await p.save())); await s.picture("t4-editor-saved", p.tab);
    await s.open(); await s.page.getByRole("radio", { name: "UK" }).click(); await s.picture("t4-country"); await s.press(GO); await s.toCheckout(); await s.sees("£19.99"); await s.page.waitForTimeout(500); await s.picture("t4-pounds"); out("t4 " + await s.reads()); await s.page.reload(); await s.payReady(); await s.page.waitForTimeout(800); await s.picture("t4-reloaded"); }), 110_000);
}
