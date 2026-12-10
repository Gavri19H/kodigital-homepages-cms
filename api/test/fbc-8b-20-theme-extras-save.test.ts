import { beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { validateTheme, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

// The v3.1 routes' VALID_THEME_BODY in its a1019481 storage order.
const legacyTheme = {
  name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;

const id = "thm_navy";
const legacyBytes = JSON.stringify({ [id]: { id, ...legacyTheme } });
const typography = { font_media: "fonts/brand.woff2", line_height: "tight", small_labels: "capitals_spaced" } as const;
const controls = { field_look: "filled", field_label: "inside_field", field_focus_role: "brand_secondary" } as const;
const theme = {
  ...legacyTheme,
  typography: { ...legacyTheme.typography, ...typography },
  controls: { ...legacyTheme.controls, ...controls },
} satisfies Omit<ThemeRecord, "id">;

describe.skipIf(!hasSqlite)("saving theme typography and field settings", () => {
  let bindings: Env;
  beforeEach(() => {
    const db = createDb();
    bindings = { ...env(db), CACHE: makeKvStub().kv };
    return () => db.close();
  });

  async function request(method: "GET" | "POST" | "PATCH", body?: unknown, status = 200) {
    const path = "/api/admin/leadgen/themes" + (method === "POST" ? "" : "/" + id);
    const response = await admin.request(path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
    const json = await response.json();
    expect(response.status, JSON.stringify(json)).toBe(status);
    return json;
  }

  const storedBytes = () => bindings.CACHE.get(LEADGEN_THEMES_KV_KEY);
  async function expectStored(record: ThemeRecord) {
    expect(JSON.parse(await storedBytes() ?? "null")).toEqual({ [id]: record });
  }

  it("returns all six choices on GET and retains them across a rename, colour edit and line-height edit", async () => {
    const created = { id, ...theme };
    expect(await request("POST", theme, 201)).toMatchObject({ item: created });
    await expectStored(created);
    expect(await request("GET")).toEqual({ item: created });

    const renamed = { ...created, name: "x" };
    await request("PATCH", { name: renamed.name });
    await expectStored(renamed);

    const accent = "#314159";
    const recoloured = { ...renamed, roles: { ...renamed.roles, accent } };
    await request("PATCH", { roles: { accent } });
    await expectStored(recoloured);

    await request("PATCH", { typography: { line_height: "airy" } });
    await expectStored({ ...recoloured, typography: { ...theme.typography, line_height: "airy" } });
  });

  it.each([
    ["controls", "field_label", "beside", "Choose Above the field or Inside the field for the label."],
    ["controls", "field_focus_role", "#ff0000", "Choose a theme colour for the focused field."],
    ["typography", "font_media", "https://x.test/f.woff2", "Choose a font file from the media library."],
    ["typography", "font_media", "a.woff2;}", "Choose a font file from the media library."],
  ] as const)("refuses %s.%s = %s and preserves the stored bytes", async (group, field, value, message) => {
    await request("POST", theme, 201);
    const before = await storedBytes();
    const put = vi.spyOn(bindings.CACHE, "put");

    const rejected = await request("PATCH", { [group]: { [field]: value } }, 400);
    expect(rejected).toEqual({ error: "Validation failed", fields: { [group + "." + field]: message } });
    expect(await storedBytes()).toBe(before);
    expect(put).not.toHaveBeenCalled();
  });

  it("returns both validators' field messages together on an invalid create", async () => {
    const rejected = await request("POST", {
      ...theme,
      typography: { ...theme.typography, line_height: "wide", small_labels: "uppercase" },
      controls: { ...theme.controls, field_look: "bevelled" },
    }, 400);
    expect(rejected).toEqual({
      error: "Validation failed",
      fields: {
        "typography.line_height": "Choose Tight, Normal or Airy for line height.",
        "typography.small_labels": "Choose As written or CAPITALS, spaced for small labels.",
        "controls.field_look": "Choose Outline, Filled or Underline for the field look.",
      },
    });
    expect(await storedBytes()).toBeNull();
  });

  it("adds choices by PATCH and removes only the fields explicitly cleared", async () => {
    await request("POST", legacyTheme, 201);
    await request("PATCH", { typography, controls });
    await expectStored({ id, ...theme });

    await request("PATCH", { controls: { field_look: null } });
    await expectStored({
      id, ...theme,
      controls: { ...legacyTheme.controls, field_label: controls.field_label, field_focus_role: controls.field_focus_role },
    });

    await request("PATCH", {
      typography: { font_media: null, line_height: null, small_labels: null },
      controls: { field_label: null, field_focus_role: null },
    });
    expect(await storedBytes()).toBe(legacyBytes);
  });

  it("stores the original v3.1 bytes and performs zero KV writes on a no-op re-save", async () => {
    await request("POST", legacyTheme, 201);
    expect(await storedBytes()).toBe(legacyBytes);

    const put = vi.spyOn(bindings.CACHE, "put");
    await request("PATCH", legacyTheme);
    expect(put).not.toHaveBeenCalled();
    expect(await storedBytes()).toBe(legacyBytes);
  });
});

it("still rejects line height in an inline theme", () => {
  const result = validateTheme({ typography: { line_height: "airy" } });
  expect(result.theme).toBeNull();
  expect(result.problems).toContainEqual({
    severity: "error", scope: "theme", path: "theme.typography.line_height",
    message: "'line_height' isn't a recognised typography setting.",
  });
});
