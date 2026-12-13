import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { registerDynFrameProgressStyle, registerDynThemeTabSection } from "../src/admin/leadgen/dynamic/slots";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  computeTemplateApply, effectiveFrame, FRAME_PROGRESS_STYLES, FRAME_TEMPLATE_IDS,
  parseSavedFrameTemplateDefaults, validateFrameConfig, type EffectiveFrameConfig, type FrameConfig,
} from "../src/public/leadgen/designs/frames";
import { FUNNEL_DESIGNS, getFunnelDesign, type FunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, resolveTokens, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars, type ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynThemeGroup, type DynThemeGroupDef,
} from "../src/public/leadgen/dynamic/registry";
import { DYN_THEME_GROUP_KEYS } from "../src/public/leadgen/dynamic/shared/theme-groups";
import prodTheme from "./fixtures/banner-copy/prod-funnel-12-theme.json";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]); // Each test supplies its own lane registrations.
});
afterEach(__resetDynamicRegistryForTests);

const motion: DynThemeGroupDef = {
  lane: "f", key: "motion", defaults: { duration: 160, easing: "ease-out" },
  validate(value) {
    if (value && typeof value === "object" && "duration" in value &&
        (typeof value.duration !== "number" || value.duration < 0)) {
      return [{ path: "duration", code: "duration", message: "Enter a duration of zero milliseconds or more." }];
    }
    return [];
  },
  cssVars: ({ duration, easing }) => ({
    "--lg-dyn-motion-easing": String(easing),
    "--lg-dyn-motion-duration": `${duration}ms`,
  }),
};

function registerThemeGroups() {
  for (const key of DYN_THEME_GROUP_KEYS) {
    registerDynThemeGroup(key === "motion" ? motion : {
      lane: "f", key, defaults: { radius: "var(--lg-radius-md)" }, validate: () => [],
      cssVars: ({ radius }) => ({ [`--lg-dyn-${key}-radius`]: String(radius) }),
    });
  }
}

const navy: ThemeRecord = {
  id: "thm_navy", name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

// The Themes manager's three fixtures and new-theme default, the v3.1 stored
// Navy fixture, and the legacy and rich presets exercised by the P6 suite.
const legacy: ThemeRecord = {
  ...navy, id: "thm_legacy", name: "Legacy preset",
  controls: { field_height: "large", button_size: "l", corners: "pill" },
};
const records: ThemeRecord[] = [
  navy,
  { ...navy, id: "thm_bold-yellow", name: "Bold Yellow",
    roles: { ...navy.roles, brand_primary: "#13233B", page_bg: "#FFF7DE", text: "#14181F" } },
  { ...navy, id: "thm_minimal", name: "Minimal",
    roles: { ...navy.roles, brand_primary: "#232A34", accent: "#6B7486", page_bg: "#FFFFFF", card: "#F6F8FA", text: "#14181F" } },
  { ...navy, id: "thm_new-theme", name: "New theme", roles: { ...navy.roles, accent: "#2E6BB0", page_bg: "#FFFFFF" } },
  { ...navy, spacing: "cozy", roles: {
    brand_primary: "#0B5FFF", accent: "#AA3300", page_bg: "#F4F6F9", card: "#F9FAFC",
    text: "#101828", success: "#127A3B", error: "#B42318",
  } },
  legacy,
  { ...legacy, id: "thm_rich", name: "Rich preset",
    typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16, display_size: "xxl" },
    button_style: { fill: "soft", layout: "list", selected: "mark" } },
];

const inlineThemes: Array<ThemeJson | null> = [
  null, {}, prodTheme as ThemeJson,
  // The Insurissimo look and the section preview's inline theme.
  {
    palette: {
      brand_primary: "#0B6E4F", surface_wash: "#E3F4EC", border: "#C9DDD3",
      card_background: "#FBFFFD", text_primary: "#14213D", text_muted: "#4F5D75",
    },
    typography: { display: "poppins", body: "manrope" }, scales: { radius: "round" },
  },
  {
    version: 1, palette: { brand_primary: "#0B5FFF", accent: "#AA3300" },
    scales: { radius: "round" }, button_defaults: { background_role: "accent" },
  },
];

function legacyOutput(design: FunnelDesign, theme: ThemeJson | null, record?: ThemeRecord & ThemeRecordDyn) {
  const tokens = resolveTokens(design, record ? { theme_id: record.id } : theme, null, record);
  return { tokens: JSON.stringify(tokens), css: funnelChromeCss(tokens.design) };
}

