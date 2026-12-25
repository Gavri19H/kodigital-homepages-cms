import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dialogs } from "./helpers/answer-dialog";
import admin from "../src/admin/router";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import type { LeadgenRuleConditions } from "../src/admin/leadgen/db-types";
import type { RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { conditionsHash } from "../src/leadgen/auction-rules";
import * as checkout from "../src/public/leadgen/dynamic/l8/resolve";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const auction = { id: "lga_walk", name: "Walk checkout" };
const pagePath = "/admin/leadgen/dyn/l8/auctions/" + auction.id;
const apiPath = "/api" + pagePath;
const stripe = { offer: "lgpo_walk_stripe", name: "Walk with Stripe", provider: "stripe", mode: "live" };
const paypro = { offer: "lgpo_walk_paypro", name: "Walk with PayPro", provider: "paypro", mode: "test" };
const spare = { offer: "lgpo_00000000000000000000000001", name: "Monthly <plan> & guide", provider: "stripe", mode: "test" };
const sameName = { ...spare, offer: "lgpo_00000000000000000000000002" };
const spareChoices = [
  [spare.offer, `${spare.name} · lgpo_…000001`],
  [sameName.offer, `${sameName.name} · lgpo_…000002`],
];
const states = "AL AZ CA CO CT DC FL IA KS KY NE NV ND OH OK TX VT WV".split(" ");
const statesRule: LeadgenRuleConditions = { groups: [
  { field: "country", op: "eq", value: "US" }, { field: "state", op: "in", values: states },
] };
const unknownRegion: LeadgenRuleConditions = { groups: [{ field: "region_known", op: "eq", value: "no" }] };
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(async () => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "l8-auction-test-fixture" };
  const db = bindings.DB;
  const quote = await db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
    .bind("lgq_walk", "Walk", "walk", "[]").run();
  const insertAuction = "INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, quote_id) VALUES (?, ?, ?, ?)";
  await db.prepare(insertAuction).bind(auction.id, auction.name, "static", quote.meta.last_row_id).run();
  await db.prepare(insertAuction).bind("lga_other", "Other auction", "static", null).run();
  for (const offer of [stripe, paypro, spare, sameName, { ...spare, offer: "lgpo_archived" }]) {
    await db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, ?, ?, ?, ?)")
      .bind(offer.offer, offer.name, offer.provider, offer.mode, offer.offer === "lgpo_archived" ? "archived" : "active").run();
  }
});
afterEach(() => sqlite.close());

async function api(method: string, path: string, body?: unknown, status = 200, base = apiPath, userAgent = "") {
  const response = await admin.request(base + path, {
    method, headers: { "Content-Type": "application/json", "User-Agent": userAgent }, body: JSON.stringify(body),
  }, bindings);
  expect(response.status, method + " " + path).toBe(status);
  if (status === 204) {
    expect(await response.text()).toBe("");
    return;
  }
  return response.json() as Promise<Record<string, unknown>>;
}

function put(members: unknown[], status = 200, base = apiPath) {
  return api("PUT", "/members", { members }, status, base);
}

async function split() {
  await put([{ offer: stripe.offer, share: 0 }, { offer: paypro.offer, share: 100 }]);
}

async function rule(offer: string, conditions: LeadgenRuleConditions, action = "exclude", base = apiPath) {
  return (await api("POST", "/rules", { offer, action, conditions }, 201, base))!;
}

