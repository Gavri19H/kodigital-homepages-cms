import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import type { SiteBranding } from "../src/leadgen/branding";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame, type RenderQuoteFrameInput } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, FRAME_TEMPLATE_IDS, validateFrameConfig, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { computedLayers, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const branding: SiteBranding = {
  site_name: "Walking Club", logo_url: "/media/site/logo.png", tagline: "Your plan in 2 minutes", legal_links: [], trust_logos: null,
};
const design = getFunnelDesign();
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  sectionCount: 5,
  sectionsHtml: '<section data-lg-section data-lg-section-id="welcome">Welcome</section>',
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  siteBranding: branding,
};
type Counter = NonNullable<ProgressSettings["counter"]>;
const numberLeft: Counter = { hide_on: [], place: "header", format: "number", side: "left" };
const headerCounter = ".lg-frame-header [data-lg-progress]";

// Use the visitor dispatcher and its real progress pack in the test DOM.
const renderModule = "../src/public/leadgen/runtime/render";
const registryModule = "../src/public/leadgen/dynamic/client/registry";
const packModule = "../src/public/leadgen/dynamic/l6/client/pack-progress";
const browser = new EventTarget() as EventTarget & { __LG_DYN__: { c(hook: string, ...args: unknown[]): void } };
let updateProgress: (root: MiniNode, current: number, total: number) => void;
beforeAll(async () => {
  vi.stubGlobal("window", browser);
  await import(/* @vite-ignore */ registryModule);
  await import(/* @vite-ignore */ packModule);
  ({ updateProgress } = await import(/* @vite-ignore */ renderModule));
});
afterEach(() => vi.unstubAllGlobals());
afterAll(__resetDynamicRegistryForTests);

function draw(config: FrameConfig, stored?: Counter, siteBranding: SiteBranding | null = branding) {
  const validated = validateFrameConfig(config);
  expect(validated.config).toEqual(config);
  const progress = stored && progressArea.project({ counter: stored });
  expect(progress?.counter).toEqual(stored);
  return renderQuoteFrame({
    ...page, siteBranding, effectiveTokens: resolveTokens(design), frame: effectiveFrame(validated.config).frame,
    progressCounter: progress?.counter,
  });
}

// Resolve the CSS on the rendered elements, including the numeric counter's ::before.
function frameStyles(doc: MiniNode) {
  const tree = parseDom(doc.innerHTML);
  const css = doc.querySelectorAll("style").map(style => style.textContent).join("\n");
  const rules = rulesFor(css.replaceAll("}", "}\n"), "desktop");
  return (className: string) => computedLayers(rules, tree.find(el => el.classes.has(className))!, tree);
}

it.each([
  ["number", "left"], ["number", "right"], ["step_words", "left"], ["step_words", undefined],
] as const)("advances the %s counter on side %s and follows the runtime total on Back", (format, side) => {
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("window", browser);
  vi.stubGlobal("HTMLElement", MiniNode);
  const doc = parseHtml(draw({ header: { brand_name: "WALKFIT" } }, { hide_on: [], place: "header", format, side }));
  const root = doc.querySelector("#lg-funnel-root")!;
  const counters = root.querySelectorAll(headerCounter);
  expect(counters).toHaveLength(1);
  const counter = counters[0]!;
  const style = frameStyles(doc);
  expect(style("lg-frame-header").own.get("grid-template")?.value)
    .toContain(side === "left" ? '"counter logo ."' : '". logo counter"');
  expect(style("lg-header").own.get("grid-area")?.value).toBe("logo");
  const counterStyle = style("lg-frame-header-counter");
  expect(counterStyle.own.get("grid-area")?.value).toBe("counter");
  const content = counterStyle.pseudos.get("::before")?.get("content")?.value;
  if (format === "number") {
    expect(content).toBe('attr(data-lg-progress-current) " / " attr(data-lg-progress-total)');
    expect(counter.querySelector("[data-lg-progress-label]")?.hidden).toBe(true);
  } else {
    expect(content).toBeUndefined();
  }
  function visibleText() {
    if (!content) return counter.textContent;
    return Array.from(content.matchAll(/attr\(([\w-]+)\)|"([^"]*)"/g),
      ([, attr, literal]) => attr ? counter.getAttribute(attr) : literal).join("");
  }
  expect(visibleText()).toBe(format === "number" ? "1 / 5" : "Step 1 of 5");
  for (const [current, total] of [[3, 5], [2, 4]] as const) {
    updateProgress(root, current, total);
    const words = `Step ${current} of ${total}`;
    expect(visibleText()).toBe(format === "number" ? `${current} / ${total}` : words);
    expect(counter.getAttribute("aria-valuetext")).toBe(words);
    if (format === "number") expect(counter.querySelector("[data-lg-progress-label]")?.textContent).toBe(words);
  }
});

