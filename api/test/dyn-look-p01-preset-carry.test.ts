import { expect, it, vi } from "vitest";
import { mergeLooks, validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign, type FunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { DYN_ANSWER_PAGE_CSS, dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { lookSaveRequests, planLookSave, type LookChanges } from "../src/public/leadgen/look/save";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { visiblePage } from "./helpers/leadgen-visible-paint";

const { applyReviewStyles } = await vi.importActual<{
  applyReviewStyles(host: MiniNode, props: Record<string, unknown>): void;
}>("../src/public/leadgen/dynamic/reviews/client/css");

const base: ThemeRecord = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0",
    text: "#112233", success: "#007733", error: "#AA3322" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

const button: Part = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const title: Part = { type: "QuestionHeadline", question_id: "title", props: { text: "Example" } };
const card: Part = { type: "CardPanel", question_id: "panel", children: [title] };

function saveTheme(current: ThemeRecord, changes: LookChanges, role = "button"): ThemeRecord {
  const plan = planLookSave({ scope: "theme", targetId: current.id, current, rows: MAP_ROWS, role, changes });
  const [patch] = lookSaveRequests(plan);
  const { value, errors } = validateThemeBody(patch!.body, current);
  expect(errors).toEqual({});
  if (!value) throw new Error("Theme PATCH rejected");
  expect(value.looks?.[role]).toMatchObject(changes);
  return { ...value, id: current.id };
}

function savePart(node: Part, role: string, changes: LookChanges): Part {
  const current = { section: { content_json: { components: [node] } }, nodePath: [0] };
  const plan = planLookSave({ scope: "part", targetId: "section", current, rows: MAP_ROWS, role, changes });
  const [patch] = lookSaveRequests(plan);
  const next = (patch!.body as { content_json: { components: Part[] } }).content_json.components[0]!;
  expect(next.look?.[role]).toMatchObject(changes);
  return next;
}

// visiblePage ranks declarations by importance, specificity and order, including inline
// styles. Expand the shorthands these elements use BEFORE matching them against longhands.
function expand(css: string) {
  return css.replace(/(?<=[{;"])background:([^;}"]+)/g, "background-color:$1")
    .replace(/(?<=[{;"])border:([^;}"]+)/g, (_, raw: string) => {
      const bang = raw.endsWith("!important") ? "!important" : "";
      const [width, style = "none", ink = "currentColor"] = raw.replace(bang, "").split(" ");
      return "border-width:" + width + bang + ";border-style:" + style + bang + ";border-color:" + ink + bang;
    })
    .replace(/(?<=[{;"])padding:([^;}"]+)/g, (_, raw: string) => {
      const [top, right = top, bottom = top, left = right] = raw.split(" ");
      return "padding-top:" + top + ";padding-right:" + right + ";padding-bottom:" + bottom + ";padding-left:" + left;
    });
}

type InlineTheme = ThemeJson & Pick<ThemeRecord, "looks">;
function draw(theme: ThemeRecord | null, part: Part, target: string, inline?: InlineTheme, phone = false) {
  const ref = validateTheme(theme ? { theme_id: theme.id } : inline);
  expect(ref.problems).toEqual([]);
  const effectiveTokens = resolveTokens(getFunnelDesign(), ref.theme, null, theme);
  const { design, roles, theme_controls } = effectiveTokens;
  const vehicle = part.props?.choice_source === "vehicle" ? {
    snapshot: "sample", sample: null, logos: {}, default_featured: [1], makes: [{ make_id: 1, name: "Sample", slug: "sample" }],
  } : null;
  let html = renderSectionComponents([part], design as FunnelDesign,
    { headline_text: "", subheadline_text: "", picture_branding: null, dynamicVisitor: true, vehicle, theme_controls });
  if (target === "data-lg-review-card") {
    // Review presets apply inline at hydration. Include those declarations in the cascade.
    const doc = miniDocument(html);
    const host = doc.querySelector('[data-lg-dyn="Reviews"]')!;
    applyReviewStyles(host, part.props ?? {});
    const style = host.querySelector("[data-lg-review-card]")!.style;
    const css = Object.entries(style).map(([key, value]) => key + ":" + value).join(";");
    html = html.replace(/(<figure data-lg-review-card[^>]*style="[^"]*)"/, '$1;' + css + '"');
  }
  const scope = "#lg-funnel-root";
  const levels = { saved: theme?.looks, funnel: inline?.looks, theme };
  // The probe takes one rule per line and simple selectors. Use the visitor arm of
  // the look scope, and the actual document root for inherited :root variables.
  const themeCss = dynThemeCss(theme, roles);
  const dynamic = themeCss + (themeCss ? DYN_ANSWER_PAGE_CSS : "") +
    themeLookSheet(scope, levels, design.breakpoints, { design }) +
    partLookSheet(scope, [part], design.breakpoints, { design, levels });
  // The probe handles the chrome media query but not look containers or substring selectors.
  const css = dynamic.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "")
    .replace(/@container lg-page \(max-width: [^)]+\)\{((?:[^{}]*\{[^{}]*\})*)\}/g, phone ? "$1" : "")
    .replaceAll('[style*="background:transparent;"]', "[data-transparent]")
    .replaceAll(":root{", "html{").replaceAll("}", "}\n") +
    funnelChromeCss(design, undefined, { frameRegions: true });
  const frame = renderQuoteFrame({ effectiveTokens, frame: effectiveFrame("centered").frame,
    sectionsHtml: html, sectionCount: 1, bannersMountHtml: "",
    root: { funnelId: "sample", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
  const marked = frame.replace(/style="[^"]*background:transparent;[^"]*"/g, "$& data-transparent");
  const page = visiblePage(expand(css), "<html>" + expand(marked) + "</html>", phone ? "mobile" : "desktop");
  const element = page.visible.find(e => e.classes.includes(target) || e.el.attrs.has(target));
  if (!element) throw new Error("Missing visible element " + target);
  return Object.fromEntries([...element.style].map(([key, win]) => [key, win.value]));
}

function border(s: Record<string, string>) {
  const style = s["border-style"];
  if (!style || style === "none" || !parseFloat(s["border-width"]!)) return null;
  return { width: s["border-width"], style, colour: s["border-color"] };
}

// Chrome uses rgba and omits zero spread. Looks store the same alpha in one byte.
// A fully transparent shadow or a zero-size shadow behind the box paints nothing.
function shadow(s: Record<string, string>) {
  const value = s["box-shadow"];
  if (!value || value === "none") return null;
  const match = /^(-?\d+)(?:px)? (-?\d+)(?:px)? (\d+)(?:px)?(?: (-?\d+)(?:px)?)? (.+)$/.exec(value);
  if (!match) throw new Error("Unexpected shadow " + value);
  const [, x, y, blur, spread = "0", colour] = match;
  const ink = colour!.replace(/rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/, (_, r, g, b, a) =>
    "rgba(" + [r, g, b, Number(a) / 100].join(",") + ")").replace(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/, (_, r, g, b, a) =>
    "#" + [r, g, b, Math.round(Number(a) * 255)].map(n => Number(n).toString(16).padStart(2, "0")).join("")).toUpperCase();
  if (/^#[\dA-F]{6}00$/.test(ink) || ![x, y, blur, spread].some(Number)) return null;
  return { x: Number(x), y: Number(y), blur: Number(blur), spread: Number(spread), ink };
}

function paint(theme: ThemeRecord) {
  const s = draw(theme, button, "lg-continue");
  const fill = s["background-color"];
  expect(fill).toMatch(/^(#|transparent)/);
  expect(s.color).toMatch(/^#/);
  expect(s["border-radius"]).toMatch(/^\d+px$/);
  return { fill: fill === "#00000000" ? "transparent" : fill, text: s.color,
    corners: s["border-radius"], border: border(s), shadow: shadow(s) };
}

ensureDynamicRegistered();

const fillColour = "#3579AC";
const edits = { "box.border.width": 3, "box.shadow.blur": 17, "box.fill.colour": fillColour };
for (const fill of ["fill", "outline", "soft"] as const) {
  for (const corners of ["sharp", "rounded", "pill"] as const) {
    for (const [key, value] of Object.entries(edits)) {
      it(fill + " / " + corners + " / " + key, () => {
        const theme = { ...base, button_style: { fill }, controls: { ...base.controls, corners } };
        const before = paint(theme);
        const after = paint(saveTheme(theme, { [key]: value }));
        const expected = { ...before };
        if (key === "box.border.width") {
          expected.border = { ...(before.border ?? { style: "solid", colour: expect.any(String) }), width: "3px" };
        } else if (key === "box.shadow.blur") {
          expected.shadow = { ...(before.shadow ?? { x: 0, y: 0, spread: 0, ink: expect.any(String) }), blur: 17 };
        } else expected.fill = fillColour;
        expect(after).toEqual(expected);
      });
    }
  }
}

it("control / outline keeps its 2px stroke and draws the stored fill", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "outline" } };
  const stroke = { width: "2px", style: "solid", colour: base.roles.brand_primary };
  expect(paint(theme).border).toEqual(stroke);
  const saved = saveTheme(theme, { "box.fill.colour": fillColour });
  expect(paint(saved)).toMatchObject({ fill: fillColour, border: stroke });
});

it("fill / rounded / keep the 18px shape when setting a 3px border", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "fill" }, dyn: { shape: { radius_px: 18 } } };
  expect(paint(theme).corners).toBe("18px");
  expect(paint(saveTheme(theme, { "box.border.width": 3 }))).toMatchObject({
    corners: "18px", border: { width: "3px", style: "solid" },
  });
});

it("fill / rounded / keep the 18px shape when choosing a shadow step", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "fill" }, dyn: { shape: { radius_px: 18 } } };
  expect(paint(theme).corners).toBe("18px");
  expect(paint(saveTheme(theme, { "box.shadow.step": "sm" }))).toMatchObject({
    corners: "18px", shadow: { y: 1, blur: 3 },
  });
});

it("control / text size changes without moving the 18px corners", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "fill" }, dyn: { shape: { radius_px: 18 } } };
  const saved = saveTheme(theme, { "text.size": 21 });
  expect(draw(saved, button, "lg-continue")).toMatchObject({ "font-size": "21px", "border-radius": "18px" });
});

