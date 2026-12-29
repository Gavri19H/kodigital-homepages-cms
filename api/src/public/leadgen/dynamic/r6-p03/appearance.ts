import { funnelColourCss, isFunnelColour, FUNNEL_TOKEN_ROLES, ownColourHex, type FunnelColour } from "../../designs/colour";

export const fieldLooks = ["label_above", "label_inside", "box", "underline"] as const;
// The part types whose props.dyn.field_appearance P03 validates and draws (P04 owns the group's other types).
export const textInputs = ["EmailInputQuestion", "PhoneInputQuestion", "FreeTextQuestion"] as const;
export const p03FieldTypes: readonly string[] = [...textInputs, "NumberInputQuestion", "NumberRangeQuestion"];
export type Appearance = {
  look?: typeof fieldLooks[number]; icon_colour?: string; live_line_icon?: string;
  underline_weight?: number; underline_colour?: FunnelColour;
  box_fill?: FunnelColour; box_height?: number; box_radius?: number; border_width?: number; border_colour?: FunnelColour; border_opacity?: number;
  label_size?: number; label_weight?: number; label_colour?: FunnelColour;
  switch_size?: number; switch_weight?: number; switch_fill?: FunnelColour; switch_active?: FunnelColour;
  unit_position?: "beside" | "below"; unit_size?: number; unit_colour?: FunnelColour;
};

// Restores the sides and top when the theme uses an underline. Applies to bare fields too.
export const boxedFieldCss = `
:is(input,textarea).lg-input[data-p03-look="box"]:not([data-component-type="NumberInputQuestion"]) {
  border-style:solid; border-width:max(1px,var(--lg-dyn-shape-border-width,2px));
  border-radius:var(--lg-dyn-shape-radius,var(--lg-radius-md,12px))!important;
  background-color:var(--lg-dyn-role-card_background,var(--lg-role-card_background,#fff))
}
`;

// The hydrated element of a text question is its input. The label and leading icon are siblings.
// Use the same selectors in the script-free canvas and in the visitor's lazy stylesheet.
const label = (look: string) => `.lg-field-boxed:has([data-p03-look="${look}"])`;
export const appearanceCss = `
${label("box")} > .lg-label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
${label("label_inside")} { position:relative }
${label("label_inside")} > .lg-label { position:absolute; z-index:2; inset-block-start:3px; inset-inline-start:14px; margin:0; font-size:.72rem; line-height:1.2; pointer-events:none }
${label("label_inside")}:has(.lg-field-icon) > .lg-label { inset-inline-start:42px }
${label("label_inside")}:has(> .lg-label) :is(input.lg-input,textarea.lg-input) { padding-block-start:1.3rem; min-height:3rem }
[data-p03-look="underline"].lg-input,.lg-field-boxed:has([data-p03-look="underline"]) textarea.lg-input { background:transparent; border:0; border-bottom:1px solid var(--lg-field-border,currentColor); border-radius:0 }
[data-p03-look="underline"].lg-input:focus { border-bottom-width:2px }
:is([data-p03-look="box"],[data-p03-look="label_above"])[data-component-type="NumberInputQuestion"],
:is([data-p03-look="box"],[data-p03-look="label_above"]) + .l2-number .lg-input { font-size:max(16px,1em); font-weight:inherit; text-align:start }
[data-p03-line-icon] { display:inline-flex; align-items:center; margin-inline-end:.4em; vertical-align:middle }
[data-p03-line-icon] svg { width:1.15em; height:1.15em }
` + FUNNEL_TOKEN_ROLES.map(role => iconCss(role, `var(--lg-dyn-role-${role})`)).join("");

// R7 K4 number field looks (underline, unit label). Kept apart so fields without them keep their drawn bytes
// (R7-INT: the classic Studio canvas of a text field is unchanged); only number fields add these rules.
export const numberAppearanceCss = `
input.lg-input[data-component-type="NumberInputQuestion"][data-p03-look="underline"],
.l2-number[data-p03-look="underline"] .l2-digits input.lg-input {
  background:transparent!important;border:0!important;border-radius:0!important;
  border-bottom:var(--lg-line-weight,2px) solid var(--lg-line-colour,var(--lg-field-border,currentColor))!important;
  padding-inline:0;text-align:center;font-size:var(--lg-dyn-number-size,2.5rem);font-weight:700;min-width:0;max-width:100%
}
input.lg-input[data-p03-look="underline"][aria-invalid=true],
.lg-input[aria-invalid=true] + .l2-number[data-p03-look="underline"] .lg-input {
  --lg-line-colour:var(--lg-dyn-role-error,var(--lg-error))
}
.l2-number[data-p03-look="underline"] [data-l2-units]:not([data-l2-units=text_links]) {
  background:var(--lg-dyn-role-surface_wash,#f0f4f8);font-size:13px;font-weight:700;padding:4px;border-radius:999px
}
.l2-number[data-p03-look="underline"] [data-l2-unit] { min-width:5rem;min-height:36px }
.l2-number[data-p03-look="underline"] .l2-digits { margin-block-start:2rem }
.l2-number .l2-digits .l2-unit-label { font-size:var(--lg-unit-size,inherit);color:var(--lg-unit-colour,inherit);font-weight:600 }
.l2-number[data-unit-position] .l2-digits { align-items:center }
.l2-number[data-unit-position=beside] .l2-digits { flex-wrap:nowrap;justify-content:var(--lg-unit-align,flex-start) }
.l2-number[data-unit-position=beside] .l2-digits input.lg-input { flex:0 1 140px;width:140px;max-width:100%;margin:0 }
.l2-number[data-unit-position=beside] .l2-digits input:is([data-l2-proxy=ft],[data-l2-proxy=in]) { flex-basis:80px;width:80px }
.l2-number[data-unit-position=beside] .l2-digits [data-l2-proxy=in] { margin-inline-start:.75rem }
.l2-number[data-unit-position=below] .l2-digits { display:grid;grid-auto-columns:minmax(0,1fr);grid-template-rows:auto auto;grid-auto-flow:column }
.l2-number[data-unit-position=below] .l2-digits input { grid-row:1;width:100% }
.l2-number[data-unit-position=below] .l2-unit-label { grid-row:2 }
.l2-number[data-l2-look=big][data-unit-position=beside] .l2-digits input {
  background:transparent;border:0;text-align:end;padding-inline:0;width:3ch;flex-basis:3ch
}
`;

