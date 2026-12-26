import { afterAll, it } from "vitest";
import { closeBrowser, openShop, emptyIds, type Setup, type Shop } from "./helpers/t29-shop";
afterAll(closeBrowser);
const out = (...x: unknown[]) => process.stdout.write(x.map(v => typeof v === "string" ? v : JSON.stringify(v)).join(" ") + "\n");
const dom = (p: any, sel = "body") => p.locator(sel).first().evaluate((r: any) => [...r.querySelectorAll("input,select,textarea,button,summary,label,[role=switch],[data-insp-control]")].filter((e: any) => e.checkVisibility() || e.tagName === "SUMMARY").map((e: any) => {
  const a = [...e.attributes].filter((x: any) => /^(name|id|type|aria-label|role|for|data-insp|data-f|data-k|data-field)/.test(x.name)).map((x: any) => x.name + "=" + x.value.slice(0, 60)).join(" ");
  return "<" + e.tagName.toLowerCase() + " " + a + "> " + (e.value && e.tagName !== "BUTTON" ? "[" + String(e.value).slice(0, 40) + "] " : "") + (e.tagName === "SELECT" ? [...e.options].map((o: any) => o.value + ":" + o.text).slice(0, 12).join("|") : e.textContent.replace(/\s+/g, " ").trim().slice(0, 70)); }).join("\n"));
async function run(name: string, setup: Setup, go: (s: Shop) => Promise<void>) {
  const s = await openShop(setup).catch(e => { out("### " + name + " SETUP FAILED " + e.message); return null; });
  if (!s) return;
  out("### " + name);
  try { await go(s); } catch (e: any) { out("STOPPED " + String(e.message).slice(0, 500), "\nPAGE " + await s.reads().catch(() => "?")); await s.picture("stopped-" + name).catch(() => {}); }
  out("ASKED\n" + s.side.asked29.map(a => a.to + " " + a.line + " " + a.status + " " + a.fields.map(f => f.join("=")).join("&").slice(0, 900)).join("\n"));
  out("OURS\n" + s.serverPosts.join("\n")); out("ERR", s.errors, "EMPTY", emptyIds(s.side.asked29), "CHARGES", s.side.charges, "UNKNOWN", s.side.unknown);
  await s.close();
}
it("paypro", () => run("paypro", { provider: "paypro", signedIn: true }, async s => { await s.open(); const b = await s.toCheckout(); await b.tap(); await s.payAtPayPro(); await s.sees("on its way"); }), 90_000);
it("extra", () => run("extra", { identity: "app_account", signedIn: true, planId: true, extra: { planId: "100000000000000000000003", route: "special", screen: true } }, async s => {
  s.side.special = [[402, { error: { type: "card_error" } }], [402, { success: false, message: "No saved card." }]];
  await s.open(); (await s.toCheckout()).tap(); await s.sees("Add to my plan"); await s.press("Add to my plan"); await s.page.waitForTimeout(3000); out("AFTER1 " + await s.reads()); out(await dom(s.page)); await s.picture("extra-1"); await s.press("Try again"); await s.page.waitForTimeout(3000); out("AFTER2 " + await s.reads()); out(await dom(s.page)); await s.picture("extra-2"); }), 90_000);
it("pounds", () => run("pounds", { asksCountry: true, pounds: true }, async s => {
  const e = await s.editor(s.sectionPath(s.screens.country)); await e.locator('[data-outline-qid="shop_country"] [data-outline-row]').first().click(); await e.waitForTimeout(700);
  const box = e.locator('[data-insp-control="part-choice/action/when-picked-set"]'); out((await box.evaluate((x: any) => x.outerHTML)).slice(0, 2500));
  await box.getByLabel("Price country").first().fill("GB"); await e.keyboard.press("Tab"); await e.locator("#lg-section-save").click(); await e.waitForTimeout(2500); out("SAVED " + JSON.stringify(s.writes.map(w => [w.method, w.path, w.status, w.answer.slice(0, 200)])), s.stored(s.screens.country)); await s.picture("ed-gb", e);
  await s.open(); await s.press("UK"); await s.press("Continue"); await s.toCheckout(); out("CHECKOUT " + await s.reads()); await s.picture("pounds"); await s.page.reload(); await s.page.waitForTimeout(3000); out("RELOADED " + await s.reads()); await s.page.goBack().catch(() => {}); await s.page.waitForTimeout(1500); out("BACK " + s.page.url() + await s.reads()); }), 90_000);
it("editor", () => run("editor", { planId: true, extra: {}, source: "app_account" }, async s => { out("EXTRA AS STORED", (await s.offer()).products); }), 60_000);
it("editor2", () => run("editor2", { planId: true, extra: { planId: "100000000000000000000003" }, source: "app_account" }, async s => {
  const e = await s.editor(s.offerPath); await s.picture("ed-offer", e); out("OFFER " + (await e.locator("body").innerText()).slice(0, 4000)); out(await dom(e));
  const more = e.locator("summary").filter({ hasText: /^\s*More/ }); out("MORES", await more.allInnerTexts()); await more.first().click(); await e.waitForTimeout(400); await s.picture("ed-offer-more", e); out("OPEN\n" + await dom(e));
  const c = await s.editor(s.sectionPath(s.screens.checkout)); await c.locator('[data-outline-qid="shop_checkout"] [data-outline-row]').first().click(); await c.waitForTimeout(700);
  out("PAY FIELDS\n" + (await c.locator("[data-insp-control], label").evaluateAll((all: any[]) => all.filter(e => /pay|button/i.test(e.textContent.slice(0, 40))).map(e => "<" + e.tagName + " " + (e.getAttribute("data-insp-control") ?? "") + " " + (e.getAttribute("for") ?? "") + "> " + e.checkVisibility() + " " + e.textContent.replace(/\s+/g, " ").slice(0, 60) + " | " + (e.closest("details")?.querySelector("summary")?.textContent ?? ""))).join("\n"))); await s.picture("ed-checkout", c); }), 120_000);
