import { LEADGEN_PERSONAS } from "../../../../ai/generators/image";
import { DEFAULT_FRAME_TEMPLATE_ID, FRAME_TEMPLATES } from "../../../../public/leadgen/designs/frames";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { REDIRECT_LOOK_DEFAULTS } from "../../../../public/leadgen/redirect/look";
import {
  FUNNEL_TOKEN_ROLES, THEME_HEADLINE_PX_OPTIONS, THEME_HEADLINE_WEIGHTS, THEME_HEADLINE_WEIGHT_LABELS,
  THEME_FONT_STACKS, THEME_RECORD_EXTRA_ROLE_KEYS, THEME_RECORD_ROLE_KEYS,
  type ThemeButtonDefaults, type ThemeCardDefaults,
} from "../../../../public/leadgen/designs/theme";
import { ALL_KEYS } from "../../../../public/leadgen/dynamic/keys";
import { VISUAL_PALETTE } from "../../../../public/leadgen/dynamic/l6/theme-visuals";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { mediaFieldMarkup } from "../../quotes-tabs/shared";
import { redirectPreviewBoot, REDIRECT_PREVIEW_ISLAND_JS } from "../../quotes-tabs/redirect-preview";
import { FRAME_HEADER_CONTROLS_SCRIPT, FUNNEL_LOGO_PICK_SCRIPT, REMOVE_QUESTION_CARD } from "../../quotes-tabs/templates";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, inspectorClientScript } from "../engine";
import { renderControl } from "../render";
import type { Binding, CatalogueControl, ScalarBinding, SpecFile } from "../types";

type FunnelDefaultPath = `button_defaults.${keyof ThemeButtonDefaults}` | `card_defaults.${keyof ThemeCardDefaults}`;

// Paths are relative to the part and this funnel's inline theme_json, respectively.
export const FUNNEL_DEFAULT_TARGETS: Readonly<Record<string, readonly {
  from: string; path: FunnelDefaultPath; clears: readonly string[]; existing: string;
}[]>> = {
  "part-button": [
    { from: "props.dyn.button_look.look", path: "button_defaults.fill",
      clears: ["props.dyn.button_look.look"], existing: "api/src/public/leadgen/designs/theme.ts:714" },
    { from: "design_overrides.buttonBackground", path: "button_defaults.background_role",
      clears: ["design_overrides.buttonBackground"], existing: "api/src/public/leadgen/designs/theme.ts:707" },
    { from: "design_overrides.buttonText", path: "button_defaults.text_role",
      clears: ["design_overrides.buttonText"], existing: "api/src/public/leadgen/designs/theme.ts:708" },
  ],
  "part-card": [
    // The tint/solid options require their colour. The older background preset also paints the card.
    { from: "props.dyn.card_colour.colour", path: "card_defaults.background_role",
      clears: ["props.dyn.card_colour", "props.background"], existing: "api/src/public/leadgen/designs/theme.ts:730" },
    { from: "props.radius", path: "card_defaults.radius",
      clears: ["props.radius"], existing: "api/src/public/leadgen/designs/theme.ts:732" },
    { from: "props.shadow", path: "card_defaults.shadow",
      clears: ["props.shadow"], existing: "api/src/public/leadgen/designs/theme.ts:733" },
  ],
};

const entries = [
  "theme-colours",
  "theme-fonts",
  "theme-header",
  "theme-progress",
  "theme-frame",
  "theme-templates",
  "theme-popups",
  "theme-charts",
  "theme-library",
  "part-defaults",
] as const;

const colourControls = [
  "theme-colours/main/page",
  "theme-colours/main/cards-and-pop-ups",
  "theme-colours/main/text",
  "theme-colours/main/muted-text",
  "theme-colours/main/brand-and-buttons",
  "theme-colours/main/success",
  "theme-colours/main/more-colours-8/accent",
  "theme-colours/main/more-colours-8/error",
  "theme-colours/main/more-colours-8/brand-secondary",
  "theme-colours/main/more-colours-8/soft-fill",
  "theme-colours/main/more-colours-8/border",
  "theme-colours/main/more-colours-8/button",
  "theme-colours/main/more-colours-8/button-text",
  "theme-colours/main/more-colours-8/secondary-button",
  "theme-colours/main/brand-and-buttons-2",
  "theme-colours/links/colours-that-follow-another-colour",
  "theme-colours/links/make-a-colour-follow-another",
  "theme-colours/links/btns-3",
  "theme-colours/links/exact-codes/all-14-colours",
  "theme-colours/links/exact-codes/btns-2",
] as const;

const fontControls = [
  "theme-fonts/fonts/heading-font",
  "theme-fonts/fonts/all-heading-fonts",
  "theme-fonts/fonts/body-font",
] as const;

function themeKey(keyId: string, owner: "theme" | "frame" | "quote-area:progress" = "theme") {
  const key = ALL_KEYS.find(def => def.id === keyId);
  if (key?.record !== owner) throw new Error(`Missing ${owner} key ${keyId}`);
  return key;
}

function themeChoice(keyId: string, valueMap: NonNullable<ScalarBinding["valueMap"]>): ScalarBinding {
  const key = themeKey(keyId);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, valueMap };
}

const ownFont = themeKey("K8a-01");
const ownFontControl = "theme-fonts/fonts/your-own-font";

const header = "theme-header/header/";
const extras = "theme-header/extras/";
const style = "theme-progress/style/";
const look = "theme-progress/look/";
const logoFile = header + "logo-file-cms-media-library";
const markerImage = style + "marker-image";
const screenCounter = header + "screen-counter-today-s-progress-counter-shown-in-the-header";
const counterSide = header + "counter-side";
const tagline = extras + "tagline-under-the-logo";
const taglineSource = extras + "tagline-text";
const ownTagline = extras + "own-tagline";
const hideUnmapped = style + "hide-on-screens-that-are-in-no-step";
const countCurrent = style + "count-the-current-screen-as-done";
const track = look + "track-same-colour-as-chart-colours-track";

function choices(options: Record<string, string>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(options).map(([option, stored]) => ({ option, stored }));
}

function frameField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "frame", key: "existing:" + path, path, ...options };
}

function keyedField(id: string, owner: "frame" | "quote-area:progress", options: Partial<ScalarBinding> = {}): ScalarBinding {
  const key = themeKey(id, owner);
  return { kind: "scalar", owner, key: key.id, path: key.path, ...options };
}

const sizes = choices({ Small: "s", Medium: "m", Large: "l" });
const alignment = choices({ Left: "left", Centre: "center", Right: "right" });
const phonePositions = choices({ "Top of page": "top", "Under the header": "under_header" });
const counterPlace = themeKey("K8a-05", "quote-area:progress");
const counterFormat = themeKey("K8a-19", "quote-area:progress");
const counterSideKey = themeKey("K8a-06", "quote-area:progress");
const taglineSourceKey = themeKey("K8a-08", "frame");

const background = "theme-frame/background/";
const contentArea = background + "content-area/";
const backButton = background + "back-button/";
const disclosure = "theme-frame/disclosure/";
const logos = "theme-frame/logos/";
const images = logos + "images/";
const trust = logos + "trust-strip-and-benefit-bar/";
const footer = "theme-frame/footer/";
const linksBlock = footer + "selected-block-link-row/";
const listBlock = footer + "selected-block-list/";
const logoBlock = footer + "selected-block-logo/";
const textBlock = footer + "selected-block-text-company-details-disclosure-address-headi/";
const buttons = "theme-frame/buttons/";
const freeText = buttons + "free-text/";
const redirect = "theme-frame/redirect/";
const redirectActions = redirect + "btns-19";
const redirectColours = redirect + "colours";
const colourAreas = {
  Background: "background_role", Border: "border_role", "Badge text": "badge_role",
  "Badge fill": "badge_bg_role", Headline: "headline_role", Text: "text_role",
};

const alignOptions = { Left: "left", Centre: "center", Right: "right" };
const targeting = { "Every screen": "all", "First screen only": "first", "A range of screens": "range", "Chosen screens": "list" };
const listStyles = { Bulleted: "unordered", Numbered: "ordered", Checklist: "check" };
const typeSizes = { Small: "s", Medium: "m", Large: "l", "Extra large": "xl" };
const backPositions = {
  "Under the header, left": "under_header_left", "Inside the card": "in_card", "Below the card": "below_card",
  "In the footer": "footer", "Beside the progress": "beside_progress",
};