it("soft / keep the theme shadow scale when changing fill", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "soft" }, scales: { shadow: "high" } };
  const before = paint(theme);
  expect(before.shadow).toMatchObject({ y: 16, blur: 48 });
  expect(paint(saveTheme(theme, { "box.fill.colour": fillColour }))).toEqual({ ...before, fill: fillColour });
});

it("fill / keep the chosen button colours and shape border when changing blur", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "fill" }, dyn: { shape: { border: "thin" } },
    button_defaults: { background_role: "success", text_role: "error" } };
  const before = paint(theme);
  expect(before).toMatchObject({ fill: base.roles.success, text: base.roles.error, border: { width: "1px" } });
  expect(paint(saveTheme(theme, { "box.shadow.blur": 17 }))).toEqual({ ...before, shadow: expect.objectContaining({ blur: 17 }) });
});

it("part-card/style/background / outline keeps its stroke when changing fill", () => {
  const theme: ThemeRecord = { ...base, dyn: { shape: { border: "thick" } }, extra_roles: { border: "#884422" } };
  const part = { ...card, props: { background: "outline" } };
  const before = border(draw(theme, part, "lg-card-panel"));
  expect(before).toMatchObject({ width: "3px", style: "solid" });
  const after = draw(theme, savePart(part, "info_card", { "box.fill.colour": fillColour }), "lg-card-panel");
  expect({ fill: after["background-color"], border: border(after) }).toEqual({ fill: fillColour, border: before });
});