it.each([
  { progress: { style: "numbered" } }, { progress: { show_label: true } }, { header: { enabled: false } },
] satisfies FrameConfig[])("leaves the frame alone when the step label is on or the header is off (%j)", config => {
  expect(draw(config, numberLeft)).toBe(draw(config));
});

it.each([{ hide_on: ["welcome"] }, { hide_on: [], place: "header", side: "left" }] satisfies Counter[])
("keeps every frame byte with an incomplete or legacy counter (%j)", counter => {
  expect(draw({}, counter)).toBe(draw({}));
});

it("moves the Counter + bar number into the header and keeps the pack's bar and hidden screens", () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const stored = { ...numberLeft, hide_on: ["welcome"] };
  const doc = miniDocument(draw({ progress: { style: "dyn_counter" } }, stored));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", browser);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const config = { sections: [{ section_public_id: "welcome" }, { section_public_id: "next" }],
    dyn: { quote: { progress: progressArea.project({ counter: stored }) } } };
  let index = 0;
  browser.__LG_DYN__.c("boot", { config, current: () => index, sectionEl: () => null });
  const region = doc.querySelector('[data-frame-region="progress"]')!;
  expect(region.hidden).toBe(true);
  const css = doc.querySelector("style")!.textContent;
  expect(css).toContain(':has([data-lg-section-id="welcome"]:not([hidden])) .lg-frame-header-counter,');
  expect(css).toContain(':has(.lg-frame-progress--dyn_counter[hidden]) .lg-frame-header-counter{display:none}');
  index = 1;
  browser.__LG_DYN__.c("screenEnter", index, config.sections[index]);
  expect(region.hidden).toBe(false);
  const host = region.querySelector('[data-lg-dyn-progress="dyn_counter"]')!;
  const [oldNumber, track] = host.children;
  expect(oldNumber?.textContent).toBe("2 / 2");
  const tree = parseDom(doc.root.innerHTML);
  const oldNumberStyle = computedLayers(rulesFor(css.replaceAll("}", "}\n"), "desktop"),
    tree.find(el => el.attrs.has("data-lg-dyn-counter"))!, tree);
  expect(oldNumberStyle.own.get("display")?.value).toBe("none");
  expect(track?.children[0]?.style.width).toBe("100%");
  expect(doc.querySelectorAll(headerCounter)).toHaveLength(1);
});

it.each([
  ["site", branding.tagline], ["own", "Own text"], [undefined, "Own text"],
] as const)("renders the %s tagline once under the logo", (source, expected) => {
  const header = source ? { tagline_source: source, tagline: "Own text" } : { tagline: "Own text" };
  const doc = parseHtml(draw({ header }));
  const taglines = doc.querySelectorAll(".lg-frame-tagline");
  expect(taglines.map(el => el.textContent)).toEqual([expected]);
  expect(taglines[0]!.parentNode).toBe(doc.querySelector(".lg-frame-header .lg-frame-header-extras"));
});

it("omits a missing site tagline even when the frame has its own text, and escapes either source", () => {
  const header = { tagline_source: "site", tagline: "Own text" } as const;
  for (const site of [null, { ...branding, tagline: null }]) {
    expect(parseHtml(draw({ header }, undefined, site)).querySelector(".lg-frame-tagline")).toBeNull();
  }
  const tagline = "<em>R&D</em>";
  const expected = '<p class="lg-frame-tagline">&lt;em&gt;R&amp;D&lt;/em&gt;</p>';
  expect(draw({ header }, undefined, { ...branding, tagline })).toContain(expected);
  expect(draw({ header: { tagline_source: "own", tagline } })).toContain(expected);
});

it("refuses an unknown tagline source and names the two available choices", () => {
  const { config, problems } = validateFrameConfig({ header: { tagline_source: "funnel" } });
  expect(config).toBeNull();
  expect(problems).toEqual([expect.objectContaining({
    path: "frame.header.tagline_source", severity: "error", message: expect.stringMatching(/site tagline.*own tagline/i),
  })]);
});

