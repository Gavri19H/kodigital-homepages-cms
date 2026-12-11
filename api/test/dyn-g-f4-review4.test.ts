// Review-4 fix F4 — four small items, each driven on real markup:
//  MINOR-5  "Words at start and end": the end word sits clear of the line
//           (the built l6 packs, run in a page).
//  MINOR-6  Studio "Not on the page at the start" list: the note is moved out
//           of the sideways-scrolling canvas pane so it is never cut off, and a
//           hidden text part is named by the start of its text (the REAL island
//           function sliced out of the served studio source, run in a vm).
//  Solid    Card colour "Strength: Solid" fills the card with the role itself
//           and takes the readable text colour from the theme (real renderer,
//           validator and Studio group).
//  Preview  The board Preview (legacy POST /variants/:id/preview, body {})
//           asks for plain /media/ pictures like the Studio canvas does: the
//           admin host has no /cdn-cgi/image/ resizing (responsive-img.ts G-J2).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioCanvasDocument, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import type { Env } from "../src/env";
import { configureImageTransforms } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));

// --- MINOR-5: line words ------------------------------------------------------

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function linePage() {
  const doc = miniDocument('<html><body><section data-lg-section-id="s"></section></body></html>');
  const screen = doc.querySelector("section")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const context = createContext({
    window: Object.assign(new EventTarget(), { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } }),
    CustomEvent, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    document: { ...doc, createElementNS: (_ns: string, tag: string) => {
      const el = doc.createElement(tag);
      if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: 340 }) });
      if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
      return el;
    } },
    performance: { now: () => 0 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setTimeout, clearTimeout,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  return (props: VisualProps) => {
    const host = screen.appendChild(doc.createElement("div"));
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", "chart");
    for (const child of [...parseHtml(visualDef.renderServer!({ props })).childNodes]) host.appendChild(child);
    Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
    expect(hooks.renderComponent({ type: "Visual", dyn_id: "chart", props, dyn: { vars: { spans: {} } } }, host)).toBe(true);
    return host;
  };
}

function line(from: number, to: number, labels: "words" | "ends"): VisualProps {
  const props = defaultVisualProps("line");
  return { ...props, start: { num: from }, end: { num: to }, line: { ...props.line!, labels, start_word: "Now", end_word: "After 4 weeks" } };
}

// Each word's baseline against its own dot's centre (positive = below the dot).
function wordOffsets(host: MiniNode): { start: number; end: number } {
  const dots = host.querySelectorAll("circle").map(c => Number(c.getAttribute("cy")));
  const texts = host.querySelectorAll("text");
  return {
    start: Number(texts[0]!.getAttribute("y")) - dots[0]!,
    end: Number(texts[1]!.getAttribute("y")) - dots[dots.length - 1]!,
  };
}

describe("MINOR-5 line words sit clear of the line", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 8, 12), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("a falling line: the start word above its dot, the end word below its dot (the line arrives from above)", () => {
    const host = linePage()(line(90, 82, "words"));
    expect(host.querySelectorAll("text").slice(0, 2).map(t => t.textContent)).toEqual(["Now", "After 4 weeks"]);
    const off = wordOffsets(host);
    expect(off.start).toBeLessThan(0);
    expect(off.end).toBeGreaterThan(0);
  });

  it("a rising line: the start word below its dot (the line leaves upward), the end word above its dot", () => {
    const host = linePage()(line(82, 90, "words"));
    const off = wordOffsets(host);
    expect(off.start).toBeGreaterThan(0);
    expect(off.end).toBeLessThan(0);
  });

  it("numbers at the ends keep today's places", () => {
    const off = wordOffsets(linePage()(line(90, 82, "ends")));
    expect(off).toEqual({ start: -9, end: -9 });
  });
});

// --- MINOR-6: Studio hidden-parts list ------------------------------------------

const STUDIO_SRC = readFileSync(join(TEST_DIR, "../src/admin/leadgen/ui-section-studio.ts"), "utf8");
function sliceIslandFunction(name: string): string {
  const start = STUDIO_SRC.indexOf(`function ${name}(`);
  expect(start, `island function ${name} present`).toBeGreaterThan(-1);
  const open = STUDIO_SRC.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < STUDIO_SRC.length; i += 1) {
    if (STUDIO_SRC[i] === "{") depth += 1;
    else if (STUDIO_SRC[i] === "}") {
      depth -= 1;
      if (depth === 0) return STUDIO_SRC.slice(start, i + 1).replace(/\\\\/g, "\\");
    }
  }
  throw new Error(`unbalanced braces slicing ${name}`);
}

