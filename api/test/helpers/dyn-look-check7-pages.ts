// Check 7 (S2 slice 3.7) drawing harness: one look saved through the real admin handler, one place drawn. Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — the look is saved on
// the saved theme, the funnel itself or the part that owns the setting.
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
import { load, measureArgs, measureInPage } from "../../scripts/dyn-look/check7";
import { embedFn } from "../../src/admin/leadgen/embed-fn";
import { entryForNode } from "../../src/admin/leadgen/inspector/engine";
import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import { studioDrawing } from "../../src/admin/leadgen/studio/dynamic-preview";
import { studioOffersScript } from "../../src/admin/leadgen/studio/play";
import { previewRequestBody } from "../../src/admin/leadgen/studio/preview";
import { studioCanvasFrameSrcdoc } from "../../src/admin/leadgen/ui-section-studio";
import admin from "../../src/admin/router";
import { PUBLIC_ID_PREFIXES, ULID_LENGTH } from "../../src/leadgen/ids";
import { validateSectionContent, type LeadgenChoice, type LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../src/public/leadgen/components/registry";
import { variablesArea } from "../../src/public/leadgen/dynamic/l1/area";
import { rankBarCss, rankBarWidth } from "../../src/public/leadgen/dynamic/l3/rank-bar";
import { progressArea } from "../../src/public/leadgen/dynamic/l6/progress-area";
import { projectCheckout } from "../../src/public/leadgen/dynamic/l9/model";
import { valueCanvasScript } from "../../src/public/leadgen/dynamic/r6-p06/preview-values";
import { paintLayoutCanvas } from "../../src/public/leadgen/dynamic/r6-p07/canvas";
import { bindChartCanvas } from "../../src/public/leadgen/dynamic/r6-p10/canvas";
import { EVENT_VISUAL_FINISHED } from "../../src/public/leadgen/dynamic/shared/actions";
import { ROLES, lookKeyOffered, lookSaveRequests, planLookSave, roleById,
  type LookValues } from "../../src/public/leadgen/look/index";
import { indexedField } from "../../src/public/leadgen/look/binding-fields";
import { frameMarkup } from "../../src/public/leadgen/look/shape";
import { loadRedirectLook, renderRedirectMarkup } from "../../src/public/leadgen/redirect/screen";
import { MAP_ROWS, rowsForKey } from "../../src/public/leadgen/look/map/index";
import { itemMembers } from "../../src/public/leadgen/look/project";
import type { Env } from "../../src/env";
import type { ResolvedActivatedFunnel } from "../../src/public/leadgen/resolver";
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer, type Renderer } from "./dyn-look-base";
import { chartDrawing, parts as charts } from "./dyn-look-check7-charts";
import { parts as indicators } from "./dyn-look-check7-indicators";
import { makePart, parts as inputs } from "./dyn-look-check7-inputs";
import { parts as surfaces } from "./dyn-look-check7-surfaces";
import { todayAdminRenderer, type AdminRenderer } from "./dyn-look-preview";
import { ctxCapture, makeKvStub, settle } from "./leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./x06-a2-sqlite";

const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";

export const PLACES = ["page", "canvas", "preview", "play"] as const;
export type Place = (typeof PLACES)[number];
/** Count each limited cell separately in the check 7 summary. The Studio stills contain only the trigger. */
export function placeLimitation(role: string, place: Place): string | undefined {
  if (role === "popup" && (place === "canvas" || place === "preview")) {
    return "pop-up style shows in Play, not the Studio canvas";
  }
}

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

/** One saved version, its sections in order and the canvas shell of its fallback section. */
export interface Stage {
  funnel: Row; variant: Row; sections: Row[]; section: Row; input: ResolvedActivatedFunnel; canvasShell: string;
}

export interface Check7Harness extends Stage {
  db: SqliteDb; env: Env; store: Map<string, string>; themesJson: string; themeId: string;
  /** A second funnel on the same saved theme, for targets the original fixture cannot draw. */
  everyPart?: Stage;
  /** A state can require a different tile from the ordinary drawing of its role. */
  trigger?: string;
  /** X34: per progress drawing, its frame config (put over the funnel's stored one while a place is drawn with it) and
   *  the visitor page's input resolved with it. */
  progress: Record<Progress, { frame: string; input: ResolvedActivatedFunnel }>;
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
    : `<!doctype html><meta charset="utf-8"><style>${String(preview.css ?? "")}</style>${String(preview.html ?? "")}`;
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
// background). Back plays two screens (:749-771) so the engine owns the real history and control.
const ASSEMBLE_PLAY = `(({ events, header, layout, previous }) => {
  const doc = new DOMParser().parseFromString(events, "text/html"), mount = doc.querySelector("[data-lg-mount]");
  if (previous) {
    // The preceding Continue screen needs no additional packs. Keep the second screen's engine and styles.
    const first = new DOMParser().parseFromString(previous, "text/html");
    const config = doc.getElementById("lg-config"), data = JSON.parse(config.textContent);
    const next = mount.querySelector("[data-lg-section]");
    next.hidden = true;
    next.dataset.lgIndex = "1";
    data.sections[0].section_index = 1;
    data.sections.unshift(JSON.parse(first.getElementById("lg-config").textContent).sections[0]);
    config.textContent = JSON.stringify(data).replace(/</g, "\\\\u003c");
    mount.insertBefore(first.querySelector("[data-lg-section]"), next);
  }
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
    Array.from(frame.children).forEach(child => shell.appendChild(child));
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
async function assemble(script: string, data: Obj): Promise<string> {
  const page = await (await (assembler ??= chromium.launch())).newPage();
  try {
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    return await page.evaluate<string>(`${script}(${JSON.stringify(data).replace(/</g, "\\u003c")})`);
  } finally { await page.close(); }
}

async function playDocument(h: Check7Harness, stage: Stage, screen: string, previous?: Row): Promise<string> {
  const preview = (JSON.parse(screen) as { preview?: Obj }).preview;
  let events = preview?.events_html;
  if (typeof events !== "string") throw new Error("Play's screen reply has no runtime document");
  // Play supplies its own unsigned Studio prices to the checkout pack (studio/play.ts assemble).
  if (stage === h.everyPart && isObj(preview?.studio_offers)) {
    const prices = studioOffersScript(preview.studio_offers);
    events = events.replace(/<\/body><\/html>$/, () => prices + "</body></html>");
  }
  const res = await adminCall(h.env, "POST", `/variants/${encodeURIComponent(String(stage.variant.public_id))}/preview`,
    { mode: "frame", play_header: true });
  if (res.status !== 200) throw new Error(`Play's frame reply ${res.status} ${res.text.slice(0, 160)}`);
  const reply = JSON.parse(res.text) as { preview: Obj; play_header?: unknown; play_frame?: boolean };
  const earlier = previous && await h.admin.play(h.env.DB, h.env, playBody(previous, stage.funnel, stage.variant));
  return assemble(ASSEMBLE_PLAY, { events, previous: earlier && replyDocument(earlier), header: reply.play_header ? reply.preview : null,
    layout: reply.play_frame ? reply.preview : null });
}