it("matches the a1019481 renderer for every template, every live frame and a stored tagline", () => {
  const scratch = mkdtempSync(join(tmpdir(), "counter-tagline-a1019481-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const base = (file: string) => requireTypeScript(join(scratch, "api/src/public/leadgen/designs", file), import.meta.url);
    const baseRender: typeof renderQuoteFrame = base("frame.ts").renderQuoteFrame;
    const baseFrame: typeof effectiveFrame = base("frames.ts").effectiveFrame;
    const baseTokens: typeof resolveTokens = base("theme.ts").resolveTokens;
    const baseDesign = base("registry.ts").getFunnelDesign();
    const cases = [
      ...liveThemes.map(row => ({ name: `live funnel ${row.id}`, config: JSON.parse(row.frame_config_json),
        theme: row.theme_json === null ? null : JSON.parse(row.theme_json) })),
      ...FRAME_TEMPLATE_IDS.map(template => ({ name: template, config: { template }, theme: null })),
      { name: "stored tagline", config: { header: { tagline: "  Keep this & that  " } }, theme: null },
    ];
    for (const { name, config, theme } of cases) {
      const frame = effectiveFrame(config).frame;
      expect(frame.header, name).not.toHaveProperty("tagline_source");
      const input: RenderQuoteFrameInput = { ...page, frame, effectiveTokens: resolveTokens(design, theme) };
      const original = baseRender({ ...page, frame: baseFrame(config).frame, effectiveTokens: baseTokens(baseDesign, theme) });
      expect(renderQuoteFrame(input), name).toBe(original);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

it("serves the byte-pinned frame, then shows a counter stored in D1 on the next cold request", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const db = createDb();
  onTestFinished(() => db.close());
  const env = sqliteEnv(db);
  const { kv, store } = makeKvStub();
  env.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  // Same composed quote and fixed IDs as the existing full-background shell fixture.
  const id = (prefix: string, n = 1) => prefix + "_" + String(n).padStart(26, "0");
  addSite(db, "shell-test", "Shell Test", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('shell-test','shell-test.example','active')").run();
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active')`).run(id("lgq"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('shell-test', 1, 1, 'full-background')").run();
  const frame = { version: 1, template: "full-background", progress: { style: "dots" },
    footer: { enabled: true, show_on: "all", trust_text: "Frame footer trust" } };
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Life', 'active', ?)`).run(id("lgf"), JSON.stringify(frame));
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
  const questions = [
    { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string", props: { placeholder: "ZIP code" } },
    { type: "NumberRangeQuestion", question_id: "q_age", question_key: "age", internal_field: "age", answer_type: "number" },
  ];
  for (const [i, question] of questions.entries()) {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(i + 1, id("lgs", i + 1), question.internal_field,
      "Headline " + question.internal_field, JSON.stringify({ components: [question] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)").run(i + 1, i);
  }
  async function serve() {
    const res = await leadgenPublicRouter.request("https://shell-test.example/lg/full-background", {}, env);
    expect(res.status).toBe(200);
    return res.text();
  }
  const classic = await serve();
  const keys = [...store.keys()].filter(key => key.startsWith("lg-shell:"));
  expect(keys).toHaveLength(1);
  const key = keys[0]!;
  const golden = withoutLogoChip(readFileSync(new URL("./fixtures/dyn-f-shell-golden/full-background.html", import.meta.url), "utf8"));
  expect(store.get(key) === golden).toBe(true);
  expect(parseHtml(classic).querySelector(headerCounter)).toBeNull();
  // Send the known original shell through the same per-request response substitutions.
  store.set(key, golden);
  expect(await serve() === classic).toBe(true);

  const counter = { ...numberLeft, format: "step_words", side: "right" };
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'progress', ?)").run(JSON.stringify({ counter }));
  store.delete(key);
  const served = parseHtml(await serve());
  expect(JSON.parse(served.querySelector("#lg-config")!.textContent).dyn.quote.progress.counter).toEqual(counter);
  expect(served.querySelectorAll(headerCounter).map(el => el.textContent)).toEqual(["Step 1 of 2"]);
  expect(served.querySelector(".lg-frame-header--counter-right [data-lg-progress]")).not.toBeNull();
});
