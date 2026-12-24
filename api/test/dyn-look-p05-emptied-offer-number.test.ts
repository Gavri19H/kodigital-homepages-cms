// The number boxes of the lead offer and traffic split pages (REQUESTS 3083, S0 in 3175). Emptying one said "Saved." or
// "Nothing has been changed" and kept the old number. Now the box sends the empty value, the server's rule decides, and a
// refusal is shown in words. An active offer that works with a fixed price may not lose it: at an empty price it would
// compete at 0. The real pages in Chromium, the real routes and database.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 600_000;
const PRICE = "This offer needs a price. Type a number, or change how it gets its price.";
/** What the row holds after its box is emptied, or why the save is refused. */
const EMPTY: Record<string, { is: unknown } | { says: string }> = {
  clickout_meta_value_multiplier: { is: 1 },
  clickout_meta_value: { is: null },
  static_bid_value: { says: PRICE },
  static_order: { is: null },
  cap_amount: { is: null },
  carrier_normalization_version: { says: "The card matching version must be a whole number, 1 or more." },
};
/** Lists to pick from, stored as a number. */
const LISTS = new Set(["quote_id"]);
const BOXES = SPEC_FILES.flatMap(file => Object.entries(file.bindings)).flatMap(([id, b]) =>
  b.kind === "scalar" && b.number && /^(lead-offer|traffic-split)$/.test(b.owner) && !LISTS.has(b.path) ? [[b.path, id] as const] : []);

describe.skipIf(!hasSqlite)("an emptied number box of a lead offer or a traffic split", () => {
  let editor: Editor, offer: string, split: string;
  const start = { status: "active", calls_provider_api: 1, bid_source: "static", static_bid_value: 12.5, static_order: 3, clickout_meta_value: 7,
    clickout_meta_value_multiplier: 2, cap_enabled: 0, cap_amount: 40 };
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
    const old = await shows(id);
    expect(Number(old)).toBe(before[path]);
    // The same number again is no change; another number is sent alone, as before.
    expect(await type(id, old), "nothing to save").toBe(false);
    expect((await put(id, String(before[path] + 1))).sent).toEqual([{ [path]: before[path] + 1 }]);
    expect(row(table, record)).toEqual({ ...before, [path]: before[path] + 1 });
    await put(id, old);
    expect(row(table, record)).toEqual(before);
    const { said, sent } = await put(id, "");
    expect(sent).toEqual([{ [path]: null }]);
    if ("says" in want) {
      expect(said).toBe("Could not save: " + want.says);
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
    ] as [string, Obj, Obj, Obj][])("%s", async (_name, holds, body, want) => {
      set(holds);
      const before = row("leadgen_offers", offer);
      expect(await patch(body)).toEqual(want);
      if (want === refused) expect(row("leadgen_offers", offer)).toEqual(before);
    });
  });
});
