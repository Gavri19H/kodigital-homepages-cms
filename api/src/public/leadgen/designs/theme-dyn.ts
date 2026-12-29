import { registerForPublicRead } from "../dynamic";
import { layoutFitCss } from "../dynamic/l3/layout-css";
import { RATING_COLOURS } from "../dynamic/l6/rating";
import { themedChartDefaults, VISUAL_PALETTE } from "../dynamic/l6/theme-visuals";
import { dynThemeGroups, type DynThemeGroupDef } from "../dynamic/registry";
import { themeLinkColour } from "../dynamic/theme-page";
import { hasPartMotion } from "../look/motion-played";
import type { Looks } from "../look/shape";
import { isPhoneColour, ownColourInk, pageColour, resolveFunnelColour, type FunnelColour } from "./colour";
import type { L12PublicSettings } from "../dynamic/l12/area";
import { hasQuestionCardChoice, isFramePixelCount, type EffectiveFrameConfig } from "./frames";
import { getFunnelDesign } from "./registry";
import {
  contrastRatioAA, FUNNEL_TOKEN_ROLES, isDarkPage, resolveTokens,
  THEME_SHAPE_RADIUS_VAR as shapeRadius, THEME_SHAPE_BORDER_VAR as shapeBorder,
  type EffectiveTokens, type FunnelTokenRole, type ThemeRecord,
} from "./theme";

export type ThemeRecordDyn = Pick<ThemeRecord, "dyn" | "looks">;
export type ThemeDyn = NonNullable<ThemeRecord["dyn"]>;

const isGroupBag = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// C-34: a funnel with no saved theme keeps its saved-theme style settings in its own theme_json.dyn. Read from the
// stored column (JSON text) or a parsed value; a {theme_id} reference or a malformed group carries none. Any value
// holding theme_id counts as a reference here, so one with looks / engine beside it (isThemeIdRef) carries none too.
export function funnelOwnDyn(themeJson: unknown): ThemeDyn | undefined {
  let value = themeJson;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  if (!isGroupBag(value) || "theme_id" in value) return undefined;
  const dyn = value["dyn"];
  if (!isGroupBag(dyn) || Object.keys(dyn).length === 0 || !Object.values(dyn).every(isGroupBag)) return undefined;
  return dyn as ThemeDyn;
}

/** Speed and How parts appear are looks of the page (motion.in.*), a funnel's before its theme's. The motion group plays the parts, so it
 *  gets them back; it is there too when an element has a movement as a look, or the page would not load the player. */
function withPageMotion(dyn: ThemeRecord["dyn"], saved: Looks | undefined, funnel: Looks | undefined): ThemeRecord["dyn"] {
  if (!saved && !funnel) return dyn;
  const page = { ...saved?.page, ...funnel?.page } as Record<string, unknown>;
  const curve = page["motion.in.curve"];
  const ms = page["motion.in.duration_ms"], type = page["motion.in.type"];
  if (curve == null && typeof ms !== "number" && typeof type !== "string" && !hasPartMotion(saved) && !hasPartMotion(funnel)) return dyn;
  return { ...dyn, motion: { ...dyn?.motion, ...(curve != null && { look_curve: curve }), ...(typeof ms === "number" && { look_ms: ms }), ...(typeof type === "string" && { enter: type }) } } as ThemeDyn;
}

// C-34 precedence, per setting: saved theme value > the funnel's own value > the group default (applied by the
// reader). No funnel value: the saved theme's own dyn object, unchanged (byte-identical for every other funnel).
import { isPopupShape } from "../dynamic/l7/popups-model";

