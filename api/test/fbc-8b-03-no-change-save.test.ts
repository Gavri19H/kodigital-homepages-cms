import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const themeBody = {
  name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;

describe.skipIf(!hasSqlite)("theme and frame saves", () => {
  let db: SqliteDb;
  let bindings: Env;
  let funnelId: number;
  let funnelPublicId: string;

  async function request<T = Record<string, unknown>>(method: string, path: string, body?: unknown, status = 200) {
    const res = await admin.request("/api/admin/leadgen" + path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }, bindings);
    const json = await res.json();
    expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
    return json as T;
  }

  beforeEach(async () => {
    db = createDb();
    bindings = { ...env(db), CACHE: makeKvStub().kv };
    const quote = await request<{ funnels: { id: number; public_id: string }[] }>("POST", "/quotes", {
      quote_name: "Theme consumer", activity: "quote_funnel", verticals: ["life"],
    }, 201);
    ({ id: funnelId, public_id: funnelPublicId } = quote.funnels[0]!);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });

  // SQLite counts an UPDATE even when it sets a column to its existing value.
  function funnelState() {
    return db.prepare(`SELECT total_changes() AS writes, f.theme_json, f.frame_config_json, v.content_version
      FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
      WHERE f.id = ? AND v.status = 'active'`).get(funnelId) as {
      writes: number; theme_json: string | null; frame_config_json: string | null; content_version: number;
    };
  }

  async function assignSavedTheme() {
    const created = await request<{ item: ThemeRecord; items: ThemeRecord[] }>("POST", "/themes", themeBody, 201);
    await request("PUT", `/funnels/${funnelId}/theme`, { theme_json: { theme_id: created.item.id } });
    return created;
  }

  it("returns the saved record for empty and equal PATCHes with zero KV writes or consumer refreshes", async () => {
    const created = await assignSavedTheme();
    const before = funnelState();
    const stored = await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY);
    const put = vi.spyOn(bindings.CACHE, "put");
    const remove = vi.spyOn(bindings.CACHE, "delete");
    const query = vi.spyOn(bindings.DB, "prepare");

    for (const patch of [{}, { roles: created.item.roles }]) {
      expect(await request("PATCH", "/themes/" + created.item.id, patch)).toEqual(created);
    }
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(stored);
    expect(funnelState()).toEqual(before);
  });

  it("writes a changed theme colour to KV once and refreshes the referencing variant", async () => {
    const { item } = await assignSavedTheme();
    const before = funnelState();
    const put = vi.spyOn(bindings.CACHE, "put");
    const accent = "#314159";
    const expected = { ...item, roles: { ...item.roles, accent } };

    const saved = await request("PATCH", "/themes/" + item.id, { roles: { accent } });

    expect(saved).toEqual({ item: expected, items: [expected] });
    expect(put).toHaveBeenCalledTimes(1);
    expect(await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(JSON.stringify({ [item.id]: expected }));
    expect(funnelState()).toEqual({ ...before, writes: before.writes + 1, content_version: before.content_version + 1 });
    expect(await request("GET", `/funnels/${funnelId}/theme`)).toMatchObject({ effective_tokens: { accent } });
  });

  it.each([
    { route: "theme", column: "theme_json", field: "theme" },
    { route: "frame", column: "frame_config_json", field: "frame_config" },
  ] as const)("PUT of the loaded $route returns its projection with zero row writes or bumps", async ({ route, column, field }) => {
    const path = `/funnels/${funnelId}/${route}`;
    for (const live of liveFunnels) {
      if (live[column] === null) continue;
      db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?, frame_template_id = ? WHERE id = ?")
        .run(live.theme_json, live.frame_config_json, live.frame_template_id, funnelId);
      const before = funnelState();
      const loaded = await request("GET", path);
      expect(JSON.stringify(loaded[field]), `funnel ${live.id}`).toBe(live[column]);

      const saved = await request("PUT", path, { [column]: loaded[field] });

      expect(saved, `funnel ${live.id}`).toEqual({ ...loaded, bumped_variants: 0 });
      expect(funnelState(), `funnel ${live.id}`).toEqual(before);
    }
  });

  it.each(["older", "newer"] as const)("stores one edited inline theme and bumps the active variant once (%s funnel)", async kind => {
    if (kind === "older") await markOlderEngine(db, funnelPublicId); // nothing stored; a new funnel stores its engine
    const path = `/funnels/${funnelId}/theme`;
    await request("PUT", path, { theme_json: { palette: {} } });
    const before = funnelState();
    const theme = { palette: { accent: "#314159" } };

    const saved = await request("PUT", path, { theme_json: theme });

    expect(saved).toMatchObject({ theme, effective_tokens: theme.palette, bumped_variants: 1 });
    expect(funnelState()).toEqual({
      ...before, theme_json: JSON.stringify({ ...theme, ...(kind === "newer" && { engine: "dyn" }) }), writes: before.writes + 2, content_version: before.content_version + 1,
    });
  });
});
