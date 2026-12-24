// The country picker and its phone field share one box: the visitor page (client/inputs-phone.ts) and the canvas (r6-p03/canvas.ts).
// When a look sets a width on every field, the list keeps its own and the field fills what its box leaves (with an icon it has a box of its own).
export const phoneCountryCss = `
.l1-phone-country{display:flex;align-items:stretch;min-width:0;max-width:100%}
.l1-phone-country:has(input[hidden]){display:none}
.l1-phone-country>select.lg-input{width:auto!important;max-width:48%!important;padding-inline:var(--lg-space-sm);border-start-end-radius:0;border-end-end-radius:0;cursor:pointer}
.l1-phone-country>input,.l1-phone-country>.lg-field-box{flex:1;min-width:0}
.l1-phone-country input.lg-input{width:100%!important;border-start-start-radius:0;border-end-start-radius:0}
`;