for (const [control, type, role, target] of [
  ["part-yes-no", "TwoButtonYesNo", "answer_list", "lg-yesno"], ["part-date", "DateQuestion", "input", "lg-input"],
] as const) {
  it(control + "/style/width / keep the end alignment when changing width", () => {
    const part: Part = { type, question_id: "q", layout: { align: "end" }, design_overrides: { size: { width: "s" } } };
    const before = draw(base, part, target);
    expect(before).toMatchObject({ width: "300px", "margin-left": "auto", "margin-right": "0" });
    const after = draw(base, savePart(part, role, { "size.width": "250px" }), target);
    expect(after).toMatchObject({ width: "250px", "margin-left": "auto", "margin-right": expect.stringMatching(/^0(px)?$/) });
  });
}

it("part-headline/style/look / plain keeps theme padding when changing fill", () => {
  const theme = { ...base, looks: { headline: { "box.pad.top": 13 } } };
  const part = { ...title, props: { ...title.props, dyn: { text_look: { look: "plain" } } } };
  const before = draw(theme, part, "lg-headline");
  expect(before["padding-top"]).toBe("13px");
  const after = draw(theme, savePart(part, "headline", { "box.fill.colour": fillColour }), "lg-headline");
  expect(after).toMatchObject({ "background-color": fillColour, "padding-top": before["padding-top"] });
});

