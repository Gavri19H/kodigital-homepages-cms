// A ranked row can contain other numbers (for example, an age). Use the
// displayed percentage so the bar follows the same calculation and rounding.
// This helper is also embedded in the script-free canvas painter.
export function rankBarWidth(text: string): string | undefined {
  var match = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(text);
  if (match) return Math.max(0, Math.min(100, Number(match[1]!.replace(",", ".")))) + "%";
}

export const rankBarCss = `
[data-lg-rank-bars]{--lg-rank-wash:color-mix(in srgb,var(--lg-dyn-role-surface_wash,#f0f4f8) 60%,transparent);background-image:linear-gradient(var(--lg-rank-wash),var(--lg-rank-wash))!important}
[data-lg-rank-bar]{position:relative;isolation:isolate;padding:8px 10px;border-radius:8px}
[data-lg-rank-bar]::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--lg-rank-bar);background:var(--lg-rank-colour,var(--lg-accent));opacity:.22;z-index:-1;border-radius:inherit;pointer-events:none}
[data-lg-rank-bar] :is([data-component-type="TextBlock"],[data-lg-vtext]):has(>[data-lg-var]:only-child){display:flex;align-items:baseline}
[data-lg-rank-bar] [data-lg-var]:only-child{margin-inline-start:auto;padding-inline-start:.5em;font-variant-numeric:tabular-nums}
@media(prefers-reduced-motion:no-preference){
  @keyframes lg-rank-grow{from{width:0}}
  [data-lg-rank-bar]:not([data-lg-reveal="wait"])::before{animation:lg-rank-grow .5s ease-out both;transition:width .5s ease-out}
}`;
