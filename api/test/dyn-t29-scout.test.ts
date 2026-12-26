import { afterAll, it } from "vitest";
import { closeBrowser, openShop } from "./helpers/t29-shop";
import { screenPage } from "./helpers/t29-operator";
afterAll(closeBrowser);
it("fields", async () => {
  const s = await openShop({}), p = await screenPage(s, s.screens.checkout, "shop_checkout");
  const rows = await p.tab.evaluate(() => { const d = (globalThis as any).document; return [...d.querySelectorAll("label, .form-label, input, textarea")].filter((e: any) => /pay|button/i.test(e.placeholder ?? "") || (/pay|button/i.test(e.textContent) && e.textContent.trim().length < 45)).map((e: any) => {
    const c = e.closest("[data-insp-control]"), folds: string[] = []; for (let x = e; x; x = x.parentElement) if (x.tagName === "DETAILS") folds.push(x.querySelector("summary").textContent.trim() + (x.open ? " open" : ""));
    return e.outerHTML.replace(/\s+/g, " ").slice(0, 240) + " || " + (c?.getAttribute("data-insp-control") ?? "-") + " || " + folds.join(" < ") + " || " + e.checkVisibility(); }).join("\n"); });
  process.stdout.write("FIELDS\n" + rows + "\nENDFIELDS\n"); await s.picture("ed-checkout", p.tab); await s.close();
}, 60_000);
