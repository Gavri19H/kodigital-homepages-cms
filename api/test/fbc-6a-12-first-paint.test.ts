import { beforeFrameAndColumnChanges } from "./helpers/recorded-page";
import { readFileSync } from "node:fs";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { parse } from "postcss";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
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

it("shows the first answer from the served HTML while its motion pack is still downloading", async () => {
  const { served } = await serveShell([{ ...question, props: { dyn: { motion: { enter: "none", loop: "pulse" } } } }]);
  const bytes = Buffer.from(served);
  const gzip = gzipSync(bytes).byteLength;
  const brotli = brotliCompressSync(bytes).byteLength;
  console.info(`A21 served HTML: ${bytes.byteLength} UTF-8 bytes, ${gzip} gzip bytes, ${brotli} Brotli bytes`);
  expect(Math.max(gzip, brotli)).toBeLessThanOrEqual(38_900);

  const doc = parseHtml(served);
  const engine = "/lg/runtime/dyn/" + LG_DYN_ENGINE_FILE;
  const preloads = doc.querySelectorAll('head link[rel="preload"][as="script"]');
  expect(preloads.map(link => link.getAttribute("href"))).toEqual([engine]);
  const scripts = doc.querySelectorAll("head script[src]");
  expect(scripts[0]?.getAttribute("src")).toBe(engine);
  expect(scripts.slice(1).map(script => script.getAttribute("src"))).toContain("/lg/runtime/dyn/" + LG_DYN_PACKS.l5!.file);
  expect(scripts.every(script => script.hasAttribute("defer"))).toBe(true);
  const head = doc.querySelector("head")!.children;
  expect(head.indexOf(preloads[0]!)).toBeLessThan(head.indexOf(scripts[0]!));
  expect(head.indexOf(doc.querySelector("#lg-dyn-theme")!)).toBeGreaterThan(head.indexOf(scripts[scripts.length - 1]!));

  const answer = doc.querySelector('section[data-lg-index="0"] [data-lg-choice="true"]')!;
  expect(answer.textContent).toBe("Yes");
  expect(answer.closest("[hidden]")).toBeNull();
  const tree = parseDom(doc.querySelector("body")!.innerHTML);
  const button = tree.find(el => el.attrs.get("data-lg-choice") === "true")!;
  const rules = firstPaintRules(doc.querySelectorAll("head style").map(style => style.textContent));
  for (const index of [button.index, ...button.ancestors]) {
    const style = computedStyle(rules, tree[index]!, tree);
    expect(style.get("display")?.value).not.toBe("none");
    expect(style.get("visibility")?.value).not.toBe("hidden");
    const opacity = style.get("opacity");
    expect(Number(opacity?.value ?? 1), `Initial answer opacity from ${opacity?.selector}`).toBeGreaterThan(0);
  }
});

it("shows parts following a None theme and the pending slide while the motion pack loads", async () => {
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
  for (const [attr, id, expected] of [
    ["data-question-id", "q1", 1], ["data-lg-dyn-id", "stars", 1], ["data-question-id", "slide", 1],
  ] as const) {
    const part = tree.find(el => el.attrs.get(attr) === id)!;
    if (id === "slide") expect(part.attrs.get("data-lg-motion")).toBe("pending");
    const opacity = computedStyle(rules, part, tree).get("opacity");
    expect(Number(opacity?.value ?? 1), `Initial opacity of ${id} from ${opacity?.selector}`).toBe(expected);
  }
});

it("serves the byte-pinned classic shell when the question has no new settings", async () => {
  const { pristine } = await serveShell();
  const classic = readFileSync(new URL("./fixtures/dyn-f-shell-golden/legacy.html", import.meta.url));
  expect(Buffer.from(beforeFrameAndColumnChanges(pristine)).equals(classic)).toBe(true);
});
