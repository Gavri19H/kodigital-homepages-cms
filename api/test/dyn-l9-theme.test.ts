import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { FUNNEL_TOKEN_ROLE_LABELS, FUNNEL_TOKEN_ROLES, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, type ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { __resetDynamicRegistryForTests, dynThemeGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_walking", name: "Walking",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

const defaults = { plans: "cards", selected: "outline", badge: "accent", crossed: "strike_muted", crossed_colour: "error" };
const authored = { plans: "tabs", selected: "tick", badge: "success", crossed: "strike_colour", crossed_colour: "text_muted" };
const defaultVars = {
  "--lg-dyn-checkout-plans": "cards",
  "--lg-dyn-checkout-selected": "outline",
  "--lg-dyn-checkout-badge": "var(--lg-dyn-role-accent)",
  "--lg-dyn-checkout-crossed": "strike_muted",
  "--lg-dyn-checkout-crossed-colour": "var(--lg-dyn-role-error)",
};
const roleOptions = FUNNEL_TOKEN_ROLES.map(role => [role, FUNNEL_TOKEN_ROLE_LABELS[role]]);
const fields = [
  { key: "plans", label: "Plan cards", options: [["cards", "Cards"], ["list", "List"], ["tabs", "Tabs"]] },
  // contract plan-picked-circle, L9a-31
  { key: "selected", label: "Selected plan", options: [
    ["outline", "Outline"], ["filled", "Filled"], ["tick", "Tick"], ["circle_left", "Circle on the left"],
  ] },
  { key: "badge", label: "Badge colour", options: roleOptions },
  { key: "crossed", label: "Crossed price", options: [
    ["strike", "Struck through"], ["strike_muted", "Struck through, muted"], ["strike_colour", "Struck through in a colour"],
  ] },
  { key: "crossed_colour", label: "Crossed price colour", options: roleOptions },
] as const;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function checkoutGroup() {
  const group = dynThemeGroups().find(group => group.lane === "l9" && group.key === "checkout");
  if (!group) throw new Error("The Checkout theme group is missing.");
  return group;
}

async function storedTheme(record: ThemeRecord & ThemeRecordDyn = theme, db = makeFakeDb().db) {
  const { kv } = makeKvStub();
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  return buildEnv(db, kv);
}

function patchTheme(env: Env, body: unknown) {
  return admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
}

it("emits five Checkout properties and fills an authored group from its defaults", () => {
  const group = checkoutGroup();
  expect(group.defaults).toEqual(defaults);
  expect(group.cssVars(group.defaults)).toEqual(defaultVars);
  expect(group.validate({})).toEqual([]);
  const record = { ...theme, dyn: { checkout: { plans: "list" } } };
  const css = dynThemeCss(record);
  for (const [key, value] of Object.entries({ ...defaultVars, "--lg-dyn-checkout-plans": "list" })) {
    expect(css).toContain(key + ":" + value);
  }
  expect(css).toContain("--lg-dyn-role-accent:" + theme.roles.accent);
  expect(css).toContain("--lg-dyn-role-error:" + theme.roles.error);
  expect(record.dyn.checkout).toEqual({ plans: "list" });
});

it.each(fields)("accepts every $label choice and gives a field error for other values", ({ key, options }) => {
  const group = checkoutGroup();
  const property = "--lg-dyn-checkout-" + key.replace("_", "-");
  for (const [value] of options) {
    const saved = { [key]: value };
    expect(group.validate(saved)).toEqual([]);
    const expected = key === "badge" || key === "crossed_colour" ? `var(--lg-dyn-role-${value})` : value;
    expect(group.cssVars(saved)[property]).toBe(expected);
  }
  for (const bad of ["unknown", "constructor", "", null, false, 1, ["list"], {}]) {
    expect(group.validate({ [key]: bad })).toEqual([{
      path: key, code: expect.any(String), message: expect.stringMatching(/^Choose .+\.$/),
    }]);
  }
});

it("rejects malformed groups and unknown fields, and renders defaults for unreadable choices", () => {
  const group = checkoutGroup();
  for (const value of [null, false, [], "list"]) {
    expect(group.validate(value)).toMatchObject([{ path: "", message: "Enter the Checkout style settings as a group." }]);
  }
  expect(group.validate({ other: true })).toMatchObject([{ path: "other", message: expect.stringMatching(/setting\.$/) }]);
  expect(group.cssVars({ badge: "missing", crossed: false, crossed_colour: "unknown" })).toEqual(defaultVars);
});

it("keeps legacy JSON exact, persists only the authored settings and rejects a bad PATCH atomically", async () => {
  const env = await storedTheme();
  const previous = await env.CACHE.get(LEADGEN_THEMES_KV_KEY);
  expect((await patchTheme(env, { name: theme.name })).status).toBe(200);
  expect(await env.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(previous);

  const dyn = { checkout: { plans: "list" } };
  const saved = await patchTheme(env, { dyn });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ item: { ...theme, dyn } });
  const bytes = await env.CACHE.get(LEADGEN_THEMES_KV_KEY);
  expect(JSON.parse(bytes!)).toEqual({ [theme.id]: { ...theme, dyn } });

  const bad = await patchTheme(env, { dyn: { checkout: { plans: "tabs", crossed_colour: "red" } } });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toMatchObject({ fields: { "dyn.checkout.crossed_colour": "Choose a theme colour for the crossed price." } });
  expect(await env.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(bytes);
});

it.each([
  { name: "existing", record: theme, selected: defaults },
  { name: "partly styled", record: { ...theme, dyn: { checkout: { plans: "list" } } }, selected: { ...defaults, plans: "list" } },
  { name: "fully styled", record: { ...theme, dyn: { checkout: authored } }, selected: authored },
])("shows five labelled Checkout selects for the $name theme", async ({ record, selected }) => {
  const env = await storedTheme(record);
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const doc = parseHtml(await page.text());
  const tab = doc.querySelector('[role="tab"][data-tm-tab="checkout"]')!;
  expect(tab.textContent).toBe("Checkout");
  const panel = doc.querySelector("#" + tab.getAttribute("aria-controls"))!;
  expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
  const form = panel.querySelector('form[data-tm-dyn="checkout"]')!;
  expect(form.querySelector("p")?.textContent).toBe("Every Checkout part uses these unless the part chooses its own look.");
  expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Save");
  expect(form.querySelectorAll("select").map(el => el.getAttribute("name"))).toEqual(fields.map(field => field.key));
  for (const { key, label, options } of fields) {
    const select = form.querySelector(`select[name="${key}"]`)!;
    expect(form.querySelector(`label[for="${select.id}"]`)?.textContent).toBe(label);
    expect(select.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual(options);
    expect(select.querySelectorAll("option[selected]").map(option => option.value)).toEqual([selected[key]]);
  }
  expect(await env.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(JSON.stringify({ [theme.id]: record }));
});

it("submits all five selects through the theme manager and saves their flat values in KV", async () => {
  const env = await storedTheme();
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  expect(document.querySelectorAll("script").some(node => node.textContent.includes(THEME_MGR_SCRIPT))).toBe(true);
  const reload = vi.fn();
  const send = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  runInNewContext(THEME_MGR_SCRIPT, { document, fetch: send, window: { location: { hash: "", reload } } });
  const form = document.querySelector('form[data-tm-dyn="checkout"]')!;
  for (const { key } of fields) form.querySelector(`select[name="${key}"]`)!.value = authored[key];
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!)).toEqual(authored));
  expect(reload).not.toHaveBeenCalled(); // contract C6, L8b-01
  const dyn = { checkout: authored };
  // contract C6, L8b-01
  await vi.waitFor(() => expect(send.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST"]));
  const [url, init] = send.mock.calls[0]!;
  expect(url).toBe("/api/admin/leadgen/themes/" + theme.id);
  expect(init.method).toBe("PATCH");
  expect(JSON.parse(String(init.body))).toEqual({ dyn });
  expect(JSON.parse((await env.CACHE.get(LEADGEN_THEMES_KV_KEY))!)).toEqual({ [theme.id]: { ...theme, dyn } });
});

it("serves identical plain quote bytes with and without L9, and adds the defaults to a dynamic shell", async () => {
  const sqlite = createDb();
  onTestFinished(() => sqlite.close());
  const env = await storedTheme(theme, sqliteEnv(sqlite).DB);
  env.EDGE_INNER = "1"; // Render each comparison from the same rows with the shell cache bypassed.
  const site = "checkout-style-test";
  const host = site + ".example";
  addSite(sqlite, site, "Walking", "health");
  const db = env.DB;
  const note = { type: "TextBlock", question_id: "goal", props: { role: "body", text: "Your walking goal" } };
  await db.batch([
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").bind(site, host),
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Walking', 'quote_funnel', '["life"]', 'active')`).bind(mintPublicId("quote")),
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'walk')").bind(site),
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json)
      VALUES (1, ?, 1, 'Walking', 'active', ?)`).bind(mintPublicId("funnel"), JSON.stringify({ theme_id: theme.id })),
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).bind(mintPublicId("funnel_variant")),
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Goal', 'quote_funnel', 'life', 'Goal', ?)`).bind(mintPublicId("section"), JSON.stringify({ components: [note] })),
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, ?)").bind(0),
  ]);
  async function shell() {
    const response = await leadgenPublicRouter.request("https://" + host + "/lg/walk", {}, env);
    expect(response.status).toBe(200);
    return response.text();
  }
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  const plain = await shell();
  expect(plain).toContain(note.props.text);
  expect(plain).not.toContain('id="lg-dyn-theme"');
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l9]);
  expect(await shell()).toBe(plain);

  await db.prepare("UPDATE leadgen_sections SET display_mode = ? WHERE id = 1").bind("popup").run();
  const style = parseHtml(await shell()).querySelector("style#lg-dyn-theme")!;
  for (const [property, value] of Object.entries(defaultVars)) expect(style.textContent).toContain(property + ":" + value);
  expect(await env.CACHE.get(LEADGEN_THEMES_KV_KEY)).toBe(JSON.stringify({ [theme.id]: theme }));
});
