// T03, second tester, by hand on GitHub: refusals and saves of the typed numbers; pictures at 390 and 1280.
import type { Page } from "playwright";
import { afterAll, beforeAll, it } from "vitest";
import { EDITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { click, texts, typeOver, until } from "./helpers/dyn-t03-rows";
let kit: Awaited<ReturnType<typeof openKit>>;
const DIR = process.env.HAND_PICTURES ?? "hand-pictures", T = 240_000, GOOD = "https://allowed.example.com/go";
const shot = async (p: Page, name: string, w: number) => { await p.waitForTimeout(400); await p.screenshot({ path: `${DIR}/${name}-${w}.png` }); };
const mid = (p: Page, sel: string) => p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })).catch(() => {});
const press = (p: Page, sel: string) => click(p, sel).catch(() => p.locator(sel).first().evaluate((e: any) => e.click()));
const says = async (p: Page) => [...new Set((await texts(p)).filter(t => /must be|could not save/i.test(t) && t.length < 260))].join(" // ");
const quote = (n: string) => kit.quote(n, [{ headline: "One", parts: [{ type: "TextBlock", question_id: "a", props: { role: "body", text: "Hello" } }, { type: "ContinueButton", question_id: "c", props: { label: "Continue" } }] as Obj[] }]);
beforeAll(async () => { kit = await openKit(); kit.env.LEADGEN_REDIRECT_URL_ALLOWLIST = "allowed.example.com"; }, T);
afterAll(async () => { await kit?.close(); });
for (const w of WIDTHS) {
  it(`region rule at ${w}`, async () => {
    const o = String((await kit.send("POST", "/offers", { offer_name: "Sample offer", provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc",
      bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
    await kit.send("PATCH", `/offers/${o}`, { region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 7, enabled: true }] });
    for (const v of ["1.5", "1e"]) {
    const p = await kit.open(w, 1000), box = p.locator("[data-rule-field=priority]").first(); await p.goto(`${EDITOR}/admin/leadgen/offers/${o}/edit`);
    await until(p, box, () => press(p, '[data-insp-tab-btn="Who can get it"]')); await typeOver(p, box, v); kit.sent.length = 0; await press(p, "[data-insp-host-save]"); await p.waitForTimeout(1500);
    console.log(`HAND region ${v} at ${w}: sent ${JSON.stringify(kit.sent.map(x => [x.path, x.status, x.body?.region_rules]))} "${await says(p)}", box "${await box.inputValue()}", stored ${JSON.stringify(kit.database.prepare("SELECT r.priority AS p FROM leadgen_offer_region_rules r JOIN leadgen_offers o ON o.id = r.offer_id WHERE o.public_id = ?").all(o))}`);
    await mid(p, "[data-rule-field=priority]"); await shot(p, `A-region-${v}`, w); await p.context().close(); }
  }, T);
  it(`new routing rule at ${w}`, async () => {
    const q = await quote(`Rules ${w}`), p = await kit.open(w, 1000); await p.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit`);
    await until(p, p.locator("#lg-qr-name"), () => press(p, "[data-qr-new]")); await typeOver(p, p.locator("#lg-qr-name"), "New way");
    for (const n of [3, 4]) await p.locator("[data-qr-action-toggle]").nth(n).click(); await press(p, "[data-qr-mode=url]");
    for (const [name, pct, url] of [["101", "101", GOOD], ["other-site", "50", "https://other.example.com/go"]] as const) {
      await typeOver(p, p.locator("[data-qr-redirect-pct]"), pct); await typeOver(p, p.locator("[data-qr-redirect-url]"), url); await press(p, "[data-qr-save]"); await p.waitForTimeout(1200);
      console.log(`HAND new rule ${name} at ${w}: "${(await p.locator(".lg-qr-error").filter({ visible: true }).allInnerTexts()).join(" + ")}"`); await mid(p, "[data-qr-redirect-pct]"); await shot(p, `B-new-rule-${name}`, w);
    }
    await p.context().close();
  }, T);
  it(`funnel rule window at ${w}`, async () => {
    const q = await quote(`Own ${w}`), a = String((await kit.send("POST", "/auctions", { auction_name: `Sample ${w}`, quote_id: (kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id) as Obj).id })).public_id);
    await kit.send("POST", `/variants/${q.variant}/rules`, { rule_type: "eligibility", rule_name: "Own", priority: 5, conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "x" }] } });
    const stored = () => JSON.stringify(kit.database.prepare("SELECT r.priority AS p FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ?").all(q.variant));
    for (const v of ["1.5", "0"]) {
      const p = await kit.open(w, 1000), row = p.locator("[data-frr-row] [data-frr-edit]").first(), box = p.locator("#lg-frr-priority");
      const show = async () => { await p.goto(`${EDITOR}/admin/leadgen/auctions/${a}/edit?quote=${q.id}&version=${q.variant}#rules`);
        await until(p, row, () => p.locator("button, a, [role=tab]").filter({ hasText: /^\s*(Funnel eligibility.*|Rules.*)$/, visible: true }).first().click({ timeout: 1500 })); await until(p, box, () => row.click({ timeout: 1500 })); };
      await show(); await typeOver(p, box, v); await press(p, "[data-lg-frr-save]"); await p.waitForTimeout(1000);
      const said = await p.locator("#lg-frr-error").isVisible() ? await p.locator("#lg-frr-error").innerText() : ""; if (v === "0") await show();
      console.log(`HAND funnel rule ${v} at ${w}: "${said}", box now "${await box.inputValue()}", stored ${stored()}`); if (said) await mid(p, "#lg-frr-error"); await shot(p, `E-window-${v}${v === "0" ? "-after-reload" : ""}`, w); await p.context().close();
    }
  }, T);
}
