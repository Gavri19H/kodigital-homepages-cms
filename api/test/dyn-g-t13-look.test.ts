// T13 GAP-W3 (walkfit-build-plan.md section 6): "The returning visitor's paywall in a light
// look (#f7f6f3 page, white header; first visit is dark #1c1f2f)". Quote > Themes >
// "Use this other theme when <rule>": a picked saved theme and picked rule rows. The
// journey below runs the real Themes card script against the real admin route, the
// real public shell and the built l1-look pack on that shell's markup.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LOOK_PANEL_SCRIPT } from "../src/admin/leadgen/dynamic/l1/look-panel";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { L1_LOOK_PACK, lookArea, projectLook, RETURNING_FIELD, validateLook } from "../src/public/leadgen/dynamic/l1/look";
import { LOOK_WAIT_ATTR } from "../src/public/leadgen/dynamic/l1/look-shell";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const record = (id: string, name: string, page: string, card: string, text: string): ThemeRecord => ({
  id, name,
  roles: { brand_primary: "#2F6FED", accent: "#F5C518", page_bg: page, card, text, success: "#0E7C3A", error: "#E5484D" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
});
// The two walk-fit paywall looks (A2/m390/052-b dark, A2/m390-resume/R001-b light).
const dark = record("thm_walkfit_dark", "Walk-fit dark", "#1C1F2F", "#262A3D", "#FFFFFF");
const light = record("thm_walkfit_light", "Walk-fit light", "#F7F6F3", "#FFFFFF", "#1A1F36");
const returningRule = { v: 1, theme_id: light.id, when: { match: "all", conditions: [{ when: RETURNING_FIELD, op: "eq", value: "yes" }] } };
const endpoint = "/api/admin/leadgen/dyn/l1/look?quote_id=1";
const host = "walkfit-look.example";

async function seed() {
  const sqlite = createDb();
  onTestFinished(() => sqlite.close());
  const env = sqliteEnv(sqlite);
  const { kv } = makeKvStub();
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [dark.id]: dark, [light.id]: light }));
  env.CACHE = kv;
  env.EDGE_INNER = "1"; // Render every shell from the rows, with the shell cache bypassed.
  addSite(sqlite, "walkfit-look", "Walk-fit", "health");
  const db = env.DB;
  const note = { type: "TextBlock", question_id: "goal", props: { role: "body", text: "Your plan is ready!" } };
  await db.batch([
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").bind("walkfit-look", host),
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Walk-fit', 'quote_funnel', '["life"]', 'active')`).bind(mintPublicId("quote")),
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'walk')").bind("walkfit-look"),
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json)
      VALUES (1, ?, 1, 'Walk-fit', 'active', ?)`).bind(mintPublicId("funnel"), JSON.stringify({ theme_id: dark.id })),
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).bind(mintPublicId("funnel_variant")),
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Paywall', 'quote_funnel', 'life', 'Paywall', ?)`).bind(mintPublicId("section"), JSON.stringify({ components: [note] })),
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, ?)").bind(0),
  ]);
  async function shell() {
    const response = await leadgenPublicRouter.request("https://" + host + "/lg/walk", {}, env);
    expect(response.status).toBe(200);
    return response.text();
  }
  const send = (url: string, init: RequestInit = {}) => admin.request(url, init, env);
  const put = (look: unknown) => send(endpoint, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ look }) });
  const stored = async () => (await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'look'")
    .first<{ json: string }>())?.json;
  return { env, shell, send, put, stored };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1]);
  vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({ site_id: siteId, cache_keys_deleted: 0 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
});

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

