import { afterAll, it } from "vitest";
import { closeBrowser, openShop } from "./helpers/t29-shop";
import { screenPage } from "./helpers/t29-operator";
afterAll(closeBrowser);
const out = (s: string) => process.stdout.write(s + "\n");
it("fields", async () => {
  const s = await openShop({}), p = await screenPage(s, s.screens.checkout, "shop_checkout"), t = p.tab;
  const every = t.locator("#l9-payment-pay"), box = every.first();
  const state = async (at: string) => { out(`AT ${at}: visible ${await t.locator("#l9-payment-pay:visible").count()} of ${await every.count()}; ` + (await t.locator("[data-insp-control]:visible, summary:visible").evaluateAll(all => all.map(e => (e.tagName === "SUMMARY" ? "SUMMARY " : e.getAttribute("data-insp-control") + " ") + (e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40)).join(" / ")))); };
  for (const box of await every.all()) out("CHAIN " + await box.evaluate(e => { const r: string[] = []; for (let x: any = e; x && r.length < 16; x = x.parentElement) r.push(x.tagName + "#" + x.id + "." + String(x.className).slice(0, 40) + (x.hidden ? " HIDDEN" : "") + (x.style?.display ? " display:" + x.style.display : "") + (x.getAttribute("data-insp-widget-slot") ? " slot" : "")); return r.join(" < "); }));
  for (const tab of ["Content", "Style", "Animation", "Show when"]) {
    await t.locator(`[data-insp-tab-btn="${tab}"]:visible`).first().click(); await t.waitForTimeout(300); await state(tab);
    for (const one of await t.locator("details:not([open]) > summary:visible").all()) await one.click().catch(() => {});
    await t.waitForTimeout(300); await state(tab + " open"); await s.picture("tab-" + tab.replace(" ", ""), t);
  }
  await t.locator('[data-insp-tab-btn="Content"]:visible').first().click();
  for (const words of ["Payment", "Order summary"]) { await t.getByText(words, { exact: true }).filter({ visible: true }).first().click().catch(e => out("no " + words + e.message.slice(0, 80))); await t.waitForTimeout(500); await state("canvas " + words); }
  await s.picture("canvas-payment", t);
  if (!await t.locator("#l9-payment-pay:visible").count()) for (const box of await every.all()) await box.evaluate((e: any) => { e.value = "Pagar"; e.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); e.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); });
  out("SAVE " + await p.save()); out("STORED " + JSON.stringify(s.stored(s.screens.checkout)[0]!.props));
  await s.open(); await s.toCheckout(/pa/i); out("BUTTONS " + await s.page.locator("button:visible").allInnerTexts()); await s.close();
}, 100_000);
