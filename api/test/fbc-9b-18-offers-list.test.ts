import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const root = "/admin/leadgen";
const list = root + "/offers";
const productList = root + "/dyn/l8/offers";
type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "catalogue-test-key" };
  // D1 returns rows from SELECTs in a batch, as used by the auction editor.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const stmt = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) stmt.run = stmt.all.bind(stmt);
    return stmt;
  };
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

async function save<T = Entity>(method: string, path: string, body: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const res = await admin.request("/api" + root + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const text = await res.text();
  expect(res.status, path + " " + text).toBe(status);
  return text ? JSON.parse(text) as T : undefined as T;
}

async function get(path: string) {
  const res = await admin.request(path, {}, bindings);
  expect(res.status, path).toBe(200);
  return res.text();
}

function createQuote(quote_name: string, funnel_name: string) {
  return save<Quote>("POST", "/quotes", { quote_name, funnel_name, activity: "quote_funnel", verticals: ["finance"] });
}

function createProduct(name: string, status = "active") {
  return save<{ id: string }>("POST", "/dyn/l8/offers", {
    name, status, provider: "stripe", mode: "live", settings: DEFAULT_OFFER_SETTINGS,
    products: [{ name: "Four weeks", kind: "subscription", addon: false, interval: { count: 4, unit: "week" },
      regular_cents: 1200, provider_ref: "price_four_weeks", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
  });
}

function createLead(offer_name: string, provider = "North partner") {
  return save<Entity & { placements: Entity[] }>("POST", "/offers", {
    offer_name, provider, activity: "quote_funnel", vertical: "finance", conversion_tracking_method: "s2s_postback",
    offer_type: "cpc", placements: ["main"], calls_provider_api: true, bid_source: "response", cap_enabled: false,
  });
}

async function catalogue() {
  const quote = await createQuote("Walking club", "Returning members");
  const lead = await createLead("Business lender");
  const product = await createProduct("Club <membership>");
  const split = await save("POST", "/auctions", { quote_id: quote.id, auction_name: "Club split", auction_type: "static" });
  await save("PUT", "/dyn/l8/auctions/" + split.public_id + "/members", { members: [{ offer: product.id, share: 100 }] });
  await save("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, { auction_id: split.id });
  return { quote, lead, product, split };
}

async function screen(path = list) {
  const doc = miniDocument(await get(path));
  const table = doc.querySelector(".leadgen-offers-list")!;
  expect(table).toBeTruthy();
  const rows = table.querySelectorAll("tbody tr[data-offer-kind]");
  return { doc, table, rows, names: rows.map(row => row.querySelector("a")!.textContent) };
}

function href(node: MiniNode) {
  return node.getAttribute("href")!;
}

it("renders one list with inline metrics, opens each real editor and create flow, and only reads", async () => {
  const { quote, lead, product, split } = await catalogue();
  const paths = ["/offers", "/dyn/l8/offers", "/auctions", "/offers/" + lead.public_id + "/usage",
    "/auctions/" + split.public_id + "/usage", "/dyn/l8/offers/ready"];
  const replies = () => Promise.all(paths.map(path => get("/api" + root + path)));
  const before = await replies();
  db.prepare("PRAGMA query_only = ON").run();
  const network = vi.fn(() => { throw new Error("Unexpected external request"); });
  vi.stubGlobal("fetch", network);
  const { doc, table, rows, names } = await screen();
  expect(doc.querySelectorAll('input[type="search"]')).toHaveLength(1);
  expect(doc.querySelector("#lg-find-offer")?.getAttribute("aria-label")).toBe("Search offers");
  expect(table.querySelectorAll("th").map(n => n.textContent)).toEqual([
      "Name", "Kind", "Provider", "Mode", "Used by", "Status", "Check",
      "Impressions", "Clicks", "Redirect clicks", "CTR", "Conversions", "CVR", "Revenue", "RPC", "RPM",
    ]);
  expect(names).toEqual(["Business lender", "Club <membership>", "Club split"]);
  const [lender, membership, traffic] = rows;
  const cells = membership!.querySelectorAll("td");
  expect(cells.slice(1, 4).map(n => n.textContent)).toEqual(["Product offer", "Stripe", "Live"]);
  expect(cells[4]!.textContent).toContain("Returning members");
  expect(href(cells[4]!.querySelector("a")!)).toBe(root + "/quotes/" + quote.public_id + "/edit?variant=" + quote.funnels[0]!.variants[0]!.public_id);
  expect(cells[6]!.getAttribute("data-check")).toBe(JSON.parse(before[5]!).items[0].check);
  expect(cells[6]!.textContent).toBe("Missing · Stripe secret key");
  expect(lender!.querySelector('[data-offer-eligibility="blocked"]')!.textContent).toBe("No active payload schema");
  expect(lender!.querySelector("[data-offer-test-status]")!.textContent).toBe("Untested");
  expect(lender!.querySelectorAll("td[data-metric]").map(n => n.getAttribute("data-metric"))).toEqual([
    "offer_impressions", "clicks", "redirect_clicks", "ctr", "conversions", "cvr", "revenue", "rpc", "rpm",
  ]);
  const splitUse = JSON.parse(before[4]!).usage.kinds[0].items[0];
  const splitLink = traffic!.querySelectorAll("td")[4]!.querySelector("a")!;
  expect([splitLink.textContent, href(splitLink)]).toEqual([splitUse.name, splitUse.link]);
  expect(traffic!.querySelectorAll("td")[6]!.textContent).toBe(cells[6]!.textContent);
  expect(await replies()).toEqual(before);

  for (const [row, path, marker] of [
    [lender!, list + "/" + lead.public_id + "/edit", 'id="lg-offer-editor"'],
    [membership!, productList + "/" + product.id, 'id="l8-offer"'],
    [traffic!, root + "/dyn/l8/auctions/" + split.public_id, 'id="l8-members-form"'],
  ] as const) {
    expect(href(row.querySelector("a")!)).toBe(path);
    expect(await get(path)).toContain(marker);
  }
  for (const [label, path, marker] of [
    ["+ Product offer", productList + "/new", 'id="l8-offer"'],
    ["+ Lead offer", list + "/new", 'data-autopen-create="1"'],
    ["+ Traffic split", root + "/auction/new", 'id="lg-auction-new-form"'],
  ]) {
    const link = doc.querySelectorAll(".toolbar a").find(a => a.textContent === label)!;
    expect(href(link)).toBe(path);
    expect(await get(href(link))).toContain(marker);
  }
  expect(await get(productList)).toContain(productList + "/" + product.id);
  expect(network).not.toHaveBeenCalled();
});

it("applies the Show chips and bookmarked lead filters and finds names, providers and using funnels", async () => {
  const { product } = await catalogue();
  await createProduct("Retired membership", "archived");
  for (const slot of ["stripe_secret_key", "stripe_publishable_key", "app_internal_key"]) {
    await save("PUT", "/dyn/vault/product_offer/" + product.id + "/" + slot, { value: "fixture-key" }, 204);
  }
  const { doc } = await screen();
  const chips = doc.querySelector('[aria-label="Show"]')!.querySelectorAll("a");
  expect(chips.map(chip => chip.textContent)).toEqual(["All offers", "Product offers", "Lead offers", "Traffic splits", "Archived"]);
  const names = ["Business lender", "Club <membership>", "Club split", "Retired membership"];
  const expected = [names, [names[1], names[3]], [names[0]], [names[2]], [names[3]]];
  for (const [i, chip] of chips.entries()) expect((await screen(href(chip))).names).toEqual(expected[i]);
  expect((await screen(list + "?search=ReTuRning")).names).toEqual([names[1], names[2]]);
  expect((await screen(list + "?search=North")).names).toEqual([names[0]]);
  const byName = await screen(list + "?search=%3Cmembership%3E");
  expect(byName.names).toEqual([names[1]]);
  expect(byName.rows[0]!.querySelectorAll("td")[6]!.textContent).toBe("Ready");
  expect((await screen(href(chips[3]!))).rows[0]!.querySelectorAll("td")[6]!.textContent).toBe("Ready");
  const old = await screen(list + "?provider=North%20partner&status=active&activity=quote_funnel&vertical=finance&offer_type=cpc&dynamic=1");
  expect(old.names).toEqual([names[0]]);
  const type = old.doc.querySelectorAll('[role="group"]').find(group => group.getAttribute("aria-label") === "Offer type")!;
  expect(type.querySelector('[aria-current="true"]')!.textContent).toBe("Click (CPC)");
  expect((await screen(href(type.querySelectorAll("a").find(a => a.textContent === "Lead (CPL)")!))).rows).toHaveLength(0);
});

it("deduplicates variant, nested Plan cards and shared Checkout uses and ignores unattached parts", async () => {
  const { product, split, quote } = await catalogue();
  const direct = await createQuote("Direct purchase", "First visit");
  const shared = await createQuote("Shared plans", "Control");
  const second = await save<Funnel>("POST", "/quotes/" + shared.public_id + "/funnels", { funnel_name: "Second path" });
  const other = await createProduct("Unplaced");
  await markNewerEngine(db); // CR-S2-8: Checkout parts are a newer-engine feature
  async function section(name: string, source: { offer: string } | { auction: string }) {
    return save("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
      content_json: { components: [{ type: "Stack", question_id: "group", children: [
        { type: "Checkout", question_id: "plans", props: { source, show: { plans: true, payment: false, summary: false, guarantee: false } } },
      ] }] },
    });
  }
  const plans = await section("Pick a plan", { offer: product.id });
  const checkout = await section("Split plans", { auction: split.public_id });
  await section("Library only", { offer: other.id });
  const pages = [{ name: "Plans", slots: [{ kind: "fixed", section_id: plans.id }] }];
  await save("PUT", "/variants/" + direct.funnels[0]!.variants[0]!.public_id, { pages });
  await save("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, { pages, auction_id: split.id });
  await save("POST", "/quotes/" + shared.public_id + "/shared-page", { sections: [{ section_id: checkout.id }] });
  db.prepare("PRAGMA query_only = ON").run();
  const { rows } = await screen(list + "?show=product");
  const links = rows[0]!.querySelectorAll("td")[4]!.querySelectorAll("a");
  expect(links.map(href)).toEqual([
    [direct.public_id, direct.funnels[0]!.variants[0]!.public_id],
    [shared.public_id, shared.funnels[0]!.variants[0]!.public_id],
    [shared.public_id, second.variants[0]!.public_id],
    [quote.public_id, quote.funnels[0]!.variants[0]!.public_id],
  ].map(([q, v]) => root + "/quotes/" + q + "/edit?variant=" + v));
  expect(rows[1]!.querySelectorAll("td")[4]!.querySelector("a")).toBeNull();
  expect((await screen(list + "?search=First%20visit")).names).toEqual(["Club <membership>"]);
});

it("keeps the business-loan split's editor and usage and the lead offer's full usage report", async () => {
  const quote = await createQuote("Applications", "Returning borrowers");
  const lead = await createLead("Business lender");
  const split = await save("POST", "/auctions", { quote_id: quote.id, auction_name: "Business loans", auction_type: "dynamic" });
  await save("PUT", "/auctions/" + split.public_id + "/offers", { offers: [{ offer_placement_id: lead.placements[0]!.id }] });
  await save("POST", "/auctions/" + split.public_id + "/buckets", { name: "Everyone" });
  await save("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, { auction_id: split.id });
  db.prepare("PRAGMA query_only = ON").run();
  const { rows } = await screen(list + "?search=borrowers");
  expect(rows).toHaveLength(2);
  const offer = rows[0]!.querySelectorAll("td")[4]!;
  expect(offer.querySelector("a")!.textContent).toContain("Returning borrowers");
  expect(offer.querySelector("[data-offer-usage]")!.getAttribute("data-offer-usage")).toBe(lead.public_id);
  const report = JSON.parse(await get("/api" + list + "/" + lead.public_id + "/usage"));
  expect(report.usage.kinds.find((k: { kind: string }) => k.kind === "auctions_participating").items[0].name).toBe("Business loans");
  expect(href(rows[1]!.querySelector("a")!)).toBe(root + "/auction/" + split.public_id + "/edit");
  expect(rows[1]!.querySelectorAll("td")[2]!.textContent).toBe("Buckets");
  expect(await get(href(rows[1]!.querySelector("a")!))).toContain('id="lg-auction-editor"');
});

it("searches beyond the first API page and paginates the combined results once", async () => {
  const oldest = await createLead("Oldest lender", "First partner");
  for (let i = 0; i < 100; i++) await createLead("Lender " + i);
  await createProduct("Additional membership");
  const match = await screen(list + "?search=first%20partner");
  expect(match.names).toEqual(["Oldest lender"]);
  expect(href(match.rows[0]!.querySelector("a")!)).toContain(oldest.public_id);
  const first = await screen(list);
  expect(first.rows).toHaveLength(25);
  expect(first.doc.querySelector(".pagination-info")!.textContent).toContain("of 102");
  const next = await screen(list + href(first.doc.querySelector('a[rel="next"]')!));
  expect(next.rows).toHaveLength(25);
  expect(next.names.some(name => first.names.includes(name))).toBe(false);
});
