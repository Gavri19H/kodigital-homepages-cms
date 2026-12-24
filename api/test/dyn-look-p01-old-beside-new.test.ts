// P01 (orders 188, 201, 192; contract X66 to X70): a value typed beside an old named choice. The typed value wins on the page, the old
// choice stays stored only while it still supplies another value, Reset brings back what was drawn before, and nothing nobody pressed is
// stored. Drawn from the visitor page's own markup and sheets at 390 and 1280; saved through the real planner, panel and routes.
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished } from "vitest";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import admin from "../src/admin/router";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, withFunnelOwnValues } from "../src/public/leadgen/designs/theme";
import { DYN_ANSWER_PAGE_CSS, dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { appearanceCss, numberAppearanceCss } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { fieldCss } from "../src/public/leadgen/dynamic/r6-p04/appearance";
import { trustPreviewCss } from "../src/public/leadgen/dynamic/trust/preview-css";
import { renderTimer } from "../src/public/leadgen/dynamic/timer/render";
import * as sheets from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { funnelLooksWithOldFields, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { ROLES, THEME_ONLY_PARTS } from "../src/public/leadgen/look/roles";
import { lookSaveRequests, mergedLooks, planLookSave, saveLooks } from "../src/public/leadgen/look/save";
import { lookKeyOffered, validateLook, type LookValues } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { fakeDocument, one, walk } from "./helpers/dyn-look-s6-dom";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { env } from "./helpers/x06-a2-sqlite";

const { LOOK_SCOPE } = sheets;
type Obj = Record<string, any>;
// The records of a page. `save` stores one panel edit the way the panel does: planner, requests, theme validator.
type A = any;
(globalThis as A).__LG_DYN_LANES_OFF__ = false;
ensureDynamicRegistered();

const baseTheme: A = { id: "sample", name: "Sample",
  roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0", text: "#112233", success: "#007733", error: "#AA3322" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
type State = { theme: A; inline?: A; frame?: A; parts: A[] };
function save(st: State, scope: string, edit: A): State {
  const s: State = structuredClone(st);
  if (scope === "theme") {
    const plan = planLookSave({ scope: "theme", targetId: s.theme.id, current: s.theme, rows: MAP_ROWS, ...edit } as A);
    const { value, errors } = validateThemeBody(lookSaveRequests(plan)[0]!.body as A, s.theme) as A;
    if (!value) throw new Error(JSON.stringify(errors));
    s.theme = { ...value, id: s.theme.id };
  } else if (scope === "funnel") {
    const plan = planLookSave({ scope: "funnel", targetId: "f", current: { theme: s.inline ?? {}, frame: s.frame ?? {} }, rows: MAP_ROWS, ...edit } as A);
    const requests = lookSaveRequests(plan), body = requests[0]!.body as A;
    for (const { body } of requests) if ((body as A).frame_config_json) s.frame = (body as A).frame_config_json;
    if (body.theme_json) s.inline = body.theme_json;
    else { s.inline = { ...(s.inline ?? {}), looks: mergedLooks(s.inline?.looks, body.looks) }; if (body.dyn) s.inline.dyn = { ...s.inline.dyn, ...body.dyn }; }
  } else {
    const plan = planLookSave({ scope: "part", targetId: "section", current: { section: { content_json: { components: s.parts } }, nodePath: [edit.at ?? 0] }, rows: MAP_ROWS, ...edit } as A);
    s.parts = (lookSaveRequests(plan)[0]!.body as A).content_json.components;
  }
  return s;
}
function put(record: A, path: string, value: unknown) {
  const keys = path.split("."), last = keys.pop()!;
  const parent = keys.reduce((o, key) => o[key] ??= {}, record);
  if (value === undefined) delete parent[last];
  else parent[last] = value;
}
const get = (record: A, path: string) => path.split(".").reduce((o, key) => o?.[key], record);
function part(entry: string, values: A = {}, index = 1) {
  const node: A = makePart(entry, index);
  prepare[entry]?.(node);
  if (entry === "part-picture") node.props = { logoMediaId: "example/image.webp" };
  if (entry === "part-card") node.children = [{ type: "QuestionHeadline", question_id: "title", props: { text: "Example" } }];
  if (entry === "part-headline") { delete node.bind; node.props = { text: "Example" }; }
  for (const [path, value] of Object.entries(values)) put(node, path, value);
  return node;
}
const state = (entry: string, values: A = {}, theme = {}): State =>
  ({ theme: { ...structuredClone(baseTheme), ...theme }, parts: [part(entry, values)] });
const change = (s: State, role: string, changes: A, scope = "part") => save(s, scope, { role, changes });
const widths = [390, 1280];
const suffixes = ["", "@phone", "@desktop"];
function active(suffix: string, width: number) {
  return suffix === "" || (suffix === "@phone" ? width === 390 : width === 1280);
}

function render(s: State) {
  const ref = validateTheme({ theme_id: s.theme.id });
  const tokens = resolveTokens(getFunnelDesign(), ref.theme, null, withFunnelOwnValues(s.theme, { theme_id: s.theme.id, ...s.inline }));
  const { design, roles, theme_controls } = tokens;
  const levels = { saved: s.theme.looks, theme: s.theme, funnelTheme: s.inline,
    funnel: funnelLooksWithOldFields(s.inline?.looks, s.theme.looks, s.inline, undefined) };
  const nodes = nodesWithOldLooks(s.parts, levels);
  let html = renderSectionComponents(nodes, design as A, {
    headline_text: "", subheadline_text: "", picture_branding: null, dynamicVisitor: true, vehicle: null, theme_controls,
  });
  // The page's own script writes the review card's choice into its style (dynamic/reviews/client/css.ts).
  for (const node of nodes as A[]) if (node.type === "Reviews" && node.props.card) {
    const look = node.props.card, own = "background:" + (look === "filled" ? "var(--lg-dyn-role-card_background,var(--lg-card))" : "transparent") +
      ";border:" + (look === "outline" ? "1px solid var(--lg-dyn-role-border,var(--lg-border))" : "none") +
      ";color:var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit))";
    html = html.replace(/(<figure data-lg-review-card[^>]*style="[^"]*)/g, "$1;" + own);
  }
  const drawn = sheets.themeLookSheet(LOOK_SCOPE, levels, design.breakpoints, { design }) +
    sheets.partLookSheet(LOOK_SCOPE, nodes, design.breakpoints, { design, levels });
  const frame = renderQuoteFrame({ effectiveTokens: tokens, frame: effectiveFrame("centered").frame,
    sectionsHtml: html, sectionCount: 1, bannersMountHtml: "",
    root: { funnelId: "sample", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
  const dyn = dynThemeCss(s.theme, roles, s.inline?.dyn);
  const chrome = funnelChromeCss(design, undefined, { frameRegions: true });
  const css = dyn + (dyn ? DYN_ANSWER_PAGE_CSS : "") + answerCardCss(s.parts, design) + drawn;
  return { frame, chrome, css, sheets: drawn };
}
type Render = ReturnType<typeof render>;
const edges = ["top", "right", "bottom", "left"];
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
function cascade(r: Render, width: number) {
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
function style(page: ReturnType<typeof cascade>, target: string) {
  const el = page.visible.find(e => e.classes.includes(target) || e.el.attrs.has(target));
  if (!el) throw new Error("No visible " + target);
  return Object.fromEntries([...el.style].map(([key, w]) => [key, w.value]));
}
function shadow(raw?: string, geometry = false) {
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
function paint(page: ReturnType<typeof cascade>, target: string) {
  const s = style(page, target);
  const lines = edges.map(edge => {
    const w = s["border-" + edge + "-width"], type = s["border-" + edge + "-style"];
    return !type || type === "none" || !parseFloat(w!) ? null : [w, type, s["border-" + edge + "-color"]];
  });
  return { shadow: shadow(s["box-shadow"]), lines, corners: s["border-radius"] === "0px" ? "0" : s["border-radius"],
    fill: s["background-color"] === "#00000000" ? "transparent" : s["background-color"], text: s.color, padding: edges.map(e => s["padding-" + e]),
    height: Math.max(parseFloat(s.height!) || 0, parseFloat(s["min-height"]!) || 0), width: s.width, sizing: s["box-sizing"] };
}
const both = (s: State) => { const r = render(s); return widths.map(w => cascade(r, w)); };
const line = "box.border.width", lineStyle = "box.border.style", lineColour = "box.border.colour", newFill = "#3579AC";
const drawnAs = (s: State, target: string) => both(s).map(p => paint(p, target));
const same = (s: State, before: State, target: string) => expect(drawnAs(s, target)).toEqual(drawnAs(before, target));

// ---- the reader's list (M2, M3, M5, M6, M7)
for (const suffix of suffixes) {
  const at = suffix || "all widths";
  for (const height of [40, 54, 56]) it("M2 theme field height Large gives way to " + height + " at " + at + ", Reset brings Large back", () => {
    const s = state("part-email", {}, { controls: { field_height: "large", button_size: "m", corners: "rounded" } });
    const next = change(s, "input", { ["size.height" + suffix]: height + "px" }, "theme");
    expect(next.theme.looks).toEqual({ input: { ["size.height" + suffix]: height + "px" } });
    expect(next.theme.controls.field_height).toBe("large"); // still supplies the inner space
    both(next).forEach((p, i) => expect(paint(p, "lg-input").height).toBe(active(suffix, widths[i]!) ? height : 60));
    const back = change(next, "input", { ["size.height" + suffix]: null }, "theme");
    expect(back.theme).toEqual({ ...s.theme, looks: undefined });
    same(back, s, "lg-input");
  });
  it("M2 a part's own Large gives way to 40 at " + at, () => {
    const s = state("part-email", { "design_overrides.size.height": "large" });
    s.parts.push(part("part-email", {}, 2)); // the same look over no old choice keeps the box's own rules
    let next = change(s, "input", { ["size.height" + suffix]: "40px" });
    expect(get(next.parts[0], "design_overrides.size.height")).toBe("large");
    both(next).forEach((p, i) => expect(paint(p, "lg-input").height).toBe(active(suffix, widths[i]!) ? 40 : 60));
    next = change(next, "input", { ["size.height" + suffix]: null });
    expect(next.parts).toEqual(s.parts);
  });
  for (const [old, path, value] of [["border", "props.dyn.card_border", "none"], ["background", "props.background", "transparent"]] as const) {
    it("M3 width 3 over " + old + " None is the design's pale line, and stays pale when its style changes, at " + at, () => {
      const s = state("part-card", { [path]: value });
      const typed = change(s, "info_card", { [line + suffix]: 3 });
      expect(get(typed.parts[0], path)).toBe(value);
      const dashed = change(typed, "info_card", { [lineStyle + suffix]: "dashed" });
      for (const [st, style] of [[typed, "solid"], [dashed, "dashed"]] as const) both(st).forEach((p, i) =>
        expect(paint(p, "lg-card-panel").lines).toEqual(Array(4).fill(active(suffix, widths[i]!) ? ["3px", style, "#E8ECF2"] : null)));
      const back = change(typed, "info_card", { [line + suffix]: null });
      expect(back.parts).toEqual(s.parts);
    });
  }
  for (const entry of ["part-email", "part-number", "part-phone", "part-free-text"]) {
    // ZIP, name and address open a box here, and did in release 1: a stored width has to draw as it did (X71), so that is reported.
    it("M6 " + entry + " Underline keeps only its bottom line at " + at, () => {
      const s = state(entry, { "props.dyn.field_appearance.look": "underline" });
      const next = change(s, "input", { [line + suffix]: 3 });
      expect(next.parts[0].look).toEqual({ input: { [line + suffix]: 3 } });
      both(next).forEach((p, i) => {
        const lines = paint(p, "lg-input").lines;
        expect(lines).toEqual([null, null, expect.any(Array), null]);
        if (active(suffix, widths[i]!)) expect(lines[2]![0]).toBe("3px");
      });
    });
  }
}
for (const scope of ["part", "theme", "funnel"]) {
  for (const edge of edges) it("M6 " + scope + " card keeps its " + edge + " edge", () => {
    const next = change(state("part-card", { "props.dyn.card_detail.edge": edge }), "info_card", { [line]: 3 }, scope);
    for (const p of both(next)) expect(paint(p, "lg-card-panel").lines.map(l => l?.[0] ?? null)).toEqual(edges.map(e => e === edge ? "3px" : null));
  });
  for (const variant of ["thin", "thick", "dashed", "banner"]) it("M6 " + scope + " " + variant + " opens no box", () => {
    const timer = variant === "banner";
    const s = timer ? state("part-timer", { "props.timer_id": "t1", "props.digits_look": variant }) :
      state("part-divider", { "props.variant": "line", "props.dyn.divider_look.line": variant });
    const next = change(s, timer ? "big_number" : "divider", { [line]: 4 }, scope);
    const r = render(next);
    // The timer pack renders the same face with the known clock after boot.
    if (timer) r.frame = r.frame.replace(renderTimer(next.parts[0]), renderTimer(next.parts[0], [{ id: "t1", seconds: 50 }]));
    // The divider's own thin, thick and dashed rules.
    else r.css = trustPreviewCss(next.parts) + r.css;
    for (const p of widths.map(w => cascade(r, w))) {
      const boxes = p.visible.filter(e => timer ? e.el.attrs.has("data-lg-timer-digits") :
        e.classes.includes("lg-spacer-line") || p.els[e.el.parent ?? -1]?.classes.has("lg-spacer-line"));
      expect(boxes).toHaveLength(timer ? 1 : 2);
      for (const el of boxes) {
        const solid = edges.filter(side => !["none", undefined].includes(el.style.get("border-" + side + "-style")?.value));
        expect(solid).toEqual(timer ? ["left"] : el.classes.includes("lg-spacer-line") ? [] : ["top"]);
        if (!solid.length) continue;
        expect(el.style.get("border-" + solid[0] + "-width")?.value).toBe("4px");
        expect(el.style.get("border-" + solid[0] + "-style")?.value).toBe(variant === "dashed" ? "dashed" : "solid");
      }
    }
  });
}

for (const [entry, role, path, old, target, ink] of [["part-reviews", "review_card", "props.card", "plain", "data-lg-review-card", "#D2D9E5"],
  ["part-choice", "answer_card", "props.dyn.choice_look.no_border", true, "lg-btn-answer", "#D2D9E5"]] as const) for (const suffix of suffixes) {
  it("M3 a width over " + entry + " without a border is a plain line, on the page and in the editor's view" + suffix, () => {
    const s = state(entry, { [path]: old }), next = change(s, role, { [line + suffix]: 3 });
    expect(next.parts[0].look).toEqual({ [role]: { [line + suffix]: 3 } });
    both(next).forEach((p, i) => expect(paint(p, target).lines).toEqual(Array(4).fill(active(suffix, widths[i]!) ? ["3px", "solid", ink] : null)));
    same({ ...next, parts: (partReadBack({ components: next.parts }) as A).components }, next, target);
    expect(change(next, role, { [line + suffix]: null }).parts).toEqual(s.parts);
  });
}

for (const fill of ["fill", "soft"]) for (const scope of ["theme", "funnel"]) for (const suffix of suffixes) {
  it("a width over the theme's old " + fill + " button is a plain line, typed on the " + scope + suffix, () => {
    const s = state("part-button", {}, { button_style: { fill } }), next = change(s, "button", { [line + suffix]: 3 }, scope);
    expect((scope === "theme" ? next.theme : next.inline).looks).toEqual({ button: { [line + suffix]: 3 } });
    expect(next.theme.button_style.fill).toBe(fill);
    both(next).forEach((p, i) => expect(paint(p, "lg-continue").lines.map(l => l?.slice(0, 2) ?? null))
      .toEqual(Array(4).fill(active(suffix, widths[i]!) ? ["3px", "solid"] : null)));
    expect(both(next).map(p => ({ ...paint(p, "lg-continue"), lines: null }))).toEqual(both(s).map(p => ({ ...paint(p, "lg-continue"), lines: null })));
    same(change(next, "button", { [line + suffix]: null }, scope), s, "lg-continue");
  });
}
for (const [entry, role, target] of [["part-date", "input", "lg-input"], ["part-yes-no", "answer_list", "lg-yesno"]] as const) for (const suffix of suffixes)
  it("a width typed over the old width of " + entry + " keeps the part's alignment " + suffix, () => {
    const s = state(entry, { "layout.align": "end", "design_overrides.size.width": "s" }), next = change(s, role, { ["size.width" + suffix]: "250px" });
    both(next).forEach((p, i) => expect(style(p, target)).toMatchObject({ "margin-left": "auto", "margin-right": "0",
      width: active(suffix, widths[i]!) ? "250px" : "300px" }));
    expect(change(next, role, { ["size.width" + suffix]: null }).parts).toEqual(s.parts);
  });

// ---- the editor: an old choice pressed again (X66 c)
function editor(s: State, edit: (n: A) => void, resets = true) {
  const before = { components: s.parts };
  const after: A = structuredClone(resets ? partReadBack(before) : before);
  edit(after.components[0]);
  const edits = partLookEdits(before, after, undefined, resets);
  const next = writePartEdits(partWithoutEchoes(before, after), edits);
  return { ...s, parts: next.components as A[] };
}
function rowFor(entry: string, path: string) {
  const row = MAP_ROWS.find(r => r.entry === entry && r.kind === "look" &&
    (r.binding.path === path || r.binding.owns?.includes(path) || r.binding.valueMap?.some(v => v.path === path)));
  if (!row) throw new Error("No mapped " + entry + " " + path);
  return row;
}
function press(s: State, path: string, value: string, id: string) {
  return editor(s, n => {
    put(n, path, value);
    if (n.unmatched_presets) n.unmatched_presets = n.unmatched_presets.filter((v: string) => v !== id);
  });
}
const editorCases = [
  ["part-card", "info_card", "props.padding", "s", "box.pad.top", 3, "lg-card-panel"],
  ["part-card", "info_card", "props.background", "outline", "box.fill.colour", newFill, "lg-card-panel"],
  ["part-email", "input", "design_overrides.size.height", "large", "size.min_height", 33, "lg-input"],
  ["part-headline", "headline", "props.dyn.text_look.look", "band", "box.fill.colour", newFill, "lg-headline"],
  ["part-choice", "answer_card", "design_overrides.border_color", "brand", lineStyle, "dashed", "lg-btn-answer"],
  ["part-choice", "answer_card", "props.dyn.choice_look.no_border", true, lineStyle, "dashed", "lg-btn-answer"],
  ["part-choice", "answer_card", "props.dyn.choice_look.no_border", true, line, 3, "lg-btn-answer"],
  ["part-card", "info_card", "props.dyn.card_border", "none", line, 3, "lg-card-panel"],
  ["part-card", "info_card", "props.dyn.card_border", "accent", line, 5, "lg-card-panel"],
  ["part-button", "button", "design_overrides.size.height", "large", "size.min_height", 33, "lg-continue"],
  ["part-reviews", "review_card", "props.card", "outline", line, 4, "data-lg-review-card"],
] as const;
for (const [entry, role, path, old, key, value, target] of editorCases) for (const suffix of suffixes) {
  if (old === true && key === lineStyle && !suffix) continue; // the only value of this choice: it goes at once
  const s = state(entry, { [path]: old }), typed = () => change(s, role, { [key + suffix]: value }), { control } = rowFor(entry, path);
  it("M5 press again " + entry + " " + path + suffix, () => {
    const now = typed();
    expect(get(now.parts[0], path)).toBe(old);
    expect(now.parts[0].look).toEqual({ [role]: { [key + suffix]: value } });
    const view = (partReadBack({ components: now.parts }) as A).components[0];
    expect(view.unmatched_presets).toContain(control);
    expect(get(view, path)).toBeUndefined();
    expect(drawnAs({ ...now, parts: [view] }, target), "the editor's view draws as the page").toEqual(drawnAs(now, target));
    const again = press(now, path, old as string, control);
    expect(again.parts).toEqual(s.parts);
    // Twice and back: typed, pressed, typed, reset.
    const reset = change(change(again, role, { [key + suffix]: value }), role, { [key + suffix]: null });
    expect(reset.parts).toEqual(s.parts);
  });
  it("M5 other edits, a copy and a raw save keep " + entry + " " + path + suffix, () => {
    const now = typed();
    expect(editor(now, () => {}).parts).toEqual(now.parts);
    expect(editor(now, () => {}, false).parts).toEqual(now.parts);
    const other = editor(now, n => { n.required = true; });
    expect(other.parts).toEqual([{ ...now.parts[0], required: true }]);
    for (const resets of [true, false]) same(editor(now, n => { n.question_id = "copy"; }, resets), now, target);
  });
  it("R6 Default takes the old choice away " + entry + " " + path + suffix, () => {
    const now = editor(typed(), n => {
      for (const k of rowFor(entry, path).look) delete n.look[role][k]; // as the inspector's dropUnmatchedLook
      n.unmatched_presets = n.unmatched_presets.filter((v: string) => v !== control);
    });
    expect(get(now.parts[0], path)).toBeUndefined();
    expect(Object.keys(now.parts[0].look?.[role] ?? {})).toEqual(suffix || !rowFor(entry, path).look.includes(key) ? [key + suffix] : []);
  });
}
it("a fill typed over a card without a background opens no line", () => {
  const s = state("part-card", { "props.background": "transparent" });
  const next = change(s, "info_card", { "box.fill.colour": newFill });
  for (const p of both(next)) expect(paint(p, "lg-card-panel")).toMatchObject({ fill: newFill, lines: [null, null, null, null] });
  expect(change(next, "info_card", { "box.fill.colour": null }).parts).toEqual(s.parts);
});
it("a planner save keeps a typed value that equals the old choice's own", () => {
  const now = change(state("part-headline", { "props.dyn.text_look.look": "band" }), "headline", { "size.width": "50%" });
  const next = change(now, "headline", { "size.box_sizing": "border" });
  expect(partWithoutEchoes({ components: now.parts }, { components: next.parts })).toEqual({ components: next.parts });
});
it("another option of the same choice replaces what was typed over the old one", () => {
  const now = change(state("part-card", { "props.padding": "s" }), "info_card", { "box.pad.top": 3 });
  const next = editor(now, n => { put(n, "props.padding", "l"); delete n.unmatched_presets; });
  expect(get(next.parts[0], "props.padding")).toBeUndefined();
  expect(next.parts[0].look).toEqual({ info_card: { "box.pad.top": 32, "box.pad.right": 28, "box.pad.bottom": 32, "box.pad.left": 28 } });
});

// ---- X68, the one exception: "Space above and below"
const spacing = "props.dyn.spacing.space_above_below";
for (const [entry, role] of [["part-email", "input"], ["part-button", "slot"], ["part-headline", "headline"], ["part-card", "info_card"]] as const)
  for (const old of ["none", "l"]) for (const suffix of suffixes) for (const side of ["place.above", "place.below"]) {
    it(["M7", entry, "space", old, side + suffix].join(" "), () => {
      const s = state(entry, { [spacing]: old }), row = rowFor(entry, spacing);
      if (row.role !== role) throw new Error(row.role);
      const steps = oldFieldOf(row, s.parts[0])!.look;
      const next = change(s, role, { [side + suffix]: 40 });
      expect(get(next.parts[0], spacing)).toBeUndefined();
      expect(next.parts[0].look).toEqual({ [role]: { ...steps, [side + suffix]: 40 } });
      const back = change(next, role, { [side + suffix]: null }).parts[0].look[role];
      expect(back).toEqual(suffix ? steps : Object.fromEntries(Object.entries(steps).filter(([k]) => k !== side)));
    });
  }
it("the exception is one: no other old choice of several values goes with one typed value", () => {
  const kept: string[] = [], gone = new Set<string>();
  for (const row of several) {
    const { s, record, looks } = holding(row), key = Object.keys(oldFieldOf(row, record(s))!.look).find(k => probe(row, k) !== undefined)!;
    const path = row.binding.path, next = change(s, row.role, { [key]: probe(row, key) }, scopeOf(row));
    expect(looks(next)[row.role]).toMatchObject({ [key]: probe(row, key) });
    if (get(record(next), path) === undefined) gone.add(path); else kept.push(path);
  }
  expect(kept.length).toBeGreaterThan(20);
  expect([...gone]).toEqual([spacing]);
});

// ---- X66, X70: every old choice of several values, every scope that has one
const scopeOf = (row: A) => row.binding.owner === "part" ? "part" : row.binding.owner === "theme" ? "theme" : "funnel";
const isShadow = (k: string) => k.startsWith("box.shadow.");
const PROBES: Record<string, string | number> = { "box.fill.colour": newFill, "text.colour": "#0000FF", [lineColour]: "#AB12CD", [lineStyle]: "dotted",
  [line]: 7, "box.border.sides": "top", "size.width": "50%", "size.box_sizing": "content", "text.align": "justify" };
function probe(row: A, key: string) {
  for (const v of [PROBES[key], 7, 57]) if (v !== undefined && !validateLook({ [row.role]: { [key]: v } } as A, scopeOf(row) as A).length) return v;
}
const several: A[] = MAP_ROWS.filter(row => row.kind === "look" && !row.binding.fields && !row.companions && row.look.length > 1 && row.binding.path
  && !row.look.every(isShadow));
function holding(row: A) {
  const scope = scopeOf(row), s = state(scope === "part" ? row.entry : "part-button");
  const record = (st: State): A => scope === "part" ? st.parts[0] : scope === "theme" ? st.theme : row.binding.owner === "frame" ? st.frame ??= {} : st.inline ??= {};
  const looks = (st: State): A => (scope === "part" ? st.parts[0].look : scope === "theme" ? st.theme.looks : st.inline?.looks) ?? {};
  const pick = Object.entries(row.options).sort(([, a], [, b]) => Object.keys(b as A).length - Object.keys(a as A).length)[0];
  put(record(s), row.binding.path, pick ? row.binding.valueMap.find((v: A) => String(v.stored) === pick[0] && !v.path)?.stored ?? pick[0] : 12);
  if (!oldFieldOf(row, record(s))) throw new Error("no old choice " + row.control);
  return { s, record, looks };
}
const named = [...new Map(several.filter(row => row.binding.path !== spacing).map(row => [row.binding.owner + row.binding.path + row.role, row])).values()];
for (const row of named) it("X66 " + row.control + ": the last value covered takes the old choice away, Reset before that brings it back", () => {
  const { s, record, looks } = holding(row), scope = scopeOf(row), { path } = row.binding;
  const keys = Object.keys(oldFieldOf(row, record(s))!.look).filter(k => !isShadow(k));
  const others = keys.length === Object.keys(oldFieldOf(row, record(s))!.look).length ? [] : ["shadow"];
  let next = s;
  for (const [i, key] of keys.entries()) {
    const value = probe(row, key);
    if (value === undefined) throw new Error("no value for " + key);
    const before = next;
    next = change(next, row.role, { [key]: value }, scope);
    expect(Object.keys(looks(next)[row.role]).sort(), "only what was typed").toEqual(keys.slice(0, i + 1).sort());
    if (i < keys.length - 1 || others.length) {
      expect(get(record(next), path), "kept").toEqual(get(record(s), path));
      expect(change(next, row.role, { [key]: null }, scope), "Reset").toEqual(
        i || scope === "part" ? before : expect.objectContaining({ parts: s.parts }));
    } else if (!NEW[path]) expect(get(record(next), path), "gone").toBeUndefined();
    else expect(get(record(next), path)).toBe(NEW[path]);
  }
  // Several values in one save make no difference (X70).
  const some = Object.fromEntries(keys.slice(0, -1).map(k => [k, probe(row, k)]));
  if (keys.length > 1) {
    const once = change(s, row.role, some, scope);
    expect(looks(once)).toEqual({ [row.role]: some });
    expect(get(record(once), path)).toEqual(get(record(s), path));
  }
  // Values stored beside it earlier stay as they are.
  const beside = structuredClone(s), owner = scope === "part" ? beside.parts[0] : scope === "theme" ? beside.theme : beside.inline ??= {};
  owner[scope === "part" ? "look" : "looks"] = { [row.role]: { "box.opacity": 40 } };
  if (lookKeyOffered(row.role, "box.opacity")) expect(looks(change(beside, row.role, { [keys[0]!]: probe(row, keys[0]!) }, scope))[row.role])
    .toEqual({ "box.opacity": 40, [keys[0]!]: probe(row, keys[0]!) });
});
const NEW: Record<string, string> = { "controls.field_height": "medium" };

// ---- X67: the button style also shapes the answers and the answer cards
function styled(fill: string) {
  const s = state("part-button", {}, { button_style: { fill }, dyn: { shape: { radius_px: 18 } } });
  s.parts.push(part("part-yes-no", {}, 2), part("part-picture-answers", {}, 3));
  return s;
}
const answers = (s: State) => both(s).map(p => ["lg-btn-answer", "lg-card"].map(t => paint(p, t)));
const buttonStyle = rowFor("part-defaults", "button_style.fill").control;
const five = { "box.shadow.x": 1, "box.shadow.y": 2, "box.shadow.blur": 3, "box.shadow.spread": 4, "box.shadow.colour": "#112233" };
const eleven = { "box.fill.colour": newFill, "text.colour": "#0000FF", [line]: 2, [lineStyle]: "solid", [lineColour]: "#FFFF00", "box.corners.all": 5, ...five };
for (const fill of ["soft", "outline"]) {
  for (const way of ["one by one", "in one save"]) it("X67 " + fill + " still shapes the answers after every main button value, " + way, () => {
    const s = styled(fill);
    let next = s;
    for (const values of way === "in one save" ? [eleven] : Object.entries(eleven).map(([k, v]) => ({ [k]: v }))) next = change(next, "button", values, "theme");
    expect(next.theme.button_style?.fill).toBe(fill);
    expect(next.theme.looks).toEqual({ button: eleven });
    expect(answers(next)).toEqual(answers(s));
    const cards = fill === "soft" ? { "box.corners.all": 6, ...five } : { [line]: 4, [lineColour]: "#FF0000" };
    const [first, ...rest] = Object.entries(cards);
    const partial = change(next, "answer_card", { [first![0]]: first![1] }, "theme");
    expect(partial.theme.button_style?.fill).toBe(fill);
    const covered = change(partial, "answer_card", Object.fromEntries(rest), "theme");
    expect(covered.theme.button_style?.fill).toBeUndefined();
    same(covered, next, "lg-continue");
  });
  it("X67 another style, or none, takes " + fill + " away", () => {
    const next = change(styled(fill), "button", { "box.corners.all": 5 }, "theme");
    for (const value of ["fill", null]) expect(save(next, "theme", { control: { id: buttonStyle, value } }).theme.button_style?.fill).toBeUndefined();
  });
}
it("X67 one shadow number over Soft keeps the rest of that shadow, and the style", () => {
  const s = styled("soft"), next = change(s, "button", { "box.shadow.blur": 17 }, "theme");
  expect(next.theme.button_style.fill).toBe("soft");
  expect(next.theme.looks.button).toEqual({ "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 17, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C14" });
  expect(answers(next)).toEqual(answers(s));
});

// ---- X71: what release 1 stored draws as release 1 draws it
const design = getFunnelDesign(), root = "#lg-funnel-root", bp = design.breakpoints;
const width = line, colour = lineColour, sides = "box.border.sides", borderStyle = lineStyle;
const desktop = "@desktop", purple = "#AB12CD";
const views = ["mobile", "desktop"] as const;
function at(css: string, view: typeof views[number]) {
  return css.replace(/@container lg-page \((min|max)-width: [^)]+\)\{((?:[^{}]*\{[^{}]*\})*)\}/g,
    (_, limit, body) => (limit === "max") === (view === "mobile") ? body : "").replaceAll("}", "}\n");
}

// X71. Give each role the same two surfaces to isolate the stroke from the
// rest of the design. One has no line, the other already has a dashed line.
// SHA-256 of the four drawn edges for every record, both surfaces and
// both viewports, captured separately for every target with adc461aa.
const release = {
  theme: "ac9f17141476f62276d07ebe55024faef1202d61699a15dbf6d4c620cd5a7c6e",
  funnel: "fe41fb6408b6f00dfea171a90c12b9bc277d79efa577ff5b77ca4229d40226ad",
  part: "5b4787d356e089f35f3144e78f3655e5c0f5172b3306fb4fa3a106d75ec24d0a",
};
for (const scope of ["theme", "funnel", "part"] as const) it(scope + " stored borders draw as in release 1", () => {
  const records: [LookValues, LookValues?][] = [];
  for (const extra of ["", colour, sides]) {
    const line = (end: string, n: number) => ({ [width + end]: n, ...(extra && { [extra + end]: extra === sides ? "bottom" : purple }) });
    for (const end of ["", "@phone", desktop]) records.push([line(end, 3)]);
    records.push([{ ...line("", 3), ...line(desktop, 5) }]);
    if (scope !== "theme") records.push([line(desktop, 5), line("", 3)], [line("", 3), line(desktop, 5)]);
  }
  records.push([{ [width]: 3, [borderStyle + desktop]: "dashed" }], [{ [width + desktop]: 4, [borderStyle]: "dotted" }]);
  if (scope !== "theme") records.push([{ [width]: 3 }, { [borderStyle + desktop]: "dashed", [sides + desktop]: "top" }],
    [{ [width + desktop]: 3 }, { [borderStyle]: "dotted", [sides]: "bottom" }]);
  let cases = 0, targets = 0;
  const differences: string[] = [];
  for (const def of ROLES) {
    const { id, elements } = def;
    if (!lookKeyOffered(id, width) || !elements.length) continue;
    const entries = scope === "part" ? new Set(elements.map(e => e.part).filter(p => !THEME_ONLY_PARTS.has(p))) : [""];
    for (const entry of entries) {
      targets++;
      const node = entry === "part-older" ? { type: "ValidationError" } : entry ? makePart(entry, 1) : {};
      const hash = createHash("sha256");
      const roles = [{ ...def, elements: [{ part: entry || "page", selector: ".surface" }] }];
      for (const [values, lower] of records) {
        const own = { [id]: values }, part = { ...node, look: own };
        const levels = { saved: scope === "theme" ? own : lower && { [id]: lower }, funnel: scope === "funnel" ? own : undefined };
        const css = sheets.themeLookSheet(root, levels, bp, { design, roles }) + (entry
          ? sheets.partLookSheet(root, part, bp, { design, roles, levels }) : "");
        const tag = entry ? ' data-lg-look="' + sheets.lookAttrs(part, { roles })["data-lg-look"] + '"' : "";
        const html = '<div id="lg-funnel-root"><div data-lg-show-as="collapsible"' + tag + '><div><div class="surface"' + tag + '>One</div><div class="surface line"' + tag + '>Two</div></div></div></div>';
        const drawn = views.map(view => {
          const rules = (".line{border-style:dashed}\n" + at(css, view)).replaceAll(':where(:not(:focus,[aria-invalid="true"]))', "")
            .replaceAll(':where([data-lg-show-as="collapsible"])', '[data-lg-show-as="collapsible"]')
            .replace(/border-(style|width|color):([^;}]+)/g, (_, k, v) =>
              ["top", "right", "bottom", "left"].map(side => "border-" + side + "-" + k + ":" + v).join(";"));
          const page = visiblePage(rules, html, view);
          return page.visible.filter(e => e.classes.includes("surface")).map(e => ["top", "right", "bottom", "left"].map(side => {
            const get = (name: string) => e.style.get("border-" + side + "-" + name)?.value;
            return get("style") && get("style") !== "none" && get("width") !== "0" ? [get("style"), get("width"), get("color")] : null;
          }));
        });
        hash.update(JSON.stringify(drawn));
        cases++;
      }
      if (hash.digest("hex") !== release[scope]) differences.push(id + " " + entry);
    }
  }
  console.log(scope, { targets, cases, comparisons: cases * 4, differences: differences.length });
  expect(differences).toEqual([]);
});


// ---- the panel itself: theme, funnel and part, on the real routes
function fixture(node: Obj, saved: Obj = {}, funnel: Obj = {}) {
  const db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { list: async () => ({ keys: [], list_complete: true }) });
  const theme = {
    id: "sample", name: "Sample",
    roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0",
      text: "#112233", success: "#007733", error: "#AA3322" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" }, ...saved,
  };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ engine: "dyn", theme_id: theme.id, ...funnel }), FUNNEL);
  const content = { components: [node] };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), SEC.a);
  const bindings = { ...env(db), CACHE: kv };
  async function request(url: string, init: RequestInit = {}) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, bindings, ctx);
    await Promise.all(promises);
    if (!response.ok) throw new Error(url + " " + response.status + " " + await response.text());
    return response;
  }
  const part = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(SEC.a) as Obj).content_json).components[0];
  const own = (scope: string) => scope === "part" ? part().look : scope === "theme"
    ? JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!).sample.looks
    : JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj).theme_json).looks;
  return { theme, content, request, part, own };
}

