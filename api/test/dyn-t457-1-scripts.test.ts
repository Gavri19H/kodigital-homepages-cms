import { parse } from "postcss";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { computedStyle, parseDom, type Rule } from "./helpers/leadgen-visible-paint";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

// The default rows reproduce the pristine classic-shell fixture.
const question = {
  type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean",
};

async function serveShell(components: Record<string, unknown>[] = [question], themeEnter?: "none") {
  const db = createDb();
  onTestFinished(() => db.close());
  const env = sqliteEnv(db);
  env.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  const { kv, store } = makeKvStub();
  env.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });

  const site = "shell-test";
  const host = site + ".example";
  const id = (prefix: string) => prefix + "_" + "1".padStart(26, "0");
  addSite(db, site, "Shell Test", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, host);
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active')`).run(id("lgq"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'legacy')").run(site);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (1, ?, 1, 'Life', 'active')`).run(id("lgf"));
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
  if (themeEnter) {
    const theme = {
      id: "thm_motion", name: "Motion", dyn: { motion: { enter: themeEnter } },
      roles: { brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FAF4EC",
        text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    };
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 1").run(JSON.stringify({ theme_id: theme.id }));
    await env.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  }
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'f', 'quote_funnel', 'life', 'Headline f', ?)`).run(id("lgs"), JSON.stringify({ components }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();

  const response = await leadgenPublicRouter.request("https://" + host + "/lg/legacy", {}, env);
  expect(response.status).toBe(200);
  const cached = [...store].filter(([key]) => key.startsWith("lg-shell:"));
  expect(cached).toHaveLength(1);
  return { served: await response.text(), pristine: cached[0]![1] };
}

// The visitor has scripting enabled and no reduced-motion preference, but the
// pack has yet to run. Include the applicable media rules in the static cascade.
function firstPaintRules(styles: string[]): Rule[] {
  const rules: Rule[] = [];
  for (const css of styles) {
    parse(css).walkRules(rule => {
      const parent = rule.parent;
      if (parent?.type !== "root" && !(parent?.type === "atrule" && parent.name === "media" &&
        ["(scripting: enabled)", "(scripting: enabled) and (prefers-reduced-motion: no-preference)"].includes(parent.params))) return;
      const decls = new Map<string, string>();
      rule.walkDecls(/^(opacity|display|visibility)$/, decl => {
        decls.set(decl.prop, decl.value + (decl.important ? " !important" : ""));
      });
      if (decls.size) rules.push({ selectors: rule.selectors, decls });
    });
  }
  return rules;
}
import { describe } from "vitest";
import { notEs5 } from "./helpers/dyn-t344-es5";
import { nativeHostScripts } from "../src/admin/leadgen/inspector/native-host";
import { renderInspectorV2, inspectorClientScriptServed } from "../src/admin/leadgen/inspector/engine";

describe("piece 2", () => {
  it("T457.7-18 S0:BUCKET-NEW-CODE whole Bucket inspector", () => {
    const code = nativeHostScripts("traffic-split");
    expect(code.length).toBeGreaterThan(0);
    const bad = notEs5(code);
    expect(bad.length, "Open Bucket → expected ES5, saw " + bad.slice(0, 2).join(" ").replace(/\s+/g, " ")).toBe(0);
  });
  it("T457.7-19 P09:R6A-03 served panels on first open and admin script bytes", () => {
    const entries = ["part-beforeafter", "part-foldout", "part-create-account"];
    const render = () => renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries, served: true });
    const html = render();
    const script = Buffer.byteLength(inspectorClientScriptServed("/widgets.js"));
    console.info("T457 served inspector JS bytes", script);
    expect(script).toBeLessThanOrEqual(1_000_000);
    const panels = entries.filter(id => html.includes('data-insp-entry="' + id + '"') &&
      html.split('data-insp-entry="' + id + '"')[1]!.split("data-insp-entry=")[0]!.includes("data-insp-control="));
    expect(panels.join(", "), "Open editor → expected unvisited parts to defer their controls").toBe("");
  });
  for (const width of [390, 1280]) it(`T457.7-20 P09:R5-37 visible before packs ${width}`, async () => {
  const { served } = await serveShell([
    { type: "QuestionGrid", question_id: "grid", children: [
      { ...question, props: { dyn: { motion: { loop: "pulse" } } } },
    ] },
    { type: "Rating", id: "stars", props: { dyn: { motion: { loop: "pulse" } } } },
    { type: "TextBlock", question_id: "slide", props: { text: "Next up", dyn: { motion: { enter: "slide" } } } },
  ], "none");
  const doc = parseHtml(served);
  const rules = firstPaintRules(doc.querySelectorAll("head style").map(style => style.textContent));
  const tree = parseDom(doc.querySelector("body")!.innerHTML);
    for (const [attr, id] of [["data-question-id","q1"], ["data-lg-dyn-id","stars"], ["data-question-id","slide"]] as const) {
      const part = tree.find(el => el.attrs.get(attr) === id)!;
      for (const index of [part.index, ...part.ancestors]) {
        const style = computedStyle(rules, tree[index]!, tree);
        const msg = "Open before packs → expected visible " + id + " at " + width;
        expect(style.get("display")?.value, msg).not.toBe("none");
        expect(style.get("visibility")?.value, msg).not.toBe("hidden");
        expect(Number(style.get("opacity")?.value ?? 1), msg).toBeGreaterThan(0);
      }
    }
  });
});