export function effectiveThemeDyn(record: ThemeRecordDyn | null | undefined, funnelDyn?: ThemeDyn, funnelLooks?: Looks): ThemeRecord["dyn"] {
  const own = record?.dyn;
  const shape = funnelLooks?.popup?.["place.variant"] ?? (funnelDyn?.popups?.shape === undefined
    ? record?.looks?.popup?.["place.variant"] : undefined);
  const close = funnelLooks?.popup?.["place.close_button"] ?? (funnelDyn?.popups?.close_button === undefined
    ? record?.looks?.popup?.["place.close_button"] : undefined);
  const closeSet = close === "none" || close === "top_right";
  if (isPopupShape(shape) || closeSet) {
    funnelDyn = { ...funnelDyn, popups: { ...funnelDyn?.popups,
      ...(isPopupShape(shape) && { shape }), ...(closeSet && { close_button: close }) } };
  }
  if (!funnelDyn) return withPageMotion(own, record?.looks, funnelLooks);
  const merged: Record<string, Record<string, unknown>> = {};
  for (const [key, group] of Object.entries(funnelDyn)) merged[key] = { ...group };
  for (const [key, group] of Object.entries(own ?? {})) {
    merged[key] = isGroupBag(group) && merged[key] ? { ...merged[key], ...group } : group as Record<string, unknown>;
  }
  return withPageMotion(merged as ThemeDyn, record?.looks, funnelLooks);
}

// The record the dyn readers below look at: the saved theme with the funnel's own settings under it.
function dynView(record: ThemeRecord | null, funnelDyn?: ThemeDyn, funnelLooks?: Looks): ThemeRecord | null {
  const dyn = effectiveThemeDyn(record, funnelDyn, funnelLooks);
  if (dyn === record?.dyn) return record;
  return { ...(record ?? {}), dyn } as ThemeRecord;
}

// A saved theme applies only to a composed frame. The scope also outranks
// the linked-words pack's later colour rule on both anchors and pop-up buttons.
function pageLinkCss(record: ThemeRecord | null): string {
  const colour = themeLinkColour(record?.dyn?.links?.colour);
  if (!colour) return "";
  const targets = [
    "[data-l2-link]", ".lg-frame-freetext a[href]", ".lg-frame-footer2-about a[href]",
    ".lg-frame-footer2-disclosure a[href]", ".lg-frame-footer2-heading a[href]", ".lg-frame-footer2-list a[href]",
  ];
  return targets.map(target => `#lg-funnel-root[data-frame-template] ${target}`).join(",") +
    `{color:${colour}}`;
}

// The dynamic sheet precedes the chrome and pack styles. Target the actual
// part surfaces inside the composed frame. Inline choices still take priority.
function partShapeCss(vars: Record<string, string>, record: ThemeRecord | null): string {
  if (!vars[shapeRadius] && !vars[shapeBorder]) return "";
  const frame = "#lg-funnel-root[data-frame-template]";
  const rule = (selectors: string[], declarations: string) =>
    selectors.map(selector => `${frame} ${selector}`).join(",") + "{" + declarations + "}";
  const radius = `var(${shapeRadius})`;
  const width = `var(${shapeBorder})`;
  const frameVars: Record<string, string> = {};
  const pictures = [".lg-image-block > img", ".lg-image-block > video", ".lg-image-block > [data-lg-compare]"];
  const surfaces = [
    ".lg-btn", ".lg-card", ".lg-input", ".lg-card-panel", ".lg-frame-slot--card .lg-question-card",
    ...pictures, ".lg-image-block-placeholder", ".l1-date-look button", ".l1-wheel",
  ];
  const declarations: string[] = [];
  let css = "";
  if (vars[shapeRadius]) {
    frameVars[shapeRadius] = vars[shapeRadius];
    declarations.push("border-radius:" + radius);
    // These packs already read their own variables. Preserve their explicit
    // settings and the squared-off adjoining edges of checkout tabs.
    frameVars["--lg-dyn-checkout-radius"] = radius;
    if (!record?.dyn?.toast?.corner) frameVars["--lg-dyn-toast-radius"] = radius;
    css += rule([".l9-plans", ".l9-panel", "[data-l9-preview-plan]"], "--lg-radius-md:" + radius);
    css += rule(['[data-lg-dyn="Reviews"]'], "--lg-radius-md:" + radius + ";--lg-radius-lg:" + radius);
    if (!record?.dyn?.popups?.corner) css += rule([".lg-dyn-popup-host"], "--lg-radius-xl:" + radius);
  }
  if (vars[shapeBorder]) {
    frameVars[shapeBorder] = vars[shapeBorder];
    if (!record?.dyn?.toast?.style) frameVars["--lg-dyn-toast-border"] = width + " solid var(--lg-dyn-role-border)";
    declarations.push("border-width:" + width);
    css += rule([".lg-continue", ".lg-auto-advance"], "border-style:solid");
    css += rule(pictures, "border-style:solid;border-color:var(--lg-dyn-role-border)");
    css += rule(["[data-l9-plan]", ".l9-panel", "[data-l9-preview-plan]"], "border-width:" + width);
  }
  return cssVarBlock(Object.keys(frameVars), frameVars, "", frame) + rule(surfaces, declarations.join(";")) + css;
}

