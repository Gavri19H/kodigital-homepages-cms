// Check 7 (S2 slice 3.7) drawing harness: one look saved through the real admin handler, one place drawn. Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — the look is saved on
// the funnel's saved theme (the design language) and the same card is drawn in the place under test.
// The I4 approach (test/dyn-look-i4-four-places.test.ts setup / saveLook / drawAll), copied here because the I4 test
// exports none of it: sqlite seeded from the committed production-config fixture, one newer-engine funnel with a saved
// theme picked at run time (no ids written here), the theme saved by PATCH /api/admin/leadgen/themes/:id {looks}
// through the real admin router, the card drawn by todayRenderer() (page, canvas) and todayAdminRenderer()
// (preview, Play). S2-R6-2 (S0: the editor canvas is one of the four places; no "not applicable"): the canvas is the
// edit canvas opened in the funnel — its re-render with the funnel's frame (canvasRequestBody) painted into the canvas
// frame document — and Play is the document Play assembles in the browser from its screen and the funnel's frame
// reply (playDocument, studio/play.ts assemble).
import { isDeepStrictEqual } from "node:util";
import { chromium, type Browser } from "playwright";
import { vi } from "vitest";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import { previewRequestBody } from "../../src/admin/leadgen/studio/preview";
import { componentSeedTemplates, studioCanvasFrameSrcdoc, studioTypeMeta } from "../../src/admin/leadgen/ui-section-studio";
import admin from "../../src/admin/router";
import { validateSectionContent } from "../../src/public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../src/public/leadgen/components/registry";
import { ROLES, lookKeyOffered, roleSelectors } from "../../src/public/leadgen/look/index";
import type { Env } from "../../src/env";
import type { ResolvedActivatedFunnel } from "../../src/public/leadgen/resolver";
import { MEDIA_PENDING_REF } from "../../src/public/view-models/media-url";
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer, type Renderer } from "./dyn-look-base";
import { todayAdminRenderer, type AdminRenderer } from "./dyn-look-preview";
import { ctxCapture, makeKvStub, settle } from "./leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./x06-a2-sqlite";

const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";

export const PLACES = ["page", "canvas", "preview", "play"] as const;
export type Place = (typeof PLACES)[number];
/** X34: the two drawings of the bar and labels inside the progress row. "bar" = the classic bar with its step label
 *  shown (drawn by the server in every place, designs/frame.ts renderProgressBar: .lg-progress-track,
 *  .lg-progress-fill, the label [data-lg-progress-label]); "steps" = the fixture funnel's own named steps
 *  ([data-lg-progress-*], [data-lg-step-on]), which canvas and preview draw on the server (progress-preview.ts) and
 *  the page and Play leave to the steps script. */
export const PROGRESS = ["bar", "steps"] as const;
export type Progress = (typeof PROGRESS)[number];
/** The drawing a role is measured on by default: the classic bar for the roles drawn inside the progress row, the
 *  funnel's stored frame (null) for every other role. */
export const progressOf = (role?: string): Progress | null =>
  ROLES.find(r => r.id === role)?.elements.some(e => e.within === "progress_row") ? "bar" : null;

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

/** A funnel the pages draw: its version, its sections in order and its largest, the visitor page's input and the canvas
 *  frame document of its largest section. */
export interface Stage {
  funnel: Row; variant: Row; sections: Row[]; section: Row; input: ResolvedActivatedFunnel; canvasShell: string;
}

export interface Check7Harness {
  db: SqliteDb; env: Env; store: Map<string, string>; themesJson: string; themeId: string;
  funnel: Row; variant: Row; input: ResolvedActivatedFunnel;
  /** CR-S3-5 / CR-S4-9 / CR-S5-9: a second funnel on the same saved theme holding every part type the Studio adds, used
   *  for a role × place only where the fixture funnel draws none of the role's elements. Absent (a harness built
   *  elsewhere, e.g. dyn-look-b7-controls): the fixture funnel draws every role. */
  everyPart?: Stage;
  /** X34: per progress drawing, its frame config (put over the funnel's stored one while a place is drawn with it) and
   *  the visitor page's input resolved with it. */
  progress: Record<Progress, { frame: string; input: ResolvedActivatedFunnel }>;
  /** The funnel's sections in their order, and its largest (the fallback section of canvas, preview and Play). */
  sections: Row[]; section: Row;
  /** The canvas frame document a canvas re-render is painted into. */
  canvasShell: string;
  today: Renderer; admin: AdminRenderer;
  /** The saved theme record as the fixture holds it (no looks saved). */
  record: Obj;
}