/** X34: `draw` run with the frame of `progress` stored on the funnel (canvas, preview and Play read it at each draw),
 *  the stored frame put back after; null draws the stored frame as it is. */
async function withProgress<T>(h: Check7Harness, progress: Progress | null, draw: () => Promise<T>): Promise<T> {
  if (progress === null) return draw();
  const stored = (h.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row).frame_config_json;
  h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(h.progress[progress].frame, h.funnel.id);
  try { return await draw(); } finally { h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(stored, h.funnel.id); }
}

function shellFor(today: Renderer, variant: Row, section: Row): string {
  return studioCanvasFrameSrcdoc(parse(section.content_json) as Parameters<Renderer["canvas"]>[0],
    today.design(variant.funnel_design_id as string | null),
    { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string });
}

// Studio paints comparisons, slides and charts from the saved draft outside the script-free iframe.
// Use its actual painters on the admin reply, including the Preview pane's own load path.
const ASSEMBLE_STUDIO = `(async ({ html, canvas, state, slides, chart }) => {
  const pane = document.createElement("iframe");
  pane.setAttribute("sandbox", "allow-same-origin");
  if (canvas) pane.id = "lg-studio-canvas-frame";
  else pane.className = "studio-preview-canvas";
  pane.srcdoc = html;
  const loaded = new Promise(resolve => pane.onload = resolve);
  document.body.appendChild(pane);
  await loaded;
  if (chart) {
    // Feed Studio's helper frame the real runtime reply for the same section.
    window.__LG_INSPECTOR__ = { studio: { state: () => state, draftSection: () => state } };
    pane.chartRequest = chart.request;
    pane.chartAnswers = chart.reply.preview.chart_answers;
    const fetch = async () => ({ ok: true, json: async () => chart.reply });
    const pending = Array.from(pane.contentDocument.querySelectorAll('[data-lg-dyn="Visual"]'),
      host => new Promise(resolve => host.addEventListener("${EVENT_VISUAL_FINISHED}", resolve, { once: true })));
    // The same painter hydrates InPageProgress. It marks the populated list without emitting Visual's event.
    const progress = pane.contentDocument.querySelector('[data-lg-dyn="InPageProgress"]');
    if (progress) pending.push(new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (progress.querySelector("[data-lg-inpage-progress][data-p10-painted]")) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(progress, { subtree: true, attributeFilter: ["data-p10-painted"] });
    }));
    ${bindChartCanvas}
    await Promise.race([Promise.all(pending), new Promise(resolve => setTimeout(resolve, 3000))]);
  } else if (slides) {
    const drawLayout = ${embedFn(paintLayoutCanvas)};
    drawLayout(pane.contentDocument, state.content.components, {}, ${embedFn(rankBarWidth)}, ${JSON.stringify(rankBarCss)});
  } else {
    const inspector = { studio: { state: () => state } };
    ${valueCanvasScript}
    await Promise.resolve();
  }
  return "<!doctype html>" + pane.contentDocument.documentElement.outerHTML;
})`;

/** One section of the selected version drawn in the canvas, the Preview pane or Play. */
function drawSection(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, section: Row, progress: Progress | null = null): Promise<string> {
  return withProgress(h, progress, async () => {
    const html = await drawStored(h, stage, place, section);
    if (place === "play") return html;
    const content = parse(section.content_json) as { components: LeadgenComponentNode[] };
    const hasSlides = (node: LeadgenComponentNode): boolean =>
      entryForNode(node) === "part-slides" || !!node.children?.some(hasSlides);
    const slides = content.components.some(hasSlides);
    let chart;
    if (stage === h.everyPart && content.components.some(node => {
      const entry = entryForNode(node);
      return entry === triggerPart.chart_drawing || entry === "part-in-page-progress";
    })) {
      const { funnel, variant } = stage;
      const request = { ...playBody(section, funnel, variant), studio_canvas: true,
        studio_funnel: funnel.public_id, studio_variant: variant.public_id };
      chart = { request, reply: JSON.parse(await h.admin.preview(h.env.DB, h.env, request)) };
    }
    if (!chart && !slides && (stage !== h.everyPart || section.section_name !== "part-beforeafter")) return html;
    return assemble(ASSEMBLE_STUDIO, { html, canvas: place === "canvas", slides, chart,
      state: { public_id: section.public_id, content } });
  });
}
async function drawStored(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, section: Row, previous?: Row): Promise<string> {
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  const { funnel, variant } = stage;
  const body = place === "canvas" ? canvasRequestBody(section, funnel, variant, Number(funnel.quote_id), h.themeId)
    : playBody(section, funnel, variant, place === "preview");
  // Both Studio stills draw validation on the server. Play validates the same empty field on Continue.
  if (place !== "play" && stage === h.everyPart && section.section_name === triggerPart.error_text) {
    body.sim = { state: "error", answers: {} };
  }
  if (place === "canvas") {
    const shell = section === stage.section ? stage.canvasShell : shellFor(h.today, variant, section);
    return canvasDocument(shell, await h.admin.preview(h.env.DB, h.env, body));
  }
  if (stage === h.everyPart && /"(Checkout|Visual|InPageProgress)"/.test(String(section.content_json))) {
    if (place === "preview") body.studio_preview = true;
    else Object.assign(body, { studio_funnel: funnel.public_id, studio_variant: variant.public_id });
  }
  if (place === "play") return playDocument(h, stage, await h.admin.play(h.env.DB, h.env, body), previous);
  return replyDocument(await h.admin.preview(h.env.DB, h.env, body));
}

