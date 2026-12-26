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
it("card", () => run("card", {}, async s => { await s.open(); await s.sees("Your email"); const b = await s.toCheckout(); out("CHECKOUT " + await s.reads()); out(await s.page.locator("[data-lg-dyn-checkout], form, main").first().evaluate((e: any) => e.outerHTML.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<svg[\s\S]*?<\/svg>/g, "").slice(0, 6000))); await s.picture("card"); await b.tap(); await s.sees("on its way"); }), 90_000);
it("paypro", () => run("paypro", { provider: "paypro", signedIn: true }, async s => { await s.open(); const b = await s.toCheckout(); out("CHECKOUT " + await s.reads()); await b.tap(); await s.page.waitForTimeout(3000); out("AFTER " + await s.reads()); await s.picture("paypro"); await s.payAtPayPro(); await s.sees("on its way"); }), 90_000);
it("extra", () => run("extra", { identity: "app_account", signedIn: true, planId: true, extra: { planId: "100000000000000000000003", route: "special", screen: true } }, async s => {
  s.side.special = [[402, { success: false, message: "No saved card." }]];
  await s.open(); (await s.toCheckout()).tap(); await s.sees("One more thing"); await s.page.waitForTimeout(1500); out("EXTRA " + await s.reads()); out(await dom(s.page)); await s.picture("extra"); await s.press(/add|get|yes|buy|extra/i); await s.page.waitForTimeout(3000); out("AFTER " + await s.reads()); await s.picture("extra-after"); }), 90_000);
it("pounds", () => run("pounds", { asksCountry: true, pounds: true }, async s => {
  const e = await s.editor(s.sectionPath(s.screens.country)); out("OUTLINE\n" + await dom(e)); await s.picture("ed-country", e);
  await e.locator('[data-outline-qid="shop_country"] [data-outline-row]').first().click(); await e.waitForTimeout(700); out("ANSWERS\n" + await dom(e, "[data-insp-panel], aside:last-of-type, body")); await s.picture("ed-answers", e);
  await s.open(); out("FIRST " + await s.reads()); out(await dom(s.page)); }), 90_000);
it("editor", () => run("editor", { planId: true, extra: { route: "none" }, source: "app_account" }, async s => {
  const e = await s.editor(s.offerPath); await s.picture("ed-offer", e); out("OFFER " + (await e.locator("body").innerText()).slice(0, 5000)); out(await dom(e));
  const c = await s.editor(s.sectionPath(s.screens.checkout)); await c.locator('[data-outline-qid="shop_checkout"] [data-outline-row]').first().click(); await c.waitForTimeout(700); out("CHECKOUT PART\n" + await dom(c)); await s.picture("ed-checkout", c); }), 120_000);
