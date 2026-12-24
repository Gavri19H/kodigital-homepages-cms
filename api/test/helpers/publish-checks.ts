import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import admin from "../../src/admin/router";
import { checkQuoteProblems } from "../../src/admin/leadgen/dynamic/check";
import type { Env } from "../../src/env";
import type { Problem } from "../../src/public/leadgen/designs/theme";
import { DEFAULT_OFFER_SETTINGS } from "../../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../../src/public/leadgen/dynamic/registry";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

export type Id = { id: number; public_id: string };
export type Funnel = Id & { variants: Id[] };
export type Quote = Id & { quote_name: string; funnels: Funnel[] };

/** A quote with one funnel in a fresh database per case, built through the admin's own save routes. */
export function publishChecks() {
  const t = {} as { sqlite: SqliteDb; env: Env; quote: Quote; funnel: Funnel; variant: Id };

  async function save<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
    const response = await admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, t.env);
    const text = await response.text();
    expect(response.status, method + " " + path + " " + text.slice(0, 1200)).toBe(status);
    return JSON.parse(text) as T;
  }

  beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
  afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  beforeEach(async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
    t.sqlite = createDb();
    t.env = sqliteEnv(t.sqlite);
    t.quote = await save<Quote>("POST", "/quotes", { quote_name: "Publish checks", activity: "quote_funnel", verticals: ["finance"] }, 201);
    t.funnel = t.quote.funnels[0]!;
    t.variant = t.funnel.variants[0]!;
    await markNewerEngine(t.sqlite, t.funnel.public_id);
  });
  afterEach(() => {
    try { expect(fetch).not.toHaveBeenCalled(); }
    finally { vi.restoreAllMocks(); t.sqlite.close(); }
  });

  return Object.assign(t, {
    save,
    section: (name: string, components: unknown[] = [next], settings: Record<string, unknown> = {}) => save("POST", "/sections", {
      section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", status: "active",
      content_json: { components }, ...settings,
    }, 201),
    edit: (section: Id, ...components: unknown[]) => save("PATCH", "/sections/" + section.public_id, { content_json: { components } }),
    place: (sections: Id[], version = t.variant) => save("PUT", "/variants/" + version.public_id, {
      pages: sections.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })),
    }),
    shared: (section: Id) => save("PUT", "/quotes/" + t.quote.public_id + "/shared-page", {
      slots: [{ kind: "fixed", section_id: section.public_id }],
    }),
    flow: (settings: Record<string, unknown>) =>
      save("PUT", "/dyn/l12/flow?quote_id=" + t.quote.public_id, { v: 1, ...settings }),
    offer: (name = "Membership") => save<{ id: string }>("POST", "/dyn/l8/offers", {
      name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
        interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] },
    }, 201),
    /** The publish rows whose key starts with this rule's name. */
    rows: async (rule: string): Promise<Problem[]> =>
      (await checkQuoteProblems(t.env.DB, t.quote, t.env)).filter(row => row.path.startsWith("activation.check." + rule + ".")),
  });
}

export const next = { type: "ContinueButton", question_id: "next" };
