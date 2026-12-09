import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import type { Env } from "../src/env";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const themesPath = "/api/admin/leadgen/themes";
const themeBody = {
  name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  extra_roles: { border: "#345" },
} satisfies Omit<ThemeRecord, "id">;

describe.skipIf(!hasSqlite)("validateThemeBody and the saved-theme routes", () => {
  let db: SqliteDb;
  let bindings: Env;

  // Same admin router, SQLite and KV setup as test/fbc-8b-03-no-change-save.test.ts.
  beforeEach(() => {
    db = createDb();
    bindings = { ...env(db), CACHE: makeKvStub().kv };
  });

  afterEach(() => db.close());

  function request(method: "POST" | "PATCH", path: string, body: unknown) {
    return admin.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }, bindings);
  }

  async function readSavedTheme(response: Response, status: number) {
    expect(response.status).toBe(status);
    const { item } = (await response.json()) as { item: ThemeRecord };
    const stored = await getThemeRecord(bindings.CACHE, item.id);
    assert.isNotNull(stored);
    expect(stored).toStrictEqual(item);
    return stored;
  }

  it("accepts the body read from KV after POST", async () => {
    const response = await request("POST", themesPath, themeBody);
    const { id: _id, ...storedBody } = await readSavedTheme(response, 201);
    expect(validateThemeBody(storedBody)).toStrictEqual({ value: storedBody, errors: {} });
  });

  it("returns the same field and message as POST for an invalid role colour", async () => {
    // The invalid Brand primary value from test/leadgen-v31-themes.test.ts.
    const body = { ...themeBody, roles: { ...themeBody.roles, brand_primary: "not-a-hex" } };
    const response = await request("POST", themesPath, body);
    expect(response.status).toBe(400);
    const { fields } = (await response.json()) as { fields: ReturnType<typeof validateThemeBody>["errors"] };
    expect(fields).toStrictEqual({ "roles.brand_primary": expect.stringMatching(/\S/) });
    expect(validateThemeBody(body)).toStrictEqual({ value: null, errors: fields });
  });

  it("matches the record stored by PATCH when only the page background changes", async () => {
    const created = await request("POST", themesPath, themeBody);
    const current = await readSavedTheme(created, 201);
    const patch = { roles: { page_bg: "#314159" } };
    const checked = validateThemeBody(patch, current);

    const response = await request("PATCH", `${themesPath}/${current.id}`, patch);
    const stored = await readSavedTheme(response, 200);
    expect(stored).toStrictEqual({ ...current, roles: { ...current.roles, ...patch.roles } });
    const { id: _id, ...storedBody } = stored;
    expect(checked).toStrictEqual({ value: storedBody, errors: {} });
  });
});
