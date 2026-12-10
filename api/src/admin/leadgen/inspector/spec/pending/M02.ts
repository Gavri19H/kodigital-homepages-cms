import type { ControlId } from "../../types";
import { motion, offerParts } from "./reasons";

// M02 — Look for the whole funnel. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-headline/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no entry for this part.",
  "part-subheadline/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no entry for this part.",
  "part-text/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-highlight/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-picture/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-beforeafter/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-table/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-divider/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-iconlist/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-trust/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-legal/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-group/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. Group has no funnel-default target.",
  "part-columns/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. Columns has no funnel-default target.",
  "part-grid/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. Grid has no funnel-default target.",
  "part-slides/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-foldout/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-sticky/style/look-for-the-whole-funnel":
    "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-loading-steps/style/look-for-the-whole-funnel":
    "NEEDS: a LoadingSteps entry in FUNNEL_DEFAULT_TARGETS.",
  "part-ring-loader/style/look-for-the-whole-funnel":
    "NEEDS: a Ring loader entry in FUNNEL_DEFAULT_TARGETS.",
  "part-line-chart/style/look-for-the-whole-funnel":
    "NEEDS: a Line chart target for the funnel look actions.",
  "part-bars-chart/style/look-for-the-whole-funnel":
    "NEEDS: a Visual funnel-default target and its apply/reset actions.",
  "part-cycle/style/look-for-the-whole-funnel":
    "NEEDS: a Visual funnel-default target and its apply/reset actions.",
  "part-scale/style/look-for-the-whole-funnel":
    "NEEDS: a Scale entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
  "part-rating/style/look-for-the-whole-funnel":
    "NEEDS: a Rating destination in FUNNEL_DEFAULT_TARGETS for this funnel’s look.",
  "part-reviews/style/look-for-the-whole-funnel":
    "NEEDS: a Reviews entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
  "part-timer/style/look-for-the-whole-funnel":
    "NEEDS: a Timer entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
  "part-scratch/style/look-for-the-whole-funnel":
    "NEEDS: a Scratch card destination in FUNNEL_DEFAULT_TARGETS.",
  "part-plan-stages/style/look-for-the-whole-funnel":
    "NEEDS: L8b-07 funnel-default target for Plan stages.",
  "part-story/style/look-for-the-whole-funnel":
    "NEEDS: L8b-07 funnel-default target for Story.",
  "part-addon-offer/style/look-for-the-whole-funnel":
    "NEEDS: L8b-07 funnel default targets and Studio handlers for the add-on look.",
  "part-get-app/style/look-for-the-whole-funnel":
    "NEEDS: a GetApp setting in the funnel theme and its FUNNEL_DEFAULT_TARGETS entry.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-headline/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07.",
  "part-subheadline/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07.",
  "part-text/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-highlight/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-picture/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-beforeafter/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-table/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-iconlist/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-trust/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-legal/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-divider/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  "part-group/style/look-for-the-whole-funnel": "Needs L1-G4-2 / L8b-07. Group has no funnel-default target.",
  "part-columns/style/look-for-the-whole-funnel": "Needs L1-G4-2 / L8b-07. Columns has no funnel-default target.",
  "part-grid/style/look-for-the-whole-funnel": "Needs L1-G4-2 / L8b-07. Grid has no funnel-default target.",
  "part-slides/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-foldout/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-sticky/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  "part-loading-steps/style/look-for-the-whole-funnel": motion,
  "part-ring-loader/style/look-for-the-whole-funnel": motion,
  "part-line-chart/style/look-for-the-whole-funnel": motion,
  "part-bars-chart/style/look-for-the-whole-funnel": motion,
  "part-cycle/style/look-for-the-whole-funnel": motion,
  "part-scale/style/look-for-the-whole-funnel": motion,
  "part-rating/style/look-for-the-whole-funnel": motion,
  "part-reviews/style/look-for-the-whole-funnel": motion,
  "part-timer/style/look-for-the-whole-funnel": motion,
  "part-scratch/style/look-for-the-whole-funnel": motion,
  "part-plan-stages/style/look-for-the-whole-funnel": motion,
  "part-story/style/look-for-the-whole-funnel": motion,
  "part-addon-offer/style/look-for-the-whole-funnel": offerParts,
  "part-get-app/style/look-for-the-whole-funnel": offerParts,
};
