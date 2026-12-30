// contract scr-product-offer-split (walk-critical, WC-9b). Builds the walk checkout's product-offer split
// by hand inside the new editor: Walk Stripe 100 / Walk PayPro 0 and the two PayPro exclude rules, then
// compares the stored rows with production snapshot 3 (auction "Walk checkout", quote 16).
// Every request goes to the local test database; no payment provider is called.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { controlId } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Fields = Record<string, unknown>;
const snapshot: Record<string, Fields[]> = JSON.parse(readFileSync(new URL("./fixtures/wc-9b-walk-records.json", import.meta.url), "utf8"));
// leadgen_dyn_auction_member_rules of auction 8 ("Walk checkout") in production snapshot 3.
const walkRules = [
  { action: "exclude", conditions_json: '{"groups":[{"field":"region_known","op":"eq","value":"no"}]}',
    conditions_hash: "a56d81f9076fd1710a7b4039acf9b5fae09b1aa74d63b16210629463562274da" },
  { action: "exclude", conditions_json: '{"groups":[{"field":"country","op":"eq","value":"US"},{"field":"state","op":"in","values":["AL","AZ","CA","CO","CT","DC","FL","IA","KS","KY","NE","NV","ND","OH","OK","TX","VT","WV"]}]}',
    conditions_hash: "134699e1f0309493a6c56704960d060abca7504adb856b124732badc6a0e5d7c" },
];

const split = "scr-product-offer-split";
const rules = (label: string) => controlId(split, "Rules", label);
const shares = (label: string) => controlId(split, "Offers and shares", label);

let db: SqliteDb;
let splitPath: string;
let auctionId: number;
const offerId = (name: string) => String(snapshot.leadgen_dyn_product_offers!.find(row => row.name === name)!.public_id);

beforeEach(async () => {
  db = createDb();
  for (const table of ["leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists", "leadgen_dyn_price_list_items"]) {
    for (const row of snapshot[table]!) {
      const columns = Object.keys(row);
      db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
        .run(...columns.map(column => row[column] as never));
    }
  }
  const quote = await call(db, "POST", "/api/admin/leadgen/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["finance"] });
  expect(quote.status).toBe(201);
  const auction = await call(db, "POST", "/api/admin/leadgen/auctions", {
    quote_id: (quote.json as { id: number }).id, auction_name: "Walk checkout", auction_type: "static",
  });
  expect(auction.status).toBe(201);
  auctionId = (auction.json as { id: number }).id;
  splitPath = "/dyn/l8/auctions/" + (auction.json as { public_id: string }).public_id;
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

async function openSplit() {
  const members = (await call(db, "GET", "/api/admin/leadgen" + splitPath + "/members")).json as Fields;
  const document = miniDocument(await page(db, "/admin/leadgen" + splitPath + "?inspector=1"));
  const host = document.getElementById("l8-auction")!;
  // The small DOM treats ">" as an extra ancestor; resolve "#id > tag" by hand (as fbc-9b-34 does).
  const query = document.querySelector;
  document.querySelector = selector => {
    const child = selector.match(/^(#[\w-]+) > ([a-z]+)$/i);
    if (!child) return query(selector);
    return query(child[1]!)?.children.find(node => node.tagName === child[2]!.toUpperCase()) ?? null;
  };
  // Mount the editor panel's parsed nodes inside the split page, as the real page does.
  const panel = document.createElement("div");
  const inspector = miniDocument(renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [split] }));
  for (const node of [...inspector.root.childNodes]) panel.appendChild(node);
  host.appendChild(panel);
  const environment = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "local-split-preview-fixture" };
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, environment));
  const sandbox = { document, window: { addEventListener() {}, location: new URL("https://cms.invalid/admin/leadgen" + splitPath) }, fetch, URL, URLSearchParams };
  const editor = document.querySelectorAll("script").find(script => script.textContent.includes("window.lgRulesBuilder = api;"))!;
  runInNewContext(editor.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!, sandbox);
  const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", sandbox);
  client.populate(split, members, { owner: "offer" });
  const el = (id: string) => document.getElementById(id)!;
  for (const id of ["l8-rule-offer", "l8-product-offer"]) {
    const select = el(id);
    Object.defineProperties(select, {
      options: { get: () => select.querySelectorAll("option") },
      selectedIndex: { get: () => select.querySelectorAll("option").findIndex(o => o.value === select.value) },
    });
  }
  return { document, panel, client, members, fetch, el };
}

const choose = (input: MiniNode, value: string) => { input.value = value; input.fire("change"); };

it.skipIf(!hasSqlite)("binds Rule and Visitors who match to the split's own rule form in the editor", () => {
  const host = spec.bindings[rules("Rules")];
  expect(host).toMatchObject({ kind: "widget", owns: [], config: { selector: "#l8-rule-form" } });
  for (const id of [rules("Rule"), rules("Visitors who match")]) {
    expect(spec.pending, id).not.toContain(id);
    expect(host?.kind === "widget" ? host.covers : [], id).toContain(id);
  }
});

