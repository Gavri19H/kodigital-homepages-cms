import { LEADGEN_PERSONAS } from "../../../../ai/generators/image";
import { DEFAULT_FRAME_TEMPLATE_ID, FRAME_TEMPLATES, HEADER_ROW_MIN_PX } from "../../../../public/leadgen/designs/frames";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { REDIRECT_LOOK_DEFAULTS } from "../../../../public/leadgen/redirect/look";
import {
  baseTokenForRole, FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS, THEME_PX_RANGES,
  THEME_RECORD_ROLE_TO_TOKEN_ROLE, THEME_HEADLINE_PX_OPTIONS, THEME_HEADLINE_WEIGHTS, THEME_HEADLINE_WEIGHT_LABELS,
  THEME_FONT_STACKS, THEME_RECORD_EXTRA_ROLE_KEYS, THEME_RECORD_ROLE_KEYS, WCAG_AA_MIN_CONTRAST,
  type ThemeButtonDefaults, type ThemeCardDefaults,
} from "../../../../public/leadgen/designs/theme";
import { ALL_KEYS } from "../../../../public/leadgen/dynamic/keys";
import { VISUAL_PALETTE } from "../../../../public/leadgen/dynamic/l6/theme-visuals";
import { TOAST_DEFAULTS, TOAST_RADII, TOAST_STYLES } from "../../../../public/leadgen/dynamic/l5/looks";
import { MOTION_ENTER_FROM, MOTION_SCREEN_FROM, MOTION_SPEED_MS } from "../../../../public/leadgen/dynamic/l5/theme-motion";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { mediaFieldMarkup } from "../../quotes-tabs/shared";
import { redirectPreviewBoot, REDIRECT_PREVIEW_ISLAND_JS } from "../../quotes-tabs/redirect-preview";
import { CONFIRM_CARD_ON_SAVE, FRAME_HEADER_CONTROLS_SCRIPT, FUNNEL_LOGO_PICK_SCRIPT, REMOVE_QUESTION_CARD } from "../../quotes-tabs/templates";
import { themeToApplySnippet } from "../../quotes-tabs/theme-preset-resolve";
import { THEME_LIBRARY_ACTIONS } from "../../quotes-tabs/themes";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, inspectorClientScript } from "../engine";
import { renderControl } from "../render";
import type { Binding, CatalogueControl, ScalarBinding, SpecFile } from "../types";
import { quoteScreensScript } from "./screens-engine";
import { lookPanelScript } from "../../look-panel/panel";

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

const templateTab = "theme-templates/templates/";
const popupTab = "theme-popups/pop-up-frame/";
const chartTab = "theme-charts/charts/";
const thisFunnel = "theme-library/this-funnel/";
const library = "theme-library/library/";
const preview = "theme-library/preview/";
const buttonDefaults = "part-defaults/buttons/";
const cardDefaults = "part-defaults/cards/";
const fieldDefaults = "part-defaults/fields/";
const shapes = "part-defaults/shapes/";
const bodyTextSize = "theme-fonts/sizes/body-text-size";
const bodyTextSizes = [{ option: "Small", stored: "s" }, { option: "Medium", stored: "m" }, { option: "Large", stored: "l" }];
const messages = "part-defaults/short-messages/";
const checkout = "part-defaults/checkout-plans/";
const motion = "part-defaults/motion/";
const selectedAnswer = motion + "picked-answer-motion-stored-read-by-question-parts";
const answerDefaults = "part-defaults/answers/stored-values-parts-start-from-kept-change-them-on-the-part";
const sizeScale = "theme-fonts/sizes/size-scale-phone-desktop";
const readabilityTable = "theme-colours/readable/readability-check-every-text-on-its-background";
const readableSuggestion = "theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6";
const warnWhilePicking = "theme-colours/readable/warn-me-while-i-pick-a-colour-same-check-as-the-publish-chec";

const chartTokens = {
  line: "line", "fill-under-a-line": "fill", good: "good", middle: "mid", bad: "bad", labels: "labels",
  track: "track", highlight: "highlight",
} as const;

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
const stepNames = style + "step-names-named-steps";
const countCurrent = style + "count-the-current-screen-as-done";
const sectionPresentation = [
  { id: style + "step-look", key: "look", options: ["", "continuous", "segments"] },
  { id: style + "segment-gap", key: "gap_px" },
  { id: style + "segment-corners", key: "corner_px" },
  { id: style + "step-labels", key: "label", options: ["", "each", "centred"] },
];
// The catalogue ships separately. Only claim controls present in this build.
const progressRows = CATALOGUE.find(entry => entry.id === "theme-progress")!.controls;
const sectionControls = sectionPresentation.filter(row => progressRows.some(control => control.id === row.id));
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
const radiusSteps = choices({ Small: "sm", Medium: "md", Large: "lg", "Extra large": "xl", Pill: "full" });
const fillStyles = choices({ Filled: "fill", Outline: "outline", Soft: "soft" });

function savedField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "theme", key: "existing:" + path, path, ...options };
}
function sheetDuration(key: string): ScalarBinding {
  return savedField("dyn.popups." + key, { absentOption: "", pruneEmpty: true, number: { min: 0, max: 5000, step: 1 } });
}
function inlineField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { ...savedField(path, options), owner: "funnel-theme" };
}
function savedKey(id: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  const key = themeKey(id);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, ...options };
}
const act = (action: string): Binding => ({ kind: "action", action });
const readout = (describe: string, source: "usage" | "computed" = "computed"): Binding =>
  ({ kind: "readonly", source, describe });
const exactSizes: Record<string, Binding> = {};
for (const [tab, prefix, fields] of [
  [buttonDefaults, "button_defaults", { height: "min_height_px", padding: "padding_px", "space-between": "gap_px",
    "border-thickness": "border_width_px", "corner-radius": "radius_px" }],
  [cardDefaults, "card_defaults", { padding: "padding_px", margin: "margin_px",
    "border-thickness": "border_width_px", "corner-radius": "radius_px" }],
] as const) {
  for (const [label, key] of Object.entries(fields)) {
    exactSizes[tab + "exact-sizes/" + label] = inlineField(prefix + "." + key, { absentOption: "", pruneEmpty: true, number: THEME_PX_RANGES[key] });
  }
}

// X3 (ruling 3b): Part defaults › Buttons rows. A funnel's own theme stores them inline; a saved theme stores the
// same keys in its button_defaults group (theme.ts ThemeRecordButtonDefaults), so a saved-theme page binds them there.
const buttonDefaultRows: Record<string, ScalarBinding> = {
  [buttonDefaults + "background"]: inlineField("button_defaults.background_role", { colour: "theme-role", absentOption: "Theme: Button" }),
  [buttonDefaults + "text"]: inlineField("button_defaults.text_role", { colour: "theme-role", absentOption: "Theme: Button text" }),
  [buttonDefaults + "hover-and-pressed-colour"]: inlineField("button_defaults.hover", {
    absentOption: "Theme", valueMap: choices({ Same: "same", Darker: "darker" }),
  }),
  [buttonDefaults + "height"]: inlineField("button_defaults.min_height", { valueMap: sizes }),
  [buttonDefaults + "letters"]: inlineField("button_defaults.casing", { valueMap: choices({ "As written": "none", CAPITALS: "upper" }) }),
  ...Object.fromEntries(Object.entries(exactSizes).filter(([id]) => id.startsWith(buttonDefaults))) as Record<string, ScalarBinding>,
};
export const SAVED_BUTTON_DEFAULT_ROWS: Record<string, ScalarBinding> = Object.fromEntries(
  Object.entries(buttonDefaultRows).map(([id, binding]) => [id, { ...binding, owner: "theme" }]),
);

const inheritedSwitches = [
  { id: popupTab + "tap-outside-closes-the-pop-up", path: themeKey("K7b-28").path },
  { id: motion + "respect-reduce-motion-on-phones", path: "dyn.motion.reduce" },
] as const;
const switchBindings = Object.fromEntries(inheritedSwitches.map(({ id, path }) => [id, {
  kind: "widget", owner: "theme", widget: "dyn-group", config: { groupKey: path },
  covers: [id], owns: [path],
} satisfies Binding]));