// Load with checkLoad's local scripts and surface preparation. A matching server placeholder
// can remain hidden, and some elements only exist after the client starts.
async function roleIn(doc: string, role: string): Promise<{ n: number; after: boolean }> {
  const def = roleById(role);
  if (!def?.elements.length) return { n: 0, after: false };
  const page = await (await (assembler ??= chromium.launch())).newPage();
  try {
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await load(page, doc, role);
    return await page.evaluate(`(() => {
      // Use check 7's registered selectors and drawn order, including rows and wrappers.
      const read = () => ${embedFn(measureInPage)}(${JSON.stringify(measureArgs(def, []))});
      let readings = read();
      const targets = [...document.querySelectorAll("[data-check7]")].filter(el => !el.hidden);
      const visible = el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      const usable = el => {
        if (!visible(el)) return false;
        if (!${!!def.states?.hover}) return true;
        el.scrollIntoView({ block: "center", inline: "center" });
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      };
      let els = targets.filter(usable);
      // A later screen can supply a target, as in check 7's showScreenInPage. Only switch sibling
      // screens in this disposable probe. Never unhide a control or a placeholder.
      if (!els.length) for (const screen of new Set(targets.map(el => el.closest("[data-lg-section]")))) {
        if (!screen?.hidden) continue;
        for (const sibling of screen.parentElement.children) {
          if (sibling.matches("[data-lg-section]")) sibling.hidden = sibling !== screen;
        }
        els = targets.filter(usable);
        if (els.length) { readings = read(); break; }
      }
      const after = new Set(readings.filter(m => m.after.length).map(m => String(m.n)));
      return { n: els.length, after: els.some(el => after.has(el.dataset.check7)) };
    })()`) as { n: number; after: boolean };
  } finally { await page.close(); }
}

// These targets need a particular stored example: the staying toast, a required field,
// two placed neighbours, a picture after a mark, or both kinds of segmented chart.
const triggerPart: Readonly<Record<string, string>> = {
  popup: "part-group", error_text: "part-email", slot: "part-card", answer_picture: "part-picture-answers",
  chart_drawing: "part-bars-chart", chip: "part-addon-offer", back_button: "part-choice",
};

// Several tiles can share a selector. Prefer the variant the group made usable for this role.
const preferredPart: Readonly<Record<string, string>> = {
  pinned_bar: "part-sticky", unit_switch: "part-number",
  button: "part-button", button_text: "part-button", answer_tick: "part-picture-answers",
};

// Narrow the search to the declared sources before drawing. The editor identifies variants of
// the same stored type (e.g. a pinned Stack). A frame-only source repeats on every section.
function candidatesFor(stage: Stage, role: string, synthetic: boolean): Row[] {
  const parts = new Set(roleById(role)?.elements.map(e => e.part));
  const frame = parts.has("frame") || parts.has("page");
  if (synthetic) {
    const preferred = stage.sections.find(s => s.section_name === preferredPart[role]);
    const eligible = stage.sections.filter(s => s !== preferred && parts.has(String(s.section_name)));
    if (preferred) eligible.unshift(preferred);
    return frame && !eligible.length ? [stage.section] : eligible;
  }
  if (!parts.size) return [];
  if (frame && parts.size === 1) return stage.sections.slice(0, 1);
  const matches = (node: LeadgenComponentNode): boolean =>
    parts.has(entryForNode(node) ?? "") || !!node.children?.some(matches);
  return stage.sections.filter((section, index) => {
    if (frame && index === 0) return true;
    const content = parse(section.content_json) as { components: LeadgenComponentNode[] };
    return content.components.some(matches);
  });
}

// Cache by the actual saved stage. Planted versions can have the same public ids in separate databases.
const chosen = new Map<Stage, Map<string, Promise<Row | null>>>();
function sectionFor(h: Check7Harness, stage: Stage, place: Exclude<Place, "page">, role: string, progress: Progress | null): Promise<Row | null> {
  let cache = chosen.get(stage);
  if (!cache) chosen.set(stage, cache = new Map());
  const key = `${place} ${role} ${progress} ${h.trigger ?? ""}`;
  let pending = cache.get(key);
  if (!pending) cache.set(key, pending = (async () => {
    const trigger = h.trigger ?? triggerPart[role];
    if (trigger && h.everyPart) return stage === h.everyPart ? stage.sections.find(s => s.section_name === trigger) ?? null : null;
    const candidates = candidatesFor(stage, role, stage === h.everyPart);
    if (stage === h.everyPart && candidates.length === 1) return candidates[0]!;
    const afterOffered = lookKeyOffered(role, "place.above_after.headline");
    let first: Row | null = null;
    for (const section of candidates) {
      const found = await roleIn(await drawSection(h, stage, place, section, progress), role);
      if (found.after || (found.n > 0 && !afterOffered)) return section;
      if (found.n > 0) first ??= section;
    }
    // A matching element alone cannot exercise above_after. Try the seeded pair when available.
    if (first && stage === h && progress === null && h.everyPart && candidatesFor(h.everyPart, role, true).length) return null;
    // Some targets are created only by the client. Keep the eligible tile for the real measurement,
    // even if this place failed to draw it, so check 7 reports that failure on the intended section.
    return first ?? (stage === h.everyPart ? candidates[0] ?? null : null);
  })());
  return pending;
}

