import type { ControlId } from "../../types";
import { button, layout, motion, offerParts, questions } from "./reasons";

// M01 — Saved looks. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-button/content/advanced/saved-looks":
    "The Studio has no registered handlers for applying and saving a Button look.",
  "part-number/content/advanced/saved-looks":
    "NEEDS: L1-G3-6 actions for applying and saving a part look.",
  "part-slider/content/advanced/saved-looks":
    "NEEDS: L1-G3-6 handlers for Apply a saved look and Save this look.",
  "part-date/content/advanced/saved-looks":
    "NEEDS: L1-G3-6 handlers for Apply a saved look and Save this look.",
  "part-address/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying a saved look and saving this look.",
  "part-zip/content/advanced/saved-looks":
    "NEEDS: registered Studio actions for Apply a saved look and Save this look.",
  "part-amount/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a part look.",
  "part-question-group/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-contact/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-headline/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers must apply and save the selected part's look.",
  "part-subheadline/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers must apply and save the selected part's look.",
  "part-text/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-highlight/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-picture/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-beforeafter/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-table/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-divider/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-iconlist/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-trust/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-legal/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-card/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-group/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-columns/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-grid/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a part look.",
  "part-slides/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-foldout/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-sticky/content/advanced/saved-looks":
    "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-loading-steps/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a LoadingSteps look.",
  "part-ring-loader/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a ring look.",
  "part-line-chart/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a Visual look.",
  "part-bars-chart/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a Visual look.",
  "part-cycle/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a Visual look.",
  "part-scale/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a Scale look.",
  "part-rating/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a Rating look.",
  "part-reviews/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a Reviews look.",
  "part-timer/content/advanced/saved-looks":
    "NEEDS: Studio actions for applying and saving a Timer look.",
  "part-in-page-progress/content/advanced/saved-looks":
    "NEEDS: Studio handlers for applying and saving a look.",
  "part-scratch/content/advanced/saved-looks":
    "NEEDS: Studio actions to apply and save a Scratch card look.",
  "part-plan-stages/content/advanced/saved-looks":
    "NEEDS: apply and save handlers for Plan stages looks (L1-G4-2).",
  "part-story/content/advanced/saved-looks":
    "NEEDS: apply and save handlers for Story looks (L1-G4-2).",
  "part-addon-offer/content/advanced/saved-looks":
    "NEEDS: Studio handlers to save and apply a part look.",
  "part-get-app/content/advanced/saved-looks":
    "NEEDS: Studio storage and actions to save and apply a GetApp look.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-button/content/advanced/saved-looks": button,
  "part-number/content/advanced/saved-looks": questions,
  "part-slider/content/advanced/saved-looks": questions,
  "part-date/content/advanced/saved-looks": questions,
  "part-address/content/advanced/saved-looks": questions,
  "part-zip/content/advanced/saved-looks": questions,
  "part-amount/content/advanced/saved-looks": questions,
  "part-question-group/content/advanced/saved-looks": questions,
  "part-contact/content/advanced/saved-looks": questions,
  "part-headline/content/advanced/saved-looks": "NEEDS: L1-G4-2 / saved look actions.",
  "part-subheadline/content/advanced/saved-looks": "NEEDS: L1-G4-2 / saved look actions.",
  "part-text/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-highlight/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-picture/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-beforeafter/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-table/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-iconlist/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-trust/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-legal/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-divider/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
  "part-card/content/advanced/saved-looks": layout,
  "part-group/content/advanced/saved-looks": layout,
  "part-columns/content/advanced/saved-looks": layout,
  "part-grid/content/advanced/saved-looks": layout,
  "part-slides/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-foldout/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-sticky/content/advanced/saved-looks": "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
  "part-loading-steps/content/advanced/saved-looks": motion,
  "part-ring-loader/content/advanced/saved-looks": motion,
  "part-line-chart/content/advanced/saved-looks": motion,
  "part-bars-chart/content/advanced/saved-looks": motion,
  "part-cycle/content/advanced/saved-looks": motion,
  "part-scale/content/advanced/saved-looks": motion,
  "part-rating/content/advanced/saved-looks": motion,
  "part-reviews/content/advanced/saved-looks": motion,
  "part-timer/content/advanced/saved-looks": motion,
  "part-in-page-progress/content/advanced/saved-looks": motion,
  "part-scratch/content/advanced/saved-looks": motion,
  "part-plan-stages/content/advanced/saved-looks": motion,
  "part-story/content/advanced/saved-looks": motion,
  "part-addon-offer/content/advanced/saved-looks": offerParts,
  "part-get-app/content/advanced/saved-looks": offerParts,
};
