// The number boxes of the lead offer and traffic split pages (REQUESTS 3083, S0 in 3175). Emptying one said "Saved." or
// "Nothing has been changed" and kept the old number. Now the box sends the empty value, the server's rule decides, and a
// refusal is shown in words. An active offer that works with a fixed price may not lose it: at an empty price it would
// compete at 0. The real pages in Chromium, the real routes and database.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 600_000;
const PRICE_AT_BOX = "Fixed price (bid): enter a price like 1299.00.";
const PRICE = "This offer needs a price. Type a number, or change how it gets its price.";
/** What the row holds after its box is emptied, or why the save is refused. */
const EMPTY: Record<string, { is: unknown } | { says: string }> = {
  clickout_meta_value_multiplier: { is: 1 },
  clickout_meta_value: { is: null },
  static_bid_value: { says: PRICE_AT_BOX },
  static_order: { is: null },
  cap_amount: { is: null },
  carrier_normalization_version: { says: "The card matching version must be a whole number, 1 or more." },
};
const SEND_ONLY = { offer_type: "cpa", send_only_json: '{"display":"send_only","accept":{"kind":"any_ok"}}', static_logo_url: "https://studio.test/logo.png", static_headline: "Local" };
/** Stored alone, these take along what the page had read (T327). */
const READ_ALONG = new Set(["cap_amount", "clickout_meta_value", "clickout_meta_value_multiplier", "static_order", "static_bid_value"]);
/** Lists to pick from, stored as a number. */
const LISTS = new Set(["quote_id"]);
const BOXES = SPEC_FILES.flatMap(file => Object.entries(file.bindings)).flatMap(([id, b]) =>
  b.kind === "scalar" && b.number && /^(lead-offer|traffic-split)$/.test(b.owner) && !LISTS.has(b.path) ? [[b.path, id] as const] : []);

