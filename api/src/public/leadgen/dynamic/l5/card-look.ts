import { FUNNEL_TOKEN_ROLES, funnelColourCss, isFunnelColour, ownColourInk } from "../../designs/colour";
import type { DynIssue, DynThemeGroupDef } from "../registry";

export const CARD_LOOK_OPTIONS = {
  picture: ["square", "rounded", "round", "round_pop"],
  label: ["plain", "pill", "band"],
} as const;

export const CARD_LOOK_DEFAULTS = { picture: "square", label: "plain" } as const;

// The selected card: "same" keeps the band colour, otherwise the picked colour paints
// the Pill or Band label. The tick follows the selected label. Both are off for every saved theme.
export const CARD_SELECTED_BAND_OPTIONS = ["same", ...FUNNEL_TOKEN_ROLES] as const;
export const CARD_SELECTED_DEFAULTS = { selected_band: "same", selected_tick: false } as const;

const settingMessages: Record<string, string> = {
  picture: "Choose one of the picture shapes.",
  label: "Choose Plain, Pill or Band.",
  selected_band: "Choose a theme colour for the selected band.",
  selected_tick: "Choose whether the selected card shows a tick.",
};

function validSetting(path: string, setting: unknown): boolean {
  if (path === "picture" || path === "label") return CARD_LOOK_OPTIONS[path].some(option => option === setting);
  if (path === "selected_band") return setting === "same" || isFunnelColour(setting);
  return typeof setting === "boolean";
}

export function validateCardLook(value: unknown): DynIssue[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_card_look", message: "Enter card look settings as a group." }];
  }
  const issues: DynIssue[] = [];
  for (const [path, setting] of Object.entries(value)) {
    if (!Object.hasOwn(settingMessages, path)) {
      issues.push({ path, code: "unknown_card_look_setting", message: "Choose a picture shape or label style." });
    } else if (!validSetting(path, setting)) {
      issues.push({ path, code: "invalid_card_look_setting", message: settingMessages[path]! });
    }
  }
  return issues;
}

const grid = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
const withPhoto = ".lg-card:has(> .lg-card-img)";
const card = `${grid} > ${withPhoto}`;
const picture = `${grid} > .lg-card > .lg-card-img`;
const label = `${picture} + .lg-card-title`;

// Both the visitor and preview update aria-checked on selection. Leave the
// existing chrome in charge of hover, focus, selection and field errors.
const restingCard = `${grid}:not(.lg-error) > ${withPhoto}[aria-checked="false"]:not(:hover, :focus-visible, [data-selected="true"])`;
const roundCardCss = `${restingCard}{background:none;border:0;box-shadow:none}
${card}{padding:0}
${picture}{display:block;width:100%;height:auto;max-height:none}`;

// The preset can set object-fit inline. Only the two circular looks require
// a particular fit. The cut-out and its backdrop share a bottom edge and the
// taller image row leaves room for the subject above the circle.
const roundCss = `${picture}{aspect-ratio:1;border-radius:50%;object-fit:cover!important}`;
const roundPopCss = `${card}{display:grid;grid-template-columns:minmax(0,1fr);align-content:center;overflow:visible}
${card}::before{content:"";grid-area:1 / 1;align-self:end;width:100%;aspect-ratio:1;border-radius:50%;background:var(--lg-dyn-role-surface_wash, #eef1f5);pointer-events:none}
${picture}{grid-area:1 / 1;align-self:end;aspect-ratio:1 / 1.1;object-fit:contain!important;object-position:center bottom}`;

// Let the text use the full card. The two 1em ends share spare space and
// shrink to zero before a label that fits on one line has to wrap.
const pillCss = `${card}{row-gap:0;padding-inline:0}
${label}{
  position:relative;align-self:center!important;justify-self:center!important;margin-inline:auto!important;box-sizing:border-box;
  display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);
  width:fit-content;max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;
  padding:.4em 0;border-radius:999px;font-weight:700;text-align:center;
  background:var(--lg-dyn-role-brand_primary, #1b3a5c);color:var(--lg-dyn-role-button_primary_text, #fff)
}
${label}::before,${label}::after{content:"";width:1em;max-width:100%}`;

// Band: a full-width strip with square edges under the photo, as on the live age cards
// (py-2 px-3, flex centred, gap-2, bold). The card drops its side and bottom padding and
// stacks the picture on the strip. The type size stays the theme's.
const bandCss = `${card}{row-gap:0;padding-inline:0;padding-bottom:0;justify-content:flex-end}
${label}{
  align-self:stretch;justify-self:stretch;box-sizing:border-box;
  display:flex;align-items:center;justify-content:center;gap:.5rem;
  width:100%;max-width:100%;min-width:0;margin:0;white-space:normal;overflow-wrap:anywhere;
  padding:.5rem .75rem;border-radius:0;font-weight:700;text-align:center;
  background:var(--lg-dyn-role-brand_primary, #1b3a5c);color:var(--lg-dyn-role-button_primary_text, #fff)
}`;

// The state the visitor runtime and preview write on the chosen card. Same selector as the
// resting label plus one state class, so these rules win over the Pill rule.
const selectedLabel = `${grid} > .lg-card:is(.lg-selected,[aria-checked="true"],[data-selected="true"]) > .lg-card-img + .lg-card-title`;

function selectedCss(value: Record<string, unknown>): string {
  const pill = value.label === "pill";
  const strip = value.label === "band";
  const band = value.selected_band;
  let css = "";
  if ((pill || strip) && isFunnelColour(band)) {
    const ink = ownColourInk(band);
    css = `${selectedLabel}{background:${funnelColourCss(band)}${ink ? ";color:" + ink : ""}}`;
  }
  if (value.selected_tick !== true) return css;
  // Band: the tick sits after the label inside the full-width strip, so the strip keeps its width.
  if (strip) return css + `${selectedLabel}::after{content:"\\2713";flex:none}`;
  // Pill: the tick fills the right end, both ends widen so the label stays centred.
  // Plain: the tick follows the label after a no-break space.
  if (!pill) return css + `${selectedLabel}::after{content:"\\a0\\2713"}`;
  return css + `${selectedLabel}::before,${selectedLabel}::after{width:1.75em}` +
    `${selectedLabel}::after{content:"\\2713";text-align:center}`;
}

export function cardLookCss(value: Record<string, unknown>): string {
  let css = "";
  if (value.picture === "rounded") css = `${picture}{border-radius:16px}`;
  if (value.picture === "round") css = roundCardCss + roundCss;
  if (value.picture === "round_pop") css = roundCardCss + roundPopCss;
  if (value.label === "band") return css + bandCss + selectedCss(value);
  if (value.label !== "pill") return css + selectedCss(value);
  const raised = value.picture === "round" || value.picture === "round_pop";
  return css + pillCss + (raised ? `${label}{transform:translateY(-50%)}` : "") + selectedCss(value);
}

export const cardLookGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "card_look",
  defaults: CARD_LOOK_DEFAULTS,
  validate: validateCardLook,
  cssVars: () => ({}),
  css: cardLookCss,
};
