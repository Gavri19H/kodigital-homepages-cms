import { funnelColourCss, ownColourHex, type FunnelColour } from "../../designs/colour";

// Frame roles can be overridden locally. Unframed quotes get the same
// palette from the dynamic shell.
export const role = (name: FunnelColour) => ownColourHex(name) ?? `var(--lg-role-${name},${funnelColourCss(name)})`;

// Keep both Studio previews and the single live pair of controls on the same styles.
export interface AddonActionLook {
  button_colour?: FunnelColour;
  button_width_px?: number;
  button_height_px?: number;
  button_pill?: true;
  skip_position?: "above";
  skip_size_px?: number;
  skip_colour?: FunnelColour;
  skip_as?: "button" | "text_link";
}

export function addonActionStyles(look?: AddonActionLook) {
  const add: string[] = [], skip: string[] = [];
  if (look?.button_colour) {
    add.push("--lg-btn-bg:" + role(look.button_colour), "background:var(--lg-btn-bg)", "color:" + role("button_primary_text"));
  }
  if (look?.button_width_px) add.push(`width:min(100%,${look.button_width_px}px)`, "margin-inline:auto");
  if (look?.button_height_px) add.push(`height:${look.button_height_px}px`, "min-height:0", "padding-block:0");
  if (look?.button_pill) add.push("border-radius:999px");
  if (add.length) add.push("display:block", "box-sizing:border-box");
  if (look?.skip_size_px) skip.push("font-size:" + look.skip_size_px + "px");
  if (look?.skip_colour) skip.push("color:" + role(look.skip_colour));
  if ((skip.length || look?.skip_position) && look?.skip_as !== "button") {
    skip.push("display:block", "width:100%", "border:0", "background:none", "text-decoration:underline");
  }
  return { add: add.join(";"), skip: skip.join(";"), above: look?.skip_position === "above" };
}

