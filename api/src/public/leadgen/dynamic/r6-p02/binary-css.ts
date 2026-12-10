// The Studio preview and lazy visitor pack use the same state and role selectors.
const button = ".lg-yesno";
const selected = ':is([aria-checked=true],[data-selected=true],.lg-selected)';
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)))";
const surfaceInk = "var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,var(--lg-text)))";
const inkOnBrand = "var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,#fff))";
const fills = {
  filled: `background:var(--lg-answer-bg,${brand});color:${inkOnBrand};border-color:var(--lg-answer-bg,${brand})`,
  outline: `background:transparent;color:${surfaceInk};border:1.5px solid var(--lg-answer-bg,${brand})`,
  soft: `background:color-mix(in srgb,var(--lg-answer-bg,${brand}) 14%,transparent);color:${surfaceInk};border-color:transparent`,
  link: `background:transparent;color:${brand};border-color:transparent;box-shadow:none;text-decoration:underline`,
};

export const binaryCss = [
  ...(["yes", "no"] as const).flatMap(answer => Object.entries(fills).map(([fill, rules]) => {
    const value = answer === "yes" ? "true" : "false";
    return `${button}[data-binary-${answer}_fill=${fill}] > .lg-btn.lg-btn-answer[data-lg-choice="${value}"]{${rules}}`;
  })),
  // Resting fill and selection are independent. A chosen Soft or Text link
  // must remain distinguishable even on a theme which uses no tick marker.
  ...(["yes", "no"] as const).map(answer =>
    `${button}[data-binary-${answer}_fill] > .lg-btn.lg-btn-answer[data-lg-choice="${answer === "yes"}"]${selected}{box-shadow:inset 0 0 0 2px var(--lg-answer-bg,${brand})}`),
  // Must outrank the shared answer-media placement rule (l2/shared/media-markup.ts mediaCss, specificity 0,5,0).
  ...(["emoji", "icon", "picture", "none"] as const).map(kind =>
    `.lg-answer-group${button}[data-binary-media_kind=${kind}] [data-lg-choice] .lg-l2-media.lg-l2-media:not([data-l2-media=${kind}]){display:none}`),
  ...(["yes", "no"] as const).flatMap(answer => {
    const choice = `${button}[data-binary-picked=outline]:not([data-binary-${answer}-marker]) > .lg-btn.lg-btn-answer[data-lg-choice="${answer === "yes"}"]`;
    return [
      `${choice}${selected}{background:transparent;color:${surfaceInk};border:2px solid var(--lg-answer-bg,${brand});box-shadow:none}`,
      `${choice} :is(.lg-check-hollow,.lg-check-badge){display:none}`,
    ];
  }),
  ...Object.entries({ s: 16, m: 20, l: 24 }).map(([size, px]) =>
    `${button}[data-binary-tick_size=${size}] [data-l2-tick]{font-size:${px}px}`),
  ...Object.entries({ s: 14, m: 16 }).map(([size, px]) =>
    `${button}[data-binary-text_size=${size}] .l2-tick-label > span{font-size:${px}px}`),
  `${button}[data-binary-tick_role] [data-l2-tick]{accent-color:var(--lg-binary-tick)}`,
  `${button}[data-binary-tick_role] [data-l2-switch] [data-l2-tick]:checked{background:var(--lg-binary-tick)}`,
  `${button}[data-binary-link_role] .l2-tick-label [data-l2-link]{color:var(--lg-binary-link)}`,
].join("\n");
