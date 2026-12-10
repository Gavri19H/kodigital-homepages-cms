// Leaf module: NO imports. Widget ids of full-editor slice P17, in registration order (widgets/ids.ts appends them).
// Reserved names: "r6-p17", "r6-p17-2", "r6-p17-3". Add an id here in the same commit that registers it in ./p17.ts.
// r6-p17: one stored field of an offer-screen record (text, or chips through a value map), or a screen-only switch.
export const P17_FIELD_WIDGET = "r6-p17";
// r6-p17-2: the traffic split simulator's visitor facts, kept in step with its #lg-sim-context request JSON.
export const P17_VISITOR_WIDGET = "r6-p17-2";
// r6-p17-3: the Apple Pay domain file editor (GET/PUT /dyn/l10/site-files) inside Product offer › Payment.
export const P17_APPLE_PAY_WIDGET = "r6-p17-3";
export const IDS: readonly string[] = [P17_FIELD_WIDGET, P17_VISITOR_WIDGET, P17_APPLE_PAY_WIDGET];

// Read-only providers and actions that ./p17.ts registers with inspector.readonly / inspector.action.
export const P17_PROVIDERS = {
  splitSharesCaps: "p17-split-shares-caps",
  offerFacebook: "p17-offer-facebook-status",
  offerTestStatus: "p17-offer-test-status",
  offerCap: "p17-offer-cap-today",
  offerUsage: "p17-offer-usage",
  overviewOffers: "p17-overview-lead-offers",
  overviewSplits: "p17-overview-splits",
  overviewAnswers: "p17-overview-answer-values",
  overviewRules: "p17-overview-rules",
  overviewVersion: "p17-overview-version",
  productPeers: "p17-product-split-peers",
  productReady: "p17-product-ready",
  productTestLink: "p17-product-test-link",
  productSplitWhy: "p17-product-split-why",
} as const;

export const P17_ACTIONS = {
  offerPage: "p17-offer-page",
  offerTestVisit: "p17-offer-test-visit",
  offerTestRun: "p17-offer-test-run",
  offerSchema: "p17-offer-schema",
  overviewLinks: "p17-overview-links",
  productForce: "p17-product-force",
} as const;