// The script-free Studio offer cards use the same rules as the visitor packs.
export function checkoutLayoutCss(): string {
  const picked = "[data-l9-plan]:is([aria-checked=true],[aria-selected=true])";
  // A full-row plan heading occupies even the empty auto-fit tracks. Cap a headed three-plan grid at three tracks.
  return `
.l9-plans{display:flex;flex-wrap:wrap;gap:var(--lg-space-sm)}
[data-l9-plan],.l9-panel{box-sizing:border-box;min-width:0;font:inherit;color:var(--lg-dyn-ink-on-card_background,inherit);overflow-wrap:anywhere;background:${role("card_background")};border:1px solid ${role("border")};border-radius:var(--lg-radius-md)}
[data-l9-plan]{position:relative;cursor:pointer}
[data-l9-selected=outline] ${picked}{border-color:${role("accent")};box-shadow:inset 0 0 0 1px ${role("accent")}}
[data-l9-selected=filled] ${picked}{background:${role("button_secondary_bg")};color:var(--lg-dyn-ink-on-button_secondary_bg,inherit);
--l9-filled-muted:var(--lg-dyn-ink-checkout-filled-muted,${role("text_muted")});
--l9-filled-crossed:var(--lg-dyn-ink-checkout-filled-crossed,var(--lg-dyn-checkout-crossed-colour));
--l9-filled-price:var(--lg-dyn-ink-checkout-filled-price,${role("success")})}
[data-l9-selected=tick] ${picked}::after{content:"\\2713";position:absolute;inset-inline-end:var(--lg-space-xs);inset-block-end:0}
[data-l9-crossed-look=strike_muted] [data-l9-crossed]{color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")}))}
[data-l9-crossed-look=strike_colour] [data-l9-crossed]{color:var(--l9-filled-crossed,var(--lg-dyn-ink-checkout-card-crossed,var(--lg-dyn-checkout-crossed-colour)))}
.l9-cards > [data-l9-plan]{flex:1 1 var(--l9-min,8em);padding:var(--lg-space-md);text-align:center}
.l9-cards{grid-template-columns:repeat(auto-fit,minmax(min(var(--l9-min,8em),100%),1fr))}
[data-l9-mode=buy] .l9-cards:has(> [data-l9-plan]:nth-of-type(3)){display:grid}
.l9-cards .l9-row{display:grid;justify-items:center;justify-content:center;gap:var(--lg-space-xs)}
.l9-cards [data-l9-popular]{overflow-wrap:normal}
.l9-plans img,.l9-panel img{max-width:100%;object-fit:contain}
.l9-list{flex-direction:column}
.l9-list > [data-l9-plan]{padding:0;overflow:hidden;text-align:start}
.l9-list .l9-row,.l9-panel .l9-row{display:flex;align-items:center;gap:var(--lg-space-sm);padding:var(--lg-space-md)}
.l9-list img,.l9-panel img{width:18%;max-height:calc(2 * var(--lg-space-xxl))}
.l9-info,.l9-amount{min-width:0}
.l9-list .l9-info,.l9-panel .l9-info{flex:1;text-align:start}
.l9-info > [data-l9-note]{display:block;color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")}))}
[data-l9-heading]{display:block;flex:0 0 100%;text-align:start;font-weight:bold;color:${role("text_primary")}}
.l9-cards > [data-l9-heading]{grid-column:1/-1}
.l9-cards:has(> [data-l9-heading]):has(> [data-l9-plan]:nth-of-type(3):last-of-type){
  grid-template-columns:repeat(auto-fit,minmax(min(100%,max(8em,(100% - 2 * var(--lg-space-sm)) / 3)),1fr))}
.l9-dot{display:grid;place-items:center;box-sizing:border-box;flex:none;width:1.15em;height:1.15em;border:2px solid ${role("border")};border-radius:var(--lg-radius-full)}
[aria-checked=true] .l9-dot{border-color:${role("accent")}}
[aria-checked=true] .l9-dot::after{content:"";width:55%;height:55%;border-radius:inherit;background:${role("accent")}}
[data-l9-badge]{display:inline-block;max-width:100%;box-sizing:border-box;border-radius:var(--lg-radius-full);padding:0 var(--lg-space-sm);background:var(--lg-dyn-checkout-badge);color:var(--lg-dyn-ink-checkout-badge,${role("button_primary_text")});font-size:.8em}
.l9-info > [data-l9-badge]{margin-inline-start:var(--lg-space-xs)}
.l9-list [data-l9-popular],.l9-panel > [data-l9-popular]{display:block;text-align:center;padding:var(--lg-space-xs);background:${role("accent")};color:var(--lg-dyn-ink-checkout-ribbon,${role("button_primary_text")})}
.l9-prices{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--lg-space-xs)}
.l9-cards .l9-prices{justify-content:center}
@media(max-width:480px){
.l9-cards:has([data-l9-crossed]){--l9-min:11em}
.l9-cards .l9-prices{flex-wrap:nowrap;white-space:nowrap}
}
.l9-list .l9-info .l9-prices,.l9-panel .l9-info .l9-prices{margin-top:var(--lg-space-xs);font-size:.875em}
.l9-info [data-l9-crossed] ~ [data-l9-price]{color:var(--l9-filled-price,var(--lg-dyn-ink-checkout-card-price,${role("success")}))}
.l9-list .l9-amount,.l9-panel .l9-amount{max-inline-size:45%;text-align:end}
[data-l9-unit]{display:grid}
.l9-list [data-l9-unit] > b,.l9-panel [data-l9-unit] > b,.l9-amount .l9-prices [data-l9-price]{font-size:1.4em;line-height:1.15;font-weight:bold}
[data-l9-unit] > small{color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")}))}
.l9-tabs{flex-wrap:nowrap;gap:0;overflow-x:auto}
.l9-tabs [role=tab]{flex:1 0 5em;padding:var(--lg-space-sm);border-radius:var(--lg-radius-md) var(--lg-radius-md) 0 0}
.l9-tabs [aria-selected=true]{font-weight:bold}
.l9-panel{border-start-start-radius:0;border-start-end-radius:0}
[data-l9-summary]{display:grid;gap:var(--lg-space-sm)}
.l9-cards + [data-l9-summary]{margin-block-start:var(--lg-space-sm)}
[data-l9-line],[data-l9-daily],[data-l9-total]{display:grid;grid-template-columns:minmax(0,1fr) fit-content(60%);align-items:baseline;gap:var(--lg-space-sm)}
[data-l9-daily]{padding:var(--lg-space-sm);border-radius:var(--lg-radius-md);background:${role("button_secondary_bg")};color:var(--lg-dyn-ink-on-button_secondary_bg,inherit);font-weight:bold}
[data-l9-label]{min-width:0;overflow-wrap:anywhere;text-align:start}
[data-l9-amount],[data-l9-save]{overflow-wrap:anywhere;text-align:end}
[data-l9-discount] [data-l9-amount],[data-l9-save]{color:var(--lg-dyn-ink-checkout-discount,${role("error")})}
[data-l9-total]{padding-block-start:var(--lg-space-sm);border-top:thin solid ${role("border")};font-weight:bold}
[data-l9-guarantee]{color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
`;
}

