import type { ControlId } from "../../types";
import { button, content, layout, motion, offerParts, questions } from "./reasons";

// M03 — Side by side with the next part. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/side-by-side-with-the-next-part":
    "Section validation rejects layout.row on a ContinueButton. Pairing also edits its neighbour.",
  "part-choice/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio’s placement action to assign a shared row ID to adjacent parts and check the three-part limit.",
  "part-picture-answers/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio placement action to assign the same layout.row to the adjacent parts.",
  "part-multi-select/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: a placement action that assigns one layout.row to the adjacent parts and enforces the three-part limit.",
  "part-yes-no/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio row placement action to assign a shared row ID to contiguous parts and enforce the three-part limit.",
  "part-dropdown/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio placement operation that sets a shared row ID on adjacent parts and enforces the three-part limit.",
  "part-number/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio row placement that groups adjacent parts and enforces the three-part limit.",
  "part-slider/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio row action that updates adjacent parts together and enforces the three-part limit.",
  "part-date/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio row-pairing action. It assigns a shared row to neighbouring parts and enforces the three-part limit.",
  "part-email/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio placement operation that assigns a shared row to adjacent parts and enforces the three-part limit.",
  "part-phone/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio row placement on both adjacent parts with its three-part limit.",
  "part-name/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio row-pairing action to update both adjacent parts and enforce the three-part limit.",
  "part-address/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: the Studio row action that pairs neighbouring parts and enforces the three-part limit.",
  "part-zip/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio row placement to set layout.row on adjacent parts and enforce the three-part limit.",
  "part-free-text/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio row placement action to set the shared row ID on both neighbours and enforce the three-part limit.",
  "part-amount/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: a row action that updates the adjacent parts together and enforces the three-part limit.",
  "part-car/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: Studio row placement to assign a shared row ID to adjacent parts and enforce the three-part limit.",
  "part-tick-box/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: Studio placement on adjacent parts with the three-part row limit.",
  "part-question-group/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row action that updates both neighbours and enforces the three-part limit.",
  "part-contact/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row action that updates both neighbours and enforces the three-part limit.",
  "part-headline/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbouring parts' row membership.",
  "part-subheadline/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbouring parts' row membership.",
  "part-text/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-highlight/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-picture/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-beforeafter/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-table/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-divider/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-iconlist/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-trust/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-legal/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-card/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row operation that assigns the same layout.row to the adjacent parts.",
  "part-group/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row operation that assigns the same layout.row to the adjacent parts.",
  "part-columns/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row operation that assigns the same layout.row to the adjacent parts.",
  "part-grid/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row operation that assigns the same layout.row to the adjacent parts.",
  "part-slides/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row action for both neighbouring parts.",
  "part-foldout/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row action for both neighbouring parts.",
  "part-sticky/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio row action for both neighbouring parts.",
  "part-loading-steps/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: a Studio layout action that groups both neighbouring parts.",
  "part-ring-loader/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio layout action that groups both neighbouring parts.",
  "part-line-chart/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: the Studio layout action that puts both neighbouring parts in the same row.",
  "part-bars-chart/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: the Studio row editor to assign the same layout.row to both parts.",
  "part-cycle/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: the Studio row editor to assign the same layout.row to both parts.",
  "part-scale/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
  "part-rating/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action to put this part and its neighbour in the same row.",
  "part-reviews/style/more-style/side-by-side-with-the-next-part":
    "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
  "part-timer/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
  "part-in-page-progress/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that groups both neighbouring parts in the same layout row.",
  "part-scratch/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a placement action that puts both neighbouring parts in the same row.",
  "part-plan-stages/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio action that places both neighbouring parts in one row.",
  "part-story/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: a Studio action that places both neighbouring parts in one row.",
  "part-addon-offer/style/more-placement/side-by-side-with-the-next-part":
    "NEEDS: the Studio placement action to display this add-on's actual row.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/side-by-side-with-the-next-part": button,
  "part-choice/style/more-style/side-by-side-with-the-next-part": questions,
  "part-picture-answers/style/more-style/side-by-side-with-the-next-part": questions,
  "part-multi-select/style/more-style/side-by-side-with-the-next-part": questions,
  "part-yes-no/style/more-style/side-by-side-with-the-next-part": questions,
  "part-dropdown/style/more-style/side-by-side-with-the-next-part": questions,
  "part-number/style/more-style/side-by-side-with-the-next-part": questions,
  "part-slider/style/more-style/side-by-side-with-the-next-part": questions,
  "part-date/style/more-style/side-by-side-with-the-next-part": questions,
  "part-email/style/more-style/side-by-side-with-the-next-part": questions,
  "part-phone/style/more-style/side-by-side-with-the-next-part": questions,
  "part-name/style/more-style/side-by-side-with-the-next-part": questions,
  "part-address/style/more-style/side-by-side-with-the-next-part": questions,
  "part-zip/style/more-style/side-by-side-with-the-next-part": questions,
  "part-free-text/style/more-style/side-by-side-with-the-next-part": questions,
  "part-amount/style/more-style/side-by-side-with-the-next-part": questions,
  "part-car/style/more-style/side-by-side-with-the-next-part": questions,
  "part-tick-box/style/more-placement/side-by-side-with-the-next-part": questions,
  "part-question-group/style/more-placement/side-by-side-with-the-next-part": questions,
  "part-contact/style/more-placement/side-by-side-with-the-next-part": questions,
  "part-headline/style/more-placement/side-by-side-with-the-next-part": content,
  "part-subheadline/style/more-placement/side-by-side-with-the-next-part": content,
  "part-text/style/more-placement/side-by-side-with-the-next-part": content,
  "part-highlight/style/more-placement/side-by-side-with-the-next-part": content,
  "part-picture/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-beforeafter/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-table/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-iconlist/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-trust/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-legal/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-divider/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a placement action that updates both neighbours' row membership.",
  "part-card/style/more-placement/side-by-side-with-the-next-part": layout,
  "part-group/style/more-placement/side-by-side-with-the-next-part": layout,
  "part-columns/style/more-placement/side-by-side-with-the-next-part": layout,
  "part-grid/style/more-placement/side-by-side-with-the-next-part": layout,
  "part-slides/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio row action for both neighbouring parts.",
  "part-foldout/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio row action for both neighbouring parts.",
  "part-sticky/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio row action for both neighbouring parts.",
  "part-loading-steps/style/more-style/side-by-side-with-the-next-part": motion,
  "part-ring-loader/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-line-chart/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-bars-chart/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-cycle/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-scale/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-rating/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-reviews/style/more-style/side-by-side-with-the-next-part": motion,
  "part-timer/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-in-page-progress/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-scratch/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-plan-stages/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-story/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-addon-offer/style/more-placement/side-by-side-with-the-next-part": offerParts,
};