it("part-defaults/fields/field-height / keep exact padding when changing height", () => {
  const theme: ThemeRecord = { ...base, button_defaults: { padding_px: 9 } };
  const field: Part = { type: "EmailInputQuestion", question_id: "field" };
  const before = draw(theme, field, "lg-input");
  expect(before["padding-top"]).toBe("9px");
  const after = draw(saveTheme(theme, { "size.min_height": 64 }, "input"), field, "lg-input");
  expect(after).toMatchObject({ "min-height": "64px", "padding-top": "9px", "padding-bottom": "9px" });
});

it("part-card/style/border / none to a visible width", () => {
  const part = { ...card, props: { dyn: { card_border: "none" } } };
  expect(border(draw(base, part, "lg-card-panel"))).toBeNull();
  const after = savePart(part, "info_card", { "box.border.width": 3 });
  expect(border(draw(base, after, "lg-card-panel"))).toMatchObject({ width: "3px", style: "solid" });
});

for (const [control, type] of [
  ["part-choice", "IconCardAnswerGrid"], ["part-picture-answers", "ImageCardAnswerGrid"],
  ["part-multi-select", "MultiChoiceCardGroup"],
] as const) {
  it(control + "/style/border / keep the theme stroke when changing colour", () => {
    const theme = { ...base, looks: { answer_card: { "box.border.style": "dashed" } } };
    const part: Part = { type, question_id: "choice", design_overrides: { border_color: "brand" },
      choices: [{ label: "First", value: "one", analytics_id: "one" }, { label: "Second", value: "two", analytics_id: "two" }] };
    const before = border(draw(theme, part, "lg-card"));
    expect(before).toMatchObject({ style: "dashed", colour: base.roles.brand_primary });
    const next = savePart(part, "answer_card", { "box.border.colour": fillColour });
    expect(border(draw(theme, next, "lg-card"))).toEqual({ ...before, colour: fillColour });
  });
}

for (const [control, type, wrapper] of [
  ["part-address", "AddressAutocompleteQuestion", "lg-address"],
  ["part-amount", "CurrencyInputQuestion", "lg-currency"],
] as const) {
  it(control + "/style/more-style/alignment / keep the outside right margin when editing the left", () => {
    const part: Part = { type, question_id: "field", layout: { align: "end" }, design_overrides: { size: { width: "s" } } };
    const before = draw(base, part, wrapper);
    expect(before["margin-right"]).toBe("0");
    const next = savePart(part, "input", { "place.left": 5 });
    expect(draw(base, next, "lg-input")["margin-left"]).toBe("5px");
    expect(draw(base, next, wrapper)["margin-right"]).toMatch(/^0(px)?$/);
  });
}

// With no narrow width the old alignment has no effect on these margins.
for (const [control, type] of [
  ["part-name", "NameFieldsGroup"], ["part-email", "EmailInputQuestion"], ["part-phone", "PhoneInputQuestion"],
  ["part-free-text", "FreeTextQuestion"], ["part-zip", "ZIPInputQuestion"], ["part-date", "DateQuestion"],
  ["part-car", "IconCardAnswerGrid"],
] as const) {
  it(control + "/style/more-style/alignment / keep the full-width right margin when editing the left", () => {
    const car = type === "IconCardAnswerGrid";
    const role = car ? "answer_list" : "input";
    const target = car ? "lg-card-grid" : "lg-input";
    const theme = { ...base, looks: { [role]: { "place.right": 12 } } };
    const part: Part = { type, question_id: "q", layout: { align: "start" } };
    if (car) part.props = { choice_source: "vehicle", vehicle_asks: "make" };
    expect(draw(theme, part, target)["margin-right"]).toBe("12px");
    const next = savePart(part, role, { "place.left": 5 });
    expect(draw(theme, next, target)).toMatchObject({ "margin-right": "12px", "margin-left": "5px" });
  });
}

for (const [control, node, role, target] of [
  ["part-button/style/more-style/shadow", { ...button, props: { dyn: { button_style: { shadow: "none" } } } }, "button", "lg-continue"],
  ["part-card/style/shadow", { ...card, props: { shadow: "none" } }, "info_card", "lg-card-panel"],
] as const) {
  it(control + " / none to a visible blur", () => {
    expect(shadow(draw(base, node, target))).toBeNull();
    const next = savePart(node, role, { "box.shadow.blur": 17 });
    expect(shadow(draw(base, next, target))).toMatchObject({ blur: 17 });
  });
}

