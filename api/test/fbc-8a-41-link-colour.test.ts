import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderLegacyShell, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { followTheme, FUNNEL_TOKEN_ROLES, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub, makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign();
const theme: ThemeRecord = {
  id: "thm_links", name: "Links",
  roles: { brand_primary: "#A00101", accent: "#F5B400", page_bg: "#1C1F2F", card: "#2A2D3E",
    text: "#FFFFFF", success: "#22B04B", error: "#E5484D" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const withLinks = (links: Record<string, unknown>) => ({ ...theme, dyn: { links } });

let linkedWordsCss: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.stubGlobal("window", {});
  ensureDynamicRegistered();
  ({ css: linkedWordsCss } = await vi.importActual<{ css: string }>("../src/public/leadgen/dynamic/l2/client/tick-box"));
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("accepts the fourteen theme roles and the theme palette's hex formats", () => {
  const links = dynThemeGroups().find(group => group.key === "links")!;
  expect(links.defaults).toEqual({});
  for (const colour of [...FUNNEL_TOKEN_ROLES, "#AbC", "#AbC8", "#FF6B6B", "#ff6b6bcc"]) {
    expect(links.validate({ colour }), colour).toEqual([]);
  }
});

it("rejects unknown fields and invalid colours and drops malformed stored colours from the stylesheet", () => {
  const links = dynThemeGroups().find(group => group.key === "links")!;
  for (const group of [null, [], "accent"]) expect(links.validate(group)).toMatchObject([{ path: "" }]);
  expect(links.validate({ colour: "accent", background: "error" })).toMatchObject([{ path: "background" }]);
  const absent = dynThemeCss(theme);
  expect(dynThemeCss(withLinks({}))).toBe(absent);
  for (const colour of ["", "#12345", "#ffzzff", "red", "var(--lg-primary)", "#abc;color:red", null, 4, ["accent"]]) {
    expect(links.validate({ colour })).toMatchObject([{ path: "colour" }]);
    expect(dynThemeCss(withLinks({ colour }))).toBe(absent);
  }
});

const root = { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 };
const richLink = (text: string) => `<em><a href="/details">${text}</a></em>`;
const frame = effectiveFrame({
  template: "centered",
  header: { cta: { enabled: true, label: "Call", href: "/call", tel: null } },
  free_text: [{ id: "details", slot: "above_section", blocks: [
    { type: "heading", html: richLink("Frame heading") }, { type: "paragraph", html: richLink("Frame paragraph") },
    { type: "list", items: [richLink("Frame list")] },
  ] }],
  footer: { enabled: true, show_on: "all", blocks: [
    { type: "heading", html: richLink("Footer heading") }, { type: "about_paragraph", html: richLink("Footer paragraph") },
    { type: "disclosure", html: richLink("Footer disclosure") }, { type: "list", items: [richLink("Footer list")] },
    { type: "link_row", links_source: "manual", links: [{ label: "Privacy", href: "/privacy" }] },
    { type: "socials", socials: [{ platform: "Social", url: "https://social.example" }] },
  ] },
}).frame;
const sectionsHtml = '<section data-lg-section><a data-l2-link="" href="/terms">Terms</a>' +
  '<button data-l2-link="notice" type="button">Notice</button><a class="lg-banner" href="/offer">Offer</a>' +
  '<button data-l9-skip>Skip</button></section>';

function textColours(record: ThemeRecord, composed = true) {
  const tokens = resolveTokens(base, null, { palette: { accent: "#45B7D1" } }, record);
  const markup = composed
    ? renderQuoteFrame({ root, frame, effectiveTokens: tokens, sectionsHtml, bannersMountHtml: "", sectionCount: 1 })
    : renderLegacyShell({ ...root, designId: base.id, sectionsHtml, bannersMountHtml: "" });
  const roles = composed ? tokens.roles : resolveTokens(base).roles;
  const dynamic = dynThemeCss(record, roles);
  // The paint helper takes one flat rule per line and a tag selector for the document root.
  const rules = (dynamic.match(/[^{}]+\{[^{}]*\}/g) ?? []).map(rule => rule.trim().replace(/^:root\{/, "html{"));
  const design = composed ? tokens.design : base;
  const [desktopChrome] = funnelChromeCss(design, `[data-funnel-design="${base.id}"]`, { frameRegions: composed }).split("\n@media");
  const page = visiblePage([...rules, desktopChrome, linkedWordsCss].join("\n"), `<html>${markup}</html>`);
  return new Map(page.visible.map(({ el, style }) => [el.text, style.get("color")?.value]));
}

it.each([
  ["#FF6B6B", "#FF6B6B"], ["accent", "#45B7D1"],
])("paints only linked words, their pop-up buttons and rich-text links for %s", (colour, expected) => {
  const saved = withLinks({ colour });
  expect(followTheme(resolveTokens(base, null, null, saved))).toBe(true);
  const before = textColours(theme);
  const after = textColours(saved);
  expect(before.get("Terms")).toBe(theme.roles.brand_primary);
  expect(before.get("Notice")).toBe(theme.roles.brand_primary);
  for (const text of ["Call", "Privacy", "Social", "Offer", "Skip"]) expect(after.has(text), text).toBe(true);
  const changed = [...after].filter(([text, ink]) => before.get(text) !== ink);
  expect(Object.fromEntries(changed)).toEqual(Object.fromEntries([
    "Terms", "Notice", "Frame heading", "Frame paragraph", "Frame list",
    "Footer heading", "Footer paragraph", "Footer disclosure", "Footer list",
  ].map(text => [text, expected])));
});

it("keeps the linked-words pack colour when the frame cannot be composed", () => {
  const before = textColours(theme, false);
  expect(before.get("Terms")).toBe(resolveTokens(base).roles.brand_primary);
  expect(textColours(withLinks({ colour: "#FF6B6B" }), false)).toEqual(before);
});

it("serves the link stylesheet when the saved colour is the page's only dynamic setting", async () => {
  const id = "0".repeat(26);
  const resolved = makeResolved([{ public_id: "lgs_" + id, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  resolved.quote.public_id = "lgq_" + id;
  resolved.funnel.theme_json = JSON.stringify({ theme_id: theme.id });
  resolved.funnel.frame_config_json = JSON.stringify({ template: "centered", free_text: [{
    id: "details", slot: "above_section", blocks: [{ type: "paragraph", html: richLink("Read more") }],
  }] });
  const env = buildEnv(makeFakeDb().db);
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  let record: ThemeRecord = theme;
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "links.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: record, clickEvents: false } });
  });
  const before = await (await app.request("/lg", {}, env)).text();
  expect(before).toContain("/lg/runtime/23.js");
  expect(before).not.toContain('id="lg-dyn-theme"');
  record = withLinks({ colour: "#FF6B6B" });
  const after = await (await app.request("/lg", {}, env)).text();
  expect(after).toContain(richLink("Read more"));
  expect(after.match(/<style id="lg-dyn-theme">([\s\S]*?)<\/style>/)?.[1]).toContain("#FF6B6B");
});

it("saves, preserves and clears just the link colour through the theme PATCH route", async () => {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  const original = { ...theme, dyn: { shape: { corners: "soft" } } };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: original }));
  const write = vi.spyOn(kv, "put");
  const patch = (body: unknown) => admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  expect((await patch({ name: theme.name })).status).toBe(200);
  expect((await patch({ dyn: { links: {} } })).status).toBe(400);
  expect(write).not.toHaveBeenCalled();
  for (const colour of ["#FF6B6B", "accent"]) {
    expect((await patch({ dyn: { links: { colour } } })).status).toBe(200);
    const saved = await getThemeRecord(kv, theme.id);
    expect(saved).toEqual({ ...original, dyn: { ...original.dyn, links: { colour } } });
    write.mockClear();
    expect((await patch({ name: theme.name })).status).toBe(200);
    const bad = await patch({ dyn: { links: { colour: "brand" } } });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ fields: { "dyn.links.colour": expect.any(String) } });
    expect(write).not.toHaveBeenCalled();
  }
  expect((await patch({ dyn: { links: null } })).status).toBe(200);
  expect(await getThemeRecord(kv, theme.id)).toEqual(original);
});
