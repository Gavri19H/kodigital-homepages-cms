// Batch T26 by hand: walks as a person would and keeps a picture of every stop. Throwaway.
import { mkdirSync } from "node:fs";
import { afterAll, describe, it } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { GO, openShop, type Shop } from "./helpers/t26-member";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const document: InPage, getComputedStyle: InPage, scrollY: number, innerHeight: number, PerformanceObserver: InPage, globalThis: InPage;
const folder = process.env.HAND_PICTURES;
afterAll(closeBrowser, 30_000);

describe.runIf(!!folder)("T26 by hand", () => {
  it.each([[390, false], [390, true], [1280, false], [1280, true]] as const)("%i wide, PayPro %s", async (width, paypro) => {
    mkdirSync(folder!, { recursive: true });
    const shop: Shop = await openShop({ after: ["create account", "extra offer", "get the app", "last"], paypro, width });
    const { page } = shop, name = `${width}-${paypro ? "paypro" : "card"}`;
    const press = (label: RegExp | string) => page.getByRole("button", { name: label }).filter({ visible: true }).first();
    const shot = async (stop: string, full = false) => { await page.screenshot({ path: `${folder}/${name}-${stop}.png`, fullPage: full }); };
    const measure = async (stop: string) => {
      const seen = await page.evaluate(() => {
        const box = (el: InPage) => { if (!el) return null; const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { x: Math.round(r.x), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), size: s.fontSize, color: s.color, back: s.backgroundColor, opacity: s.opacity, inView: r.top >= 0 && r.bottom <= innerHeight }; };
        const all = [...document.querySelectorAll("*")].filter((el: InPage) => el.children.length === 0 && el.checkVisibility({ visibilityProperty: true }));
        const say = all.find((el: InPage) => /active membership/.test(el.textContent)), on = [...document.querySelectorAll("button")].find((el: InPage) => el.innerText === "Continue" && el.checkVisibility());
        return { sentence: box(say), role: say?.closest("[role],[aria-live]")?.getAttribute("role"), on: box(on), scroll: scrollY, wide: document.documentElement.scrollWidth, high: document.documentElement.scrollHeight, shift: Math.round((globalThis.__shift ?? 0) * 1000) / 1000, focus: document.activeElement?.tagName + " " + String(document.activeElement?.innerText ?? "").slice(0, 30) };
      });
      console.error(`T26 row hand | ${name} ${stop} | ${JSON.stringify(seen)}`);
    };
    const enter = async (address: string) => {
      await shop.empty(); await page.goto(address); await press(GO).click();
      await press(/\bpay\b/i).waitFor(); await page.waitForTimeout(1500);
    };
    try {
      await enter(shop.cards);
      await press(/\bpay\b/i).click(); await page.waitForTimeout(4000);
      await page.addInitScript(() => { globalThis.__shift = 0; new PerformanceObserver((list: InPage) => { for (const one of list.getEntries()) globalThis.__shift += one.value; }).observe({ type: "layout-shift", buffered: true }); });
      await enter(shop.address);
      await shot("1-before");
      await measure("before");
      await press(/\bpay\b/i).click();
      await page.getByText("active membership").filter({ visible: true }).first().waitFor();
      await page.waitForTimeout(1200);
      await shot("2-refused"); await shot("2-refused-whole", true); await measure("refused");
      // A buyer who takes the other plan now.
      await page.getByText("Twelve weeks").filter({ visible: true }).first().click(); await page.waitForTimeout(1500);
      await shot("3-other-plan", true); await measure("other plan");
      if (!await press("Continue").isVisible()) {
        await press(/\bpay\b/i).click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(3000); await measure("other plan, Pay pressed"); await shot("3-other-plan-pay", true);
      }
      await press("Continue").click();
      for (const ms of [60, 250, 1200]) { await page.waitForTimeout(ms); await shot(`4-app-after-${ms}`); }
      await measure("app");
      await page.goBack().catch(() => {}); await page.waitForTimeout(2000);
      await shot("5-back", true); await measure("back");
      console.error(`T26 row hand | ${name} money | charges ${shop.side.charges.length}, PayPro ${shop.side.payproOpened}, ${shop.painted.slice(-12).map(one => one.screens.join("+")).join(" > ")}`);
    } finally { await shop.close(); }
  }, 120_000);
});
