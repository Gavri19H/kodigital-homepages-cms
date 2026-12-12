import { funnelColourCss, ownColourHex, ownColourInk, type FunnelColour } from "../../../designs/colour";
import type { SummaryAmount } from "./summary";

// Frame roles can be overridden locally. Unframed quotes get the same
// palette from the dynamic shell.
export const role = (name: FunnelColour) => ownColourHex(name) ?? `var(--lg-role-${name},${funnelColourCss(name)})`;

export function installStyle(): string {
  const root = document.documentElement;
  const theme = getComputedStyle(root);
  const token = (key: string) => theme.getPropertyValue("--lg-dyn-checkout-" + key).trim();
  root.setAttribute("data-l9-selected", token("selected") || "outline");
  root.setAttribute("data-l9-crossed-look", token("crossed") || "strike_muted");
  return token("plans") || "cards";
}

export function installCheckoutLayout(): void {
  const picked = "[data-l9-plan]:is([aria-checked=true],[aria-selected=true])";
  // A full-row plan heading occupies even the empty auto-fit tracks. Cap a headed three-plan grid at three tracks.
  appendElement(document.head, "style").textContent = `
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
.l9-cards > [data-l9-plan]{flex:1 1 8em;padding:var(--lg-space-md);text-align:center}
.l9-cards{grid-template-columns:repeat(auto-fit,minmax(min(8em,100%),1fr))}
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
[data-l9-line],[data-l9-daily],[data-l9-total]{display:grid;grid-template-columns:minmax(0,1fr) fit-content(60%);align-items:baseline;gap:var(--lg-space-sm)}
[data-l9-daily]{padding:var(--lg-space-sm);border-radius:var(--lg-radius-md);background:${role("button_secondary_bg")};color:var(--lg-dyn-ink-on-button_secondary_bg,inherit);font-weight:bold}
[data-l9-label]{min-width:0;overflow-wrap:anywhere;text-align:start}
[data-l9-amount],[data-l9-save]{overflow-wrap:anywhere;text-align:end}
[data-l9-discount] [data-l9-amount],[data-l9-save]{color:var(--lg-dyn-ink-checkout-discount,${role("error")})}
[data-l9-total]{padding-block-start:var(--lg-space-sm);border-top:thin solid ${role("border")};font-weight:bold}
[data-l9-guarantee]{color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
`;
}

// A Checkout's own discount and save colour is scoped to that part.
// Without it the part keeps the theme rule in installCheckoutLayout.
export function installDiscountColour(host: HTMLElement, colour: FunnelColour | undefined): void {
  if (!colour) return;
  host.setAttribute("data-l9-discount-colour", colour);
  const id = "lg-l9-discount-" + colour;
  if (document.getElementById(id)) return;
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", id);
  const part = '[data-l9-discount-colour="' + colour + '"]';
  sheet.textContent = `${part} [data-l9-discount] [data-l9-amount],${part} [data-l9-save]{color:${role(colour)}}`;
}

// Summary look (Lines / Boxed) and the secure line under the payment, installed only for a Checkout that stores them.
export function installSummaryLook(host: HTMLElement, look: string | undefined): void {
  if (look) host.setAttribute("data-l9-summary-look", look);
  if (document.getElementById("lg-l9-summary-look")) return;
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", "lg-l9-summary-look");
  // The lock and the muted line follow walk controller.ts:2298-2300 (#paymentSecurity), in theme roles.
  sheet.textContent = `
[data-l9-summary-look=boxed] [data-l9-summary]{padding:var(--lg-space-md);border:1px solid ${role("border")};border-radius:var(--lg-radius-md);background:${role("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit)}
[data-l9-summary-look=lines] [data-l9-summary] > :not(:last-child){padding-block-end:var(--lg-space-sm);border-bottom:thin solid ${role("border")}}
[data-l9-secure]{overflow-wrap:anywhere;text-align:center;font-size:.875em;color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
[data-l9-secure]::before{content:"\\1F512\\FE0E";margin-inline-end:var(--lg-space-xs)}
`;
}

export function installPlanBadgeStyle(): void {
  if (document.getElementById("lg-plan-badge-style")) return;
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", "lg-plan-badge-style");
  const grey = '[data-l9-unpicked-badge-colour="grey"]';
  const unpicked = '[data-l9-plan]:not([aria-checked="true"]):not([aria-selected="true"])';
  const textOnly = '[data-l9-badge-look="text_only"]';
  sheet.textContent = `
[data-l9-badge-look="square_tag"] [data-l9-badge]{border-radius:var(--lg-radius-sm)}
${textOnly} [data-l9-badge]{padding:0;background:none;color:var(--lg-dyn-checkout-badge)}
${grey}:not(${textOnly}) ${unpicked} [data-l9-badge],${grey} ${unpicked} [data-l9-popular]{background:${role("text_muted")};color:var(--lg-dyn-ink-on-text_muted,${role("card_background")});border-color:${role("text_muted")}}
${grey}${textOnly} ${unpicked} [data-l9-badge]{color:var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")})}
`;
}

