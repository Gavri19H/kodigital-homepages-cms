import { FUNNEL_TOKEN_ROLES } from "../../designs/theme";

export const fieldLooks = ["label_above", "label_inside", "box", "underline"] as const;
// The part types whose props.dyn.field_appearance P03 validates and draws (P04 owns the group's other types).
export const textInputs = ["EmailInputQuestion", "PhoneInputQuestion", "FreeTextQuestion"] as const;
export const p03FieldTypes: readonly string[] = [...textInputs, "NumberInputQuestion", "NumberRangeQuestion"];
export type Appearance = { look?: typeof fieldLooks[number]; icon_colour?: string; live_line_icon?: string };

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
` + FUNNEL_TOKEN_ROLES.map(role => {
  const marker = `[data-p03-ink="${role}"]`;
  const ink = `var(--lg-dyn-role-${role})`;
  return `
.lg-field-box:has(${marker}) > .lg-field-icon { color:${ink} }
${marker} :is(.lg-range-handle,.lg-range-radial-handle) { background:${ink} !important }
${marker} :is(.lg-range-stepper-btn,.lg-range-currency,.lg-range-handle svg) { color:${ink} }
`;
}).join("");
