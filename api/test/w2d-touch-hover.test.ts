// W2-D: on phones the answer under the finger on the next screen looked picked,
// because the answer hover looks also apply to a touch (a tap leaves :hover on
// the spot touched). A dyn page keeps those looks for devices that really hover;
// a classic page is served byte-for-byte as before.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Env } from "../src/env";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { __resetDynamicRegistryForTests, registerDynamicLanes, registerDynThemeGroup } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const siteId = "hover-test";
const origin = "https://hover-test.example";
const id = (prefix: string, n = 1) => prefix + "_" + String(n).padStart(26, "0");
const yesNo = { type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean" };
const cards = { type: "IconCardAnswerGrid", question_id: "q2", question_key: "c", internal_field: "c", answer_type: "string",
  props: { options: [{ value: "a", label: "A", icon: "home" }, { value: "b", label: "B", icon: "car" }] } };
const scope = '[data-funnel-design="default-funnel"]';
const answerHover = `${scope} .lg-btn.lg-btn-answer:hover{`;
const cardHover = `${scope} .lg-card:hover{`;

let db: SqliteDb;
let env: Env;
let store: Map<string, string>;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb();
  addSite(db, siteId, "Hover Test", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(siteId, new URL(origin).hostname);
  env = sqliteEnv(db);
  env.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  const memory = makeKvStub();
  store = memory.store;
  env.CACHE = Object.assign(memory.kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Walk', 'quote_funnel', '["life"]', 'active')`).run(id("lgq"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'walk')").run(siteId);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Walk', 'active', NULL)`).run(id("lgf"));
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'q', 'quote_funnel', 'life', 'Headline', ?)`).run(id("lgs"), JSON.stringify({ components: [yesNo, cards] }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
});

afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

async function chromeCss(): Promise<{ html: string; css: string }> {
  const response = await leadgenPublicRouter.request(origin + "/lg/walk", {}, env);
  expect(response.status).toBe(200);
  const html = [...store].find(([key]) => key.startsWith("lg-shell:"))![1];
  const styles = parseHtml(html).querySelectorAll("head style").filter(style => !style.getAttribute("id"));
  return { html, css: styles.map(style => style.textContent).join("") };
}

it("keeps the answer hover looks unconditional on a classic page", async () => {
  const { html, css } = await chromeCss();
  expect(html).not.toContain("/lg/runtime/dyn/");
  expect(css).toContain(answerHover);
  expect(css).toContain(cardHover);
  expect(css).not.toContain("@media (hover:hover)");
});

it("draws the answer hover looks only on devices that hover on a dyn page", async () => {
  registerDynThemeGroup({ lane: "f", key: "motion", defaults: {}, validate: () => [], cssVars: () => ({}) });
  const theme = {
    id: "thm_walk", name: "Walk",
    roles: { brand_primary: "#1B3A5C", accent: "#123456", page_bg: "#F0F0F0", card: "#FFFFFF", text: "#101010",
      success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { motion: {} },
  };
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 1").run(JSON.stringify({ theme_id: theme.id }));
  await env.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const { html, css } = await chromeCss();
  expect(html).toContain("/lg/runtime/dyn/");
  expect(css).toContain("@media (hover:hover){" + answerHover);
  expect(css).toContain("@media (hover:hover){" + cardHover);
  // Selected answers keep their look on every device.
  expect(css).toMatch(/\s\[data-funnel-design="default-funnel"\] \.lg-btn\.lg-btn-answer\[aria-checked="true"\]/);
  // Only these two rules moved: no other hover look is touched.
  const bare = css.replace(/@media \(hover:hover\)\{([^{}]*\{[^{}]*\})\}/g, "$1");
  expect(css.length - bare.length).toBe(2 * "@media (hover:hover){}".length);
});