// Each detail is a catalogue row editing the selected row of the existing frame widget.
// The widget retains the original array, including any fields the catalogue doesn't draw.
interface FrameDetail {
  selector: string;
  choices?: Record<string, string>;
  nested?: boolean;
  block?: boolean;
}
interface FrameList {
  path: string;
  details: Record<string, FrameDetail>;
}
const frameLists: Record<string, FrameList> = {
  [disclosure + "more-disclosure-entries"]: { path: "disclosure.entries", details: {
    [disclosure + "entry-text-selected-row"]: { selector: "[data-disc-text]" },
  } },
  [logos + "logos-drag-to-reorder"]: { path: "brand_logos.items", details: {
    [logos + "show-the-brand-logos-strip"]: { selector: '[data-frame-key="brand_logos.enabled"]' },
    [logos + "layout"]: { selector: '[data-frame-key="brand_logos.layout"]', choices: { Row: "row", Grid: "grid" } },
    [logos + "where"]: { selector: '[data-frame-key="brand_logos.slot"]', choices: {
      "Above the header": "above_header", "Above the section": "above_section",
      "Below the section": "below_section", "Below the footer": "below_footer",
    } },
    [logos + "alignment"]: { selector: '[data-frame-key="brand_logos.align"]', choices: alignOptions },
    [logos + "show-on"]: { selector: "[data-pt-mode]", choices: targeting },
  } },
  [images + "images-around-the-page"]: { path: "images", details: {
    [images + "alignment"]: { selector: "[data-img-item-align]", choices: alignOptions },
    [images + "hover-caption"]: { selector: "[data-img-item-tooltip]" },
    [images + "show-on"]: { selector: "[data-pt-mode]", choices: targeting },
  } },
  [footer + "footer-blocks-drag-to-reorder"]: { path: "footer.blocks", details: {
    [linksBlock + "links-from"]: { selector: "[data-footer-block-linksource]", choices: {
      "Site settings (legal links)": "site", "Typed by hand": "manual", "Picked pages": "picked",
    } },
    [linksBlock + "typed-links"]: { selector: "[data-footer-block-link-add]", nested: true },
    [linksBlock + "picked-pages"]: { selector: "[data-footer-pick-add]", nested: true },
    [textBlock + "text-bold-italic-link"]: { selector: "[data-footer-block-text]" },
    [textBlock + "heading-level"]: { selector: "[data-footer-block-level]" },
    [listBlock + "list-style"]: { selector: "[data-footer-block-liststyle]", choices: listStyles },
    [listBlock + "list-items-when-block-type-is-list"]: { selector: "[data-footer-block-items]" },
    [listBlock + "list-items"]: { selector: "[data-footer-block-items]" },
    [logoBlock + "logo-from"]: { selector: "[data-footer-block-logosource]", choices: {
      "Site logo": "site", "Uploaded or typed": "manual",
    } },
    [logoBlock + "logo-image"]: { selector: '[data-list-field="logo_media_id"]' },
    [logoBlock + "image-address"]: { selector: "[data-footer-block-logourl]" },
    [logoBlock + "alt-text"]: { selector: "[data-footer-block-logoalt]" },
    [footer + "social-links-for-this-funnel-when-different-links"]: { selector: "[data-footer-social-add]", nested: true },
  } },
  [buttons + "call-or-link-buttons"]: { path: "cta_slots", details: {
    [buttons + "show-this-button-when"]: { selector: "[data-cta-cond-add]", nested: true },
  } },
  [freeText + "free-text-blocks"]: { path: "free_text", details: {
    [freeText + "alignment"]: { selector: "[data-ft-align]", choices: alignOptions },
    [freeText + "text-size"]: { selector: "[data-ft-typo-size]", choices: { Theme: "", ...typeSizes } },
    [freeText + "text-colour"]: { selector: "[data-ft-typo-color]" },
    [freeText + "block-type"]: { selector: "[data-ft-block-type]", block: true, choices: {
      Paragraph: "paragraph", Heading: "heading", List: "list",
    } },
    [freeText + "heading-level"]: { selector: "[data-ft-block-level]", block: true },
    [freeText + "list-style"]: { selector: "[data-ft-block-liststyle]", block: true, choices: listStyles },
    [freeText + "text-bold-italic-link"]: { selector: "[data-ft-block-text]", block: true },
  } },
};

function frameWidget(id: string, owns: string[], details: string[] = []): Binding {
  return { kind: "widget", widget: "frame", owner: "frame", covers: [id, ...details], owns };
}
const frameListBindings = Object.fromEntries(Object.entries(frameLists).map(([id, { path, details }]) => {
  const covers = Object.keys(details);
  if (path === "images") covers.push(images + "create-a-portrait-with-ai", images + "btns-6");
  // validateBrandLogos requires enabled, layout and items together on the first edit.
  return [id, frameWidget(id, [path === "brand_logos.items" ? "brand_logos" : path], covers)];
}));

const toggleField = (path: string) => frameField(path, { absentOption: "Frame default" });
const roleField = (path: string, absentOption: string) => frameField(path, { colour: "theme-role", absentOption });
const bgImage = background + "background-image";
const backWhere = backButton + "where";
const footerFont = footer + "font";
const footerHide = footer + "hide-the-footer-on-phones";
const cardControl = contentArea + "card-around-the-questions";

const pageFrameBindings: Record<string, Binding> = {
  ...frameListBindings,
  [background + "colour"]: roleField("background.role", "Theme: Page"),
  [background + "style"]: frameField("background.style", { valueMap: choices({ Flat: "flat", Brand: "brand", "Brand gradient": "brand_gradient" }) }),
  [bgImage]: frameWidget(bgImage, ["background.image_media_id"]),
  [contentArea + "width-on-desktop"]: keyedField("K8a-10", "frame", { number: { min: 1, step: 1 } }),
  [contentArea + "side-margin-on-phones"]: keyedField("K8a-11", "frame", { number: { min: 0, step: 1 } }),
  [contentArea + "alignment"]: { kind: "readonly", owner: "frame", source: "computed", path: "section_slot.align", describe: "Page frame content alignment" },
  [cardControl]: frameField("section_slot.card", { valueMap: choices({ None: "bare", Card: "card" }) }),
  [contentArea + "padding"]: keyedField("K8a-12", "frame", { valueMap: [...choices({ None: "none" }), ...sizes] }),
  [backButton + "look"]: frameField("back.style", { valueMap: choices({
    Hidden: "hidden", "Text only": "text", "Arrow + text": "icon_text", Button: "button", "Round icon": "round_icon",
  }) }),
  [backWhere]: frameWidget(backWhere, ["back.position"]),
  [backButton + "label"]: frameField("back.label"),
  [backButton + "on-the-first-screen-go-back-to-the-previous-page"]: toggleField("back.history_fallback"),
  [disclosure + "show-the-disclosure"]: toggleField("disclosure.enabled"),
  [disclosure + "where-it-goes"]: frameField("disclosure.location", { valueMap: choices({
    "Bar above the header": "top_bar", "In the header": "header", "In the footer (plain text)": "footer", "Centred pop-up": "modal",
  }) }),
  [disclosure + "link-label"]: frameField("disclosure.link_label"),
  [disclosure + "disclosure-text"]: frameField("disclosure.text"),
  [trust + "trust-strip-logos-from-site-settings-or-this-funnel"]: toggleField("trust_strip.enabled"),
  [trust + "trust-strip-logos-from"]: frameField("trust_strip.source", { valueMap: choices({
    "Site settings (trust logos)": "site_logo_set", "This funnel’s brand logos (above)": "manual",
  }) }),
  [trust + "benefit-bar-icons-with-short-benefits"]: toggleField("benefit_bar.enabled"),
  [footer + "show-the-footer"]: toggleField("footer.enabled"),
  [footer + "background"]: roleField("footer.palette_scope.background", "Theme: Soft fill"),
  [footer + "text"]: roleField("footer.palette_scope.text", "Theme: Text"),
  [footer + "links"]: roleField("footer.palette_scope.link", "Theme: Muted text"),
  [footerFont]: frameWidget(footerFont, ["footer.typography_scope.font_family"]),
  [footer + "text-size"]: frameField("footer.typography_scope.size", { valueMap: choices(typeSizes) }),
  [footer + "underline-links"]: toggleField("footer.link_underline"),
  [footer + "between-links"]: frameField("footer.link_separator"),
  [footer + "space-between-blocks"]: frameField("footer.block_gap", { valueMap: choices({ XS: "xs", S: "s", M: "m", L: "l", XL: "xl" }) }),
  [footerHide]: frameWidget(footerHide, ["footer.hide_on_mobile", "mobile.hide_footer"]),
  [redirect + "show-the-badge"]: toggleField("redirect.badge_on"),
  [redirect + "badge"]: frameField("redirect.badge_text"),
  [redirect + "headline"]: frameField("redirect.headline"),
  [redirect + "show-the-message"]: toggleField("redirect.message_on"),
  [redirect + "message"]: frameField("redirect.message"),
  [redirect + "countdown-line-must-contain-n"]: frameField("redirect.countdown_line"),
  [redirect + "stay-here-label"]: frameField("redirect.stay_label"),
  [redirectColours]: frameWidget(redirectColours, Object.values(colourAreas).map(key => "redirect." + key)),
  [redirect + "corners"]: frameField("redirect.corners", { absentOption: "Funnel default", valueMap: choices({
    "Funnel default": "theme", Square: "square", Rounded: "rounded",
  }) }),
  [redirect + "headline-size"]: frameField("redirect.headline_size", { valueMap: sizes }),
  [redirect + "shadow"]: toggleField("redirect.shadow"),
  [redirect + "animation"]: frameField("redirect.animation", { valueMap: choices({
    "Countdown ring": "ring", "Progress bar": "bar", "Logo on a bar": "logo_bar", Spinner: "spinner", Dots: "dots",
  }) }),
  [redirect + "animation-colour"]: roleField("redirect.animation_role", "Theme: Brand"),
  [redirect + "animation-track"]: roleField("redirect.track_role", "Theme: Border"),
  [redirect + "animation-size"]: frameField("redirect.animation_size", { valueMap: sizes }),
  [redirect + "show-the-seconds"]: toggleField("redirect.show_seconds"),
  [redirect + "animation-only-version/headline"]: frameField("redirect.only_headline"),
  [redirect + "animation-only-version/message"]: frameField("redirect.only_message"),
  [redirect + "animation-only-version/link-text"]: frameField("redirect.only_link"),
  // All three buttons are one catalogue row. Only Reset contributes an ordered binder edit.
  [redirectActions]: frameWidget(redirectActions, ["redirect"]),
};

