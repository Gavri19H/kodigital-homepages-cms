import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LeadgenFunnelApi, LeadgenFunnelVariantApi, LeadgenQuoteApi } from "../src/admin/leadgen/db-types";
import admin from "../src/admin/router";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Funnel = LeadgenFunnelApi & { variants: LeadgenFunnelVariantApi[] };
type Quote = LeadgenQuoteApi & { funnels: Funnel[] };
let db: SqliteDb;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const response = await call(db, method, "/api/admin/leadgen/" + path, body);
  expect(response.status, `${method} ${path} ${JSON.stringify(response.json)}`).toBe(status);
  return response.json as T;
}

function createSection(key: string) {
  return request<Entity>("POST", "sections", {
    section_name: key, headline_text: key, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [
      { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" },
      { type: "ContinueButton", question_id: "continue" },
    ] },
  }, 201);
}

async function createPlacedQuote(name: string, shared: Entity, placed: Entity) {
  const quote = await request<Quote>("POST", "quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const funnel = quote.funnels[0]!;
  const variant = funnel.variants[0]!;
  await request("PUT", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: shared.id }] });
  await request("PUT", `variants/${variant.id}`, { sections: [{ section_id: placed.id }] });
  return { quote, funnel, variant };
}

async function setSiteLink(quote: Quote, enabled: boolean, site = "main") {
  const link = await request<{ enabled: boolean }>("PUT", `quotes/${quote.id}/activation/${site}`, {
    enabled, slug: `quote-${quote.id}`,
  });
  expect(link.enabled).toBe(enabled);
}

describe.skipIf(!hasSqlite)("C23 section usage through the admin router", () => {
  beforeEach(() => {
    db = createDb();
    addSite(db, "main", "Main", "finance");
  });
  afterEach(() => db.close());

  it("counts three live funnels and keeps placements and rules for disabled and archived funnels", async () => {
    const entry = await createSection("entry");
    const coverage = await createSection("coverage");
    const live = [];
    for (const name of ["Alpha", "Bravo", "Charlie"]) {
      const fixture = await createPlacedQuote(name, entry, coverage);
      await setSiteLink(fixture.quote, true);
      live.push(fixture);
    }
    addSite(db, "second", "Second", "finance");
    await setSiteLink(live[0]!.quote, true, "second");
    const disabled = await createPlacedQuote("Delta", entry, coverage);
    await setSiteLink(disabled.quote, false);
    const archived = await createPlacedQuote("Echo", entry, coverage);
    await setSiteLink(archived.quote, true);
    await request("PATCH", `funnels/${archived.funnel.id}`, { status: "archived" });
    const rule = await request<Entity>("POST", `variants/${disabled.variant.id}/rules`, {
      rule_type: "eligibility", target_section_id: coverage.id,
    }, 201);

    // a1019481 lists every placement in quote order, including non-live references.
    const usage = {
      variants: [...live, disabled, archived].map(({ quote, funnel, variant }) => ({
        quote_id: quote.id, quote_public_id: quote.public_id, quote_name: quote.quote_name, quote_status: "draft",
        funnel_public_id: funnel.public_id, funnel_name: funnel.funnel_name,
        variant_public_id: variant.public_id, variant_label: "A", variant_status: "active", position: 0,
      })),
      rules: [{
        id: rule.id, public_id: rule.public_id,
        name: `Delta — ${disabled.funnel.funnel_name} (A) rule eligibility`,
        link: `/admin/leadgen/quotes/${disabled.quote.public_id}/edit`,
      }],
    };
    const path = `sections/${coverage.public_id}`;
    const reply = await admin.request(`/api/admin/leadgen/${path}/usage`, {}, env(db));
    expect(reply.status).toBe(200);
    expect(await reply.text()).toBe(JSON.stringify({ usage, live_funnels: 3 }));
    expect(await request("DELETE", path, undefined, 409)).toEqual({
      error: "This section is used by quotes — archive it instead", usage,
    });
  });

  it("counts each active funnel of a shared page once across its A/B variants", async () => {
    const entry = await createSection("entry");
    const coverage = await createSection("coverage");
    const { quote, funnel, variant } = await createPlacedQuote("Shared", entry, coverage);
    const second = await request<Funnel>("POST", `quotes/${quote.id}/funnels`, { funnel_name: "Second" }, 201);
    await request("PUT", `variants/${second.variants[0]!.id}`, { sections: [{ section_id: coverage.id }] });
    const experiment = await request<Entity>("POST", `funnels/${funnel.id}/experiments`, {}, 201);
    await request("POST", `experiments/${experiment.id}/start`, {});
    await request("POST", `variants/${variant.id}/fork`, {}, 201);
    await setSiteLink(quote, true);

    const usage = {
      variants: [{
        quote_id: quote.id, quote_public_id: quote.public_id, quote_name: "Shared", quote_status: "draft",
        funnel_public_id: null, funnel_name: null, variant_public_id: null, variant_label: null,
        variant_status: null, position: 0,
      }],
      rules: [],
    };
    const path = `sections/${entry.public_id}/usage`;
    expect(await request("GET", path)).toEqual({ usage, live_funnels: 2 });
    await request("PATCH", `funnels/${second.id}`, { status: "archived" });
    expect(await request("GET", path)).toEqual({ usage, live_funnels: 1 });
    await setSiteLink(quote, false);
    expect(await request("GET", path)).toEqual({ usage, live_funnels: 0 });
  });

  it("returns zero and empty usage lists for an unused section", async () => {
    const unused = await createSection("unused");
    expect(await request("GET", `sections/${unused.public_id}/usage`)).toEqual({
      usage: { variants: [], rules: [] }, live_funnels: 0,
    });
  });
});