const themeDetailBindings: Record<string, Binding> = {
  [readabilityTable]: { kind: "readonly", owner: "theme", source: "check", describe: "Theme manager readability results" },
  [sizeScale]: { kind: "readonly", owner: "theme", source: "computed", describe: "Resolved text sizes" },
  [templateTab + "this-funnel-uses"]: act("choose-frame-template"),
  [templateTab + "btns-2"]: act("frame-template-dialog"),
  [templateTab + "default-for-new-funnels-in-this-quiz"]: act("quiz-default-template"),
  [templateTab + "saved-templates"]: readout("Saved template usage", "usage"),
  [templateTab + "built-in-templates"]: readout("Built-in page templates"),
  [templateTab + "apply-dialog/apply-to"]: act("frame-template-scope"),
  [popupTab + "shape"]: savedKey("K7b-30", { valueMap: choices({
    "Card over dimmed page": "card", "Sheet from bottom": "sheet", "Full screen": "full",
    "Sheet on phones, card on desktop": "sheet_card", "Small toast": "toast",
    "Side drawer": "side_drawer",
  }) }),
  [popupTab + "corners"]: savedField("dyn.popups.corner", {
    absentOption: "Funnel default", valueMap: choices({ Square: "none", Small: "small", Medium: "medium", Large: "large" }),
  }),
  [popupTab + "shadow"]: savedField("dyn.popups.shadow", { valueMap: choices({ None: "none", Soft: "soft", Strong: "strong" }) }),
  [popupTab + "backdrop-darkness"]: savedField("dyn.popups.backdrop", { absentOption: "", pruneEmpty: true, number: { min: 0, max: 90, step: 1 } }),
  [popupTab + "close-button"]: savedKey("K7b-27", { valueMap: choices({ None: "none", "× top right": "top_right" }) }),
  ...switchBindings,
  [popupTab + "width-on-desktop"]: savedKey("K7b-29", { absentOption: "", pruneEmpty: true, number: { min: 280, max: 720, step: 1 } }),
  [popupTab + "sheet-font"]: savedField("dyn.popups.font", {
    absentOption: "Theme", pruneEmpty: true, valueMap: choices({ Lexend: "lexend", Roboto: "roboto", Poppins: "poppins" }),
  }),
  [popupTab + "backdrop-fade"]: sheetDuration("backdrop_ms"),
  [popupTab + "sheet-slides-up"]: sheetDuration("enter_ms"),
  [popupTab + "sheet-slides-down"]: sheetDuration("exit_ms"),
  ...Object.fromEntries(Object.entries(chartTokens).map(([id, token]) => [chartTab + id, savedField("dyn.visuals." + token, { absentOption: "" })])),
  [thisFunnel + "theme"]: act("assign-saved-theme"),
  [thisFunnel + "applies-to"]: act("theme-assignment-scope"),
  [thisFunnel + "btns-3"]: act("funnel-theme-library"),
  [library + "saved-themes"]: readout("Saved theme usage", "usage"),
  [library + "theme-name"]: savedField("name"),
  [library + "btns-3"]: act("edit-theme-library"),
  [preview + "preview-this-funnel-in"]: act("preview-saved-funnel"),
  [preview + "saved-funnels"]: readout("Saved funnels for preview"),
  [preview + "show-on"]: act("theme-preview-device"),
  [preview + "btns-5"]: act("use-preview-theme"),
  ...buttonDefaultRows,
  [buttonDefaults + "size"]: savedField("controls.button_size", { valueMap: sizes }),
  ...exactSizes,
  [answerDefaults]: readout("Answer part defaults"),
  [cardDefaults + "background"]: inlineField("card_defaults.background_role", { colour: "theme-role", absentOption: "Theme: Cards and pop-ups" }),
  [cardDefaults + "border"]: inlineField("card_defaults.border_role", { colour: "theme-role", absentOption: "Theme: Border" }),
  [cardDefaults + "corners"]: inlineField("card_defaults.radius", { valueMap: radiusSteps }),
  [cardDefaults + "shadow"]: inlineField("card_defaults.shadow", {
    valueMap: choices({ None: "none", Small: "sm", Medium: "md", Large: "lg", "Extra large": "xl" }),
  }),
  [fieldDefaults + "field-height"]: savedField("controls.field_height", { valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }) }),
  [fieldDefaults + "field-look"]: themeChoice("K8a-16", choices({ Outline: "outline", Filled: "filled", Underline: "underline" })),
  [fieldDefaults + "label"]: themeChoice("K8a-17", choices({ "Above the field": "above_field", "Inside the field": "inside_field" })),
  [fieldDefaults + "focus-colour"]: savedKey("K8a-18", { colour: "theme-role", absentOption: "Theme: Brand" }),
  [shapes + "shadows"]: inlineField("scales.shadow", { valueMap: choices({ None: "none", Low: "low", Medium: "mid", High: "high" }) }),
  [shapes + "spacing"]: inlineField("scales.spacing", { valueMap: choices({ Compact: "compact", Regular: "regular", Roomy: "roomy" }) }),
  [messages + "style"]: savedField("dyn.toast.style", { valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }) }),
  [messages + "corners"]: savedField("dyn.toast.corner", { valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }) }),
  [messages + "position"]: savedField("dyn.toast.place", {
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [messages + "stays-for"]: savedKey("KR6-P15-07", { absentOption: "", pruneEmpty: true, number: { min: 2, max: 10, step: 1 } }),
  [messages + "btns-5"]: act("preview-answer-message"),
  [checkout + "plans-shown-as"]: savedField("dyn.checkout.plans", { valueMap: choices({ Cards: "cards", List: "list", Tabs: "tabs" }) }),
  [checkout + "picked-plan"]: savedField("dyn.checkout.selected", { valueMap: choices({ Outline: "outline", Filled: "filled", Tick: "tick" }) }),
  [checkout + "badge-colour"]: savedField("dyn.checkout.badge", { colour: "theme-role", absentOption: "Theme: Accent" }),
  [checkout + "crossed-price"]: savedField("dyn.checkout.crossed", {
    valueMap: choices({ Strike: "strike", "Strike, muted": "strike_muted", "Strike in colour": "strike_colour" }),
  }),
  [checkout + "crossed-price-colour"]: savedField("dyn.checkout.crossed_colour", { colour: "theme-role", absentOption: "Theme: Error" }),
  [motion + "speed"]: savedField("dyn.motion.speed", { valueMap: choices({ Calm: "calm", Normal: "normal", Quick: "quick" }) }),
  [motion + "how-parts-appear"]: savedField("dyn.motion.enter", { valueMap: choices({ "Fade up": "fade_up", "Slide in": "slide", Pop: "pop", None: "none" }) }),
  [motion + "change-to-the-next-screen"]: savedField("dyn.motion.screen", { valueMap: choices({ Fade: "fade", Slide: "slide", None: "none" }) }),
  [selectedAnswer]: { kind: "widget", widget: "dyn-group", owner: "theme", config: { groupKey: "theme_picked_answer" },
    covers: [selectedAnswer], owns: ["button_style.selected", "dyn.motion.selected"] },
};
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
  // W3: back.position in_header (frames.ts FRAME_BACK_POSITIONS, drawn by frame.ts renderHeaderRegion).
  "In the header, left of the logo": "in_header",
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
    [logoBlock + "link"]: { selector: "[data-footer-logo-href]" },
    [footer + "social-links-block-uses"]: { selector: "[data-footer-social-source]", choices: {
      "Site social links (from Site settings)": "site", "Different links for this funnel": "manual",
    } },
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
  [contentArea + "width-on-desktop"]: keyedField("K8a-10", "frame", { absentOption: "", number: { min: 1, step: 1 }, pruneEmpty: true }),
  [contentArea + "side-margin-on-phones"]: keyedField("K8a-11", "frame", { absentOption: "", pruneEmpty: true, number: { min: 0, step: 1 } }),
  [contentArea + "alignment"]: { kind: "readonly", owner: "frame", source: "computed", path: "section_slot.align", describe: "Page frame content alignment" },
  [cardControl]: frameField("section_slot.card", { valueMap: choices({ None: "bare", Card: "card" }) }),
  [contentArea + "padding"]: keyedField("K8a-12", "frame", { valueMap: [...choices({ None: "none" }), ...sizes] }),
  [backButton + "look"]: frameField("back.style", { valueMap: choices({
    Hidden: "hidden", "Text only": "text", "Arrow + text": "icon_text", "Arrow only": "arrow_only", Button: "button", "Round icon": "round_icon",
  }) }),
  [backWhere]: frameWidget(backWhere, ["back.position"]),
  [backButton + "label"]: frameField("back.label", { storeEmpty: true }),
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
    // P15: Logo (Site logo / Another image / No logo) edits the same header.logo_source this widget owns. "Another
    // image" opens the Media library when no picture is set: the frame validator refuses manual without one.
    covers: [logoFile, header + "logo"], owns: ["header.logo_media_id", "header.logo_source"],
  },
  [header + "logo-description-for-screen-readers"]: frameField("header.logo_alt"),
  [header + "logo-size"]: frameField("header.logo_size", { valueMap: sizes }),
  [header + "logo-size-on-phones"]: frameField("mobile.logo_size", { absentOption: "Same", valueMap: sizes }),
  [header + "header-row-height"]: keyedField("KR7-K5-02", "frame", { absentOption: "", number: { min: HEADER_ROW_MIN_PX, step: 1 } }),
  [header + "alignment"]: frameField("header.logo_align", { valueMap: alignment }),
  [header + "brand-name"]: keyedField("KR7-K5-01", "frame", { valueMap: choices({ Show: "show", None: "none" }) }),
  [header + "brand-name-from-site-settings-override-here"]: keyedField("K8a-04", "frame"),
  [screenCounter]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_counter" }, owner: "quote-area:progress",
    covers: [screenCounter, counterSide], owns: [counterPlace.path, counterFormat.path, counterSideKey.path, "counter.hide_on"],
  },
  [header + "counter-total"]: keyedField("KR7-K5-03", "quote-area:progress", {
    absentOption: "", number: { min: 1, step: 1 }, parent: { path: "counter", value: { hide_on: [] } },
  }),
  [header + "start-offset"]: keyedField("KR7-K5-04", "quote-area:progress", {
    absentOption: "", number: { min: 0, step: 1 }, parent: { path: "counter", value: { hide_on: [] } },
  }),
  [header + "header-stays-on-top-while-scrolling"]: frameField("header.sticky", { absentOption: "Frame default" }),
  [header + "header-background"]: keyedField("K8a-07", "frame", { colour: "theme-role", absentOption: "Theme: Page" }),
  [tagline]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_tagline" }, owner: "frame",
    covers: [tagline, taglineSource, ownTagline], owns: ["header.tagline", taglineSourceKey.path],
  },
  [extras + "secure-badge"]: frameField("header.secure_badge.enabled", { absentOption: "Frame default" }),
  [extras + "badge-text"]: frameField("header.secure_badge.text"),
  // frames.ts:72–77 accepts the built-in styles and both registered progress styles.
  [style + "style"]: frameField("progress.style", { valueMap: choices({
    Off: "hidden", "Thin bar": "bar", "Counter + bar": "dyn_counter", "Named steps": "dyn_sections", Numbered: "numbered",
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
  // l6/progress-area.ts stores each step's label with its screen IDs and optional spans. The list widget
  // edits labels on a copy of each segment, so screens and spans stay as saved (widgets/list.ts rowShape).
  [stepNames]: {
    kind: "widget", widget: "list", owner: "quote-area:progress", covers: [stepNames], owns: ["sections.segments"],
    config: { mode: "values", path: "sections.segments", max: 8, row: "text" },
  },
  [hideUnmapped]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_progress_sections" }, owner: "quote-area:progress",
    covers: [hideUnmapped, countCurrent, ...sectionControls.map(row => row.id)],
    owns: ["sections.hide_unmapped", "sections.count_current", ...sectionPresentation.map(row => "sections." + row.key)],
  },
  [look + "colour"]: frameField("progress.color_role", { colour: "theme-role" }),
  [look + "active-and-completed-steps"]: frameField("progress.label_active", {
    colour: "theme-role", absentOption: "Theme: Labels", showIf: { control: style + "style", equals: ["Named steps"] },
  }),
  [look + "upcoming-steps"]: frameField("progress.label_upcoming", {
    colour: "theme-role", absentOption: "Theme: Labels", showIf: { control: style + "style", equals: ["Named steps"] },
  }),
  [track]: { kind: "scalar", owner: "theme", key: "existing:dyn.visuals.track", path: "dyn.visuals.track", absentOption: "Theme: Border" },
  [look + "show-the-label-e-g-step-2-of-5"]: frameField("progress.show_label", { absentOption: "Frame default" }),
  [look + "alignment"]: frameField("progress.align", { valueMap: alignment }),
  [look + "position"]: frameField("progress.position", { valueMap: [
    ...phonePositions, ...choices({ "Above the question": "above_unit", "Inside the card": "in_card" }),
  ] }),
  [look + "position-on-phones"]: frameField("mobile.progress_position", { absentOption: "Same", valueMap: phonePositions }),
  [look + "thickness"]: frameField("progress.thickness", { valueMap: choices({ Thin: "s", Medium: "m", Thick: "l" }) }),
  [look + "width"]: frameField("progress.width", { valueMap: choices({ "Content width": "content", "Full width": "full" }) }),
  [look + "width-on-desktop"]: keyedField("KR7-K5-08", "frame", { absentOption: "", number: { min: 1, step: 1 } }),
  [look + "stays-on-top-while-scrolling"]: frameField("progress.sticky", { absentOption: "Frame default" }),
  [look + "sticky-row-minimum-height"]: keyedField("KR7-K5-05", "frame", { absentOption: "", number: { min: 1, step: 1 } }),
  [look + "space-above-sticky-row"]: keyedField("KR7-K5-06", "frame", { absentOption: "", number: { min: 0, step: 1 } }),
  [look + "sticky-row-vertical-padding"]: keyedField("KR7-K5-07", "frame", { absentOption: "", number: { min: 0, step: 1 } }),
};

// Z2 (ruling C-35): every theme-owned row edits the THEME record itself, whether or not a funnel uses it. On the
// Themes page Part defaults › Cards (incl. Exact sizes), Shapes › Shadows / Spacing and Fonts › Body text size bind
// to the saved theme's own card_defaults / scales / typography.size (theme.ts ThemeRecord), as the Buttons rows do.
export const SAVED_THEME_DEFAULT_ROWS: Record<string, ScalarBinding> = Object.fromEntries([
  ...Object.entries(themeDetailBindings)
    .filter(([id, binding]) => binding.kind === "scalar" && binding.owner === "funnel-theme"
      && (id.startsWith(cardDefaults) || id.startsWith(shapes)))
    .map(([id, binding]) => [id, { ...(binding as ScalarBinding), owner: "theme" }]),
  [bodyTextSize, savedField("typography.size", { valueMap: bodyTextSizes })],
]);

// These controls have the same markup for either owner, but different storage.
function themeFormatBindings(owner: "theme" | "funnel-theme"): Record<string, Binding> {
  const inline = owner === "funnel-theme";
  const config = { record: inline ? "inline" : "theme-record" };
  return {
    // Keep the legacy secondary-owner palette. On a saved theme the
    // panel may override the card colour without rewriting every answer.
    [popupTab + "panel-colour"]: inline ? savedField("roles.card")
      : savedField("dyn.popups.panel_colour", { absentOption: "", pruneEmpty: true }),
    [buttonDefaults + "default-look"]: inline ? inlineField("button_defaults.fill", { valueMap: fillStyles })
      : savedField("button_style.fill", { valueMap: fillStyles }),
    [buttonDefaults + "corners"]: inline ? inlineField("button_defaults.radius", { valueMap: radiusSteps, absentOption: "Medium" })
      : savedKey("KR6-P15-05", { valueMap: radiusSteps, absentOption: "Medium" }),
    [colourControls[0]]: {
      kind: "widget", widget: "colour", owner, config, covers: colourControls,
      owns: inline ? FUNNEL_TOKEN_ROLES.map(role => `palette.${role}`) : [
        ...THEME_RECORD_ROLE_KEYS.map(key => `roles.${key}`),
        ...THEME_RECORD_EXTRA_ROLE_KEYS.map(key => `extra_roles.${key}`),
      ],
    },
    [fontControls[0]]: {
      kind: "widget", widget: "font", owner, config: { ...config, inheritBody: true }, covers: fontControls,
      owns: [...(inline ? ["typography.display", "typography.body"] : ["typography.headline_font", "typography.body_font"]),
        "typography.body_follows_heading"],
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
    updated = true;` : `
    Object.assign(data.bindings, ${jsonForScriptTag(SAVED_BUTTON_DEFAULT_ROWS)}, ${jsonForScriptTag(SAVED_THEME_DEFAULT_ROWS)});
    updated = true;`;
  // Use the existing frame widget with just its media field on this page. Rendering
  // its full Templates form into a single row would also mount unrelated quote editors.
  const mediaFields = {
    [logoFile]: '<input type="hidden" data-frame-key="header.logo_source">' +
      mediaFieldMarkup("data-frame-key", "header.logo_media_id", "Logo file (CMS Media library)"),
    [markerImage]: mediaFieldMarkup("data-frame-key", "progress.icon_media_id", "Marker image"),
  };
  // The catalogue draws a select without enumerated options. Use the same closed
  // list as the Theme manager's headlineTypeSelectRow (ui-theme-manager.ts:1201).
  return `${quoteScreensScript()}
;(function () {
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
  }());\n${inspectorClientScript()}\n${pageFrameClientScript()}\n${headerProgressClientScript()}\n${fontUploadScript}
  ${themeDefaultsClientScript(owner)}\n${themeLibraryClientScript()}\n${themeTablesScript}\n${themeReadabilityClientScript()}\n${lookPanelScript()}`;
}

// The saved-theme manager already produces both tables using the live token resolver and publish check.
// Read its rendered cells when a table is opened, without substituting catalogue example rows.
const themeTablesScript = `(function () {
  var inspector = window.__LG_INSPECTOR__;
  if (!inspector) return;
  function table(id, describe, tab, source, selector) {
    var field = document.querySelector('[data-insp-control="' + id + '"]');
    if (!field) return;
    var panel = field.closest('[data-insp-entry]'), section = field.closest('[data-insp-tab]');
    var sourceId, cached, rows = [], sequence = 0;
    function read(doc) {
      var table = doc.getElementById(source);
      var body = table && table.querySelector('tbody');
      return !body ? [] : Array.prototype.map.call(body.querySelectorAll(selector), function (row) {
        return Array.prototype.map.call(row.children, function (cell) { return cell.textContent; });
      });
    }
    function show(record) {
      var id = record.id;
      var signature = JSON.stringify(record);
      if (sourceId !== signature) { sourceId = signature; rows = []; cached = ''; ++sequence; }
      if (!section.hidden && id && cached !== id) {
        var current = document.getElementById('tm-readability');
        if (current && current.getAttribute('data-theme-id') === id) {
          rows = read(document);
        } else if (typeof fetch === 'function' && typeof DOMParser === 'function') {
          cached = id;
          var version = ++sequence;
          // Only the classic manager renders the source tables. Read its HTML without navigating away.
          fetch('/admin/leadgen/themes?theme=' + encodeURIComponent(id) + '&inspector=1', { credentials: 'same-origin' }).then(function (res) {
            if (!res.ok) throw new Error('Could not load the theme.');
            return res.text();
          }).then(function (html) {
            if (version !== sequence) return;
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var scope = doc.getElementById('tm-readability');
            if (!scope || scope.getAttribute('data-theme-id') !== id) throw new Error('Theme unavailable.');
            rows = read(doc);
            inspector.readonly(describe, show);
          }).catch(function () {
            if (version !== sequence) return;
            rows = [['Could not load the saved theme. Reopen this tab to retry.']];
            inspector.readonly(describe, show);
            cached = '';
          });
        }
      }
      return { rows: rows };
    }
    inspector.readonly(describe, show);
    var button = panel.querySelector('[data-insp-tab-btn="' + tab + '"]');
    button.addEventListener('click', function () {
      Promise.resolve().then(function () { inspector.readonly(describe, show); });
    });
  }
  table(${jsonForScriptTag(readabilityTable)}, 'Theme manager readability results', 'Readable', 'tm-read-results', '[data-tm-read-pair]');
  table(${jsonForScriptTag(sizeScale)}, 'Resolved text sizes', 'Sizes', 'tm-size-scale', 'tr');
}());`;

function themeReadabilityClientScript(): string {
  const buttons = CATALOGUE.find(entry => entry.id === "theme-colours")!.controls
    .find(control => control.id === readableSuggestion)!.options!.map(option => option.label);
  return `(function () {
    var panel = document.querySelector('[data-insp-entry="theme-colours"]');
    if (!panel) return;
    var inspector = window.__LG_INSPECTOR__;
    var field = panel.querySelector('[data-insp-control="${readableSuggestion}"]');
    var slot = field.querySelector('[data-insp-widget-slot]');
    var toggle = panel.querySelector('[data-insp-control="${warnWhilePicking}"]').querySelector('[data-insp-input]');
    var colours = panel.querySelector('[data-insp-widget-slot="colour"]');
    if (!slot || !toggle || !colours) return;
    var registry = window.__LG_STUDIO_DYN__ || (window.__LG_STUDIO_DYN__ = {
      _groups: Object.create(null), group: function (key, impl) { this._groups[key] = impl; }
    });
    var preference = 'lg-theme.warn-readability', memory = Object.create(null);
    function read(key) {
      try { return window.localStorage.getItem(key); } catch (_) { return memory[key]; }
    }
    function remember(key, value) {
      memory[key] = value;
      try { window.localStorage.setItem(key, value); } catch (_) {}
    }
    var warning = document.createElement('output');
    warning.setAttribute('role', 'status'); warning.hidden = true;
    panel.querySelector('[data-insp-tab="Main"]').appendChild(warning);
    var sourceId, link, suggestion, ignoreKey, pair;
    var controls = document.createElement('div'); controls.className = 'lg-insp-buttons';
    slot.appendChild(controls);
    var labels = ${jsonForScriptTag(buttons)};
    labels.forEach(function (label) {
      var button = document.createElement('button'); button.type = 'button';
      button.textContent = label; button.className = 'btn btn-outline btn-sm';
      controls.appendChild(button);
      button.addEventListener('click', function () {
        if (!suggestion) return;
        if (label === 'Ignore for this funnel') remember(ignoreKey, pair);
        else if (label === 'Use it for links only' || (label === 'Use it' && isHex(link))) {
          link = suggestion.hex;
          inspector.onInput('${readableSuggestion}');
        } else {
          // The publish check fixes one foreground. Break a paired editable
          // button colour before applying the brand so that it keeps its ink.
          var role = link || 'brand_primary';
          var separate = panel.querySelector('[data-colour-pair="separate"]');
          if (role === 'brand_primary' && separate) separate.click();
          colours.colourTools.edit(role, suggestion.hex);
        }
        paint();
      });
    });
    function isHex(value) { return typeof value === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value); }
    function rgb(value) {
      if (!isHex(value)) return null;
      var digits = value.slice(1);
      if (digits.length <= 4) digits = digits.split('').map(function (c) { return c + c; }).join('');
      return [0, 2, 4].map(function (offset) { return parseInt(digits.slice(offset, offset + 2), 16); });
    }
    function luminance(rgb) {
      var linear = rgb.map(function (byte) { var c = byte / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }
    function ratio(a, b) { return Math.round(100 * (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) / 100; }
    function fix(foreground, background) {
      var ink = rgb(foreground), surface = rgb(background);
      if (!ink || !surface) return;
      var light = luminance(surface), before = ratio(luminance(ink), light);
      if (before >= ${WCAG_AA_MIN_CONTRAST}) return;
      // On each ray from the current colour to black or white, keep the
      // closest passing RGB value, measured with the publish check threshold.
      var best;
      [0, 255].forEach(function (end) {
        for (var i = 1; i <= 255; i++) {
          var pick = ink.map(function (byte) { return Math.round(byte + (end - byte) * i / 255); });
          var after = ratio(luminance(pick), light);
          if (after < ${WCAG_AA_MIN_CONTRAST}) continue;
          var distance = pick.reduce(function (total, byte, channel) { return total + Math.pow(byte - ink[channel], 2); }, 0);
          if (!best || distance < best.distance) best = {
            hex: '#' + pick.map(function (byte) { return byte.toString(16).padStart(2, '0'); }).join(''),
            ratio: after, before: before, distance: distance
          };
          break;
        }
      });
      return best;
    }
    function resolved(role) {
      var row = colours.colourRows && colours.colourRows[role];
      if (!row || row.colourInvalid || !row.colourBase) return;
      var value = row.colourValue;
      return value === undefined ? row.colourBase[role] : isHex(value) ? value : row.colourBase[value];
    }
    function paint() {
      var background = resolved('page_background'), foreground = isHex(link) ? link : resolved(link || 'brand_primary');
      suggestion = fix(foreground, background);
      var native = document.getElementById('tm-readability');
      var quote = document.getElementById('lg-quote-editor'), scope = (native && native.getAttribute('data-scope')) ||
        (quote && quote.getAttribute('data-funnel-public-id')) || sourceId;
      ignoreKey = 'lg-theme.ignored.' + scope + '.' + sourceId + '.brand_primary-page_background';
      pair = String(foreground + '/' + background).toLowerCase();
      var visible = !!suggestion && read(ignoreKey) !== pair;
      field.hidden = !visible;
      if (visible) field.querySelector('.form-label').textContent =
        'Brand as link text is hard to read on the page. Suggested: ' + suggestion.hex.toUpperCase() + ' (' + suggestion.ratio + ' : 1).';
      var verdicts = [
        ['Text', 'text_primary', 'page_background'], ['Text on cards', 'text_primary', 'card_background'],
        ['Muted text', 'text_muted', 'card_background'], ['Button text', 'button_primary_text', 'button_primary_bg'],
        ['Error', 'error', 'card_background']
      ];
      var messages = [];
      if (toggle.checked) {
        if (visible) messages.push('Brand as link text (' + suggestion.before + ' : 1)');
        verdicts.forEach(function (check) {
          var ink = rgb(resolved(check[1])), surface = rgb(resolved(check[2]));
          if (!ink || !surface) return;
          var measured = ratio(luminance(ink), luminance(surface));
          if (measured < ${WCAG_AA_MIN_CONTRAST}) messages.push(check[0] + ' (' + measured + ' : 1)');
        });
      }
      warning.hidden = !messages.length;
      warning.textContent = messages.length ? 'Hard to read: ' + messages.join(', ') : '';
    }
    toggle.checked = read(preference) !== 'off';
    // The row is an action binding: register its id so the editor knows this script answers it (the change listener
    // below is the behaviour).
    if (typeof inspector.action === 'function') inspector.action('warn-while-picking', function () {});
    toggle.addEventListener('change', function (event) {
      event.stopPropagation();
      remember(preference, toggle.checked ? 'on' : 'off');
      var legacy = document.getElementById('tm-warn-readability');
      if (legacy && legacy.checked !== toggle.checked) {
        legacy.checked = toggle.checked; legacy.dispatchEvent(new Event('change', { bubbles: true }));
      }
      paint();
    });
    registry.group('theme_readable_link', {
      populate: function (record) { sourceId = record.id; link = record.dyn && record.dyn.links && record.dyn.links.colour; paint(); },
      collect: function (record) {
        if (!isHex(link)) return;
        record.dyn = record.dyn || {};
        record.dyn.links = Object.assign({}, record.dyn.links, { colour: link });
      }
    });
    inspector.on('populate', paint);
    panel.addEventListener('input', paint); panel.addEventListener('change', paint);
  }());`;
}

function themeDefaultsClientScript(owner: "theme" | "funnel-theme"): string {
  const base = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, baseTokenForRole(getFunnelDesign(), role)]));
  // theme-dyn.ts scaleFillRoles. primary-dark is derived by the design, not one of the 14 roles.
  const visualNames = { brand_primary: "primary", card_background: "card", accent: "accent", success: "success",
    error: "error", text_primary: "text", surface_wash: "primary-wash", border: "border" } as const;
  return `(function () {
    var inspector = window.__LG_INSPECTOR__;
    function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
    function panel(id) { return document.querySelector('[data-insp-entry="' + id + '"]'); }
    if (!inspector || !(panel('theme-charts') || panel('theme-popups') || panel('theme-progress') || panel('part-defaults'))) return;
    var roles = ${jsonForScriptTag(FUNNEL_TOKEN_ROLE_LABELS)};
    var base = ${jsonForScriptTag(base)};
    var boot = document.getElementById('lg-quote-data');
    if (boot) base = Object.assign({}, base, JSON.parse(boot.textContent).base_tokens);
    var bridge = ${jsonForScriptTag(THEME_RECORD_ROLE_TO_TOKEN_ROLE)};
    var visualNames = ${jsonForScriptTag(visualNames)};
    var charts = ${jsonForScriptTag(chartTokens)};
    function hex(value) {
      if (typeof value !== 'string') return '';
      return value.toLowerCase().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3');
    }
    function kept(slot, value) {
      var out = slot.querySelector('[data-insp-custom-kept]');
      if (out) slot.removeChild(out);
      if (value === undefined) return;
      out = document.createElement('output'); out.setAttribute('data-insp-custom-kept', '');
      out.setAttribute('title', typeof value === 'string' ? value : JSON.stringify(value));
      out.textContent = 'Custom (kept)'; slot.appendChild(out);
    }
    function writeLeaf(record, path, value) {
      var parent = record;
      for (var i = 0; i < path.length - 1; i++) {
        if (!parent[path[i]] && value === undefined) return;
        parent = parent[path[i]] || (parent[path[i]] = {});
      }
      var key = path[path.length - 1];
      if (value === undefined) delete parent[key]; else parent[key] = value;
    }
    function palette(record) {
      var result = Object.assign({}, base, record.extra_roles);
      Object.keys(bridge).forEach(function (key) {
        if (record.roles && record.roles[key]) result[bridge[key]] = record.roles[key];
      });
      return result;
    }
    function colourChoices(id, colours, stored, chart) {
      var row = field(id);
      if (!row) return;
      var select = row.querySelector('select');
      var outgoing = select.value;
      select.textContent = '';
      function add(value, label, swatch) {
        var option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        if (swatch) option.setAttribute('data-insp-colour', swatch);
        select.appendChild(option);
        return option;
      }
      if (chart) add('', 'Theme default');
      ${owner === "theme" ? "else add('', 'Card colour', hex(colours.card_background));" : ""}
      Object.keys(roles).forEach(function (role) {
        var rgb = hex(colours[role]);
        var value = chart && visualNames[role] || rgb;
        add(value, roles[role], rgb);
      });
      // Keep a stored literal (including case or shorthand) when it already represents a theme colour.
      if (typeof stored === 'string' && stored.charAt(0) === '#' && !Array.prototype.some.call(select.querySelectorAll('option'), function (o) { return o.value === stored; })) {
        var match = Object.keys(roles).find(function (role) { return hex(colours[role]) === hex(stored); });
        if (match) add(stored, roles[match], stored);
      }
      // The engine flushes the previous record before populating the next one.
      // Retain its current choice until populateScalar removes the temporary option.
      if (outgoing && !Array.prototype.some.call(select.querySelectorAll('option'), function (o) { return o.value === outgoing; })) {
        add(outgoing, outgoing).setAttribute('data-insp-record-option', '');
      }
      select.value = outgoing;
    }
    function prepare(entry, record) {
      if (!record || (entry !== 'theme-charts' && entry !== 'theme-popups' && entry !== 'theme-progress')) return;
      var colours = palette(record);
      if (entry === 'theme-progress') {
        // The nine Visuals names are live aliases. Like the chart fields, use resolved hex for the remaining roles.
        var trackRow = field(${jsonForScriptTag(track)});
        if (!trackRow) return;
        var select = trackRow.querySelector('select');
        Object.keys(roles).forEach(function (role) {
          if (visualNames[role]) return;
          var option = select.querySelector('[data-track-role="' + role + '"]');
          if (!option) {
            option = document.createElement('option');
            option.setAttribute('data-track-role', role);
            option.textContent = roles[role];
            select.appendChild(option);
          }
          option.value = hex(colours[role]);
          option.setAttribute('data-insp-colour', option.value);
        });
      } else if (entry === 'theme-charts') {
        var visuals = record.dyn && record.dyn.visuals || {};
        Object.keys(charts).forEach(function (suffix) {
          colourChoices(${jsonForScriptTag(chartTab)} + suffix, colours, visuals[charts[suffix]], true);
        });
      } else if (entry === 'theme-popups') {
        var panel = ${owner === "theme" ? "record.dyn && record.dyn.popups && record.dyn.popups.panel_colour" : "record.roles && record.roles.card"};
        colourChoices(${jsonForScriptTag(popupTab + "panel-colour")}, colours, panel, false);
      }
    }
    var registry = window.__LG_STUDIO_DYN__ || (window.__LG_STUDIO_DYN__ = {
      _groups: Object.create(null), group: function (key, impl) { this._groups[key] = impl; }
    });
    // These switches inherit On. An untouched or reverted switch must keep the original representation.
    ${jsonForScriptTag(inheritedSwitches)}.forEach(function (spec) {
      var row = field(spec.id);
      if (!row) return;
      var slot = row.querySelector('[data-insp-widget-slot]'), caption = row.querySelector('.form-label');
      var label = document.createElement('label'); label.className = 'lg-insp-toggle';
      var input = document.createElement('input');
      input.setAttribute('type', 'checkbox'); input.setAttribute('role', 'switch'); input.setAttribute('data-insp-input', '');
      input.setAttribute('aria-label', caption.textContent); label.appendChild(input); label.appendChild(caption); slot.appendChild(label);
      var path = spec.path.split('.'), first;
      input.addEventListener('change', function () { kept(slot); });
      registry.group(spec.path, {
        populate: function (record) {
          var group = record.dyn && record.dyn[path[1]];
          first = group && group[path[2]];
          input.checked = first !== false;
          input.indeterminate = first !== undefined && typeof first !== 'boolean';
          kept(slot, input.indeterminate ? first : undefined);
        },
        collect: function (record) {
          writeLeaf(record, path, input.checked === (first !== false) ? first : input.checked);
        }
      });
    });
    // A saved-theme reference and inline settings are mutually exclusive in validateTheme.
    var inlineReference = 'This funnel uses a saved theme. Use the Themes tab to make an inline copy.';
    function protectReference(entry, record, target) {
      if (entry !== 'part-defaults') return;
      var active = panel(entry);
      var reference = target && target.owner === 'funnel-theme' && record && record.theme_id;
      var hint = active.querySelector('[data-insp-reference-hint]');
      if (reference && !hint) {
        hint = document.createElement('p'); hint.className = 'form-help';
        hint.setAttribute('data-insp-reference-hint', ''); hint.textContent = inlineReference;
        active.appendChild(hint);
      } else if (!reference && hint) active.removeChild(hint);
      Array.prototype.forEach.call(active.querySelectorAll('[data-insp-control]'), function (row) {
        var binding = definitions[row.getAttribute('data-insp-control')];
        if (!binding || binding.owner !== 'funnel-theme') return;
        Array.prototype.forEach.call(row.querySelectorAll('[data-insp-reference-disabled]'), function (node) {
          node.removeAttribute('data-insp-reference-disabled');
          if (!row.hasAttribute('data-insp-unavailable')) node.removeAttribute('disabled');
        });
        if (!reference) return;
        Array.prototype.forEach.call(row.querySelectorAll('[data-insp-input], [data-insp-option]'), function (node) {
          if (node.disabled) return;
          node.setAttribute('disabled', ''); node.setAttribute('data-insp-reference-disabled', '');
        });
      });
    }
    var definitions = JSON.parse(document.getElementById('lg-inspector-bootstrap').textContent).bindings;
    var secondaryTheme, themeProvider;
    var register = inspector.records;
    inspector.records = function (name, provider) {
      if (name === 'funnel-theme') return register.call(inspector, name, Object.assign({}, provider, { read: function () {
        function inline(value) { return value && value.theme_id ? null : value; }
        var value = provider.read();
        return value && typeof value.then === 'function' ? value.then(inline) : inline(value);
      } }));
      if (name !== 'theme') return register.apply(inspector, arguments);
      themeProvider = provider;
      secondaryTheme = null;
      return register.call(inspector, name, Object.assign({}, provider, { read: function () {
        function remember(record) {
          if (themeProvider === provider) {
            secondaryTheme = record;
            ['theme-charts', 'theme-popups', 'theme-progress'].forEach(function (entry) {
              if (panel(entry) && !panel(entry).hidden) prepare(entry, record);
            });
          }
          return record;
        }
        var result = provider.read();
        return result && typeof result.then === 'function' ? result.then(remember) : remember(result);
      } }));
    };
    ['populate', 'openView'].forEach(function (method) {
      var open = inspector[method];
      inspector[method] = function (entry, record, target) {
        prepare(entry, target && target.owner === 'theme' ? record : secondaryTheme);
        var result = open.apply(inspector, arguments);
        protectReference(entry, record, target);
        return result;
      };
    });
    if (!panel('part-defaults')) return;
    inspector.readonly('Answer part defaults', function (record) {
      var buttons = record.button_style || record.button_defaults || {};
      var dyn = record.dyn || {};
      return { rows: [['Answer layout', buttons.layout || 'grid'], ['Picked answer', buttons.selected || 'wash'],
        ['Picture tiles', 'Shape, label style, band colour and tick are set on the part'], ['Number answers', dyn.number_look && dyn.number_look.look || 'field']] };
    });
    var selectedId = ${jsonForScriptTag(selectedAnswer)};
    var slot = field(selectedId).querySelector('[data-insp-widget-slot]');
    var sample = document.createElement('div');
    sample.innerHTML = ${groupInput(selectedAnswer)};
    slot.appendChild(sample.querySelector('[role="group"]'));
    var buttons = slot.querySelectorAll('[data-insp-option]');
    var picked, initial, initialStyle, initialMotion;
    function press(value) {
      picked = value;
      Array.prototype.forEach.call(buttons, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option').toLowerCase() === value));
      });
    }
    Array.prototype.forEach.call(buttons, function (button) {
      button.addEventListener('click', function () {
        kept(slot);
        press(button.getAttribute('data-insp-option').toLowerCase());
        inspector.onInput(selectedId);
      });
    });
    registry.group('theme_picked_answer', {
      populate: function (record) {
        var motion = record.dyn && record.dyn.motion || {};
        var style = initialStyle = record.button_style && record.button_style.selected;
        initialMotion = motion.selected;
        var unknown = style !== undefined && ['mark', 'wash'].indexOf(style) < 0 ? style
          : motion.selected !== undefined && ['filled', 'outline', 'tick'].indexOf(motion.selected) < 0 ? motion.selected : undefined;
        initial = unknown !== undefined ? null : style === 'mark' ? 'tick'
          : motion.selected === 'outline' ? 'outline' : 'filled';
        kept(slot, unknown);
        press(initial);
      },
      collect: function (record) {
        // Same two-field projection as the Motion tab's tmExtraPatch in dynamic/l5/theme-tab.ts.
        var wanted = picked === 'tick' ? 'mark' : 'wash';
        var style = picked === initial || wanted === (initialStyle || 'wash') ? initialStyle : wanted;
        writeLeaf(record, ['button_style', 'selected'], style);
        writeLeaf(record, ['dyn', 'motion', 'selected'], picked === initial ? initialMotion : picked);
      }
    });
    function choice(id, fallback) {
      var selected = field(id).querySelector('[data-insp-option][aria-pressed="true"]');
      var value = selected && definitions[id].valueMap.find(function (option) {
        return option.option === selected.getAttribute('data-insp-option');
      });
      return value ? value.stored : fallback;
    }
    var timer, toast;
    inspector.action('preview-answer-message', function () {
      if (timer) window.clearTimeout(timer);
      if (toast && toast.parentNode) toast.parentNode.removeChild(toast);
      var styles = ${jsonForScriptTag(TOAST_STYLES)}, radii = ${jsonForScriptTag(TOAST_RADII)};
      var defaults = ${jsonForScriptTag(TOAST_DEFAULTS)}, tab = ${jsonForScriptTag(messages)};
      var style = styles[choice(tab + 'style', defaults.style)];
      var place = choice(tab + 'position', defaults.place);
      var frame = document.querySelector('.tm-canvas-frame');
      var doc = frame && frame.contentDocument || document;
      var host = doc.querySelector('[data-lg-section]') || field(tab + 'btns-5');
      toast = host.ownerDocument ? host.ownerDocument.createElement('div') : document.createElement('div');
      toast.setAttribute('role', 'status');
      toast.setAttribute('data-l2-toast', place);
      toast.textContent = 'Answer received';
      Object.assign(toast.style, { padding: '.75rem 1rem', width: 'fit-content', background: style.bg, color: style.fg,
        border: style.border, boxShadow: style.shadow, borderRadius: radii[choice(tab + 'corners', defaults.corner)] });
      if (place !== 'inline') {
        toast.style.position = 'fixed'; toast.style[place] = '1rem'; toast.style.zIndex = '101';
      }
      host.appendChild(toast);
      // Stays for: the stored whole seconds (2–10) when set, else the 3-second runtime default.
      var stays = field(tab + 'stays-for').querySelector('input'), seconds = Number(stays && stays.value);
      toast.setAttribute('data-stays-ms', String(seconds >= 2 && seconds <= 10 ? seconds * 1000 : 3000));
      timer = window.setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); },
        Number(toast.getAttribute('data-stays-ms')));
    });
    var playing = [];
    inspector.action('replay-motion', function () {
      playing.forEach(function (a) { a.cancel(); });
      playing = [];
      var tab = ${jsonForScriptTag(motion)};
      if (field(tab + 'respect-reduce-motion-on-phones').querySelector('input').checked &&
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var frame = document.querySelector('.tm-canvas-frame');
      var screen = frame && frame.contentDocument && frame.contentDocument.querySelector('[data-lg-section]');
      var sample = screen || field(tab + 'btns-5');
      var timing = { duration: ${jsonForScriptTag(MOTION_SPEED_MS)}[choice(tab + 'speed', 'normal')], easing: 'ease-out' };
      function play(node, name, transforms) {
        if (node && node.animate && name !== 'none') playing.push(node.animate(
          [{ opacity: 0, transform: transforms[name] }, { opacity: 1, transform: 'none' }], timing));
      }
      play(sample, choice(tab + 'change-to-the-next-screen', 'fade'), ${jsonForScriptTag(MOTION_SCREEN_FROM)});
      Array.prototype.forEach.call(screen ? screen.querySelectorAll('[data-component-type]') : sample.querySelectorAll('button'),
        function (part) { play(part, choice(tab + 'how-parts-appear', 'fade_up'), ${jsonForScriptTag(MOTION_ENTER_FROM)}); });
    });
  }());`;
}

function themeLibraryClientScript(): string {
  // Keep the immutable code templates separate from saved D1 records, including records copied from a built-in.
  const builtins = Object.values(FRAME_TEMPLATES).map(({ id, label, defaults }) => ({ id, label, defaults }));
  return `(function () {
    var inspector = window.__LG_INSPECTOR__;
    var templatesPage = document.querySelector('[data-insp-entry="theme-templates"]');
    var libraryPage = document.querySelector('[data-insp-entry="theme-library"]');
    if (!inspector || !(templatesPage || libraryPage)) return;
    ${THEME_LIBRARY_ACTIONS}
    ${themeToApplySnippet()}
    var templates = ${jsonForScriptTag(templateTab)}, assignment = ${jsonForScriptTag(thisFunnel)};
    var library = ${jsonForScriptTag(library)}, preview = ${jsonForScriptTag(preview)};
    var api = '/api/admin/leadgen', builtin = ${jsonForScriptTag(builtins)};
    var savedTemplates = [], themes = [], quotes = [], selectedTheme = '', quiz, funnel, version;
    var templateScope, themeScope, previewFunnel, device = 'Phone', epoch = 0, previewEpoch = 0;
    var loaded = '', boundTarget = '', paintedTarget = '', pendingRead, modal;
    function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
    function select(id) { return field(id).querySelector('select'); }
    function readBoot(id) {
      var node = document.getElementById(id);
      return node ? JSON.parse(node.textContent || '{}') : {};
    }
    function param(name, source) {
      var found = (source || '').match(new RegExp('[?&#]' + name + '=([^&#]*)'));
      return found ? decodeURIComponent(found[1]) : '';
    }
    function target() {
      var boot = readBoot('lg-quote-data'), board = readBoot('lg-board-data'), location = window.location || {};
      var carried = param('funnel', location.hash) || param('funnel', location.search);
      var root = document.querySelector('[data-insp-root]');
      var quote = boot.quote_public_id || board.quote_public_id || root.getAttribute('data-insp-quote-id') || '';
      return { quote: quote, funnel: carried || boot.funnel_public_id || '',
        version: param('variant', location.search) || (carried && carried !== boot.funnel_public_id ? '' : boot.selected_variant) || '' };
    }
    function sameId(a, b) { return a != null && b != null && String(a) === String(b); }
    function byId(rows, id) { return rows.find(function (r) { return sameId(r.public_id, id) || sameId(r.id, id); }); }
    function request(path, method, body, revision) {
      var headers = body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' };
      if (revision) headers['If-Match'] = revision;
      if (body && body.dry_run) headers['X-Look-Version'] = '1'; // asks for the revision to send back
      return libraryRequest(api + path, { method: method || 'GET', credentials: 'same-origin',
        headers: headers, body: body === undefined ? undefined : JSON.stringify(body) });
    }
    function status(page, text) {
      var out = page.querySelector('[data-theme-screen-status]');
      if (!out) {
        out = document.createElement('p'); out.setAttribute('role', 'status'); out.setAttribute('data-theme-screen-status', '');
        page.appendChild(out);
      }
      out.textContent = text || ''; out.hidden = !text;
    }
    function options(input, items, current, empty) {
      input.textContent = '';
      function add(value, label, kept) {
        var opt = document.createElement('option'); opt.value = value; opt.textContent = label;
        if (kept) { opt.disabled = true; opt.setAttribute('data-insp-custom-kept', ''); opt.setAttribute('title', value); }
        input.appendChild(opt);
      }
      add('', empty);
      items.forEach(function (row) { add(String(row[0]), row[1]); });
      if (current && !items.some(function (row) { return sameId(row[0], current); })) add(String(current), 'Custom (kept)', true);
      input.value = current == null ? '' : String(current);
    }
    function chips(id, value, disabled) {
      Array.prototype.forEach.call(field(id).querySelectorAll('[data-insp-option]'), function (button) {
        var label = button.getAttribute('data-insp-option');
        button.setAttribute('aria-pressed', String(label === value));
        button.disabled = label === disabled;
      });
    }
    function publish(name, rows) {
      inspector.readonly(name, function () { return { rows: rows }; });
    }
    function addButton(parent, caption, run) {
      var button = document.createElement('button');
      button.type = 'button'; button.className = 'btn btn-sm btn-outline'; button.textContent = caption;
      button.addEventListener('click', run); parent.appendChild(button);
    }
    function repaint(page) {
      if (page === templatesPage) { if (savedTemplates.length) paintTemplates(); } else if (themes.length) paintLibrary();
    }
    function safe(page, run) {
      if (page.themeScreenBusy) return;
      page.themeScreenBusy = 1;
      var generation = epoch;
      return Promise.resolve(pendingRead).then(function () {
        if (page.hidden || generation !== epoch) return;
        if (boundTarget !== JSON.stringify(target())) return loadPage(page, false);
        return run();
      }).catch(function (error) {
        if (generation === epoch) {
          status(page, error.message || 'Could not complete the change.');
          if (page === templatesPage) paintTemplates(); else paintLibrary();
        }
      }).then(function () { page.themeScreenBusy--; });
    }
    // A press that writes. prepare runs at the press: it copies what was chosen and gives the job, or nothing. The job is
    // always sent, whatever is opened or chosen since. pick: a menu can be used again while its last choice is still on its
    // way; the choices then go out one after the other. identity: what the press belongs to, when the page behind it
    // could not be read again.
    function send(page, prepare, pick, identity) {
      if (page.themeScreenBusy && (pick === undefined || page.themeScreenPick === pick)) return;
      if (!identity && !paintedTarget && pendingRead) {
        return pendingRead.then(function () { if (paintedTarget && !page.hidden) return send(page, prepare, pick); });
      }
      if ((identity || paintedTarget) !== JSON.stringify(target())) return loadPage(page, false);
      function failed(error) {
        status(page, error.message || 'Could not complete the change.');
        // Opening the page again clears its line. This one still has to be read.
        if (page.hidden) page.themeScreenNote = error.message || 'Could not complete the change.';
        else repaint(page);
      }
      var job;
      try { job = prepare(); } catch (error) { failed(error); return; }
      if (!job) return;
      page.themeScreenBusy = (page.themeScreenBusy || 0) + 1;
      page.themeScreenPick = pick;
      return pageWrites().enqueue(job).catch(failed).then(function () { page.themeScreenBusy--; });
    }
    function templateName(id) { var tpl = byId(savedTemplates, id); return tpl && tpl.name; }
    function numberLabel(count, unit) { return count + ' ' + unit + (count === 1 ? '' : 's'); }
    function paintTemplates() {
      var uses = select(templates + 'this-funnel-uses'), defaultSelect = select(templates + 'default-for-new-funnels-in-this-quiz');
      var opts = savedTemplates.map(function (tpl) { return [tpl.id, tpl.name]; });
      var perVersion = templateScope === 'This version only';
      var pointer = perVersion && version ? version.frame_template_id : funnel && funnel.frame_template_id;
      var fallback = templateName(perVersion && funnel && funnel.frame_template_id) || templateName(quiz && quiz.default_template_id);
      var global = savedTemplates.find(function (tpl) { return tpl.is_default; });
      options(uses, opts, pointer, 'Inherited' + (fallback || global ? ' · ' + (fallback || global.name) : ''));
      uses.disabled = !funnel;
      var chosenDefault = byId(savedTemplates, quiz && quiz.default_template_id);
      options(defaultSelect, opts, chosenDefault ? chosenDefault.id : quiz && quiz.default_template_id, 'Use the global default');
      defaultSelect.disabled = !quiz;
      chips(templates + 'apply-dialog/apply-to', templateScope, version ? '' : 'This version only');
      // Migration 0049 reserves IDs 1–6 for the built-ins. Copies receive new record IDs.
      var own = savedTemplates.filter(function (tpl) { return tpl.id > 6; });
      publish('Saved template usage', own.map(function (tpl) {
        var counts = tpl.used_by;
        return [tpl.name, counts ? numberLabel(counts.funnels, 'funnel') + ' · ' + numberLabel(counts.versions, 'version') : ''];
      }));
      var savedList = field(templates + 'saved-templates').querySelectorAll('li');
      own.forEach(function (tpl, i) {
        if (!savedList[i]) return;
        ['Rename', 'Copy', 'Delete'].forEach(function (label) {
          addButton(savedList[i], label, function () {
            send(templatesPage, function () {
              var path = '/frame-template-records/' + encodeURIComponent(tpl.public_id);
              if (label === 'Copy') return function () { return request(path + '/duplicate', 'POST').then(refresh); };
              if (label === 'Rename') {
                var name = window.prompt('New template name', tpl.name);
                if (!name || name === tpl.name) return;
                return function () { return request(path, 'PATCH', { name: name }).then(refresh); };
              }
              if (!window.confirm('Delete ' + tpl.name + '?')) return;
              return function () { return request(path, 'DELETE').then(refresh); };
            });
          });
        });
      });
      publish('Built-in page templates', builtin.map(function (tpl) { return [tpl.label]; }));
      var builtList = field(templates + 'built-in-templates').querySelectorAll('li');
      builtin.forEach(function (tpl, i) {
        if (builtList[i]) addButton(builtList[i], 'Copy', function () { send(templatesPage, function () {
          var name = window.prompt('Name the saved copy', tpl.label + ' (copy)');
          if (name) return function () { return request('/frame-template-records', 'POST', { name: name, frame_json: tpl.defaults }).then(refresh); };
        }); });
      });
    }
    // L8b-15's apply dialog previews the same target/body that is subsequently confirmed.
    function applyTemplate(value) {
      if (!funnel || (templateScope === 'This version only' && !version)) return;
      var scoped = templateScope === 'This version only';
      var pointer = scoped ? version.frame_template_id : funnel.frame_template_id;
      var next = value === '' ? null : Number(value);
      // While an earlier choice is on its way, what the page shows is not what will be stored.
      if (!templatesPage.themeScreenBusy && ((pointer == null && next === null) || sameId(pointer, next))) return;
      var body = { template_id: next }, identity = JSON.stringify(target()), scope = templateScope, fid = funnel.public_id;
      var label = templateName(next) || 'the inherited template';
      if (scoped) { body.scope = 'variant'; body.variant_id = version.public_id; }
      var path = '/funnels/' + encodeURIComponent(fid) + '/apply-template';
      return function () { return request(path, 'POST', Object.assign({}, body, { dry_run: true })).then(function (draft) {
        if (!window.confirm(['Apply ' + label + ' to ' + scope.toLowerCase() + '?'].concat(draft.confirmations || []).join('\\n'))) return;
        // The way back waits in this tab before the press goes out, where the Layout view looks for it after a reload.
        var key = 'lg-tpl-apply-undo', earlier = null;
        try { earlier = window.sessionStorage.getItem(key); } catch (e) { /* no storage: the button below still holds it */ }
        function park(value) {
          try { if (value) window.sessionStorage.setItem(key, value); else window.sessionStorage.removeItem(key); } catch (e) { /* as above */ }
        }
        if (draft.undo_after) park(JSON.stringify({ funnel: fid, undo: draft.undo_after, unsure: true }));
        function offerUndo(text, undo, failed) {
          return Promise.resolve(refresh()).catch(function (e) { if (!failed) throw e; }).then(function () {
            if (templatesPage.hidden || JSON.stringify(target()) !== identity) return;
            if (text) status(templatesPage, text);
            if (undo) addButton(templatesPage.querySelector('[data-theme-screen-status]'), 'Undo', function () {
              send(templatesPage, function () { return function () {
                return request(path, 'POST', { undo: undo }).then(function () { park(null); return refresh(); });
              }; }, undefined, identity);
            });
          });
        }
        return request(path, 'POST', body, draft.revision).then(function (saved) {
          if (draft.undo_after) park(null);
          return offerUndo(saved && saved.undo && 'Template applied. ', saved && saved.undo);
        }, function (error) {
          if (error.refused) { park(earlier); throw error; }
          // The page may not be readable now either; the sentence and the way back stand all the same.
          return offerUndo('The answer did not arrive, so the template may or may not be applied. ', draft.undo_after, true);
        });
      }).finally(function () { repaint(templatesPage); }); };
    }
    function saveFrame(ctx) {
      if (!funnel) throw new Error('Choose a funnel first.');
      var name = window.prompt('Name this template (up to 60 characters)', '');
      if (!name) return;
      var draft = ctx.owner === 'frame' ? inspector.collect(ctx.record) :
        inspector.collectOwners().find(function (entry) { return entry.owner === 'frame'; });
      var fid = funnel.public_id;
      return function () { return request('/funnels/' + encodeURIComponent(fid) + '/frame').then(function (data) {
        // Same sparse draft as currentEffectiveFrameForDraft in quotes-tabs/templates.ts.
        // This includes the inspector's unsaved scalars and list rows.
        var frame = Object.assign({}, draft ? draft.record : data.frame_config);
        if (!frame.template && data.effective_frame) frame.template = data.effective_frame.template;
        frame.version = 1;
        return request('/frame-template-records', 'POST', { name: name, frame_json: frame }).then(refresh);
      }); };
    }
    function selectedThemeId() {
      var overrides = themeScope === 'This version only' && version && version.frame_overrides_json;
      return overrides && overrides.theme_id || (funnel && funnel.theme_json && funnel.theme_json.theme_id) || '';
    }
    // The quote editor beside this screen holds the same version's own settings: tell it what they are now.
    var themed;
    function versionThemed(vid, before, after) {
      themed = { version: vid, before: before, after: after };
      if (typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('lg:version-themed', { detail: themed }));
    }
    // The answer to a version's save got lost: read whether it was stored.
    function versionHolds(qid, fid, vid, look, tries) {
      return request('/quotes/' + encodeURIComponent(qid)).then(function (latest) {
        return JSON.stringify(byId(byId(latest.funnels, fid).variants, vid).frame_overrides_json || {}) === JSON.stringify(look);
      }, function (error) {
        if (tries < 2) throw error;
        return new Promise(function (again) { setTimeout(again, 1500); }).then(function () { return versionHolds(qid, fid, vid, look, tries - 1); });
      });
    }
    // The press keeps the funnel, the version and the scope. The job it gives puts a theme on exactly those.
    function themeAssignment() {
      if (!funnel) return;
      var isVersion = themeScope === 'This version only', qid = quiz.public_id;
      var fid = funnel.public_id, vid = version && version.public_id;
      if (isVersion && !vid) return;
      return function (id, inline) {
      var written = false;
      // PUT /variants/:id replaces its override object. Re-read and retain the other override groups.
      return request('/quotes/' + encodeURIComponent(qid)).then(function (latest) {
        var f = byId(latest.funnels, fid);
        if (!f) throw new Error('The selected funnel is no longer available.');
        if (isVersion) {
          var v = byId(f.variants, vid);
          if (!v) throw new Error('The selected version is no longer available.');
          var current = v.frame_overrides_json || {};
          if ((current.theme_id || '') === id) return;
          var overrides = Object.assign({}, current);
          if (id) overrides.theme_id = id; else delete overrides.theme_id;
          versionStep(api + '/quotes/' + encodeURIComponent(qid), vid, v.frame_overrides_json || null);
          written = true;
          return request('/variants/' + encodeURIComponent(vid), 'PUT', {
            frame_overrides_json: overrides
          }).catch(function (error) {
            if (error.refused) throw error;
            return versionHolds(qid, fid, vid, overrides, 3).then(function (stored) { if (!stored) throw error; });
          }).then(function () { versionThemed(vid, v.frame_overrides_json || null, overrides); });
        }
        var theme = id ? { theme_id: id } : (inline || {});
        if (JSON.stringify(f.theme_json || {}) === JSON.stringify(theme)) return;
        if (f.theme_json && !f.theme_json.theme_id &&
          !window.confirm('Replace the inline theme of ' + f.funnel_name + '?')) return;
        return themeToApply('/api/admin/leadgen/funnels/' + encodeURIComponent(fid) + '/theme', id, theme).then(function (chosen) {
          if (!chosen) return;
          written = true;
          if (inspector.assignFunnelTheme) return inspector.assignFunnelTheme(fid, chosen);
          return request('/funnels/' + encodeURIComponent(fid) + '/theme', 'PUT', { theme_json: chosen });
        });
      }).then(refresh).then(function () {
        if (!written) return;
        var step = themeStep;
        status(libraryPage, 'Theme applied.' + step.note);
        offerUndo(libraryPage.querySelector('[data-theme-screen-status]'), step, function () {
          if (isVersion) versionThemed(vid, themed.after, themed.before);
          return Promise.resolve(!isVersion && inspector.acceptFunnelTheme && inspector.acceptFunnelTheme(fid, step.body.theme_json))
            .then(refresh).then(function () { status(libraryPage, 'Undone.'); });
        });
      });
      };
    }
    function inventory() {
      return quotes.reduce(function (rows, quote) {
        return rows.concat(quote.funnels.map(function (f) { return { quote: quote, funnel: f }; }));
      }, []).sort(function (a, b) {
        return a.quote.quote_name.localeCompare(b.quote.quote_name) || a.funnel.funnel_name.localeCompare(b.funnel.funnel_name);
      });
    }
    function themeName(id) { var theme = byId(themes, id); return theme ? theme.name : id ? 'Custom (kept)' : ''; }
    function sourceTheme(f) {
      var first = f.variants.find(function (v) { return v.status === 'active'; }) || f.variants[0];
      var overrides = first && first.frame_overrides_json || {};
      return overrides.theme_id ? { theme_id: overrides.theme_id } : f.theme_json;
    }
    function previewSource(id) {
      return inventory().find(function (item) { return sameId(item.funnel.public_id, id); });
    }
    function paintLibrary() {
      var items = inventory();
      var opts = themes.map(function (t) { return [t.id, t.name]; });
      var picker = select(assignment + 'theme');
      options(picker, opts, themeScope === 'This version only' ? version && version.frame_overrides_json && version.frame_overrides_json.theme_id : selectedThemeId(),
        themeScope === 'This version only' ? 'Inherit funnel theme' : funnel && funnel.theme_json && !funnel.theme_json.theme_id ? 'Own theme' : 'Base design');
      picker.disabled = !funnel;
      chips(assignment + 'applies-to', themeScope, version ? '' : 'This version only');
      // Same active-funnel/active-version scan and winning theme as ui-theme-manager.ts:279–309.
      var use = new Map();
      items.forEach(function (item) {
        var f = item.funnel;
        if (f.status !== 'active') return;
        f.variants.filter(function (v) { return v.status === 'active'; }).sort(function (a, b) {
          return a.variant_label.localeCompare(b.variant_label) || a.id - b.id;
        }).forEach(function (v, i) {
          var id = v.frame_overrides_json && v.frame_overrides_json.theme_id || (f.theme_json && f.theme_json.theme_id);
          if (!id) return;
          var count = use.get(id) || { funnels: new Set(), live: false };
          count.funnels.add(f.public_id); count.live = count.live || i === 0; use.set(id, count);
        });
      });
      publish('Saved theme usage', themes.map(function (t) {
        var usage = use.get(t.id);
        return [t.name, usage ? numberLabel(usage.funnels.size, 'funnel') : '—', usage ? usage.live ? 'Live' : 'A/B' : 'Draft'];
      }));
      var table = field(library + 'saved-themes').querySelector('tbody').children;
      themes.forEach(function (t, i) {
        if (!table[i]) return;
        var name = table[i].querySelector('td'); name.textContent = '';
        addButton(name, t.name, function () { openRecord(t.id); });
      });
      options(select(preview + 'preview-this-funnel-in'), items.map(function (item) {
        return [item.funnel.public_id, item.quote.quote_name + ' · ' + item.funnel.funnel_name];
      }), previewFunnel, 'Choose a saved funnel…');
      publish('Saved funnels for preview', items.map(function (item) {
        var f = item.funnel, source = sourceTheme(f);
        return [f.funnel_name, themeName(source && source.theme_id) || (source ? 'Own theme' : 'Base design')];
      }));
      var rows = field(preview + 'saved-funnels').querySelectorAll('li');
      items.forEach(function (item, i) {
        if (!rows[i]) return;
        var label = rows[i].textContent;
        rows[i].textContent = '';
        addButton(rows[i], label, function () { choosePreview(item.funnel.public_id); });
      });
      chips(preview + 'show-on', device);
    }
    function choosePreview(id) {
      previewFunnel = id;
      select(preview + 'preview-this-funnel-in').value = id;
      var holder = field(preview + 'show-on'), generation = ++previewEpoch;
      var frame = holder.querySelector('iframe');
      if (frame) holder.removeChild(frame);
      var source = previewSource(id);
      if (!source || !version) return;
      // Preview the open version's sections using the chosen funnel's theme. The override is render-only.
      var other = Object.assign({}, version.frame_overrides_json);
      delete other.theme_id; delete other.theme;
      var body = { mode: 'section', viewport: device === 'Phone' ? 'mobile' : 'desktop',
        draft_theme: sourceTheme(source.funnel), draft_frame_overrides: other };
      var site = document.getElementById('lg-site-select');
      if (site && site.value) body.site_id = site.value;
      return request('/variants/' + encodeURIComponent(version.public_id) + '/preview', 'POST', body).then(function (data) {
        if (generation !== previewEpoch) return;
        if (!data.preview || !data.preview.section_count) { status(libraryPage, 'This funnel has no section to preview.'); return; }
        frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-same-origin');
        frame.setAttribute('title', 'Live theme preview'); frame.style.width = device === 'Phone' ? '390px' : '1280px';
        frame.style.maxWidth = '100%'; frame.style.height = '420px';
        frame.setAttribute('srcdoc', '<!doctype html><meta charset="utf-8"><style>' + data.preview.css + '</style>' + data.preview.html);
        holder.appendChild(frame);
      }).catch(function (error) { if (generation === previewEpoch) status(libraryPage, error.message); });
    }
    function openRecord(id) {
      var t = byId(themes, id);
      if (!t || libraryPage.hidden || (selectedTheme === id && !libraryPage.hidden)) return;
      if (inspector.changes().length) { status(libraryPage, 'Save your changes before opening another theme.'); return; }
      inspector.populate('theme-library', t, { owner: 'theme' });
    }
    function closeDialog() { if (modal && modal.parentNode) modal.parentNode.removeChild(modal); modal = null; }
    // Reuse the actual quote-editor dialogs for A/B. Their fork, allocation, preflight and save rules live there.
    function nativeDialog(page, tab, selector, candidate) {
      var t = target(), generation = epoch;
      if (!quiz || !funnel) throw new Error('Choose a funnel first.');
      closeDialog();
      var url = '/admin/leadgen/quotes/' + encodeURIComponent(quiz.public_id) + '/edit?variant=' +
        encodeURIComponent(version && version.public_id || '') + '#tab=' + tab + '&funnel=' + encodeURIComponent(funnel.public_id);
      var local = document.querySelector(selector);
      function invoke(doc, button) {
        if (!doc || !button || button.disabled) return false;
        if (candidate) {
          var picker = doc.getElementById('lg-theme-preset-select'); if (!picker) return false;
          picker.value = candidate; if (picker.value !== candidate) return false;
        }
        button.click(); return true;
      }
      if (local && !local.closest('[hidden], .lg-hidden, [data-insp-root]') && invoke(document, local)) return;
      modal = document.createElement('dialog'); page.appendChild(modal);
      var opened = modal;
      function current() { return modal === opened && generation === epoch && JSON.stringify(target()) === JSON.stringify(t); }
      function done() { closeDialog(); if (!page.hidden) refresh(); }
      addButton(modal, 'Close', done);
      modal.addEventListener('cancel', done);
      var frame = document.createElement('iframe'); frame.setAttribute('title', tab === 'templates' ? 'Page templates' : 'Theme test');
      frame.style.width = 'min(80vw, 1100px)'; frame.style.height = '72vh';
      frame.addEventListener('load', function ready() {
        if (!current()) return;
        var doc = frame.contentDocument, button = doc && doc.querySelector(selector);
        if (invoke(doc, button)) { frame.removeEventListener('load', ready); return; }
        if (!button || !window.MutationObserver) return;
        var observer = new window.MutationObserver(function () {
          if (!current() || invoke(doc, button)) observer.disconnect();
        });
        observer.observe(button.parentNode, { attributes: true, childList: true, subtree: true });
      });
      frame.src = url; modal.appendChild(frame);
      if (modal.showModal) modal.showModal(); else modal.setAttribute('open', '');
    }
    function fetchQuotes(current, page) {
      return request('/quotes?page_size=100&page=' + page).then(function (result) {
        // The quote detail already includes its funnels and versions. Reuse the open quiz without another read.
        return Promise.all(result.items.map(function (item) {
          return current && current.public_id === item.public_id ? current : request('/quotes/' + encodeURIComponent(item.public_id));
        })).then(function (rows) {
          return result.paging.has_next ? fetchQuotes(current, page + 1).then(function (more) { return rows.concat(more); }) : rows;
        });
      });
    }
    function loadPage(page, force) {
      var t = target(), key = JSON.stringify([page === templatesPage ? 'templates' : 'library', t]);
      if (loaded === key && !force) return pendingRead;
      loaded = key;
      var generation = ++epoch; ++previewEpoch; boundTarget = '';
      status(page, page.themeScreenNote || '');
      page.themeScreenNote = '';
      var quote = t.quote ? request('/quotes/' + encodeURIComponent(t.quote)) : Promise.resolve(null);
      var load = page === templatesPage ? Promise.all([quote, request('/frame-template-records')]) :
        Promise.all([quote, request('/themes'), quote.then(function (q) { return fetchQuotes(q, 1); })]);
      pendingRead = load.then(function (result) {
        if (generation !== epoch || JSON.stringify(target()) !== JSON.stringify(t)) return;
        boundTarget = paintedTarget = JSON.stringify(t);
        quiz = result[0];
        if (page === libraryPage) {
          themes = result[1].items; quotes = result[2];
          if (!quiz && t.funnel) quiz = quotes.find(function (q) { return byId(q.funnels, t.funnel); });
        } else savedTemplates = result[1].items;
        funnel = quiz && (byId(quiz.funnels, t.funnel || quiz.default_funnel_id) ||
          (!t.funnel && quiz.funnels.length === 1 ? quiz.funnels[0] : null));
        version = funnel && (t.version ? byId(funnel.variants, t.version) :
          funnel.variants.find(function (v) { return v.status === 'active'; }));
        if (!force || !version) {
          templateScope = version ? 'This version only' : 'All versions of this funnel';
          themeScope = version && version.frame_overrides_json && version.frame_overrides_json.theme_id ? 'This version only' : 'All versions';
        }
        if (page === templatesPage) paintTemplates();
        else paintLibrary();
      }).catch(function (error) {
        if (generation !== epoch) return;
        loaded = ''; status(page, error.message || 'Could not load the saved records.');
      });
      return pendingRead;
    }
    function refresh() {
      var page = templatesPage && !templatesPage.hidden ? templatesPage : libraryPage;
      // Nobody looks at it: opening it reads the records again.
      if (page && page.hidden) return Promise.resolve();
      if (page && inspector.lookSaves && inspector.lookSaves.stopped()) {
        status(page, 'Saved.');
        return Promise.resolve();
      }
      return page && loadPage(page, true);
    }
    function changed(id, page, fn) {
      var input = select(id);
      input.addEventListener('change', function () {
        var value = input.value;
        if (input.disabled) return;
        if (fn === choosePreview) safe(page, function () { return fn(value); });
        else send(page, function () { return fn(value); }, id + ' ' + value);
      });
    }
    if (templatesPage) {
      changed(templates + 'this-funnel-uses', templatesPage, applyTemplate);
      changed(templates + 'default-for-new-funnels-in-this-quiz', templatesPage, function (value) {
        if (!quiz) return;
        var row = byId(savedTemplates, value);
        if (!templatesPage.themeScreenBusy && (row ? row.public_id === quiz.default_template_id : !quiz.default_template_id)) return;
        var path = '/quotes/' + encodeURIComponent(quiz.public_id);
        return function () { return request(path, 'PATCH', { default_template_id: row ? row.id : null }).then(refresh); };
      });
      inspector.action('frame-template-scope', function (ctx) { templateScope = ctx.caption; paintTemplates(); });
      inspector.action('frame-template-dialog', function (ctx) {
        if (ctx.caption !== 'Apply a template…' && ctx.caption !== 'Test two templates (A/B)…') {
          send(templatesPage, function () { return saveFrame(ctx); });
          return;
        }
        safe(templatesPage, function () {
          if (ctx.caption === 'Apply a template…') return nativeDialog(templatesPage, 'templates', '#lg-tpl-apply-btn');
          return nativeDialog(templatesPage, 'templates', '#lg-tpl-ab-btn');
        });
      });
    }
    if (libraryPage) {
      var nameId = library + 'theme-name';
      // The Theme select's bound action. The existing assignment routes write only the theme_id pointer:
      // PUT /funnels/:id/theme {theme_json:{theme_id}} for all versions, frame_overrides_json.theme_id for one.
      function assignSavedTheme(ctx) {
        var value = ctx && ctx.value != null ? String(ctx.value) : select(assignment + 'theme').value;
        if (!value && themeScope === 'All versions' && funnel && funnel.theme_json && !funnel.theme_json.theme_id) return;
        var assign = themeAssignment();
        return assign && function () { return assign(value); };
      }
      inspector.action('assign-saved-theme', function (ctx) {
        var value = ctx && ctx.value != null ? String(ctx.value) : select(assignment + 'theme').value;
        return send(libraryPage, function () { return assignSavedTheme({ value: value }); }, assignment + 'theme ' + value);
      });
      changed(assignment + 'theme', libraryPage, function (value) { return assignSavedTheme({ value: value }); });
      changed(preview + 'preview-this-funnel-in', libraryPage, choosePreview);
      inspector.action('theme-assignment-scope', function (ctx) { themeScope = ctx.caption; paintLibrary(); });
      inspector.action('theme-preview-device', function (ctx) { device = ctx.caption; paintLibrary(); choosePreview(previewFunnel); });
      inspector.action('use-preview-theme', function () { send(libraryPage, function () {
        var source = previewSource(previewFunnel);
        if (!source) throw new Error('Choose a saved funnel to preview first.');
        var theme = sourceTheme(source.funnel), assign = themeAssignment();
        if (!assign) return;
        if (themeScope === 'This version only' && !(theme && theme.theme_id)) return function () {
          return saveFunnelTheme(source.funnel.public_id, source.funnel.funnel_name).then(function (item) {
            if (item) return assign(item.id);
          });
        };
        return function () { return assign(theme && theme.theme_id || '', theme); };
      }); });
      inspector.action('funnel-theme-library', function (ctx) {
        if (ctx.caption === 'Save as a new theme') {
          send(libraryPage, function () {
            if (!funnel) throw new Error('Choose a funnel first.');
            var fid = funnel.public_id, name = funnel.funnel_name;
            return function () { return saveFunnelTheme(fid, name).then(function (item) {
              if (item) return refresh().then(function () { openRecord(item.id); });
            }); };
          });
          return;
        }
        safe(libraryPage, function () {
          if (!funnel) throw new Error('Choose a funnel first.');
          closeDialog(); modal = document.createElement('dialog'); libraryPage.appendChild(modal);
          var picker = document.createElement('select'); picker.setAttribute('aria-label', 'Theme to test');
          options(picker, themes.map(function (t) { return [t.id, t.name]; }), '', 'Choose a theme…'); modal.appendChild(picker);
          addButton(modal, 'Test', function () { if (picker.value) safe(libraryPage, function () { nativeDialog(libraryPage, 'themes', '#lg-theme-ab-this', picker.value); }); });
          addButton(modal, 'Cancel', closeDialog);
          if (modal.showModal) modal.showModal(); else modal.setAttribute('open', '');
        });
      });
      inspector.action('edit-theme-library', function (ctx) {
        var button = ctx.caption === 'New theme' && document.getElementById('tm-new-theme');
        if (button) { button.click(); return; }
        var selected = selectedTheme;
        var entered = ctx.caption === 'Rename' && field(nameId).querySelector('input').value;
        send(libraryPage, function () {
          var id = selected, record = byId(themes, id), path = '/themes/' + encodeURIComponent(id);
          if (ctx.caption === 'New theme') {
            var blank = { name: 'New theme', roles: { brand_primary: '#1B3A5C', accent: '#2E6BB0', page_bg: '#FFFFFF',
              card: '#FFFFFF', text: '#1A1F36', success: '#0E7C3A', error: '#B23A2C' },
              typography: { headline_font: 'Newsreader', body_font: 'Inter', base_px: 16 },
              controls: { field_height: 'medium', button_size: 'm', corners: 'rounded' } };
            return function () { return createLibraryTheme(blank).then(function (item) { return refresh().then(function () { openRecord(item.id); }); }); };
          }
          if (!record) throw new Error('Choose a saved theme first.');
          if (ctx.caption === 'Rename') {
            var name = entered;
            if (name === record.name) { field(nameId).querySelector('input').focus(); return; }
            return function () { return request(path, 'PATCH', { name: name }).then(refresh); };
          }
          if (ctx.caption === 'Copy') return function () { return readLibraryTheme(id).then(function (source) {
            var name = source.name + ' (copy)';
            if (name.length > 80) name = window.prompt('Name the copy (up to 80 characters)', source.name.slice(0, 73) + ' (copy)');
            return name && createLibraryTheme(Object.assign({}, source, { name: name }));
          }).then(function (item) { if (item) return refresh().then(function () { openRecord(item.id); }); }); };
          if (window.confirm('Delete ' + record.name + '?')) return function () { return request(path, 'DELETE').then(function () {
            if (inspector.lookSaves && inspector.lookSaves.themeDeleted) inspector.lookSaves.themeDeleted(id);
            if (selectedTheme === id) selectedTheme = '';
            return refresh().then(function () {
              if (!libraryPage.hidden) inspector.populate('theme-library', themes[0] || {}, { owner: 'theme' });
            });
          }); };
        });
      });
      inspector.on('populate', function () {
        if (libraryPage.hidden) return;
        // The owner record, including id, is supplied by the saved-theme name binding's host.
        var button = document.querySelector('[data-tm-delete-theme]');
        if (!selectedTheme && button) selectedTheme = button.getAttribute('data-tm-delete-theme');
      });
      var open = inspector.populate;
      inspector.populate = function (entry, record, target) {
        if (entry === 'theme-library' && record && target && target.owner === 'theme') selectedTheme = record.id || '';
        return open.apply(inspector, arguments);
      };
    }
    inspector.on('populate', function () {
      var page = templatesPage && !templatesPage.hidden ? templatesPage : libraryPage && !libraryPage.hidden ? libraryPage : null;
      if (!page) { loaded = ''; ++epoch; ++previewEpoch; return; }
      if (typeof fetch !== 'function') return;
      var previous = loaded;
      loadPage(page, false);
      if (previous && previous === loaded) {
        if (page === templatesPage && savedTemplates.length) paintTemplates();
        if (page === libraryPage && themes.length) paintLibrary();
      }
    });
  }());`;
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
    // The page draws the card's column only for a choice somebody made (frames.ts hasQuestionCardChoice): on the funnel, or
    // in the saved template it uses. A built-in template's own value is no choice, so it isn't shown as one.
    var cardUnset = el('p', 'Not set: the template decides.');
    cardUnset.className = 'form-help';
    cardUnset.setAttribute('data-card-unset', '');
    cardUnset.hidden = true;
    card.appendChild(cardUnset);
    function cardStored() { return !!card.querySelector('[data-insp-option][aria-pressed="true"]'); }
    // Whether that saved template holds a card value of its own: undefined until its record is read.
    var templateCard = {};
    function savedTemplate() {
      function boot(id) { var node = document.getElementById(id); return node ? JSON.parse(node.textContent || '{}') : {}; }
      var carried = /[#&]funnel=([^&]*)/.exec(window.location.hash || '');
      var id = carried ? decodeURIComponent(carried[1]) : boot('lg-quote-data').funnel_public_id;
      var used = (boot('lg-board-data').funnels || []).find(function (item) { return item.public_id === id; });
      var template = used && used.frame_template_id;
      if (template == null) return false;
      if (!(template in templateCard) && typeof fetch === 'function') {
        templateCard[template] = undefined;
        fetch('/api/admin/leadgen/frame-template-records/' + encodeURIComponent(template), { credentials: 'same-origin' })
          .then(function (res) { return res.ok ? res.json() : Promise.reject(); })
          .then(function (row) { templateCard[template] = !!read(row.frame_json, 'section_slot.card'); paintCard(); })
          .catch(function () { delete templateCard[template]; });
      }
      return templateCard[template];
    }
    // The template's value is shown as pressed only where the template holds one itself.
    function paintCard() {
      var chosen = cardStored() || savedTemplate();
      cardUnset.hidden = chosen !== false;
      if (!chosen || cardStored()) return;
      var match = bindings[${jsonForScriptTag(cardControl)}].valueMap.find(function (item) { return item.stored === cardUnset.templateValue; });
      each(card, '[data-insp-option]', function (button) {
        button.setAttribute('aria-pressed', String(!!match && button.getAttribute('data-insp-option') === match.option));
      });
    }
    inspector.on('changes', function () { if (cardStored()) cardUnset.hidden = true; });
    if (card.closest('[data-insp-host]')) {
      var note = el('p', ${jsonForScriptTag(CONFIRM_CARD_ON_SAVE)});
      note.className = 'form-help';
      note.setAttribute('role', 'status');
      note.hidden = true;
      card.appendChild(note);
      inspector.on('changes', function (changes) {
        note.hidden = !card.querySelector('[data-insp-option="None"][aria-pressed="true"]') ||
          !changes.some(function (change) { return change.control === ${jsonForScriptTag(cardControl)}; });
      });
    } else card.addEventListener('click', function (event) {
      if (event.target.closest('[data-insp-option="None"]') && (card.querySelector('[data-insp-option="Card"][aria-pressed="true"]') ||
          !cardUnset.hidden && cardUnset.templateValue === 'card') && !window.confirm(${jsonForScriptTag(REMOVE_QUESTION_CARD)})) {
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
      select.setAttribute('data-insp-colour-pick', '');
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
    // The theme's own colour, not stored: "Theme: Page", not "Page".
    function themeOption(input, path, value) {
      var state = slot(imageId).frameState, option = input.querySelector('[data-insp-absent]');
      return option && option.getAttribute('data-insp-colour') === value && read(state && state.record, path) === undefined && option;
    }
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
        if (id === ${jsonForScriptTag(cardControl)}) {
          cardUnset.templateValue = value;
          paintCard();
          if (!cardStored()) return;
        }
        if (binding.valueMap) {
          var match = binding.valueMap.find(function (item) { return item.stored === value; });
          var old = reset && row.querySelector('[data-insp-custom-kept]');
          if (old) old.parentNode.removeChild(old);
          if (match) each(row, '[data-insp-option]', function (button) {
            button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === match.option));
          });
        } else {
          var input = row.querySelector('[data-insp-input]');
          var themed = themeOption(input, path, value);
          if (input.getAttribute('type') === 'checkbox') input.checked = value === true;
          else input.value = themed ? themed.value : String(value);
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
          var absent = input.querySelector('[data-insp-absent]');
          draft[key] = input.getAttribute('type') === 'checkbox' ? input.checked
            : absent && input.value === absent.value ? absent.getAttribute('data-insp-colour') : input.value;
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
      // Give the V2 preview the extra picks through the same role-path lookup as the built-in roles.
      Object.keys(draft).forEach(function (key) {
        var picked = draft[key];
        if (typeof picked !== 'string' || !/^own_[0-9a-f]{6}$/i.test(picked)) return;
        if (RD.roles.indexOf(picked) < 0) RD.roles.push(picked);
        RD.role_paths[picked] = 'color.' + picked;
        design.color[picked] = '#' + picked.slice(4);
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
    function paintStored() {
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
    }
    inspector.on('populate', function () {
      endMediaPick();
      paintStored();
    });
    // FULL-U3 (SB-6): the frame record arrives after the panel's populate (a secondary owner). Repaint once its
    // inputs hold the stored values, so Back button › Where shows the stored position.
    var storedQueued = false;
    panel.addEventListener('lg:frame-populated', function () {
      if (storedQueued) return;
      storedQueued = true;
      Promise.resolve().then(function () { storedQueued = false; paintStored(); });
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
      function prepareLogoLink(row) {
        // P15: a logo block's link destination (logo_href), written only when this row's value changes.
        var type = row.querySelector('[data-footer-block-type]');
        var input = row.querySelector('[data-footer-logo-href]');
        if (!input) {
          var readBlock = row.frameRead, saved = readBlock(), initial = (saved && saved.logo_href) || '';
          input = el('input'); input.type = 'text'; input.value = initial;
          input.setAttribute('data-footer-logo-href', '');
          var holder = el('label'); holder.setAttribute('data-frame-detail-source', '');
          holder.appendChild(input); row.appendChild(holder);
          input.frameEdit = function () { type.frameEdit(); };
          row.frameRead = function () {
            var value = readBlock();
            if (value && value.type === 'logo' && input.value !== initial) {
              if (input.value.trim()) value.logo_href = input.value.trim(); else delete value.logo_href;
            }
            return value;
          };
        }
        input.parentNode.hidden = !type || type.value !== 'logo';
      }
      function prepareSocialSource(row) {
        var blockType = row.querySelector('[data-footer-block-type]');
        var source = row.querySelector('[data-footer-social-source]');
        if (!source) {
          // frameRead retains untouched fields, even after reordering. Extend this
          // particular row's reader so its source follows the block being edited.
          var readBlock = row.frameRead, block = readBlock();
          var original = block && block.socials_source;
          // The frame renderer treats an omitted source as this block's authored list, even if it is empty.
          var initial = original || 'manual', chosen = original;
          source = el('select'); source.setAttribute('data-footer-social-source', '');
          ['site', 'manual'].forEach(function (key) {
            var option = el('option', key); option.value = key; source.appendChild(option);
          });
          source.value = initial;
          var holder = el('label'); holder.setAttribute('data-frame-detail-source', '');
          holder.appendChild(source); row.appendChild(holder);
          source.frameEdit = function () {
            chosen = source.value === initial ? original : source.value;
            blockType.frameEdit();
          };
          row.frameRead = function () {
            var result = readBlock();
            if (result && result.type === 'socials' && chosen !== undefined) result.socials_source = chosen;
            return result;
          };
        }
        source.parentNode.hidden = blockType.value !== 'socials';
      }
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
          if (list.path === 'footer.blocks') { prepareLogoLink(item); prepareSocialSource(item); }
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
        if (list.path === 'footer.blocks' && selectedRow) {
          var source = selectedRow.querySelector('[data-footer-social-source]');
          if (!source.parentNode.hidden && source.value === 'site') {
            field(${jsonForScriptTag(footer + "social-links-for-this-funnel-when-different-links")}).hidden = true;
          }
        }
      }
      // The slot's frame listener updates its row first, including conditional fields.
      field(id).addEventListener('focusin', function (event) { selectRow(event.target); });
      field(id).addEventListener('click', function (event) {
        var add = event.target.closest('[data-tplbox-add]');
        selectRow(add ? box.children[box.children.length - 1] : event.target);
      });
      field(id).addEventListener('change', function (event) { selectRow(event.target); });
      field(id).addEventListener('input', function (event) { selectRow(event.target); });
      // P15 A3: decorate the rows ("Edit row", footer logo Link / social source) as soon as they are drawn, not only
      // after the first click into the list. The frame record loads after populate, so watch the list itself.
      // Keeps the selected row when it is still in the list.
      function decorateRows() { selectRow(selectedRow && selectedRow.parentNode === box ? selectedRow : null); }
      inspector.on('populate', decorateRows);
      if (window.MutationObserver) new window.MutationObserver(decorateRows).observe(box, { childList: true });
      // FULL-U1 (sweep SB-4): the logos strip's own settings live on the strip, not on a row: with no logo row the
      // list never redraws after the frame record loads, so they are read again whenever their tab is opened.
      if (strip) document.addEventListener('click', function (event) {
        var tab = event.target.closest && event.target.closest('[data-insp-tab-btn]');
        var view = tab && field(id).closest('[data-insp-entry]');
        if (view && view.contains(tab)) setTimeout(decorateRows, 0);
      });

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
    success: "Success", error: "Error", "primary-wash": "Soft fill", text: "Text",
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
      function remember(event) {
        var row = event.target.closest('[data-insp-control]');
        edited.add(row);
        if (!row || event.type !== 'click' || !event.target.closest('[data-insp-option]')) return;
        note(row, '');
        // Content, Full and the number for the computer are one setting: the pick empties the number typed before it.
        if (row.getAttribute('data-insp-control') !== ${jsonForScriptTag(look + "width")}) return;
        var number = field(${jsonForScriptTag(look + "width-on-desktop")}), input = number.querySelector('[data-insp-input]');
        edited.add(number);
        if (!input.value) return;
        input.value = '';
        inspector.onInput(${jsonForScriptTag(look + "width-on-desktop")});
      }
      // What the page draws while the setting is out of force ("In force: 430px on desktop. ...").
      function note(row, text) {
        var line = row.querySelector('[data-insp-in-force]');
        if (!line && !text) return;
        if (!line) {
          line = document.createElement('p');
          line.className = 'form-help';
          line.setAttribute('data-insp-in-force', '');
          row.appendChild(line);
        }
        line.textContent = text;
        line.hidden = !text;
      }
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
          note(row, (state.unmatched.notes || {})[row.getAttribute('data-insp-control')] || '');
          // An absent phone override displays Same, independent of the desktop value.
          if (binding.path.indexOf('mobile.') === 0 || row.querySelector('[data-insp-custom-kept]')) return;
          var value = read(effective, binding.path);
          if (value === undefined) value = read(inherited, binding.path);
          if (value === undefined && binding.path === 'header.brand_name_mode') {
            value = read(effective, 'header.brand_name') === undefined ? 'none' : 'show';
          }
          if (value == null) return;
          if (binding.valueMap) {
            var choice = binding.valueMap.find(function (item) { return item.stored === value; });
            var ownLook = state.unmatched.indexOf(row.getAttribute('data-insp-control')) !== -1; // none of the options
            if (choice) Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (button) {
              // Without a value of its own the setting shows the template's value, and that it follows the template.
              var option = button.getAttribute('data-insp-option');
              button.setAttribute('aria-pressed', String(!ownLook && (option === choice.option ||
                (option === 'Follow the template' && read(state.record, binding.path) === undefined))));
            });
          } else {
            var input = row.querySelector('[data-insp-input]');
            var absent = input.querySelector('[data-insp-absent]');
            if (row.getAttribute('data-insp-type') === 'toggle') input.checked = value === true;
            // The theme's own colour, not stored: "Theme: Page", not "Page".
            else if (absent && absent.getAttribute('data-insp-colour') === value && read(state.record, binding.path) === undefined) input.value = absent.value;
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
        ['counter-total', 'start-offset'].forEach(function (key) {
          field(${jsonForScriptTag(header)} + key).querySelector('[data-insp-input]').disabled = chosenFormat === 'off';
        });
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
      var logoSources = ['site', 'manual', 'none'];
      var logoGroup = field(${jsonForScriptTag(header + "logo")}).querySelector('[role="group"]');
      function logoSourceInput() { return headerSlot.querySelector('[data-frame-key="header.logo_source"]'); }
      function paintLogoSource() {
        if (headerPanel.hidden || !headerSlot.frameState || field(${jsonForScriptTag(logoFile)}).hasAttribute('data-insp-unavailable')) return;
        var source = logoSourceInput();
        if (!logoGroup || !source) return;
        // P15: Site logo / Another image / No logo. The older cms_fallback value opens as "Site logo, with fallback"
        // (catalogue note), kept as stored until the operator picks another choice.
        chips(logoGroup, logoSources, source.value || 'site', false);
        var kept = logoGroup.querySelector('[data-insp-custom-kept]');
        if (kept && source.value === 'cms_fallback') kept.textContent = 'Site logo, with fallback';
      }
      inspector.on('populate', paintLogoSource);
      inspector.on('changes', paintLogoSource);
      if (logoGroup) choose(logoGroup, logoSources, ${jsonForScriptTag(logoFile)}, function (value) {
        var source = logoSourceInput();
        if (!source || !headerSlot.frameState) return;
        var picture = headerSlot.querySelector('[data-frame-key="header.logo_media_id"]');
        if (value === 'manual' && !(picture && picture.value)) {
          // A library pick stores the picture and "manual" together (FUNNEL_LOGO_PICK_SCRIPT).
          var pick = picture && picture.closest('[data-media-field]');
          var open = pick && pick.querySelector('[data-media-choose]');
          if (open) open.click();
          return;
        }
        if (!Array.prototype.some.call(source.querySelectorAll('option'), function (o) { return o.value === value; })) {
          var choice = document.createElement('option'); choice.value = value; choice.textContent = value;
          source.appendChild(choice);
        }
        source.value = value;
        source.dispatchEvent(new Event('change', { bubbles: true }));
        paintLogoSource();
      });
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
      var savedSections, presentation = ${jsonForScriptTag(sectionControls)};
      function showSegmentOptions(look) {
        presentation.forEach(function (row) {
          if (row.key !== 'look') row.field.hidden = look !== 'segments';
        });
      }
      presentation.forEach(function (row) {
        row.field = field(row.id);
        if (row.options) {
          row.group = row.field.querySelector('[role="group"]');
          choose(row.group, row.options, ${jsonForScriptTag(hideUnmapped)}, function (value) {
            row.value = value;
            chips(row.group, row.options, value);
            if (row.key === 'look') showSegmentOptions(value);
          });
        } else {
          row.input = row.field.querySelector('input');
          row.input.min = '0';
          row.input.max = '24';
        }
      });
      registry.group('theme_progress_sections', {
        populate: function (record) {
          savedSections = record.sections;
          var ready = !!(savedSections && savedSections.segments && savedSections.segments.length);
          hide.disabled = count.disabled = !ready;
          hide.checked = ready && savedSections.hide_unmapped === true;
          count.checked = ready && savedSections.count_current === true;
          stepNote.hidden = ready;
          presentation.forEach(function (row) {
            var value = ready ? savedSections[row.key] : undefined;
            if (row.options) {
              row.value = value || '';
              chips(row.group, row.options, row.value, !ready);
            } else {
              row.input.disabled = !ready;
              row.input.value = value === undefined ? '' : String(value);
            }
          });
          showSegmentOptions(ready && savedSections.look);
        },
        collect: function (record) {
          if (!record.sections || !savedSections || hide.disabled) return;
          put(record.sections, 'hide_unmapped', hide.checked === (savedSections.hide_unmapped === true)
            ? savedSections.hide_unmapped : hide.checked);
          put(record.sections, 'count_current', count.checked === (savedSections.count_current === true)
            ? savedSections.count_current : count.checked);
          presentation.forEach(function (row) {
            var value = row.options ? row.value : row.input.value;
            if (!row.options && value !== '') {
              value = Number(value);
              if (!(value >= 0 && value <= 24)) {
                throw new Error(row.input.getAttribute('aria-label') + ' must be between 0 and 24 pixels.');
              }
            }
            put(record.sections, row.key, value === '' ? undefined : value);
          });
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
  ...themeDetailBindings,
  [warnWhilePicking]: { kind: "action", action: "warn-while-picking" },
  [readableSuggestion]: {
    kind: "widget", widget: "dyn-group", owner: "theme", covers: [readableSuggestion],
    owns: ["dyn.links.colour"], config: { groupKey: "theme_readable_link" },
  },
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
  [bodyTextSize]: inlineField("typography.size", { valueMap: bodyTextSizes }),
  // themes-handlers.ts:308 accepts fractional base sizes between 10 and 24 px.
  "theme-fonts/sizes/body-text-size-exact": {
    kind: "scalar", owner: "theme", key: "existing:typography.base_px", path: "typography.base_px",
    // A saved theme needs this number: emptied, it is sent and refused with the server's own sentence.
    absentOption: "", number: { min: 10, max: 24 },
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
    absentOption: "", pruneEmpty: true, number: { min: 0, max: 48 },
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
  pendingReasons: {},
};