const AGE = "age_group";
const ageQuestion = {
  type: "ButtonAnswerGroup", question_id: "q_age", internal_field: AGE, answer_type: "string",
  choices: [{ label: "30-39", value: "30-39", analytics_id: "age_30" }],
};
const ruled = { conditional: { when: AGE, op: "eq", value: "30-39" } };
const HIDDEN: LeadgenSectionContent = {
  components: [
    ageQuestion,
    { type: "TextBlock", question_id: "t_long", props: { text: "  Hidden child   rv4ccd243 with a much longer sentence" }, ...ruled },
    { type: "TextBlock", question_id: "t_short", props: { text: "Short one" }, ...ruled },
    { type: "TextBlock", question_id: "t_named", props: { text: "Body copy", label: "Goal line" }, ...ruled },
  ] as unknown as LeadgenComponentNode[],
};

// The served panel markup: the list is the last child of the canvas pane,
// which scrolls sideways over the 1280px frame (ui-section-studio.ts renderCanvas).
function runHiddenList(model: LeadgenSectionContent) {
  const doc = miniDocument(
    '<div class="studio-canvas" data-studio-canvas>' +
    '<div class="studio-canvas-surface" id="lg-studio-canvas"><iframe id="lg-studio-canvas-frame"></iframe>' +
    '<div class="studio-canvas-hidden" data-canvas-hidden hidden></div></div></div>',
  );
  const panel = doc.querySelector("[data-studio-canvas]")!;
  const surface = doc.querySelector("#lg-studio-canvas")!;
  // mini-dom has no insertBefore; the browser's, for this test.
  for (const el of [panel, surface]) {
    Object.assign(el, {
      insertBefore(child: MiniNode, ref: MiniNode | null | undefined) {
        if (child.parentNode) child.parentNode.removeChild(child);
        const at = ref ? el.childNodes.indexOf(ref) : -1;
        child.parentNode = el;
        if (at < 0) el.childNodes.push(child); else el.childNodes.splice(at, 0, child);
        return child;
      },
    });
  }
  const host = doc.querySelector("[data-canvas-hidden]")!;
  const region = miniDocument(studioCanvasDocument(model, getFunnelDesign(null), { headline_text: "H", subheadline_text: null })).root;
  runInNewContext([
    "function canvasRegion() { return region; }",
    "function selectComponent() {}",
    ...["trimStr", "clearChildren", "typeMeta", "typeLabel", "isContainerType", "walkTree", "hiddenPickHandler", "updateCanvasHiddenList"].map(sliceIslandFunction),
    "updateCanvasHiddenList();",
  ].join("\n"), {
    state: { content: JSON.parse(JSON.stringify(model)) as unknown },
    studioMeta: { max_depth: 4, types: studioTypeMeta() },
    selectedQuestionId: null, region, String,
    document: {
      querySelector: (sel: string) => (sel === "[data-canvas-hidden]" ? host : null),
      createElement: (t: string) => doc.createElement(t),
      createTextNode: (t: string) => doc.createTextNode(t),
    },
  });
  return { host, panel, surface };
}

describe("MINOR-6 Studio hidden-parts list", () => {
  it("names a hidden text part by the start of its text, and keeps a set label", () => {
    const { host } = runHiddenList(HIDDEN);
    const picks = host.querySelectorAll("[data-canvas-hidden-pick]");
    expect(picks.map(b => b.getAttribute("data-canvas-hidden-pick"))).toEqual(["t_long", "t_short", "t_named"]);
    expect(picks.map(b => b.textContent)).toEqual(["“Hidden child rv4ccd243 w…”", "“Short one”", "Goal line"]);
  });

  it("moves the list out of the sideways-scrolling canvas pane, right under it, with the whole note", () => {
    const { host, panel, surface } = runHiddenList(HIDDEN);
    expect(host.parentNode).toBe(panel);
    expect(panel.children.indexOf(host)).toBe(panel.children.indexOf(surface) + 1);
    expect(surface.querySelector("[data-canvas-hidden]")).toBeNull();
    expect(host.hidden).toBe(false);
    expect(host.querySelector("span.form-help")!.textContent)
      .toBe("Not on the page at the start — a rule shows these parts once it matches:");
  });
});

// --- Card colour: Strength Solid -------------------------------------------------