describe("existing theme unchanged", () => {
  it.each(Object.entries(FUNNEL_DESIGNS))("%s resolves the same tokens and CSS bytes with registered groups", (_id, design) => {
    const inlineBefore = inlineThemes.map(theme => legacyOutput(design, theme));
    const recordsBefore = records.map(record => legacyOutput(design, null, record));
    registerThemeGroups();

    inlineThemes.forEach((theme, index) => expect(legacyOutput(design, theme)).toEqual(inlineBefore[index]));
    records.forEach((record, index) => {
      expect(legacyOutput(design, null, record), record.name).toEqual(recordsBefore[index]);
      const withMotion = { ...record, dyn: { motion: { duration: 0 } } };
      expect(legacyOutput(design, null, withMotion), record.name).toEqual(recordsBefore[index]);
    });
  });
});

describe("dynamic theme CSS", () => {
  it("emits nothing without a record or theme groups and exposes every resolved palette role for a record", () => {
    expect(dynThemeCss()).toBe("");
    const record = { ...navy, extra_roles: { button_primary_bg: "#123abc", text_muted: "invalid" },
      dyn: { retired: { duration: 0 } } };
    expect(dynThemeCssVars(record)).toEqual({});
    const css = dynThemeCss(record);
    const { roles } = resolveTokens(getFunnelDesign(), { theme_id: record.id }, null, record);
    for (const role of FUNNEL_TOKEN_ROLES) expect(css).toContain(`--lg-dyn-role-${role}:${roles[role]}`);
    expect(css).toContain("--lg-dyn-role-button_primary_bg:#123abc");
    expect(css).toContain(`--lg-dyn-role-page_background:${navy.roles.page_bg}`);
    expect(css).not.toContain("retired");
    expect(css).not.toContain("invalid");
  });

  it("applies defaults and authored overrides for each registered group and sorts variable names", () => {
    registerThemeGroups();
    expect(dynThemeCssVars(null)).toEqual(dynThemeCssVars(navy));
    expect(dynThemeCssVars(navy)["--lg-dyn-motion-duration"]).toBe("160ms");
    const record = { ...navy, dyn: { motion: { duration: 0 }, popups: { radius: "1rem" }, retired: { size: 6 } } };
    expect(dynThemeCss(record).split("}", 1)[0] + "}").toBe(
      ":root{--lg-dyn-card_look-radius:var(--lg-radius-md);--lg-dyn-checkout-radius:var(--lg-radius-md);" +
      "--lg-dyn-motion-duration:0ms;--lg-dyn-motion-easing:ease-out;--lg-dyn-popups-radius:1rem;" +
      "--lg-dyn-visuals-radius:var(--lg-radius-md)}",
    );
    expect(motion.defaults).toEqual({ duration: 160, easing: "ease-out" });
  });

  it("appends group rules in registration order with the same settings as their variables", () => {
    registerDynThemeGroup({ ...motion, key: "reveal", cssVars: () => ({}),
      css: value => `@keyframes reveal{to{animation-timing-function:${value.easing}}}` });
    registerDynThemeGroup({ ...motion, css: value =>
      `@media (prefers-reduced-motion:reduce){.moving{transition-duration:${value.duration}ms}}` });
    const css = dynThemeCss({ ...navy, dyn: { motion: { duration: 0 } } });
    expect(css).toContain("--lg-dyn-motion-easing:ease-out}@keyframes reveal{to{animation-timing-function:ease-out}}" +
      "@media (prefers-reduced-motion:reduce){.moving{transition-duration:0ms}}:root{--lg-dyn-role-");
  });
});

function themesApi() {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  function request(method: string, body?: unknown, id?: string) {
    return admin.request(`/api/admin/leadgen/themes${id ? `/${id}` : ""}`, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, env);
  }
  return { request, kv, env };
}

