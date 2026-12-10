import type { ControlId } from "../../types";
import { content, motion, offerParts, questions } from "./reasons";

// M05 — Custom width, pull-up, width in its row. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-choice/style/width":
    "NEEDS: measured width from the canvas drag for the Custom chip.",
  "part-picture-answers/style/width":
    "NEEDS: Studio canvas width for Custom (drag the edge). A size preset cannot supply the measured custom_px.",
  "part-multi-select/style/width":
    "NEEDS: canvas drag measurement for the Custom width option.",
  "part-dropdown/style/width":
    "NEEDS: the canvas drag’s measured width for the Custom chip.",
  "part-number/style/width":
    "NEEDS: canvas width picker for the measured custom_px value of Custom (drag the edge).",
  "part-slider/style/width":
    "NEEDS: the width measured by the canvas for Custom (drag the edge) in design_overrides.size.width.",
  "part-date/style/width":
    "NEEDS: the canvas width picker for design_overrides.size.width. Custom (drag the edge) stores the measured pixel width.",
  "part-email/style/width":
    "NEEDS: the Studio width drag measurement for the Custom choice on design_overrides.size.width.",
  "part-phone/style/width":
    "NEEDS: canvas width picker for the measured design_overrides.size.width.custom_px.",
  "part-name/style/width":
    "NEEDS: a width picker that uses the canvas measurement for Custom (drag the edge).",
  "part-address/style/width":
    "NEEDS: the canvas width picker. Custom (drag the edge) stores the measured design_overrides.size.width.custom_px.",
  "part-zip/style/width":
    "NEEDS: the canvas width picker. Custom (drag the edge) saves a measured design_overrides.size.width.custom_px.",
  "part-free-text/style/width":
    "NEEDS: canvas size picker. Custom (drag the edge) stores the measured custom_px value.",
  "part-amount/style/width":
    "NEEDS: the canvas width measurement for Custom (drag the edge). The fixed chips have stored widths, but the custom choice needs the measured pixels.",
  "part-car/style/width":
    "NEEDS: the measured canvas width for Custom (drag the edge).",
  "part-headline/style/width":
    "NEEDS: a width editor that supplies the pixel measurement for Custom (drag the edge).",
  "part-subheadline/style/width":
    "NEEDS: a width editor that supplies the pixel measurement for Custom (drag the edge).",
  "part-text/style/width":
    "NEEDS: a pixel measurement from the Custom (drag the edge) width editor.",
  // l3/options.ts:12,567 restricts pull_up to containers.
  "part-rating/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: a pull-up setting that the Rating validator accepts. The existing group applies only to containers.",
  "part-timer/style/more-placement/width-in-its-row":
    "NEEDS: L1-G4-11. The Timer conformance sample needs a picked timer_id. Its registered library tile supplies empty props.",
  "part-timer/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: a pull-up setting that the Timer validator accepts. The existing group applies only to containers.",
  "part-in-page-progress/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: pull_up support for InPageProgress. The shared validator accepts containers only.",
  "part-plan-stages/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: pull_up support for PlanStages.",
  "part-story/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: pull_up support for Story.",
  "part-checkout/style/width":
    "NEEDS: a Checkout width setting for Narrow card on desktop independent of Width in its row.",
  "part-get-app/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: a pull_up setting accepted on GetApp. The registered group accepts containers only.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-choice/style/width": questions,
  "part-picture-answers/style/width": questions,
  "part-multi-select/style/width": questions,
  "part-dropdown/style/width": questions,
  "part-number/style/width": questions,
  "part-slider/style/width": questions,
  "part-date/style/width": questions,
  "part-email/style/width": questions,
  "part-phone/style/width": questions,
  "part-name/style/width": questions,
  "part-address/style/width": questions,
  "part-zip/style/width": questions,
  "part-free-text/style/width": questions,
  "part-amount/style/width": questions,
  "part-car/style/width": questions,
  "part-headline/style/width": content,
  "part-subheadline/style/width": content,
  "part-text/style/width": content,
  "part-rating/style/more-placement/pull-up-over-the-part-above": motion,
  "part-timer/style/more-placement/width-in-its-row": motion,
  "part-timer/style/more-placement/pull-up-over-the-part-above": motion,
  "part-in-page-progress/style/more-placement/pull-up-over-the-part-above": motion,
  "part-plan-stages/style/more-placement/pull-up-over-the-part-above": motion,
  "part-story/style/more-placement/pull-up-over-the-part-above": motion,
  "part-checkout/style/width": offerParts,
  "part-get-app/style/more-placement/pull-up-over-the-part-above": offerParts,
};