// These screen-local uses of the inspector's dyn-group widget collect coupled
// fields on one owner. The standalone page installs their populate/collect code.
const headerProgressBindings: Record<string, Binding> = {
  [header + "show-the-header"]: frameField("header.enabled", { absentOption: "Frame default" }),
  [logoFile]: {
    kind: "widget", widget: "media", owner: "frame", config: { path: "header.logo_media_id" },
    covers: [logoFile], owns: ["header.logo_media_id", "header.logo_source"],
  },
  [header + "logo-size"]: frameField("header.logo_size", { valueMap: sizes }),
  [header + "logo-size-on-phones"]: frameField("mobile.logo_size", { absentOption: "Same", valueMap: sizes }),
  [header + "alignment"]: frameField("header.logo_align", { valueMap: alignment }),
  [header + "brand-name-from-site-settings-override-here"]: keyedField("K8a-04", "frame"),
  [screenCounter]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_counter" }, owner: "quote-area:progress",
    covers: [screenCounter, counterSide], owns: [counterPlace.path, counterFormat.path, counterSideKey.path, "counter.hide_on"],
  },
  [header + "header-stays-on-top-while-scrolling"]: frameField("header.sticky", { absentOption: "Frame default" }),
  [header + "header-background"]: keyedField("K8a-07", "frame", { colour: "theme-role", absentOption: "Theme: Page" }),
  [tagline]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_tagline" }, owner: "frame",
    covers: [tagline, taglineSource, ownTagline], owns: ["header.tagline", taglineSourceKey.path],
  },
  [extras + "secure-badge"]: frameField("header.secure_badge.enabled", { absentOption: "Frame default" }),
  [extras + "badge-text"]: frameField("header.secure_badge.text"),
  // frames.ts:72–77 accepts the built-in styles and the registered dyn_sections style.
  [style + "style"]: frameField("progress.style", { valueMap: choices({
    Off: "hidden", "Thin bar": "bar", "Named steps": "dyn_sections", Numbered: "numbered",
    Dots: "dots", Percent: "percent", "Icon on track": "icon_on_track",
  }) }),
  [style + "marker-icon-on-track"]: frameField("progress.icon", { valueMap: choices({
    Dot: "dot", Car: "car", Shield: "shield", Check: "check", Star: "star", "Site logo": "site_logo", "My image": "custom",
  }) }),
  [markerImage]: {
    kind: "widget", widget: "media", owner: "frame", config: { path: "progress.icon_media_id" },
    covers: [markerImage], owns: ["progress.icon_media_id"],
  },
  [style + "fills-by"]: keyedField("K6a-43", "quote-area:progress", {
    absentOption: "Screens passed", valueMap: choices({ "Screens passed": "screens_passed", "Steps passed": "steps_passed" }),
  }),
  [hideUnmapped]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_progress_sections" }, owner: "quote-area:progress",
    covers: [hideUnmapped, countCurrent], owns: ["sections.hide_unmapped", "sections.count_current"],
  },
  [look + "colour"]: frameField("progress.color_role", { colour: "theme-role" }),
  [track]: { kind: "scalar", owner: "theme", key: "existing:dyn.visuals.track", path: "dyn.visuals.track", absentOption: "Theme: Border" },
  [look + "show-the-label-e-g-step-2-of-5"]: frameField("progress.show_label", { absentOption: "Frame default" }),
  [look + "alignment"]: frameField("progress.align", { valueMap: alignment }),
  [look + "position"]: frameField("progress.position", { valueMap: [
    ...phonePositions, ...choices({ "Above the question": "above_unit", "Inside the card": "in_card" }),
  ] }),
  [look + "position-on-phones"]: frameField("mobile.progress_position", { absentOption: "Same", valueMap: phonePositions }),
  [look + "thickness"]: frameField("progress.thickness", { valueMap: choices({ Thin: "s", Medium: "m", Thick: "l" }) }),
  [look + "width"]: frameField("progress.width", { valueMap: choices({ "Content width": "content", "Full width": "full" }) }),
  [look + "stays-on-top-while-scrolling"]: frameField("progress.sticky", { absentOption: "Frame default" }),
};

// These three controls have the same markup for either owner, but different storage.
function themeFormatBindings(owner: "theme" | "funnel-theme"): Record<string, Binding> {
  const inline = owner === "funnel-theme";
  const config = { record: inline ? "inline" : "theme-record" };
  return {
    [colourControls[0]]: {
      kind: "widget", widget: "colour", owner, config, covers: colourControls,
      owns: inline ? FUNNEL_TOKEN_ROLES.map(role => `palette.${role}`) : [
        ...THEME_RECORD_ROLE_KEYS.map(key => `roles.${key}`),
        ...THEME_RECORD_EXTRA_ROLE_KEYS.map(key => `extra_roles.${key}`),
      ],
    },
    [fontControls[0]]: {
      kind: "widget", widget: "font", owner, config, covers: fontControls,
      owns: inline ? ["typography.display", "typography.body"] : ["typography.headline_font", "typography.body_font"],
    },
    "theme-fonts/sizes/heading-size": {
      kind: "scalar", owner, key: "existing:typography.display_size", path: "typography.display_size",
      valueMap: [
        { option: "Base", stored: "m" }, { option: "Large", stored: "l" },
        { option: "Extra large", stored: "xl" }, { option: "Huge", stored: "xxl" },
      ],
    },
  };
}

// Standalone theme screens choose their record once, before the inspector mounts its widgets.
// Configure only this page's bootstrap. The Worker-wide spec stays on the saved-theme format.
export function themeScreenClientScript(owner: "theme" | "funnel-theme"): string {
  const inlineBindings = owner === "funnel-theme" ? `
    Object.assign(data.bindings, ${jsonForScriptTag(themeFormatBindings(owner))});
    updated = true;` : "";
  // Use the existing frame widget with just its media field on this page. Rendering
  // its full Templates form into a single row would also mount unrelated quote editors.
  const mediaFields = {
    [logoFile]: '<input type="hidden" data-frame-key="header.logo_source">' +
      mediaFieldMarkup("data-frame-key", "header.logo_media_id", "Logo file (CMS Media library)"),
    [markerImage]: mediaFieldMarkup("data-frame-key", "progress.icon_media_id", "Marker image"),
  };
  // The catalogue draws a select without enumerated options. Use the same closed
  // list as the Theme manager's headlineTypeSelectRow (ui-theme-manager.ts:1201).
  return `(function () {
    var boot = document.getElementById('lg-inspector-bootstrap');
    if (boot) {
      var data = JSON.parse(boot.textContent);
      var updated = false;
      ${inlineBindings}
      var mediaFields = ${jsonForScriptTag(mediaFields)};
      Object.keys(mediaFields).forEach(function (id) {
        var slot = document.querySelector('[data-insp-control="' + id + '"] [data-insp-widget-slot]');
        if (!slot) return;
        data.bindings[id].widget = 'frame';
        slot.setAttribute('data-insp-widget-slot', 'frame');
        slot.innerHTML = mediaFields[id] + '<dl data-frame-stored-details hidden></dl>';
        updated = true;
      });
      if (updated) boot.textContent = JSON.stringify(data);
    }
    var select = document.querySelector('[data-insp-control="theme-fonts/sizes/heading-size-exact"] select');
    if (!select) return;
    select.setAttribute('data-insp-fixed-options', '');
    ${jsonForScriptTag(THEME_HEADLINE_PX_OPTIONS)}.forEach(function (px) {
      var option = document.createElement('option');
      option.value = String(px);
      option.textContent = px + ' px';
      select.appendChild(option);
    });
  }());\n${inspectorClientScript()}\n${pageFrameClientScript()}\n${headerProgressClientScript()}\n${fontUploadScript}`;
}