// The built l1-look pack on the served shell's own markup; `extra` stands in for other packs' rule values.
async function openShell(html: string, store = memoryStorage(), extra: Record<string, unknown> = {}, configOverride?: unknown) {
  const document = miniDocument(html);
  // The hydration engine inside the dynamic engine waits for DOMContentLoaded; this test boots the registry itself.
  document.readyState = "loading";
  const config = configOverride ?? JSON.parse(document.getElementById("lg-config")!.textContent);
  const window = new EventTarget();
  Object.defineProperty(window, "localStorage", { get: () => store });
  const sandbox = createContext({ window, document, CustomEvent, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, console });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  runInContext(LG_DYN_PACKS[L1_LOOK_PACK]!.js, sandbox);
  runtime.register("other", { ruleValue: (field: string) => extra[field] });
  const waiting = () => document.documentElement.hasAttribute(LOOK_WAIT_ATTR);
  runtime.c("boot", { config, answers: () => ({}), current: () => 0, sectionEl: () => null });
  const waitedDuringBoot = waiting();
  await Promise.resolve();
  const media = (look: string) => document.querySelectorAll(`style[data-lg-look="${look}"]`)
    .map(style => (style as MiniNode & { media?: string }).media ?? style.getAttribute("media") ?? "all");
  return { waitedDuringBoot, waiting: waiting(), base: media("base"), alt: media("alt"), store };
}

describe("T13 W3 look settings", () => {
  it("validates picked settings and publishes only what the page reads", () => {
    expect(validateLook(returningRule)).toEqual([]);
    expect(lookArea.packs).toEqual(["l1-look"]);
    const range = { when: "age", op: "range", from: 20, to: 40, value: "dropped" };
    expect(projectLook({ ...returningRule, when: { match: "any", conditions: [range] } }))
      .toEqual({ theme_id: light.id, when: { match: "any", conditions: [{ when: "age", op: "range", from: 20, to: 40 }] } });
    const codes = (value: unknown) => validateLook(value).map(issue => issue.code);
    expect(codes({ ...returningRule, theme_id: "" })).toEqual(["invalid_look_theme"]);
    expect(codes({ ...returningRule, when: { match: "all", conditions: [] } })).toEqual(["invalid_look_rule"]);
    expect(codes({ ...returningRule, when: { match: "some", conditions: returningRule.when.conditions } })).toEqual(["invalid_look_match"]);
    expect(codes({ ...returningRule, when: { match: "all", conditions: [{ when: RETURNING_FIELD, op: "like", value: "y" }] } }))
      .toEqual(["invalid_look_op"]);
    expect(codes({ ...returningRule, css: "body{}" })).toEqual(["unknown_look_setting"]);
    expect(projectLook({ ...returningRule, theme_id: "" })).toBeUndefined();
  });
});

