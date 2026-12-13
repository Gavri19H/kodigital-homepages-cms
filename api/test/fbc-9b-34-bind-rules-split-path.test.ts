import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import { collect, isUnchanged, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { funnelRuleFields } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-funnel-offer-rules";
import { splitRuleAction } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-product-offer-split";
import { controlId } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { RELOCATED_RULES_SCRIPT_WITH_VERSION } from "../src/admin/leadgen/ui-rules-builder";
import admin from "../src/admin/router";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const funnel = "scr-funnel-offer-rules";
const split = "scr-product-offer-split";
const build = "scr-build-path";
const entries = [funnel, split, build];
const typeId = controlId(funnel, "Rule", "Type");
const actionId = controlId(split, "Rules", "Rule");
const allIds = allControlsOf(spec.entries).sort();
const bound = Object.entries(spec.bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers.filter(covered => covered !== id)] : [id]).sort();

it("accounts for every catalogue ID exactly once, including widget controls and named dependencies", () => {
  expect(spec.entries).toHaveLength(12);
  expect(allIds).toHaveLength(447);
  expect(entries.map(entry => allControlsOf([entry]).length)).toEqual([29, 18, 3]);
  expect([...bound, ...spec.pending].sort()).toEqual(allIds);
  expect(Object.keys(spec.pendingReasons ?? {}).sort()).toEqual([...spec.pending].sort());
  for (const reason of Object.values(spec.pendingReasons ?? {})) expect(reason).toMatch(/^NEEDS: \S/);
});

// Use the installed validator, independently of the spec's pending list, to
// recognize the prerequisite deferred by the conductor. A future validator
// for this row activates the unqualified, all-entry release assertion.
const ruleCatalogue = CATALOGUE.find(entry => entry.id === funnel)!;
const typeControl = ruleCatalogue.controls.find(control => control.id === typeId)!;
const ruleProbe = checkConformance({
  catalogue: [{ ...ruleCatalogue, controls: [typeControl] }],
  specs: [{ lane: "9b", entries: [funnel], bindings: { [typeId]: funnelRuleFields[typeId]! }, pending: [] }],
  keys: [], widgets: inspectorWidgets(), liveSections: [],
});
const needsRuleValidator = ruleProbe.some(problem =>
  problem.check === 4 && problem.control === typeId && problem.message.includes("Unknown offer field rule_type"));

it.skipIf(needsRuleValidator)("binds all 447 controls with zero pending once check 4 accepts variant rules", () => {
  expect(spec.pending).toHaveLength(0);
  expect(bound).toEqual(allIds);
});

function unexpected(id: string): never {
  throw new Error("Untouched inspector called " + id);
}

function expectUntouched(record: unknown) {
  const before = JSON.stringify(record);
  const state = load(record, { live: true });
  const result = collect(state, spec.bindings, unexpected, unexpected);
  expect(result).toEqual({ record, changed: false, paths: [] });
  expect(isUnchanged(state, result.record)).toBe(true);
  expect(JSON.stringify(result.record)).toBe(before);
  expect(JSON.stringify(record)).toBe(before);
}

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
type Rule = { public_id: string; rule_type: string; conditions_json: unknown };
type Members = { members: { offer: string; share: number }[]; rules: { action: string }[] };