function saveColumn(theme: InlineTheme, changes: LookChanges): InlineTheme {
  const plan = planLookSave({ scope: "funnel", targetId: "sample", role: "column",
    rows: MAP_ROWS, current: { theme, frame: {} }, changes });
  const [put] = lookSaveRequests(plan);
  const body = put!.body as { theme_json?: InlineTheme; looks?: unknown };
  if (body.theme_json) return body.theme_json;
  const errors = {};
  const looks = mergeLooks(body.looks, theme.looks, "funnel", errors);
  expect(errors).toEqual({});
  return { ...theme, looks };
}

it("part-defaults/cards/shadow / changing blur keeps the chosen shadow offsets", () => {
  const theme: InlineTheme = { card_defaults: { shadow: "sm" } };
  const before = shadow(draw(null, title, "lg-question-card", theme));
  expect(before).toMatchObject({ y: 1, blur: 3 });
  const changes = { "box.shadow.blur": 17 };
  const saved = saveColumn(theme, changes);
  expect(saved.looks?.column).toMatchObject(changes);
  const after = shadow(draw(null, title, "lg-question-card", saved));
  expect(after).toEqual({ ...before, blur: 17 });
});

it("part-button/style/more-style/shadow / a single blur overrides the inline shadow only at its width", () => {
  const part = { ...button, props: { ...button.props, dyn: { button_style: { shadow: "soft" } } } };
  const read = (node: Part, phone = false) => shadow(draw(base, node, "lg-continue", undefined, phone));
  const before = read(part);
  expect(before).toMatchObject({ y: 3, blur: 12 });
  const baseEdit = savePart(part, "button", { "box.shadow.blur": 17 });
  const phoneEdit = savePart(part, "button", { "box.shadow.blur@phone": 17 });
  expect(read(phoneEdit)).toEqual(before);
  expect.soft(read(baseEdit), "base").toEqual({ ...before, blur: 17 });
  expect.soft(read(phoneEdit, true), "phone").toEqual({ ...before, blur: 17 });
});

it("part-defaults/cards/shadow / the frame slot must not draw a second shadow", () => {
  const theme: InlineTheme = { card_defaults: { shadow: "sm" } };
  const read = (t: InlineTheme, phone: boolean) => ({
    card: shadow(draw(null, title, "lg-question-card", t, phone)),
    slot: shadow(draw(null, title, "lg-frame-slot", t, phone)),
  });
  const before = read(theme, false);
  expect(before).toMatchObject({ card: { y: 1, blur: 3 }, slot: null });
  const baseEdit = saveColumn(theme, { "box.shadow.blur": 17 });
  const phoneEdit = saveColumn(theme, { "box.shadow.step@phone": "lg" });
  const large = read({ card_defaults: { shadow: "lg" } }, true);
  expect(read(phoneEdit, false)).toEqual(before);
  expect.soft(read(baseEdit, false), "base").toEqual({ ...before, card: { ...before.card, blur: 17 } });
  expect.soft(read(phoneEdit, true), "phone").toEqual(large);
});

it("part-reviews/style/card / plain to a visible border width", () => {
  // Reviews is registered dynamically, outside the static component union.
  const part = { type: "Reviews", question_id: "reviews", props: {
    card: "plain", reviews: [{ name: "Reviewer", text: "Example", stars: 5 }],
  } } as unknown as Part;
  expect(border(draw(base, part, "data-lg-review-card"))).toBeNull();
  const next = savePart(part, "review_card", { "box.border.width": 3 });
  expect(border(draw(base, next, "data-lg-review-card"))).toMatchObject({ width: "3px", style: "solid" });
});

it("part-button/style/size / keep exact height when changing box sizing", () => {
  const theme: ThemeRecord = { ...base, button_defaults: { min_height_px: 69 } };
  const part: Part = { ...button, design_overrides: { size: { height: "medium" } } };
  const before = draw(theme, part, "lg-continue");
  expect(before).toMatchObject({ "min-height": "69px", "box-sizing": "border-box" });
  const next = savePart(part, "button", { "size.box_sizing": "content" });
  expect(draw(theme, next, "lg-continue")).toMatchObject({ "min-height": before["min-height"], "box-sizing": "content-box" });
});

