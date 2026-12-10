import { P17_ACTIONS, P17_PROVIDERS } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-lead-offers-split";
const content = (label: string) => controlId(entry, "Content", label);

function overview(describe: string) {
  return { kind: "readonly", source: "usage", describe } as const;
}

// P17. Read-only overview of GET /dyn/l8/split-overview (auction-buckets-handlers.ts:376) for the splits the open
// funnel uses (its versions' auction_id; on the Sections list, the funnels that use the section). Nothing is written.
export const part: EntrySpecPart = {
  entry,
  bindings: {
    [content("Lead offers")]: overview(P17_PROVIDERS.overviewOffers),
    [content("Traffic splits")]: overview(P17_PROVIDERS.overviewSplits),
    // Bucket fields with the source section and answer labels of GET /dyn/l8/quotes/:quote_id/answer-buckets.
    [content("Answer values the split reads")]: overview(P17_PROVIDERS.overviewAnswers),
    [content("Rules")]: overview(P17_PROVIDERS.overviewRules),
    // The version's split is set in Funnels board › Funnel settings (quotes-tabs/funnel.ts:595–615).
    [content("Funnel version uses")]: overview(P17_PROVIDERS.overviewVersion),
    // Each button opens the overview's own link for the selected split (links.split, links.offers, links.funnel_rules).
    [content("")]: { kind: "action", action: P17_ACTIONS.overviewLinks },
  },
  pendingReasons: {},
};
