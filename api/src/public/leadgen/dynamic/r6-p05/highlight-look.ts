// The same scoped rules run in the visitor's optional pack and in script-free previews.
export const highlightAppearanceCss = `
[data-hl-number-colour] > .lg-dyn-highlight > strong { color:var(--hl-number-colour) }
[data-hl-label-position="above"] > .lg-dyn-highlight,
[data-hl-label-position="beside"] > .lg-dyn-highlight { display:grid; min-inline-size:0; align-items:center }
[data-hl-label-position="above"] > .lg-dyn-highlight { grid-template-columns:minmax(0,1fr) }
[data-hl-label-position="beside"] > .lg-dyn-highlight { grid-template-columns:minmax(0,auto) minmax(0,auto); justify-content:center; column-gap:var(--lg-space-sm,.5rem) }
[data-hl-label-position] > .lg-dyn-highlight > strong { overflow-wrap:anywhere; min-inline-size:0 }
[data-hl-label-position="above"] > .lg-dyn-highlight > figcaption,
[data-hl-label-position="beside"] > .lg-dyn-highlight > figcaption { display:contents }
[data-hl-label-position="above"] > .lg-dyn-highlight > figcaption > div { grid-row:1 }
[data-hl-label-position="beside"] > .lg-dyn-highlight > strong { grid-area:1/1 }
[data-hl-label-position="beside"] > .lg-dyn-highlight > figcaption > div { grid-area:1/2 }
[data-hl-label-position="beside"] > .lg-dyn-highlight > figcaption > small,
[data-hl-label-position="beside"] > .lg-dyn-highlight > :is([data-hl-tile-row],.lg-dyn-highlight) { grid-column:1/-1 }
[data-hl-tile-labels="normal"] [data-hl-tile-label] { text-transform:none; letter-spacing:normal }
[data-hl-tile-labels="caps_spaced"] [data-hl-tile-label] { text-transform:uppercase; letter-spacing:.1em }
`;