function pageFrameClientScript(): string {
  const entry = CATALOGUE.find(item => item.id === "theme-frame")!;
  function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
  }
  const controls = flatten(entry.controls);
  const optionRow = (id: string) => renderControl(controls.find(control => control.id === id)!, undefined, id);
  const frameDefaults = Object.fromEntries(Object.entries(FRAME_TEMPLATES).map(([id, template]) => [id, template.defaults]));
  const personas = Object.fromEntries(Object.entries(LEADGEN_PERSONAS).map(([key, persona]) => [persona.label, key]));
  const { color, page, headline, primaryButton, radius, shadow } = getFunnelDesign();
  return `(function () {
    var panel = document.querySelector('[data-insp-entry="theme-frame"]');
    var inspector = window.__LG_INSPECTOR__;
    if (!panel || !inspector) return;
    var bindings = JSON.parse(document.getElementById('lg-inspector-bootstrap').textContent).bindings;
    var lists = ${jsonForScriptTag(frameLists)};
    var defaults = ${jsonForScriptTag(frameDefaults)};
    var rdDefaults = ${jsonForScriptTag(REDIRECT_LOOK_DEFAULTS)};
    var refreshLists = [];
    var tableStyle = document.createElement('style');
    tableStyle.textContent = '[data-frame-list-editor] [data-frame-detail-source]{display:none}' +
      '[data-frame-select-row][aria-pressed="true"],[data-frame-select-block][aria-pressed="true"]{font-weight:bold}';
    panel.appendChild(tableStyle);
    function field(id) { return panel.querySelector('[data-insp-control="' + id + '"]'); }
    function slot(id) { return field(id).querySelector('[data-insp-widget-slot]'); }
    function each(root, selector, fn) { Array.prototype.forEach.call(root.querySelectorAll(selector), fn); }
    function el(tag, label) {
      var node = document.createElement(tag);
      if (label !== undefined) node.textContent = label;
      return node;
    }
    function read(record, path) { return path.split('.').reduce(function (v, k) { return v == null ? undefined : v[k]; }, record); }
    function nativeChange(input, value) {
      if (input.getAttribute('type') === 'checkbox') input.checked = value;
      else input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // Mount only this row's portion of the registered frame widget. Its own row builders,
    // scratch collector, media picker and sparse-array edit handling still operate on that DOM.
    function keep(id, nodes, showStored) {
      var root = slot(id);
      root.textContent = '';
      nodes.forEach(function (node) { root.appendChild(node); });
      var values = el('dl');
      values.setAttribute('data-frame-stored-details', '');
      if (showStored) {
        var more = el('details');
        more.appendChild(el('summary', 'Stored frame settings'));
        more.appendChild(values);
        root.appendChild(more);
      } else { values.hidden = true; root.appendChild(values); }
    }
    var imageId = ${jsonForScriptTag(bgImage)};
    var imageRef = slot(imageId).querySelector('[data-frame-key="background.image_media_id"]');
    var imageMedia = imageRef.closest('[data-media-field]');
    imageMedia.querySelector('[data-media-choose]').textContent = 'Choose from the library';
    keep(imageId, [imageMedia], true);
    // quotes-tabs/templates.ts:192 onFunnelLogoPicked: a confirmed CMS pick changes the thumbnail
    // and closes the chooser without an input event. Track the active field even in newly added rows.
    var picker = document.getElementById('lg-media-picker'), pickObserver;
    function endMediaPick() {
      if (pickObserver) { pickObserver.disconnect(); pickObserver = null; }
    }
    if (picker && typeof MutationObserver === 'function') {
      panel.addEventListener('click', function (event) {
        var choose = event.target.closest('[data-media-choose]');
        if (!choose) return;
        endMediaPick();
        var media = choose.closest('[data-media-field]'), input = media.querySelector('input');
        var owner = media.closest('[data-insp-control]'), before = input.value;
        pickObserver = new MutationObserver(function () {
          if (!picker.classList.contains('lg-hidden')) return;
          endMediaPick();
          if (input.framePicking && input.value && input.value !== before && input.closest('[data-insp-entry]') === panel) {
            inspector.onInput(owner.getAttribute('data-insp-control'));
          }
        });
        pickObserver.observe(media.querySelector('[data-media-thumb]'), { attributes: true, attributeFilter: ['src'] });
      });
      var closePicker = document.getElementById('lg-media-picker-close');
      if (closePicker) closePicker.addEventListener('click', endMediaPick);
      document.addEventListener('lg:target-funnel-frame', endMediaPick);
    }
    var phoneId = ${jsonForScriptTag(footerHide)};
    keep(phoneId, [slot(phoneId).querySelector('[data-footer-hide-mobile]').closest('label')]);
    var fontId = ${jsonForScriptTag(footerFont)};
    var fontPath = 'footer.typography_scope.font_family';
    var font = slot(fontId).querySelector('[data-frame-key="' + fontPath + '"]');
    keep(fontId, [font]);
    var inheritFont = el('option', 'Same as body');
    inheritFont.value = '';
    font.appendChild(inheritFont);
    // The validator accepts an absent font-family override or a named font.
    field(fontId).addEventListener('change', function () {
      if (font.value === '') {
        var edit = function () { return undefined; };
        edit.explicit = true;
        slot(fontId).frameState.edits[fontPath] = edit;
      }
    });
    function buttonsFor(html, selector) {
      var sample = el('div');
      sample.innerHTML = html;
      return sample.querySelector(selector);
    }
    function paintChoices(row, value, options, available) {
      var matched = false;
      each(row, '[data-insp-option]', function (button) {
        var label = button.getAttribute('data-insp-option');
        var supported = !options || Object.prototype.hasOwnProperty.call(options, label);
        var selected = supported && (options ? options[label] : label) === value;
        button.disabled = !available || !supported;
        button.setAttribute('aria-pressed', String(selected));
        matched = matched || selected;
      });
      var kept = row.querySelector('[data-frame-kept-option]');
      if (kept) kept.parentNode.removeChild(kept);
      if (available && value != null && value !== '' && !matched) {
        kept = el('button', 'Custom (kept)');
        kept.type = 'button'; kept.disabled = true;
        kept.setAttribute('data-frame-kept-option', '');
        kept.setAttribute('title', value);
        kept.setAttribute('aria-pressed', 'true');
        row.appendChild(kept);
      }
    }
    var whereId = ${jsonForScriptTag(backWhere)};
    var where = slot(whereId).querySelector('[data-frame-key="back.position"]');
    var whereChips = buttonsFor(${jsonForScriptTag(optionRow(backWhere))}, '[role="group"]');
    var positions = ${jsonForScriptTag(backPositions)};
    where.hidden = true;
    keep(whereId, [whereChips, where]);
    whereChips.addEventListener('click', function (event) {
      var button = event.target.closest('[data-insp-option]');
      if (!button || button.disabled) return;
      nativeChange(where, positions[button.getAttribute('data-insp-option')]);
      paintChoices(whereChips, where.value, positions, true);
    });
    [${jsonForScriptTag(contentArea + "width-on-desktop")}, ${jsonForScriptTag(contentArea + "side-margin-on-phones")}].forEach(function (id) {
      var input = field(id).querySelector('[data-insp-input]');
      input.min = String(bindings[id].number.min);
      input.step = '1';
    });
    var card = field(${jsonForScriptTag(cardControl)});
    card.addEventListener('click', function (event) {
      if (event.target.closest('[data-insp-option="None"]') && card.querySelector('[data-insp-option="Card"][aria-pressed="true"]')
          && !window.confirm(${jsonForScriptTag(REMOVE_QUESTION_CARD)})) {
        event.preventDefault(); event.stopPropagation();
      }
    });
    var colourId = ${jsonForScriptTag(redirectColours)};
    var areas = ${jsonForScriptTag(colourAreas)};
    var table = el('table');
    var heading = el('tr');
    heading.appendChild(el('th', 'Area')); heading.appendChild(el('th', 'Theme colour'));
    table.appendChild(heading);
    Object.keys(areas).forEach(function (label) {
      var row = el('tr'), cell = el('td');
      var select = slot(colourId).querySelector('[data-frame-key="redirect.' + areas[label] + '"]');
      select.setAttribute('aria-label', label);
      row.appendChild(el('th', label)); cell.appendChild(select); row.appendChild(cell); table.appendChild(row);
    });
    keep(colourId, [table]);
    var actionId = ${jsonForScriptTag(redirectActions)};
    var actionButtons = buttonsFor(${jsonForScriptTag(optionRow(redirectActions))}, '.lg-insp-buttons');
    var preview = el('iframe');
    preview.setAttribute('title', 'Redirect preview');
    preview.setAttribute('sandbox', '');
    preview.hidden = true;
    keep(actionId, [actionButtons, preview]);

    function effective() { var state = slot(imageId).frameState; return state && state.effective || {}; }
    function paintDefaults(reset) {
      var frame = effective();
      var base = defaults[frame.template] || defaults[${jsonForScriptTag(DEFAULT_FRAME_TEMPLATE_ID)}];
      each(panel, '[data-insp-control]', function (row) {
        var id = row.getAttribute('data-insp-control'), binding = bindings[id];
        if (!binding || binding.kind !== 'scalar' || row.hasAttribute('data-insp-unavailable')) return;
        var path = binding.path, rd = path.indexOf('redirect.') === 0;
        if (reset && !rd) return;
        var value = reset ? undefined : read(frame, path);
        if (value == null) value = rd ? rdDefaults[path.slice(9)] : read(base, path);
        if (value == null) return;
        if (binding.valueMap) {
          var match = binding.valueMap.find(function (item) { return item.stored === value; });
          var old = reset && row.querySelector('[data-insp-custom-kept]');
          if (old) old.parentNode.removeChild(old);
          if (match) each(row, '[data-insp-option]', function (button) {
            button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === match.option));
          });
        } else {
          var input = row.querySelector('[data-insp-input]');
          if (input.getAttribute('type') === 'checkbox') input.checked = value === true;
          else input.value = String(value);
        }
      });
    }
    ${REDIRECT_PREVIEW_ISLAND_JS}
    var RD = ${jsonForScriptTag(redirectPreviewBoot())};
    function redirectAction(caption) {
      if (caption === 'Reset to defaults') {
        var state = slot(actionId).frameState;
        if (!state) return;
        var clear = function () { return null; };
        clear.explicit = true;
        state.edits.redirect = clear;
        inspector.onInput(actionId);
        paintDefaults(true);
        var palette = slot(colourId).frameState;
        palette.edits = Object.create(null);
        Object.keys(areas).forEach(function (label) {
          var key = areas[label], path = 'redirect.' + key;
          palette.controls[path][0].value = rdDefaults[key];
          palette.initial[path] = rdDefaults[key];
        });
        preview.hidden = true;
        return;
      }
      var mode = caption === 'Preview banner' ? 'banner' : 'animation';
      var draft = {};
      // Read the drawn draft without collecting, touching or submitting a record.
      each(panel, '[data-insp-control]', function (row) {
        var binding = bindings[row.getAttribute('data-insp-control')];
        if (!binding || binding.kind !== 'scalar' || binding.path.indexOf('redirect.') !== 0) return;
        var key = binding.path.slice(9);
        if (binding.valueMap) {
          var button = row.querySelector('[data-insp-option][aria-pressed="true"]');
          var choice = button && binding.valueMap.find(function (v) { return v.option === button.getAttribute('data-insp-option'); });
          if (choice) draft[key] = choice.stored;
        } else {
          var input = row.querySelector('[data-insp-input]');
          draft[key] = input.getAttribute('type') === 'checkbox' ? input.checked : input.value;
        }
      });
      Object.keys(areas).forEach(function (label) {
        var key = areas[label]; draft[key] = slot(colourId).querySelector('[data-frame-key="redirect.' + key + '"]').value;
      });
      var blob = document.getElementById('lg-quote-data');
      var theme = blob && JSON.parse(blob.textContent).theme;
      var design = ${jsonForScriptTag({ color, page, headline, primaryButton, radius, shadow })};
      // quoteDataBlob embeds the frame handler's resolved role values under theme.effective_tokens.
      var roles = theme && theme.effective_tokens || {};
      RD.roles.forEach(function (role) {
        var path = RD.role_paths[role].split('.');
        if (roles[role]) design[path[0]][path[1]] = roles[role];
      });
      var fonts = ${jsonForScriptTag(THEME_FONT_STACKS)};
      var typography = theme && theme.theme && theme.theme.typography || {};
      if (fonts[typography.display]) design.headline.fontFamily = fonts[typography.display];
      if (fonts[typography.body]) design.page.fontFamily = fonts[typography.body];
      preview.srcdoc = '<style>' + RD.preview_css + '</style>' + rdPreviewHtml('', mode, draft, design);
      preview.hidden = false;
    }
    actionButtons.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (button && !button.disabled) redirectAction(button.textContent);
    });
    ${frameListClientScript(personas)}
    Object.keys(lists).forEach(wireList);
    inspector.on('populate', function () {
      endMediaPick();
      if (panel.hidden || !slot(imageId).frameState) return;
      paintDefaults(false);
      var align = read(effective(), 'section_slot.align') || 'center';
      var alignField = field(${jsonForScriptTag(contentArea + "alignment")});
      each(alignField, '[data-insp-option]', function (button) {
        button.setAttribute('aria-pressed', String(align === 'center' && button.textContent === 'Centre'));
      });
      alignField.querySelector('output').textContent = align === 'center' ? '' : align;
      var back = where.value || read(defaults[effective().template] || defaults[${jsonForScriptTag(DEFAULT_FRAME_TEMPLATE_ID)}], 'back.position');
      paintChoices(whereChips, back, positions, true);
      refreshLists.forEach(function (refresh) { refresh(); });
      preview.hidden = true;
    });
  }());`;
}

