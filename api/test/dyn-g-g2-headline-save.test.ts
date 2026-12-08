// Gap-fix task G2, row 3 (funnel-cms-plan/lanes/B/gap-fix-plan.md §3): the
// Theme manager's Type tab sends typography.headline_px / headline_weight
// (task G). The theme save handler (themes-handlers.ts validateThemeBody)
// used to rebuild typography from a fixed key list, so both picks were
// silently dropped on save. Driven through the real admin router + the real
// handler against an in-memory KV.

import { describe, expect, it } from "vitest";

import admin from "../src/admin/router";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { createDb, env as sqliteEnv, hasSqlite } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen";

const BASE: Omit<ThemeRecord, "id"> = {
  name: "Walk",
  roles: {
    brand_primary: "#0F1F3D",
    accent: "#369FFF",
    page_bg: "#EDF4FB",
    card: "#FFFFFF",
    text: "#0F1F3D",
    success: "#4ADE80",
    error: "#E8604A",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};

function memoryKv(): { kv: KVNamespace; store: Map<string, string> } {
  const store = new Map<string, string>();
  const kv = {
    async get(k: string, type?: string) {
      const v = store.get(k) ?? null;
      return v !== null && type === "json" ? JSON.parse(v) : v;
    },
    async put(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
    async list() { return { keys: [], list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
  return { kv, store };
}

function req(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

describe.skipIf(!hasSqlite)("G2 row 3 - Headline size and weight are saved", () => {
  it("create keeps both picks; PATCH changes one, null returns it to Theme default; the other survives", async () => {
    const sdb = createDb();
    const { kv } = memoryKv();
    const env = { ...sqliteEnv(sdb), CACHE: kv };

    const created = await admin.request(`${API}/themes`, req("POST", {
      ...BASE, typography: { ...BASE.typography, headline_px: 26, headline_weight: 800 },
    }), env);
    expect(created.status).toBe(201);
    const item = ((await created.json()) as { item: ThemeRecord }).item;
    expect(item.typography).toMatchObject({ headline_px: 26, headline_weight: 800 });

    const read = async (): Promise<ThemeRecord> =>
      ((await (await admin.request(`${API}/themes/${item.id}`, req("GET"), env)).json()) as { item: ThemeRecord }).item;
    expect((await read()).typography).toMatchObject({ headline_px: 26, headline_weight: 800 });

    // The Type tab's own patch shape (ui-theme-manager: number or null).
    const p1 = await admin.request(`${API}/themes/${item.id}`, req("PATCH", { typography: { headline_px: 28 } }), env);
    expect(p1.status).toBe(200);
    expect((await read()).typography).toMatchObject({ headline_px: 28, headline_weight: 800 });

    const p2 = await admin.request(`${API}/themes/${item.id}`, req("PATCH", { typography: { headline_weight: null } }), env);
    expect(p2.status).toBe(200);
    const after = (await read()).typography as unknown as Record<string, unknown>;
    expect(after["headline_px"]).toBe(28);
    expect(after).not.toHaveProperty("headline_weight");
    sdb.close();
  });

  it("an off-list value is refused in operator words and nothing is written", async () => {
    const sdb = createDb();
    const { kv, store } = memoryKv();
    const env = { ...sqliteEnv(sdb), CACHE: kv };
    const created = await admin.request(`${API}/themes`, req("POST", BASE), env);
    const item = ((await created.json()) as { item: ThemeRecord }).item;
    const before = store.get("lg-funnel-themes");

    const res = await admin.request(`${API}/themes/${item.id}`, req("PATCH", { typography: { headline_px: 27, headline_weight: 650 } }), env);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { fields: Record<string, string> };
    expect(body.fields["typography.headline_px"]).toContain("Pick it under Type.");
    expect(body.fields["typography.headline_weight"]).toContain("Pick it under Type.");
    expect(store.get("lg-funnel-themes")).toBe(before);
    sdb.close();
  });

  it("a body without the two fields saves exactly as before (no new keys)", async () => {
    const sdb = createDb();
    const { kv } = memoryKv();
    const env = { ...sqliteEnv(sdb), CACHE: kv };
    const created = await admin.request(`${API}/themes`, req("POST", BASE), env);
    const item = ((await created.json()) as { item: ThemeRecord }).item;
    expect(item.typography).toEqual({ headline_font: "Poppins", body_font: "Poppins", base_px: 16 });
    sdb.close();
  });
});