const pageStage = new Map<Check7Harness, Map<string, Promise<Stage>>>();
function stageOfPage(h: Check7Harness, role: string): Promise<Stage> {
  const every = h.everyPart;
  if (!every) return Promise.resolve(h);
  let cache = pageStage.get(h);
  if (!cache) pageStage.set(h, cache = new Map());
  let pending = cache.get(role);
  if (!pending) cache.set(role, pending = (async () => {
    if (h.trigger || triggerPart[role]) return every;
    return (await roleIn(h.today.page(h.input, h.record), role)).n ? h : every;
  })());
  return pending;
}

// Put both targets on one screen: Studio draws one section and the visitor
// client only starts a Visual's fill when its screen is entered.
function chartSection(stage: Stage): Row {
  const bars = stage.sections.find(s => s.section_name === triggerPart.chart_drawing);
  const scale = stage.sections.find(s => s.section_name === "part-scale");
  if (!bars || !scale) throw new Error("Missing check 7 bars or scale tile");
  const content = parse(bars.content_json) as { components: Obj[] };
  const other = parse(scale.content_json) as { components: Obj[] };
  chartDrawing(content.components[1]!, other.components[1]!);
  content.components.push(other.components[1]!);
  const { errors } = validateSectionContent(content, "button");
  if (errors.length) throw new Error(`Invalid check 7 charts: ${JSON.stringify(errors)}`);
  return { ...bars, content_json: JSON.stringify(content) };
}

const SLOT_PART_KEYS = ["place.row", "size.width", "place.bleed"] as const;

// Use a leaf with a mapped row action. TextBlock has no such action and a
// plain Stack is flattened out of the visitor's part sheet (config-dto.ts).
function slotSection(stage: Stage, look: Obj): Row {
  const card = stage.sections.find(s => s.section_name === triggerPart.slot);
  if (!card) throw new Error("Missing check 7 slot tile");
  const content = parse(card.content_json) as { components: LeadgenComponentNode[] };
  const children = content.components[1]!.children!;
  const picture = makePart("part-picture", 0);
  surfaces["part-picture"]!(picture);
  picture.question_id = children[0]!.question_id;
  // Keep the lone part's placement width (and thus its .lg-el) the same before and after bleed.
  if (look["place.row"] === "own") {
    picture.layout = { ...children[0]!.layout, ...(!("size.width" in look) && { width: "s" }) };
  } else delete children[1]!.layout;
  children[0] = picture as LeadgenComponentNode;
  return { ...card, content_json: JSON.stringify(content) };
}

// A named above_after needs both roles on the same screen. The catalogue normally puts only
// a heading or subheading before each tile. Use the same Studio seeds and validate the new order.
function neighbourContent(ids: readonly string[]): string {
  const components = ids.map((id, i) => {
    const elements = roleById(id)?.elements.filter(e => !e.pseudo && Object.hasOwn(ADD_PART_TYPES, e.part));
    // The bars tile has a Studio painter. Highlighted copy is seeded on the Text tile.
    const preferred = id === "highlight" ? "part-text" : triggerPart.chart_drawing;
    const part = elements?.find(e => e.part === preferred)?.part ?? elements?.[0]?.part;
    if (!part) throw new Error(`Missing check 7 tile for ${id}`);
    const node = seededPart(part, 2 * Object.keys(ADD_PART_TYPES).length + i + 1);
    if (node.type === "TextBlock" && (id === "chip" || id === "helper_text")) {
      node.props = { role: id === "chip" ? "category_label" : "helper", text: "More details" };
    }
    // A section can have only one binding per heading kind. Use the tile's own copy.
    if (node.bind) {
      delete node.bind;
      node.props = { text: "Sample heading" };
    }
    return node;
  });
  const content = { components };
  const { errors } = validateSectionContent(content, "button");
  if (errors.length) throw new Error(`Invalid check 7 neighbours: ${JSON.stringify(errors)}`);
  return JSON.stringify(content);
}

/** Keep the fixture where it draws the role, including both X34 progress drawings. The visitor page
 *  draws the entire selected version, the other places draw one of that version's sections. */
export async function drawPlace(h: Check7Harness, place: Place, record: Obj | null, role?: string,
  progress: Progress | null = progressOf(role), predecessor?: string): Promise<string> {
  const html = await drawDocument(h, place, record, role, progress, predecessor);
  if (role !== "info_card" || !h.everyPart) return html;
  const input = h.everyPart.input;
  const funnel = isObj(record?.funnel) ? { ...input.funnel, ...record.funnel } : input.funnel;
  const look = await loadRedirectLook(h.env, { ...input, funnel });
  if (!look) throw new Error("Missing check 7 redirect look");
  const banner = renderRedirectMarkup({ display: "banner", seconds: 10, look, brand: "Sample", logo_url: null,
    cards_html: "", slot: 0, brid: "sample", faid: "sample", stay_mode: "none", stay_key: "" })
    .replace("data-lg-redirect", 'data-lg-rd-live data-lg-rd-run="countdown"');
  return html.replace("</body>", () => `<div class="lg-preview">${banner}</div></body>`);
}