function frameListClientScript(personas: Record<string, string>): string {
  return `
    var personaKeys = ${jsonForScriptTag(personas)};
    function previewSite() {
      var picker = document.getElementById('lg-site-select') || document.querySelector('[data-site-select]');
      return picker && picker.value;
    }
    function showStatus(row, message) {
      var status = row.querySelector('[role="status"]');
      if (!status) { status = el('span'); status.setAttribute('role', 'status'); row.appendChild(status); }
      status.textContent = message;
    }
    // The page picker uses the Templates tab's legal-pages route and stable slug/page_type
    // identities (templates.ts, fetchFooterPicks). Listing pages doesn't alter stored picks.
    function pickPages(view, block, add) {
      var site = previewSite();
      if (!site) { showStatus(view, 'Choose a preview site first.'); return; }
      var previous = view.querySelector('[data-frame-page-options]');
      if (previous) previous.parentNode.removeChild(previous);
      var options = el('div');
      options.setAttribute('data-frame-page-options', '');
      view.appendChild(options);
      fetch('/api/admin/leadgen/sites/' + encodeURIComponent(site) + '/legal-pages', {
        credentials: 'same-origin', headers: { Accept: 'application/json' }
      }).then(function (response) {
        if (!response.ok) throw new Error('Could not load pages.');
        return response.json();
      }).then(function (reply) {
        if (view.frameSelected !== block || site !== previewSite() || options.parentNode !== view) return;
        (reply.pages || []).forEach(function (page) {
          if (!page.page_type || !page.title) return;
          var button = el('button', page.title + (page.slug ? ' (/' + page.slug + ')' : ''));
          button.type = 'button';
          function alreadyPicked() {
            return Array.prototype.some.call(add.parentNode.querySelectorAll('[data-footer-pick-row]'), function (pick) {
              var slug = pick.querySelector('[data-footer-pick-slug]').value;
              return slug || page.slug ? slug === page.slug : pick.querySelector('[data-footer-pick-pagetype]').value === page.page_type;
            });
          }
          button.disabled = alreadyPicked();
          button.addEventListener('click', function () {
            if (view.frameSelected !== block || site !== previewSite() || alreadyPicked()) return;
            add.click();
            var rows = add.parentNode.querySelectorAll('[data-footer-pick-row]');
            var target = rows[rows.length - 1];
            nativeChange(target.querySelector('[data-footer-pick-pagetype]'), page.page_type);
            nativeChange(target.querySelector('[data-footer-pick-slug]'), page.slug || '');
            nativeChange(target.querySelector('[data-footer-pick-label]'), page.title);
            button.disabled = true;
          });
          options.appendChild(button);
        });
        showStatus(view, options.children.length ? '' : 'No pages available.');
      }).catch(function () { if (view.frameSelected === block) showStatus(view, 'Could not load pages.'); });
    }
    function personaControls(selected, box) {
      var chips = field(${jsonForScriptTag(images + "create-a-portrait-with-ai")});
      var actions = field(${jsonForScriptTag(images + "btns-6")});
      var generate = actions.querySelector('button');
      function paint() {
        var row = selected();
        paintChoices(chips, row && row.framePersona, personaKeys, !!row);
        generate.disabled = !row || !!row.frameGenerating;
      }
      chips.addEventListener('click', function (event) {
        var button = event.target.closest('[data-insp-option]'), row = selected();
        if (!button || !row || button.disabled) return;
        event.stopPropagation();
        row.framePersona = personaKeys[button.getAttribute('data-insp-option')];
        paint();
      });
      // Same guards, CMS endpoint, storage_key and alt fallback as quotes-tabs/funnel.ts:4021–4058.
      generate.addEventListener('click', function (event) {
        event.stopPropagation();
        var row = selected(), site = previewSite();
        if (!row || row.frameGenerating) return;
        if (!row.framePersona || !site) {
          showStatus(actions, !row.framePersona ? 'Choose a persona first.' : 'Choose a preview site first.');
          return;
        }
        var alt = row.querySelector('[data-img-item-alt]'), media = row.querySelector('[data-list-field="media_id"]');
        var persona = row.framePersona, original = media.value;
        row.frameGenerating = true; paint(); showStatus(actions, '');
        fetch('/api/admin/leadgen/assets/persona-image', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ site_id: site, persona_key: persona, alt_text: alt.value || undefined })
        }).then(function (response) {
          return response.json().then(function (reply) {
            if (!response.ok || !reply.storage_key) throw new Error(reply.error || 'Persona image generation failed.');
            return reply.storage_key;
          });
        }).then(function (key) {
          if (row.parentNode !== box || panel.hidden || site !== previewSite() || original !== media.value) return;
          nativeChange(media, key);
          if (!alt.value) nativeChange(alt, 'Persona: ' + Object.keys(personaKeys).find(function (label) { return personaKeys[label] === persona; }));
        }).catch(function (error) {
          if (row.parentNode === box && row === selected()) showStatus(actions, error.message);
        }).then(function () { row.frameGenerating = false; paint(); });
      });
      return paint;
    }
    function dragRows(box, selector, move) {
      var dragging;
      box.addEventListener('dragstart', function (event) {
        var row = event.target.closest(selector);
        if (row && row.parentNode === box) {
          dragging = row;
          event.dataTransfer.setData('text/plain', 'Page frame row');
        }
      });
      box.addEventListener('dragover', function (event) { if (dragging) event.preventDefault(); });
      box.addEventListener('dragend', function () { dragging = null; });
      box.addEventListener('drop', function (event) {
        var target = event.target.closest(selector);
        if (!dragging || dragging.parentNode !== box || !target || target.parentNode !== box) return;
        event.preventDefault();
        var rows = Array.prototype.slice.call(box.children);
        move(dragging, rows.indexOf(target) - rows.indexOf(dragging));
        dragging = null;
      });
    }
    // Both list controls address the selected footer block's one items array.
    // The frame widget owns its line-based conversion and inline-text sanitization on save.
    function footerItemList(host, write) {
      var list = el('ul'), add = el('button', '+ Add item'), selected, shown;
      add.type = 'button';
      host.textContent = ''; host.appendChild(list); host.appendChild(add);
      function commit() {
        shown = Array.prototype.map.call(list.children, function (row) { return row.querySelector('input').value; }).join('\\n');
        write(shown);
      }
      function move(row, distance) {
        var rows = Array.prototype.slice.call(list.children), from = rows.indexOf(row), to = from + distance;
        if (!distance || from < 0 || to < 0 || to >= rows.length) return;
        rows.splice(from, 1); rows.splice(to, 0, row);
        rows.forEach(function (item) { list.appendChild(item); });
        commit();
      }
      function item(text) {
        var row = el('li'), input = el('input');
        row.setAttribute('draggable', 'true'); input.setAttribute('aria-label', 'List item');
        input.value = text; row.appendChild(input);
        input.addEventListener('input', commit); input.addEventListener('change', commit);
        ['Move up', 'Move down', 'Remove'].forEach(function (label, index) {
          var button = el('button', label); button.type = 'button'; row.appendChild(button);
          button.addEventListener('click', function () {
            if (index === 2) { list.removeChild(row); commit(); }
            else move(row, index ? 1 : -1);
          });
        });
        list.appendChild(row);
        return input;
      }
      dragRows(list, 'li', move);
      add.addEventListener('click', function () { item('').focus(); });
      return function (source) {
        if (selected === source && shown === source.value) return;
        selected = source; shown = source.value;
        list.textContent = '';
        if (shown) shown.split('\\n').forEach(item);
      };
    }
    function wireList(id) {
      var list = lists[id], root = slot(id);
      var box = root.querySelector('[data-tplbox-list="' + list.path + '"]');
      var strip = list.path === 'brand_logos.items' && root.querySelector('[data-tplbox-panel="brand_logos"]');
      keep(id, [strip || box.closest('fieldset')]);
      (strip || box).setAttribute('data-frame-list-editor', '');
      if (list.path === 'cta_slots') {
        var condition = document.querySelector('template[data-tplbox-tpl="cta_cond_row"]');
        if (condition) root.appendChild(condition.cloneNode(true));
      }
      var selectedRow, selectedBlock, refresh = [];
      function selected() { return selectedRow; }
      if (list.path === 'images') refresh.push(personaControls(selected, box));
      if (strip || list.path === 'footer.blocks') {
        dragRows(box, '.lg-tplbox-row', function (row, distance) {
          var move = row.querySelector('[data-' + row.frameAction + (distance > 0 ? '-down]' : '-up]'));
          for (var i = 0; i < Math.abs(distance); i++) move.click();
        });
      }
      function detailSources(group) {
        Object.keys(list.details).forEach(function (key) {
          var detail = list.details[key];
          each(group, detail.selector, function (source) {
            var wrapper = detail.nested ? source.closest('fieldset') : source.parentNode;
            // A standalone page can edit a stored media reference even without a quote media picker.
            if (source.closest('[data-media-field]') && !document.getElementById('lg-media-picker')) return;
            wrapper.setAttribute('data-frame-detail-source', '');
          });
        });
      }
      function selectRow(target) {
        var row = target && target.closest('.lg-tplbox-row');
        var block = target && target.closest('[data-ft-block-row]');
        while (row && row.parentNode !== box) row = row.parentNode && row.parentNode.closest('.lg-tplbox-row');
        if (row && row !== selectedRow) { selectedRow = row; selectedBlock = null; }
        if (block && row) selectedBlock = block;
        if (!selectedRow || selectedRow.parentNode !== box) selectedRow = box.children[0];
        if (selectedRow && (!selectedBlock || selectedBlock.closest('[data-ft-entry-row]') !== selectedRow)) {
          selectedBlock = selectedRow.querySelector('[data-ft-block-row]');
        }
        if (strip) {
          detailSources(strip);
          var mode = strip.querySelector('[data-pt-mode]').value;
          each(strip, '[data-pt-from], [data-pt-to], [data-pt-list]', function (input) {
            input.parentNode.hidden = mode !== (input.hasAttribute('data-pt-list') ? 'list' : 'range');
          });
        }
        Array.prototype.forEach.call(box.children, function (item) {
          if (!strip && !item.frameDetailsPlaced) { detailSources(item); item.frameDetailsPlaced = true; }
          if (strip || list.path === 'footer.blocks') item.setAttribute('draggable', 'true');
          var pick = item.querySelector('[data-frame-select-row]');
          if (!pick && !strip) {
            pick = el('button', 'Edit row');
            pick.type = 'button'; pick.setAttribute('data-frame-select-row', '');
            item.appendChild(pick);
          }
          if (pick) pick.setAttribute('aria-pressed', String(item === selectedRow));
          if (list.path === 'free_text') each(item, '[data-ft-block-row]', function (block) {
            var edit = block.querySelector('[data-frame-select-block]');
            if (!edit) {
              detailSources(block);
              edit = el('button'); edit.type = 'button'; edit.setAttribute('data-frame-select-block', ''); block.appendChild(edit);
            }
            edit.textContent = 'Edit ' + block.querySelector('[data-ft-block-type]').value;
            edit.setAttribute('aria-pressed', String(block === selectedBlock));
          });
        });
        refresh.forEach(function (paint) { paint(); });
      }
      // The slot's frame listener updates its row first, including conditional fields.
      field(id).addEventListener('focusin', function (event) { selectRow(event.target); });
      field(id).addEventListener('click', function (event) {
        var add = event.target.closest('[data-tplbox-add]');
        selectRow(add ? box.children[box.children.length - 1] : event.target);
      });
      field(id).addEventListener('change', function (event) { selectRow(event.target); });
      field(id).addEventListener('input', function (event) { selectRow(event.target); });

      Object.keys(list.details).forEach(function (detailId) {
        var detail = list.details[detailId], view = field(detailId);
        var type = view.getAttribute('data-insp-type'), input = view.querySelector('[data-insp-input]');
        var host = view.querySelector('[data-insp-widget-slot]') || view;
        var source, moved, origin, showItems;
        if (type === 'list' && !detail.nested) {
          showItems = footerItemList(host, write);
        } else if (detail.nested && type !== 'btns') host.textContent = '';
        if (type === 'color') {
          var inherit = el('option', 'Theme: Muted text'); inherit.value = ''; input.appendChild(inherit);
        }
        function write(value) { if (source && !view.hidden) nativeChange(source, value); }
        view.addEventListener('click', function (event) {
          var button = event.target.closest('button');
          if (!button || button.disabled || !source || view.hidden) return;
          if (type === 'chips') {
            event.stopPropagation();
            var label = button.getAttribute('data-insp-option');
            if (label !== null) write(detail.choices ? detail.choices[label] : label);
          } else if (type === 'btns' && button.hasAttribute('data-insp-action')) {
            event.stopPropagation();
            if (detail.nested) pickPages(view, selectedRow, source);
            else {
              var picker = source.closest('[data-media-field]').querySelector('[data-media-choose]');
              picker.click();
              if (button.textContent === 'Upload') {
                var file = document.getElementById('lg-media-upload-file');
                if (file) file.click();
              }
            }
          }
        });
        function edit(event) {
          if (!source || view.hidden) return;
          if (detail.nested) {
            if (event.target.frameEdit) event.target.frameEdit();
            inspector.onInput(id);
          } else if (event.target === input) {
            event.stopPropagation();
            write(type === 'toggle' ? input.checked : input.value);
          }
        }
        view.addEventListener('input', edit); view.addEventListener('change', edit);
        refresh.push(function () {
          var target = strip || (detail.block ? selectedBlock : selectedRow);
          // Nested editors retain the actual frame widget controls. Their row readers
          // keep working by reference when the catalogue puts the editor below the table.
          if (moved && view.frameSelected !== target) { origin.appendChild(moved); moved = null; }
          source = moved ? source : target && target.querySelector(detail.selector);
          if (view.frameSelected !== target) {
            var pages = view.querySelector('[data-frame-page-options]');
            if (pages) pages.parentNode.removeChild(pages);
          }
          view.frameSelected = target;
          var wrapper = source && (detail.nested ? source.closest('fieldset') : source.parentNode);
          view.hidden = !source || !!(wrapper && wrapper.hidden);
          if (!source) return;
          if (detail.nested) {
            if (!moved) { origin = wrapper.parentNode; moved = wrapper; host.appendChild(moved); }
          } else if (showItems) {
            showItems(source);
          } else if (type === 'chips') paintChoices(view, source.value, detail.choices, true);
          else if (type === 'toggle') input.checked = source.checked;
          else if (type === 'btns') {
            var choose = source.closest('[data-media-field]').querySelector('[data-media-choose]');
            each(view, 'button', function (button) {
              button.disabled = choose.hidden || (button.textContent === 'Upload' && !document.getElementById('lg-media-upload-file'));
            });
          } else if (input && input.value !== source.value) input.value = source.value;
        });
      });
      refreshLists.push(function () { selectRow(); });
    }
  `;
}

