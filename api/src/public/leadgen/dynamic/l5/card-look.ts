import type { DynIssue, DynThemeGroupDef } from "../registry";

export const CARD_LOOK_OPTIONS = {
  picture: ["square", "rounded", "round", "round_pop"],
  label: ["plain", "pill"],
} as const;

export const CARD_LOOK_DEFAULTS = { picture: "square", label: "plain" } as const;

export function validateCardLook(value: unknown): DynIssue[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_card_look", message: "Enter card look settings as a group." }];
  }
  const issues: DynIssue[] = [];
  for (const [path, setting] of Object.entries(value)) {
    if (path !== "picture" && path !== "label") {
      issues.push({ path, code: "unknown_card_look_setting", message: "Choose a picture shape or label style." });
    } else if (!CARD_LOOK_OPTIONS[path].some(option => option === setting)) {
      const message = path === "picture" ? "Choose one of the picture shapes." : "Choose Plain or Pill.";
      issues.push({ path, code: "invalid_card_look_setting", message });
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
  position:relative;align-self:center;justify-self:center;box-sizing:border-box;
  display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);
  width:fit-content;max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;
  padding:.4em 0;border-radius:999px;font-weight:700;text-align:center;
  background:var(--lg-dyn-role-brand_primary, #1b3a5c);color:var(--lg-dyn-role-button_primary_text, #fff)
}
${label}::before,${label}::after{content:"";width:1em;max-width:100%}`;

export function cardLookCss(value: Record<string, unknown>): string {
  let css = "";
  if (value.picture === "rounded") css = `${picture}{border-radius:16px}`;
  if (value.picture === "round") css = roundCardCss + roundCss;
  if (value.picture === "round_pop") css = roundCardCss + roundPopCss;
  if (value.label !== "pill") return css;
  const raised = value.picture === "round" || value.picture === "round_pop";
  return css + pillCss + (raised ? `${label}{transform:translateY(-50%)}` : "");
}

export const cardLookGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "card_look",
  defaults: CARD_LOOK_DEFAULTS,
  validate: validateCardLook,
  cssVars: () => ({}),
  css: cardLookCss,
};