async function html() {
  const response = await admin.request(pagePath + "?inspector=1", {}, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  return response.text();
}

async function mountedEditor() {
  const doc = miniDocument(await html());
  const script = doc.querySelectorAll("script").find(el => el.textContent.includes("window.lgRulesBuilder = api;"))!.textContent;
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
  runInNewContext(script.split(LG_CLIP_REVEAL_SCRIPT)[1]!, { document: doc, window: { confirm: () => true }, fetch });
  const el = (id: string) => doc.getElementById(id)!;
  // The small DOM omits these native select APIs.
  const ruleOffer = el("l8-rule-offer");
  Object.defineProperties(ruleOffer, {
    options: { get: () => ruleOffer.querySelectorAll("option") },
    selectedIndex: { get: () => ruleOffer.querySelectorAll("option").findIndex(o => o.value === ruleOffer.value) },
  });
  return { doc, fetch, el };
}

describe("product offers in an auction", () => {
  it("replaces and reorders members in a single batch, including fractional and zero shares", async () => {
    const batch = vi.spyOn(bindings.DB, "batch");
    const expected = { auction, members: [{ ...paypro, share: 42.5 }, { ...stripe, share: 0 }], rules: [], price_list_gaps: [] }; // contract C8, L10-20
    expect(await put([{ offer: paypro.offer, share: 42.5 }, { offer: stripe.offer, share: 0 }])).toEqual(expected);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(await api("GET", "/members")).toEqual(expected);
    await split();
    expect((await api("GET", "/members"))!.members).toEqual([{ ...stripe, share: 0 }, { ...paypro, share: 100 }]);
    expect(await put([])).toEqual({ auction, members: [], rules: [], price_list_gaps: [] }); // contract C8, L10-20
  });

  it("rejects invalid replacements without changing an existing share or its rules", async () => {
    await split();
    await rule(paypro.offer, unknownRegion);
    const before = await api("GET", "/members");
    for (const invalid of [
      { offer: spare.offer, share: 120 }, { offer: spare.offer, share: -1 }, { offer: spare.offer, share: "15" },
      { offer: stripe.offer, share: 1 }, { offer: "lgpo_missing", share: 20 }, { offer: "lgpo_archived", share: 20 },
    ]) {
      const response = await put([{ offer: stripe.offer, share: 65 }, invalid], 400);
      expect(response!.error).toMatch(/\.$/);
      expect(await api("GET", "/members")).toEqual(before);
    }
    // An archived existing member can be retained or removed during a later edit.
    await bindings.DB.prepare("UPDATE leadgen_dyn_product_offers SET status = ? WHERE public_id = ?").bind("archived", stripe.offer).run();
    expect((await put([{ offer: stripe.offer, share: 55 }]))!.members).toEqual([{ ...stripe, share: 55 }]);
  });

  it("removes only the departing member's rules and scopes individual rule deletion to the auction", async () => {
    await split();
    const stay = await rule(stripe.offer, statesRule, "include_only");
    const drop = await rule(paypro.offer, unknownRegion);
    const other = apiPath.replace(auction.id, "lga_other");
    await put([{ offer: paypro.offer, share: 100 }], 200, other);
    const elsewhere = await rule(paypro.offer, statesRule, "exclude", other);
    await api("DELETE", "/rules/" + elsewhere.id, undefined, 404);
    expect((await put([{ offer: stripe.offer, share: 70 }]))!.rules).toEqual([stay]);
    expect((await api("GET", "/members", undefined, 200, other))!.rules).toEqual([elsewhere]);
    await api("DELETE", "/rules/" + stay.id, undefined, 204);
    await api("DELETE", "/rules/" + drop.id, undefined, 404);
    // Re-adding the same offer must not bring its old exclusion back.
    await split();
    expect((await api("GET", "/members"))!.rules).toEqual([]);
  });

  it("accepts only member targets, the two actions, and builder conditions on the five fields", async () => {
    await split();
    const valid = { offer: paypro.offer, action: "exclude", conditions: unknownRegion };
    for (const invalid of [
      { offer: spare.offer }, { action: "allow_list" }, { conditions: null }, { conditions: { groups: {} } },
      { conditions: { groups: [{ field: "city", op: "eq", value: "LA" }] } },
      { conditions: { groups: [{ field: "state", op: "contains", value: "CA" }] } },
      { conditions: { groups: [{ field: "state", op: "is_empty" }] } },
      { conditions: { groups: [{ field: "state", op: "in", value: ["CA"] }] } },
      { conditions: { groups: [{ field: "state", op: "eq", value: "CA", or_group: 5 }] } },
    ]) {
      expect((await api("POST", "/rules", { ...valid, ...invalid }, 400))!.error).toMatch(/\.$/);
    }
    const overflow = await admin.request(apiPath + "/rules", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: `{"offer":"${paypro.offer}","action":"exclude","conditions":{"groups":[{"field":"state","op":"gte","value":1e400}]}}`,
    }, bindings);
    expect(overflow.status).toBe(400);
    expect((await api("GET", "/members"))!.rules).toEqual([]);
  });

  it.each(["in", "not_in"] as const)("m3 rejects an empty %s list on the API without adding a rule", async op => {
    await split();
    const conditions = { groups: [...unknownRegion.groups, { field: "state", op, values: [] }] };
    const response = await api("POST", "/rules", { offer: paypro.offer, action: "exclude", conditions }, 400);
    expect(response!.error).toBe("Add at least one value to each list before saving the rule.");
    expect((await api("GET", "/members"))!.rules).toEqual([]);
  });

  it.each(["in", "not_in"])("m3 keeps an empty %s list in the editor until a value is added", async op => {
    await split();
    const { el, fetch } = await mountedEditor();
    const mount = el("l8-r-cond-mount");
    mount.querySelectorAll("button").find(b => b.textContent === "+ Add condition")!.click();
    const field = mount.querySelector('[aria-label="Field"]')!;
    field.value = "state";
    field.fire("change");
    const condition = mount.querySelector('[aria-label="Condition"]')!;
    condition.value = op;
    condition.fire("change");
    const entry = mount.querySelector(".lg-rb-chip-entry")!;
    entry.value = "CA";
    el("l8-rule-form").fire("submit");
    expect(fetch).not.toHaveBeenCalled();
    expect(el("l8-message").textContent).toBe("Add at least one value to each list before saving the rule.");
    // R7-248 "The refusal stands beside the Add rule button": next after the block that ends with that button.
    const form = el("l8-rule-form");
    expect([form.children.at(-1)!.id, form.children.at(-2)!.children.at(-1)!.id]).toEqual(["l8-message", "l8-add-rule"]);
    expect(entry.value).toBe("CA");

    mount.querySelectorAll("button").find(b => b.textContent === "Add")!.click();
    el("l8-rule-form").fire("submit");
    await vi.waitFor(() => expect(el("l8-message").textContent).toBe("Rule added."));
    expect((await api("GET", "/members"))!.rules).toMatchObject([{ conditions: { groups: [{ field: "state", op, values: ["CA"] }] } }]);
  });

  it("m3 reports a list condition with missing values without submitting it", async () => {
    await split();
    const { el, fetch } = await mountedEditor();
    el("l8-r-conditions").value = JSON.stringify({ groups: [{ field: "state", op: "in" }] });
    el("l8-rule-form").fire("submit");
    expect(fetch).not.toHaveBeenCalled();
    expect(el("l8-message").textContent).toBe("Add at least one value to each list before saving the rule.");
  });

  it("m3 sizes nested value controls like the other rule inputs", async () => {
    const source = await html();
    const widths = source.match(/#l8-r-cond-mount \.lg-rb-val>\*\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(widths).toContain("width:auto");
    expect(widths).toContain("max-width:100%");
  });

  it("stores the 18 states and unknown-region rules with their hashes and explains the actual checkout choice", async () => {
    await split();
    const regionList = await rule(paypro.offer, statesRule);
    const unknown = await rule(paypro.offer, unknownRegion);
    expect(regionList.id).toMatch(/^lgmr_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(regionList.sentence).toContain('Country is "US" and State is any of "AL", "AZ", "CA"');
    expect(unknown.sentence).toBe('Matches when Region known is "No".');
    const saved = await bindings.DB.prepare(`SELECT conditions_json, conditions_hash FROM leadgen_dyn_auction_member_rules
      WHERE public_id IN (?, ?) ORDER BY id`).bind(regionList.id, unknown.id).all();
    expect(saved.results).toEqual([statesRule, unknownRegion].map(conditions => ({
      conditions_json: JSON.stringify(conditions), conditions_hash: conditionsHash(conditions),
    })));
    const noOffer = { offer: null, arm: null,
      excluded: [{ offer: paypro.offer, reason: "rule_exclude" }] };
    const payproChoice = { offer: { id: paypro.offer, name: paypro.name, provider: paypro.provider }, arm: "split", excluded: [] };
    for (const state of [...states, ""]) expect(await api("POST", "/try", { country: "us", state })).toEqual(noOffer);
    for (const [country, state] of [["JP", "13"], ["JP", "CA"], ["US", "NY"]]) {
      expect(await api("POST", "/try", { country, state, visitor: "same_visitor" })).toEqual(payproChoice);
    }
  });

  it("applies include-only rules to the preview browser's device and OS, with a fallback quote and an empty result", async () => {
    const other = apiPath.replace(auction.id, "lga_other");
    await put([{ offer: stripe.offer, share: 0 }, { offer: paypro.offer, share: 100 }], 200, other);
    await rule(stripe.offer, { groups: [{ field: "device", op: "eq", value: "mobile" }, { field: "os", op: "eq", value: "ios" }] },
      "include_only", other);
    const test = (ua: string) => api("POST", "/try", { country: "JP", state: "13" }, 200, other, ua);
    expect(await test("iPhone")).toEqual({ offer: null, arm: null,
      excluded: [{ offer: paypro.offer, reason: "rule_include_only_restriction" }] });
    expect(await test("Windows NT")).toMatchObject({ offer: { id: paypro.offer }, excluded: [] });
    await rule(stripe.offer, { groups: [] }, "exclude", other);
    expect(await test("iPhone")).toEqual({ offer: null, arm: null, excluded: [
      { offer: stripe.offer, reason: "rule_exclude" }, { offer: paypro.offer, reason: "rule_include_only_restriction" },
    ] });
    await api("POST", "/try", { visitor: "bad" }, 400, other);
    delete bindings.LEADGEN_CONFIG_SIGNING_KEY;
    await api("POST", "/try", {}, 503, other);
  });

  it("cannot report a visitor's winner beside exclusions from a conflicting edit", async () => {
    await split();
    const resolve = checkout.resolveCheckoutOffer;
    const spy = vi.spyOn(checkout, "resolveCheckoutOffer").mockImplementationOnce(async (...args) => {
      await rule(paypro.offer, unknownRegion);
      return resolve(...args);
    });
    try {
      expect((await api("POST", "/try", {}, 409))!.error).toContain("auction changed");
      expect(await api("POST", "/try", {})).toEqual({ offer: null, arm: null,
        excluded: [{ offer: paypro.offer, reason: "rule_exclude" }] });
    } finally {
      spy.mockRestore();
    }
  });

  it("serves the named controls, scoped offer pickers, five builder fields, rule sentences and ES5 scripts", async () => {
    await put([{ offer: paypro.offer, share: 21.5 }, { offer: stripe.offer, share: 0 }]);
    await rule(paypro.offer, unknownRegion);
    const source = await html();
    const doc = miniDocument(source);
    expect(doc.querySelector("#l8-auction h1")?.textContent).toBe(auction.name + " · Product offers");
    expect(doc.querySelector('#l8-auction a')?.getAttribute("href")).toBe("/admin/leadgen/auction/" + auction.id + "/edit");
    const rows = doc.querySelectorAll("[data-l8-member]");
    expect(rows.map(row => row.getAttribute("data-l8-member"))).toEqual([paypro.offer, stripe.offer]);
    expect(rows[0]!.querySelector("a")?.getAttribute("href")).toBe("/admin/leadgen/dyn/l8/offers/" + paypro.offer);
    expect(rows[0]!.querySelector("[data-l8-provider]")?.textContent).toBe("PayPro");
    expect(rows[0]!.querySelector("[data-l8-mode]")?.textContent).toBe("Test");
    expect(rows.map(row => row.querySelector("input")?.getAttribute("aria-label"))).toEqual(["Share %", "Share %"]);
    expect(rows.map(row => row.querySelector("input")?.value)).toEqual(["21.5", "0"]);
    expect(doc.getElementById("l8-total")?.textContent).toBe("Shares add up to 21.5 % — visitors are split in proportion");
    // contract scr-product-offer-split (Rules › Rule is drawn as chips), WC-9b.
    expect(doc.querySelectorAll("#l8-auction select").map(s => s.getAttribute("aria-label"))).toEqual(["Product offer", "Rule offer"]);
    expect(doc.querySelectorAll("#l8-product-offer option").map(o => [o.value, o.textContent])).toEqual(spareChoices);
    expect(doc.querySelectorAll("#l8-rule-offer option").map(o => o.value)).toEqual([paypro.offer, stripe.offer]);
    expect(doc.querySelectorAll('[role="group"][aria-label="Rule"] [data-l8-rule-action]').map(b =>
      [b.getAttribute("data-l8-rule-action"), b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["include_only", "Only for visitors who match", "true"], ["exclude", "Never for visitors who match", "false"],
    ]);
    expect(doc.querySelector('[data-l8-rule]')?.textContent).toContain(paypro.name + ' · Never for visitors who match. Matches when Region known is "No".');
    for (const label of ["Add", "Remove", "Save shares", "Add rule", "Remove rule", "Try"]) {
      expect(doc.querySelectorAll("#l8-auction button").map(b => b.textContent)).toContain(label);
    }
    expect(doc.querySelector("#l8-try-form h2")?.textContent).toBe("Try a visitor");
    expect(doc.querySelectorAll("#l8-try-form label").map(l => l.textContent)).toEqual(["Country", "State or region", "Visitor key"]);
    expect(doc.querySelector("[data-l8-try-result]")).toBeTruthy();
    const fields = JSON.parse(doc.querySelector('script[type="application/json"]#l8-r-cond-fields')!.textContent) as RuleBuilderField[];
    expect(fields.map(f => f.internal_field).sort()).toEqual(["country", "device", "os", "region_known", "state"]);
    expect(fields.every(f => f.group === "visitor")).toBe(true);
    expect(fields.find(f => f.internal_field === "region_known")!.stored_choices).toEqual([{ stored: "yes", label: "Yes" }, { stored: "no", label: "No" }]);
    const scripts = doc.querySelectorAll("script").filter(s => !s.hasAttribute("src") && s.getAttribute("type") !== "application/json");
    const editor = scripts.find(s => s.textContent.includes("window.lgRulesBuilder = api;"))!;
    expect(/[^\x00-\x7f]/.test(editor.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!)).toBe(false);
    for (const script of scripts) {
      expect(script.textContent).not.toMatch(/=>|\b(?:let|const|async|await)\b|`/);
      execFileSync(process.execPath, ["--check", "-"], { input: script.textContent, stdio: "pipe" });
    }
  });

  it("submits the mounted editor's shares, conditions and visitor, then removes the rule and member", async () => {
    const { doc, el, fetch } = await mountedEditor();
    const select = (input: MiniNode, value: string) => { input.value = value; input.fire("change"); };
    const run = async (action: () => void) => {
      const count = fetch.mock.calls.length;
      action();
      expect(fetch.mock.calls).toHaveLength(count + 1);
      await vi.waitFor(() => expect(doc.querySelector("[data-l8-controls]")?.disabled).toBe(false));
    };
    function shareInputs() {
      return doc.querySelectorAll("[data-l8-member] input").map(input => Object.assign(input, { reportValidity: () => true }));
    }
    for (const m of [stripe, paypro]) {
      shareInputs();
      select(el("l8-product-offer"), m.offer);
      await run(() => el("l8-add").click());
      expect(el("l8-message").textContent).toBe("Saved");
    }
    const [first, second] = shareInputs();
    first!.value = "0";
    second!.value = "100";
    second!.fire("input");
    expect(el("l8-total").textContent).toBe("Shares add up to 100 %");
    await run(() => el("l8-members-form").fire("submit"));
    expect((await api("GET", "/members"))!.members).toEqual([{ ...stripe, share: 0 }, { ...paypro, share: 100 }]);
    select(el("l8-rule-offer"), paypro.offer);
    doc.querySelectorAll("[data-l8-rule-action]").find(b => b.textContent === "Never for visitors who match")!.click();
    expect(el("l8-rule-action").value).toBe("exclude");
    const mount = el("l8-r-cond-mount");
    mount.querySelectorAll("button").find(b => b.textContent === "+ Add condition")!.click();
    select(mount.querySelector('[aria-label="Field"]')!, "region_known");
    const answer = mount.querySelector('[aria-label="Answer"]')!;
    select(answer, answer.querySelectorAll("option").find(o => o.textContent === "No")!.value);
    expect(JSON.parse(el("l8-r-conditions").value)).toEqual(unknownRegion);
    expect(el("l8-no-rules").hidden).toBe(false);
    await run(() => el("l8-rule-form").fire("submit"));
    expect(doc.querySelector("[data-l8-rule]")?.textContent).toContain('Region known is "No"');
    expect(el("l8-no-rules").hidden).toBe(true);
    shareInputs();
    await run(() => el("l8-members-form").fire("submit"));
    expect(el("l8-no-rules").hidden).toBe(true);
    el("l8-country").value = "US";
    await run(() => el("l8-try-form").fire("submit"));
    expect(doc.querySelector("[data-l8-try-result]")?.textContent).toBe("No offer for this visitor");
    await run(() => doc.querySelector("[data-l8-remove-rule]")!.click());
    expect(doc.querySelectorAll("[data-l8-rule]")).toHaveLength(0);
    expect(el("l8-no-rules").hidden).toBe(false);
    shareInputs();
    const asked = dialogs(doc);
    const before = fetch.mock.calls.length;
    doc.querySelector("[data-l8-remove-member]")!.click();
    expect(await asked.answer(false)).toEqual([`Remove “${stripe.name}” from this split?`, expect.stringContaining("The other shares are saved as they are on this page.")]);
    expect(fetch.mock.calls).toHaveLength(before);
    doc.querySelector("[data-l8-remove-member]")!.click();
    doc.querySelector("[data-l8-remove-member]")!.click();
    await asked.answer(true);
    await asked.answer(true);
    await vi.waitFor(() => expect(doc.querySelectorAll("[data-l8-member]")).toHaveLength(1));
    expect(fetch.mock.calls).toHaveLength(before + 1);
    expect(doc.querySelectorAll("[data-l8-member]").map(row => row.getAttribute("data-l8-member"))).toEqual([paypro.offer]);
    expect(el("l8-product-offer").querySelectorAll("option").map(o => [o.value, o.textContent])).toEqual([
      ...spareChoices, [stripe.offer, `${stripe.name} · lgpo_…stripe`],
    ]);
    expect((await api("GET", "/members"))!.rules).toEqual([]);
  });

  it("returns 404 for an unknown auction on the page and every JSON route", async () => {
    const missing = pagePath.replace(auction.id, "lga_missing");
    const response = await admin.request(missing, {}, bindings);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Auction not found.");
    for (const [method, path] of [["GET", "/members"], ["PUT", "/members"], ["POST", "/rules"], ["DELETE", "/rules/lgmr_other"], ["POST", "/try"]] as const) {
      expect((await api(method, path, undefined, 404, "/api" + missing))!.error).toBe("This auction doesn't exist.");
    }
  });
});