describe.skipIf(!hasSqlite)("an emptied number box of a lead offer or a traffic split", () => {
  let editor: Editor, offer: string, split: string, product: string;
  const start = { status: "active", calls_provider_api: 1, bid_source: "static", static_bid_value: 12.5, static_order: 3, clickout_meta_value: 7,
    clickout_meta_value_multiplier: 2, cap_enabled: 0, cap_amount: 40, offer_type: "cpl", send_only_json: null };
  const row = (table: string, id: string) => {
    const { updated_at: _at, ...rest } = editor.db.prepare(`SELECT * FROM ${table} WHERE public_id = ?`).get(id) as Obj;
    return rest;
  };
  const set = (holds: Obj, values: Obj = { ...start, ...holds }) => editor.db.prepare(`UPDATE leadgen_offers SET ${Object.keys(values).map(k => `${k} = ?`).join(", ")} WHERE public_id = ?`).run(...Object.values(values), offer);
  const patch = async (body: Obj) => { const r = await editor.call("PATCH", `/offers/${offer}`, body); return { status: r.status, price: JSON.parse(r.text).fields?.static_bid_value }; };

  beforeAll(async () => {
    editor = await startEditor();
    const made = async (path: string, body: Obj) => { const r = await editor.call("POST", path, body); expect(r.status, r.text).toBe(201); return JSON.parse(r.text).public_id as string; };
    offer = await made("/offers", { offer_name: "Local offer", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback",
      offer_type: "cpl", cap_enabled: false, calls_provider_api: true, bid_source: "static", placements: ["main"] });
    split = await made("/auctions", { auction_name: "Local split", activity: "quote_funnel", vertical: "auto",
      quote_id: (editor.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(editor.ids.quote) as Obj).id });
    const l8 = await editor.call("POST", "/dyn/l8/offers", { name: "Local product offer", provider: "stripe", mode: "test", status: "active", price_lists: [],
      products: [{ name: "Four weeks", kind: "subscription", addon: false, interval: { count: 4, unit: "week" }, regular_cents: 1200, provider_ref: "price_local", labels: [] }],
      codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS });
    expect(l8.status, l8.text).toBeLessThan(300);
    product = JSON.parse(l8.text).id;
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  beforeEach(() => { set(start); editor.db.prepare("UPDATE leadgen_auctions SET carrier_normalization_version = 4 WHERE public_id = ?").run(split); });

  const of = (id: string) => id.startsWith("scr-traffic-split/") ? { page: "auction", table: "leadgen_auctions", record: split } : { page: "offers", table: "leadgen_offers", record: offer };
  const box = (id: string) => editor.page.locator(`[data-insp-control="${id}"] [data-insp-input]`).first();
  /** Opens the record's page afresh; what the box holds. */
  async function shows(id: string): Promise<string> {
    await editor.page.setViewportSize({ width: 1280, height: 1000 });
    await editor.page.goto("about:blank");
    await editor.page.goto(`https://studio.test/admin/leadgen/${of(id).page}/${of(id).record}/edit?inspector=2`);
    await expect.poll(() => box(id).inputValue(), { timeout: 10_000, message: id + " is filled in" }).not.toBe("");
    return box(id).inputValue();
  }
  /** Types into the box; can the page's own Save be pressed then? */
  async function type(id: string, value: string): Promise<boolean> {
    const { page } = editor, field = page.locator(`[data-insp-control="${id}"]`).first();
    for (const tab of await page.locator(`[data-insp-entry="${id.split("/")[0]}"] [data-insp-tab-btn]`).all()) {
      if (await box(id).isVisible()) break;
      await tab.evaluate(el => (el as any).click());
      await field.evaluate(el => { for (let d = (el as any).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    await box(id).fill(value);
    await box(id).blur();
    return page.locator("[data-insp-host-save]:visible").first().isEnabled();
  }
  /** Types and saves; what the page says and what it sent. */
  async function put(id: string, value: string) {
    const { page } = editor;
    expect(await type(id, value), id + " can be saved").toBe(true);
    const from = editor.writes.length;
    await page.locator("[data-insp-host-save]:visible").first().click();
    const status = page.locator("[data-insp-host-status]:visible").first();
    await status.waitFor({ timeout: 20_000 });
    return { said: (await status.innerText()).trim(), sent: editor.writes.slice(from).filter(w => w.method === "PATCH").map(w => JSON.parse(w.body)) };
  }

  it("knows every number box", () => { expect(BOXES.map(([path]) => path).sort()).toEqual(Object.keys(EMPTY).sort()); });

  it.each(BOXES)("%s", { timeout: TIMEOUT }, async (path, id) => {
    const { table, record } = of(id), before = row(table, record), want = EMPTY[path]!;
    const alone = (value: unknown, was: unknown) => [{ [path]: value, ...READ_ALONG.has(path) ? { read: { [path]: was, updated_at: expect.any(Number) }, lost: [] } : {} }];
    const old = await shows(id);
    expect(Number(old)).toBe(before[path]);
    // The same number again is no change; another number is sent alone, as before.
    expect(await type(id, old), "nothing to save").toBe(false);
    expect((await put(id, String(before[path] + 1))).sent).toEqual(alone(before[path] + 1, before[path]));
    expect(row(table, record)).toEqual({ ...before, [path]: before[path] + 1 });
    await put(id, old);
    expect(row(table, record)).toEqual(before);
    const { said, sent } = await put(id, "");
    expect(sent).toEqual(alone(null, before[path]));
    if ("says" in want) {
      expect(said).toBe(path === "static_bid_value" ? want.says : "Could not save: " + want.says);
      expect(row(table, record)).toEqual(before);
      expect(await shows(id), "the old number is still there").toBe(old);
    } else {
      expect(said).toBe("Saved.");
      expect(row(table, record)).toEqual({ ...before, [path]: want.is });
    }
  });

  it("a cap that is switched on says in words that it needs its number", { timeout: TIMEOUT }, async () => {
    set({ cap_enabled: 1, cap_timezone: "America/New_York", cap_count_by: "clicks" });
    const id = BOXES.find(([path]) => path === "cap_amount")![1];
    await shows(id);
    expect((await put(id, "")).said).toBe("Could not save: The daily cap needs a whole number, 1 or more. Type it, or switch the daily cap off.");
    expect(row("leadgen_offers", offer).cap_amount).toBe(40);
  });

  // How the offer gets its price is chosen in the page's older form, the price is typed in a new box. One Save, one answer.
  describe("the price and how it is set, together on the page", () => {
    const PRICE_BOX = BOXES.find(([path]) => path === "static_bid_value")![1];
    const now = () => { const { bid_source, static_bid_value } = row("leadgen_offers", offer); return { bid_source, static_bid_value }; };
    /** "Provider request · static bid" is 1, the partner's own price is 2. */
    const how = async (which: 1 | 2) => {
      await editor.page.locator(`#lg-edit-mode-${which}`).evaluate(el => (el as any).click());
      await editor.page.waitForTimeout(50);
    };
    const press = async (answer = /^(Saved\.|Could not save)/) => {
      const { page } = editor;
      await page.locator("[data-insp-host-save]:visible").first().click();
      const said = page.locator("[data-insp-host-status]:visible").first();
      await expect.poll(() => said.innerText().catch(() => ""), { timeout: 20_000 }).toMatch(answer);
      return (await said.innerText()).trim();
    };
    const open = async () => {
      await shows(BOXES.find(([path]) => path === "static_order")![1]);
      expect(await editor.page.locator("#lg-edit-mode-1").count()).toBe(1);
    };

    it("a fixed price without a number is refused in words, and saved once it is typed", { timeout: TIMEOUT }, async () => {
      set({ bid_source: "response", static_bid_value: null });
      await open();
      await how(1);
      expect(await press(/^Fixed price \(bid\):/)).toBe(PRICE_AT_BOX);
      expect(now()).toEqual({ bid_source: "response", static_bid_value: null });
      await type(PRICE_BOX, "9");
      expect(await press()).toBe("Saved.");
      expect(now()).toEqual({ bid_source: "static", static_bid_value: 9 });
    });

    it("pressed again without a number it is refused again", { timeout: TIMEOUT }, async () => {
      set({ bid_source: "response", static_bid_value: null });
      await open();
      await how(1);
      for (let i = 0; i < 2; i++) expect(await press(/^Fixed price \(bid\):/)).toBe(PRICE_AT_BOX);
      expect(now()).toEqual({ bid_source: "response", static_bid_value: null });
    });

    it.each(["the price first", "the way first"])("the price is emptied and the partner's price chosen in one Save, %s", { timeout: TIMEOUT }, async order => {
      await open();
      if (order === "the way first") await how(2);
      await type(PRICE_BOX, "");
      if (order === "the price first") await how(2);
      expect(await press()).toBe("Saved.");
      expect(now()).toEqual({ bid_source: "response", static_bid_value: null });
    });

    it("a refused price that is put back isn't saved later with the older form", { timeout: TIMEOUT }, async () => {
      await open();
      await how(2);
      await how(1);
      await type(PRICE_BOX, "");
      expect(await press(/^Fixed price \(bid\):/)).toBe(PRICE_AT_BOX);
      await type(PRICE_BOX, "12.5");
      await how(2);
      expect(await press()).toBe("Saved.");
      expect(now()).toEqual({ bid_source: "response", static_bid_value: 12.5 });
    });

    it("the cap is switched on with its number while the way is changed", { timeout: TIMEOUT }, async () => {
      set({ cap_timezone: "America/New_York", cap_count_by: "clicks" });
      await open();
      await how(2);
      const cap = BOXES.find(([path]) => path === "cap_amount")![1];
      await type(cap, "55");
      expect(await press()).toBe("Saved.");
      expect(row("leadgen_offers", offer)).toMatchObject({ bid_source: "response", cap_amount: 55 });
    });

    it("a price in a currency without a rate: the sentence says what to do", { timeout: TIMEOUT }, async () => {
      set({ static_bid_currency: "EUR", bid_source: "response" });
      await open();
      await how(1);
      expect(await press()).toBe("Could not save: There is no exchange rate for EUR yet, so this price would count as 0. Choose USD, or ask for the rate to be added.");
      expect(now().bid_source).toBe("response");
      set({ static_bid_currency: "USD" });
    });

    it.each(["alone", "with the price"])("'What it sends' changed as raw text, its save refused, %s: Saved only when both are", { timeout: TIMEOUT }, async kind => {
      await open();
      const { page } = editor, save = page.locator("[data-insp-host-save]:visible").first();
      expect(await save.isEnabled()).toBe(false);
      await page.evaluate(name => {
        const d = (globalThis as any).document, raw = d.getElementById("lg-schema-raw");
        d.getElementById("lg-schema-advanced").open = true;
        raw.value = JSON.stringify({ version: 1, root: { type: "object", children: [{ name, path: name, type: "string", source: "answer", internal_field: "zip" }] } });
        d.getElementById("lg-schema-raw-apply").click();
      }, kind === "alone" ? "zip" : "zip_code");
      await expect.poll(() => save.isEnabled()).toBe(true);
      expect(await page.locator("[data-insp-changes]").first().textContent()).toContain("What it sends");
      if (kind !== "alone") await type(PRICE_BOX, "9");
      const no = (route: any) => route.request().method() === "POST" ? route.fulfill({ status: 400, json: { error: "Not like this." } }) : route.fallback();
      await page.route("**/payload-schemas", no);
      try {
        expect(await press(/^(Saved\.|Could not save|Offer saved\.)/)).toBe("Offer saved. What it sends: Not saved. Try again.");
        expect(await save.isEnabled(), "still to be saved").toBe(true);
      } finally { await page.unroute("**/payload-schemas", no); }
      const sent = page.waitForResponse(reply => /payload-schemas$/.test(reply.url()) && reply.request().method() === "POST");
      await save.click();
      expect(await (await sent).text()).toContain('"version":');
      await expect.poll(() => page.locator("[data-insp-host-status]:visible").first().innerText().catch(() => "")).toBe("Saved.");
      if (kind !== "alone") expect(now().static_bid_value).toBe(9);
    });
  });

  // The split's card look and the product offer send their older form the same way.
  it.each([
    ["the card look of a split", () => `/auction/${split}/edit?inspector=2`, "#lg-a-fieldmap [data-fieldmap-key]", "/banner"],
    ["a product offer", () => `/dyn/l8/offers/${product}`, '#l8-offer [data-offers-legacy-form="l8-offer"] input[type="text"]', "/dyn/l8/offers/"],
  ] as [string, () => string, string, string][])("%s: refused, it stays to be saved", { timeout: TIMEOUT }, async (_name, at, field, to) => {
    const { page } = editor, save = page.locator("[data-insp-host-save]:visible").first(), said = page.locator("[data-insp-host-status]:visible").first();
    await page.goto("about:blank");
    await page.goto("https://studio.test/admin/leadgen" + at());
    await page.locator(field).first().waitFor({ state: "attached" });
    await page.waitForTimeout(200);
    await page.locator(field).first().evaluate((el: any) => { el.value = "changed"; el.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); });
    await expect.poll(() => save.isEnabled()).toBe(true);
    let sent = 0;
    const no = async (route: any) => route.request().method() === "PUT" && !sent++ ? route.fulfill({ status: 400, json: { error: "Not like this." } }) : route.fallback();
    await page.route("**" + to + "*", no);
    try {
      await save.click();
      await expect.poll(() => said.innerText().catch(() => "")).toBe(
        to === "/dyn/l8/offers/" ? "Not saved. Try again." : "Could not save: Not like this.");
      expect(await save.isEnabled(), "still to be saved").toBe(true);
      await save.click();
      await expect.poll(() => said.innerText().catch(() => "")).toMatch(/^Saved/);
      expect(sent).toBe(2);
    } finally { await page.unroute("**" + to + "*", no); }
  });

  it("the price an offer has in a split, emptied: refused in words, it stays to be saved", { timeout: TIMEOUT }, async () => {
    const { page, db } = editor, save = page.locator("[data-insp-host-save]:visible").first(), said = page.locator("[data-insp-host-status]:visible").first();
    // The split takes in only offers of its quote's kind.
    const quote = db.prepare("SELECT activity, json_extract(verticals_json, '$[0]') AS vertical FROM leadgen_quotes WHERE public_id = ?").get(editor.ids.quote) as Obj;
    set({ static_bid_value: null, ...quote });
    db.prepare(`INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_bid_override, enabled)
      SELECT a.id, p.id, o.id, 5, 1 FROM leadgen_auctions a, leadgen_offers o JOIN leadgen_offer_placements p ON p.offer_id = o.id WHERE a.public_id = ? AND o.public_id = ?`).run(split, offer);
    const price = () => (db.prepare("SELECT static_bid_override AS n FROM leadgen_auction_offers").get() as Obj).n;
    const type = (value: string) => page.locator("[data-static-bid]").first().evaluate((el: any, v) => { el.value = v; el.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); }, value);
    try {
      await page.goto("about:blank");
      await page.goto(`https://studio.test/admin/leadgen/auction/${split}/edit?inspector=2`);
      await page.locator("[data-static-bid]").first().waitFor({ state: "attached" });
      await page.waitForTimeout(200);
      await type("");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await expect.poll(() => said.innerText().catch(() => "")).toMatch(/"Local offer[^"]*" needs a price above 0 here\. Type its price for this split, or give the offer a price\./);
      expect(await save.isEnabled(), "still to be saved").toBe(true);
      expect(price()).toBe(5);
      await type("7");
      await save.click();
      await expect.poll(price).toBe(7);
    } finally { db.prepare("DELETE FROM leadgen_auction_offers").run(); set({ activity: "quote_funnel", vertical: "auto" }); }
  });

  describe("the server's rule for a fixed price", () => {
    const refused = { status: 400, price: PRICE }, saved = { status: 200, price: undefined };
    it.each([
      ["an active offer loses its price", {}, { static_bid_value: null }, refused],
      ["the older form, which sends its whole price tab", {}, { offer_name: "Local offer", bid_source: "static", calls_provider_api: true, static_bid_value: null, static_order: 3 }, refused],
      ["a fixed price that never asks the partner", { calls_provider_api: 0 }, { static_bid_value: null }, refused],
      ["a paused offer without a price is switched on", { status: "paused", static_bid_value: null }, { status: "active" }, refused],
      ["an active offer goes from the partner's price to a fixed one without a number", { bid_source: "response", static_bid_value: null }, { bid_source: "static" }, refused],
      ["switched on together with its price", { status: "paused", static_bid_value: null }, { status: "active", static_bid_value: 9 }, saved],
      ["a paused offer loses its price", { status: "paused" }, { static_bid_value: null }, saved],
      ["the partner's price", { bid_source: "response" }, { static_bid_value: null }, saved],
      ["a price is dropped with the change to the partner's price", {}, { bid_source: "response", static_bid_value: null }, saved],
      ["a new offer, active and still without a price, saves something else", { static_bid_value: null }, { offer_name: "Local offer 2" }, saved],
      ["another field of an offer with a price", {}, { static_order: 5 }, saved],
      // "Send the lead only" paid per sale books nothing, so it needs no price (offers-handlers.ts, 0068).
      ["a send-only offer paid per sale loses its price", SEND_ONLY, { static_bid_value: null }, saved],
      ["a send-only offer paid per sale is switched on without a price", { ...SEND_ONLY, status: "paused", static_bid_value: null }, { status: "active" }, saved],
      ["that offer shows a card again and has no price", { ...SEND_ONLY, static_bid_value: null }, { send_only_json: { display: "card" } }, refused],
    ] as [string, Obj, Obj, Obj][])("%s", async (_name, holds, body, want) => {
      set(holds);
      const before = row("leadgen_offers", offer);
      expect(await patch(body)).toEqual(want);
      if (want === refused) expect(row("leadgen_offers", offer)).toEqual(before);
    });
  });
});