export function installPlanCardStyle(host: HTMLElement): void {
  if (document.getElementById("lg-plan-card-style")) return;
  const desktop = getComputedStyle(host).getPropertyValue("--lg-bp-desktop-min").trim() || "768px";
  const columns = '[data-l9-columns-desktop="side_side"]';
  const grid = columns + " .l9-plans";
  const circle = '[data-l9-selected="circle_left"] [data-l9-mode="buy"] .l9-cards';
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", "lg-plan-card-style");
  // Explicit columns override the auto-fit tracks, including the more specific headed three-card rule.
  // The checked border and left radio follow walk 6620ff0, src/client/controller.ts:1746 (makePlans).
  sheet.textContent = `
${grid}{display:grid;grid-template-columns:minmax(0,1fr)!important}
${columns} .l9-tabs{overflow:visible}
${columns} .l9-cards .l9-row{grid-template-columns:minmax(0,1fr)}
${columns} .l9-cards [data-l9-popular]{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
@media (min-width: ${desktop}){
${grid}{grid-template-columns:none!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
${grid} > [data-l9-heading]{grid-row:1;grid-column:var(--l9-plan-column)}
${grid}:has(> [data-l9-heading]) > [data-l9-plan]{grid-row:2}
}
${circle} .l9-row{position:relative;grid-template-columns:minmax(0,1fr);padding-inline-start:calc(1.15em + var(--lg-space-sm))}
${circle} .l9-dot{position:absolute;inset-inline-start:0;top:50%;transform:translateY(-50%)}
${circle} [aria-checked=true]{border-color:${role("accent")}}
[data-l9-pick-motion="pop"]{animation:l9-plan-pop 200ms ease-out}
[data-l9-pick-motion="glow"]{animation:l9-plan-glow 320ms ease-out}
@keyframes l9-plan-pop{50%{transform:scale(1.035)}}
@keyframes l9-plan-glow{50%{box-shadow:0 0 .65em .12em ${role("accent")}}}
@media (prefers-reduced-motion: reduce){[data-l9-pick-motion]{animation:none}}
`;
}