type Node = LeadgenComponentNode;
type Fields = Record<string, unknown>;
const card = (dyn?: Fields): Node => ({
  type: "CardPanel", question_id: "badge", children: [{ type: "TextBlock", question_id: "store", props: { role: "body", text: "App Store 4.8" } }],
  props: { ...(dyn && { dyn }) },
} as Node);
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;

describe("Card colour Strength: Solid", () => {
  it("fills the card with the role itself and writes its text in the theme's button text colour", () => {
    const node = card({ card_colour: { colour: "brand_primary", strength: "solid" } });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ card_colour: { colour: "brand_primary", strength: "solid" } });
    const html = renderComponent(node, defaultFunnelDesign);
    const plain = renderComponent(card(), defaultFunnelDesign);
    // C-11 (P06 H4): a Solid card also hands its Text soft boxes their tint (card background over the solid colour).
    const solid = ";background:var(--lg-dyn-role-brand_primary);border-color:var(--lg-dyn-role-brand_primary);color:var(--lg-dyn-role-button_primary_text)"
      + ";--lg-text-box-tint:var(--lg-dyn-role-card_background,#fff);--lg-text-box-base:var(--lg-dyn-role-brand_primary)";
    expect(html).toContain(solid + '"');
    expect(html.replace(solid, "")).toBe(plain);
  });

  it("a light role filled solid keeps the theme's main text colour", () => {
    const html = renderComponent(card({ card_colour: { colour: "surface_wash", strength: "solid" } }), defaultFunnelDesign);
    expect(html).toContain(";background:var(--lg-dyn-role-surface_wash);border-color:var(--lg-dyn-role-surface_wash);color:var(--lg-dyn-role-text_primary)"
      + ";--lg-text-box-tint:var(--lg-dyn-role-card_background,#fff);--lg-text-box-base:var(--lg-dyn-role-surface_wash)\"");
  });

  it("Light tint stays today's card and saves nothing new; other strengths are refused", () => {
    const tint = renderComponent(card({ card_colour: { colour: "success" } }), defaultFunnelDesign);
    expect(renderComponent(card({ card_colour: { colour: "success", strength: "tint" } }), defaultFunnelDesign)).toBe(tint);
    expect(errors(card({ card_colour: { colour: "success", strength: "tint" } }))).toEqual([]);
    expect(errors(card({ card_colour: { colour: "success", strength: "dark" } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.card_colour.strength"]);
  });

  it("Studio picks the strength, off by default, saved only when Solid, and restored", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "card_colour")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script) && /^[\x00-\x7f]*$/.test(group.html())).toBe(true);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const colour = root.querySelector("#lg-l3-card_colour")!;
    const strength = root.querySelector("#lg-l3-card_colour_strength")!;
    expect(root.querySelector('label[for="lg-l3-card_colour_strength"]')!.textContent).toBe("Strength");
    expect(strength.querySelectorAll("option").map(o => [o.getAttribute("value"), o.textContent]))
      .toEqual([["", "Light tint"], ["solid", "Solid"]]);
    const node = card() as Node & { props: Fields };
    handlers!.populate(node, root);
    expect(strength.value).toBe("");
    colour.value = "brand_primary";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "brand_primary" } });
    strength.value = "solid";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "brand_primary", strength: "solid" } });
    expect(errors(node)).toEqual([]);
    strength.value = "";
    colour.value = "";
    handlers!.populate(node, root);
    expect([colour.value, strength.value]).toEqual(["brand_primary", "solid"]);
    colour.value = "";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({});
  });
});

// --- Board Preview pictures (legacy POST /variants/:id/preview) -------------------

type Statement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type Sqlite = { prepare(sql: string): Statement; [method: string]: unknown };
const RUN_SCRIPT = "exec";
function runScript(sdb: Sqlite, sql: string): void {
  (sdb[RUN_SCRIPT] as (s: string) => void).call(sdb, sql);
}
function sqlite(): Sqlite | null {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (name: string) => unknown }).getBuiltinModule;
  const mod = typeof getBuiltin === "function" ? getBuiltin("node:sqlite") as { DatabaseSync?: new (p: string) => Sqlite } : null;
  return mod?.DatabaseSync ? new mod.DatabaseSync(":memory:") : null;
}
function d1(sdb: Sqlite): D1Database {
  return {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { binds = a; return stmt; },
        async first() { return sdb.prepare(sql).get(...binds) ?? null; },
        async all() { return { results: sdb.prepare(sql).all(...binds), success: true, meta: {} }; },
        async run() {
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      const results: unknown[] = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  } as unknown as D1Database;
}
function kv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) { return store.get(key) ?? null; },
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async put(key: string, value: string) { store.set(key, value); },
    async delete(key: string) { store.delete(key); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}