let answer: ((url: string, init: RequestInit) => Response | undefined) | undefined;
async function panel(scope: string, values: LookValues = {}, lower: LookValues = {}, old: Obj = {}) {
  const node = { ...makePart("part-button", 1), ...old.node, ...(scope === "part" && { look: { button: values } }) };
  const f = fixture(node, { looks: { button: scope === "theme" ? values : lower }, ...old.saved },
    scope === "funnel" ? { looks: { button: values } } : {});
  const document = fakeDocument(), host = document.createElement("section");
  Object.assign(document, { querySelector: () => host });
  const pending: Promise<Response>[] = [];
  const fetch = (url: string, init: RequestInit) => {
    const early = answer?.(url, init), response = early ? Promise.resolve(early) : f.request(url, init);
    pending.push(response);
    return response;
  };
  async function settle() {
    do {
      await Promise.all(pending.splice(0));
      await new Promise<void>(resolve => setImmediate(resolve));
    } while (pending.length);
  }
  const inspector = {
    populate(_entry: string, _record: object) {}, funnelContext: async () => ({ public_id: FUNNEL }),
    module(_name: string, mod: Obj) {
      mod.mount(host, { selected: () => node, state: () => ({ public_id: SEC.a, content: f.content }), on() {} });
    },
  };
  const window = { __LG_INSPECTOR__: inspector, fetch, ...(scope === "theme" && { __LG_THEME_FUNNELS__: [FUNNEL] }) };
  runInNewContext(scope === "part" ? differentHereModule.script : lookPanelScript(), { window, document, fetch, console });
  if (scope !== "part") {
    inspector.populate("part-defaults", f.theme);
    await settle();
    one(host, "data-look-kind-toggle", "button").fire("click");
  }
  await settle();
  const box = scope === "part" ? host : one(host, "data-look-kind", "button");
  const row = (key: string) => one(box, "data-look-key", key);
  const field = (key: string) => walk(one(row(key), "data-look-input")).find(n => n.tagName === (key === borderStyle ? "SELECT" : "INPUT"))!;
  function edit(key: string, value: string | number | null) {
    if (value === null) one(row(key), "data-look-reset").fire("click");
    else {
      const el = field(key);
      el.value = String(value);
      el.fire("change");
    }
  }
  const stored = () => f.own(scope)?.button ?? {};
  const save = one(box, "data-look-save");
  return { edit, stored, settle, box, shown: () => field(borderStyle).value, save, async commit() {
    save.fire("click");
    await settle();
    expect(one(box, "data-look-status").textContent).toContain("Saved.");
    return stored();
  }, desktop() { for (const key of [width, borderStyle, colour]) one(row(key), "data-look-desktop").fire("click"); } };
}


