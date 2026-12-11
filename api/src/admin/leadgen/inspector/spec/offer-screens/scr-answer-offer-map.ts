import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-answer-offer-map";
const mapping = (label: string) => controlId(entry, "Mapping", label);
const preview = (label: string) => controlId(entry, "Preview", label);
const offers = mapping("Offers on this section");
const edit = mapping("");
const payload = preview("What Allstate receives");
const overlay = preview("Show mapping on the page while editing");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // The table's Payload buttons delegate to the mapping drawer (ui-section-studio.ts:20395).
    // Move only the table wrapper, and only when its new slot is inside that same drawer.
    [offers]: {
      kind: "widget", widget: "offers-legacy", owner: "section", covers: [offers], owns: [],
      config: { selector: `[data-studio-drawer-panel="mapping"]:has([data-insp-control="${offers}"]) [data-studio-offers-table-wrap]` },
    },
    // L1-25 names this provider "Mapped answers". The selected-question view
    // must supply rows from its choices and output_value_map for the Saved value lock.
    [mapping("Value per answer (Allstate)")]: {
      kind: "readonly", source: "computed", describe: "Mapped answers",
    },
    // The edge default is sent for an absent answer (answers.ts:846, payload.ts:180).
    [mapping("When the answer is empty, send")]: {
      kind: "readonly", owner: "section", source: "computed", describe: "default_value", path: "answer_maps.$row.default_value",
    },
    // Both buttons open this question's Action tab, including the live-value review.
    // X3: the open section owns the row, so the screen works with or without a selected question (lock.ts reads the
    // selected question from the Studio).
    [edit]: { kind: "widget", widget: "lock", owner: "section", covers: [edit], owns: [], config: { view: "offer-map" } },
    // showPayloadPreview updates the pre from POST /sections/:id/validate-payload.
    // Only the output moves. The sample inputs and buttons stay with their handler.
    [payload]: {
      kind: "widget", widget: "offers-legacy", owner: "section", covers: [payload], owns: [],
      config: { selector: "[data-studio-payload-preview]" },
    },
    [overlay]: {
      kind: "widget", widget: "offers-legacy", owner: "section", covers: [overlay], owns: [],
      config: { selector: "[data-studio-overlay-toggle]" },
    },
    [mapping("Section")]: {
      kind: "widget", widget: "r6-p16", owner: "section", owns: [], config: { screen: entry, tab: "Mapping" },
      covers: ["Section","Where this answer goes","Change before sending","Car make sent as"].map(mapping),
    },
    [preview("Sample visitor")]: {
      kind: "widget", widget: "r6-p16", owner: "section", owns: [], config: { screen: entry, tab: "Preview" },
      covers: [preview("Sample visitor"), preview("")],
    },
  },
  pendingReasons: {},
};