describe("T13 W3 Themes card -> admin route -> public shell -> l1-look pack", () => {
  it("is off by default: an existing quote's shell is byte-identical with the lane registered", async () => {
    const quote = await seed();
    __resetDynamicRegistryForTests();
    registerDynamicLanes([]);
    const plain = await quote.shell();
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, l1]);
    const withLane = await quote.shell();
    expect(withLane).toBe(plain);
    expect(withLane).not.toContain("data-lg-look");
    expect(withLane).not.toContain(LOOK_WAIT_ATTR);
  });

  it("builds the returning-visitor rule by picking, serves both looks and shows the light one to a returning visitor", async () => {
    const quote = await seed();
    const before = await quote.shell();
    const page = miniDocument(`<div id="lg-quote-editor" data-quote-id="1"></div>${renderThemesTabPanel(false)}`);
    const card = page.querySelector("[data-lg-look-panel]")!;
    runInNewContext(LOOK_PANEL_SCRIPT, { document: page, fetch: quote.send, Promise, JSON });
    const named = (name: string, root: MiniNode = card) => root.querySelector(`[name="${name}"]`)!;
    const save = card.querySelector("[data-lg-look-save]")!;
    expect(save.hasAttribute("disabled")).toBe(true);
    await vi.waitFor(() => expect(named("look_theme").querySelectorAll("option")).toHaveLength(3));
    expect(save.disabled).toBe(false);
    expect(named("look_theme").querySelectorAll("option").map(option => option.textContent))
      .toEqual(["Choose a theme", "Walk-fit dark", "Walk-fit light"]);
    expect(card.querySelector("[data-lg-look-body]")!.hidden).toBe(true);
    named("look_on").checked = true;
    named("look_on").fire("change");
    const row = card.querySelector("[data-lg-look-rule]")!;
    expect(named("rule_field", row).querySelectorAll("option").map(option => option.textContent)).toContain("Returning visitor");
    named("look_theme").value = light.id;
    named("rule_field", row).value = RETURNING_FIELD;
    named("rule_field", row).fire("change");
    expect(named("rule_value", row).querySelectorAll("option").map(option => option.textContent)).toEqual(["Yes", "No"]);
    named("rule_value", row).value = "0";
    save.click();
    const status = card.querySelector("[data-lg-look-status]")!;
    await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
    expect(JSON.parse((await quote.stored())!)).toEqual(returningRule);

    const html = await quote.shell();
    expect(html).not.toBe(before);
    expect(html).toContain(`<html lang="en" data-pt="quote" ${LOOK_WAIT_ATTR}>`);
    expect(html).toContain(`/lg/runtime/dyn/${LG_DYN_PACKS[L1_LOOK_PACK]!.file}`);
    const doc = miniDocument(html);
    const base = doc.querySelectorAll('style[data-lg-look="base"]');
    const alt = doc.querySelectorAll('style[data-lg-look="alt"]');
    expect(base.map(style => style.id)).toEqual(["lg-dyn-theme", ""]);
    expect(alt.map(style => style.getAttribute("media"))).toEqual(["not all"]);
    expect(base[1]!.textContent).toMatch(/#1c1f2f/i);
    expect(base[1]!.textContent).not.toMatch(/#f7f6f3/i);
    expect(alt[0]!.textContent).toMatch(/#f7f6f3/i);
    expect(alt[0]!.textContent).not.toMatch(/#1c1f2f/i);
    const config = JSON.parse(doc.getElementById("lg-config")!.textContent);
    expect(config.dyn.quote.look).toEqual({ theme_id: light.id, when: returningRule.when });

    // First visit: the dark theme stays; the page was transparent until the decision.
    const store = memoryStorage();
    const first = await openShell(html, store);
    expect(first.waitedDuringBoot).toBe(true);
    expect(first).toMatchObject({ waiting: false, base: ["all", "all"], alt: ["not all"] });
    // The same browser opens the quote again: the light theme replaces the dark one.
    const again = await openShell(html, store);
    expect(again).toMatchObject({ waiting: false, base: ["not all", "not all"], alt: ["all"] });

    // Turning the rule off restores the exact shell bytes.
    expect((await quote.put(null)).status).toBe(200);
    expect(await quote.stored()).toBeUndefined();
    expect(await quote.shell()).toBe(before);
  });

  it("refuses a theme or field that was not offered and lists each issue", async () => {
    const quote = await seed();
    type Issues = { issues: Array<{ code: string }> };
    const unknownTheme = await quote.put({ ...returningRule, theme_id: "thm_missing" });
    expect(unknownTheme.status).toBe(400);
    expect((await unknownTheme.json() as Issues).issues.map(issue => issue.code)).toEqual(["unknown_look_theme"]);
    const typed = await quote.put({ ...returningRule, when: { match: "all", conditions: [{ when: "typed_field", op: "eq", value: "x" }] } });
    expect(typed.status).toBe(400);
    expect((await typed.json() as Issues).issues.map(issue => issue.code)).toEqual(["unknown_look_field"]);
    expect(await quote.stored()).toBeUndefined();
    const read = await (await quote.send(endpoint)).json() as {
      look: unknown; themes: unknown; rule_fields: Array<{ internal_field: string }>;
    };
    expect(read.look).toBeNull();
    expect(read.themes).toEqual([{ id: dark.id, name: dark.name }, { id: light.id, name: light.name }]);
    expect(read.rule_fields.map(field => field.internal_field)).toContain(RETURNING_FIELD);
  });

  it("evaluates other packs' fields like a show-when rule (walk-fit: came back from payment without paying)", async () => {
    const quote = await seed();
    expect((await quote.put(returningRule)).status).toBe(200);
    const html = await quote.shell();
    const config = JSON.parse(miniDocument(html).getElementById("lg-config")!.textContent);
    config.dyn.quote.look.when = { match: "all", conditions: [{ when: "dyn:l9:back_from_payment", op: "eq", value: "yes" }] };
    const back = await openShell(html, memoryStorage(), { "dyn:l9:back_from_payment": "yes" }, config);
    expect(back).toMatchObject({ waiting: false, alt: ["all"] });
    const first = await openShell(html, memoryStorage(), { "dyn:l9:back_from_payment": "no" }, config);
    expect(first).toMatchObject({ waiting: false, alt: ["not all"], base: ["all", "all"] });
  });
});
