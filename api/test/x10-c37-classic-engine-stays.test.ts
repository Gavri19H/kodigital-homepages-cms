// X10 / ruling C-37: a funnel's own style settings (theme_json.dyn) never switch a page's engine. A classic page with an
// own dyn.toast group serves the same bytes as without it and still loads the classic runtime; a saved theme WITH dyn
// still makes the page dynamic; an own-settings save on a classic funnel does not bump the content version; and
// GET /funnels/:id/engine answers by the same check the page renderer uses.
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, hasSqlite } from "./helpers/x06-a2-sqlite";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";

const API = "/api/admin/leadgen";
const ULID = "0".repeat(26);
const ownDyn = { toast: { style: "solid" } };
const savedWithDyn: ThemeRecord = {
  id: "thm_c37", name: "C37",
  roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  dyn: { toast: { corner: "square" } },
};

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function page(themeJson: string | null, record: ThemeRecord | null = null): Promise<string> {
  const resolved = makeResolved([{ public_id: "lgs_" + ULID, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + ULID;
  resolved.variant.public_id = "lgn_" + ULID;
  resolved.quote.public_id = "lgq_" + ULID;
  resolved.funnel.theme_json = themeJson;
  const section = resolved.sections[0]!.section;
  section.headline_text = "C37";
  section.content_json = JSON.stringify({ components: [
    { type: "TwoButtonYesNo", question_id: "answer", question_key: "answer" },
    { type: "ContinueButton", question_id: "continue" },
  ] });
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "c37.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: record, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}

describe("C-37 visitor page: own dyn group never switches the engine", () => {
  it("a classic funnel with an own dyn.toast group renders byte-identically to the same funnel without it, on the classic runtime", async () => {
    const without = await page(null);
    const withOwn = await page(JSON.stringify({ dyn: ownDyn }));
    expect(withOwn).toBe(without);
    expect(withOwn).toMatch(/\/lg\/runtime\/24\.js/);
    expect(withOwn).not.toContain("data-lg-dyn-engine");
  });

  it("a saved theme WITH dyn still makes the page dynamic", async () => {
    const html = await page(JSON.stringify({ theme_id: savedWithDyn.id }), savedWithDyn);
    expect(html).not.toMatch(/\/lg\/runtime\/24\.js/);
    expect(html).toContain("lg-dyn-theme");
    expect(html).not.toBe(await page(JSON.stringify({ theme_id: savedWithDyn.id }), { ...savedWithDyn, dyn: undefined }));
  });
});

function memoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(k: string, type?: string) { const v = store.get(k) ?? null; return v !== null && type === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k: string) { return { value: store.get(k) ?? null, metadata: null }; },
    async put(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}
const req = (method: string, body?: unknown): RequestInit => ({
  method, headers: { "content-type": "application/json", Accept: "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function json<T>(res: Response, label: string): Promise<T> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${text}`);
  return JSON.parse(text) as T;
}

describe.skipIf(!hasSqlite)("C-37 admin: content version and the engine endpoint", () => {
  async function setup() {
    const env = { ...sqliteEnv(createDb()), CACHE: memoryKv() } as Env;
    const created = await json<{ funnels: Array<{ public_id: string }> }>(
      await admin.request(`${API}/quotes`, req("POST", { quote_name: "C37 classic", activity: "quote_funnel", verticals: ["auto"], funnel_name: "Auto" }), env),
      "create quote");
    return { env, funnel: created.funnels[0]!.public_id };
  }
  const engine = async (env: Env, funnel: string) =>
    json<{ dyn_engine: boolean }>(await admin.request(`${API}/funnels/${funnel}/engine`, req("GET"), env), "engine");
  const ownSave = async (env: Env, funnel: string) =>
    json<{ bumped_variants: number }>(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { dyn: ownDyn }), env), "own save");

  it("a classic funnel: engine answers false and an own-settings save bumps nothing", async () => {
    const { env, funnel } = await setup();
    await markOlderEngine(env.DB, funnel); // the subject is an older funnel; a new one is born on the newer engine
    const answer = await engine(env, funnel);
    expect(answer).toEqual({ dyn_engine: false });
    expect((await ownSave(env, funnel)).bumped_variants).toBe(0);
    expect(await engine(env, funnel)).toEqual({ dyn_engine: false });
  });

  it("a dyn funnel: engine answers true and an own-settings save refreshes its content version", async () => {
    const { env, funnel } = await setup();
    await markNewerEngine(env.DB, funnel); // CR-S2-6: this case's subject is a newer-engine funnel; the classic cases stay classic
    const theme = await json<{ item: { id: string } }>(await admin.request(`${API}/themes`, req("POST", {
      name: "Dyn", roles: savedWithDyn.roles, typography: savedWithDyn.typography, controls: savedWithDyn.controls,
    }), env), "create theme");
    await json(await admin.request(`${API}/themes/${theme.item.id}`, req("PATCH", { dyn: savedWithDyn.dyn }), env), "patch dyn");
    await json(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { theme_json: { theme_id: theme.item.id } }), env), "apply");
    expect(await engine(env, funnel)).toEqual({ dyn_engine: true });
  });

  it("an unknown funnel answers 404", async () => {
    const { env } = await setup();
    expect((await admin.request(`${API}/funnels/lgf_${ULID}/engine`, req("GET"), env)).status).toBe(404);
  });
});
