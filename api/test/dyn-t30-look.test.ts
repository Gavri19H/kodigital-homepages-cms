import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "playwright";
import { it } from "vitest";
import { plan, startRig } from "./helpers/dyn-t30-rig";
const OUT = process.env.HAND_PICTURES ?? "/tmp/t30-look";
async function outline(page: Page, name: string) {
  const text = await page.evaluate(() => {
    const d = (globalThis as any).document, out: string[] = [];
    const seen = (el: any) => el.checkVisibility({ visibilityProperty: true });
    const say = (el: any) => {
      const tag = el.tagName.toLowerCase();
      if (/script|style|svg|iframe/.test(tag)) { if (tag === "iframe") out.push("IFRAME #" + el.id); return; }
      const attrs = [...el.attributes].filter((a: any) => /^(id|name|type|href|value|data-|aria-label|for|role)/.test(a.name)).map((a: any) => a.name + "=" + a.value.slice(0, 60)).join(" ");
      const own = [...el.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data.trim()).filter(Boolean).join(" ");
      if (/^(input|select|textarea|button|a|summary)$/.test(tag) || own) out.push((seen(el) ? "" : "HIDDEN ") + tag + " " + attrs + " | " + own.slice(0, 160) + (tag === "select" ? " <" + [...el.options].map((o: any) => o.value.slice(0, 30) + ":" + o.text + (o.disabled ? "(off)" : "") + (o.selected ? "*" : "")).join(" ; ").slice(0, 500) + ">" : /input|textarea/.test(tag) ? " =" + el.value.slice(0, 60) : ""));
      if (tag !== "select") for (const c of el.children) say(c);
    };
    say(d.body);
    return out.join("\n");
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name.replace(/[^a-z0-9]+/gi, "_").slice(0, 90)}.txt`, page.url() + "\n" + text);
}
it("looks round", async () => {
  const B = plan(1, "Plan B", 4, 2499), A = plan(2, "Plan A", 1, 999), C = plan(3, "Plan C", 12, 5999), D = plan(4, "Plan D", 4, 3499);
  const rig = await startRig([B, A, C, D]);
  const offer = await rig.offer("Card shop", "stripe", [rig.product(B, "new_1"), rig.product(A, "new_2", { renews_into: "new_1" }), rig.product(C, "new_3", { renews_into: "new_1" }), rig.product(D, "new_4")],
    { price_lists: [{ key: "new_9", name: "Timer price", kind: "extra", items: [{ product: "new_1", price_cents: 1249, provider_ref: "FIXTURE_TIMER" }] }] });
  writeFileSync(OUT + "/offer.json", JSON.stringify(offer, null, 1));
  const welcome = await rig.screen("Welcome", [rig.words("w", "Hello."), rig.go("g", "See the plans")]);
  const checkout = await rig.screen("Checkout", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy", show: { plans: false, summary: true, payment: true, guarantee: false },
    plans_look: "theme", price_shown: "total", products: [offer.products[0].key], picked_first: offer.products[0].key } }]);
  const thanks = await rig.screen("Thanks", [rig.words("t", "Your plan is on its way.")]);
  const q = await rig.quote("plans", welcome, [checkout, thanks]);
  const v = await rig.visitor(1280), page = v.page;
  const done = new Set<string>(), todo = ["/admin/leadgen", `/admin/leadgen/sections/${checkout.public_id}/edit?quote_id=${q.id}`, `/admin/leadgen/quotes/${q.id}`, `/admin/leadgen/funnels/${q.funnel}`, "/admin/leadgen/themes", "/admin/leadgen/offers"];
  const key = (h: string) => h.replace(/[?#].*/, "").replace(/\/(lg[a-z]+_[^/]+|\d+)/g, "/:id");
  while (todo.length && done.size < 45) {
    const at = todo.shift()!;
    if (done.has(key(at))) continue;
    done.add(key(at));
    const res = await page.goto(rig.origin + at).catch(() => null);
    if (!res || !/html/.test(res.headers()["content-type"] ?? "")) continue;
    await page.waitForTimeout(1500);
    await outline(page, `${res.status()}_${key(at)}`);
    const links = await page.evaluate(() => [...(globalThis as any).document.querySelectorAll("a[href]")].map((a: any) => a.getAttribute("href")));
    todo.push(...links.filter((h: string) => h.startsWith("/admin/leadgen")));
  }
  await page.goto(`${rig.origin}/admin/leadgen/sections/${checkout.public_id}/edit?quote_id=${q.id}`);
  await page.waitForTimeout(2000);
  await page.locator('[data-outline-qid="shop_checkout"] [data-outline-row]').first().evaluate((el: any) => el.click());
  await page.waitForTimeout(2500);
  await outline(page, "checkout_picked");
  await page.screenshot({ path: OUT + "/checkout_picked.png" });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(q.address);
  await page.getByText("See the plans").click();
  await page.waitForTimeout(3000);
  await outline(page, "visitor_checkout");
  await page.screenshot({ path: OUT + "/visitor.png" });
  writeFileSync(OUT + "/calls.txt", JSON.stringify({ asked: rig.side.asked, refused: v.refused, errors: v.errors, unknown: rig.side.unknown }, null, 1));
  await rig.stop();
}, 300_000);
