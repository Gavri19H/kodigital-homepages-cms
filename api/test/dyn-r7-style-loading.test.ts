import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type admin from "../src/admin/router";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { styleControls, styleMembers } from "../src/admin/leadgen/inspector/spec/exact-style";
import { presetId } from "../src/admin/leadgen/inspector/spec/exact-style/groups";
import { module as playModule } from "../src/admin/leadgen/studio/play";
import { bindings, parts, sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { page as visitor, production } from "./helpers/live-shell";
import { miniDocument } from "./helpers/mini-dom";

const api = join(import.meta.dirname, "..");
type App = { admin: typeof admin; draw(input: ReturnType<typeof visitor>): string };

// Compile both dependency graphs with the same embedFn transformations. Measure
// the actual HTML response (including its inline scripts) and each script src
// separately, as HTTP compression has a fresh dictionary for every response.
async function compile(dir: string): Promise<App> {
  const result = await build({
    absWorkingDir: api, write: false, bundle: true, format: "cjs", platform: "node",
    nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(dir, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: dir, contents: `
      export { default as admin } from "./src/admin/router";
      import { renderFunnelShell } from "./src/public/leadgen/serve";
      import { getFunnelDesign } from "./src/public/leadgen/designs/registry";
      export function draw(input) {
        return renderFunnelShell(input, getFunnelDesign(input.variant.funnel_design_id), {}, null);
      }` },
    plugins: [{ name: "visitor-shell", setup(builder) {
      builder.onLoad({ filter: /\/public\/leadgen\/serve\.ts$/ }, ({ path }) => ({
        loader: "ts", contents: readFileSync(path, "utf8") + "\nexport { renderFunnelShell };",
      }));
    } }],
  });
  const mod = { exports: {} };
  new Function("module", "require", result.outputFiles[0]!.text)(mod, createRequire(import.meta.url));
  return mod.exports as App;
}

const entry = "part-text";
const spec = styleControls[entry]!;
function linked(id: string, property: string) {
  const rows = styleControls[id]!.targets.flatMap(t => t.groups.flatMap(g =>
    Object.entries(g.links).map(([name, key]) => ({ role: t.role, key, id: presetId(id, name) }))));
  const row = rows.find(r => r.key === property);
  if (!row) throw Error("Missing " + id + " preset for " + property);
  return row;
}
let db: Awaited<ReturnType<typeof openCatalogue>>;
let live: App, current: App, saved: Data, edit: string;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "r7-startup-"));
  try {
    const archive = execFileSync("git", ["archive", production + ":api", "src", "test/cloudflare-workers-shim.ts"],
      { cwd: join(api, ".."), maxBuffer: 128 << 20 });
    execFileSync("tar", ["-xf", "-", "-C", dir], { input: archive });
    live = await compile(dir);
    current = await compile(api);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  db = await openCatalogue();
  edit = "/admin/leadgen" + db.routes.part + "/edit";
}, 60000);
afterAll(() => db?.close());

async function plain(id: string) {
  return db.save("part", sample(parts(id, {})[0]!, id), "");
}
beforeEach(async () => { saved = await plain(entry); });

async function get(app: App, url: string) {
  const response = await app.admin.request(url, {}, db.environment);
  expect(response.status, url).toBe(200);
  return response.text();
}

async function startup(app: App) {
  const html = await get(app, edit);
  const urls = [...html.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/gi)].map(m => m[1]!);
  expect(urls.filter(url => url.includes("inspector-widgets."))).toHaveLength(1);
  const scripts = await Promise.all(urls.map(url => get(app, url)));
  const assets = [html, ...scripts];
  const bytes = assets.map(text => ({ raw: Buffer.byteLength(text), gzip: gzipSync(text).length }));
  console.info(app === live ? production : "candidate", urls, bytes);
  return { assets, raw: bytes.reduce((n, b) => n + b.raw, 0), gzip: bytes.reduce((n, b) => n + b.gzip, 0) };
}

