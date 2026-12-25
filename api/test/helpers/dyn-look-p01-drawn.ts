// One page's records, saved and drawn without a browser: the real planner, theme validator, markup and sheets, read at 390 and 1280.
// The same for any version of the product: `side` takes its modules, today's or those of an older commit (liveSide).
import { createRequire } from "node:module";
import { join } from "node:path";
import { build } from "esbuild";
import { expect } from "vitest";
import { validateThemeBody } from "../../src/admin/leadgen/themes-handlers";
import { renderSectionComponents } from "../../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, withFunnelOwnValues } from "../../src/public/leadgen/designs/theme";
import { DYN_ANSWER_PAGE_CSS, dynThemeCss } from "../../src/public/leadgen/designs/theme-dyn";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { answerCardCss } from "../../src/public/leadgen/dynamic/l2/answer-cards";
import { partLookSheet, themeLookSheet } from "../../src/public/leadgen/look/css";
import { MAP_ROWS } from "../../src/public/leadgen/look/map";
import { funnelLooksWithOldFields, nodesWithOldLooks } from "../../src/public/leadgen/look/precedence";
import { lookSaveRequests, mergedLooks, planLookSave } from "../../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../../src/public/leadgen/look/write-through";
import { appearanceCss, numberAppearanceCss } from "../../src/public/leadgen/dynamic/r6-p03/appearance";
import { fieldCss } from "../../src/public/leadgen/dynamic/r6-p04/appearance";
import { LOOK_SCOPE } from "../../src/public/leadgen/look/css";
import { baseTree } from "./dyn-look-base";
import { makePart, parts as prepare } from "./dyn-look-check7-inputs";
import { visiblePage } from "./leadgen-visible-paint";

