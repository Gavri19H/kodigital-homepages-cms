import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenSectionAnswerMapApi } from "../src/admin/leadgen/db-types";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { mintPublicId } from "../src/leadgen/ids";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
type Usage = { live_funnels: number; usage: { variants: { quote_public_id: string; variant_public_id: string | null }[] } };
type Field = "value" | "analytics_id" | "question_key" | "internal_field";
type Feed = { kind: "offer-map" | "routing-rule" | "bucket"; name: string; href: string };
type Lock = {
  isLocked(qid: string, field: Field, value?: string): boolean;
  feeds(qid: string, field: Field, value?: string): Promise<Feed[]>;
  unlock(qid: string, field: Field, value?: string): Promise<boolean>;
};
type Section = Entity & {
  content_json: { components: ReturnType<typeof question>[] };
  answer_maps: LeadgenSectionAnswerMapApi[];
};
type Client = {
  lock: Lock;
  select(record: ReturnType<typeof question>): void;
  populate(entryId: string, record: ReturnType<typeof question>, target: { row: number }): void;
  collect(record: ReturnType<typeof question>): { record: unknown; changed: boolean };
};

const prefix = "/api/admin/leadgen/";
const entry = catalogue.CATALOGUE.find(e => e.id === "part-choice")!;
const report = entry.id + "/action/name-in-reports";
const rowValue = "test/answer-row/value";
const qid = "q_plan";
const other = "q_region";
let db: SqliteDb;
let bindings: ReturnType<typeof env>;
let fixture: Awaited<ReturnType<typeof savedSection>>;
let placements: Awaited<ReturnType<typeof savedUsageCases>>;
const editorRequests: { path: string; method: string }[] = [];

function question(question_id: string, internal_field: string) {
  return { type: "ButtonAnswerGroup", question_id, internal_field, question_key: internal_field + "_reports",
    answer_type: "enum", choices: [
      { label: "Family", value: "family", analytics_id: "family_clicked" },
      { label: "Solo", value: "solo", analytics_id: "solo_clicked" },
      { label: "Unmapped", value: "constructor", analytics_id: "other_clicked" },
      { label: "Solo plus", value: "solo", analytics_id: "solo_plus_clicked" },
    ] };
}