it("bounds plain Studio startup against production including the cached widget file on first visit", async () => {
  const base = await startup(live);
  const now = await startup(current);
  expect.soft(now.raw - base.raw, "raw growth").toBeLessThanOrEqual(0);
  expect.soft(now.gzip - base.gzip, "gzip growth").toBeLessThanOrEqual(1500);
  for (const script of now.assets) {
    for (const token of ["function linkLength(", "function linkInk(", "function shortcuts(view)", "Shrink to fit"]) {
      expect(script.includes(token), token).toBe(false);
    }
  }
}, 30000);

it("keeps the entire fallback route and plain visitor page byte-identical", async () => {
  const url = edit + "?inspector=1";
  expect(await get(current, url) === await get(live, url)).toBe(true);
  for (const dynamic of [false, true]) {
    const input = visitor([saved], dynamic);
    expect(current.draw(structuredClone(input)) === live.draw(structuredClone(input)), String(dynamic)).toBe(true);
  }
});

it("keeps the V2 Card colour picker free of a paragraph of instructions", () => {
  const doc = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-card"] }));
  const card = doc.querySelector('[data-insp-entry="part-card"]')!;
  expect(card.textContent).toContain("Light tint");
  expect(card.querySelectorAll(".form-help").filter(el => el.textContent.includes("Light tint"))
    .map(el => el.textContent.trim().split(/\s+/).length)).not.toContainEqual(expect.anything());
});

async function studio(app: App, run: (tab: Page, styles: string[]) => Promise<void>) {
  const browser = await chromium.launch({ args: ["--single-process"] });
  try {
    const tab = await browser.newPage({ viewport: { width: 1500, height: 950 } });
    tab.setDefaultTimeout(12000);
    const styles: string[] = [], errors: string[] = [];
    tab.on("pageerror", error => errors.push(error.message));
    const origin = "https://studio.invalid";
    await tab.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.includes("inspector-styles.")) styles.push(url.pathname);
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const response = await app.admin.request(url.pathname + url.search, {
        method: request.method(), headers: request.headers(), body: request.postData() ?? undefined,
      }, db.environment, ctx);
      await Promise.all(promises);
      await route.fulfill({ status: response.status, contentType: response.headers.get("content-type")!, body: await response.text() });
    });
    await tab.goto(origin + edit);
    await run(tab, styles);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}

it("loads no new scripts in the actual plain Play document", async () => {
  for (const token of ["pinnedAreas", "frameTargets", "lg-pinned-area"]) expect(playModule.script.includes(token), token).toBe(false);
  async function play(app: App) {
    let scripts: string[] = [];
    await studio(app, async (tab, styles) => {
      await tab.locator("[data-play-screen]").first().evaluate(el => (el as Data).click());
      const frame = tab.frameLocator(".studio-play-surface iframe").frameLocator("iframe");
      await frame.locator("#lg-funnel-root").waitFor({ state: "attached" });
      scripts = await frame.locator("script").evaluateAll(tags => tags.map(tag => (tag as Data).outerHTML));
      expect(scripts.some(script => script.includes("data-lg-runtime-version"))).toBe(true);
      expect(styles).toEqual([]);
    });
    return scripts;
  }
  const previous = await play(live), actual = await play(current);
  expect(actual.length).toBe(previous.length);
  actual.forEach((script, i) => expect(script === previous[i], "script " + i).toBe(true));
}, 30000);

async function openPart(tab: Page, id = entry) {
  await tab.locator('[data-outline-qid="' + saved.question_id + '"] .studio-outline-name').click();
  const panel = tab.locator('[data-insp-entry="' + id + '"]');
  await panel.locator('[data-insp-tab-btn="' + styleControls[id]!.tab + '"]').click();
  return panel;
}

async function holdStyles(tab: Page) {
  let resume!: () => void;
  const delay = new Promise<void>(resolve => { resume = resolve; });
  await tab.route("**/inspector-styles.*.js", async route => { await delay; await route.fallback(); }, { times: 1 });
  return resume;
}

