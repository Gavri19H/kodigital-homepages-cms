import { funnelColourCss } from "../../../designs/colour";
import type { Appearance } from "../../r6-p03/appearance";

// The native field and the converted proxy fields use the same validated appearance.
export function numberAppearance(appearance: Appearance): Record<string, string> {
  const attrs: Record<string, string> = {};
  const vars: string[] = [];
  if (appearance.look) attrs["data-p03-look"] = appearance.look;
  if (appearance.unit_position) attrs["data-unit-position"] = appearance.unit_position;
  if (appearance.unit_size) vars.push(`--lg-unit-size:${appearance.unit_size}px`);
  if (appearance.unit_colour) vars.push("--lg-unit-colour:" + funnelColourCss(appearance.unit_colour, `var(--lg-role-${appearance.unit_colour},inherit)`));
  if (appearance.underline_weight) vars.push(`--lg-line-weight:${appearance.underline_weight}px`);
  if (appearance.underline_colour) vars.push("--lg-line-colour:" + funnelColourCss(appearance.underline_colour, `var(--lg-role-${appearance.underline_colour},currentColor)`));
  if (vars.length) attrs.style = vars.join(";");
  return attrs;
}

export const unitLinksCss = `
[data-l2-units=text_links]{display:inline;white-space:nowrap;border-radius:0;background:none}
[data-l2-units=text_links] [data-l2-unit]{padding:.4em 0;background:none;color:inherit;text-decoration:underline}
[data-l2-units=text_links] [aria-pressed=true]{font-weight:700;color:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,currentColor)))}
`;

export const unitCss = `
[data-l2-choice-units]{display:flex;justify-content:center;margin-bottom:var(--lg-space-md,1em)}
.l2-number{display:block;font-size:calc(var(--lg-dyn-number-size,var(--lg-space-xxl))/3);color:var(--lg-dyn-role-text_primary,inherit)}
[hidden]+.l2-number{display:none}
.l2-digits{display:flex;flex-wrap:wrap;align-items:baseline;gap:.3em;margin-block-start:.5em;min-width:0}
[data-l2-align=center].l2-number,[data-p03-look=underline]:not([data-l2-align]).l2-number{text-align:center;--lg-unit-align:center}
[data-l2-align=end].l2-number{text-align:end;--lg-unit-align:flex-end}
[data-l2-align=start].l2-number{text-align:start}
.l2-digits input{flex:1 1 0;min-width:0}
.l2-digits input:only-of-type{flex-basis:100%}
.lg-input[data-l2-look=big],[data-l2-look=big] .lg-input{font-size:var(--lg-dyn-number-size,var(--lg-space-xxl));font-weight:var(--lg-dyn-number-weight,inherit);text-align:center}
[data-l2-units]{display:inline-flex;border-radius:var(--lg-radius-full);background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))}
[data-l2-unit]{border:0;border-radius:inherit;background:none;color:var(--lg-dyn-ink-on-wash,inherit);font:inherit;padding:.4em .9em;cursor:pointer}
[data-l2-unit][aria-pressed=true]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card))))}
`;