it("renders and initializes both registered sections of a theme tab in order and saves their settings independently", async () => {
  const { request, kv, env } = themesApi();
  const keys = ["toast", "popup"] as const;
  const titles = ["Toast <timing>", "Pop-up timing"];
  for (const [index, key] of keys.entries()) {
    registerDynThemeGroup({ ...motion, key });
    registerDynThemeTabSection({ lane: "f", tab: "popups", key, title: titles[index]!,
      render: (record: ThemeRecord & ThemeRecordDyn) =>
        `<input type="number" name="duration" value="${Number(record.dyn?.[key]?.duration)}">`,
      script: `window.sectionOrder.push('${key}');` });
  }
  const dyn = { toast: { duration: 20 }, popup: { duration: 30, easing: "linear" } };
  expect((await request("POST", { ...navy, dyn })).status).toBe(201);
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + navy.id, {}, env);
  expect(page.status).toBe(200);
  const doc = miniDocument(await page.text());
  expect(doc.querySelectorAll('[role="tab"]').map(tab => tab.textContent)).toEqual(["Colours", "Type", "Shapes", "Pop-ups"]);
  const panel = doc.getElementById("tm-panel-popups")!;
  expect(panel.querySelectorAll("h3").map(title => title.textContent)).toEqual(titles);
  const forms = panel.querySelectorAll("form");
  expect(forms.map(form => form.getAttribute("data-tm-dyn"))).toEqual(keys);
  expect(forms.map(form => form.querySelector("input")!.value)).toEqual(["20", "30"]);
  expect(doc.getElementById("tm-panel-motion")).toBeNull();
  const script = doc.querySelectorAll("script").map(node => node.textContent).find(body => body.includes(THEME_MGR_SCRIPT))!;
  const reload = vi.fn();
  const window = { sectionOrder: [], location: { hash: "", reload }, addEventListener: vi.fn() };
  runInNewContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), {
    document: doc, window, fetch: (url: string, init: RequestInit) => admin.request(url, init, env),
  });
  expect(window.sectionOrder).toEqual(keys);
  forms[1]!.querySelector("input")!.value = "0";
  forms[1]!.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(forms[1]!.getAttribute("data-dyn-values")!)).toMatchObject({ duration: 0 }));
  expect(reload).not.toHaveBeenCalled(); // contract C6, L8b-01
  expect(await getThemeRecord(kv, navy.id)).toEqual({ ...navy, dyn: { ...dyn, popup: { duration: 0, easing: "linear" } } });
});

describe("theme groups in the existing theme store", () => {
  it("keeps the stored JSON and GET shape of a theme with no dynamic settings", async () => {
    registerThemeGroups();
    const { request, kv } = themesApi();
    expect((await request("POST", navy)).status).toBe(201);
    expect((await request("PATCH", { name: navy.name }, navy.id)).status).toBe(200);
    expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(JSON.stringify({ [navy.id]: navy }));
    expect(await (await request("GET", undefined, navy.id)).json()).toEqual({ item: navy });
  });

  it("round-trips all five groups and merges and removes settings by group key", async () => {
    registerThemeGroups();
    const { request, kv } = themesApi();
    const dyn = {
      motion: { duration: 420, easing: "linear" }, popups: { radius: "1rem" },
      visuals: {}, checkout: {}, card_look: {},
    };
    expect((await request("POST", { ...navy, dyn })).status).toBe(201);
    expect(await (await request("GET")).json()).toEqual({ items: [{ ...navy, dyn }] });
    const retained = { popups: dyn.popups, visuals: {}, checkout: {}, card_look: {} };
    const updated = { ...navy, dyn: { motion: { duration: 0 }, ...retained } };
    expect((await request("PATCH", { dyn: { motion: { duration: 0 } } }, navy.id)).status).toBe(200);
    expect(await getThemeRecord(kv, navy.id)).toEqual(updated);
    expect(dynThemeCssVars(await getThemeRecord(kv, navy.id))["--lg-dyn-motion-easing"]).toBe("ease-out");

    expect((await request("PATCH", { dyn: { motion: null } }, navy.id)).status).toBe(200);
    expect(await (await request("GET", undefined, navy.id)).json()).toEqual({ item: { ...navy, dyn: retained } });
    expect((await request("PATCH", { name: "Renamed" }, navy.id)).status).toBe(200);
    expect(await getThemeRecord(kv, navy.id)).toEqual({ ...navy, name: "Renamed", dyn: retained });
    expect((await request("PATCH", { dyn: { popups: null, visuals: null, checkout: null, card_look: null } }, navy.id)).status).toBe(200);
    expect(await (await request("GET", undefined, navy.id)).json()).toEqual({ item: { ...navy, name: "Renamed" } });
  });

  it("adds a lane-defined group to a legacy theme and preserves it through unrelated edits", async () => {
    const { request, kv } = themesApi();
    expect((await request("POST", navy)).status).toBe(201);
    registerDynThemeGroup({
      ...motion, key: "custom_timer", cssVars: ({ duration }) => ({ "--lg-dyn-custom_timer-duration": `${duration}ms` }),
    });
    const dyn = { custom_timer: { duration: 200 } };
    expect((await request("PATCH", { dyn }, navy.id)).status).toBe(200);
    expect(dynThemeCssVars(await getThemeRecord(kv, navy.id))["--lg-dyn-custom_timer-duration"]).toBe("200ms");

    // A lane can retire. Editing another setting must still keep the authored data.
    __resetDynamicRegistryForTests();
    registerDynamicLanes([]);
    expect((await request("PATCH", { spacing: "compact" }, navy.id)).status).toBe(200);
    expect(await getThemeRecord(kv, navy.id)).toEqual({ ...navy, spacing: "compact", dyn });
  });

  it.each([
    [null, "dyn"], [[], "dyn"], [{ retired: {} }, "dyn.retired"], [{ motion: [] }, "dyn.motion"],
    [{ motion: null }, "dyn.motion"], [{ motion: { duration: -1 } }, "dyn.motion.duration"],
  ] as const)("rejects invalid group settings on create (%j)", async (dyn, path) => {
    registerThemeGroups();
    const { request, kv } = themesApi();
    const response = await request("POST", { ...navy, dyn });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ fields: { [path]: expect.any(String) } });
    expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBeNull();
  });

  it("reports each field error without applying any part of a rejected PATCH", async () => {
    registerThemeGroups();
    const { request, kv } = themesApi();
    const record = { ...navy, dyn: { popups: { radius: "1rem" } } };
    expect((await request("POST", record)).status).toBe(201);
    const before = await kv.get(LEADGEN_THEMES_KV_KEY);
    const response = await request("PATCH", {
      name: "Renamed", dyn: { popups: null, retired: null, motion: { duration: -1 } },
    }, navy.id);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ fields: {
      "dyn.retired": expect.stringContaining("isn't a recognised theme group"),
      "dyn.motion.duration": "Enter a duration of zero milliseconds or more.",
    } });
    expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(before);
  });
});