it("keeps the BASE request bytes for no clear, pressing a choice and Reset", () => {
  const current: ThemeRecord = { ...base, button_style: { fill: "outline" } };
  const input = { scope: "theme" as const, targetId: base.id, current, rows: MAP_ROWS };
  const control = "part-defaults/buttons/default-look";
  const bodies = [
    planLookSave({ ...input, role: "button", changes: { "text.size": 21 } }),
    planLookSave({ ...input, control: { id: control, value: "soft" } }),
    planLookSave({ ...input, role: "button", changes: { "box.fill.colour": null } }),
  ].flatMap(plan => lookSaveRequests(plan).map(request => JSON.stringify(request.body)));
  expect(bodies).toEqual([
    '{"looks":{"button":{"text.size":21}}}',
    '{"looks":{"button":{"box.fill.colour":"button_primary_bg","text.colour":"button_primary_text","box.border.width":0,"box.border.style":"none","box.border.colour":"brand_primary","box.corners.all":"full","box.shadow.x":0,"box.shadow.y":8,"box.shadow.blur":24,"box.shadow.spread":0,"box.shadow.colour":"#1B3A5C14"}},"button_style":{"fill":null}}',
    '{"looks":{"button":{"box.fill.colour":null,"text.colour":"brand_primary","box.border.width":2,"box.border.style":"solid","box.border.colour":"brand_primary","box.corners.all":"md","box.shadow.x":0,"box.shadow.y":0,"box.shadow.blur":0,"box.shadow.spread":0,"box.shadow.colour":"#00000000"}},"button_style":{"fill":null}}',
  ]);
});

it("a positive border width respects stored none and an explicit style in this save", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "fill" }, looks: { button: { "box.border.style": "none" } } };
  expect(paint(saveTheme(theme, { "box.border.width": 3 })).border).toBeNull();
  expect(paint(saveTheme(theme, { "box.border.width": 3, "box.border.style": "dashed" })).border)
    .toMatchObject({ width: "3px", style: "dashed" });
});

it("a new shadow uses Small ink while a soft shadow keeps its scaled offset and ink", () => {
  const edit = { "box.shadow.blur": 17 };
  const plain = saveTheme({ ...base, button_style: { fill: "fill" } }, edit);
  expect(paint(plain).shadow).toEqual({ x: 0, y: 0, blur: 17, spread: 0, ink: "#1B3A5C0F" });
  const theme: ThemeRecord = { ...base, button_style: { fill: "soft" }, scales: { shadow: "high" } };
  expect(paint(saveTheme(theme, edit)).shadow).toEqual({ ...paint(theme).shadow, blur: 17 });
});

it("a card border edit keeps its background and a shadow edit keeps its offsets", () => {
  const part = { ...card, props: { background: "wash", shadow: "lg", dyn: { card_border: "accent" } } };
  const before = draw(base, part, "lg-card-panel");
  const next = savePart(part, "info_card", { "box.border.width": 4, "box.shadow.blur": 17 });
  const after = draw(base, next, "lg-card-panel");
  expect(after["background-color"]).toBe(before["background-color"]);
  expect(border(after)).toEqual({ ...border(before), width: "4px" });
  expect(shadow(after)).toEqual({ ...shadow(before), blur: 17 });
});

it("after a border edit the button still follows changes to the theme colours and shadow scale", () => {
  const saved = saveTheme({ ...base, button_style: { fill: "soft" } }, { "box.border.width": 3 });
  const later: ThemeRecord = { ...saved, scales: { shadow: "high" },
    button_defaults: { background_role: "success", text_role: "error" } };
  expect(paint(later)).toMatchObject({ fill: base.roles.success, text: base.roles.error,
    border: { width: "3px", style: "solid" }, shadow: { y: 16, blur: 48 } });
});

it("1 / a part button keeps its own height over a different theme size", () => {
  const part: Part = { ...button, design_overrides: { size: { height: "medium" } } };
  const next = savePart(part, "button", { "size.box_sizing": "border" });
  for (const button_size of ["s", "l"] as const) {
    const theme = { ...base, controls: { ...base.controls, button_size }, button_defaults: { min_height_px: 69 } };
    const before = draw(theme, part, "lg-continue");
    expect(before["min-height"]).toBe("52px");
    expect(draw(theme, next, "lg-continue")).toMatchObject({ "min-height": before["min-height"], "box-sizing": "border-box" });
  }
});