async function drawDocument(h: Check7Harness, place: Place, record: Obj | null, role: string | undefined,
  progress: Progress | null, predecessor?: string): Promise<string> {
  // draw(null) passes the fixture record itself. Even the first section probe reads the theme from KV.
  if (record === h.record) h.store.set(THEMES_KEY, h.themesJson);
  // The page takes the saved row directly. Studio and Play read it from the database.
  if (isObj(record?.funnel)) {
    const stage = h.everyPart!;
    const funnel = { ...stage.input.funnel, ...record?.funnel };
    if (place === "page") return h.today.page({ ...stage.input, funnel }, h.record);
    const put = h.db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE id=?");
    put.run(funnel.theme_json, funnel.frame_config_json, funnel.id);
    try { return await drawSection(h, stage, place, stage.section); }
    finally { put.run(stage.funnel.theme_json, stage.funnel.frame_config_json, funnel.id); }
  }
  if (role && predecessor) {
    // The progress row belongs to the frame. Its first content tile must open the screen.
    const frame = predecessor === "progress_row";
    const stage = frame ? h : h.everyPart;
    if (!stage) throw new Error("Missing check 7 every-part fixture");
    const content_json = neighbourContent(frame ? [role] : [predecessor, role]);
    if (place !== "page") {
      const section = { ...stage.sections[0]!, content_json, continue_mode: "button" };
      return drawSection(h, stage, place, section, frame ? "bar" : null);
    }
    const input = structuredClone(frame ? h.progress.bar.input : stage.input);
    Object.assign(input.sections[0]!.section, { content_json, continue_mode: "button" });
    return h.today.page(input, record);
  }
  const chart = role === "chart_drawing" && h.everyPart;
  const inpage = h.trigger === "part-in-page-progress";
  if (inpage) progress = null; // The frame's bar/steps are a different part.
  const savedPart = (chart || role === "slot" || inpage) && isObj(record?.stored) && isObj(record?.draft);
  let replacement = savedPart ? (place === "page" ? record?.stored : record?.draft) as Row : chart && chartSection(chart);
  let prices = "";
  if (role === "chip" && h.everyPart) {
    // Keep the category chip alongside the badge. Only a badge has a pickable plan ancestor.
    const { sections, funnel, variant } = h.everyPart;
    const addon = sections.find(s => s.section_name === triggerPart.chip);
    if (!addon) throw new Error("Missing check 7 add-on offer");
    const content = parse(addon.content_json) as { components: LeadgenComponentNode[] };
    const category = makePart("part-text", 0);
    category.props = { role: "category_label", text: "Extras" };
    content.components.splice(1, 0, category as LeadgenComponentNode);
    const { errors } = validateSectionContent(content, "button");
    if (errors.length) throw new Error(`Invalid check 7 chips: ${JSON.stringify(errors)}`);
    replacement = { ...addon, content_json: JSON.stringify(content) };
    if (place === "page") {
      // The offline visitor pack needs the same local prices as Play to build the plan cards.
      const { offers } = await studioDrawing(h.env.DB, content.components, {}, funnel.public_id, variant.public_id);
      prices = studioOffersScript(offers);
    }
  } else if (h.trigger === "part-button" || h.trigger === "part-text") {
    // Both drawings need the same active surface. Keep the ordinary button and toast fixtures intact.
    const section = h.everyPart?.sections.find(s => s.section_name === h.trigger);
    if (!section) throw new Error(`Missing check 7 ${h.trigger} section`);
    if (h.trigger === "part-text") replacement = { ...section, display_mode: "popup" };
    else {
      const content = parse(section.content_json) as { components: LeadgenComponentNode[] };
      const button = content.components[1]!;
      button.props = { ...button.props, dyn: { stick: { to: "bottom" }, button_look: { fade: true } } };
      const { errors } = validateSectionContent(content, "button");
      if (errors.length) throw new Error(`Invalid check 7 pinned button: ${JSON.stringify(errors)}`);
      replacement = { ...section, content_json: JSON.stringify(content) };
    }
  }
  if (place === "page") {
    const stage = role === undefined || progress !== null ? h : await stageOfPage(h, role);
    for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
    if (replacement) {
      const input = structuredClone(stage.input);
      if (chart) {
        // Move the scale, keeping the rest of the catalogue and the cached version intact.
        const scale = input.sections.find(s => s.section.section_name === "part-scale")!.section;
        const content = parse(scale.content_json) as { components: Obj[] };
        content.components.pop();
        scale.content_json = JSON.stringify(content);
      }
      const section = input.sections.find(s => s.section.id === replacement.id)!.section;
      if (replacement.display_mode === "popup") {
        // Resolved popups are additional sections outside the ordered page plan (resolver.ts).
        input.popups = [{ position: input.sections.length,
          section: { ...section, public_id: EVERY_PART.section(0), display_mode: "popup" } }];
      } else section.content_json = String(replacement.content_json);
      const html = h.today.page(input, savedPart ? record?.theme ?? h.record : record);
      return prices ? html.replace("</head>", () => prices + "</head>") : html;
    }
    return h.today.page(progress === null ? stage.input : h.progress[progress].input, record);
  }
  if (role === undefined) return drawSection(h, h, place, h.section, progress);
  const own = await sectionFor(h, h, place, role, progress);
  if (own || progress !== null || !h.everyPart) return drawSection(h, h, place, own ?? h.section, progress);
  const every = replacement || await sectionFor(h, h.everyPart, place, role, null);
  if (role === "back_button" && place === "play") {
    const first = h.everyPart.sections.find(s => s.section_name === "part-button");
    if (!first || !every) throw new Error("Missing check 7 Back screens");
    return drawStored(h, h.everyPart, place, every, first);
  }
  return drawSection(h, h.everyPart, place, every ?? h.everyPart.section);
}

// Deterministic public ids accepted by the same constructors as the visitor page.
const EVERY_PART = {
  quote: PUBLIC_ID_PREFIXES.quote + "7".repeat(ULID_LENGTH),
  funnel: PUBLIC_ID_PREFIXES.funnel + "7".repeat(ULID_LENGTH),
  variant: PUBLIC_ID_PREFIXES.funnel_variant + "7".repeat(ULID_LENGTH),
  section: (serial: number) => PUBLIC_ID_PREFIXES.section + String(serial).padStart(ULID_LENGTH, "0"),
};

