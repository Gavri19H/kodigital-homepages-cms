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
  "scr-funnel-offer-rules", "scr-answer-offer-map", "scr-connections", "scr-build-path",
  "scr-traffic-split", "scr-lead-offer", "scr-lead-offers-split", "scr-product-offer", "scr-product-offer-split",
  "fn-routing",
  // FULL-FL: the Studio's own tool panels (their buttons run the Studio's commands, studio-screen-actions.ts) and Test links.
  "fn-add-part", "fn-library", "fn-preview", "scr-test-links",
] as const;