// A group anchor has the widget slot. Its covered siblings already have their
// catalogue inputs. Use the same renderer for the anchor's own input.
function groupInput(id: string): string {
  const entry = CATALOGUE.find(screen => screen.id === id.split("/")[0]);
  const control = entry!.controls.find(item => item.id === id)!;
  return jsonForScriptTag(renderControl(control, undefined, id));
}

function headerProgressClientScript(): string {
  const frameDefaults = Object.fromEntries(Object.entries(FRAME_TEMPLATES).map(([id, { defaults }]) =>
    [id, { header: defaults.header, progress: defaults.progress }]));
  // dynamic/l6/theme-tab.ts paletteChoices names the saved Visuals colours.
  const visualNames = {
    primary: "Main colour", "primary-dark": "Main colour dark", accent: "Accent", card: "Card", border: "Border",
    success: "Success", error: "Error", "primary-wash": "Main colour light", text: "Text",
  } satisfies Record<(typeof VISUAL_PALETTE)[number], string>;
  return `(function () {
    function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
    var headerPanel = document.querySelector('[data-insp-entry="theme-header"]');
    var progressPanel = document.querySelector('[data-insp-entry="theme-progress"]');
    if (!headerPanel && !progressPanel) return;
    var inspector = window.__LG_INSPECTOR__;
    if (!inspector) return;
    var bindings = JSON.parse(document.getElementById('lg-inspector-bootstrap').textContent).bindings;
    var defaults = ${jsonForScriptTag(frameDefaults)};
    // studio-slots.ts supplies this group registry inside Studio. Standalone
    // theme screens use the same widget adapter without mounting the section editor.
    var registry = window.__LG_STUDIO_DYN__ || (window.__LG_STUDIO_DYN__ = {
      _groups: Object.create(null), group: function (key, impl) { this._groups[key] = impl; }
    });
    function anchor(id, html, selector) {
      var slot = field(id).querySelector('[data-insp-widget-slot]');
      var sample = document.createElement('div');
      sample.innerHTML = html;
      var input = sample.querySelector(selector);
      slot.appendChild(input);
      return input;
    }
    function put(obj, key, value) {
      if (value === undefined) delete obj[key];
      else obj[key] = value;
    }
    function chips(group, labels, current, disabled) {
      var buttons = group.querySelectorAll('[data-insp-option]');
      Array.prototype.forEach.call(buttons, function (button, index) {
        button.setAttribute('aria-pressed', String(labels[index] === current));
        button.disabled = !!disabled;
      });
      var kept = group.querySelector('[data-insp-custom-kept]');
      if (kept) group.removeChild(kept);
      if (current !== undefined && labels.indexOf(current) < 0) {
        kept = document.createElement('button');
        kept.type = 'button';
        kept.disabled = true;
        kept.setAttribute('data-insp-custom-kept', '');
        kept.setAttribute('aria-pressed', 'true');
        kept.setAttribute('title', String(current));
        kept.textContent = 'Custom (kept)';
        group.appendChild(kept);
      }
    }
    function choose(group, values, id, apply) {
      Array.prototype.forEach.call(group.querySelectorAll('[data-insp-option]'), function (button, i) {
        button.addEventListener('click', function (event) {
          if (button.disabled) return;
          event.stopPropagation();
          apply(values[i]);
          inspector.onInput(id);
        });
      });
    }
    // The binder owns the sparse frame. Display its effective template values without staging overrides.
    function showFrameDefaults(panel, mediaId) {
      var mediaField = field(mediaId);
      var slot = mediaField.querySelector('[data-insp-widget-slot]');
      var state, edited = new Set();
      function remember(event) { edited.add(event.target.closest('[data-insp-control]')); }
      panel.addEventListener('input', remember);
      panel.addEventListener('change', remember);
      panel.addEventListener('click', remember);
      function read(record, path) {
        return path.split('.').reduce(function (current, key) { return current && current[key]; }, record);
      }
      function paint() {
        if (!slot.frameState || panel.hidden || mediaField.hasAttribute('data-insp-unavailable')) return;
        if (state !== slot.frameState) { state = slot.frameState; edited.clear(); }
        var effective = state.effective;
        var inherited = defaults[effective.template] || defaults[${jsonForScriptTag(DEFAULT_FRAME_TEMPLATE_ID)}];
        Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-control]'), function (row) {
          var binding = bindings[row.getAttribute('data-insp-control')];
          if (!binding || binding.kind !== 'scalar' || binding.owner !== 'frame' || edited.has(row)) return;
          // An absent phone override displays Same, independent of the desktop value.
          if (binding.path.indexOf('mobile.') === 0 || row.querySelector('[data-insp-custom-kept]')) return;
          var value = read(effective, binding.path);
          if (value === undefined) value = read(inherited, binding.path);
          if (value == null) return;
          if (binding.valueMap) {
            var choice = binding.valueMap.find(function (item) { return item.stored === value; });
            if (choice) Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (button) {
              button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === choice.option));
            });
          } else {
            var input = row.querySelector('[data-insp-input]');
            if (row.getAttribute('data-insp-type') === 'toggle') input.checked = value === true;
            else input.value = String(value);
          }
        });
      }
      inspector.on('populate', paint);
      // A secondary frame provider can finish after the primary page has populated.
      if (typeof MutationObserver === 'function') {
        new MutationObserver(paint).observe(mediaField, { attributes: true, attributeFilter: ['data-insp-unavailable'] });
      }
    }
    ${FUNNEL_LOGO_PICK_SCRIPT}
    function mediaRow(id, path, logo) {
      var slot = field(id).querySelector('[data-insp-widget-slot]');
      var input = slot.querySelector('[data-frame-key="' + path + '"]');
      var media = input.closest('[data-media-field]');
      var pick = media.querySelector('[data-media-choose]');
      pick.textContent = logo ? 'Pick from the Media library' : 'Choose an image';
      if (logo) {
        var upload = document.createElement('button');
        upload.type = 'button';
        upload.className = pick.className;
        upload.textContent = 'Upload to the Media library';
        var file = document.getElementById('lg-media-upload-file');
        upload.disabled = !file || !slot.closest('#lg-quote-editor');
        upload.addEventListener('click', function () { pick.click(); file.click(); });
        media.appendChild(upload);
        media.appendChild(pick);
        media.appendChild(media.querySelector('[data-media-clear]'));
      } else {
        // The CMS chooser writes its hidden input directly, also after an upload.
        onFunnelLogoPicked(input, function () { if (input.framePicking) inspector.onInput(id); });
      }
    }
    function counterControls() {
      var formatGroup = anchor(${jsonForScriptTag(screenCounter)}, ${groupInput(screenCounter)}, '[role="group"]');
      var sideGroup = field(${jsonForScriptTag(counterSide)}).querySelector('[role="group"]');
      var formats = ['off', 'number', 'step_words'], sides = ['left', 'right'];
      var savedCounter, initialFormat, chosenFormat, chosenSide;
      function paintCounter() {
        chips(formatGroup, formats, chosenFormat);
        chips(sideGroup, sides, chosenSide, chosenFormat === 'off');
      }
      choose(formatGroup, formats, ${jsonForScriptTag(screenCounter)}, function (value) { chosenFormat = value; paintCounter(); });
      choose(sideGroup, sides, ${jsonForScriptTag(screenCounter)}, function (value) { chosenSide = value; paintCounter(); });
      registry.group('theme_header_counter', {
        populate: function (record) {
          savedCounter = record.counter || {};
          // renderHeaderCounter (designs/frame.ts:428) requires both the header placement and a format.
          initialFormat = savedCounter.place === 'header' ? (savedCounter.format || 'off') : savedCounter.place || 'off';
          chosenFormat = initialFormat;
          chosenSide = savedCounter.side || 'right';
          paintCounter();
        },
        collect: function (record) {
          var counter = record.counter || (record.counter = {});
          var changedFormat = chosenFormat !== initialFormat;
          var off = chosenFormat === 'off';
          // progress-area.ts readCounter requires hide_on and forbids side or format when place is absent.
          if (off) {
            ['place', 'format', 'side'].forEach(function (key) {
              put(counter, key, changedFormat ? undefined : savedCounter[key]);
            });
            if (savedCounter.hide_on === undefined) delete counter.hide_on;
          } else {
            put(counter, 'place', changedFormat ? 'header' : savedCounter.place);
            put(counter, 'format', changedFormat ? chosenFormat : savedCounter.format);
            put(counter, 'side', chosenSide === (savedCounter.side || 'right') ? savedCounter.side : chosenSide);
            if (counter.hide_on === undefined) counter.hide_on = [];
          }
        }
      });
    }
    function taglineControls() {
      var toggle = anchor(${jsonForScriptTag(tagline)}, ${groupInput(tagline)}, '[data-insp-input]');
      var sourceGroup = field(${jsonForScriptTag(taglineSource)}).querySelector('[role="group"]');
      var own = field(${jsonForScriptTag(ownTagline)}).querySelector('input');
      var source = document.createElement('input');
      source.type = 'hidden';
      source.setAttribute('data-frame-key', 'header.tagline_source');
      toggle.parentNode.appendChild(source);
      toggle.setAttribute('data-header-toggle', 'header.tagline');
      own.setAttribute('data-frame-key', 'header.tagline');
      var sources = ['site', 'own'], taglineEdits, savedHeader, shownSource;
      var headerSlot = field(${jsonForScriptTag(logoFile)}).querySelector('[data-insp-widget-slot]');
      function paintLogoSource() {
        if (headerPanel.hidden || !headerSlot.frameState || field(${jsonForScriptTag(logoFile)}).hasAttribute('data-insp-unavailable')) return;
        var source = headerSlot.querySelector('[data-frame-key="header.logo_source"]');
        chips(field(${jsonForScriptTag(header + "logo")}).querySelector('[role="group"]'), ['site', 'manual'], source.value, true);
      }
      inspector.on('populate', paintLogoSource);
      inspector.on('changes', paintLogoSource);
      function paintSource() { chips(sourceGroup, sources, source.value || (own.value.trim() ? 'own' : 'site')); }
      function writeTagline(input, explicit) {
        if (input === source) {
          // An older own tagline has no source key. Keep that representation when reselected.
          taglineEdits.tagline_source = !explicit && source.value === 'own' && !shownSource && own.value.trim()
            ? savedHeader.tagline_source : source.value;
        }
        else taglineEdits.tagline = own.value || null;
        paintSource();
      }
      ${FRAME_HEADER_CONTROLS_SCRIPT}
      var paintTagline = wireHeaderAndPhoneControls(headerPanel, writeTagline);
      choose(sourceGroup, sources, ${jsonForScriptTag(tagline)}, function (value) {
        if (toggle.checked && value === (source.value || (own.value.trim() ? 'own' : 'site'))) return;
        source.value = value;
        writeTagline(source);
        toggle.checked = true;
        own.disabled = false;
      });
      function editOwn() {
        taglineEdits.tagline = own.value === (savedHeader.tagline || '') ? savedHeader.tagline : own.value || null;
        paintSource();
      }
      own.addEventListener('input', editOwn);
      own.addEventListener('change', editOwn);
      registry.group('theme_header_tagline', {
        populate: function (record) {
          savedHeader = record.header || {};
          taglineEdits = {};
          var shown = headerSlot.frameState && headerSlot.frameState.effective.header || savedHeader;
          own.value = shown.tagline || '';
          shownSource = shown.tagline_source;
          source.value = shownSource || '';
          paintTagline(true);
          paintSource();
          // Secondary frame providers can finish after the primary populate event.
          Promise.resolve().then(paintLogoSource);
        },
        collect: function (record) {
          Object.keys(taglineEdits).forEach(function (key) { put(record.header || (record.header = {}), key, taglineEdits[key]); });
        }
      });
    }
    function sectionFlags() {
      var hide = anchor(${jsonForScriptTag(hideUnmapped)}, ${groupInput(hideUnmapped)}, '[data-insp-input]');
      var count = field(${jsonForScriptTag(countCurrent)}).querySelector('input');
      var stepNote = document.createElement('span');
      stepNote.className = 'form-help';
      stepNote.textContent = 'Add a progress step first.';
      hide.parentNode.appendChild(stepNote);
      var savedSections;
      registry.group('theme_progress_sections', {
        populate: function (record) {
          savedSections = record.sections;
          var ready = !!(savedSections && savedSections.segments && savedSections.segments.length);
          hide.disabled = count.disabled = !ready;
          hide.checked = ready && savedSections.hide_unmapped === true;
          count.checked = ready && savedSections.count_current === true;
          stepNote.hidden = ready;
        },
        collect: function (record) {
          if (!record.sections || !savedSections || hide.disabled) return;
          put(record.sections, 'hide_unmapped', hide.checked === (savedSections.hide_unmapped === true)
            ? savedSections.hide_unmapped : hide.checked);
          put(record.sections, 'count_current', count.checked === (savedSections.count_current === true)
            ? savedSections.count_current : count.checked);
        }
      });
    }
    function trackControl() {
      // The shared chart track uses the Visuals palette, whose names differ from frame roles.
      var trackSelect = field(${jsonForScriptTag(track)}).querySelector('select');
      var inherit = trackSelect.querySelector('[data-insp-absent]');
      trackSelect.textContent = '';
      trackSelect.appendChild(inherit);
      var visualNames = ${jsonForScriptTag(visualNames)};
      Object.keys(visualNames).forEach(function (name) {
        var option = document.createElement('option');
        option.value = name;
        option.textContent = visualNames[name];
        trackSelect.appendChild(option);
      });
      var custom = document.createElement('input');
      custom.setAttribute('type', 'color');
      custom.setAttribute('aria-label', 'Custom track colour');
      trackSelect.parentNode.appendChild(custom);
      var hex = /^#[0-9a-f]{6}$/i;
      function showCustomColour() { if (hex.test(trackSelect.value)) custom.value = trackSelect.value; }
      inspector.on('populate', showCustomColour);
      // The Visuals editor accepts a six-digit custom colour as well as a palette name.
      custom.addEventListener('click', showCustomColour);
      custom.addEventListener('input', function (event) { event.stopPropagation(); });
      custom.addEventListener('change', function (event) {
        event.stopPropagation();
        if (trackSelect.disabled || !hex.test(custom.value) || trackSelect.value === custom.value) return;
        var option = trackSelect.querySelector('[data-insp-record-option]');
        if (option) trackSelect.removeChild(option);
        option = document.createElement('option');
        option.setAttribute('data-insp-record-option', '');
        option.value = option.textContent = custom.value;
        trackSelect.appendChild(option);
        trackSelect.value = custom.value;
        inspector.onInput(${jsonForScriptTag(track)});
      });
    }
    if (headerPanel) {
      showFrameDefaults(headerPanel, ${jsonForScriptTag(logoFile)});
      mediaRow(${jsonForScriptTag(logoFile)}, 'header.logo_media_id', true);
      counterControls();
      taglineControls();
    }
    if (progressPanel) {
      showFrameDefaults(progressPanel, ${jsonForScriptTag(markerImage)});
      mediaRow(${jsonForScriptTag(markerImage)}, 'progress.icon_media_id', false);
      sectionFlags();
      trackControl();
    }
  }());`;
}