async function save(tab: Page) {
  const patch = tab.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(db.routes.part!));
  await Promise.all([tab.waitForEvent("load"), tab.locator("#lg-section-save").click()]);
  expect((await patch).status()).toBe(200);
  return (await db.request("GET", db.routes.part!)).content_json.components[0];
}

it("saves the independent width preset without downloading any Custom editor", async () => {
  const id = "part-button";
  saved = await plain(id);
  const size = linked(id, "dimensions");
  const width = bindings[styleMembers[size.id]!.widthPreset!]!;
  if (width.kind !== "scalar") throw Error("Missing button width preset");
  const option = width.valueMap!.find(o => o.stored !== saved.props.dyn?.button_look?.width)!;
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab, id);
    expect(styles).toEqual([]);
    const row = panel.locator('[data-insp-control="' + size.id + '"]');
    await row.locator('[data-inline-key="widthPreset"] button').filter({ hasText: option.option }).click();
    const record = await save(tab);
    expect(record.props.dyn.button_look.width).toBe(option.stored);
    expect(record.props.dyn.exact_style).toBeUndefined();
    expect(styles).toEqual([]);
  });
}, 45000);

it("retries the first failed style request without editing the record", async () => {
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab);
    const row = panel.locator('[data-insp-control="' + linked(entry, "size").id + '"]');
    expect(styles).toEqual([]);
    await tab.route("**/inspector-styles.*.js", route => route.fulfill({ status: 503 }), { times: 1 });
    await row.locator("[data-exact-custom]").click();
    await row.locator("[data-insp-style-retry]").click();
    await row.locator('[data-exact-property="size"] [data-inline-key="size"]').waitFor();
    expect(styles).toHaveLength(1);
    expect(await tab.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.canSave())).toBe(false);
  });
}, 45000);

it("loads colour opacity on opening the off-theme picker and saves the selected ink", async () => {
  const link = linked(entry, "colour");
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab);
    const row = panel.locator('[data-insp-control="' + link.id + '"]');
    const alpha = row.locator('[aria-label="Colour opacity"]');
    await row.locator("[data-insp-own] summary").waitFor();
    expect(styles).toEqual([]);
    expect(await alpha.count()).toBe(0);
    await row.locator("[data-insp-own] summary").click();
    await alpha.waitFor();
    await row.locator("[data-insp-hex]").fill("#21839a");
    await alpha.fill("64");
    expect(styles).toHaveLength(1);
    const record = await save(tab);
    expect(record.props.dyn.exact_style[entry][link.role].colour).toEqual({ hex: "#21839a", alpha: 64 });
  });
}, 45000);

it("keeps native numbers local until an edit needs finer precision", async () => {
  const id = "part-button";
  saved = await plain(id);
  const size = linked(id, "size");
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab, id);
    const input = panel.locator('[data-insp-control="' + size.id + '"] [data-insp-input]');
    await input.fill("17");
    await input.blur();
    await tab.waitForLoadState("networkidle");
    expect(styles).toEqual([]);
    const loaded = tab.waitForResponse(r => r.url().includes("inspector-styles."));
    await input.fill("17.25");
    await input.blur();
    await loaded;
    await panel.locator('[aria-label="Property"]').waitFor({ state: "attached" });
    expect(styles).toHaveLength(1);
    const record = await save(tab);
    expect(record.props.dyn.exact_style[id][size.role].size).toBe(17.25);
    expect(record.props.dyn.button_look?.label_px).toBeUndefined();
  });
}, 45000);