function seededPart(id: string, serial: number): Obj {
  const owners = [inputs, indicators, charts, surfaces].filter(group => Object.hasOwn(group, id));
  if (owners.length !== 1) throw new Error(`${id} has ${owners.length} check 7 groups, expected one`);
  const node = makePart(id, serial);
  owners[0]![id]!(node);
  return node;
}

/** One saved section per Studio tile. The name identifies the tile even when several tiles store the same type. */
function addEveryPart(db: SqliteDb, funnel: Row, variant: Row, without: readonly string[]) {
  const insert = (table: string, row: Row): Row => {
    const keys = Object.keys(row);
    const { lastInsertRowid } = db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
      .run(...keys.map(k => row[k]));
    return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(Number(lastInsertRowid)) as Row;
  };
  const frame = parse(funnel.frame_config_json) as Obj;
  // A quote owns shared pages and pop-ups. Give this version its own quote so only the
  // neutral sections enter its page plan, including when a tile has deliberately been omitted.
  const quote = insert("leadgen_quotes", {
    public_id: EVERY_PART.quote, quote_name: "Check 7", activity: "quote_funnel", verticals_json: "[]", status: "active",
  });
  const site = insert("leadgen_site_quotes", { quote_id: quote.id!, site_id: "check7", enabled: 1 });
  // The header counter belongs to the quote's progress settings. A separate bar label suppresses it.
  const progress = { counter: { place: "header", format: "step_words", hide_on: [] } };
  const issues = progressArea.validate(progress);
  if (issues.length) throw new Error(`Invalid check 7 progress: ${JSON.stringify(issues)}`);
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .run(quote.id, progressArea.area, JSON.stringify(progress));
  const f = insert("leadgen_funnels", {
    public_id: EVERY_PART.funnel, funnel_name: "Check 7 every part", quote_id: quote.id!, status: "active",
    theme_json: funnel.theme_json!, frame_template_id: funnel.frame_template_id!,
    frame_config_json: JSON.stringify({
      ...frame,
      header: { ...(frame.header as Obj), logo_source: "manual", logo_media_id: "check7/logo.webp",
        brand_name_mode: "show", brand_name: "Sample name" },
      cta_slots: [{ id: "call", slot: "header_right", label: "Call us", tel: "+15550100" }],
      progress: { ...(frame.progress as Obj), show_label: false },
      // Keep the registered section slot immediately above the footer.
      brand_logos: { enabled: true, layout: "row", slot: "below_footer", items: [
        { media_id: "check7/brand-a.webp", alt: "Brand A" }, { media_id: "check7/brand-b.webp", alt: "Brand B" },
      ] },
      free_text: [{ id: "note", slot: "below_footer", blocks: [{ type: "paragraph", text: "Sample note" }] }],
      images: [{ id: "sample", slot: "below_footer", media_id: "check7/frame.webp", alt: "Sample image" }],
      // Block footers have built-in side padding for place.bleed to remove.
      footer: { ...(frame.footer as Obj), enabled: true, show_on: "all",
        blocks: [{ type: "list", items: ["About us", "Contact"] }] },
    }),
  });
  const v = insert("leadgen_funnel_variants", {
    public_id: EVERY_PART.variant, funnel_id: f.id!, status: "active", ab_test_id: null,
    funnel_design_id: variant.funnel_design_id!, frame_template_id: variant.frame_template_id!,
  });
  let offer: Row | undefined;
  const products = new Set<string>();
  const sections: Row[] = [];
  // Both section bindings draw real roles. Avoid binding the target itself twice.
  const headings = ROLES.flatMap(r => r.elements).filter(e => !e.pseudo &&
    ["QuestionHeadline", "Subheadline"].includes(ADD_PART_TYPES[e.part]?.type ?? ""));
  for (const [index, id] of Object.keys(ADD_PART_TYPES).entries()) {
    if (without.includes(id)) continue;
    const serial = index + 1;
    const node = seededPart(id, 2 * serial);
    // Exercise the native image and the unpicked slot on the same marked grid.
    if (node.type === "ImageCardAnswerGrid") (node.choices as LeadgenChoice[])[0]!.imageMediaId = "check7/option-0.webp";
    // A single slider puts an unregistered readout between its label and track.
    if (node.type === "NumberRangeQuestion") {
      node.answer_type = "object";
      Object.assign(node.props as Obj, { slider_type: "dual_range", label: "Range" });
    }
    // The note needs a link of its own, or the role "link" is drawn nowhere.
    if (node.type === "LegalNote") node.props = { ...(node.props as Obj), html: 'Read our <a href="/terms">terms</a> first.', dyn: { ...((node.props as Obj | undefined)?.dyn as Obj), legal: { link_colour: "accent" } } };
    const heading = headings.find(e => e.part !== id);
    if (!heading) throw new Error(`Missing check 7 preceding role for ${id}`);
    const before = makePart(heading.part, 2 * serial - 1);
    const content = { components: [before, node] };
    const { errors } = validateSectionContent(content, "button");
    if (errors.length) throw new Error(`Invalid check 7 section ${id}: ${JSON.stringify(errors)}`);
    const section = insert("leadgen_sections", {
      public_id: EVERY_PART.section(serial), section_name: id, activity: "Sample", vertical: "Sample",
      headline_text: "Sample headline", subheadline_text: "Sample subheadline", status: "active",
      content_json: JSON.stringify(content), continue_mode: "button",
    });
    insert("leadgen_funnel_variant_sections", {
      variant_id: v.id!, quote_id: null, section_id: section.id!, position: sections.length, page_id: null, slot_id: null,
    });
    sections.push(section);

    // The indicator and surface groups store references. Supply their local Values and Studio
    // product records so the timer face and selected badge can actually be drawn.
    if (node.type === "Timer") {
      const settings = { v: 1, calcs: [], samples: {}, timers: [
        { id: (node.props as Obj).timer_id, label: "Countdown", start: section.public_id, seconds: 125 },
      ] };
      const issues = variablesArea.validate(settings);
      if (issues.length) throw new Error(`Invalid check 7 timer: ${JSON.stringify(issues)}`);
      db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
        .run(quote.id, variablesArea.area, JSON.stringify(settings));
    }
    if (node.type === "Checkout") {
      const { props } = projectCheckout(node);
      if (!props.source?.offer || !props.products?.length) throw new Error(`Missing check 7 products for ${id}`);
      offer ??= insert("leadgen_dyn_product_offers", {
        public_id: props.source.offer, name: "Sample plans", provider: "stripe", mode: "test",
      });
      if (offer.public_id !== props.source.offer) throw new Error(`Unknown check 7 offer for ${id}`);
      for (const key of props.products) {
        if (products.has(key)) continue;
        products.add(key);
        insert("leadgen_dyn_products", {
          public_id: "lgpi_" + String(products.size).padStart(ULID_LENGTH, "0"), product_offer_id: offer.id!,
          key, name: props.items?.[key]?.name ?? key, kind: "one_time", addon: Number(props.mode === "one_tap"),
          regular_cents: 100, interval_unit: "once", position: products.size,
        });
      }
    }
  }
  if (!sections.length) throw new Error("No check 7 sections");
  const section = [...sections].sort((a, b) => String(b.content_json).length - String(a.content_json).length)[0]!;
  return { site, funnel: f, variant: v, sections, section };
}