for (const scope of ["theme", "funnel", "part"]) {
  for (const end of ["", desktop]) it(scope + " panel: a typed width stores the width, Reset takes it away " + end, async () => {
    const p = await panel(scope);
    if (end) p.desktop();
    p.edit(width, 3);
    expect(await p.commit()).toEqual({ [width + end]: 3 });
    if (end) p.desktop();
    p.edit(width, null);
    expect(await p.commit()).toEqual({});
  });
  it(scope + " panel: a refused, a failed and a second press while saving lose nothing", async () => {
    const p = await panel(scope);
    const writes = (init: RequestInit, url: string) => init?.method === "PATCH" || init?.method === "PUT" ? url : undefined;
    onTestFinished(() => { answer = undefined; });
    for (const status of [400, 500]) {
      answer = (url, init) => writes(init, url) ? Response.json({ error: "No" }, { status }) : undefined;
      p.edit(width, 3);
      p.save.fire("click");
      await p.settle();
      expect(p.stored()).toEqual({});
      expect(p.save.disabled).toBe(false);
    }
    answer = undefined;
    p.save.fire("click");
    if (scope === "part") { // this panel locks its fields while a save runs
      expect(walk(p.box).find(n => n.tagName === "FIELDSET")!.disabled).toBe(true);
      await p.settle();
    }
    p.edit(colour, purple); // while the save runs
    await p.settle();
    if (!p.save.disabled) { p.save.fire("click"); await p.settle(); }
    expect(p.stored()).toEqual({ [width]: 3, [colour]: purple });
  });
}
it("theme panel: a width over the old Soft keeps Soft, and Reset gives the first record back", async () => {
  const p = await panel("theme", {}, {}, { saved: { button_style: { fill: "soft" } } });
  p.edit(width, 3);
  expect(await p.commit()).toEqual({ [width]: 3 });
  p.edit(width, null);
  expect(await p.commit()).toEqual({});
});