it("opens More style on demand and saves the selected property with the earlier text edit", async () => {
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab);
    await tab.waitForLoadState("networkidle");
    expect(styles).toEqual([]);
    expect(await panel.locator('[aria-label="Property"]').count()).toBe(0);
    const boot = JSON.parse((await tab.locator("#lg-inspector-bootstrap").textContent())!);
    for (const members of Object.values(boot.styleMembers ?? {})) {
      expect(Object.keys(members as Data).filter(k => k !== "drag" && k !== "widthPreset")).toEqual([]);
    }
    for (const binding of Object.values(boot.bindings) as Data[]) {
      if (binding.widget === "exact-style") expect(binding.config).toBeUndefined();
    }
    const group = panel.locator('[data-insp-group="' + spec.id + '"]');
    const resume = await holdStyles(tab);
    await group.locator("summary").first().click();
    await panel.locator('[data-insp-tab-btn="Content"]').click();
    await panel.locator('[data-insp-control="part-text/content/text"] [data-insp-input]').fill("Edited while loading");
    resume();
    await panel.locator('[data-insp-tab-btn="' + spec.tab + '"]').click();
    const role = spec.targets.find(t => t.groups.some(g => g.keys.includes("opacity")))!;
    await group.locator('[aria-label="Element"]').selectOption(role.role);
    await group.locator('[aria-label="Property"]').selectOption("opacity");
    await group.locator('[data-exact-property="opacity"] input').fill("71");
    expect(styles).toHaveLength(1);
    const record = await save(tab);
    expect(record.props.text).toBe("Edited while loading");
    expect(record.props.dyn.exact_style[entry][role.role].opacity).toBe(71);
  });
}, 45000);

// Exercise a new chip, a native drag chip and a compound size row. Select the
// actual preset by its catalogue link. Only user input supplies exact values.
it.each([
  [entry, "size", "size", "23.75", 23.75],
  [entry, "weight", "weight", "427", 427],
  ["part-button", "dimensions", "width", "253", "253px"],
] as const)("%s %s opens Custom on first click, saves through Studio and restores on re-open", async (id, property, key, value, stored) => {
  if (id !== entry) saved = await plain(id);
  const link = linked(id, property);
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab, id);
    const row = panel.locator('[data-insp-control="' + link.id + '"]');
    const input = row.locator('[data-inline-key="' + key + '"]');
    await row.locator("[data-exact-custom]").waitFor();
    expect(styles).toEqual([]);
    expect(await input.count()).toBe(0);
    const resume = property === "size" ? await holdStyles(tab) : undefined;
    await row.locator("[data-exact-custom]").click();
    await input.fill(value);
    await input.blur();
    resume?.();
    await row.locator('[data-exact-property="' + property + '"] [data-inline-key="' + key + '"]').waitFor();
    expect(await input.inputValue()).toBe(value);
    expect(styles).toEqual([expect.stringMatching(/\/inspector-styles\.[a-f0-9]{8}\.js$/)]);
    const record = await save(tab);
    expect(record.props.dyn.exact_style[id][link.role][key]).toBe(stored);
    await input.waitFor();
    expect(await input.inputValue()).toBe(value);
    expect(styles).toHaveLength(2);
    const writes: string[] = [];
    tab.on("request", r => { if (r.method() === "PATCH") writes.push(r.url()); });
    expect(await tab.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.canSave())).toBe(false);
    await tab.locator("#lg-section-save").evaluate(button => (button as Data).click());
    await tab.waitForLoadState("networkidle");
    expect(writes).toEqual([]);
  });
}, 45000);

it("restores a saved Body size and replaces it through the native size binding", async () => {
  const body = spec.targets.find(t => t.role === "body")!;
  await studio(current, async (tab, styles) => {
    const panel = await openPart(tab);
    const group = panel.locator('[data-insp-group="' + spec.id + '"]');
    expect(styles).toEqual([]);
    await group.locator("summary").first().click();
    await group.locator('[aria-label="Element"]').selectOption(body.role);
    await group.locator('[aria-label="Property"]').selectOption("size");
    await group.locator('[data-exact-property="size"] input').fill("35");
    const first = await save(tab);
    expect(first.props.dyn.exact_style[entry][body.role].size).toBe(35);
    const row = panel.locator('[data-insp-control="' + linked(entry, "size").id + '"]');
    await row.locator("[data-exact-custom]").click();
    const input = row.locator('[data-inline-key="size"]');
    await input.fill("23.5");
    await input.blur();
    expect(styles).toHaveLength(2);
    const replacement = await save(tab);
    expect(replacement.props.dyn.text_look.size_px).toBe(23.5);
    expect(replacement.props.dyn.exact_style).toBeUndefined();
  });
}, 45000);
