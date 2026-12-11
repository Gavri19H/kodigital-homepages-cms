// Client-safe: the visitor packs import this module, so it has no server imports.
export type IconListStyle = {
  marker?: "each" | "tick" | "dot" | "number"; look?: "tick_list" | "tiles" | "cards" | "lines";
  // KR6-P05-22..25: absent = every row, All at once (gap 0.3 s once One by one), Left.
  max?: number; items_appear?: "one_by_one"; gap_s?: number; align?: "center";
};

// All rules are scoped to a stored option or to an explicit text alignment on an icon list.
// CSS counts the rows after either pack has drawn them, regardless of pack registration order.
export const iconlistPositionsCss = Array.from({ length: 50 }, (_, i) =>
  `.lg-text-list[data-p05-item-reveal]>.lg-text-li:nth-child(${i + 1}){--lg-p05-item:${i}}` +
  `.lg-text-list[data-p05-limit="${i + 1}"]>.lg-text-li:nth-child(n+${i + 2}){display:none!important}`,
).join("");

export const iconlistStyleCss = `
.lg-text-list[data-p05-list-look]:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr);gap:.5em;min-width:0}
.lg-text-list[data-p05-list-look="tiles"]:not([hidden]){grid-template-columns:repeat(2,minmax(0,1fr))}
.lg-text-list[data-p05-list-look="cards"]>.lg-text-li,.lg-text-list[data-p05-list-look="tiles"]>.lg-text-li{padding:.7em;border:1px solid var(--lg-dyn-role-border,var(--lg-role-border,#ddd));border-radius:var(--lg-radius-md,.5em);background:var(--lg-dyn-role-surface,var(--lg-role-surface,#fff));min-width:0}
.lg-text-list[data-p05-list-look="lines"]>.lg-text-li+.lg-text-li{padding-block-start:.5em;border-block-start:1px solid var(--lg-dyn-role-border,var(--lg-role-border,#ddd))}
.lg-text-list[data-p05-list-look]>.lg-text-li>span:last-child{min-width:0;overflow-wrap:anywhere}
.lg-text-list[data-p05-align="center"]>.lg-text-li{justify-content:center}
.lg-text-list[data-p05-marker="number"]{counter-reset:p05-iconlist}
.lg-text-list[data-p05-marker="number"]>.lg-text-li{counter-increment:p05-iconlist}
.lg-text-list:is([data-p05-marker="tick"],[data-p05-marker="dot"],[data-p05-marker="number"])>.lg-text-li>:first-child{display:none}
.lg-text-list[data-p05-marker]>.lg-text-li::before{align-self:center;flex:none;color:var(--lg-list-icon-colour,var(--lg-dyn-role-success,var(--lg-role-success,currentColor)));font-size:var(--lg-list-icon-size,1em)}
.lg-text-list[data-p05-marker="tick"]>.lg-text-li::before{content:'✓'}
.lg-text-list[data-p05-marker="dot"]>.lg-text-li::before{content:'•'}
.lg-text-list[data-p05-marker="number"]>.lg-text-li::before{content:counter(p05-iconlist) '.'}
@media(prefers-reduced-motion:no-preference){
@keyframes lg-p05-list-enter{from{opacity:0}to{opacity:1}}
.lg-text-list[data-p05-reveal-active]>.lg-text-li{animation:lg-p05-list-enter var(--lg-dyn-motion-ms,300ms) ease-out backwards;animation-delay:calc(var(--lg-p05-gap,.3s)*var(--lg-p05-item,0))}
}
@media(max-width:480px){
.lg-text-list[data-p05-list-look][data-l3-icon-columns-phones="1"]:not([hidden]){grid-template-columns:minmax(0,1fr)}
.lg-text-list[data-p05-list-look][data-l3-icon-columns-phones="2"]:not([hidden]){grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