// P13 (R6): one Checkout's own plan-card look. The theme's choices sit on :root (installStyle); this part's choices
// sit on its host and these rules out-rank them (doubled attribute). Installed only when a part stores one of them.
const OWN_ATTRS = { selected: "data-l9-own-selected", crossed: "data-l9-own-crossed", plans_in: "data-l9-own-plans-in" } as const;
export function installPlanOverrideStyle(
  host: HTMLElement,
  look: { selected?: string; crossed?: string; crossed_colour?: FunnelColour; badge_colour?: FunnelColour; plans_in?: string } | undefined,
): string | undefined {
  const colours: [string, FunnelColour | undefined][] = [
    ["--lg-dyn-checkout-crossed-colour", look?.crossed_colour], ["--lg-dyn-checkout-badge", look?.badge_colour]];
  let any = false;
  for (const [key, name] of Object.entries(OWN_ATTRS)) {
    const value = look?.[key as keyof typeof OWN_ATTRS];
    if (value && (key !== "plans_in" || value === "one_by_one")) { host.setAttribute(name, value); any = true; }
    else host.removeAttribute(name);
  }
  // The theme's contrast inks were worked out for the theme colours: fall back to the plain colour instead.
  const vars: [string, string | undefined][] = [
    ...colours.map(([name, colour]): [string, string | undefined] => [name, colour && funnelColourCss(colour)]),
    ["--lg-dyn-ink-checkout-card-crossed", look?.crossed_colour && "initial"],
    ["--lg-dyn-ink-checkout-filled-crossed", look?.crossed_colour && "initial"],
    ["--lg-dyn-ink-checkout-badge", look?.badge_colour && (ownColourInk(look.badge_colour) ?? "initial")],
  ];
  for (const [name, value] of vars) {
    if (value) { host.style.setProperty(name, value); any = true; }
    else if (host.style.getPropertyValue?.(name)) host.style.removeProperty(name);
  }
  if (!any || document.getElementById("lg-l9-own-plan-style")) return look?.selected;
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", "lg-l9-own-plan-style");
  const picked = "[data-l9-plan]:is([aria-checked=true],[aria-selected=true])";
  const own = (attr: string, value?: string) => value ? `[${attr}="${value}"][${attr}]` : `[${attr}][${attr}]`;
  const sel = OWN_ATTRS.selected, crossed = OWN_ATTRS.crossed;
  const circle = `${own(sel, "circle_left")}[data-l9-mode="buy"] .l9-cards`;
  sheet.textContent = `
${own(sel)} ${picked}{border-color:${role("border")};box-shadow:none;background:${role("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit);--l9-filled-muted:initial;--l9-filled-crossed:initial;--l9-filled-price:initial}
${own(sel)} ${picked}::after{content:none}
${own(sel)}:not([${sel}="circle_left"]) .l9-cards .l9-row{padding-inline-start:0}
${own(sel, "outline")} ${picked},${own(sel, "circle_left")} ${picked}{border-color:${role("accent")};box-shadow:inset 0 0 0 1px ${role("accent")}}
${own(sel, "filled")} ${picked}{background:${role("button_secondary_bg")};color:var(--lg-dyn-ink-on-button_secondary_bg,inherit);--l9-filled-muted:${role("text_muted")};--l9-filled-crossed:var(--lg-dyn-checkout-crossed-colour);--l9-filled-price:${role("success")}}
${own(sel, "tick")} ${picked}::after{content:"\\2713";position:absolute;inset-inline-end:var(--lg-space-xs);inset-block-end:0}
${circle} .l9-row{position:relative;grid-template-columns:minmax(0,1fr);padding-inline-start:calc(1.15em + var(--lg-space-sm))}
${circle} .l9-dot{position:absolute;inset-inline-start:0;top:50%;transform:translateY(-50%)}
${own(crossed)} [data-l9-crossed]{color:inherit}
${own(crossed, "strike_muted")} [data-l9-crossed]{color:var(--l9-filled-muted,${role("text_muted")})}
${own(crossed, "strike_colour")} [data-l9-crossed]{color:var(--lg-dyn-checkout-crossed-colour)}
${own(OWN_ATTRS.plans_in, "one_by_one")} .l9-plans > [data-l9-plan]{animation:l9-own-plan-in 360ms ease-out both}
${[2, 3, 4, 5, 6].map(n => `${own(OWN_ATTRS.plans_in, "one_by_one")} .l9-plans > [data-l9-plan]:nth-of-type(${n}){animation-delay:${(n - 1) * 120}ms}`).join("\n")}
@keyframes l9-own-plan-in{from{opacity:0;transform:translateY(.5em)}}
@media (prefers-reduced-motion: reduce){[${OWN_ATTRS.plans_in}] .l9-plans > [data-l9-plan]{animation:none}}
`;
  return look?.selected;
}

