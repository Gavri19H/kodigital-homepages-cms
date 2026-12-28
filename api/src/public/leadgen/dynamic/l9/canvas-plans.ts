import { escapeHtml } from "../../../../editor/sanitize";
import { funnelColourCss, ownColourInk, type FunnelColour } from "../../designs/colour";
import { badgeColours } from "./badge";
import type { ProjectedProps, PreviewPricing } from "./model";
import { role } from "./plan-css";

// The Section editor's canvas runs no visitor scripts. These are the plan cards as client/plans.ts builds them,
// without anything to press or to reach by Tab. checkoutLayoutCss places them; the rules here are the ones the visitor's
// scripts add for a Checkout that stores a look of its own (client/style.ts: a change there belongs here too).
export function canvasPlansCss(desktopMin: string): string {
  // A skeleton on the same screen styles every [data-l9-preview-plan]. One step stronger than it, weaker than the layout.
  const host = "div[data-l9-priced]:where([data-l9-mode=buy])";
  const grid = '[data-l9-columns-desktop="side_side"] .l9-plans';
  const columns = '[data-l9-columns-desktop="side_side"] .l9-cards';
  const circle = '[data-l9-selected="circle_left"][data-l9-mode="buy"] .l9-cards';
  // A part's own Picked plan and Old price take the plain colours: the theme's contrast inks belong to the theme's choice.
  const own = '[data-l9-own-selected]';
  const picked = '[data-l9-plan]:is([aria-checked="true"],[aria-selected="true"])';
  const text = '[data-l9-badge-look="text_only"]';
  const grey = '[data-l9-unpicked-badge-colour="grey"]';
  const unpicked = '[data-l9-plan]:not([aria-checked="true"])';
  const price = (look: string) => `[data-l9-price-look="${look}"] .l9-row :is([data-l9-price],[data-l9-unit] > b)`;
  const ribbon = (look: string) => `[data-l9-ribbon-look${look}][data-l9-mode] :is(.l9-plans,.l9-panel) [data-l9-popular]`;
  const size = "[data-l9-plan-size]";
  return `
${host} > [data-l9-preview-part=plans]:has(> .l9-plans){display:block}
${host} [data-l9-plan]{display:block;align-content:center;justify-content:normal;gap:0;border-color:${role("border")};background:${role("card_background")}}
${host} [data-l9-unit] > small{color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")}))}
${host} :is(.l9-plans,.l9-panel) + [data-l9-preview-renewal]{display:block;margin-block-start:var(--lg-space-md);color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
${grid}{display:grid;grid-template-columns:minmax(0,1fr)!important}
${host} .l9-tabs [role=tab]{text-align:center}
[data-l9-columns-desktop="side_side"] .l9-tabs{overflow:visible}
${columns} .l9-row,${size} .l9-cards .l9-row{grid-template-columns:minmax(0,1fr)}
${columns} [data-l9-popular],${size} .l9-cards [data-l9-popular]{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
@media (min-width:${desktopMin}){
${grid}{grid-template-columns:none!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
${grid} > [data-l9-heading]{grid-row:1;grid-column:var(--l9-plan-column)}
${grid}:has(> [data-l9-heading]) > [data-l9-plan]{grid-row:2}
}
${circle} .l9-row{position:relative;grid-template-columns:minmax(0,1fr);padding-inline-start:calc(1.15em + var(--lg-space-sm))}
${circle} .l9-dot{position:absolute;inset-inline-start:0;top:50%;transform:translateY(-50%)}
${circle} [aria-checked=true]{border-color:${role("accent")}}
[data-l9-own-selected="circle_left"] ${picked}{box-shadow:inset 0 0 0 1px ${role("accent")}}
[data-l9-selected="filled"]${own} ${picked}{--l9-filled-muted:${role("text_muted")};--l9-filled-crossed:var(--lg-dyn-checkout-crossed-colour);--l9-filled-price:${role("success")}}
[data-l9-own-crossed="strike_muted"][data-l9-crossed-look] [data-l9-crossed]{color:var(--l9-filled-muted,${role("text_muted")})}
[data-l9-own-crossed="strike_colour"][data-l9-crossed-look] [data-l9-crossed]{color:var(--lg-dyn-checkout-crossed-colour)}
[data-l9-badge-look="square_tag"] [data-l9-badge]{border-radius:var(--lg-radius-sm)}
${text} [data-l9-badge]{padding:0;background:none;color:var(--lg-dyn-checkout-badge)}
${grey}:not(${text}) ${unpicked} [data-l9-badge],${grey} ${unpicked} [data-l9-popular]{background:${role("text_muted")};color:var(--lg-dyn-ink-on-text_muted,${role("card_background")});border-color:${role("text_muted")}}
${grey}${text} ${unpicked} [data-l9-badge]{color:var(--lg-dyn-ink-checkout-card-muted,${role("text_muted")})}
${price("price_tag")}{display:inline-block;width:fit-content;max-width:100%;box-sizing:border-box;padding:.1em .5em .1em .75em;clip-path:polygon(0 50%,.5em 0,100% 0,100% 100%,.5em 100%);background:${role("surface_wash")};color:${role("text_primary")}}
${price("big_digits_small_cents")}{font-size:1.6em;line-height:1.15;font-weight:bold}
[data-l9-price-look="big_digits_small_cents"] .l9-cents{font-size:.6em;line-height:0;vertical-align:super}
[data-l9-ribbon-look] :is([data-l9-plan],.l9-panel):has([data-l9-popular]){display:flex;flex-direction:column;align-items:stretch}
[data-l9-ribbon-look][data-l9-mode=buy] .l9-cards > [data-l9-plan]:has(> [data-l9-popular]){padding:0}
[data-l9-ribbon-look][data-l9-mode=buy] .l9-cards [data-l9-popular] + .l9-row{margin:var(--l9-plan-padding,var(--lg-space-md))}
[data-l9-ribbon-look] .l9-panel > [data-l9-popular]{order:-1}
${ribbon("")}{display:block;top:0;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;text-align:center;border:0;padding:var(--lg-space-xs) var(--lg-space-sm)}
${ribbon("=band_above_card")}{width:100%;border-radius:var(--lg-radius-md) var(--lg-radius-md) 0 0}
${ribbon("=corner_tag")}{width:fit-content;margin-inline-start:auto;font-size:.8em;border-radius:0;border-start-end-radius:var(--lg-radius-md);border-end-start-radius:var(--lg-radius-sm)}
[data-l9-plan-size="compact"]{--l9-plan-padding:var(--lg-space-sm);--l9-plan-font-size:.875em}
[data-l9-plan-size="large"]{--l9-plan-padding:var(--lg-space-lg);--l9-plan-font-size:1.125em}
${size} :is([data-l9-plan],.l9-panel){font-size:var(--l9-plan-font-size)}
${size}[data-l9-mode=buy] .l9-cards > [data-l9-plan],${size} :is(.l9-list,.l9-panel) .l9-row{padding:var(--l9-plan-padding)}
${size} .l9-tabs [role=tab]{padding:calc(var(--l9-plan-padding) / 2)}
${size} .l9-cards :is(.l9-info,.l9-amount){max-width:100%}
`;
}

