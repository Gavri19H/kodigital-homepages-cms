import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider, registerDynServerRuleEvaluator,
} from "../src/public/leadgen/dynamic/registry";
import { alreadyLive } from "./helpers/already-live";
import { addSite, call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const timer = "dyn:l1:timer_t1_ended";
const condition = (when: string) => ({ when, op: "eq", value: true });
const site = "activation-site";

describe("dynamic fields in quote activation dependencies", () => {
  let sqlite: SqliteDb;
  beforeEach(() => {
    sqlite = createDb("0084");
    addSite(sqlite, site, "Activation site", "finance");
    __resetDynamicRegistryForTests();
    registerDynamicLanes([]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  async function request(method: string, path: string, body: unknown, status = 200) {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json;
  }

  // Seed the stored content directly so activation can also see dangling references.
  function section(name: string, conditional?: object) {
    const publicId = mintPublicId("section");
    const content = { components: [
      { type: "TwoButtonYesNo", question_id: "insured_q", internal_field: "insured", answer_type: "boolean" },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" }, conditional },
    ] };
    const row = sqlite.prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'life', ?, ?)",
    ).run(publicId, name, name, JSON.stringify(content));
    return { id: Number(row.lastInsertRowid), publicId };
  }

  async function quoteWithCondition(name: string, conditional: object) {
    const quote = await request("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life"] }, 201);
    const funnels = quote.funnels as Array<{ variants: Array<{ id: number }> }>;
    const entry = section("Entry");
    const gated = section("Conditional section", conditional);
    await request("POST", `/quotes/${quote.id}/shared-page`, { name: "Entry", sections: [{ section_id: entry.id }] }, 201);
    const saved = await request("PUT", `/variants/${funnels[0]!.variants[0]!.id}`, { sections: [{ section_id: gated.id }] });
    return { id: Number(quote.id), section: gated, advisory: saved.activation_preflight };
  }

  function activate(quoteId: number, status = 200) {
    alreadyLive(sqlite, site, quoteId);
    return request("PUT", `/quotes/${quoteId}/activation/${site}`, { enabled: true, slug: `quote-${quoteId}` }, status);
  }

  function missingField(sectionId: string, field: string) {
    return {
      section_id: sectionId, section_name: "Conditional section", offer_id: "", offer_name: "",
      code: "dependency_missing_field", fields: [field],
      fix_links: { section_mapping: `/admin/leadgen/sections/${sectionId}/edit#mapping` },
    };
  }

  it("enables a quote with a timer condition covered by a registered evaluator prefix", async () => {
    const value = vi.fn(() => false);
    const fields = vi.fn(async () => []);
    registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value });
    registerDynRuleFieldProvider({ lane: "l1", fields });
    const quote = await quoteWithCondition("Timer", condition(timer));
    expect(quote.advisory).toMatchObject({ ok: true, blocks: [] });
    expect(await activate(quote.id)).toMatchObject({ enabled: true, activation_preflight: { ok: true, blocks: [] } });
    expect(value).not.toHaveBeenCalled();
    // contract fn-check, L1-27: the checker reads field names on save and enable.
    expect(fields).toHaveBeenCalledTimes(2);
  });

  it("checks exact provider IDs once per quote across its variants", async () => {
    const field = "dyn:l9:has_purchased";
    const listed = await quoteWithCondition("Listed", condition(field));
    const funnel = await request("POST", `/quotes/${listed.id}/funnels`, { funnel_name: "Alternate" }, 201);
    const variants = funnel.variants as Array<{ id: number }>;
    const other = await quoteWithCondition("Other", condition(field));
    const fields = vi.fn(async ({ quoteId }: { quoteId: number }) => [{
      internal_field: quoteId === listed.id ? field : field + "_elsewhere", label: "Has purchased", group: "visitor" as const,
    }]);
    registerDynRuleFieldProvider({ lane: "l9", fields });
    const saved = await request("PUT", `/variants/${variants[0]!.id}`, { sections: [{ section_id: listed.section.id }] });
    expect(saved.activation_preflight).toMatchObject({ ok: true, blocks: [] });
    expect(await activate(listed.id)).toMatchObject({ enabled: true, activation_preflight: { ok: true, blocks: [] } });
    const blocked = await activate(other.id, 409);
    expect(blocked.error).toBe("quote_activation_blocked");
    expect(blocked.blocks).toEqual([missingField(other.section.publicId, field)]);
    // contract fn-check, L1-27: each action reads field names for both the dependency check and the publish rows.
    expect(fields.mock.calls.map(([ctx]) => ctx.quoteId)).toEqual([
      listed.id, listed.id, // Save the alternate variant.
      listed.id, listed.id, // Enable the listed quote.
      other.id, other.id,   // Try to enable the other quote.
    ]);
  });

  it("reports only the missing references in a group of answer and dynamic fields", async () => {
    registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value: () => true });
    const otherLane = "dyn:l10:timer_t1_ended";
    const quote = await quoteWithCondition("Mixed", {
      match: "all", conditions: [condition("insured"), condition(timer), condition(otherLane), condition("missing_answer")],
    });
    const expected = [missingField(quote.section.publicId, otherLane), missingField(quote.section.publicId, "missing_answer")];
    expect(quote.advisory).toMatchObject({ ok: false, blocks: expected });
    expect((await activate(quote.id, 409)).blocks).toEqual(expected);
  });

  it("uses the existing answer fields for ordinary conditions even if a provider lists the missing name", async () => {
    const fields = vi.fn(async () => [{ internal_field: "missing_answer", label: "Missing", group: "question" as const }]);
    registerDynRuleFieldProvider({ lane: "l1", fields });
    const known = await quoteWithCondition("Known answer", condition("insured"));
    expect(await activate(known.id)).toMatchObject({ enabled: true, activation_preflight: { ok: true, blocks: [] } });
    const missing = await quoteWithCondition("Missing answer", condition("missing_answer"));
    expect((await activate(missing.id, 409)).blocks).toEqual([missingField(missing.section.publicId, "missing_answer")]);
    expect(fields).not.toHaveBeenCalled();
  });
});