it("2 / a narrow field keeps the height step and opposite padding over exact defaults", () => {
  const field: Part = { type: "EmailInputQuestion", question_id: "field", design_overrides: { size: { width: "s" } } };
  for (const field_height of ["large", "small"] as const) {
    const theme = { ...base, controls: { ...base.controls, field_height }, button_defaults: { min_height_px: 69, padding_px: 9 } };
    const before = draw(theme, field, "lg-input");
    expect(before["padding-bottom"]).toBe(field_height === "large" ? "19px" : "11px");
    const next = saveTheme(theme, { "box.pad.top": 3 }, "input");
    expect(draw(next, field, "lg-input")).toMatchObject({
      "padding-top": "3px", "padding-bottom": before["padding-bottom"], "min-height": before["min-height"],
    });
  }
});

it("3 / Soft keeps its other shadow components in either edit order", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "soft" } };
  const before = paint(theme);
  expect(before.shadow).toMatchObject({ y: 8, blur: 24 });
  const fill = { "box.fill.colour": fillColour };
  for (const [key, value, prop] of [["box.shadow.blur", 17, "blur"], ["box.shadow.y", 5, "y"],
    ["box.shadow.colour", "#FF0000", "ink"]] as const) {
    const edit = { [key]: value };
    const expected = { ...before, fill: fillColour, shadow: { ...before.shadow, [prop]: value } };
    expect(paint(saveTheme(saveTheme(theme, fill), edit))).toEqual(expected);
    expect(paint(saveTheme(saveTheme(theme, edit), fill))).toEqual(expected);
  }
});

it("4 / Outline keeps the Shapes border when changing corners", () => {
  for (const line of ["none", "thin", "medium", "thick"] as const) {
    const theme: ThemeRecord = { ...base, button_style: { fill: "outline" }, dyn: { shape: { border: line } } };
    expect.soft(paint(saveTheme(theme, { "box.corners.all": 11 })), line).toEqual({ ...paint(theme), corners: "11px" });
  }
});

it("5 / Soft keeps the Shapes corners when changing fill", () => {
  const theme: ThemeRecord = { ...base, button_style: { fill: "soft" }, dyn: { shape: { radius_px: 18 } } };
  const before = paint(theme);
  expect(before.corners).toBe("18px");
  expect(paint(saveTheme(theme, { "box.fill.colour": fillColour }))).toEqual({ ...before, fill: fillColour });
});

it("6 / Card Background None keeps the line off when changing fill or border ink", () => {
  const part = { ...card, props: { background: "transparent" } };
  const before = border(draw(base, part, "lg-card-panel"));
  expect(before).toBeNull();
  for (const key of ["box.fill.colour", "box.border.colour"]) {
    const after = draw(base, savePart(part, "info_card", { [key]: fillColour }), "lg-card-panel");
    expect(after[key === "box.fill.colour" ? "background-color" : "border-color"]).toBe(fillColour);
    expect.soft(border(after), key).toEqual(before);
  }
});

it("7 / a card edit keeps the fill, line and shadow that won the cascade", () => {
  const theme: ThemeRecord = { ...base, looks: { info_card: {
    "box.fill.colour": "#00FFFF", "box.border.width": 5, "box.border.style": "dotted", "box.border.colour": "#00FF00",
    "box.shadow.step": "xl",
  } } };
  const part = { ...card, props: { background: "outline", dyn: { card_border: "accent" }, shadow: "lg" } };
  const before = draw(theme, part, "lg-card-panel");
  expect(before["background-color"]).toBe("#00FFFF");
  expect(border(before)).toMatchObject({ style: "dotted", width: "5px" });
  expect(shadow(before)).toMatchObject({ y: 16, blur: 48 });
  const line = draw(theme, savePart(part, "info_card", { "box.border.width": 3 }), "lg-card-panel");
  expect.soft(line["background-color"]).toBe(before["background-color"]);
  expect.soft(border(line)).toEqual({ ...border(before), width: "3px" });
  const red = draw(theme, savePart(part, "info_card", { "box.shadow.colour": "#FF0000" }), "lg-card-panel");
  expect(shadow(red)).toEqual({ ...shadow(before), ink: "#FF0000" });
});