type Look = NonNullable<ProjectedProps["plan_cards_look"]>;

export function canvasPlansAttrs(look: Look | undefined, selected: string, crossed: string): string {
  const values: Record<string, string | undefined> = {
    mode: "buy", selected, "crossed-look": crossed, "own-selected": look?.selected, "own-crossed": look?.crossed,
    "columns-desktop": look?.columns_desktop === "side_side" ? "side_side" : undefined,
    "badge-look": look?.badge_look, "unpicked-badge-colour": look?.unpicked_badge_colour,
    "price-look": look?.price_look === "plain" ? undefined : look?.price_look,
    "ribbon-look": look?.ribbon_look, "plan-size": look?.size === "regular" ? undefined : look?.size,
  };
  const own = look?.crossed_colour as FunnelColour | undefined;
  const vars = [...badgeColours(look), ["--lg-dyn-checkout-crossed-colour", own && funnelColourCss(own)],
    ["--lg-dyn-ink-checkout-card-crossed", own && "initial"], ["--lg-dyn-ink-checkout-filled-crossed", own && "initial"]]
    .map(([name, value]) => value ? `${name}:${value};` : "").join("");
  return Object.entries(values).map(([name, value]) => value ? ` data-l9-${name}="${escapeHtml(value)}"` : "").join("") +
    (vars ? ` style="${escapeHtml(vars)}"` : "");
}

