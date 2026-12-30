// Throwaway hand check: the offer's Save whose answer is lost on the way (the connection breaks), before and after the server stored it.
import { mkdirSync } from "node:fs";
import http from "node:http";
import { describe, it } from "vitest";
import type { Page, Route } from "playwright";
import { openShop } from "./helpers/dyn-t29-shop";
const PICS = process.env.ZZ_PICS ?? "pics", SAY = (o: object) => process.stdout.write("HAND " + JSON.stringify(o) + "\n");

/** The request reaches the server and is done there; only its answer never comes back. */
const reach = (route: Route) => new Promise<number>((ok, bad) => {
  const r = route.request(), url = new URL(r.url()), body = r.postDataBuffer() ?? Buffer.alloc(0);
  r.allHeaders().then(h => {
    const headers = Object.fromEntries(Object.entries(h).filter(([k]) => !k.startsWith(":") && k !== "content-length")); headers.host = url.host;
    const q = http.request({ host: "127.0.0.1", port: url.port, path: url.pathname + url.search, method: r.method(), headers: { ...headers, "content-length": body.length } }, a => { a.resume(); a.on("end", () => ok(a.statusCode ?? 0)); }); q.on("error", bad); q.end(body);
  }, bad);
});
async function hand(row: string, width: 390 | 1280, run: (h: any) => Promise<void>) {
  const sent: { price: number; name: string; source: string; app: string; status: number }[] = [];
  const shop = await openShop({ priceRepair: { width, withAppId: false, async save(body, _m, handle) {
    const b = JSON.parse(body), res = await handle(); sent.push({ price: b.products?.[0]?.regular_cents, name: b.name, source: b.payment_settings?.plan_source, app: b.products?.[0]?.app_plan_id ?? "", status: res.status }); return res; } } });
  try {
    const editor = await shop.offerEditor("stripe"), page: Page = editor.page; let step = 0, lose: "" | "before" | "after" = "", lost: string[] = [];
    const asked: string[] = []; page.on("dialog", d => { asked.push(d.type()); d.accept().catch(() => {}); });
    await page.route(/\/dyn\/l8\/offers\//, async route => {
      if (route.request().method() === "GET" || !lose) return route.fallback();
      const how = lose; lose = ""; lost.push(how === "after" ? "answer lost, the server said " + await reach(route) : "request lost, never reached the server"); await route.abort("connectionreset");
    });
    const price = () => page.locator("[data-l8-product]:visible").first().getByLabel("Regular price", { exact: true }), tab = (n: string) => page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + n + "\\s*$") }).first();
    const note = async (pressed: string) => {
      const seen = await page.evaluate(`(() => { const on = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height > 0, t = e => e.innerText.replace(/\\s+/g,' ').trim(); const save = document.querySelector('button[data-insp-host-save]'); return {
        says: [...new Set([...document.querySelectorAll('[data-insp-host-status],[role=status],[role=alert],.form-error')].filter(on).map(t).filter(Boolean))], dot: [...document.querySelectorAll('[title="Unsaved changes"]')].some(on), save: save && t(save) + (save.disabled ? ' (off)' : ''),
        priceLine: [...document.querySelectorAll('[data-l8-product] *')].filter(e => on(e) && !e.children.length && /^(USD|Trial)/.test(t(e))).map(t), wide: document.documentElement.scrollWidth - innerWidth }; })()`) as object;
      const o = JSON.parse(await shop.storedOffer("stripe")), file = `${row}-${String(++step).padStart(2, "0")}-${width}.png`; mkdirSync(PICS, { recursive: true }); await page.screenshot({ path: `${PICS}/${file}` }).catch(() => {});
      const box = await price().count() ? await price().inputValue() : "(on the Payment tab)", from = await page.getByRole("group", { name: "Plan source" }).locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible").allInnerTexts().catch(() => []);
      SAY({ row, width, n: step, pressed, ...seen, box, planSource: from, stored: { name: o.name, price: o.products.map((p: any) => p.regular_cents), app: o.products[0].app_plan_id ?? "", source: o.payment_settings.plan_source }, reachedServer: sent.splice(0), lost: lost.splice(0), asked: asked.splice(0), pic: file });
    };
    const save = async () => { await page.locator("button[data-insp-host-save]:visible").click(); const all = tab("Save for all"); if (await all.isVisible()) await all.click(); await page.waitForTimeout(400);
      for (let same = 0, was = "", i = 0; same < 6 && i < 100; i++) { const now = await page.evaluate("document.body.innerText + [...document.querySelectorAll('button[data-insp-host-save]')].map(b => b.disabled)") as string; same = now === was && !/Saving/.test(now) ? same + 1 : 0; was = now; await page.waitForTimeout(250); } };
    try { await run({ page, editor, price, note, save, tab, lose: (h: "before" | "after") => { lose = h; } }); } catch (e) { await note("STOPPED: " + String((e as Error).message).split("\n")[0]!.slice(0, 300)); throw e; }
    SAY({ row, width, unknown: shop.unknown });
  } finally { await shop.close(); }
}
const type = async (page: Page, at: any, v: string) => { await at.click(); await page.keyboard.press("Control+A"); await page.keyboard.type(v, { delay: 20 }); await page.keyboard.press("Tab"); await page.waitForTimeout(200); };
for (const width of [390, 1280] as const) describe(width + "px", () => {
  for (const how of ["after", "before"] as const) {
    it(`T148.1 price, lost ${how}`, { timeout: 150_000 }, () => hand(`T148.1-price-lost-${how}`, width, async h => {
      await h.note("opened the offer"); await type(h.page, h.price(), "29.99"); await h.note("typed 29.99 in Regular price"); h.lose(how); await h.save(); await h.note("Save, its answer lost (" + how + " the server stored it)");
      await h.save(); await h.note("Save again"); await h.editor.reload(); await h.note("reload");
      await type(h.page, h.page.getByLabel("Offer name", { exact: true }).filter({ visible: true }).first(), "Spring"); await h.save(); await h.note("Offer name Spring, Save"); await h.editor.reload(); await h.note("reload");
    }));
    it(`T148.1 price, lost ${how}, reload at once`, { timeout: 150_000 }, () => hand(`T148.1-price-lost-${how}-reload`, width, async h => {
      await type(h.page, h.price(), "29.99"); h.lose(how); await h.save(); await h.note("29.99, Save, its answer lost (" + how + " the server stored it)"); await h.editor.reload(); await h.note("reload without another Save");
    }));
    it(`T148.2 app account, lost ${how}`, { timeout: 150_000 }, () => hand(`T148.2-app-lost-${how}`, width, async h => {
      await h.editor.type("Plan A", "App plan ID", "app_plan_a"); await h.editor.planSource("App account"); await h.note("App plan ID app_plan_a, Plan source App account"); h.lose(how); await h.save(); await h.note("Save, its answer lost (" + how + " the server stored it)");
      await h.save(); await h.note("Save again"); await h.editor.reload(); await h.tab("Payment").click(); await h.note("reload, Payment");
    }));
  }
});
