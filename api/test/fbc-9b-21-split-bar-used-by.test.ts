import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dialogs } from "./helpers/answer-dialog";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import { checkoutsUsingSplit } from "../src/admin/leadgen/dynamic/l8/auction-handlers";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Quote = Entity & { quote_name: string; funnels: { variants: Entity[] }[] };
const split = mintPublicId("auction");
const otherSplit = mintPublicId("auction");
const splitPath = "/dyn/l8/auctions/" + split;
const editorPath = "/admin/leadgen" + splitPath;
let db: SqliteDb;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  const insert = db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, 'static')");
  insert.run(split, "Payment split");
  insert.run(otherSplit, "Other split");
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

async function save<T = Entity>(method: "POST" | "PUT", path: string, body: unknown) {
  const result = await call(db, method, "/api/admin/leadgen" + path, body);
  expect(result.status, path + " " + JSON.stringify(result.json)).toBe(method === "POST" ? 201 : 200);
  return result.json as T;
}

function saveQuote(name: string) {
  return save<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["finance"] });
}

function saveSection(name: string, components: unknown[]) {
  return save<Entity & { content_json: { components: unknown[] } }>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components } });
}

function checkout(auction: string) {
  return { type: "Checkout", question_id: "buy", props: { source: { auction } } };
}

function seedOffer(id: string, name: string) {
  db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, ?, 'stripe', 'test', 'active')")
    .run(id, name);
}

function mount(document: ReturnType<typeof miniDocument>) {
  const script = document.querySelectorAll("script").find(el => el.textContent.includes("window.lgRulesBuilder = api;"))!;
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env(db)));
  runInNewContext(script.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!, { document, window: {}, fetch });
  return fetch;
}

it("lists top-level and nested Checkouts from shared and variant pages, once per section and quote", async () => {
  const shared = await saveQuote("Shared & family");
  const variant = await saveQuote("Member <quote>");
  const top = await saveSection("Annual <plans>", [checkout(split)]);
  const nested = await saveSection("Monthly checkout", [{ type: "Stack", question_id: "layout", children: [checkout(split)] }]);
  const example = { type: "TextBlock", question_id: "instructions", props: { text: "Checkout example", example: checkout(split) } };
  const other = await saveSection("Other checkout", [checkout(otherSplit), example]);
  expect(other.content_json.components[1]).toMatchObject(example);
  await markNewerEngine(db); // CR-S2-8: Checkout parts are a newer-engine feature
  await save("POST", "/quotes/" + shared.public_id + "/shared-page", { sections: [{ section_id: top.id }] });
  await save("PUT", "/variants/" + variant.funnels[0]!.variants[0]!.public_id, { sections: [
    { section_id: nested.id, position: 0 }, { section_id: other.id, position: 1 },
  ] });
  const alternate = await save<{ variants: Entity[] }>("POST", "/quotes/" + variant.public_id + "/funnels", { funnel_name: "Alternate" });
  await markNewerEngine(db); // CR-S2-8: the added funnel takes the same Checkout
  await save("PUT", "/variants/" + alternate.variants[0]!.public_id, { sections: [{ section_id: nested.id, position: 0 }] });
  db.prepare("PRAGMA query_only = ON").run();
  expect(await checkoutsUsingSplit(env(db).DB, split)).toEqual([
    { section: top.public_id, section_name: "Annual <plans>", quote: shared.public_id, quote_name: shared.quote_name },
    { section: nested.public_id, section_name: "Monthly checkout", quote: variant.public_id, quote_name: variant.quote_name },
  ]);
  const doc = miniDocument(await page(db, editorPath));
  const usage = doc.querySelector('[aria-labelledby="l8-checkouts-title"]')!;
  expect(usage.querySelector("h2")?.textContent).toBe("Checkouts using this split");
  expect(usage.querySelectorAll("li").map(li => li.textContent)).toEqual([
    "Annual <plans> · Shared & family", "Monthly checkout · Member <quote>",
  ]);
  expect(usage.querySelectorAll("a").map(link => link.getAttribute("href"))).toEqual(
    [top, nested].map(section => "/admin/leadgen/sections/" + section.public_id + "/edit"));
});