export function oneTapCss(): string {
  return `
[data-l9-mode=one_tap] .l9-plans:not(.l9-tabs){flex-direction:column;gap:var(--lg-space-md)}
[data-l9-mode=one_tap] [role=radio]{flex:auto;padding:0;text-align:start;overflow:visible}
[data-l9-mode=one_tap] .l9-row{display:flex;align-items:center;gap:var(--lg-space-sm);padding:var(--lg-space-md)}
[data-l9-mode=one_tap] .l9-row img{width:20%;max-width:calc(2 * var(--lg-space-xxl));aspect-ratio:1;object-fit:contain;border-radius:var(--lg-radius-md)}
[data-l9-mode=one_tap] .l9-info{flex:1;text-align:start}
[data-l9-mode=one_tap] .l9-amount{max-inline-size:45%;text-align:end}
[data-l9-mode=one_tap] .l9-amount .l9-prices{align-items:flex-end;flex-direction:column}
.l9-ribbons{display:flex;align-items:start;justify-content:space-between;flex-wrap:wrap;gap:var(--lg-space-xs);margin:0 var(--lg-space-sm)}
.l9-ribbons > [data-l9-badge]{margin-inline-start:auto}
[data-l9-mode=one_tap] .l9-ribbons > [data-l9-popular]{display:inline-block;max-width:100%;box-sizing:border-box;border-radius:var(--lg-radius-full);padding:0 var(--lg-space-sm);font-size:.8em;background:${role("brand_primary")};color:${role("button_primary_text")}}
.l9-ribbons > *{position:relative;top:-.5em}
[data-l9-add],[data-l9-skip]{display:block;width:100%;margin-top:var(--lg-space-md)}
[data-l9-skip]{border:0;background:none;font:inherit;color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")});text-decoration:underline;cursor:pointer}
`;
}

export const addonRadioCss = `
[data-l9-mode=one_tap] label[data-l9-plan]{flex:auto;padding:0;text-align:start;overflow:visible}
[data-l9-mode=one_tap] input.l9-dot{appearance:none;margin:0;font:inherit;cursor:pointer}
`;

export function summaryLookCss(): string {
  return `
[data-l9-summary-look=boxed] [data-l9-summary]{padding:var(--lg-space-md);border:1px solid ${role("border")};border-radius:var(--lg-radius-md);background:${role("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit)}
[data-l9-summary-look=lines] [data-l9-summary] > :not(:last-child){padding-block-end:var(--lg-space-sm);border-bottom:thin solid ${role("border")}}
[data-l9-secure]{overflow-wrap:anywhere;text-align:center;font-size:.875em;color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
[data-l9-secure]::before{content:"\\1F512\\FE0E";margin-inline-end:var(--lg-space-xs)}
`;
}
