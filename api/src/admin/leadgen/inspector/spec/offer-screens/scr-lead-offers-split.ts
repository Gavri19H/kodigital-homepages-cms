import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-lead-offers-split";
const content = (label: string) => controlId(entry, "Content", label);

export const part: EntrySpecPart = {
  entry,
  bindings: {},
  pendingReasons: {
    // The overview returns distinct URLs for each record. Text-only readout
    // rows cannot open the edit pages (auction-buckets-handlers.ts:395–404).
    [content("Lead offers")]: "NEEDS: overview list with the selected split's links.offers edit destinations",
    [content("Traffic splits")]: "NEEDS: overview list with every split's name, kind, buckets and links.split",
    // L9b-16 returns field, label, op and typed values (auction-buckets-handlers.ts:368–373).
    // The catalogue row also shows each source section and the answer's display label.
    [content("Answer values the split reads")]: "NEEDS: split-overview read-only rows joining bucket fields to their source section and answer labels",
    [content("Rules")]: "NEEDS: selected split and funnel rule summaries with their editor links",
    // The selected variant owns auction_id. The board resolves its name and
    // writes the assignment in Funnel settings (quotes-tabs/funnel.ts:595–615).
    [content("Funnel version uses")]: "NEEDS: selected variant's split name and Funnel settings destination",
    [content("")]: "NEEDS: per-button overview links to the selected split, simulator, lead offer, rules and product split",
  },
};