export function canvasPlans(props: ProjectedProps, prices: PreviewPricing, options: {
  look: string; selected: string; label: string; unit: string;
  copy: (key: string) => { name: string; note?: string; ribbon?: string };
}): string {
  const { look, selected, label, unit, copy } = options;
  const cards = props.plan_cards_look;
  const span = (mark: string, text: string | undefined, tag = "span") =>
    text ? `<${tag} data-l9-${mark}>${escapeHtml(text)}</${tag}>` : "";
  const digits = (text: string) => {
    const cents = cards?.price_look === "big_digits_small_cents" && prices.cents
      ? /(.[\p{Nd}〇一二三四五六七八九]+)([^\p{Nd}〇一二三四五六七八九]*)$/u.exec(text) : null;
    return cents ? `${escapeHtml(text.slice(0, cents.index))}<span class="l9-cents">${escapeHtml(cents[1]!)}</span>${escapeHtml(cents[2]!)}` : escapeHtml(text);
  };
  // Tabs: a row of names, and under it the picked plan in full.
  const tabs = look === "tabs";
  const plans = prices.products.map((product, index) => {
    const item = props.items?.[product.key];
    const { name, note, ribbon } = copy(product.key);
    const picked = product.key === prices.picked;
    if (tabs && !picked) return "";
    const hasUnit = props.price_shown !== "total" && !product.once;
    const colour = cards?.ribbon_colour as FunnelColour | undefined;
    const ink = colour && ownColourInk(colour);
    // Grey takes the ribbon's ground only: the ink of an own colour stays, as the visitor's does.
    const ribbonCss = colour && (picked || cards?.unpicked_badge_colour !== "grey")
      ? `background:${role(colour)};color:${ink ?? role("button_primary_text")}` : ink && `color:${ink}`;
    const ribbonStyle = ribbonCss ? ` style="${escapeHtml(ribbonCss)}"` : "";
    const popular = !ribbon ? "" : look === "cards"
      ? `<span data-l9-popular class="lg-badge"${ribbonStyle}>${escapeHtml(ribbon)}</span>` : `<b data-l9-popular${ribbonStyle}>${escapeHtml(ribbon)}</b>`;
    const dot = look === "list" || !tabs && selected === "circle_left" ? '<span class="l9-dot" aria-hidden="true"></span>' : "";
    const image = item?.media
      ? `<img ${prices.deferMedia ? "data-l9-src" : "src"}="${escapeHtml(item.media)}" alt="${escapeHtml(item.media_alt ?? "")}">` : "";
    const today = '<span class="l9-prices">' +
      (product.crossed ? span("crossed", product.crossed, "s") + '<span class="l9-arrow" aria-hidden="true">\u2192</span>' : "") +
      `<span data-l9-price>${digits(product.total)}</span></span>`;
    const perUnit = !hasUnit ? "" : `<span data-l9-unit>${span("crossed", product.crossedUnit, "s")}<b>${digits(product.price)}</b>` +
      (unit ? `<small>${escapeHtml(unit)}</small>` : "") + "</span>";
    const heading = item?.heading
      ? `<span data-l9-heading${tabs ? "" : ` style="--l9-plan-column:${index + 1}"`}>${escapeHtml(item.heading)}</span>` : "";
    const body = `${popular}<span class="l9-row">${dot}${image}<span class="l9-info">${span("name", name, "b")}` +
      span("badge", product.badge || item?.badge) + span("note", note) + (hasUnit ? today : "") +
      `</span><span class="l9-amount">${hasUnit ? perUnit : today}</span></span>`;
    return heading + (tabs ? body
      : `<div data-l9-plan="${escapeHtml(product.key)}" data-l9-preview-plan${picked ? " data-picked" : ""} role="radio" aria-checked="${picked}">${body}</div>`);
  }).join("");
  if (tabs) {
    const row = prices.products.map(({ key }) =>
      `<div data-l9-plan="${escapeHtml(key)}" role="tab" aria-selected="${key === prices.picked}">${escapeHtml(copy(key).name)}</div>`).join("");
    return `<div class="l9-plans l9-tabs" role="tablist" aria-label="${escapeHtml(label)}">${row}</div><div class="l9-panel" role="tabpanel">${plans}</div>`;
  }
  return `<div class="l9-plans l9-${look}" role="radiogroup" aria-label="${escapeHtml(label)}">${plans}</div>`;
}