// An input cannot pass a variable to a sibling icon. Use the same scoped
// selector for a saved custom colour in the pack and the script-free canvas.
export function ownIconCss(colour?: string): string {
  const hex = ownColourHex(colour);
  return colour && hex ? iconCss(colour, hex) : "";
}

function iconCss(role: string, ink: string): string {
  const marker = `[data-p03-ink="${role}"]`;
  return `
.lg-field-box:has(${marker}) > .lg-field-icon { color:${ink} }
${marker} :is(.lg-range-handle,.lg-range-radial-handle) { background:${ink} !important }
${marker} :is(.lg-range-stepper-btn,.lg-range-currency,.lg-range-handle svg) { color:${ink} }
`;
}

// Studio also renders unsaved records. Only bounded dimensions and allowlisted
// colours can reach the dynamic page sheet, even before server validation.
export function whole(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}

export function textWeight(n: unknown): n is number {
  return n === 400 || n === 500 || n === 600 || n === 700;
}

function typeCss(size: unknown, weight: unknown) {
  return (whole(size, 8, 48) ? `font-size:${size}px!important;` : "") +
    (textWeight(weight) ? `font-weight:${weight}!important;` : "");
}

export function inputCss(root: string, style: Record<string, unknown>): string {
  // Outrank boxedFieldCss even when the visitor loads that pack last.
  const input = ".lg-input[data-lg-input]" + root;
  const { box_fill, box_radius, border_width, border_colour, border_opacity, label_colour } = style;
  let box = isFunnelColour(box_fill) ? `background-color:${funnelColourCss(box_fill)}!important;` : "";
  if (whole(style.box_height, 32, 320)) box += `height:${style.box_height}px!important;min-height:0!important;`;
  if (whole(box_radius, 0, 64)) box += `border-radius:${box_radius}px!important;`;
  if (whole(border_width, 0, 12)) box += `border-style:solid!important;border-width:${border_width}px!important;`;
  let css = box ? `${input}{box-sizing:border-box;${box}}` : "";
  const border = isFunnelColour(border_colour) ? funnelColourCss(border_colour) : "var(--lg-field-border,var(--lg-border))";
  if (isFunnelColour(border_colour) || whole(border_opacity, 0, 100)) {
    const opacity = whole(border_opacity, 0, 100) ? `${border_opacity}%` : "";
    const ink = opacity ? `color-mix(in srgb,${border} ${opacity},transparent)` : border;
    if (opacity) css += `${input}{--lg-field-border-opacity:${opacity}}`;
    css += `${input}:not(:focus):not([aria-invalid="true"]){border-color:${ink}!important}`;
  }
  const label = typeCss(style.label_size, style.label_weight) +
    (isFunnelColour(label_colour) ? `color:${funnelColourCss(label_colour)}!important` : "");
  if (label) css += `.lg-field-boxed:has(${input}) > .lg-label{${label}}`;
  return css;
}

export function switchCss(root: string, style: Record<string, unknown>): string {
  const { switch_fill, switch_active } = style;
  const toggle = root + " + .l2-number [data-l2-units]:not([data-l2-units=text_links])";
  const base = typeCss(style.switch_size, style.switch_weight) +
    (isFunnelColour(switch_fill) ? `background:${funnelColourCss(switch_fill)}!important` : "");
  let css = base ? `${toggle}{${base}}` : "";
  // A page's own button text size outranks what the words would inherit from the box.
  // Apply both properties to the buttons of every look, text links included.
  const type = typeCss(style.switch_size, style.switch_weight);
  if (type) css += `${root} + .l2-number [data-l2-units] [data-l2-unit]{${type}}`;
  if (isFunnelColour(switch_active)) css += `${toggle} [data-l2-unit][aria-pressed=true]{background:${funnelColourCss(switch_active)}!important}`;
  return css;
}