it.skipIf(!hasSqlite)("builds Walk Stripe 100 / Walk PayPro 0 and both PayPro exclude rules by hand; stored rows equal production", async () => {
  const ui = await openSplit();
  const form = ui.el("l8-rule-form");
  expect(form.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(rules("Rules"));
  expect(ui.el("l8-members-form").closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(shares("Product offers"));
  const chips = form.querySelectorAll('[role="group"][aria-label="Rule"] [data-l8-rule-action]');
  expect(chips.map(chip => chip.textContent)).toEqual(["Only for visitors who match", "Never for visitors who match"]);
  expect(form.querySelectorAll(".form-label").map(label => label.textContent)).toEqual(["Rule offer", "Rule", "Visitors who match"]);
  expect(ui.client.collect(ui.members)).toEqual({ record: ui.members, changed: false });

  const settle = async (message: string) => {
    await vi.waitFor(() => expect(ui.el("l8-message").textContent).toBe(message));
    await vi.waitFor(() => expect(ui.document.querySelector("[data-l8-controls]")?.disabled).toBe(false));
  };
  // The small DOM has no native constraint validation.
  const shareBoxes = () => ui.document.querySelectorAll("[data-l8-member] input").map(box => Object.assign(box, { reportValidity: () => true }));
  for (const name of ["Walk Stripe", "Walk PayPro"]) {
    shareBoxes();
    choose(ui.el("l8-product-offer"), offerId(name));
    ui.el("l8-add").click();
    await settle("Saved");
  }
  const boxes = shareBoxes();
  boxes[0]!.value = "100";
  boxes[1]!.value = "0";
  boxes[1]!.fire("input");
  ui.el("l8-members-form").fire("submit");
  await settle("Saved");

  const mount = ui.el("l8-r-cond-mount");
  const addCondition = () => mount.querySelectorAll("button").find(b => b.textContent === "+ Add condition")!.click();
  const fields = () => mount.querySelectorAll('[aria-label="Field"]');
  const conditions = () => mount.querySelectorAll('[aria-label="Condition"]');
  const never = () => chips.find(chip => chip.textContent === "Never for visitors who match")!.click();

  // Rule 1: Walk PayPro, never for visitors whose region is unknown.
  choose(ui.el("l8-rule-offer"), offerId("Walk PayPro"));
  never();
  expect(chips.map(chip => chip.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  addCondition();
  choose(fields()[0]!, "region_known");
  const answer = mount.querySelector('[aria-label="Answer"]')!;
  choose(answer, answer.querySelectorAll("option").find(o => o.textContent === "No")!.value);
  form.fire("submit");
  await settle("Rule added.");

  // Rule 2: Walk PayPro, never for US visitors in the 18 listed states.
  choose(ui.el("l8-rule-offer"), offerId("Walk PayPro"));
  never();
  addCondition();
  choose(fields()[0]!, "country");
  choose(conditions()[0]!, "eq");
  const value = mount.querySelector('[aria-label="Value"]')!;
  value.value = "US";
  value.fire("input");
  value.fire("change");
  addCondition();
  choose(fields()[1]!, "state");
  choose(conditions()[1]!, "in");
  const states = (JSON.parse(walkRules[1]!.conditions_json) as { groups: { values?: string[] }[] }).groups[1]!.values!;
  for (const state of states) {
    const entry = mount.querySelector(".lg-rb-chip-entry")!;
    entry.value = state;
    mount.querySelectorAll("button").find(b => b.textContent === "Add")!.click();
  }
  form.fire("submit");
  await settle("Rule added.");

  const posted = ui.fetch.mock.calls.filter(([url, init]) => url.endsWith("/rules") && init.method === "POST");
  expect(posted).toHaveLength(2);
  const members = db.prepare(`SELECT o.name, m.share FROM leadgen_dyn_auction_members m
    JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id WHERE m.auction_id = ? ORDER BY m.position`).all(auctionId);
  expect(members).toEqual([{ name: "Walk Stripe", share: 100 }, { name: "Walk PayPro", share: 0 }]);
  const stored = db.prepare(`SELECT o.name, r.action, r.conditions_json, r.conditions_hash FROM leadgen_dyn_auction_member_rules r
    JOIN leadgen_dyn_product_offers o ON o.id = r.product_offer_id WHERE r.auction_id = ? ORDER BY r.id`).all(auctionId);
  expect(stored).toEqual(walkRules.map(rule => ({ name: "Walk PayPro", ...rule })));
  // The forms send their own commands; the editor's record never gains a write.
  expect(ui.client.collect(ui.members)).toEqual({ record: ui.members, changed: false });
});