// Use the same multipart upload and returned storage_key as the Studio media picker
// (ui-section-studio.ts:16986). The media widget stages that reference in the binder.
const fontUploadScript = `(function () {
  var inspector = window.__LG_INSPECTOR__;
  var field = document.querySelector('[data-insp-control="${ownFontControl}"]');
  if (!inspector || !field) return;
  var ref = field.querySelector('[data-insp-media-key]');
  if (!ref) return;
  var slot = ref.closest('[data-insp-widget-slot]');
  ref.parentNode.hidden = true;
  var pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'btn btn-sm btn-outline';
  pick.textContent = 'Upload a font file';
  var fileInput = document.createElement('input');
  fileInput.setAttribute('type', 'file');
  fileInput.accept = '.woff2,.woff';
  fileInput.hidden = true;
  var current = document.createElement('output');
  current.setAttribute('aria-label', 'Current font file');
  var status = document.createElement('span');
  status.setAttribute('role', 'status');
  [pick, fileInput, current, status].forEach(function (node) { slot.appendChild(node); });
  var selection = 0;
  inspector.on('populate', function () {
    selection++;
    current.textContent = field.hasAttribute('data-insp-unavailable') ? '' : ref.value;
    status.textContent = '';
  });
  pick.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('input', function (event) { event.stopPropagation(); });
  fileInput.addEventListener('change', function (event) {
    event.stopPropagation();
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file || pick.disabled || field.hasAttribute('data-insp-unavailable')) return;
    var version = ++selection;
    var format = /\\.(woff2?)$/i.exec(file.name);
    if (!format) { status.textContent = 'Choose a WOFF2 or WOFF file.'; return; }
    var form = new FormData();
    // Some file pickers omit the MIME type. The CMS checks the extension and file signature.
    form.append('file', file.slice(0, file.size, 'font/' + format[1].toLowerCase()), file.name);
    status.textContent = 'Uploading…';
    fetch('/api/admin/media/upload', { method: 'POST', credentials: 'same-origin', body: form })
      .then(function (response) { return response.json().then(function (reply) {
        if (!response.ok || !reply.item || !reply.item.storage_key) throw new Error(reply.error || 'Upload failed.');
        return reply.item.storage_key;
      }); }).then(function (key) {
        if (version !== selection || pick.disabled || field.hasAttribute('data-insp-unavailable')) return;
        ref.value = key;
        ref.dispatchEvent(new Event('input', { bubbles: true }));
        current.textContent = key;
        status.textContent = '';
      }).catch(function (error) {
        if (version === selection) status.textContent = error.message || 'Upload failed.';
      });
  });
}());`;