function groupValue(group: DynThemeGroupDef, record: ThemeRecord | null): Record<string, unknown> {
  return { ...group.defaults, ...record?.dyn?.[group.key] };
}

// Only the dynamic shell asks for these variables. Unassigned themes use each
// registered group's defaults, and saved records carry only authored settings.
export function dynThemeCssVars(record: ThemeRecord | null = null): Record<string, string> {
  registerForPublicRead();
  const vars: Record<string, string> = {};
  for (const group of dynThemeGroups()) {
    Object.assign(vars, group.cssVars(groupValue(group, record)));
  }
  return vars;
}

let warnedInvalidCssValue = false;

function cssVarBlock(names: readonly string[], values: Record<string, string>, prefix = "", selector = ":root"): string {
  const declarations: string[] = [];
  for (const name of names) {
    const value = values[name]!;
    if (value.includes("/*") || /[;{}<\r\n\f\u2028\u2029]/.test(value)) {
      if (!warnedInvalidCssValue) {
        warnedInvalidCssValue = true;
        console.warn("Dropped an invalid dynamic theme CSS value for", prefix + name);
      }
      continue;
    }
    declarations.push(`${prefix}${name}:${value}`);
  }
  return declarations.length ? `${selector}{${declarations.join(";")}}` : "";
}

// Mix the RGB channels of resolved role colours, including shorthand hex.
function mixHex(from: string, to: string, amount: number): string {
  const rgb = (colour: string) => {
    const hex = colour.trim().slice(1);
    const digits = hex.length <= 4 ? [...hex.slice(0, 3)].map(digit => digit + digit).join("") : hex.slice(0, 6);
    return Number.parseInt(digits, 16);
  };
  const start = rgb(from);
  const end = rgb(to);
  return "#" + [16, 8, 0].map(shift => {
    const a = (start >> shift) & 255;
    const b = (end >> shift) & 255;
    return Math.round(a + (b - a) * amount).toString(16).padStart(2, "0");
  }).join("");
}

function backdropColour(page: string, text: string): string {
  const black = "#000000";
  const original = mixHex(page, black, 0);
  if (original === black) return black;
  const onBlack = contrastRatioAA(text, black);
  let best = black;
  let bestRatio = onBlack?.ratio ?? 0;
  // Start at 35% black. If the text needs a lighter shade, approach the
  // page again while keeping the backdrop darker.
  const step = onBlack?.passes ? 1 : -1;
  for (let percent = 35; percent > 0 && percent <= 100; percent += step) {
    const shade = mixHex(page, black, percent / 100);
    if (shade === original) continue;
    const contrast = contrastRatioAA(text, shade);
    if (contrast?.passes) return shade;
    if (contrast && contrast.ratio > bestRatio) {
      best = shade;
      bestRatio = contrast.ratio;
    }
  }
  return best;
}

const scaleFillRoles = {
  primary: "brand_primary", "primary-dark": "primary-dark", accent: "accent", card: "card_background",
  border: "border", success: "success", error: "error", "primary-wash": "surface_wash", text: "text_primary",
} as const satisfies Record<(typeof VISUAL_PALETTE)[number], FunnelTokenRole | "primary-dark">;