export function installPlanLookStyle(): void {
  if (document.getElementById("lg-plan-look-style")) return;
  const sheet = appendElement(document.head, "style");
  sheet.setAttribute("id", "lg-plan-look-style");
  const prices = (look: string) => {
    const row = `[data-l9-price-look="${look}"] .l9-row`;
    return `${row} [data-l9-price],${row} [data-l9-unit] > b`;
  };
  const ribbon = (host: string) =>
    `${host}[data-l9-mode] .l9-plans [data-l9-popular],${host}[data-l9-mode] .l9-panel [data-l9-popular]`;
  const shape = "[data-l9-ribbon-look]";
  const band = '[data-l9-ribbon-look="band_above_card"]';
  const corner = '[data-l9-ribbon-look="corner_tag"]';
  const pulse = '[data-l9-most-popular-ribbon="gentle_pulse"] [data-l9-popular]';
  const size = "[data-l9-plan-size]";
  // The top band and the separate unit label follow walk 6620ff0, src/client/controller.ts:1746.
  // Keep the ribbon in flow so a wrapped label reserves its full height.
  sheet.textContent = `
${prices("price_tag")}{display:inline-block;width:fit-content;max-width:100%;box-sizing:border-box;padding:.1em .5em .1em .75em;clip-path:polygon(0 50%,.5em 0,100% 0,100% 100%,.5em 100%);background:${role("surface_wash")};color:${role("text_primary")}}
${prices("big_digits_small_cents")}{font-size:1.6em;line-height:1.15;font-weight:bold}
[data-l9-price-look="big_digits_small_cents"] .l9-cents{font-size:.6em;line-height:0;vertical-align:super}
${shape} [data-l9-plan]:has([data-l9-popular]),${shape} .l9-panel:has([data-l9-popular]){display:flex;flex-direction:column;align-items:stretch}
${shape}[data-l9-mode=buy] .l9-cards > [data-l9-plan]:has(> [data-l9-popular]){padding:0}
${shape}[data-l9-mode=buy] .l9-cards [data-l9-popular] + .l9-row{margin:var(--l9-plan-padding,var(--lg-space-md))}
${shape} .l9-panel > [data-l9-popular],${shape} .l9-panel > .l9-ribbons:has(> [data-l9-popular]){order:-1}
${shape} .l9-ribbons:has(> [data-l9-popular]){margin-inline:0}
${corner} .l9-ribbons:has(> [data-l9-popular]){flex-direction:row-reverse}
${ribbon(shape)}{display:block;top:0;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;text-align:center;border:0;padding:var(--lg-space-xs) var(--lg-space-sm)}
${ribbon(band)}{width:100%;border-radius:var(--lg-radius-md) var(--lg-radius-md) 0 0}
${ribbon(corner)}{width:fit-content;margin-inline-start:auto;font-size:.8em;border-radius:0;border-start-end-radius:var(--lg-radius-md);border-end-start-radius:var(--lg-radius-sm)}
${ribbon("[data-l9-ribbon-colour]")}{background:var(--l9-ribbon-bg);color:${role("button_primary_text")}}
${pulse}{animation:l9-ribbon-pulse 3s ease-in-out infinite}
@keyframes l9-ribbon-pulse{50%{opacity:.84}}
@media (prefers-reduced-motion: reduce){${pulse}{animation:none!important}}
[data-l9-plan-size="compact"]{--l9-plan-padding:var(--lg-space-sm);--l9-plan-font-size:.875em}
[data-l9-plan-size="large"]{--l9-plan-padding:var(--lg-space-lg);--l9-plan-font-size:1.125em}
${size} [data-l9-plan],${size} .l9-panel{font-size:var(--l9-plan-font-size)}
${size}[data-l9-mode=buy] .l9-cards > [data-l9-plan],${size} .l9-list .l9-row,${size} .l9-panel .l9-row,${size}[data-l9-mode=one_tap] .l9-row{padding:var(--l9-plan-padding)}
${size} .l9-tabs [role=tab]{padding:calc(var(--l9-plan-padding) / 2)}
${size} .l9-cards .l9-row{grid-template-columns:minmax(0,1fr)}
${size} .l9-cards .l9-info,${size} .l9-cards .l9-amount{max-width:100%}
${size} .l9-cards [data-l9-popular]{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere}
`;
}

export function installOneTapStyle(): void {
  appendElement(document.head, "style").textContent = `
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

export function installAddonRadioStyle(): void {
  if (document.getElementById("lg-l9-addon-radio")) return;
  const style = appendElement(document.head, "style");
  style.setAttribute("id", "lg-l9-addon-radio");
  style.textContent = `
[data-l9-mode=one_tap] label[data-l9-plan]{flex:auto;padding:0;text-align:start;overflow:visible}
[data-l9-mode=one_tap] input.l9-dot{appearance:none;margin:0;font:inherit;cursor:pointer}
`;
}

// P13 (R6) add-on look (Skip as a button, the line under the button, plain price lines). Installed once, only when a
// one-tap Checkout stores one of these settings: with none stored the page keeps today's stylesheet byte for byte.
export function installAddonLookStyle(): void {
  if (document.getElementById("lg-l9-addon-look")) return;
  const style = appendElement(document.head, "style");
  style.setAttribute("id", "lg-l9-addon-look");
  style.textContent = `
[data-l9-skip][data-l9-skip-button]{box-sizing:border-box;padding:var(--lg-space-sm) var(--lg-space-md);border:1px solid ${role("border")};border-radius:var(--lg-radius-md);background:${role("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit);text-decoration:none}
[data-l9-under-button]{margin:var(--lg-space-xs) 0 0;text-align:center;font-size:.8em;overflow-wrap:anywhere;color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
[data-l9-addon-lines=plain] [data-l9-plan]{border-width:0 0 1px;border-radius:0;background:none;box-shadow:none}
`;
}

export function appendElement<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K): HTMLElementTagNameMap[K] {
  return parent.appendChild(document.createElement(tag));
}

export function checkoutPart(parent: HTMLElement, part: string | SummaryAmount, text = ""): HTMLElement {
  const el = appendElement(parent, "div");
  const name = typeof part === "string" ? part : part.kind;
  if (name === "discount") el.setAttribute("data-l9-line", "");
  el.setAttribute("data-l9-" + name, "");
  if (typeof part === "string") {
    el.textContent = text;
  } else {
    const label = appendElement(el, "span");
    label.setAttribute("data-l9-label", "");
    label.textContent = text;
    const amount = appendElement(el, "span");
    amount.setAttribute("data-l9-amount", "");
    amount.textContent = part.amount;
  }
  return el;
}