const MIGRATIONS = [
  "0036_leadgen_core.sql", "0037_leadgen_analytics_mirror.sql", "0038_leadgen_revenue_infra.sql",
  "0039_leadgen_conversion_dedupe.sql", "0040_leadgen_runtime_context.sql", "0041_leadgen_frame_theme.sql",
  "0042_leadgen_pages.sql", "0043_leadgen_routing_rules.sql", "0044_leadgen_redirect_pct.sql",
  "0045_leadgen_persona_quota.sql", "0046_leadgen_rework_m1_variants.sql", "0047_leadgen_rework_m2_shared_pages.sql",
  "0048_leadgen_rework_m3_routing.sql", "0049_leadgen_rework_m4_m5_defaults_templates.sql",
  "0050_leadgen_rework_m6_grid_expansion.sql", "0051_leadgen_rework_m7_slider_collapse.sql",
  "0052_leadgen_rework_m9_address_fields.sql", "0053_leadgen_rework_m12_othergroup_retirement.sql",
];
const db = sqlite();
const photo = "2026/12/08/future-self.png";

afterEach(() => configureImageTransforms(undefined));

(db ? describe : describe.skip)("Board Preview shows uploaded pictures", () => {
  it("the legacy preview ({} body) asks for plain /media/ like the Studio canvas; the visitor page keeps resized addresses", async () => {
    const sdb = db!;
    runScript(sdb,
      "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT, vertical_slug TEXT, status TEXT, content_version INTEGER DEFAULT 1, settings_version INTEGER DEFAULT 1);" +
      "CREATE TABLE domains (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, status TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "CREATE TABLE site_settings (site_id TEXT, key TEXT, value TEXT);",
    );
    for (const file of MIGRATIONS) runScript(sdb, readFileSync(join(TEST_DIR, "../migrations", file), "utf8"));
    const env = {
      DB: d1(sdb), CACHE: kv(), MEDIA: {} as R2Bucket, APP_ENV: "test",
      ADMIN_HOST: "cms.kodigital.app", ADMIN_BASE_URL: "https://cms.kodigital.app", ADMIN_BASE_PATH: "/admin",
      DEV_BYPASS_AUTH: "true", LEADGEN_CONFIG_SIGNING_KEY: "test-only-signing-key",
    } as unknown as Env;
    const API = "/api/admin/leadgen";
    const init = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const created = await admin.request(`${API}/quotes`, init("POST", { quote_name: "F4", activity: "quote_funnel", verticals: ["life"] }), env);
    expect(created.status, await created.clone().text()).toBe(201);
    const variant = ((await created.json()) as { funnels: Array<{ variants: Array<{ public_id: string }> }> }).funnels[0]!.variants[0]!.public_id;
    const picture = { type: "ImageBlock", question_id: "future", props: { source: "media", logoMediaId: photo, alt: "Future you" } };
    sdb.prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, address_validation_enabled, status) VALUES (?, 'Future', 'quote_funnel', 'life', 'Future', ?, 'button', 0, 'active')",
    ).run(mintPublicId("section"), JSON.stringify({ components: [picture] }));
    const { id } = sdb.prepare("SELECT id FROM leadgen_sections WHERE section_name = 'Future'").get() as { id: number };
    const put = await admin.request(`${API}/variants/${variant}`, init("PUT", { sections: [{ section_id: id }] }), env);
    expect(put.status, await put.clone().text()).toBe(200);

    const res = await admin.request(`${API}/variants/${variant}/preview`, init("POST", {}), env);
    expect(res.status, await res.clone().text()).toBe(200);
    const shown = ((await res.json()) as { preview: { desktop: string; mobile: string } }).preview;
    for (const html of [shown.desktop, shown.mobile]) {
      expect(parseHtml(html).querySelector('[data-question-id="future"] img')!.getAttribute("src")).toBe(`/media/${photo}`);
      expect(html).not.toContain("/cdn-cgi/");
    }
    // The visitor render of the same part keeps its resized address.
    expect(renderComponent(picture as unknown as Node, defaultFunnelDesign)).toContain("/cdn-cgi/image/");
  });
});