async function request<T>(method: string, path: string, body?: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const response = await admin.request(prefix + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const json = await response.json();
  expect(response.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
  return json as T;
}

async function savedSection() {
  const offer = await request<Entity>("POST", "offers", {
    offer_name: "Policy", activity: "quote_funnel", vertical: "finance", placements: ["default"],
    offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
    bid_source: "static", cap_enabled: false,
  });
  const paths = ["family_code", "solo_code", "region_code"];
  await request("POST", `offers/${offer.id}/payload-schemas`, { schema_json: {
    version: 1, root: { type: "object", children: paths.map(name => ({
      name, path: "data." + name, type: "string", source: "answer", internal_field: name === "region_code" ? "region" : "plan",
    })) },
  } });
  const sectionBody = {
    headline_text: "Choose a plan", activity: "quote_funnel", vertical: "finance",
    content_json: { components: [question(qid, "plan"), { ...question(other, "region"), question_key: undefined }] },
  };
  const placed = await request<Section>("POST", "sections", { ...sectionBody, section_name: "Policies" });
  const draft = await request<Section>("POST", "sections", { ...sectionBody, section_name: "Draft" });
  const maps = paths.map(name => ({
    question_id: name === "region_code" ? other : qid, offer_id: offer.id, offer_payload_field_path: "data." + name,
    provider_expected_type: "string", output_value_map: name === "solo_code" ? { solo: "S" } : { family: "F" },
  }));
  await request("PATCH", `sections/${placed.id}`, { selected_offers: [offer.id], answer_maps: maps });

  const quote = await request<Entity & { funnels: { variants: Entity[] }[] }>("POST", "quotes", {
    quote_name: "Insurance", activity: "quote_funnel", verticals: ["finance"],
  });
  const auction = await request<Entity>("POST", "auctions", { quote_id: quote.id, auction_name: "Policy split", auction_type: "dynamic" });
  const variant = quote.funnels[0]!.variants[0]!;
  await request("PUT", `variants/${variant.id}`, { auction_id: auction.id, sections: [{ section_id: placed.id }] });
  // A section target in /usage is not evidence that a rule reads its answers.
  await request("POST", `variants/${variant.id}/rules`, { rule_type: "eligibility", target_section_id: placed.id });
  for (const [name, field, values] of [
    ["Family routing", "plan", ["family", "group"]], ["Solo routing", "plan", ["solo"]],
    ["Other question", "region", ["family"]], ["Analytics spelling", "plan", ["family_clicked"]],
  ] as const) {
    await request("POST", `quotes/${quote.id}/routing-rules`, {
      rule_name: name, feed_name: "insurance", conditions_json: { groups: [{ field, op: "in", values }] },
    });
  }
  for (const [name, field, value] of [["Family bucket", "plan", "family"], ["Region bucket", "region", "family"]]) {
    await request("POST", `auctions/${auction.id}/buckets`, {
      name, conditions_json: { groups: [{ field, op: "eq", value }] },
    });
  }
  addSite(db, "plans", "Plans", "finance");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('plans', ?, 1)").run(quote.id);
  return { placed, draft, quote, auction };
}

async function savedUsageCases() {
  function createQuote(quote_name: string) {
    return request<Quote>("POST", "quotes", { quote_name, activity: "quote_funnel", verticals: ["finance"] });
  }
  function section(section_name: string, field: string, display_mode: "screen" | "popup" = "screen") {
    return request<Section>("POST", "sections", {
      section_name, headline_text: section_name, activity: "quote_funnel", vertical: "finance", status: "active",
      display_mode, content_json: { components: [question(qid, field)] },
    });
  }
  const sharedOwner = await createQuote("Legacy shared-page owner");
  const popupOwner = await createQuote("Pop-up variants");
  const shared = await section("Legacy shared question", "plan");
  const popup = await section("Plan pop-up", "coverage", "popup");
  const entryScreen = await section("Introduction", "introduction");
  const funnel = popupOwner.funnels[0]!;
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: this funnel places a pop-up section and pop-up rules, newer-engine features
  const control = funnel.variants[0]!;
  await request("PUT", `quotes/${popupOwner.id}/shared-page`, { sections: [{ section_id: entryScreen.id }] });
  const experiment = await request<Entity>("POST", `funnels/${funnel.id}/experiments`, {});
  await request("POST", `experiments/${experiment.id}/start`, {}, 200);
  const sibling = await request<Entity>("POST", `variants/${control.id}/fork`, {});
  await request("PUT", `variants/${control.id}`, { sections: [{ section_id: popup.id }] });
  await request("PUT", "dyn/l7/settings?quote=" + popupOwner.public_id, { rules: [{
    id: "coverage", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true,
  }] });
  for (const [variant, name] of [[control, "Control eligibility"], [sibling, "Sibling eligibility"]] as const) {
    await request("POST", `variants/${variant.id}/rules`, {
      rule_type: "eligibility", rule_name: name, conditions_json: { groups: [{ field: "coverage", op: "eq", value: "family" }] },
    });
  }
  // Before shared slots, a placement could name a different variant than the page's serving quote.
  const page = db.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position) VALUES (?, ?, 0)")
    .run(mintPublicId("funnel_page"), sharedOwner.id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, page_id, section_id, position) VALUES (?, ?, ?, 1)")
    .run(control.id, page.lastInsertRowid, shared.id);
  const familyRule = await request<Entity>("POST", `quotes/${sharedOwner.id}/routing-rules`, {
    rule_name: "Family routing", feed_name: "family", conditions_json: { groups: [{ field: "plan", op: "eq", value: "family" }] },
  });
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES ('plans', ?, 'legacy', 1), ('plans', ?, 'popup', 1)")
    .run(sharedOwner.id, popupOwner.id);
  return { sharedOwner, shared, familyRule, popupOwner, popup, control, sibling };
}

async function editor({ section = fixture.placed, quoteId = fixture.quote.id, missingUsage = false }: {
  section?: Entity; quoteId?: number | null; missingUsage?: boolean;
} = {}) {
  const path = `sections/${section.public_id}`;
  const data = await request<Section>("GET", path);
  const { live_funnels } = await request<{ live_funnels: number }>("GET", path + "/usage");
  const live = live_funnels > 0;
  const document = miniDocument("<html><body>" + renderInspectorV2({ sectionPublicId: section.public_id, quoteId, live }) + "</body></html>");
  const fetch = (url: string, init: RequestInit = {}) => {
    editorRequests.push({ path: url, method: init.method ?? "GET" });
    const actual = missingUsage && url === prefix + path + "/usage" ? prefix + "sections/999999/usage" : url;
    return admin.request(actual, init, bindings);
  };
  const location = new URL("https://cms.example/admin/leadgen/" + path + "/edit");
  const window = { addEventListener() {}, location, fetch, innerWidth: 1280, innerHeight: 900 } as {
    addEventListener(): void;
    location: URL; fetch: typeof fetch; innerWidth: number; innerHeight: number; __LG_INSPECTOR__: Client;
  };
  const node = data.content_json.components[0]!;
  new Script(inspectorClientScript()).runInNewContext({ window, location, document, fetch, URL, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: {
    state: () => ({ public_id: section.public_id, content: data.content_json, answer_maps: data.answer_maps }),
    selected: () => node, on: vi.fn(),
  } });
  client.select(node);
  const dialog = async () => {
    await vi.waitFor(() => expect(document.querySelector("dialog[open]")).not.toBeNull());
    return document.querySelector("dialog[open]")!;
  };
  return { lock: client.lock, client, node, data, live, document, dialog };
}

function button(panel: MiniNode, name: string) {
  const found = panel.querySelectorAll("button").find(el => el.textContent === name);
  expect(found, name).toBeDefined();
  return found!;
}

function expectFeeds(actual: Feed[], expected: Array<[Feed["kind"], string]>) {
  expect(actual).toHaveLength(expected.length);
  for (const [kind, name] of expected) {
    expect(actual).toContainEqual({ kind, name: expect.stringContaining(name), href: expect.stringMatching(/^\/admin\/leadgen\//) });
  }
}

describe.skipIf(!hasSqlite)("L1-22 live answer locks", () => {
  beforeAll(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
    bindings = env(db);
    // D1's batched SELECT returns rows to the bucket editor (same adapter as L9b-08).
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    bindings.DB.prepare = sql => {
      const statement = prepare(sql);
      if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all.bind(statement);
      return statement;
    };
    fixture = await savedSection();
    placements = await savedUsageCases();
    db.prepare("PRAGMA query_only = ON").run();
    // Exercise the real row binder and lock widget before the lane-3 answers table calls the same API.
    vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue([{ ...entry, controls: [...entry.controls, {
      id: rowValue, t: "text", label: "Saved value", tab: "Content", groupPath: [], isNew: false,
    }] }]);
    vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: entry.id }]);
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry.id], pending: [], bindings: {
      [report]: { kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
        lock: { fields: ["question_key"], when: "live" } },
      [rowValue]: { kind: "scalar", owner: "part", path: "choices.$row.value", key: "existing:choices.value",
        lock: { fields: ["value"], when: "live" } },
    } }]);
  });
  afterEach(() => {
    expect(editorRequests.splice(0).filter(r => r.method !== "GET")).toEqual([]);
  });
  afterAll(() => { db.close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("reads only the saved mappings, rule comparisons and buckets for the requested question and answer", async () => {
    const { lock, live } = await editor();
    expect(live).toBe(true);
    const family = await lock.feeds(qid, "value", "family");
    expectFeeds(family, [["offer-map", "data.family_code"], ["routing-rule", "Family routing"], ["bucket", "Family bucket"]]);
    const ruleLink = family.find(row => row.kind === "routing-rule")!.href;
    expect([fixture.quote.id, fixture.quote.public_id].some(id => ruleLink.includes("/quotes/" + id + "/edit"))).toBe(true);
    expect(family.find(row => row.kind === "bucket")!.href).toBe(`/admin/leadgen/auction/${fixture.auction.public_id}/edit?tab=rules`);
    expectFeeds(await lock.feeds(qid, "value", "solo"), [["offer-map", "data.solo_code"], ["routing-rule", "Solo routing"]]);
    expectFeeds(await lock.feeds(other, "value", "family"), [
      ["offer-map", "data.region_code"], ["routing-rule", "Other question"], ["bucket", "Region bucket"],
    ]);
    expect(await lock.feeds(qid, "value", "constructor")).toEqual([]);
    expect(await lock.feeds(qid, "analytics_id", "family_clicked")).toEqual([]);
    expectFeeds(await lock.feeds(qid, "question_key"), [["offer-map", "data.family_code"], ["offer-map", "data.solo_code"]]);
    expectFeeds(await lock.feeds(qid, "internal_field"), [
      ["offer-map", "data.family_code"], ["offer-map", "data.solo_code"], ["routing-rule", "Family routing"],
      ["routing-rule", "Solo routing"], ["routing-rule", "Analytics spelling"], ["bucket", "Family bucket"],
    ]);
    const sectionUrl = prefix + "sections/" + fixture.placed.public_id;
    expect(editorRequests.map(r => r.path)).toEqual(expect.arrayContaining([sectionUrl, sectionUrl + "/usage"]));
  });

  it("lists the offer map saved under the question ID when a legacy question has no explicit key", async () => {
    const { lock, data } = await editor();
    const legacy = data.content_json.components.find(node => node.question_id === other)!;
    expect(legacy).not.toHaveProperty("question_key");
    expect(data.answer_maps.find(map => map.question_id === other)?.question_key).toBe(other);
    expectFeeds(await lock.feeds(other, "question_key"), [["offer-map", "data.region_code"]]);
  });

  it("reports Family routing for the quote that serves a slotless shared page", async () => {
    const { sharedOwner, shared, familyRule } = placements;
    const variant = sharedOwner.funnels[0]!.variants[0]!;
    const served = await resolveActivatedFunnelByVariant(bindings, "plans", variant.public_id, { includeRoutingRules: true });
    expect(served?.sections.map(row => row.section.public_id)).toEqual([shared.public_id]);
    expect(served?.routing_rules).toContainEqual(expect.objectContaining({
      public_id: familyRule.public_id, conditions: { groups: [{ field: "plan", op: "eq", value: "family" }] },
    }));
    const { usage, live_funnels } = await request<Usage>("GET", `sections/${shared.public_id}/usage`);
    expect(live_funnels).toBeGreaterThan(0);
    expect.soft(usage.variants).toContainEqual(expect.objectContaining({
      quote_public_id: sharedOwner.public_id, variant_public_id: null, position: 1,
    }));
    const { lock } = await editor({ section: shared, quoteId: null });
    expect(await lock.feeds(qid, "value", "family")).toEqual([{
      kind: "routing-rule", name: "Family routing", href: `/admin/leadgen/quotes/${sharedOwner.public_id}/edit`,
    }]);
    expect(await lock.feeds(qid, "value", "solo")).toEqual([]);
  });

  it("reports sibling variant rules for a quote-wide pop-up also placed in one variant", async () => {
    const { popupOwner, popup, control, sibling } = placements;
    const placed = await resolveActivatedFunnelByVariant(bindings, "plans", control.public_id);
    const detached = await resolveActivatedFunnelByVariant(bindings, "plans", sibling.public_id);
    expect(placed?.sections.map(row => row.section.public_id)).toContain(popup.public_id);
    expect(detached?.sections.map(row => row.section.public_id)).not.toContain(popup.public_id);
    expect(detached?.popups?.map(row => row.section.public_id)).toEqual([popup.public_id]);
    const { usage, live_funnels } = await request<Usage>("GET", `sections/${popup.public_id}/usage`);
    expect(live_funnels).toBe(1);
    expect.soft(usage.variants.map(row => [row.quote_public_id, row.variant_public_id])).toEqual([
      [popupOwner.public_id, null], [popupOwner.public_id, control.public_id],
    ]);
    const { lock } = await editor({ section: popup, quoteId: null });
    const feeds = await lock.feeds(qid, "value", "family");
    expect(feeds).toHaveLength(2);
    for (const [variant, name] of [[control, "Control eligibility"], [sibling, "Sibling eligibility"]] as const) {
      expect(feeds).toContainEqual({
        kind: "routing-rule", name, href: `/admin/leadgen/quotes/${popupOwner.public_id}/edit?variant=${variant.public_id}`,
      });
    }
    expect(await lock.feeds(qid, "value", "solo")).toEqual([]);
  });

  it("keeps every field locked pending the choice and unlocks only that value for this session", async () => {
    const { lock, dialog, data, client, node } = await editor();
    const before = JSON.stringify(data);
    for (const [field, value] of [["value", "family"], ["analytics_id", "family_clicked"], ["question_key"], ["internal_field"]] as const) {
      expect(lock.isLocked(qid, field, value)).toBe(true);
    }
    let settled = false;
    const cancelled = lock.unlock(qid, "value", "family").then(result => { settled = true; return result; });
    const first = await dialog();
    for (const text of ["Family routing", "Family bucket", "data.family_code"]) expect(first.textContent).toContain(text);
    for (const text of ["Solo routing", "Region bucket", "data.region_code"]) expect(first.textContent).not.toContain(text);
    expect(lock.isLocked(qid, "value", "family")).toBe(true);
    expect(settled).toBe(false);
    button(first, "Keep locked").click();
    await expect(cancelled).resolves.toBe(false);
    expect(lock.isLocked(qid, "value", "family")).toBe(true);

    const confirmed = lock.unlock(qid, "value", "family");
    button(await dialog(), "Unlock").click();
    await expect(confirmed).resolves.toBe(true);
    expect(lock.isLocked(qid, "value", "family")).toBe(false);
    expect(lock.isLocked(qid, "value", "solo")).toBe(true);
    expect(lock.isLocked(other, "value", "family")).toBe(true);
    expect(lock.isLocked(qid, "analytics_id", "family_clicked")).toBe(true);
    expect(lock.isLocked(qid, "question_key")).toBe(true);
    expect(lock.isLocked(qid, "internal_field")).toBe(true);
    expect(JSON.stringify(data)).toBe(before);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
    expect((await editor()).lock.isLocked(qid, "value", "family")).toBe(true);
  });

  it("keeps grants with the approved row through a value edit and never grants them to a replacement or future row", async () => {
    const { client, node, lock, dialog, document } = await editor();
    client.populate(entry.id, node, { row: 0 });
    const original = node.choices[0]!;
    const formerValue = original.value;
    async function approve(field: Field, value: string) {
      const pending = lock.unlock(qid, field, value);
      button(await dialog(), "Unlock").click();
      await expect(pending).resolves.toBe(true);
    }
    await approve("analytics_id", original.analytics_id);
    expect(lock.isLocked(qid, "value", formerValue)).toBe(true);
    await approve("value", formerValue);
    const input = document.querySelector(`[data-insp-control="${rowValue}"] input`)!;
    expect(input.disabled).toBe(false);
    input.value = "renamed_family";
    input.fire("input");
    client.populate(entry.id, node, { row: 1 }); // Flush the real binder's edit on the outgoing row.
    expect(original.value).toBe("renamed_family");
    expect(lock.isLocked(qid, "analytics_id", original.analytics_id)).toBe(false);

    const replacement = { label: "Replacement", value: formerValue, analytics_id: "replacement_clicked" };
    node.choices.unshift(replacement);
    client.populate(entry.id, node, { row: 0 });
    expect(lock.isLocked(qid, "value", replacement.value)).toBe(true);
    expect(lock.isLocked(qid, "analytics_id", replacement.analytics_id)).toBe(true);
    expect(lock.isLocked(qid, "value", original.value)).toBe(false);
    expect(lock.isLocked(qid, "analytics_id", original.analytics_id)).toBe(false);

    await expect(lock.unlock(qid, "value", "future")).resolves.toBe(false);
    expect(document.querySelector("dialog[open]")).toBeNull();
    node.choices.push({ label: "Future", value: "future", analytics_id: "future_clicked" });
    client.populate(entry.id, node, { row: node.choices.length - 1 });
    expect(lock.isLocked(qid, "value", "future")).toBe(true);
    expect(document.querySelector(`[data-insp-control="${rowValue}"] input`)!.disabled).toBe(true);
  });

  it("honours the scalar binder's per-path permission and preserves the saved key until the operator edits", async () => {
    const { client, node, lock, dialog, document } = await editor();
    const field = document.querySelector(`[data-insp-control="${report}"]`)!;
    const input = field.querySelector("input")!;
    expect(field.querySelectorAll('[data-insp-lock-sign][role="img"][aria-label="Locked"] svg[stroke="currentColor"]')).toHaveLength(1);
    expect(input.disabled).toBe(true);
    expect(input.value).toBe(node.question_key);
    button(field, "Unlock…").click();
    const reportDialog = await dialog();
    expect(reportDialog.textContent).toContain("data.family_code");
    expect(reportDialog.textContent).not.toContain("data.region_code");
    button(reportDialog, "Unlock").click();
    await vi.waitFor(() => expect(input.disabled).toBe(false));
    expect(lock.isLocked(qid, "question_key")).toBe(false);
    expect(lock.isLocked(qid, "internal_field")).toBe(true);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
    input.value = "operator_chosen_key";
    input.fire("input");
    expect(client.collect(node)).toEqual({ changed: true, record: { ...node, question_key: "operator_chosen_key" } });
  });

  it("shows a read-only saved value on the selected row and authorizes just that row's scalar edit", async () => {
    const { client, node, lock, dialog, document } = await editor();
    client.populate(entry.id, node, { row: 1 });
    const field = document.querySelector(`[data-insp-control="${rowValue}"]`)!;
    const input = field.querySelector("input")!;
    expect(input.value).toBe("solo");
    expect(input.disabled).toBe(true);
    expect(field.querySelectorAll('[data-insp-lock-sign][role="img"][aria-label="Locked"] svg[stroke="currentColor"]')).toHaveLength(1);
    button(field, "Unlock…").click();
    const panel = await dialog();
    expect(panel.textContent).toContain("data.solo_code");
    expect(panel.textContent).toContain("Solo routing");
    expect(panel.textContent).not.toContain("Family routing");
    button(panel, "Unlock").click();
    await vi.waitFor(() => expect(input.disabled).toBe(false));
    expect(lock.isLocked(qid, "value", "solo")).toBe(false);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
    client.populate(entry.id, node, { row: 3 });
    expect(field.querySelector("input")!.value).toBe("solo");
    expect(field.querySelector("input")!.disabled).toBe(true);
    client.populate(entry.id, node, { row: 1 });
    const approved = field.querySelector("input")!;
    expect(approved.disabled).toBe(false);
    approved.value = "new_solo";
    approved.fire("input");
    expect(client.collect(node)).toEqual({
      changed: true, record: { ...node, choices: node.choices.map((choice, i) => i === 1 ? { ...choice, value: "new_solo" } : choice) },
    });
    client.populate(entry.id, node, { row: 0 });
    expect(field.querySelector("input")!.value).toBe("family");
    expect(field.querySelector("input")!.disabled).toBe(true);
  });

  it("keeps maps and rules available without a selected quote and explains the bucket scope", async () => {
    const { lock, dialog } = await editor({ quoteId: null });
    expectFeeds(await lock.feeds(qid, "value", "family"), [["offer-map", "data.family_code"], ["routing-rule", "Family routing"]]);
    const pending = lock.unlock(qid, "value", "family");
    const panel = await dialog();
    expect(panel.textContent).toMatch(/bucket/i);
    expect(panel.textContent).toMatch(/quote/i);
    button(panel, "Keep locked").click();
    await expect(pending).resolves.toBe(false);
    expect(editorRequests.some(r => r.path.endsWith("/answer-buckets"))).toBe(false);
  });

  it("leaves all four fields editable on a section with zero live funnels", async () => {
    const { live, lock, document } = await editor({ section: fixture.draft, quoteId: null });
    expect(live).toBe(false);
    for (const [field, value] of [["value", "family"], ["analytics_id", "family_clicked"], ["question_key"], ["internal_field"]] as const) {
      expect(lock.isLocked(qid, field, value)).toBe(false);
    }
    expect(document.querySelector(`[data-insp-control="${report}"] input`)!.disabled).toBe(false);
    expect(document.querySelector("[data-insp-lock]")).toBeNull();
    expect(editorRequests).toEqual([]);
  });

  it("keeps the value locked when the real usage read fails", async () => {
    const { lock } = await editor({ missingUsage: true });
    await expect(lock.unlock(qid, "value", "family")).resolves.toBe(false);
    expect(lock.isLocked(qid, "value", "family")).toBe(true);
  });
});