describe.skipIf(!hasSqlite)("saved variant rule and product-offer split", () => {
  let db: SqliteDb;
  let quote: Quote;
  let version: Entity;
  let auction: Entity;
  let rulesPath: string;
  let splitPath: string;
  let savedRule: Rule;

  async function request<T>(method: string, path: string, status: number, body?: unknown): Promise<T> {
    const response = await call(db, method, "/api/admin/leadgen" + path, body);
    expect(response.status, JSON.stringify(response.json)).toBe(status);
    return response.json as T;
  }

  function stored() {
    return {
      rule: db.prepare("SELECT * FROM leadgen_funnel_rules WHERE public_id = ?").get(savedRule.public_id),
      version: db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ?").get(version.id),
      auction: db.prepare("SELECT * FROM leadgen_auctions WHERE id = ?").get(auction.id),
      members: db.prepare("SELECT * FROM leadgen_dyn_auction_members WHERE auction_id = ? ORDER BY position").all(auction.id),
      memberRules: db.prepare("SELECT * FROM leadgen_dyn_auction_member_rules WHERE auction_id = ? ORDER BY id").all(auction.id),
      offers: db.prepare("SELECT * FROM leadgen_dyn_product_offers ORDER BY id").all(),
      writes: db.prepare("SELECT total_changes() AS writes").get(),
    };
  }

  beforeEach(async () => {
    db = createDb();
    quote = await request<Quote>("POST", "/quotes", 201, {
      quote_name: "Eligibility draft", activity: "quote_funnel", verticals: ["finance"],
    });
    version = quote.funnels[0]!.variants[0]!;
    auction = await request<Entity>("POST", "/auctions", 201, {
      quote_id: quote.id, auction_name: "Draft plans", auction_type: "static",
    });
    rulesPath = "/variants/" + version.public_id + "/rules";
    splitPath = "/dyn/l8/auctions/" + auction.public_id;
    savedRule = await request<Rule>("POST", rulesPath, 201, {
      rule_name: "State eligibility", rule_type: "eligibility", priority: 7, match_mode: "any",
      conditions_json: { groups: [{ field: "state", op: "eq", value: "CA" }] },
    });
    const add = db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, ?, 'stripe', 'test', 'active')");
    add.run("lgpo_first", "First plan");
    add.run("lgpo_second", "Second plan");
    await request("PUT", splitPath + "/members", 200, { members: [
      { offer: "lgpo_first", share: 12.5 }, { offer: "lgpo_second", share: 87.5 },
    ] });
    await request("POST", splitPath + "/rules", 201, {
      offer: "lgpo_second", action: "exclude", conditions: { groups: [{ field: "country", op: "eq", value: "CA" }] },
    });
  });
  afterEach(() => { vi.restoreAllMocks(); db?.close(); });

  async function openSplitInspector() {
    const members = await request<Members>("GET", splitPath + "/members", 200);
    const document = miniDocument(await page(db, "/admin/leadgen" + splitPath + "?inspector=1"));
    const host = document.getElementById("l8-auction")!;
    // miniDocument supports descendant selectors. Its parser treats > as an
    // extra ancestor, which would move a checkout's link into the Back control.
    const query = document.querySelector;
    document.querySelector = selector => {
      const child = /^(#[\w-]+) > ([a-z]+)$/i.exec(selector);
      if (!child) return query(selector);
      return query(child[1]!)?.children.find(node => node.tagName === child[2]!.toUpperCase()) ?? null;
    };
    const panel = document.createElement("div");
    panel.innerHTML = renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [split] });
    host.appendChild(panel);
    const environment = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "local-split-preview-fixture" };
    const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, environment));
    const sandbox = { document, window: { location: new URL("https://cms.invalid/admin/leadgen" + splitPath) }, fetch, URL, URLSearchParams };
    const editor = document.querySelectorAll("script").find(script => script.textContent.includes("window.lgRulesBuilder = api;"))!;
    runInNewContext(editor.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!, sandbox);
    const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", sandbox);
    client.populate(split, members, { owner: "offer" });
    return { document, panel, client, members, fetch, environment };
  }

  it("collects both persisted records without callbacks, row writes or a version bump", async () => {
    const before = stored();
    expect(before.members).toHaveLength(2);
    expect(before.memberRules).toHaveLength(1);
    db.prepare("PRAGMA query_only = ON").run();
    const { items } = await request<{ items: Rule[] }>("GET", rulesPath, 200);
    expect(items).toEqual([savedRule]);
    const members = await request<Members>("GET", splitPath + "/members", 200);
    expect(members.members.map(m => m.share)).toEqual([12.5, 87.5]);
    expect(members.rules).toMatchObject([{ action: "exclude" }]);
    for (const record of [items[0], members, members.rules[0]]) expectUntouched(record);
    expect(stored()).toEqual(before);
  });

  it("mounts the real quote, funnel and version pickers and reads the linked version's own rules", async () => {
    const back = "/admin/leadgen/quotes/" + quote.public_id + "/edit?variant=" + version.public_id;
    const query = new URLSearchParams({ inspector: "1", tab: "rules", quote: quote.public_id, version: version.public_id, back });
    const path = "/admin/leadgen/auction/" + auction.public_id + "/edit?" + query;
    const before = stored();
    db.prepare("PRAGMA query_only = ON").run();
    const html = await page(db, path);
    expect(html).toContain(RELOCATED_RULES_SCRIPT_WITH_VERSION);
    const document = miniDocument(html);
    const panel = document.createElement("div");
    panel.innerHTML = renderInspectorV2({ sectionPublicId: null, quoteId: quote.id, live: true }, { entries: [funnel] });
    document.body!.appendChild(panel);
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
    const sandbox = { document, window: { location: new URL(path, "https://cms.invalid") }, fetch, URL, URLSearchParams };
    const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", sandbox);
    client.populate(funnel, savedRule, { owner: "offer" });
    runInNewContext(RELOCATED_RULES_SCRIPT_WITH_VERSION, sandbox);
    const table = panel.querySelector("#lg-frr-table-body")!;
    await vi.waitFor(() => expect(table.children.map(row => row.getAttribute("data-rule-public-id"))).toEqual([savedRule.public_id]));
    for (const [label, selector] of [["Quote", "#lg-frr-quote"], ["Funnel", "#lg-frr-funnel"], ["Version", "#lg-frr-variant"]] as const) {
      const field = panel.querySelector(`[data-insp-control="${controlId(funnel, "Rules", label)}"]`)!;
      expect(field.querySelector(selector)?.value, label).toBeTruthy();
    }
    expect(panel.querySelector("#lg-frr-variant")!.value).toBe(version.public_id);
    expect(table.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(controlId(funnel, "Rules", "Rules"));
    expect(document.querySelectorAll(".lg-editor-head a").find(link => link.textContent === "← Back to the funnel")?.getAttribute("href")).toBe(back);
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/rules")).map(([url]) => url)).toEqual(["/api/admin/leadgen" + rulesPath]);
    expect(fetch.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
    expect(client.collect(savedRule)).toEqual({ record: savedRule, changed: false });
    expect(stored()).toEqual(before);
  });

  it("round-trips historical type values and maps each drawn rule choice to its API value", async () => {
    // Exercise the mappings staged for the two rule validators using records
    // saved by their own routes. An unlisted old type is never a selectable option.
    const fields = { ...funnelRuleFields, [actionId]: splitRuleAction };
    const preview = { ...spec, bindings: { ...spec.bindings, [typeId]: fields[typeId]! } };
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([preview]);
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: quote.id, sectionPublicId: null }, { entries: [funnel] }));
    const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {}, URL, URLSearchParams });
    for (const rule_type of ["skip_section", "show_section"]) {
      const old = { ...savedRule, rule_type };
      expect(fields[typeId]!.valueMap?.some(choice => choice.stored === rule_type)).toBe(false);
      client.populate(funnel, old, { owner: "offer" });
      const kept = document.querySelector(`[data-insp-control="${typeId}"] [data-insp-custom-kept]`)!;
      expect(kept.textContent).toBe("Custom (kept)");
      expect(kept.getAttribute("title")).toBe(rule_type);
      expect(kept.hasAttribute("disabled")).toBe(true);
      expect(client.collect(old)).toEqual({ record: old, changed: false });
      expect(collect(load(old, { live: true }), fields, unexpected, unexpected)).toEqual({ record: old, changed: false, paths: [] });
    }
    const { rules } = await request<Members>("GET", splitPath + "/members", 200);
    for (const [id, record, labels, values, path] of [
      [typeId, savedRule, ["Redirect to an offer", "Who can get offers", "Who is turned away", "Who enters the auction"],
        ["redirect_direct_offer", "eligibility", "disqualification", "auction_entry"], "rule_type"],
      [actionId, rules[0]!, ["Only for visitors who match", "Never for visitors who match"], ["include_only", "exclude"], "action"],
    ] as const) {
      const original = load(record, { live: true });
      touch(original, id);
      for (const [index, label] of labels.entries()) {
        expect(collect(original, fields, () => label, unexpected).record).toEqual({ ...record, [path]: values[index] });
      }
    }
  });

  it("keeps Make shares equal inside the real members form and writes only on Save shares", async () => {
    const checkout = await request<Entity>("POST", "/sections", 201, {
      section_name: "Monthly checkout", headline_text: "Monthly checkout", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [{ type: "Checkout", question_id: "buy", props: { source: { auction: auction.public_id } } }] },
    });
    const { document, panel, client, members, fetch } = await openSplitInspector();
    const back = panel.querySelector(`[data-insp-control="${controlId(split, "Offers and shares", "Back")}"]`)!;
    expect(back.querySelector("a")?.getAttribute("href")).toBe("/admin/leadgen/auction/" + auction.public_id + "/edit");
    const usage = panel.querySelector(`[data-insp-control="${controlId(split, "Used by", "Checkouts using this split")}"]`)!;
    expect(usage.querySelector("li a")?.getAttribute("href")).toBe("/admin/leadgen/sections/" + checkout.public_id + "/edit");

    const form = document.getElementById("l8-members-form")!;
    expect(form.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(controlId(split, "Offers and shares", "Product offers"));
    const boxes = form.querySelectorAll("[data-l8-member] input");
    expect(boxes.map(box => box.value)).toEqual(["12.5", "87.5"]);
    const before = stored();
    form.querySelector("#l8-equal-shares")!.click();
    expect(boxes.map(box => box.value)).toEqual(["50.00", "50.00"]);
    expect(form.querySelector("#l8-share-bar")!.children.map(child => child.textContent)).toEqual(["First plan · 50 %", "Second plan · 50 %"]);
    expect(client.collect(members)).toEqual({ record: members, changed: false });
    expect(fetch).not.toHaveBeenCalled();
    expect(stored()).toEqual(before);

    // miniDocument has no native constraint validation or submit default action.
    for (const box of boxes) Object.assign(box, { reportValidity: () => true });
    form.fire("submit");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual(["/api/admin/leadgen" + splitPath + "/members", "PUT", {
      members: members.members.map(member => ({ offer: member.offer, share: 50 })),
    }]);
    await vi.waitFor(() => expect(document.getElementById("l8-message")!.textContent).toBe("Saved"));
    const saved = await request<Members>("GET", splitPath + "/members", 200);
    expect(saved.members).toEqual(members.members.map(member => ({ ...member, share: 50 })));
    expect(saved.rules).toEqual(members.rules);
  });

  it("shows the same winner as the real try route for a matching rule and a weighted split", async () => {
    const before = stored();
    db.prepare("PRAGMA query_only = ON").run();
    const { panel, client, members, fetch, environment } = await openSplitInspector();
    const form = panel.querySelector("#l8-try-form")!;
    const result = form.querySelector("[data-l8-try-result]")!;
    const path = "/api/admin/leadgen" + splitPath + "/try";
    for (const country of ["CA", "US"]) {
      const visitor = { country, state: "", visitor: "same_visitor" };
      const response = await admin.request(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(visitor),
      }, environment);
      expect(response.status).toBe(200);
      const answer = await response.json() as { offer: { id: string; name: string }; arm: string; excluded: unknown[] };
      const excluded = country === "CA";
      expect(answer.arm).toBe(excluded ? "only_one" : "split");
      expect(answer.excluded).toEqual(excluded ? [{ offer: "lgpo_second", reason: "rule_exclude" }] : []);
      if (excluded) expect(answer.offer.id).toBe("lgpo_first");
      form.querySelector("#l8-country")!.value = visitor.country;
      form.querySelector("#l8-visitor")!.value = visitor.visitor;
      form.fire("submit");
      await vi.waitFor(() => expect(result.textContent).toBe(answer.offer.name + " (Stripe) · " + (excluded ? "Only eligible offer" : "Selected by share")));
      expect(client.collect(members)).toEqual({ record: members, changed: false });
    }
    // Slice P17's "Why this offer" row explains each try with the split's members and its own try for the SAME visitor
    // key (widgets/r6/p17.ts p17ExplainSplit), so every submit reads members once and posts the same try body twice.
    const calls = fetch.mock.calls.map(([url, init]) => [url, init.method, init.body ?? null] as const);
    expect(calls.filter(([url, method]) => url === path && method === "POST")).toHaveLength(4);
    expect(calls.filter(([url, method]) => url === path.replace(/\/try$/, "/members") && (method ?? "GET") === "GET")).toHaveLength(2);
    expect(calls).toHaveLength(6);
    const bodies = calls.filter(([url]) => url === path).map(([, , body]) => JSON.parse(String(body)) as { country: string; visitor: string });
    for (const country of ["CA", "US"]) {
      const same = bodies.filter(body => body.country === country);
      expect(same).toHaveLength(2);
      expect(same[0]).toEqual(same[1]);
    }
    expect(stored()).toEqual(before);
  });
});
