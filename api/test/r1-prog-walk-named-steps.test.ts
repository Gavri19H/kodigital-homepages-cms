// R1 review fix (prog): named-step progress never fails silently.
// Driven on the walk (quote 16, "Named steps") and walk-fit (quote 17, counter) records from the
// read-only production snapshot. Neither quote has saved progress settings in production.
// R1-prog ruling: never an empty progress box (Named steps and Counter + bar).
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import type { Env } from "../src/env";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

const SNAP = "/Users/guyhaikov/a2z-workspaces/kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/";
const hasSnapshot = existsSync(SNAP + "leadgen_funnels.json");
type Row = Record<string, unknown>;
const table = (name: string): Row[] => {
  const data = JSON.parse(readFileSync(SNAP + name + ".json", "utf8"));
  return Array.isArray(data) ? data : data.rows;
};

// One funnel's frame, flow settings and screens (first variant, quote page order, pop-ups kept apart).
function walk(quoteId: number) {
  const funnel = table("leadgen_funnels").find(row => Number(row.quote_id) === quoteId)!;
  const variant = table("leadgen_funnel_variants").filter(row => Number(row.funnel_id) === Number(funnel.id))
    .sort((a, b) => Number(a.id) - Number(b.id))[0]!;
  const pages = new Map(table("leadgen_funnel_pages").map(row => [Number(row.id), Number(row.position)]));
  const slots = new Map(table("leadgen_funnel_page_slots").map(row => [Number(row.id), Number(row.position)]));
  const byId = new Map(table("leadgen_sections").map(row => [Number(row.id), row]));
  const placed = table("leadgen_funnel_variant_sections").filter(row => Number(row.variant_id) === Number(variant.id))
    .sort((a, b) => (pages.get(Number(a.page_id)) ?? Number(a.position)) - (pages.get(Number(b.page_id)) ?? Number(b.position))
      || (slots.get(Number(a.slot_id)) ?? 0) - (slots.get(Number(b.slot_id)) ?? 0) || Number(a.position) - Number(b.position));
  const seen = new Set<number>();
  const sections = placed.flatMap(row => {
    const id = Number(row.section_id);
    if (seen.has(id)) return [];
    seen.add(id);
    return [byId.get(id)!];
  });
  const settings = table("leadgen_dyn_quote_settings").filter(row => Number(row.quote_id) === quoteId);
  const flow = JSON.parse(String(settings.find(row => row.area === "flow")?.json ?? "{}"));
  return {
    funnel, variant, sections, flow,
    progressSaved: settings.some(row => row.area === "progress"),
    screens: sections.filter(row => row.display_mode !== "popup"),
  };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

async function serve(quoteId: number, style?: string) {
  const data = walk(quoteId);
  const resolved = makeResolved(data.sections.map(row => ({ public_id: String(row.public_id), content_version: 1 })));
  data.sections.forEach((row, i) => {
    const section = resolved.sections[i]!.section as unknown as Record<string, unknown>;
    for (const key of ["section_name", "content_json", "display_mode", "continue_timing_json", "dyn_json", "continue_mode"]) {
      section[key] = row[key] ?? null;
    }
  });
  resolved.funnel.public_id = String(data.funnel.public_id);
  resolved.variant.public_id = String(data.variant.public_id);
  resolved.quote.public_id = quoteId === 16 ? "lgq_01M99DB8M0K7Y53H7NS2S9TE17" : "lgq_01M9AX1KXYHGXDQWSVBRFYKE31";
  const frame = JSON.parse(String(data.funnel.frame_config_json));
  if (style) frame.progress.style = style;
  resolved.funnel.frame_config_json = JSON.stringify(frame);
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "walk.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return parseHtml(await response.text());
}

const packScripts = (doc: ReturnType<typeof parseHtml>) => progressArea.packs
  .map(pack => doc.querySelectorAll(`script[src="/lg/runtime/dyn/${LG_DYN_PACKS[pack]!.file}"][defer]`).length);

describe.skipIf(!hasSnapshot)("walk funnels with a progress style but no saved progress settings", () => {
  it("production state: walk uses Named steps, walk-fit the counter, and neither saved progress settings", () => {
    const one = walk(16);
    const two = walk(17);
    expect(JSON.parse(String(one.funnel.frame_config_json)).progress.style).toBe("dyn_sections");
    expect(JSON.parse(String(two.funnel.frame_config_json)).progress.style).toBe("dyn_counter");
    expect([one.progressSaved, two.progressSaved]).toEqual([false, false]);
    expect(one.screens.length).toBeGreaterThanOrEqual(41);
  });

  it("serves the progress packs for the walk funnel so its Named steps can draw", async () => {
    const doc = await serve(16);
    expect(doc.querySelectorAll('[data-lg-dyn-progress="dyn_sections"]')).toHaveLength(1);
    expect(packScripts(doc)).toEqual([1, 1, 1]);
  });

  it("serves no progress pack when the same walk funnel uses a built-in bar", async () => {
    const doc = await serve(16, "bar");
    expect(doc.querySelectorAll("[data-lg-dyn-progress]")).toHaveLength(0);
    expect(packScripts(doc)[2]).toBe(0);
  });

  it("serves the progress packs for the walk-fit counter so it can draw", async () => {
    const doc = await serve(17);
    expect(doc.querySelectorAll('[data-lg-dyn-progress="dyn_counter"]')).toHaveLength(1);
    expect(packScripts(doc)).toEqual([1, 1, 1]);
  });
});

function visitor(quoteId: number, progress?: ProgressSettings) {
  const data = walk(quoteId);
  const style = JSON.parse(String(data.funnel.frame_config_json)).progress.style as "dyn_sections" | "dyn_counter";
  const html = renderQuoteFrame({
    frame: effectiveFrame("centered", { progress: { style, position: "under_header", width: "content" } }).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: data.sections.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><body>${html}</body></html>`);
  const mount = doc.querySelector(`[data-lg-dyn-progress="${style}"]`)!;
  const region = mount.closest('[data-frame-region="progress"]') ?? mount;
  doc.readyState = "loading";
  const context = createContext({
    window: new EventTarget(), document: doc, HTMLElement: MiniNode, CustomEvent,
    getComputedStyle: (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }),
    matchMedia: () => ({ matches: true }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(hook: "boot" | "screenEnter", ...args: unknown[]): void;
  };
  const sections = data.sections.map(row => ({
    section_public_id: String(row.public_id), components: [],
    ...(row.display_mode === "popup" ? { display_mode: "popup" } : {}),
  }));
  let current = 0;
  const engine = {
    config: { sections, dyn: { quote: { flow: data.flow, ...(progress ? { progress } : {}) } } },
    answers: () => ({}), current: () => current, sectionEl: () => null,
  };
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  runtime.c("boot", engine);
  const labels = () => mount.querySelectorAll("[data-lg-dyn-seg]").map(cell => cell.children[0]!);
  return {
    data, mount, region, labels,
    enter(screen: number) {
      current = sections.indexOf(sections.filter(s => s.display_mode !== "popup")[screen - 1]!);
      runtime.c("screenEnter", current, sections[current], doc.createElement("section"));
    },
  };
}

describe.skipIf(!hasSnapshot)("walk visitor progress", () => {
  it("shows the default one-step Progress bar when Named steps has nothing saved", () => {
    const page = visitor(16);
    expect(page.region.hidden).toBe(false);
    expect(page.labels().map(label => label.textContent)).toEqual(["Progress"]);
    expect(page.mount.getAttribute("aria-valuemax")).toBe(String(page.data.screens.length));
    page.enter(4);
    expect(page.region.hidden).toBe(false);
    expect(page.mount.getAttribute("aria-valuenow")).toBe("3");
  });

  it("shows ABOUT YOU / YOUR BODY / YOUR PLAN once those named steps are saved", () => {
    const ids = walk(16).screens.map(row => String(row.public_id));
    const page = visitor(16, {
      sections: {
        segments: [
          { label: "ABOUT YOU", screens: ids.slice(0, 9) },
          { label: "YOUR BODY", screens: ids.slice(9, 22) },
          { label: "YOUR PLAN", screens: ids.slice(22, 41) },
        ],
        hide_on: [], hide_unmapped: false,
      },
    });
    page.enter(4);
    expect(page.region.hidden).toBe(false);
    expect(page.labels().map(label => [label.textContent, label.style.fontWeight]))
      .toEqual([["ABOUT YOU", "700"], ["YOUR BODY", "500"], ["YOUR PLAN", "500"]]);
    page.enter(10);
    expect(page.labels().map(label => label.style.fontWeight)).toEqual(["600", "700", "500"]);
  });

  it("shows the walk-fit counter's default when nothing is saved, Flow settings included", () => {
    const page = visitor(17);
    expect(page.data.flow.screens?.length).toBeGreaterThan(0);
    page.enter(1);
    expect(page.region.hidden).toBe(false);
    expect(page.mount.querySelector("[data-lg-dyn-counter]")!.textContent).toBe(`1 / ${page.data.screens.length}`);
    page.enter(4);
    expect(page.mount.querySelector("[data-lg-dyn-counter]")!.textContent).toBe(`4 / ${page.data.screens.length}`);
  });
});

// Templates > Progress on the walk screens: a plain warning while Named steps has nothing saved.
function editor(saved: ProgressSettings | null) {
  const screens = walk(16).screens.map((row, position) => ({
    section_public_id: String(row.public_id), name: String(row.section_name), position,
  }));
  const document = miniDocument('<html><body><button type="button" id="lg-variant-save">Save</button>'
    + renderTemplatesTabPanel(true, []) + "</body></html>");
  const watches = new Map<MiniNode, () => void>();
  class MutationObserver {
    constructor(private notify: () => void) {}
    observe(target: MiniNode, options: { attributes: boolean; attributeFilter: string[] }) {
      if (options.attributes && options.attributeFilter.includes("hidden")) watches.set(target, this.notify);
    }
  }
  const fetch = (path: string) => path.startsWith("/api/admin/leadgen/dyn/l6/progress")
    ? Promise.resolve(Response.json({ screens, settings: saved }, { headers: { ETag: '"walk"' } }))
    : Promise.resolve(Response.json({ items: [] }));
  const location = { pathname: "/admin/leadgen/quotes/lgq_01M99DB8M0K7Y53H7NS2S9TE17/edit", hash: "" };
  const window = { fetch, MutationObserver, location, setTimeout: vi.fn(), clearTimeout: vi.fn(), addEventListener() {} };
  runInNewContext(document.querySelector("script")!.textContent, { document, window, fetch, location, MutationObserver, Headers, Event });
  const old = new Map(Array.from(watches.keys(), block => [block, block.hidden]));
  const radios = document.querySelectorAll("#lg-tpl-progress-types input");
  for (const radio of radios) radio.checked = radio.value === "dyn_sections";
  radios.find(radio => radio.checked)!.fire("change");
  for (const [block, notify] of watches) if (old.get(block) !== block.hidden) notify();
  return document.querySelector('[data-dyn-progress-controls="dyn_sections"]')!;
}

describe.skipIf(!hasSnapshot)("walk Templates > Progress editor", () => {
  it("uses the catalogue's words for the tile and the step list", () => {
    const block = editor(null);
    const tile = block.parentNode!.querySelector('#lg-tpl-progress-types input[value="dyn_sections"]')!.parentNode!;
    expect(tile.textContent).toContain("Named steps");
    expect(block.textContent).toContain("Step names");
    expect(block.querySelector("[data-l6-add]")!.textContent).toBe("+ Add a step");
    expect(block.textContent).toContain("Hide on screens that are in no step");
    expect(block.textContent).toContain("Count the current screen as done");
  });

  it("warns in plain words when Named steps is chosen and no steps are saved", async () => {
    const block = editor(null);
    await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toBe("Defaults shown."));
    const warning = block.querySelector("[data-l6-no-steps]")!;
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toBe(
      'No named steps are saved yet, so visitors see one bar called "Progress". Name each step, tick its screens, then press Save.');
  });

  it("drops the warning once named steps are saved", async () => {
    const ids = walk(16).screens.map(row => String(row.public_id));
    const block = editor({ sections: { segments: [{ label: "ABOUT YOU", screens: ids.slice(0, 9) }], hide_on: [], hide_unmapped: false } });
    await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toBe("Saved settings loaded."));
    expect(block.querySelector("[data-l6-no-steps]")!.hidden).toBe(true);
  });
});
