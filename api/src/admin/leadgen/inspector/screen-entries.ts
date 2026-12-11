// INT-M19 gate fix: the Studio's screen entry ids live in this import-free leaf so
// ui-section-studio can read them at module load. screen-host.ts (which re-exports
// them) sits on an import cycle (engine -> spec/parts-offers -> rule-fields -> ui-quotes
// -> ui -> ui-sections -> ui-section-studio), so reading them through it found them
// still undefined ("STUDIO_SCREEN_ENTRIES is not iterable") whenever an inspector module
// loaded first.
// FULL-INT (brief step 6, P16/P17 hunks H1, M08): every catalogue screen entry must be reachable in the real editor.
// The offer screens (P16 four, P17 five) and "Who sees which funnel" (M08 links; C-9: the funnels that use the
// section) open from the Studio's screen switcher; P16's own "Funnel offer tools" top-bar menu is removed.
export const STUDIO_SCREEN_ENTRIES = [
  "screen-settings", "section-settings", "existing-funnels",
  "scr-funnel-offer-rules", "scr-answer-offer-map", "scr-build-path",
  "scr-traffic-split", "scr-lead-offer", "scr-lead-offers-split", "scr-product-offer", "scr-product-offer-split",
  "fn-routing",
  // FULL-FL: the Studio's own tool panels (their buttons run the Studio's commands, studio-screen-actions.ts).
  "fn-add-part", "fn-library", "fn-preview",
] as const;
// FULL-FO (C-28): Funnel connections and Test links ("Connections and events") live on the quote editor, where the
// connector editor and the test-link inputs are (quote-offer-screens.ts). The Studio's screen switcher shows them as
// plain links to that page (studio-screen-actions.ts): the funnel being edited, or on the Sections list path each
// funnel that uses the section (C-9).
export const STUDIO_SCREEN_LINKS = [
  { id: "scr-connections", tab: "dyn-connectors" },
  { id: "scr-test-links", tab: "dyn-flow" },
] as const;