const harnesses = new Map<string, Promise<Check7Harness>>();
/** Omit catalogue ids only for planted cases, in a separate database from the complete drawing. */
export function setup(without: readonly string[] = []): Promise<Check7Harness> {
  const key = JSON.stringify(without);
  let pending = harnesses.get(key);
  if (!pending) harnesses.set(key, pending = (async () => {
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
    // funnel hides its header and puts the progress row first. Use the frame default (under the header).
    // An explicit funnel position would take precedence over the theme's place.region, and the funnel's own "Centre" over
    // the theme's text.align and side margins (S0, 23 Dec: an explicit choice wins; dyn-look-b1-kept-choice). The same
    // for the header's switch, side and height and the row's width, which are looks too: left out, the header is on.
    const config = parse(picked.funnel.frame_config_json) as Obj;
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(JSON.stringify({ ...config,
      header: { ...(config.header as Obj), enabled: undefined, logo_align: undefined, row_height_px: undefined,
        logo_source: "manual", logo_media_id: "check7/logo.webp" }, // a logo to move from side to side
      progress: { ...(config.progress as Obj), position: undefined, align: undefined, width: undefined } }), picked.funnel.id);
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(picked.funnel.id) as Row;
    // X34: the roles inside the progress row are drawn on this frame with Back in the header, so their bar opens the
    // row right under the header row (Back beside it is no look role's element, and place.above_after needs one right
    // before; no "not applicable"). The classic label is selected at theme scope, like its no_label alternative.
    const stored = parse(funnel.frame_config_json) as Obj;
    const frameOf = (progress: Obj) => JSON.stringify({ ...stored, progress: { ...(stored.progress as Obj), ...progress },
      back: { ...(stored.back as Obj), position: "in_header" } });
    const frames: Record<Progress, string> = { bar: frameOf({ style: "bar", show_label: undefined }), steps: frameOf({}) };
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
    const canvasShell = shellFor(today, variant, section);
    const progress = {} as Check7Harness["progress"];
    for (const p of PROGRESS) {
      db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(frames[p], funnel.id);
      progress[p] = { frame: frames[p], input: await today.resolve(env.DB, site, { ...funnel, frame_config_json: frames[p] }, variant) };
    }
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(funnel.frame_config_json, funnel.id);
    const { site: everySite, ...every } = addEveryPart(db, funnel, variant, without);
    const engine = await adminCall(env, "GET", `/funnels/${EVERY_PART.funnel}/engine`);
    if (engine.status !== 200 || (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine !== true) {
      throw new Error(`The every-part funnel is not on the newer engine (${engine.status} ${engine.text.slice(0, 160)})`);
    }
    const everyPart: Stage = { ...every, input: await today.resolve(env.DB, everySite, every.funnel, every.variant),
      canvasShell: shellFor(today, every.variant, every.section) };
    return { db, env, store, themesJson, themeId, funnel, variant, sections, section, input, progress, canvasShell, everyPart,
      today, admin: adminToday, record: (themes as Record<string, Obj>)[themeId]! };
  })());
  return pending;
}

/** Plan on the part that owns the value. Save its whole tile so a row edit
 *  also writes the planner's changes to the neighbouring part. */
async function savePartLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
  if (!h.everyPart) return "Missing check 7 every-part fixture";
  const { Records, saveControl } = await import("./dyn-look-editor-save");
  const slot = role === "slot";
  const section = role === "progress_track" ? h.everyPart.sections.find(s => s.section_name === "part-in-page-progress")
    : slot ? slotSection(h.everyPart, look) : chartSection(h.everyPart);
  if (!section) return "Missing check 7 in-page progress section";
  const variant = look["place.variant"];
  const index = variant === "smooth" || variant === "blocks" || variant === "one_colour" ? 2 : 1;
  const node = (parse(section.content_json) as { components: Obj[] }).components[index]!;
  const target = { scope: "part" as const, section, path: [index], qid: String(node.question_id), type: String(node.type) };
  const nodePath = slot ? [index, 0] : target.path;
  const plan = planLookSave({ scope: "part", targetId: String(section.public_id), rows: MAP_ROWS, role, changes: look as LookValues,
    current: { section, nodePath } });
  const { content_json } = lookSaveRequests(plan)[0]!.body as { content_json: { components: Obj[] } };
  const records = new Records({ ...h, ...h.everyPart });
  records.remember(section);
  try {
    h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(section.content_json, section.id);
    const error = await saveControl(h, target, () => content_json.components[index]!);
    if (error) return error;
    const stored = records.stored({ ...target, path: nodePath }, role).look;
    if (!isDeepStrictEqual({ [role]: stored }, plan.looks) ||
        Object.keys(look).some(key => !isDeepStrictEqual(stored[key], look[key]))) {
      return `the part save kept ${JSON.stringify(stored)} instead of ${JSON.stringify(look)}`;
    }
    // Studio opens the mapped read-back view (ui-sections.ts). The visitor gets
    // the stored row, without any of the inspector's draft fields.
    const opened = await adminCall(h.env, "GET", `/sections/${section.public_id}?look_view=1`);
    if (opened.status !== 200) return `the saved part could not be reopened (${opened.status})`;
    const draft = { ...section, content_json: JSON.stringify(JSON.parse(opened.text).content_json) };
    return { ...(slot && { before: section }), stored: records.section(target), draft };
  } finally { records.reset(); }
}

