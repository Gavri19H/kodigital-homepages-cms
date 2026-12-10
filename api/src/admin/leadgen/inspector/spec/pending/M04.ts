import type { ControlId } from "../../types";
import { button, content, layout, motion, offerParts, questions } from "./reasons";

// M04 — Custom height (drag the edge). Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/height":
    "Custom height needs the pixel measurement from dragging the edge. It has no fixed chip value.",
  "part-choice/style/more-style/height":
    "NEEDS: measured height in pixels for the Custom chip.",
  "part-picture-answers/style/more-style/height":
    "NEEDS: Studio canvas height for Custom (drag the edge).",
  "part-multi-select/style/more-style/height":
    "NEEDS: canvas drag measurement for the Custom height option.",
  "part-yes-no/style/more-style/height":
    "NEEDS: the measured canvas height for Custom (drag the edge). This chip has no fixed pixel value.",
  "part-dropdown/style/more-style/height":
    "NEEDS: the canvas drag’s measured height for the Custom chip.",
  "part-number/style/more-style/height":
    "NEEDS: canvas height picker for the measured custom_px value of Custom (drag the edge).",
  "part-slider/style/more-style/height":
    "NEEDS: the height measured by the canvas for Custom (drag the edge) in design_overrides.size.height.",
  "part-date/style/more-style/height":
    "NEEDS: the canvas height picker for design_overrides.size.height. Custom (drag the edge) stores the measured pixel height.",
  "part-email/style/more-style/height":
    "NEEDS: the Studio height drag measurement for the Custom choice on design_overrides.size.height.",
  "part-phone/style/more-style/height":
    "NEEDS: canvas height picker for the measured design_overrides.size.height.custom_px.",
  "part-name/style/more-style/height":
    "NEEDS: a height picker that uses the canvas measurement for Custom (drag the edge).",
  "part-address/style/more-style/height":
    "NEEDS: a measured custom height for design_overrides.size.height.custom_px.",
  "part-zip/style/more-style/height":
    "NEEDS: the canvas height picker. Custom (drag the edge) saves a measured design_overrides.size.height.custom_px.",
  "part-free-text/style/more-style/height":
    "NEEDS: canvas size picker. Custom (drag the edge) stores the measured custom_px value.",
  "part-amount/style/more-style/height":
    "NEEDS: the canvas height measurement for Custom (drag the edge). An existing custom height must keep its measured pixels.",
  "part-car/style/more-style/height":
    "NEEDS: the measured canvas height for Custom (drag the edge).",
  "part-tick-box/style/more-placement/height":
    "NEEDS: the canvas height for Custom (drag the edge).",
  "part-question-group/style/more-placement/height":
    "NEEDS: a QuestionGrid height picker that gets custom_px from dragging the canvas edge.",
  "part-contact/style/more-placement/height":
    "NEEDS: a Stack height picker that gets custom_px from dragging the canvas edge.",
  "part-headline/style/more-placement/height":
    "NEEDS: a height editor that supplies the pixel measurement for Custom (drag the edge).",
  "part-subheadline/style/more-placement/height":
    "NEEDS: a height editor that supplies the pixel measurement for Custom (drag the edge).",
  "part-text/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-highlight/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-picture/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-beforeafter/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-table/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-iconlist/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-trust/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-legal/style/more-placement/height":
    "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-card/style/more-placement/height":
    "NEEDS: the height from dragging the edge for the Custom choice.",
  "part-group/style/more-placement/height":
    "NEEDS: the height from dragging the edge for the Custom choice.",
  "part-columns/style/more-placement/height":
    "NEEDS: the height from dragging the edge for the Custom choice.",
  "part-grid/style/more-placement/height":
    "NEEDS: the height from dragging the edge for the Custom choice.",
  "part-slides/style/more-placement/height":
    "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-foldout/style/more-placement/height":
    "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-sticky/style/more-placement/height":
    "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-loading-steps/style/more-style/height":
    "NEEDS: the custom pixel height from the Studio edge-drag editor.",
  "part-ring-loader/style/more-placement/height":
    "NEEDS: the custom pixel height from the Studio edge-drag editor.",
  "part-bars-chart/style/more-placement/height":
    "NEEDS: the Studio height picker with its custom pixel measurement.",
  "part-cycle/style/more-placement/height":
    "NEEDS: the Studio height picker with its custom pixel measurement.",
  "part-scale/style/more-placement/height":
    "NEEDS: a placement editor for the custom height measured by dragging the edge.",
  "part-rating/style/more-placement/height":
    "NEEDS: a placement editor for the custom height measured by dragging the edge.",
  "part-reviews/style/more-style/height":
    "NEEDS: a placement editor for the custom height measured by dragging the edge.",
  "part-timer/style/more-placement/height":
    "NEEDS: a placement editor for the custom height measured by dragging the edge.",
  "part-in-page-progress/style/more-placement/height":
    "NEEDS: a placement editor that can take the custom height from dragging the edge.",
  "part-scratch/style/more-placement/height":
    "NEEDS: a placement editor that reads the custom height from dragging the edge.",
  "part-plan-stages/style/more-placement/height":
    "NEEDS: the pixel height measured by the Studio edge-drag editor.",
  "part-story/style/more-placement/height":
    "NEEDS: the pixel height measured by the Studio edge-drag editor.",
  "part-addon-offer/style/more-placement/height":
    "NEEDS: the Studio height action to read the selected add-on's height into this control.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/height": button,
  "part-choice/style/more-style/height": questions,
  "part-picture-answers/style/more-style/height": questions,
  "part-multi-select/style/more-style/height": questions,
  "part-yes-no/style/more-style/height": questions,
  "part-dropdown/style/more-style/height": questions,
  "part-number/style/more-style/height": questions,
  "part-slider/style/more-style/height": questions,
  "part-date/style/more-style/height": questions,
  "part-email/style/more-style/height": questions,
  "part-phone/style/more-style/height": questions,
  "part-name/style/more-style/height": questions,
  "part-address/style/more-style/height": questions,
  "part-zip/style/more-style/height": questions,
  "part-free-text/style/more-style/height": questions,
  "part-amount/style/more-style/height": questions,
  "part-car/style/more-style/height": questions,
  "part-tick-box/style/more-placement/height": questions,
  "part-question-group/style/more-placement/height": questions,
  "part-contact/style/more-placement/height": questions,
  "part-headline/style/more-placement/height": content,
  "part-subheadline/style/more-placement/height": content,
  "part-text/style/more-placement/height": content,
  "part-highlight/style/more-placement/height": content,
  "part-picture/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-beforeafter/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-table/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-iconlist/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-trust/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-legal/style/more-placement/height": "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
  "part-card/style/more-placement/height": layout,
  "part-group/style/more-placement/height": layout,
  "part-columns/style/more-placement/height": layout,
  "part-grid/style/more-placement/height": layout,
  "part-slides/style/more-placement/height": "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-foldout/style/more-placement/height": "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-sticky/style/more-placement/height": "NEEDS: a pixel height from the Custom (drag the edge) editor.",
  "part-loading-steps/style/more-style/height": motion,
  "part-ring-loader/style/more-placement/height": motion,
  "part-bars-chart/style/more-placement/height": motion,
  "part-cycle/style/more-placement/height": motion,
  "part-scale/style/more-placement/height": motion,
  "part-rating/style/more-placement/height": motion,
  "part-reviews/style/more-style/height": motion,
  "part-timer/style/more-placement/height": motion,
  "part-in-page-progress/style/more-placement/height": motion,
  "part-scratch/style/more-placement/height": motion,
  "part-plan-stages/style/more-placement/height": motion,
  "part-story/style/more-placement/height": motion,
  "part-addon-offer/style/more-placement/height": offerParts,
};
