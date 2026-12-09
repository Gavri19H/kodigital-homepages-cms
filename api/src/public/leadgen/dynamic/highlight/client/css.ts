export function highlightCss(): string {
  const root = ".lg-dyn-highlight";
  const rowLook = `${root}[data-hl-look="tiles_row"]`;
  const numberAndTiles = `${root}[data-hl-look="number_and_tiles"]`;

  // L6b-13 renders a tile row containing tiles, each with a value and label.
  const columns = [1, 2, 3, 4].map(count => `
${rowLook}[data-hl-tiles="${count}"] [data-hl-tile-row],
${numberAndTiles}[data-hl-tiles="${count}"] [data-hl-tile-row] {
  grid-template-columns: repeat(${count}, minmax(0, 1fr));
}`).join("\n");

  return `
${root}[data-hl-look] {
  box-sizing: border-box;
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
}
${root}[data-hl-look="plain"] {
  color: var(--lg-dyn-role-text_primary);
}
${root}[data-hl-look="card"],
${root}[data-hl-look="soft_tint"],
${root}[data-hl-look="solid_panel"] {
  padding: var(--lg-space-md);
  border-radius: var(--lg-radius-md);
}
${root}[data-hl-look="card"] {
  background-color: var(--lg-dyn-role-card_background);
  border: 1px solid var(--lg-dyn-role-border);
}
${root}[data-hl-look="soft_tint"] {
  background-color: var(--lg-dyn-role-surface_wash);
  border: 1px solid var(--lg-dyn-role-brand_primary);
}
${root}[data-hl-look="circle"] {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  inline-size: min(100%, 10rem);
  aspect-ratio: 1;
  /* Centre the ring within the renderer's zero-margin figure layout. */
  margin-inline: auto !important;
  padding: var(--lg-space-md);
  border: 2px solid var(--lg-dyn-role-brand_primary);
  border-radius: 50%;
}
${root}[data-hl-look="solid_panel"] {
  background-color: var(--lg-dyn-role-brand_primary);
}
${rowLook},
${numberAndTiles} {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--lg-space-sm);
}
${rowLook}:has([data-hl-tile-row]:not([hidden]) [data-hl-tile]:not([hidden])) > strong {
  display: none;
}
${rowLook} [data-hl-tile-row]:not([hidden]),
${numberAndTiles} [data-hl-tile-row]:not([hidden]) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--lg-space-sm);
  margin: 0;
  padding: 0;
}
${columns}
${rowLook} [data-hl-tile]:not([hidden]),
${numberAndTiles} [data-hl-tile]:not([hidden]) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  gap: var(--lg-space-xs);
  padding: var(--lg-space-sm);
  border-radius: var(--lg-radius-md);
  background-color: var(--lg-dyn-role-surface_wash);
}
${rowLook} [data-hl-tile-value],
${numberAndTiles} [data-hl-tile-value] {
  margin: 0;
  color: var(--lg-dyn-role-text_primary);
}
${rowLook} [data-hl-tile-label],
${numberAndTiles} [data-hl-tile-label] {
  margin: 0;
  color: var(--lg-dyn-role-text_muted);
}`;
}