function renderFrame(frame: EffectiveFrameConfig) {
  return renderQuoteFrame({
    frame, effectiveTokens: resolveTokens(getFunnelDesign()), sectionsHtml: "", bannersMountHtml: "",
    sectionCount: 4, root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
}

describe("registered frame progress styles", () => {
  it("validates a saved style and renders its engine mount inside the configured progress region", () => {
    const raw: FrameConfig = { progress: { style: "milestones", align: "left", width: "full" } };
    expect(validateFrameConfig(raw).config).toBeNull();
    registerDynFrameProgressStyle({ lane: "f", key: "milestones", label: "Milestones" });
    expect(validateFrameConfig(raw)).toEqual({ config: raw, problems: [] });
    expect(validateFrameConfig({ progress: { style: "other" } }).problems[0]?.message).toContain("Milestones");
    const saved = parseSavedFrameTemplateDefaults(JSON.stringify(raw));
    expect(saved).not.toBeNull();
    const frame = effectiveFrame("centered", null, null, saved).frame;
    expect(effectiveFrame("centered", raw).frame).toEqual(frame);
    const html = renderFrame(frame);
    expect(html).toContain('lg-frame-progress--milestones lg-frame-progress--w-full');
    expect(html).toContain('data-frame-region="progress" style="margin-left:0;margin-right:auto">' +
      '<div class="lg-progress" data-lg-dyn-progress="milestones"></div></div>');
    expect(computeTemplateApply(null, frame).confirmations).toContain("Progress changes from a bar to Milestones.");
  });

  it.each(FRAME_TEMPLATE_IDS)("%s keeps every built-in progress style byte-identical", template => {
    const before = FRAME_PROGRESS_STYLES.map(style => renderFrame(effectiveFrame(template, { progress: { style } }).frame));
    for (const key of FRAME_PROGRESS_STYLES) registerDynFrameProgressStyle({ lane: "f", key, label: key });
    FRAME_PROGRESS_STYLES.forEach((style, index) => {
      const raw = { progress: { style } };
      expect(validateFrameConfig(raw)).toEqual({ config: raw, problems: [] });
      const html = renderFrame(effectiveFrame(template, raw).frame);
      expect(html).toBe(before[index]);
      expect(html).not.toContain("data-lg-dyn-progress");
    });
  });
});
