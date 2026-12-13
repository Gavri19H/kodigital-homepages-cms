import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { attachOffer, seedAuction, seedAuctionOffer } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const editor = (auction: string) => `/admin/leadgen/auction/${auction}/edit`;
const withFields = (id: string) => `${api}/variants/${id}/rule-fields`;

async function addFunnel(db: SqliteDb, auctionId: number, name: string, components: unknown[]) {
  const created = await call(db, "POST", api + "/quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["life"],
  });
  expect(created.status).toBe(201);
  const { funnels } = created.json as { funnels: { variants: { id: number; public_id: string }[] }[] };
  const variant = funnels[0]!.variants[0]!;
  db.prepare("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE id = ?").run(auctionId, variant.id);
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', 'Questions', ?)`).run(mintPublicId("section"), name, JSON.stringify({ components }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)")
    .run(variant.id, section.lastInsertRowid);
  return variant.public_id;
}

// Run the served editor script, with each request routed in process. Passing
// the raw body through also lets the test compare the two POSTs as strings.
async function mount(db: SqliteDb, id: string, beforeRead?: (url: string) => Promise<void>) {
  const document = miniDocument(await page(db, editor(id) + "?inspector=1"));
  const script = document.querySelectorAll("script").find(el => el.textContent.includes("getElementById('lg-auction-editor')"));
  if (!script) throw new Error("Missing auction editor script");
  const requests: { url: string; method: string; body: RequestInit["body"] }[] = [];
  const pending: Promise<Response>[] = [];
  const fetch = (url: string, init: RequestInit = {}) => {
    requests.push({ url, method: init.method ?? "GET", body: init.body });
    const response = (async () => {
      if (beforeRead) await beforeRead(url);
      return admin.request(url, init, env(db));
    })();
    pending.push(response);
    return response;
  };
  const window = {
    location: new URL(editor(id), "http://localhost"), addEventListener() {}, setTimeout,
    requestAnimationFrame: setImmediate, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  runInNewContext(script.textContent, { document, window, fetch, URL, setTimeout });
  async function settle() {
    do {
      for (const response of await Promise.all(pending.splice(0))) expect(response.status).toBe(200);
      await new Promise<void>(resolve => setImmediate(resolve));
    } while (pending.length);
  }
  const field = (name: string) => document.getElementById("lg-sim-" + name)!;
  function pick(name: string, value: string) {
    const select = field(name);
    select.value = value;
    expect(select.value).toBe(value);
    select.fire("change");
  }
  const options = (name: string) => field(name).querySelectorAll("option").map(o => o.textContent);
  return { document, field, pick, options, settle, requests };
}

describe.skipIf(!hasSqlite)("auction editor cap counts and sample answers", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => { vi.useRealTimers(); db.close(); });

  it("reads the offer's local day and counter for every placement, including zero and reached caps", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-15T02:30:00Z"));
    const auction = seedAuction(db);
    const clicks = seedAuctionOffer(db);
    const conversions = seedAuctionOffer(db);
    const noRow = seedAuctionOffer(db);
    const uncapped = seedAuctionOffer(db);
    [clicks, conversions, noRow, uncapped].forEach((o, index) => attachOffer(db, auction.id, o, index));
    const placement = db.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id) VALUES (?, ?, 'second')")
      .run(mintPublicId("offer_placement"), clicks.offer_id);
    attachOffer(db, auction.id, { ...clicks, placement_id: Number(placement.lastInsertRowid) }, 4);
    const setCap = db.prepare("UPDATE leadgen_offers SET cap_enabled = 1, cap_amount = ?, cap_count_by = ?, cap_timezone = ? WHERE id = ?");
    setCap.run(10, null, "America/Los_Angeles", clicks.offer_id);
    setCap.run(4, "conversions", "UTC", conversions.offer_id);
    setCap.run(null, "clicks", "UTC", noRow.offer_id);
    const counter = db.prepare(`INSERT INTO leadgen_offer_cap_counters
      (offer_id, cap_date, timezone, click_count, conversion_count) VALUES (?, ?, ?, ?, ?)`);
    counter.run(clicks.offer_id, "2026-01-14", "America/Los_Angeles", 7, 90);
    counter.run(clicks.offer_id, "2026-01-15", "America/Los_Angeles", 1, 0);
    counter.run(conversions.offer_id, "2026-01-15", "UTC", 1, 4);
    counter.run(uncapped.offer_id, "2026-01-15", "UTC", 100, 100);
    const rows = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_offer_cap_counters ORDER BY offer_id, cap_date").all());
    const before = rows();
    db.prepare("PRAGMA query_only = ON").run();

    const reply = await call(db, "GET", `${api}/auctions/${auction.public_id}/offers`);
    expect(reply.status).toBe(200);
    const items = reply.json.items as Record<string, unknown>[];
    const expectedClicks = { count: 7, amount: 10, count_by: "clicks", exceeded: false };
    expect(items.map(item => item.cap_today)).toEqual([
      expectedClicks, { count: 4, amount: 4, count_by: "conversions", exceeded: true },
      { count: 0, amount: null, count_by: "clicks", exceeded: false }, undefined, expectedClicks,
    ]);
    expect(items[3]).not.toHaveProperty("cap_today");
    const doc = miniDocument(await page(db, editor(auction.public_id)));
    expect(doc.querySelectorAll('.lg-part-row [title="Cap"]').map(node => node.textContent)).toEqual([
      "cap on · 7 / 10 clicks today", "cap on · 4 / 4 conversions today (cap reached)",
      "cap on · 0 / — clicks today", "no cap", "cap on · 7 / 10 clicks today",
    ]);
    expect(rows()).toBe(before);
  });

  it("shows a newly picked capped offer's own count before saving the participating list", async () => {
    const auction = seedAuction(db);
    const offer = seedAuctionOffer(db);
    db.prepare("UPDATE leadgen_offers SET cap_enabled = 1, cap_amount = 12, cap_count_by = 'conversions' WHERE id = ?")
      .run(offer.offer_id);
    db.prepare("PRAGMA query_only = ON").run();
    const ui = await mount(db, auction.public_id);
    ui.document.getElementById("lg-a-offer-search-btn")!.click();
    await ui.settle();
    ui.document.querySelector("#lg-a-offer-results button")!.click();
    await ui.settle();
    expect(ui.document.querySelector('.lg-part-row [title="Cap"]')?.textContent).toBe("cap on · 0 / 12 conversions today");
    expect(ui.requests.every(r => r.method === "GET")).toBe(true);
    expect(db.prepare("SELECT * FROM leadgen_auction_offers WHERE auction_id = ?").all(auction.id)).toEqual([]);
  });

  it("keeps the participating placement visible if its counter read fails", async () => {
    const auction = seedAuction(db);
    const offer = seedAuctionOffer(db);
    attachOffer(db, auction.id, offer);
    db.prepare("UPDATE leadgen_offers SET cap_enabled = 1 WHERE id = ?").run(offer.offer_id);
    const bindings = env(db);
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    vi.spyOn(bindings.DB, "prepare").mockImplementation(sql => {
      if (sql.includes("FROM leadgen_offer_cap_counters")) throw new Error("Counter unavailable");
      return prepare(sql);
    });
    const response = await admin.request(editor(auction.public_id), {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    expect(document.querySelector(`[data-placement-id="${offer.placement_id}"] [title="Cap"]`)?.textContent)
      .toBe("cap on · Today's count unavailable");
  });

  it("uses the selected funnel's labels and stored values in the same POST as hand-entered JSON", async () => {
    const auction = seedAuction(db);
    const loans = await addFunnel(db, auction.id, "Business loans", [
      { type: "ButtonAnswerGroup", question_id: "fund", internal_field: "funding", answer_type: "number",
        props: { label: "Funding needed?" }, choices: [{ label: "$75,000", value: "75000" }] },
      { type: "TwoButtonYesNo", question_id: "bank", internal_field: "bank", props: { label: "Business account?", noLabel: "No account" } },
      { type: "FreeTextQuestion", question_id: "postal", internal_field: "zip", props: { label: "ZIP" } },
    ]);
    const retail = await addFunnel(db, auction.id, "Retail", [
      { type: "DropdownQuestion", question_id: "store", internal_field: "store", props: { label: "Store name" },
        choices: [{ label: "High street", value: "main_store" }] },
    ]);
    db.prepare("PRAGMA query_only = ON").run();
    const ui = await mount(db, auction.public_id);
    await ui.settle();
    expect(ui.document.querySelector('[data-panel="simulator"] label[for="lg-sim-question"]')?.textContent).toBe("Add an answer");
    expect(ui.field("funnel").value).toBe(loans);
    expect(ui.options("question")).toEqual(["Choose a question", "Funding needed?", "Business account?", "ZIP"]);
    const raw = ui.field("answers");
    raw.value = '{"keep":{"source":"manual"}}';
    ui.field("context").value = '{"device":"mobile"}';
    ui.pick("question", "funding");
    expect(ui.options("answer")).toEqual(["Choose an answer", "$75,000"]);
    ui.pick("answer", "75000");
    ui.pick("question", "bank");
    expect(ui.options("answer")).toContain("No account");
    ui.pick("answer", "false");
    ui.pick("question", "zip");
    expect(ui.field("answer").tagName).toBe("INPUT");
    ui.field("answer").value = "00123";
    ui.field("answer").fire("input");
    const typed = '{"keep":{"source":"manual"},"funding":75000,"bank":false,"zip":"00123"}';
    expect(JSON.parse(raw.value)).toEqual(JSON.parse(typed));
    const run = ui.document.getElementById("lg-a-simulate")!;
    expect(ui.requests.every(r => r.method === "GET")).toBe(true);
    run.click();
    await ui.settle();
    raw.value = typed;
    raw.fire("input");
    run.click();
    await ui.settle();
    const body = JSON.stringify({ sample_answers: JSON.parse(typed), context: { device: "mobile" }, waterfall: "auto", funnel_variant_id: loans });
    const request = { url: `${api}/auctions/${auction.public_id}/simulate`, method: "POST", body };
    expect(ui.requests.filter(r => r.method !== "GET")).toEqual([request, request]);

    ui.pick("funnel", retail);
    await ui.settle();
    expect(ui.options("question")).toEqual(["Choose a question", "Store name"]);
    expect(raw.value).toBe(typed);
    ui.pick("question", "store");
    expect(ui.options("answer")).toEqual(["Choose an answer", "High street"]);
    ui.pick("answer", JSON.stringify("main_store"));
    const withStore = raw.value;
    expect(JSON.parse(withStore)).toEqual({ ...JSON.parse(typed), store: "main_store" });
    ui.pick("funnel", "none");
    expect(ui.options("question")).toEqual(["Choose a question", "Funding needed?", "Business account?", "ZIP", "Store name"]);
    expect(ui.requests.filter(r => r.url.endsWith("/rule-fields")).map(r => r.url)).toEqual([withFields(loans), withFields(retail)]);
    expect(raw.value).toBe(withStore);
  });

  it("ignores a superseded funnel read and preserves malformed or non-object sample answers", async () => {
    const auction = seedAuction(db);
    const first = await addFunnel(db, auction.id, "First", [
      { type: "FreeTextQuestion", question_id: "reason", internal_field: "reason", props: { label: "Reason" } },
    ]);
    const second = await addFunnel(db, auction.id, "Second", [
      { type: "TwoButtonYesNo", question_id: "has_shop", internal_field: "shop", props: { label: "Own a shop?" } },
    ]);
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const ui = await mount(db, auction.public_id, async url => { if (url === withFields(first)) await hold; });
    ui.pick("funnel", second);
    await vi.waitFor(() => expect(ui.options("question")).toContain("Own a shop?"));
    release();
    await ui.settle();
    expect(ui.options("question")).toEqual(["Choose a question", "Own a shop?"]);
    ui.pick("question", "shop");
    const raw = ui.field("answers");
    raw.value = '{"shop":"legacy"}';
    raw.fire("input");
    expect(ui.options("answer")).toContain("Custom (kept)");
    expect(raw.value).toBe('{"shop":"legacy"}');
    for (const invalid of ['{"unfinished":', "null", "[]", '"old"']) {
      raw.value = invalid;
      raw.fire("input");
      ui.pick("answer", "true");
      expect(ui.field("answer-error").hidden).toBe(false);
      expect(raw.value).toBe(invalid);
    }
    expect(ui.requests.every(r => r.method === "GET")).toBe(true);
  });
});
