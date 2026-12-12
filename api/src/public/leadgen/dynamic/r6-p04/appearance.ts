import type { FunnelColour } from "../../designs/colour";

// Shared by the visitor pack and the Studio's script-free preview.
export const fieldTypes = ["AddressAutocompleteQuestion", "CurrencyInputQuestion", "DropdownQuestion", "SearchableDropdownQuestion",
  "NameFieldsGroup", "ZIPInputQuestion", "ButtonAnswerGroup", "ImageCardAnswerGrid", "IconCardAnswerGrid"] as const;

export interface FieldAppearance {
  look?: "above" | "inside" | "box" | "underline" | "closed" | "arrow" | "sign";
  icon?: string;
  icon_colour?: FunnelColour;
  text_colour?: FunnelColour;
  box_fill?: FunnelColour;
  text_size?: number;
  text_weight?: number;
  label?: "show" | "hide";
  boxes?: "first";
  marker?: "outline" | "filled" | "tick";
  subtitles?: boolean;
}
export interface ProjectedAppearance extends FieldAppearance {
  icon_svg?: string;
}

export const fieldCss = `
select.lg-dropdown:is([data-lg-box],[data-lg-box] *) {
  box-sizing:border-box;min-width:0;max-width:100%;
}
select.lg-dropdown:is([data-lg-box-size],[data-lg-box-size] *) {font-size:var(--lg-box-text)}
select.lg-dropdown:is([data-lg-box-weight],[data-lg-box-weight] *) {font-weight:var(--lg-box-weight)}
select.lg-dropdown:is([data-lg-box][data-l1-align="centre"],[data-lg-box][data-l1-align="centre"] *) {text-align:center;text-align-last:center}
select.lg-dropdown:is([data-lg-box-fill],[data-lg-box-fill] *) {
  background-color:var(--lg-box-fill)!important
}
select.lg-dropdown:is([data-lg-box-fill],[data-lg-box-fill] *):not([data-lg-box-corners],[data-lg-box-corners] *) {
  border-radius:16px!important
}
select.lg-dropdown:is([data-lg-box-fill],[data-lg-box-fill] *):not([aria-invalid="true"],[style*="--lg-field-border"],[data-lg-keyboard] :focus-visible) {
  border-color:transparent!important
}
select.lg-dropdown:is([data-lg-box][data-lg-field-look="arrow"],[data-lg-box][data-lg-field-look="arrow"] *) {
  padding-inline:2rem
}
.lg-name-group[data-lg-name-boxes="first"] > .lg-field:has([data-name-field="last"]) {display:none}
.lg-name-group[data-lg-name-boxes="first"] {grid-template-columns:minmax(0,1fr)}
.lg-name-group[data-lg-name-label="hide"] .lg-label,
.lg-name-group[data-lg-field-look="box"] .lg-label,
.lg-address[data-lg-field-look="box"] .lg-address-field-label,
.lg-label:has(+[data-lg-field-look="box"],+*>[data-lg-field-look="box"],+*>*>[data-lg-field-look="box"]) {
  position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap
}
[data-lg-field-look="underline"] .lg-input,.lg-input[data-lg-field-look="underline"] {
  border-radius:0!important;border-width:0 0 2px!important;background:transparent
}
.lg-name-group[data-lg-field-look="inside"] label.lg-field,
.lg-address[data-lg-field-look="inside"] .lg-address-field-wrap {position:relative}
.lg-name-group[data-lg-field-look="inside"] .lg-field>.lg-label,
.lg-address[data-lg-field-look="inside"] .lg-address-field-label {
  position:absolute;inset-block-start:.25rem;inset-inline-start:.85rem;z-index:1;font-size:.72em;line-height:1.2;pointer-events:none
}
.lg-field-boxed:has([data-lg-field-look="inside"]) {position:relative}
.lg-field-boxed:has([data-lg-field-look="inside"])>.lg-label {
  position:absolute;top:.25rem;inset-inline-start:.85rem;z-index:2;font-size:.72em;line-height:1.2
}
.lg-name-group[data-lg-field-look="inside"] .lg-input,.lg-address[data-lg-field-look="inside"] .lg-input,
.lg-input[data-lg-field-look="inside"] {padding-block-start:1.15rem}
.lg-currency[data-lg-field-look="above"] .lg-currency-prefix {position:static;padding-inline-end:.35rem}
.lg-currency[data-lg-field-look="above"] {display:flex;align-items:center}
.lg-currency[data-lg-field-look="above"] .lg-currency-input {padding-inline-start:.75rem}
.lg-input[data-lg-field-look="closed"],[data-lg-field-look="closed"] .lg-dropdown {
  appearance:none!important;background-image:none!important
}
select.lg-dropdown:is([data-lg-field-look="arrow"],[data-lg-field-look="arrow"] *,[data-lg-field-ink],[data-lg-field-ink] *) {
  appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--lg-p04-ink,currentColor) 50%),
    linear-gradient(135deg,var(--lg-p04-ink,currentColor) 50%,transparent 50%);
  background-position:calc(100% - 1.1rem) 50%,calc(100% - .8rem) 50%;background-size:.3rem .3rem;background-repeat:no-repeat;padding-inline-end:2rem
}
[data-lg-car-text] :is(select,option,.lg-answer-label,.lg-card-title) {color:var(--lg-p04-text)!important}
[data-lg-field-ink] .lg-field-icon,[data-lg-field-ink] .lg-currency-prefix {color:var(--lg-p04-ink)}
.lg-currency-prefix:has(.lg-amount-icon) {display:inline-flex;align-items:center;gap:.3em}
.lg-currency:has(.lg-amount-icon) input {padding-inline-start:4.2em}
.lg-amount-icon {display:inline-flex;align-items:center}
[data-lg-car-marker="outline"] button:is(.lg-selected,[data-selected="true"],[aria-checked="true"]) {
  box-shadow:inset 0 0 0 2px var(--lg-dyn-role-brand_primary,var(--lg-primary,currentColor))!important;
  background:var(--lg-dyn-role-card_background,var(--lg-card,white))!important
}
[data-lg-car-marker="filled"] button:is(.lg-selected,[data-selected="true"],[aria-checked="true"]) {background:var(--lg-dyn-role-brand_primary,var(--lg-primary))!important}
[data-lg-car-marker="tick"] button:is(.lg-selected,[data-selected="true"],[aria-checked="true"])::after {content:"✓"}
[data-lg-field-ink][data-lg-vehicle] .lg-card-icon {color:var(--lg-p04-ink)}
[data-lg-field-ink][data-lg-vehicle] button:is([data-lg-choice],[data-lg-vslot]):not(:has(.lg-card-icon))::before {
  content:"";display:inline-block;width:1.1em;height:1.1em;background-color:var(--lg-p04-ink);
  mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2'%3E%3Cpath d='M3 12l2-6h14l2 6v6H3zM3 12h18M6 15h2m8 0h2M5 18v3m14-3v3'/%3E%3C/svg%3E") center/contain no-repeat
}
[data-lg-car-subtitles="hide"] :is(.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub) {display:none}
`;