it("keeps unplaced library sections visible and lists each quote when a section is reused", async () => {
  const section = await saveSection("Library checkout", [checkout(split)]);
  const usage = () => checkoutsUsingSplit(env(db).DB, split);
  expect(await usage()).toEqual([{ section: section.public_id, section_name: "Library checkout", quote: null, quote_name: null }]);
  const doc = miniDocument(await page(db, editorPath));
  expect(doc.querySelector('[aria-labelledby="l8-checkouts-title"] li')?.textContent).toBe("Library checkout · Not placed in a quote");
  const quotes = [await saveQuote("First quote"), await saveQuote("Second quote")];
  await markNewerEngine(db); // CR-S2-8 (3.1e): Checkout parts are a newer-engine feature (the shared page save is guarded)
  for (const quote of quotes) {
    await save("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: section.id }] });
  }
  expect(await usage()).toEqual(quotes.map(q => ({
    section: section.public_id, section_name: "Library checkout", quote: q.public_id, quote_name: q.quote_name,
  })));
});

it("renders proportional shares and updates them on input and Make shares equal without writing", async () => {
  const first = "lgpo_first";
  const second = "lgpo_second";
  seedOffer(first, "Plan <A>");
  seedOffer(second, "Plan B");
  await save("PUT", splitPath + "/members", { members: [{ offer: first, share: 15 }, { offer: second, share: 45 }] });
  await save("POST", splitPath + "/rules", { offer: first, action: "exclude", conditions: { groups: [{ field: "country", op: "eq", value: "CA" }] } });
  const stored = () => JSON.stringify([
    db.prepare("SELECT * FROM leadgen_dyn_auction_members ORDER BY auction_id, product_offer_id").all(),
    db.prepare("SELECT * FROM leadgen_dyn_auction_member_rules ORDER BY id").all(),
  ]);
  const before = stored();
  db.prepare("PRAGMA query_only = ON").run();
  const doc = miniDocument(await page(db, editorPath + "?inspector=1"));
  const bar = doc.getElementById("l8-share-bar")!;
  const segments = () => bar.children.map(span => [span.textContent, span.style.width ?? span.getAttribute("style")?.replace("width:", "")]);
  const siblings = bar.parentNode!.children;
  // R7-429: one line between the table and the bar says how offers are split by percentage.
  expect(siblings[siblings.indexOf(bar) - 1]?.hasAttribute("data-l8-share-help")).toBe(true);
  expect(siblings[siblings.indexOf(bar) - 2]?.querySelector("tbody")?.id).toBe("l8-members");
  expect(segments()).toEqual([["Plan <A> · 25 %", "25%"], ["Plan B · 75 %", "75%"]]);
  expect(stored()).toBe(before);
  const fetch = mount(doc);
  const inputs = doc.querySelectorAll("[data-l8-member] input");
  const total = doc.getElementById("l8-total")!;
  inputs[1]!.value = "5";
  inputs[1]!.fire("input");
  expect(segments()).toEqual([["Plan <A> · 75 %", "75%"], ["Plan B · 25 %", "25%"]]);
  expect(total.textContent).toBe("Shares add up to 20 % — visitors are split in proportion");
  doc.getElementById("l8-equal-shares")!.click();
  expect(segments()).toEqual([["Plan <A> · 50 %", "50%"], ["Plan B · 50 %", "50%"]]);
  expect(total.textContent).toBe("Shares add up to 100 %");
  for (const input of inputs) {
    input.value = "0";
    input.fire("input");
  }
  expect(segments()).toEqual([["Plan <A> · 0 %", "0%"], ["Plan B · 0 %", "0%"]]);
  expect(fetch).not.toHaveBeenCalled();
  expect(stored()).toBe(before);
});

it("renders the empty states and refreshes the bar after adding and removing an offer", async () => {
  seedOffer("lgpo_single", "Single plan");
  const doc = miniDocument(await page(db, editorPath + "?inspector=1"));
  const bar = doc.getElementById("l8-share-bar")!;
  expect(bar.children).toHaveLength(0);
  expect(doc.querySelector('[aria-labelledby="l8-checkouts-title"] p')?.textContent).toBe("No checkout uses this split.");
  mount(doc);
  doc.getElementById("l8-add")!.click();
  await vi.waitFor(() => expect(bar.children.map(span => [span.textContent, span.style.width])).toEqual([["Single plan · 100 %", "100%"]]));
  const asked = dialogs(doc);
  doc.querySelector("[data-l8-remove-member]")!.click();
  expect((await asked.answer(true))[1]).toContain("It is the last one: visitors then get no offer here.");
  await vi.waitFor(() => expect(bar.children).toHaveLength(0));
});
