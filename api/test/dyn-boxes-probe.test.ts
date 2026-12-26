import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
const T = 300_000, U = "https://studio.test/admin/leadgen";
describe("boxes", () => {
  let e: Editor, offer: string, split: string, placement: number;
  const get = (sql: string, ...a: any[]) => e.db.prepare(sql).get(...a) as Obj;
  const base = { activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: false, bid_source: "static", placements: ["main"] };
  beforeAll(async () => {
    e = await startEditor(); e.page.on("dialog", d => { void d.accept(); });
    const made = async (p: string, b: Obj) => { const r = await e.call("POST", p, b); expect(r.status, r.text).toBe(201); return JSON.parse(r.text).public_id as string; };
    offer = await made("/offers", { ...base, offer_name: "Local offer", cap_enabled: true, cap_amount: 40, cap_timezone: "America/New_York", cap_count_by: "clicks", static_bid_value: 5 });
    const quote = await made("/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] });
    split = await made("/auctions", { auction_name: "Local split", activity: "quote_funnel", vertical: "auto", quote_id: get("SELECT id FROM leadgen_quotes WHERE public_id = ?", quote).id });
    placement = get("SELECT p.id FROM leadgen_offer_placements p JOIN leadgen_offers o ON o.id = p.offer_id WHERE o.public_id = ?", offer).id;
  }, T);
  afterAll(async () => { await e?.stop(); });
  beforeEach(async () => {
    const r = await e.call("PATCH", `/offers/${offer}`, { cap_enabled: true, cap_amount: 40, cap_timezone: "America/New_York", cap_count_by: "clicks", static_bid_value: 5, region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 7, enabled: true }] });
    expect(r.status, r.text).toBe(200);
    const s = await e.call("PUT", `/auctions/${split}/offers`, { offers: [{ offer_placement_id: placement, static_order: 2, enabled: true }] });
    expect(s.status, s.text).toBe(200);
    await e.page.setViewportSize({ width: 1280, height: 1000 }); await e.page.goto("about:blank");
  });
  async function reveal(sel: string) {
    const box = e.page.locator(sel).first();
    await e.page.waitForTimeout(400);
    for (const tab of await e.page.locator("[data-insp-tab-btn], [data-lg-tab]").all()) {
      if (await box.isVisible()) return box;
      await tab.evaluate(x => (x as any).click());
      await box.evaluate(x => { for (let d = (x as any).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    expect(await box.isVisible(), sel + " visible").toBe(true);
    return box;
  }
  async function put(sel: string, keys: string) {
    const box = await reveal(sel), from = e.writes.length;
    await box.click({ clickCount: 3 }); await e.page.keyboard.press("Backspace"); if (keys) await e.page.keyboard.type(keys);
    await box.blur();
    const save = e.page.locator("[data-insp-host-save]:visible").first();
    await e.page.waitForTimeout(500);
    if (!await save.isEnabled()) return { said: "SAVE OFF", box: await box.evaluate((x: any) => [x.value, x.validity.badInput]), sent: [] as string[] };
    await save.click();
    const status = e.page.locator("[data-insp-host-status]:visible").first();
    await expect.poll(() => status.innerText().catch(() => ""), { timeout: 20_000 }).toMatch(/^(Saved|Could not|Participating)/);
    const got = { said: (await status.innerText()).trim(), box: await box.evaluate((x: any) => [x.value, x.validity.badInput]).catch(() => null), sent: e.writes.slice(from).map(w => w.body.slice(0, 1500)) };
    console.log("PROBE", sel, JSON.stringify(keys), JSON.stringify(got.said), JSON.stringify(got.box));
    return got;
  }
  it.each([["1.5", null], ["-1", null], ["1e", null], ["0", 0], ["4", 4], ["", "none"]])("1 new offer, Order %j", { timeout: T }, async (keys, want) => {
    const { page } = e, name = "New (" + keys + ")";
    await page.goto(`${U}/offers/new`);
    const form = page.locator("#lg-offer-form");
    await form.locator('[name="offer_name"]').fill(name);
    for (const n of ["activity", "vertical", "conversion_tracking_method", "offer_type"]) await form.locator(`[name="${n}"]`).first().evaluate((x: any, v) => { x.value = v; x.dispatchEvent(new Event("change", { bubbles: true })); }, (base as any)[n]);
    await form.locator("[data-placement-input]").first().fill("main");
    await form.locator('[name="auction_mode"][value="static_no_request"]').evaluate((x: any) => x.click());
    const box = form.locator('[name="static_order"]');
    await box.click(); if (keys) await page.keyboard.type(keys as string);
    await page.locator('#lg-offer-form button[type="submit"], button[form="lg-offer-form"]').first().click();
    const row = () => e.db.prepare("SELECT static_order FROM leadgen_offers WHERE offer_name = ?").get(name) as Obj | undefined;
    if (want === null) {
      const err = form.locator('[data-error-for="static_order"]');
      await page.waitForTimeout(1500);
      expect(row()).toBe(undefined);
      expect(await err.isVisible()).toBe(true);
      expect(await err.innerText()).toMatch(/^Order must be a whole number/);
      expect(await box.evaluate((x: any) => [x.value, x.validity.badInput])).toEqual(keys === "1e" ? ["", true] : [keys, false]);
    } else { await expect.poll(() => row(), { timeout: 10_000 }).toEqual({ static_order: want === "none" ? null : want }); await page.waitForURL(/\/edit$/); }
  });
  it.each([["1.5", null], ["0", 0], ["3", 3], ["", "none"]])("2 split, Order %j", { timeout: T }, async (keys, want) => {
    await e.page.goto(`${U}/auction/${split}/edit?inspector=2`);
    const got = await put("[data-static-order]", keys as string);
    const now = get("SELECT static_order AS o FROM leadgen_auction_offers").o;
    if (want === null) { expect(got.said).toMatch(/Order must be a non-negative integer/); expect(now).toBe(2); expect(got.box).toEqual(keys === "1.5" ? ["1.5", false] : ["", true]); }
    else { expect(got.said).not.toMatch(/Could not/); expect(now).toBe(want === "none" ? null : want); }
  });
  it.each([["1.5", null], ["2", 2], ["", 100], ["1.5", null], ["2", 2], ["", 100]])("4 region rule, Priority %j", { timeout: T }, async (keys, want) => {
    await e.page.goto(`${U}/offers/${offer}/edit?inspector=2`);
    const got = await put('#lg-region-rows [data-rule-field="priority"]', keys as string);
    const now = get("SELECT priority AS p FROM leadgen_offer_region_rules").p;
    if (want === null) { expect(got.said).toMatch(/Priority must be a whole number/); expect(now).toBe(7); expect(got.box).toEqual(keys === "1.5" ? ["1.5", false] : ["", true]); }
    else { expect(got.said).toBe("Saved."); expect(now).toBe(want); }
  });
  it.each([["", "?inspector=2"], ["plain address", ""]])("3 which cap box is seen %s", { timeout: T }, async (_n, q) => {
    await e.page.goto(`${U}/offers/${offer}/edit${q}`);
    await e.page.waitForTimeout(800);
    const cap = '[data-insp-control*="cap"] [data-insp-input]';
    console.log("PROBE panel", await e.page.locator("[data-insp-root]").count(), JSON.stringify(await e.page.locator("[data-insp-control]").evaluateAll(xs => xs.map((x: any) => x.getAttribute("data-insp-control")).filter((x: string) => /cap/.test(x)))));
    const seen: string[] = [];
    for (const tab of await e.page.locator("[data-insp-tab-btn], [data-lg-tab]").all()) { await tab.evaluate(x => (x as any).click()); if (await e.page.locator("#lg-edit-cap-amount").isVisible()) seen.push(await tab.innerText()); }
    console.log("PROBE old cap box seen in tabs", JSON.stringify(seen), "panel boxes", await e.page.locator(cap).count());
    expect(seen).toEqual([]);
  });
  it.each([["1.5", 40], ["1e", 40], ["100", 100]])("3 cap %j", { timeout: T }, async (keys, want) => {
    await e.page.goto(`${U}/offers/${offer}/edit?inspector=2`);
    await e.page.waitForTimeout(800);
    const { SPEC_FILES } = await import("../src/admin/leadgen/inspector/spec/index");
    const id = SPEC_FILES.flatMap(f => Object.entries(f.bindings)).find(([, b]: any) => b.owner === "lead-offer" && b.path === "cap_amount")![0];
    const got = await put(`[data-insp-control="${id}"] [data-insp-input]`, keys as string);
    console.log("PROBE cap", keys, JSON.stringify(got));
    expect(get("SELECT cap_amount AS c FROM leadgen_offers WHERE public_id = ?", offer).c).toBe(want);
    if (keys === "1.5") { expect(got.said).toBe("Could not save: The daily cap must be a whole number, 1 or more."); expect(got.box).toEqual(["1.5", false]); }
  });
  it.each([true, false])("3 cap 1.5 by request, cap on: %s", { timeout: T }, async on => {
    expect((await e.call("PATCH", `/offers/${offer}`, { cap_enabled: on })).status).toBe(200);
    const r = await e.call("PATCH", `/offers/${offer}`, { cap_amount: 1.5 });
    expect([r.status, JSON.parse(r.text).fields]).toEqual([400, { cap_amount: "The daily cap must be a whole number, 1 or more." }]);
    expect(get("SELECT cap_amount AS c, cap_enabled AS e FROM leadgen_offers WHERE public_id = ?", offer)).toEqual({ c: 40, e: on ? 1 : 0 });
  });
});