const bindings: Record<string, Binding> = {
  ...themeFormatBindings("theme"),
  ...headerProgressBindings,
  ...pageFrameBindings,
  [ownFontControl]: {
    kind: "widget", widget: "media", owner: "theme", covers: [ownFontControl],
    owns: [ownFont.path], config: { path: ownFont.path },
  },
  "theme-fonts/fonts/heading-weight": {
    kind: "scalar", owner: "theme", key: "existing:typography.headline_weight", path: "typography.headline_weight",
    absentOption: "Theme default",
    valueMap: THEME_HEADLINE_WEIGHTS.map(stored => ({ option: THEME_HEADLINE_WEIGHT_LABELS[stored], stored })),
  },
  // quotes-tabs/themes.ts:336, the Small/Medium/Large picker on inline themes.
  "theme-fonts/sizes/body-text-size": {
    kind: "scalar", owner: "funnel-theme", key: "existing:typography.size", path: "typography.size",
    valueMap: [{ option: "Small", stored: "s" }, { option: "Medium", stored: "m" }, { option: "Large", stored: "l" }],
  },
  // themes-handlers.ts:308 accepts fractional base sizes between 10 and 24 px.
  "theme-fonts/sizes/body-text-size-exact": {
    kind: "scalar", owner: "theme", key: "existing:typography.base_px", path: "typography.base_px",
    number: { min: 10, max: 24 },
  },
  "theme-fonts/sizes/heading-size-exact": {
    kind: "scalar", owner: "theme", key: "existing:typography.headline_px", path: "typography.headline_px",
    absentOption: "Theme default", number: { min: THEME_HEADLINE_PX_OPTIONS[0], max: THEME_HEADLINE_PX_OPTIONS.at(-1) },
  },
  "theme-fonts/sizes/line-height": themeChoice("K8a-02", [
    { option: "Tight", stored: "tight" }, { option: "Normal", stored: "normal" }, { option: "Airy", stored: "airy" },
  ]),
  "theme-fonts/sizes/small-labels": themeChoice("K8a-03", [
    { option: "As written", stored: "as_written" }, { option: "CAPITALS, spaced", stored: "capitals_spaced" },
  ]),
  "part-defaults/shapes/corners": {
    kind: "scalar", owner: "theme", key: "K8a-20",
    // Picking a picture clears the exact radius, which otherwise takes precedence.
    path: "dyn.shape.radius_px",
    valueMap: ["Square", "Soft", "Rounded", "Round", "Pill"].map(option => ({
      option, stored: option.toLowerCase(), path: "dyn.shape.corners",
    })),
  },
  "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.radius_px",
    number: { min: 0, max: 48 },
  },
  "part-defaults/shapes/borders": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.border",
    valueMap: ["None", "Thin", "Medium", "Thick"].map(option => ({ option, stored: option.toLowerCase() })),
  },
  "part-defaults/motion/btns-5": { kind: "action", action: "replay-motion" },
};

const boundControls = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "8b",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !boundControls.has(id)),
  pendingReasons: {
    [footer + "social-links-block-uses"]: "NEEDS: K8a-14 validator (L8a-11b) and socials source picker in the frame widget.",
    [logoBlock + "link"]: "NEEDS: a footer logo link destination. FrameFooterBlock.logo_url stores the image address.",
    [header + "logo"]: "NEEDS: a frame logo source for No logo. header.logo_source accepts site, manual and cms_fallback.",
    [header + "logo-description-for-screen-readers"]: "NEEDS: a header logo description field in FrameHeaderConfig. logo_alt belongs to footer logo blocks.",
    [style + "step-names-named-steps"]: "NEEDS: a sections.segments widget that edits both step names and their assigned screens.",
    "theme-colours/readable/readability-check-every-text-on-its-background":
      "NEEDS: expose the L8b-10 readability table in the colour widget.",
    "theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6":
      "NEEDS: connect the L8b-10 and L8b-10b suggestion buttons to the colour widget.",
    "theme-colours/readable/warn-me-while-i-pick-a-colour-same-check-as-the-publish-chec":
      "NEEDS: connect the L8b-10 screen preference to the colour widget.",
    "theme-fonts/sizes/size-scale-phone-desktop":
      "NEEDS: expose the L8b-11 size-scale table as an inspector read-only provider.",
  },
};
