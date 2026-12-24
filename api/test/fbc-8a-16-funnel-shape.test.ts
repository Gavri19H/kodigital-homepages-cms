import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { require as requireTypeScript } from "tsx/cjs/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub, makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign();
const theme: ThemeRecord = {
  id: "thm_shape", name: "Shape",
  roles: { brand_primary: "#123456", accent: "#E86A10", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const radius = "--lg-dyn-shape-radius";
const borderWidth = "--lg-dyn-shape-border-width";
const withShape = (shape: Record<string, unknown>) => ({ ...theme, dyn: { shape } });

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it.each([
  ["square", "0px"], ["soft", "4px"], ["rounded", "7px"], ["round", "9px"], ["pill", "999px"],
])("renders the catalogue's %s picture as %s", (corners, px) => {
  const vars = dynThemeCssVars(withShape({ corners }));
  expect(vars[radius]).toBe(px);
  expect(vars).not.toHaveProperty(borderWidth);
});

it.each([
  ["none", "0px"], ["thin", "1px"], ["medium", "2px"], ["thick", "3px"],
])("renders the %s border at %s without setting corners", (border, px) => {
  const vars = dynThemeCssVars(withShape({ border }));
  expect(vars[borderWidth]).toBe(px);
  expect(vars).not.toHaveProperty(radius);
});

it.each([0, 12.5, 48])("gives an exact radius of %s px precedence over its picture", radius_px => {
  expect(dynThemeCssVars(withShape({ corners: "pill", radius_px }))[radius]).toBe(radius_px + "px");
});

it("rejects malformed groups, unknown choices and radii outside the closed range", () => {
  const group = dynThemeGroups().find(group => group.key === "shape")!;
  for (const value of [null, [], "soft", 2]) {
    expect(group.validate(value)).toMatchObject([{ path: "" }]);
  }
  for (const value of [-0.1, 48.1, NaN, Infinity, "12", null]) {
    expect(group.validate({ corners: "soft", radius_px: value })).toMatchObject([{ path: "radius_px" }]);
  }
  for (const [path, value] of [["corners", "constructor"], ["border", "wide"], ["width", 2]] as const) {
    expect(group.validate({ [path]: value })).toMatchObject([{ path }]);
  }
  expect(group.validate({})).toEqual([]);
  expect(dynThemeCss(withShape({ corners: "unknown", radius_px: -1, border: "wide" }))).toBe(dynThemeCss(theme));
});

const parts: LeadgenComponentNode[] = [
  { type: "FreeTextQuestion", question_id: "field", internal_field: "name" },
  { type: "FreeTextQuestion", question_id: "square", internal_field: "city", design_overrides: { corners: "sharp" } },
  { type: "TwoButtonYesNo", question_id: "answer", question_key: "answer" },
  { type: "IconCardAnswerGrid", question_id: "tiles", choices: [{ label: "Walk", value: "walk", analytics_id: "walk" }] },
  { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "funnel/photo.png" } },
  { type: "ImageBlock", question_id: "own_photo", props: { logoMediaId: "funnel/fixed.png" }, design_overrides: { corners: "sharp" } },
  { type: "ImageBlock", question_id: "placeholder" },
  { type: "CardPanel", question_id: "card", props: { background: "outline" } },
  { type: "CardPanel", question_id: "fixed", props: { radius: "lg" } },
  { type: "ContinueButton", question_id: "continue" },
];

type Fixture = { theme_json: string | null; frame_config_json: string | null };
async function shell(render: typeof serveFunnelShell, fixture: Fixture, record: ThemeRecord | null = null, drawn = parts) {
  const ulid = "0".repeat(26);
  const resolved = makeResolved([{ public_id: "lgs_" + ulid, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + ulid;
  resolved.variant.public_id = "lgn_" + ulid;
  resolved.quote.public_id = "lgq_" + ulid;
  resolved.funnel.frame_config_json = fixture.frame_config_json;
  resolved.funnel.theme_json = fixture.theme_json;
  const section = resolved.sections[0]!.section;
  section.headline_text = "Shape";
  section.content_json = JSON.stringify({ components: drawn });
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "shape.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return render(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: record, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}

const assigned = { theme_json: JSON.stringify({ theme_id: theme.id }), frame_config_json: '{"template":"centered"}' };

it("uses the shape on rendered parts and preserves explicit field and CardPanel corners", async () => {
  const html = await shell(serveFunnelShell, assigned, withShape({ radius_px: 23, border: "medium" }));
  expect(html).toContain('id="lg-dyn-theme"');
  expect(html).toContain(radius + ":23px");
  expect(html).toContain(borderWidth + ":2px");
  const dynamic = html.match(/<style id="lg-dyn-theme">([\s\S]*?)<\/style>/)![1]!;
  const chrome = html.match(/<style>([\s\S]*?)<\/style>/)![1]!;
  // The paint helper accepts one rule per line and tag selectors for the
  // document root. Feed it the emitted shape rules in their real sheet order.
  const shapeRules = (dynamic.match(/[^{}]+\{[^{}]*\}/g) ?? [])
    .filter(rule => rule.includes("--lg-dyn-shape-")).map(rule => rule.replace(/^:root\{/, "html{"));
  const body = html.slice(html.indexOf('<div id="lg-funnel-root"'), html.indexOf('<script type="application/json" id="lg-config">'));
  // The box of a picture nobody chose is the editor's alone (contract O28): drawn as the editor draws it, it takes the same shape.
  const box = withPlainMediaUrls(() => renderComponent(parts.find(part => part.question_id === "placeholder")!, base));
  expect(box).toContain("lg-image-block-placeholder");
  const { visible } = visiblePage([...shapeRules, chrome].join("\n"), "<html>" + body.replace("</section>", box + "</section>") + "</html>");
  for (const name of ["lg-input", "lg-btn-answer", "lg-card", "lg-image-block-img", "lg-image-block-placeholder", "lg-continue", "lg-card-panel"]) {
    const part = visible.find(({ el }) => el.classes.has(name));
    expect(part?.style.get("border-radius")?.value, name).toBe("23px");
    expect(part?.style.get("border-width")?.value, name).toBe("2px");
  }
  expect(visible.find(({ el }) => el.attrs.get("data-question-id") === "square")?.style.get("border-radius")?.value).toBe("0");
  expect(visible.find(({ el }) => el.attrs.get("data-question-id") === "fixed")?.style.get("border-radius")?.value)
    .toBe(base.cardPanel.radiusLg);
  expect(visible.filter(({ el }) => el.classes.has("lg-image-block-img"))[1]?.style.get("border-radius")?.value).toBe("0");
});

it("preserves an unthemed shell on a frame that cannot be composed", async () => {
  const html = await shell(serveFunnelShell, { ...assigned, frame_config_json: "invalid" }, withShape({ corners: "pill" }));
  expect(html).not.toContain("data-frame-template=");
  expect(html).not.toMatch(/:root\{[^}]*--lg-dyn-shape-radius/);
  expect(html).not.toContain("border-radius:var(" + radius + ",");
});

it("supplies pack defaults and preserves stored toast outlines and toast or pop-up corners", () => {
  const record = withShape({ corners: "round", border: "thin" });
  const css = dynThemeCss(record);
  expect(css).toContain("--lg-dyn-checkout-radius:var(" + radius + ")");
  expect(css).toContain("--lg-dyn-toast-radius:var(" + radius + ")");
  expect(css).toContain("--lg-dyn-toast-border:var(" + borderWidth + ") solid");
  expect(css).toContain(".lg-dyn-popup-host{--lg-radius-xl:var(" + radius + ")}");
  const own = dynThemeCss({ ...record, dyn: { ...record.dyn, toast: { corner: "pill", style: "outline" }, popups: { corner: "small" } } });
  expect(own).not.toContain("--lg-dyn-toast-radius:var(" + radius + ")");
  expect(own).toContain("--lg-dyn-toast-border:1.5px solid");
  expect(own).not.toContain("--lg-dyn-toast-border:var(" + borderWidth);
  expect(own).not.toContain("[data-l2-toast]{border-width:");
  expect(own).not.toContain(".lg-dyn-popup-host{--lg-radius-xl:var(" + radius + ")}");
});

describe("pre-L8a-40 bytes", () => {
  let scratch: string;
  let originalShell: typeof serveFunnelShell;
  let originalCss: typeof dynThemeCss;
  beforeAll(() => {
    // Run the pre-change renderer with its own registrations and dependencies.
    scratch = mkdtempSync(join(tmpdir(), "funnel-shape-"));
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "0a7ef7ae", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const fromBase = (file: string) => requireTypeScript(join(scratch, "api/src/public/leadgen", file), import.meta.url);
    originalShell = fromBase("serve.ts").serveFunnelShell;
    originalCss = fromBase("designs/theme-dyn.ts").dynThemeCss;
  });
  afterAll(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  it.each([...liveThemes, { id: "null theme", theme_json: null, frame_config_json: null }])(
    "matches the complete visitor HTML and dynamic stylesheet for $id", async fixture => {
      // Contract O28: a picture nobody chose is no longer drawn for a visitor. Everything else keeps its bytes.
      const chosen = parts.filter(part => part.question_id !== "placeholder");
      const before = withoutLogoChip(await shell(originalShell, fixture, null, chosen)).replaceAll("/lg/runtime/23.js", "/lg/runtime/24.js"); // v24 moved the number
      const after = await shell(serveFunnelShell, fixture, null, chosen);
      expect(await shell(serveFunnelShell, fixture)).not.toContain("lg-image-block-placeholder\"");
      expect(after).toContain("/lg/runtime/24.js");
      expect(after).toBe(before);
      const inline = fixture.theme_json === null ? null : JSON.parse(fixture.theme_json);
      const { roles } = resolveTokens(base, inline);
      expect(dynThemeCss(null, roles)).toBe(originalCss(null, roles));
    },
  );

  it("preserves the stylesheet of a resolved record with absent or empty shape settings", () => {
    expect(dynThemeCss(theme)).toBe(originalCss(theme));
    expect(dynThemeCss(withShape({}))).toBe(originalCss(theme));
  });
});

it("stores only the authored axes and rejects a bad PATCH without modifying the saved theme", async () => {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const patch = (body: unknown) => admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  const original = await kv.get(LEADGEN_THEMES_KV_KEY);
  const dyn = { shape: { radius_px: 0, border: "medium" } };
  expect((await patch({ dyn })).status).toBe(200);
  const saved = await kv.get(LEADGEN_THEMES_KV_KEY);
  expect(JSON.parse(saved!)[theme.id]).toEqual({ ...theme, dyn });
  const html = await shell(serveFunnelShell, assigned, await getThemeRecord(kv, theme.id));
  expect(html).toContain(radius + ":0px");
  expect(html).toContain(borderWidth + ":2px");
  expect((await patch({ name: theme.name })).status).toBe(200);
  expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(saved);
  const bad = await patch({ dyn: { shape: { corners: "soft", radius_px: 49 } } });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toMatchObject({ fields: { "dyn.shape.radius_px": expect.any(String) } });
  expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(saved);
  expect((await patch({ dyn: { shape: null } })).status).toBe(200);
  expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(original);
});
