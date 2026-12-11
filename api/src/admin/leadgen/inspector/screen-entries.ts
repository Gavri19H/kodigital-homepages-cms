// INT-M19 gate fix: the Studio's screen entry ids live in this import-free leaf so
// ui-section-studio can read them at module load. screen-host.ts (which re-exports
// them) sits on an import cycle (engine -> spec/parts-offers -> rule-fields -> ui-quotes
// -> ui -> ui-sections -> ui-section-studio), so reading them through it found them
// still undefined ("STUDIO_SCREEN_ENTRIES is not iterable") whenever an inspector module
// loaded first.
// FULL-INT (brief step 6, P16/P17 hunks H1, M08): every catalogue screen entry must be reachable in the real editor.
// The offer screens (P16 four, P17 five) and "Who sees which funnel" (M08 links; C-9: the funnels that use the
// section) open from the Studio's screen switcher; P16's own "Funnel offer tools" top-bar menu is removed.
// FULL-FN (conductor ruling C-27, catalogue group "Offers and auction (their own CMS tabs)"): the lead offer, traffic
// split, funnel offer rules, product offer, product-offer split and build path screens live on their own CMS pages
// (inspector/native-host.ts; the build path on the funnel editor). The Studio keeps one plain link per screen to that
// page (STUDIO_OFFER_PAGE_LINKS, drawn in the screen switcher).
export const STUDIO_SCREEN_ENTRIES = [
  "screen-settings", "section-settings", "existing-funnels",
  "scr-answer-offer-map", "scr-connections", "scr-lead-offers-split",
  "fn-routing",
  // FULL-FL: the Studio's own tool panels (their buttons run the Studio's commands, studio-screen-actions.ts) and Test links.
  "fn-add-part", "fn-library", "fn-preview", "scr-test-links",
] as const;

// Each moved screen and the page that holds it: the record of the funnels in view, else that kind's list page.
export const STUDIO_OFFER_PAGE_LINKS = [
  { entry: "scr-lead-offer", kind: "offer", list: "/admin/leadgen/offers" },
  { entry: "scr-traffic-split", kind: "auction", list: "/admin/leadgen/auction" },
  { entry: "scr-funnel-offer-rules", kind: "rules", list: "/admin/leadgen/auction" },
  { entry: "scr-product-offer", kind: "productOffer", list: "/admin/leadgen/dyn/l8/offers" },
  { entry: "scr-product-offer-split", kind: "productSplit", list: "/admin/leadgen/offers?show=split" },
  { entry: "scr-build-path", kind: "quote", list: "/admin/leadgen/quotes" },
] as const;