/** Keep the row read from the handlers for the redraw. Roll back even a partially refused
 *  two-request save, including its version bumps, before the next case starts. */
async function saveFunnelLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
  if (!h.everyPart) return "Missing check 7 every-part fixture";
  const { funnel } = h.everyPart;
  const current = { theme: parse(funnel.theme_json), frame: parse(funnel.frame_config_json) };
  const plan = planLookSave({ scope: "funnel", targetId: String(funnel.public_id), rows: MAP_ROWS, role,
    changes: look as LookValues, current });
  const requests = lookSaveRequests(plan);
  h.db.prepare("SAVEPOINT check7_funnel").run();
  try {
    for (const { method, url, body } of requests) {
      const res = await adminCall(h.env, method, url.slice(LG.length), body);
      if (res.status !== 200) return `the funnel save was refused (${res.status} ${res.text.slice(0, 160)})`;
    }
    // With no old leaf to clear the planner sends only /theme. Reopen and save the
    // frame as Studio does, so the item's value must survive the read-back too.
    if (!requests.some(r => r.url.endsWith("/frame"))) {
      const { saveControl } = await import("./dyn-look-editor-save");
      const error = await saveControl({ ...h, ...h.everyPart },
        { scope: "funnel", section: h.everyPart.section, path: [], qid: "", type: "" }, frame => frame);
      if (error) return error;
    }
    const saved = h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(funnel.id) as Row;
    const stored = (parse(saved.theme_json) as { looks?: Record<string, Obj> })?.looks?.[role];
    const frame = parse(saved.frame_config_json);
    for (const [key, change] of Object.entries(look)) {
      const field = indexedField(role, key), value = stored?.[key];
      if (frameMarkup(role, key)) {
        const path = rowsForKey(role, key).find(row => row.binding.owner === "frame")?.binding.path;
        const old = path?.split(".").reduce<unknown>((obj, part) => isObj(obj) ? obj[part] : undefined, frame);
        if (!path || old != null || !isDeepStrictEqual(value, change)) {
          return `the funnel did not store ${key} = ${JSON.stringify(change)} only in looks`;
        }
        continue;
      }
      if (!field || !isObj(change) || !isObj(change.items) || !isObj(value) || !isObj(value.items)) {
        return `the funnel save kept ${JSON.stringify(stored)} instead of ${JSON.stringify(look)}`;
      }
      // Other indices may already have looks. Each edited index must have exactly one owner.
      const members = [...itemMembers(frame, field.path)];
      for (const [index, want] of Object.entries(change.items)) {
        const member = members.find(m => m.index === Number(index));
        if (!member || member.item[member.leaf] != null || !isDeepStrictEqual(value.items[index], want)) {
          return `the funnel did not store ${key}[${index}] = ${JSON.stringify(want)} only in looks`;
        }
      }
    }
    return { funnel: saved };
  } finally {
    h.db.prepare("ROLLBACK TO check7_funnel").run();
    h.db.prepare("RELEASE check7_funnel").run();
  }
}

/** Save through the real admin handler from the original fixture each time. */
export async function saveLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
  h.store.set(THEMES_KEY, h.themesJson);
  const field = Object.keys(look).map(key => indexedField(role, key)).find(Boolean);
  if (field?.scope === "funnel" || Object.keys(look).some(key => frameMarkup(role, key))) return saveFunnelLook(h, role, look);
  if (field?.scope === "part") return savePartLook(h, role, look);
  if (role === "progress_track" && h.trigger === "part-in-page-progress" && "place.variant" in look) {
    return savePartLook(h, role, look);
  }
  if (role === "chart_drawing" && ("box.bar_colour_mode" in look || "place.variant" in look)) {
    return savePartLook(h, role, look);
  }
  if (role === "slot" && SLOT_PART_KEYS.some(key => key in look)) {
    // Measure width and bleed outside the flex row, where size.basis sets the slot's share.
    const part: Obj = { "place.row": "own" }, rest = { ...look };
    for (const key of SLOT_PART_KEYS) {
      if (key in rest) { part[key] = rest[key]; delete rest[key]; }
    }
    const saved = await savePartLook(h, role, part);
    if (typeof saved === "string" || !Object.keys(rest).length) return saved;
    const theme = await saveThemeLook(h, role, rest);
    return typeof theme === "string" ? theme : { ...saved, theme };
  }
  return saveThemeLook(h, role, look);
}

async function saveThemeLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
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
  assembler = undefined;
  chosen.clear();
  pageStage.clear();
  for (const pending of harnesses.values()) {
    const h = await pending;
    h.store.set(THEMES_KEY, h.themesJson);
    h.db.close();
  }
  harnesses.clear();
}