// The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel (as I4).
// `pane`: the Preview pane's request instead — the editor opened from the funnel (studio/preview.ts: frame_context +
// match_live), which draws the frame around the section (S2-R6: the editor's frame view).
function playBody(section: Row, funnel: Row, variant: Row, pane = false): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: parse(section.design_overrides_json), viewport: "mobile",
    funnelPublicId: pane ? funnel.public_id as string : null, ...(pane && { variantPublicId: variant.public_id as string }) });
  Object.assign(body, {
    ...(variant.funnel_design_id !== null && { design_id: variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: parse(section.design_overrides_json), continue_timing: parse(section.continue_timing_json),
    dyn: parse(section.dyn_json), display_mode: section.display_mode,
    ...(!pane && { runtime: true, theme_from: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id } }),
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}

async function adminCall(env: Env, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(LG + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
}

/** The document a preview/Play reply draws: the runtime events document (both its sheets), else css + html. */
function replyDocument(text: string): string {
  const preview = (JSON.parse(text) as { preview?: Obj }).preview ?? {};
  return typeof preview.events_html === "string" ? preview.events_html
    : `<!doctype html><style>${String(preview.css ?? "")}</style>${String(preview.html ?? "")}`;
}

/** The edit canvas's re-render request in the full editor opened in the funnel (ui-section-studio.ts renderCanvasNow
 *  body + studioCanvasDraftFetch): the funnel's frame (canvasFrameContext: the Preview pane's funnel and version,
 *  "Page frame" on), match_live when no top-level part is a frame part, and theme_id = the editor's start theme
 *  (canvasThemeId(): the theme all the quote's funnels use — the funnel's saved theme here). The R6 test compares these
 *  fields with the request the real editor sends on open. */
export function canvasRequestBody(section: Row, funnel: Row, variant: Row, quoteId: number, themeId: string): Record<string, unknown> {
  const content = JSON.parse(section.content_json as string) as { components?: { type?: string }[] };
  const timing = parse(section.continue_timing_json), dyn = parse(section.dyn_json) as Obj | null;
  const body: Record<string, unknown> = {
    content_json: JSON.stringify(content), viewport: "mobile", headline: section.headline_text ?? "",
    subheadline: section.subheadline_text ?? "", sim: { state: "selected", answers: {} },
    studio_hidden_buttons: true, design_overrides: parse(section.design_overrides_json),
  };
  if (timing || dyn?.continue_timing) Object.assign(body, { continue_timing: timing, dyn });
  body.theme_id = themeId;
  if (body.continue_timing || body.dyn || /"(button_look|hidden_typing|Checkout)"/.test(body.content_json as string)) {
    Object.assign(body, { studio_canvas: true, studio_funnel: funnel.public_id, studio_variant: variant.public_id });
  }
  Object.assign(body, { picture_editor: true, picture_quote: quoteId, section_public_id: section.public_id,
    frame_context: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id } });
  const framePart = (type: unknown) => typeof type === "string" && Object.hasOwn(COMPONENT_CATALOG, type) &&
    COMPONENT_CATALOG[type as keyof typeof COMPONENT_CATALOG].scope === "frame";
  if (!(content.components ?? []).some(n => framePart(n?.type))) body.match_live = true;
  return body;
}

/** The edit canvas as the editor paints a re-render: the reply's css + html replace the render region of the canvas
 *  frame document (renderCanvasNow: region.innerHTML = '<style>' + css + '</style>' + html). */
function canvasDocument(shell: string, text: string): string {
  const preview = (JSON.parse(text) as { preview?: Obj }).preview ?? {};
  const region = `<style>${String(preview.css ?? "")}</style>${String(preview.html ?? preview.desktop ?? "")}`;
  const painted = shell.replace(/(<div class="studio-canvas-render" id="lg-studio-canvas-render">)[\s\S]*(<\/div><\/body><\/html>)$/,
    (_all, open: string, close: string) => open + region + close);
  if (painted === shell) throw new Error("the canvas frame document has no render region");
  return painted;
}

// Play's document (studio/play.ts assemble, run in a browser as Play runs it): the screen's runtime document, with the
// funnel's frame reply (POST /variants/:id/preview {mode: "frame", play_header: true}, play.ts:1012-1014) put around it
// — play.ts:736 (body style), :771-784 + :807-821 (headerPreview: the frame's css, root class, the draft mount in the
// slot placeholder, the frame's style / header / back / progress / slot children) and :842-861 (frameLayout: slot and
// background). Not mirrored: the still Back of earlier screens (:785-806) and the config, packs and bridge scripts
// (:822-841, :862-879) — they draw inside the frame regions, not the regions' own boxes.
const ASSEMBLE = `(({ events, header, layout }) => {
  const doc = new DOMParser().parseFromString(events, "text/html"), mount = doc.querySelector("[data-lg-mount]");
  doc.head.appendChild(doc.createElement("style")).textContent = "body{margin:0;overflow-wrap:anywhere}";
  if (header) {
    const frame = new DOMParser().parseFromString(header.html, "text/html").getElementById("lg-funnel-root");
    const shell = doc.getElementById("lg-funnel-root");
    const css = doc.createElement("style");
    css.textContent = header.css;
    doc.head.appendChild(css);
    shell.className += " " + frame.className;
    shell.removeAttribute("style");
    shell.removeChild(mount);
    const placeholder = frame.querySelector("[data-lg-mount]");
    placeholder.parentNode.replaceChild(mount, placeholder);
    Array.from(frame.children).forEach(child => {
      if (child.tagName === "STYLE" || child.classList.contains("lg-frame-header") || child.classList.contains("lg-frame-back") ||
          child.classList.contains("lg-frame-progress") || child.classList.contains("lg-frame-slot")) {
        shell.appendChild(child);
      } else {
        const footerBack = child.querySelector(".lg-frame-back");
        if (footerBack) shell.appendChild(footerBack);
      }
    });
  }
  if (layout) {
    const frame = new DOMParser().parseFromString(layout.html, "text/html").getElementById("lg-funnel-root");
    const shell = doc.getElementById("lg-funnel-root");
    if (!shell.querySelector(".lg-frame-slot")) {
      const sheet = doc.createElement("style");
      sheet.textContent = layout.css;
      doc.head.appendChild(sheet);
      shell.className += " " + frame.className;
      shell.removeAttribute("style");
      Array.from(frame.children).forEach(child => { if (child.tagName === "STYLE") shell.appendChild(child); });
      const slot = frame.querySelector(".lg-frame-slot").cloneNode(false);
      slot.appendChild(mount);
      shell.appendChild(slot);
    }
    if (!shell.querySelector(".lg-frame-background")) shell.appendChild(frame.querySelector(".lg-frame-background"));
  }
  return "<!doctype html>" + doc.documentElement.outerHTML;
})`;
let assembler: Promise<Browser> | undefined;
async function playDocument(h: Check7Harness, stage: Stage, screen: string): Promise<string> {
  const events = (JSON.parse(screen) as { preview?: { events_html?: unknown } }).preview?.events_html;
  if (typeof events !== "string") throw new Error("Play's screen reply has no runtime document");
  const res = await adminCall(h.env, "POST", `/variants/${encodeURIComponent(String(stage.variant.public_id))}/preview`,
    { mode: "frame", play_header: true });
  if (res.status !== 200) throw new Error(`Play's frame reply ${res.status} ${res.text.slice(0, 160)}`);
  const reply = JSON.parse(res.text) as { preview: Obj; play_header?: unknown; play_frame?: boolean };
  const page = await (await (assembler ??= chromium.launch())).newPage();
  try {
    return await page.evaluate(`${ASSEMBLE}(${JSON.stringify({ events, header: reply.play_header ? reply.preview : null,
      layout: reply.play_frame ? reply.preview : null }).replace(/</g, "\\u003c")})`) as string;
  } finally { await page.close(); }
}

/** X34: `draw` run with the frame of `progress` stored on the funnel (canvas, preview and Play read it at each draw),
 *  the stored frame put back after; null draws the stored frame as it is. */
async function withProgress<T>(h: Check7Harness, progress: Progress | null, draw: () => Promise<T>): Promise<T> {
  if (progress === null) return draw();
  const stored = (h.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row).frame_config_json;
  h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(h.progress[progress].frame, h.funnel.id);
  try { return await draw(); } finally { h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(stored, h.funnel.id); }
}

/** One section of `stage` drawn in the canvas, the Preview pane (frame_context + match_live) or Play. */
function drawSection(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, section: Row, progress: Progress | null = null): Promise<string> {
  return withProgress(h, progress, () => drawStored(h, stage, place, section));
}
async function drawStored(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, section: Row): Promise<string> {
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  const { funnel, variant } = stage;
  if (place === "canvas") {
    const body = canvasRequestBody(section, funnel, variant, Number(funnel.quote_id), h.themeId);
    return canvasDocument(stage.canvasShell, await h.admin.preview(h.env.DB, h.env, body));
  }
  if (place === "play") return playDocument(h, stage, await h.admin.play(h.env.DB, h.env, playBody(section, funnel, variant)));
  return replyDocument(await h.admin.preview(h.env.DB, h.env, playBody(section, funnel, variant, true)));
}

/** How many elements of `role` a document draws, and whether one sits right after an element of a look role. */
async function roleIn(doc: string, role: string): Promise<{ n: number; after: boolean }> {
  const own = JSON.stringify(roleSelectors(role).join(","));
  const others = JSON.stringify(ROLES.flatMap(r => r.elements.filter(e => !e.pseudo).map(e => e.selector)));
  const page = await (await (assembler ??= chromium.launch())).newPage();
  try {
    return await page.evaluate(`(() => {
      const els = Array.from(new DOMParser().parseFromString(${JSON.stringify(doc)}, "text/html").querySelectorAll(${own}));
      return { n: els.length, after: els.some(el => { const prev = el.previousElementSibling;
        return !!prev && ${others}.some(s => prev.matches(s)); }) }; })()`) as { n: number; after: boolean };
  } finally { await page.close(); }
}

// The section a role is measured on in canvas, preview and Play (these draw one section): the stage's first section
// whose drawing in that place has an element of the role right after an element of a look role (so
// place.above_after.<role> can show there too, when the role offers it), else its first section with an element of the
// role; null when no section draws one.
// Chosen once per stage × role × place (× progress drawing).
const chosen = new Map<string, Promise<Row | null>>();
function sectionFor(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, role: string, progress: Progress | null = null): Promise<Row | null> {
  const key = `${stage.funnel.public_id} ${place} ${role} ${progress}`;
  let pending = chosen.get(key);
  if (!pending) chosen.set(key, pending = (async () => {
    const afterOffered = lookKeyOffered(role, "place.above_after.headline");
    let first: Row | null = null;
    for (const section of stage.sections) {
      const found = await roleIn(await drawSection(h, stage, place, section, progress), role);
      if (found.after || (found.n > 0 && !afterOffered)) return section;
      if (found.n > 0) first ??= section;
    }
    return first;
  })());
  return pending;
}

// CR-S3-5 / CR-S4-9 / CR-S5-9: a role × place is drawn on the fixture funnel when it draws an element of the role there
// (so every role it already draws is measured as before), else on the every-part funnel. The progress row's own
// drawings (X34) are the fixture funnel's.
const pageStage = new Map<string, Promise<Stage>>();
function stageOfPage(h: Check7Harness, role: string): Promise<Stage> {
  let pending = pageStage.get(role);
  if (!pending) pageStage.set(role, pending = (async () => {
    for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
    return !h.everyPart || (await roleIn(await h.today.page(h.input, h.record), role)).n > 0 ? fixtureStage(h) : h.everyPart;
  })());
  return pending;
}
const fixtureStage = (h: Check7Harness): Stage =>
  ({ funnel: h.funnel, variant: h.variant, sections: h.sections, section: h.section, input: h.input, canvasShell: h.canvasShell });

/** `role`'s elements drawn in one place under the saved theme `record` (the stored themes are what the preview reads):
 *  the page is the funnel's visitor page; canvas, preview and Play draw the role's section (sectionFor), on the fixture
 *  funnel or, where it draws none of the role's elements, on the every-part funnel. `progress`: the progress row's
 *  drawing (X34; default progressOf(role)). */
export async function drawPlace(h: Check7Harness, place: Place, record: Obj, role?: string,
  progress: Progress | null = progressOf(role)): Promise<string> {
  if (place === "page") {
    const stage = role === undefined || progress !== null ? fixtureStage(h) : await stageOfPage(h, role);
    for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
    return h.today.page(progress === null ? stage.input : h.progress[progress].input, record);
  }
  const fixture = fixtureStage(h);
  if (role === undefined) return drawSection(h, fixture, place, h.section, progress);
  const own = await sectionFor(h, fixture, place, role, progress);
  if (own || progress !== null || !h.everyPart) return drawSection(h, fixture, place, own ?? h.section, progress);
  const every = await sectionFor(h, h.everyPart, place, role);
  return drawSection(h, h.everyPart, place, every ?? h.everyPart.section);
}

// --- the every-part funnel (CR-S3-5, CR-S4-9, CR-S5-9) ------------------------------------------------------------
// Neutral test values only: names and ids below are made up here, the parts are the Studio's own new-part seeds.
const EVERY_PART = { funnel: "lgf_check7_every_part", variant: "lgv_check7_every_part", section: "lgs_check7_every_part" };

/** Every part type the Studio adds (studio/add-part.ts storedParts), each as the Studio adds it (ui-section-studio.ts
 *  makeNode + addComponentAt: the type's seed, its required field, two sample choices, default texts and numbers,
 *  child parts, then the tile's own props), in one section's content. `without`: part ids left out (planted cases). */
export function everyPartContent(without: readonly string[] = []): { components: Obj[] } {
  const seeds = componentSeedTemplates() as Record<string, Obj>, meta = studioTypeMeta() as Record<string, { required?: Obj }>;
  let n = 0;
  const node = (type: string): Obj => {
    const id = `q_check7_${++n}`;
    if (type === "QuestionHeadline") return { type, question_id: id, bind: "section_headline" };
    if (type === "Subheadline") return { type, question_id: id, bind: "section_subheadline" };
    const out: Obj = { ...structuredClone(seeds[type] ?? {}), type, question_id: id };
    const req = meta[type]?.required ?? {};
    const props = (): Obj => (out.props ??= {}) as Obj;
    if (req.internal_field) out.internal_field = `field_check7_${n}`;
    if (req.choices) {
      if (!(Array.isArray(out.choices) && out.choices.length >= 2)) {
        out.choices = [1, 2].map(i => ({ label: `Option ${i}`, value: `option_${i}`, analytics_id: `option_${i}`,
          ...(req.choice_icon ? { icon: "\u2605" } : {}), ...(req.choice_image ? { imageMediaId: MEDIA_PENDING_REF, image_alt: `Option ${i}` } : {}) }));
      }
    } else if (Array.isArray(out.choices) && out.choices.length === 0) delete out.choices;
    for (const k of (req.text_props as string[] | undefined) ?? []) {
      if (typeof props()[k] !== "string" || !(props()[k] as string).trim()) {
        props()[k] = k === "html" || k === "panelHtml" ? `Copy for ${type}` : k === "logoMediaId" ? MEDIA_PENDING_REF : `New ${type} text`;
      }
    }
    for (const k of (req.numeric_props as string[] | undefined) ?? []) if (typeof props()[k] !== "number") props()[k] = k === "max" ? 100 : 0;
    if (type === "TextBlock") {
      if (typeof props().role !== "string" || !(props().role as string).trim()) props().role = "heading";
      if (typeof props().text !== "string" || !(props().text as string).trim()) props().text = "New text";
    }
    return out;
  };
  const components = Object.entries(ADD_PART_TYPES).filter(([id]) => !without.includes(id)).map(([, part]) => {
    const out = node(part.type);
    if (part.childTypes?.length) out.children = part.childTypes.map(node);
    if (part.defaultProps) Object.assign((out.props ??= {}) as Obj, structuredClone(part.defaultProps));
    return out;
  });
  return { components };
}

/** Adds the every-part funnel next to the fixture funnel: the same quote, saved theme and frame (footer shown on every
 *  screen), one version, one section holding everyPartContent(). */
function addEveryPart(db: SqliteDb, funnel: Row, variant: Row, section: Row, content = everyPartContent()): { funnel: Row; variant: Row; section: Row } {
  const problems = validateSectionContent(content).errors;
  if (problems.length) throw new Error(`the every-part section is not one the Studio saves: ${JSON.stringify(problems.slice(0, 3))}`);
  const insert = (table: string, row: Record<string, unknown>): Row => {
    const { id: _id, ...cols } = row;
    const keys = Object.keys(cols);
    const { lastInsertRowid } = db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
      .run(...keys.map(k => cols[k])) as { lastInsertRowid: number | bigint };
    return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(Number(lastInsertRowid)) as Row;
  };
  const frame = parse(funnel.frame_config_json) as Obj;
  const f = insert("leadgen_funnels", { ...funnel, public_id: EVERY_PART.funnel, funnel_name: "Check 7 every part",
    frame_config_json: JSON.stringify({ ...frame, footer: { ...(frame.footer as Obj), enabled: true, show_on: "always" } }) });
  const v = insert("leadgen_funnel_variants", { ...variant, public_id: EVERY_PART.variant, funnel_id: f.id, status: "active", ab_test_id: null });
  const s = insert("leadgen_sections", { ...section, public_id: EVERY_PART.section, section_name: "Check 7 every part",
    headline_text: "Sample headline", subheadline_text: "Sample subheadline", image_json: null, content_json: JSON.stringify(content),
    content_html: null, continue_mode: "button", design_overrides_json: null, display_mode: null, continue_timing_json: null, dyn_json: null });
  insert("leadgen_funnel_variant_sections", { variant_id: v.id, quote_id: null, section_id: s.id, position: 0, page_id: null, slot_id: null });
  return { funnel: f, variant: v, section: s };
}

let harness: Promise<Check7Harness> | undefined;
/** The fixture database, the picked funnel and both renderer sets; built once per run. */
export function setup(): Promise<Check7Harness> {
  return harness ??= (async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    // A save's cache purge lists by prefix; the shared stub's list ignores it and would wipe the themes key.
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    const themesJson = JSON.stringify(themes);
    store.set(THEMES_KEY, themesJson);
    let picked: { funnel: Row; themeId: string } | undefined;
    for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
      const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
      if (typeof themeId !== "string" || !(themeId in themes)) continue;
      const engine = await adminCall(env, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) { picked = { funnel, themeId }; break; }
    }
    if (!picked) throw new Error("no newer-engine funnel with a saved theme in the fixture");
    const { themeId } = picked;
    // Every frame role needs a role element before it for place.above_after (check 7, no "not applicable"): the fixture
    // funnel hides its header and puts the progress row first, so nothing precedes the progress row. Its frame shows
    // the header with the progress row under it here — the Frame settings Header on, Progress "Under the header".
    const config = parse(picked.funnel.frame_config_json) as Obj;
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(JSON.stringify({ ...config,
      header: { ...(config.header as Obj), enabled: true }, progress: { ...(config.progress as Obj), position: "under_header" } }), picked.funnel.id);
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(picked.funnel.id) as Row;
    // X34: the roles inside the progress row are drawn on this frame with Back in the header, so their bar opens the
    // row right under the header row (Back beside it is no look role's element, and place.above_after needs one right
    // before; no "not applicable"): "steps" keeps the funnel's named steps, "bar" turns on Progress "Bar" + "Show label".
    const stored = parse(funnel.frame_config_json) as Obj;
    const frameOf = (progress: Obj) => JSON.stringify({ ...stored, progress: { ...(stored.progress as Obj), ...progress },
      back: { ...(stored.back as Obj), position: "in_header" } });
    const frames: Record<Progress, string> = { bar: frameOf({ style: "bar", show_label: true }), steps: frameOf({}) };
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id) as Row;
    const sections = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
      WHERE v.variant_id=? ORDER BY v.position, v.id`).all(variant.id) as Row[];
    const section = [...sections].sort((a, b) => String(b.content_json).length - String(a.content_json).length ||
      Number(a.id) - Number(b.id))[0]!;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    // Today's drawings only: the harness needs no baseline, so its tests also run without base.txt (CI).
    const [today, adminToday] = await Promise.all([todayRenderer(), todayAdminRenderer()]);
    const input = await today.resolve(env.DB, site, funnel, variant);
    const design = today.design(variant.funnel_design_id as string | null);
    const canvasShell = studioCanvasFrameSrcdoc(parse(section.content_json) as Parameters<Renderer["canvas"]>[0], design,
      { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string });
    const progress = {} as Check7Harness["progress"];
    for (const p of PROGRESS) {
      db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(frames[p], funnel.id);
      progress[p] = { frame: frames[p], input: await today.resolve(env.DB, site, { ...funnel, frame_config_json: frames[p] }, variant) };
    }
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(funnel.frame_config_json, funnel.id);
    const every = addEveryPart(db, funnel, variant, section);
    const everyEngine = await adminCall(env, "GET", `/funnels/${encodeURIComponent(EVERY_PART.funnel)}/engine`);
    if (everyEngine.status !== 200 || (JSON.parse(everyEngine.text) as { dyn_engine?: boolean }).dyn_engine !== true) {
      throw new Error(`the every-part funnel is not on the newer engine (${everyEngine.status} ${everyEngine.text.slice(0, 160)})`);
    }
    const everyPart: Stage = { ...every, sections: [every.section], input: await today.resolve(env.DB, site, every.funnel, every.variant),
      canvasShell: studioCanvasFrameSrcdoc(parse(every.section.content_json) as Parameters<Renderer["canvas"]>[0],
        today.design(every.variant.funnel_design_id as string | null),
        { headline_text: every.section.headline_text as string, subheadline_text: every.section.subheadline_text as string }) };
    return { db, env, store, themesJson, themeId, funnel, variant, sections, section, input, progress, canvasShell, everyPart,
      today, admin: adminToday, record: (themes as Record<string, Obj>)[themeId]! };
  })();
}

/** Saves `look` for `role` on the funnel's saved theme through the real PATCH /themes/:id handler (from the fixture's
 *  themes each time); the stored record, or why not. */
export async function saveLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
  h.store.set(THEMES_KEY, h.themesJson);
  const res = await adminCall(h.env, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, { looks: { [role]: look } });
  if (res.status !== 200) return `the theme save was refused (${res.status} ${res.text.slice(0, 160)})`;
  const record = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId];
  const stored = isObj(record?.looks) ? record.looks[role] : undefined;
  return record && isDeepStrictEqual(stored, look) ? record
    : `the theme save kept ${JSON.stringify(stored ?? null)} instead of ${JSON.stringify(look)}`;
}

/** Puts the fixture's themes back and closes the database (afterAll). */
export async function teardown(): Promise<void> {
  vi.unstubAllGlobals();
  await (await assembler?.catch(() => undefined))?.close();
  const h = await harness?.catch(() => undefined);
  if (!h) return;
  h.store.set(THEMES_KEY, h.themesJson);
  h.db.close();
}
