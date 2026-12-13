// The comparison host supplies validated local variables to both the canvas and the interactive slider.
export const shade = "color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 45%,transparent)";
export const overlayCss = `
[data-lg-compare-custom]>:is([data-lg-compare],[data-p06-compare-preview]){width:100%;height:var(--lg-compare-height,auto)}
[data-lg-compare-custom] [data-lg-compare-label]{display:flex;flex-direction:column;gap:.15em;top:24px;background:none;padding:0;max-width:44%;line-height:1.1;color:var(--lg-compare-colour,var(--lg-dyn-role-button_primary_text,#fff));text-shadow:0 1px 5px var(--lg-dyn-role-text_primary,#0009)}
[data-lg-compare-custom] [data-lg-compare-label=left]{left:24px}
[data-lg-compare-custom] [data-lg-compare-label=right]{right:24px}
[data-lg-compare-custom] [data-lg-compare-label]>small{font-size:var(--lg-compare-label-size,inherit);font-weight:var(--lg-compare-label-weight,inherit);letter-spacing:.06em}
[data-lg-compare-custom] [data-lg-compare-label]>strong{font-size:var(--lg-compare-caption-size,inherit);font-weight:var(--lg-compare-caption-weight,bolder)}
[data-lg-compare-custom] [data-lg-compare-chips=bottom]{position:absolute;inset:auto min(6%,24px) 24px;display:flex;max-width:none;flex-wrap:nowrap;gap:8px;justify-content:space-between;pointer-events:none}
[data-lg-compare-custom] [data-lg-compare-chips=bottom]>span{min-width:0;flex:1 1 auto;padding:8px 4px;color:var(--lg-compare-colour,var(--lg-dyn-role-button_primary_text,#fff));text-align:center;font-size:11px;font-weight:600;border-radius:10px;background:color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 30%,transparent);backdrop-filter:blur(4px);white-space:normal;overflow-wrap:anywhere}
[data-lg-compare-custom] [data-p06-compare-preview]>img{max-height:var(--lg-compare-height,none);object-fit:cover}
[data-lg-compare-custom] [data-p06-compare-shade]{position:absolute;inset:0;background:linear-gradient(180deg,${shade},transparent 35%,transparent 65%,${shade})}
[data-lg-compare-custom] [data-p06-compare-handle]{position:absolute;inset-block:0;width:3px;transform:translateX(-50%);background:var(--lg-dyn-role-card_background,var(--lg-card,#fff));display:grid;align-items:center}
[data-lg-compare-custom] [data-p06-compare-handle]::before{content:"‹ ›";display:grid;place-content:center;width:2.75rem;height:2.75rem;transform:translateX(-50%);border-radius:50%;background:var(--lg-dyn-role-card_background,var(--lg-card,#fff));color:var(--lg-dyn-role-text_primary,inherit)}`;