const TODAY = {
  ensureDynamicRegistered, validateThemeBody, renderSectionComponents, funnelChromeCss, renderQuoteFrame, effectiveFrame, getFunnelDesign, resolveTokens,
  validateTheme, withFunnelOwnValues, DYN_ANSWER_PAGE_CSS, dynThemeCss, answerCardCss, themeLookSheet, partLookSheet, MAP_ROWS, funnelLooksWithOldFields,
  nodesWithOldLooks, lookSaveRequests, mergedLooks, planLookSave, partLookEdits, partReadBack, partWithoutEchoes, writePartEdits,
};
type Modules = typeof TODAY;
const API = join(import.meta.dirname, "..", "..");
/** The same modules as an older commit has them, built from its own tree. */
export async function liveSide(sha: string) {
  const tree = await baseTree(sha), outfile = join(tree, "..", "out", `drawn-${sha}.cjs`);
  await build({ absWorkingDir: API, outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
    nodePaths: [join(API, "node_modules")], alias: { "cloudflare:workers": join(API, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: join(tree, "api/src"), contents: [
      `export { validateThemeBody } from "./admin/leadgen/themes-handlers";`,
      `export { renderSectionComponents } from "./public/leadgen/components/presets";`,
      `export { funnelChromeCss } from "./public/leadgen/designs/default-funnel/styles";`,
      `export { renderQuoteFrame } from "./public/leadgen/designs/frame";`,
      `export { effectiveFrame } from "./public/leadgen/designs/frames";`,
      `export { getFunnelDesign } from "./public/leadgen/designs/registry";`,
      `export { resolveTokens, validateTheme, withFunnelOwnValues } from "./public/leadgen/designs/theme";`,
      `export { DYN_ANSWER_PAGE_CSS, dynThemeCss } from "./public/leadgen/designs/theme-dyn";`,
      `export { ensureDynamicRegistered } from "./public/leadgen/dynamic";`,
      `export { answerCardCss } from "./public/leadgen/dynamic/l2/answer-cards";`,
      `export { partLookSheet, themeLookSheet } from "./public/leadgen/look/css";`,
      `export { MAP_ROWS } from "./public/leadgen/look/map";`,
      `export { funnelLooksWithOldFields, nodesWithOldLooks } from "./public/leadgen/look/precedence";`,
      `export { lookSaveRequests, mergedLooks, planLookSave } from "./public/leadgen/look/save";`,
      `export { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "./public/leadgen/look/write-through";`,
    ].join("\n") } });
  return side(createRequire(import.meta.url)(outfile) as Modules);
}

// The records of a page. `save` stores one panel edit the way the panel does: planner, requests, theme validator.
export type A = any;
(globalThis as A).__LG_DYN_LANES_OFF__ = false;

const baseTheme: A = { id: "sample", name: "Sample",
  roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0", text: "#112233", success: "#007733", error: "#AA3322" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
export type State = { theme: A; inline?: A; frame?: A; parts: A[] };
export function put(record: A, path: string, value: unknown) {
  const keys = path.split("."), last = keys.pop()!;
  const parent = keys.reduce((o, key) => o[key] ??= {}, record);
  if (value === undefined) delete parent[last];
  else parent[last] = value;
}
export const get = (record: A, path: string) => path.split(".").reduce((o, key) => o?.[key], record);
export function part(entry: string, values: A = {}, index = 1) {
  const node: A = makePart(entry, index);
  prepare[entry]?.(node);
  if (entry === "part-picture") node.props = { logoMediaId: "example/image.webp" };
  if (entry === "part-card") node.children = [{ type: "QuestionHeadline", question_id: "title", props: { text: "Example" } }];
  if (entry === "part-headline") { delete node.bind; node.props = { text: "Example" }; }
  for (const [path, value] of Object.entries(values)) put(node, path, value);
  return node;
}
export const state = (entry: string, values: A = {}, theme = {}): State =>
  ({ theme: { ...structuredClone(baseTheme), ...theme }, parts: [part(entry, values)] });
export const widths = [390, 1280];
export const suffixes = ["", "@phone", "@desktop"];
export function active(suffix: string, width: number) {
  return suffix === "" || (suffix === "@phone" ? width === 390 : width === 1280);
}

/** One version's own save and drawing: today's modules, or the same ones built from an older commit (dyn-look-p01-live.ts). */
export function side(m: Modules) {
  m.ensureDynamicRegistered();
  function save(st: State, scope: string, edit: A): State {
    const s: State = structuredClone(st);
    // The levels under the one saved, as the route reads them for the planner (plan-route.ts).
    const saved = m.withFunnelOwnValues(s.theme, s.inline ?? {}) as A;
    const below = scope === "theme" ? {} : { savedTheme: saved.looks, ...(scope === "part" && { funnelTheme: s.inline?.looks }),
      old: { theme: { theme: saved }, ...(scope === "part" && { funnel: { theme: s.inline, frame: s.frame } }) } };
    edit = { below, ...edit };
    if (scope === "theme") {
      const plan = m.planLookSave({ scope: "theme", targetId: s.theme.id, current: s.theme, rows: m.MAP_ROWS, ...edit } as A);
      const { value, errors } = m.validateThemeBody(m.lookSaveRequests(plan)[0]!.body as A, s.theme) as A;
      if (!value) throw new Error(JSON.stringify(errors));
      s.theme = { ...value, id: s.theme.id };
    } else if (scope === "funnel") {
      const plan = m.planLookSave({ scope: "funnel", targetId: "f", current: { theme: s.inline ?? {}, frame: s.frame ?? {} }, rows: m.MAP_ROWS, ...edit } as A);
      const requests = m.lookSaveRequests(plan), body = requests[0]!.body as A;
      for (const { body } of requests) if ((body as A).frame_config_json) s.frame = (body as A).frame_config_json;
      if (body.theme_json) s.inline = body.theme_json;
      else { s.inline = { ...(s.inline ?? {}), looks: m.mergedLooks(s.inline?.looks, body.looks) }; if (body.dyn) s.inline.dyn = { ...s.inline.dyn, ...body.dyn }; }
    } else {
      const plan = m.planLookSave({ scope: "part", targetId: "section", current: { section: { content_json: { components: s.parts } }, nodePath: [edit.at ?? 0] }, rows: m.MAP_ROWS, ...edit } as A);
      s.parts = (m.lookSaveRequests(plan)[0]!.body as A).content_json.components;
    }
    return s;
  }
  function render(s: State) {
    const ref = m.validateTheme({ theme_id: s.theme.id });
    const tokens = m.resolveTokens(m.getFunnelDesign(), ref.theme, null, m.withFunnelOwnValues(s.theme, { theme_id: s.theme.id, ...s.inline }));
    const { design, roles, theme_controls } = tokens;
    const levels = { saved: s.theme.looks, theme: s.theme, funnelTheme: s.inline,
      funnel: m.funnelLooksWithOldFields(s.inline?.looks, s.theme.looks, s.inline, undefined) };
    const nodes = m.nodesWithOldLooks(s.parts, levels);
    let html = m.renderSectionComponents(nodes, design as A, {
      headline_text: "", subheadline_text: "", picture_branding: null, dynamicVisitor: true, vehicle: null, theme_controls,
    });
    // The page's own script writes the review card's choice into its style (dynamic/reviews/client/css.ts).
    for (const node of nodes as A[]) if (node.type === "Reviews" && node.props.card) {
      const look = node.props.card, own = "background:" + (look === "filled" ? "var(--lg-dyn-role-card_background,var(--lg-card))" : "transparent") +
        ";border:" + (look === "outline" ? "1px solid var(--lg-dyn-role-border,var(--lg-border))" : "none") +
        ";color:var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit))";
      html = html.replace(/(<figure data-lg-review-card[^>]*style="[^"]*)/g, "$1;" + own);
    }
    const drawn = m.themeLookSheet(LOOK_SCOPE, levels, design.breakpoints, { design }) +
      m.partLookSheet(LOOK_SCOPE, nodes, design.breakpoints, { design, levels });
    const frame = m.renderQuoteFrame({ effectiveTokens: tokens, frame: m.effectiveFrame("centered").frame,
      sectionsHtml: html, sectionCount: 1, bannersMountHtml: "",
      root: { funnelId: "sample", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
    const dyn = m.dynThemeCss(s.theme, roles, s.inline?.dyn);
    const chrome = m.funnelChromeCss(design, undefined, { frameRegions: true });
    const css = dyn + (dyn ? m.DYN_ANSWER_PAGE_CSS : "") + m.answerCardCss(s.parts, design) + drawn;
    return { frame, chrome, css, sheets: drawn };
  }
  return { m, save, render };
}
type Render = ReturnType<ReturnType<typeof side>["render"]>;
export const edges = ["top", "right", "bottom", "left"];
// visiblePage takes one rule per line. Distribute border shorthands before
// specificity is compared, including the zero sides of an underline.
function expand(css: string) {
  const at = /(?<=[{;"])\s*(border(?:-top|-right|-bottom|-left)?|padding|background|border-style|border-width|border-color):\s*([^;}"]+)/g;
  return css.replaceAll("border-inline-start:", "border-left:")
    .replace(/margin-block:([^;"}]+)/g, "margin-top:$1;margin-bottom:$1").replace(at, (_, prop: string, raw: string) => {
    const bang = raw.includes("!important") ? "!important" : "";
    const value = raw.replace(bang, "").trim();
    const fields = value.split(/\s+(?![^(]*\))/);
    if (prop === "background") return "background-color:" + raw;
    if (prop === "padding" || /-(style|width|color)$/.test(prop)) {
      const [t, r = t, b = t, l = r] = fields;
      return edges.map((edge, i) => (prop === "padding" ? "padding-" + edge : prop.replace("-", "-" + edge + "-")) +
        ":" + [t, r, b, l][i] + bang).join(";");
    }
    const [w, style = "none", ...ink] = fields;
    return (prop === "border" ? edges.map(e => "border-" + e) : [prop]).map(p =>
      p + "-width:" + w + bang + ";" + p + "-style:" + style + bang + ";" + p + "-color:" +
        (ink.join(" ") || "currentColor") + bang).join(";");
  });
}
export function cascade(r: Render, width: number) {
  const doc = r.frame;
  const html = doc.replace(/<style>[^]*?<\/style>/g, "").replace(/style="[^"]*background:transparent;[^"]*"/g, "$& data-transparent");
  const css = (r.chrome + r.css
    + appearanceCss + numberAppearanceCss + fieldCss)
    .replaceAll(':not(:is(.lg-selected,[aria-checked="true"],[aria-pressed="true"],[data-selected="true"]))', ':not(.lg-selected)')
    .replace(/\s+/g, " ").replace(/, +/g, ",")
    .replaceAll(LOOK_SCOPE, "#lg-funnel-root")
    .replace(/@supports[^{]*\{(?:[^{}]*\{[^{}]*\}\s*)*\}/g, "")
    .replaceAll('[style*="--lg-field-border"]', '[data-field-border]')
    .replace(/@property[^{]*\{[^}]*\}/g, "").replace(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\}\s*)*)\}/g,
      (_, query, body) => width === 390 && query.includes("max-width: 480px") ? body : "")
    .replace(/@container lg-page \((min|max)-width: ([\d.]+)px\)\{((?:[^{}]*\{[^{}]*\})*)\}/g,
      (_, kind, px, body) => (kind === "max" ? width <= +px : width >= +px) ? body : "")
    .replaceAll('[style*="background:transparent;"]', "[data-transparent]").replaceAll(":root{", "html{")
    .replace(/\s*([{};])\s*/g, "$1").replaceAll("}", "}\n");
  return visiblePage(expand(css), "<html>" + expand(html) + "</html>", width === 390 ? "mobile" : "desktop");
}
export function style(page: ReturnType<typeof cascade>, target: string) {
  const el = page.visible.find(e => e.classes.includes(target) || e.el.attrs.has(target));
  if (!el) throw new Error("No visible " + target);
  return Object.fromEntries([...el.style].map(([key, w]) => [key, w.value]));
}
export function shadow(raw?: string, geometry = false) {
  if (!raw || raw === "none") return null;
  const parts = /^(-?\d+)(?:px)? (-?\d+)(?:px)? (\d+)(?:px)?(?: (-?\d+)(?:px)?)? (.+)$/.exec(raw);
  if (!parts) throw new Error("Unexpected shadow " + raw);
  const [, x, y, blur, spread = "0", colour] = parts;
  const ink = colour!.replace(/rgb\((\d+) (\d+) (\d+) \/ ([.\d]+)(%?)\)/, (_, r, g, b, a, pct) =>
    "rgba(" + [r, g, b, +a / (pct ? 100 : 1)].join(",") + ")").replace(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/,
    (_, r, g, b, a) => "#" + [r, g, b, Math.round(+a * 255)].map(n => Number(n).toString(16).padStart(2, "0")).join("")).toUpperCase();
  if (!geometry && (/^#[\dA-F]{6}00$/.test(ink) || ![x, y, blur, spread].some(Number))) return null;
  return { x: Number(x), y: Number(y), blur: Number(blur), spread: Number(spread), ink };
}
export function paint(page: ReturnType<typeof cascade>, target: string) {
  const s = style(page, target);
  const lines = edges.map(edge => {
    const w = s["border-" + edge + "-width"], type = s["border-" + edge + "-style"];
    return !type || type === "none" || !parseFloat(w!) ? null : [w, type, s["border-" + edge + "-color"]];
  });
  return { shadow: shadow(s["box-shadow"]), lines, corners: s["border-radius"] === "0px" ? "0" : s["border-radius"],
    fill: s["background-color"] === "#00000000" ? "transparent" : s["background-color"], text: s.color, padding: edges.map(e => s["padding-" + e]),
    height: Math.max(parseFloat(s.height!) || 0, parseFloat(s["min-height"]!) || 0), width: s.width, sizing: s["box-sizing"] };
}
export const today = side(TODAY);
/** The page of a state, drawn by one version at both widths. */
export const pages = (s: State, by = today) => { const r = by.render(s); return widths.map(w => cascade(r, w)); };
export const drawnAs = (s: State, target: string, by = today) => pages(s, by).map(p => paint(p, target));
export const same = (s: State, before: State, target: string) => expect(drawnAs(s, target)).toEqual(drawnAs(before, target));