// --lg-dyn-ink-on-<role> and --lg-dyn-ink-on-primary-dark are palette inks.
// The wash, on-wash and backdrop variables are shared by the dynamic packs.
function themeInks(roles: EffectiveTokens["roles"], vars: Record<string, string>) {
  const palette = new Set([roles.text_primary, ...FUNNEL_TOKEN_ROLES.map(role => roles[role])]);
  function inkOn(...backgrounds: string[]): string {
    let best = roles.text_primary;
    let bestRatio = 0;
    for (const colour of palette) {
      const ratio = Math.min(...backgrounds.map(background => contrastRatioAA(colour, background)?.ratio ?? 0));
      if (ratio > bestRatio) {
        best = colour;
        bestRatio = ratio;
      }
    }
    return best;
  }

  const inks: Record<string, string> = {};
  for (const role of FUNNEL_TOKEN_ROLES) inks[`on-${role}`] = inkOn(roles[role]);
  // Half-stars paint the same glyph across the chosen fill and the border.
  for (const role of RATING_COLOURS) inks[`on-${role}-and-border`] = inkOn(roles[role], roles.border);
  const page = roles.page_background;
  // Prefer a distinct surface below the 3:1 threshold for foreground graphics.
  const surfaces = [roles.surface_wash, roles.card_background, roles.button_secondary_bg, roles.border];
  const wash = surfaces.find(colour => {
    const ratio = contrastRatioAA(colour, page)?.ratio ?? 0;
    return ratio > 1 && ratio < 3;
  }) ?? mixHex(page, inks["on-page_background"]!, 0.12);
  inks.wash = wash;
  inks["on-wash"] = inkOn(wash);
  inks.backdrop = backdropColour(page, roles.text_primary);

  const primaryDark = getFunnelDesign().color.primaryDark;
  inks["on-primary-dark"] = inkOn(primaryDark);
  const fill = vars["--lg-dyn-visuals-fill"];
  if (fill) {
    const name = VISUAL_PALETTE.find(name => name === fill);
    const surface = name ? scaleFillRoles[name] : fill === themedChartDefaults.fill ? "wash" : undefined;
    // A literal Visuals fill is already a validated hex colour.
    const background = surface ? { ...roles, wash, "primary-dark": primaryDark }[surface] : fill;
    const ink = surface ? inks[`on-${surface}`]! : inkOn(background);
    if (contrastRatioAA(ink, background)?.passes) {
      inks["on-scale-fill"] = surface ? `var(--lg-dyn-ink-on-${surface})` : ink;
    } else {
      const black = contrastRatioAA("#000000", background)?.ratio ?? 0;
      const white = contrastRatioAA("#FFFFFF", background)?.ratio ?? 0;
      inks["on-scale-fill"] = black >= white ? "#000000" : "#FFFFFF";
    }
    // themeColor("text") uses currentColor. Keep the text-coloured fill when
    // the pill gets its own contrasting foreground.
    if (name === "text") inks["scale-fill"] = "var(--lg-dyn-role-text_primary)";
  }

  const checkout: Record<string, string> = {};
  // Read the checkout group's validated choices, including its defaults.
  const checkoutRole = (field: string): FunnelColour | undefined => {
    const value = vars[`--lg-dyn-checkout-${field}`];
    if (value && /^#[a-f0-9]{6}$/i.test(value)) return `own_${value.slice(1)}`;
    return FUNNEL_TOKEN_ROLES.find(role => value === `var(--lg-dyn-role-${role})`);
  };
  const badge = checkoutRole("badge");
  const crossed = checkoutRole("crossed-colour");
  if (badge && crossed) {
    function onSurface(surface: FunnelColour): string {
      const ink = ownColourInk(surface);
      if (ink) return ink;
      const fill = resolveFunnelColour(roles, surface);
      if (contrastRatioAA(inks[`on-${surface}`]!, fill)?.passes) return `var(--lg-dyn-ink-on-${surface})`;
      // A1 Dark's best palette ink on its green accent reaches only 4.15:1.
      if (contrastRatioAA(inks.backdrop!, fill)?.passes) return "var(--lg-dyn-ink-backdrop)";
      return contrastRatioAA("#000", fill)?.passes ? "#000" : "#fff";
    }
    function keepOrReplace(name: string, preferred: FunnelColour, surface: FunnelColour) {
      if (contrastRatioAA(resolveFunnelColour(roles, preferred), resolveFunnelColour(roles, surface))?.passes === false) {
        checkout[name] = onSurface(surface);
      }
    }
    for (const [state, surface] of [["card", "card_background"], ["filled", "button_secondary_bg"]] as const) {
      keepOrReplace(`${state}-muted`, "text_muted", surface);
      keepOrReplace(`${state}-price`, "success", surface);
      keepOrReplace(`${state}-crossed`, crossed, surface);
    }
    keepOrReplace("badge", "button_primary_text", badge);
    keepOrReplace("ribbon", "button_primary_text", "accent");
    // The summary, guarantee and skip link can sit directly on the page or in a CardPanel.
    for (const [name, role] of [["discount", "error"], ["secondary", "text_muted"]] as const) {
      const surfaces = [page, roles.card_background];
      if (surfaces.some(surface => contrastRatioAA(roles[role], surface)?.passes === false)) {
        checkout[name] = inkOn(...surfaces);
      }
    }
  }
  return { inks, checkout };
}

// The theme's 14 colour roles as the --lg-dyn-role-* variables dynamic parts
// paint with. The visitor page writes this block inside dynThemeCss; the
// Studio canvas and preview write the same block so they draw the same colours.
export function dynRoleVarsCss(roles: EffectiveTokens["roles"]): string {
  return cssVarBlock(FUNNEL_TOKEN_ROLES, roles, "--lg-dyn-role-");
}

function logoInkCss(roles: EffectiveTokens["roles"], pageInk: string, frame?: EffectiveFrameConfig, flow?: L12PublicSettings): string {
  const { header, breakpoints } = getFunnelDesign();
  const page = roles.page_background;
  function ink(fill?: string) {
    if (!fill || contrastRatioAA(header.logoColor, fill)?.passes !== false) return header.logoColor;
    if (fill === page && contrastRatioAA(pageInk, fill)?.passes) return "var(--lg-dyn-ink-on-page_background)";
    return contrastRatioAA("#000", fill)?.passes ? "#000" : "#fff";
  }
  const rule = (colour: string, screen = "") =>
    `.lg-frame-slot--bare ${screen}.lg-question-card > .lg-image-block-logo > .lg-logo{color:${colour}!important}`;
  const bg = frame?.background;
  const fill = !bg ? page : bg.image_media_id || bg.style === "brand_gradient" ? undefined
    : resolveFunnelColour(roles, bg.style === "brand" ? "brand_primary" : pageColour(bg.role));
  const base = ink(fill);
  let css = base === header.logoColor ? "" : rule(base);
  // Match dynFrameCss. A screen replaces the frame layer (even on phones),
  // but the fixed-width desktop column paints over that layer.
  const flat = bg?.style === "flat" && bg.image_media_id === null;
  if (flat && !isPhoneColour(bg.role) && !isFramePixelCount(frame?.mobile.side_margin_px, 1) && base !== ink(page)) {
    css += `@media (max-width: ${breakpoints.mobileMax}){${rule(ink(page))}}`;
  }
  for (const screen of flow?.screens ?? []) {
    if (!/^[A-Za-z0-9_-]+$/.test(screen.section)) continue;
    const colour = screen.background === "role" && screen.background_role ? ink(resolveFunnelColour(roles, screen.background_role))
      : screen.background === "image" && screen.background_url ? header.logoColor : undefined;
    if (colour) css += rule(colour, `:where([data-lg-section-id="${screen.section}"]) `);
  }
  if (flat && frame && hasQuestionCardChoice(frame) && isFramePixelCount(frame.section_slot.max_width_px, 1)) {
    css += `@media (min-width: ${breakpoints.desktopMin}){${rule(ink(page))}}`;
  }
  return css;
}

export function dynThemeCss(
  record: ThemeRecord | null = null, resolvedRoles?: EffectiveTokens["roles"], funnelDyn?: ThemeDyn, funnelLooks?: Looks,
  frame?: EffectiveFrameConfig, flow?: unknown,
): string {
  // C-34: `record` stays the saved theme (its presence picks the ink block and roles); `styles` adds the funnel's own.
  const styles = dynView(record, funnelDyn, funnelLooks);
  const vars = dynThemeCssVars(styles);
  const groups = dynThemeGroups();
  if (groups.length === 0 && record === null) return "";
  const roles = resolvedRoles ?? resolveTokens(getFunnelDesign(), null, null, record).roles;
  let inkBlock = "";
  const darkPage = isDarkPage(roles.page_background);
  if (record !== null || darkPage) {
    const setChartDefault = (token: keyof typeof themedChartDefaults) => {
      const key = `--lg-dyn-visuals-${token}`;
      if (Object.hasOwn(vars, key) && !Object.hasOwn(styles?.dyn?.visuals ?? {}, token)) {
        vars[key] = themedChartDefaults[token];
      }
    };
    setChartDefault("fill");
    const { inks, checkout } = themeInks(roles, vars);
    inkBlock = cssVarBlock(Object.keys(inks), inks, "--lg-dyn-ink-") +
      cssVarBlock(Object.keys(checkout), checkout, "--lg-dyn-ink-checkout-", '[data-lg-dyn="Checkout"]');
    if (darkPage) inkBlock += logoInkCss(roles, inks["on-page_background"]!, frame, flow as L12PublicSettings | undefined);
    if ((contrastRatioAA(roles.border, roles.page_background)?.ratio ?? 0) >= 3) setChartDefault("track");
    if ([roles.page_background, roles.card_background, inks.wash!].some(
      background => (contrastRatioAA(roles.brand_primary, background)?.ratio ?? 0) < 3,
    )) setChartDefault("line");
  }
  const declarations = cssVarBlock(Object.keys(vars).filter(name => name !== shapeRadius && name !== shapeBorder).sort(), vars);
  const rules = groups.map(group => group.css?.(groupValue(group, styles)) ?? "").join("");
  return declarations + (rules.includes("/*") ? "" : rules) + dynRoleVarsCss(roles) + inkBlock +
    partShapeCss(vars, styles) + pageLinkCss(styles);
}

// A button does not inherit the page font. Every answer button takes the
// theme font; the zero-specificity root lets any authored font still win.
const answerFontCss = ":where(#lg-funnel-root) button[data-lg-choice]{font-family:inherit}";

// The chrome widens a columns or grid part to the page on a wide screen. In a
// card slot that puts the part past the card's edges, so it stays in the card.
const cardSlotLayoutCss =
  "#lg-funnel-root .lg-frame-slot--card .lg-question-card :is(.lg-columns,.lg-grid-container){width:auto;margin-inline:0}";

// W3: a column never grows past its share of the Columns part. A grid track's
// automatic minimum is its widest unbreakable content (two store cards in a
// card measured 34 px past the card on desktop; a list beside a picture ran
// off a phone screen), so each column may shrink to its track instead.
const columnsFitCss = "#lg-funnel-root .lg-columns>*{min-width:0}";

// W3: Card Background None ("transparent", presets.ts renderCardPanel) draws no
// card, so the base sheet's 1px hairline goes too. Outline only also paints a
// transparent fill but carries its border inline, which outranks this rule.
// Kept off renderCardPanel so the classic Card bytes stay as pinned.
const cardNoneCss = '#lg-funnel-root .lg-card-panel[style*="background:transparent;"]{border:none}';

// Served after the theme sheet on a dynamic page only. The theme sheet keeps
// the bytes pinned for the classic live funnels' themes.
export const DYN_ANSWER_PAGE_CSS = cardSlotLayoutCss + columnsFitCss + cardNoneCss + answerFontCss + layoutFitCss;

// On a phone a tap leaves :hover on the spot touched, so the answer under the
// finger on the next screen looked picked (W2-D). A dyn page keeps the answer
// hover looks for devices that really hover; the classic chrome is unchanged.
export function touchSafeAnswerHover(chromeCss: string, scope: string): string {
  const escaped = scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return chromeCss.replace(new RegExp(`${escaped} \\.(?:lg-btn\\.lg-btn-answer|lg-card):hover\\{[^{}]*\\}`, "g"),
    rule => `@media (hover:hover){${rule}}`);
}
