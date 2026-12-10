import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { slideChange, choices, displayField } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-slides";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-slides"),
  "part-slides/content/slides": {
    kind: "widget", widget: "list", covers: ["part-slides/content/slides"], owns: [], config: { mode: "children" },
  },
  // dynamic/l3/options.ts:389–402. Labels keep their slide positions, including empty strings.
  "part-slides/content/tab-labels-when-moving-with-tabs": {
    kind: "widget", widget: "list", covers: ["part-slides/content/tab-labels-when-moving-with-tabs"],
    owns: ["props.dyn.show_as.labels"], config: { mode: "values", path: "props.dyn.show_as.labels", max: 12, row: "text" },
  },
  // dynamic/l3/options.ts:466–469
  "part-slides/content/continue-label-on-the-last-slide": displayField("props.dyn.show_as.last_label", { absentOption: "" }),
  // dynamic/l3/options.ts:461–463 and dynamic/l3/client/slides.ts:81. An explicit dots also opens as Dots.
  "part-slides/style/move-between-slides-with": displayField("props.dyn.show_as.nav", {
    absentOption: "Dots", valueMap: choices({ Dots: "dots", Tabs: "tabs", Arrows: "arrows", "Swipe only": "swipe" }),
  }),
  // dynamic/l3/options.ts:464,470–472,465
  "part-slides/style/next-slide-peeks-in": displayField("props.dyn.show_as.peek"),
  "part-slides/animation/auto-play-every": displayField("props.dyn.show_as.autoplay_s", { absentOption: "0", number: { min: 0, max: 30 } }),
  "part-slides/action/continue-goes-through-the-slides-first": displayField("props.dyn.show_as.continue_through"),
  // dynamic/l3/options.ts:498–507. Funnel default also clears the change time, which needs a picked change;
  // switching or re-picking a change keeps the saved time.
  [slideChange]: {
    ...displayField("props.dyn.show_as.transition", {
      absentOption: "Funnel default", valueMap: choices({ Fade: "fade", "Slide across": "across", "Leave upward": "up" }),
    }),
    clears: { "Funnel default": ["props.dyn.show_as.transition_s"] },
  },
  // dynamic/l3/options.ts:456–460 keeps only SLIDE_START_TIMES (0.2–5 s).
  // dynamic/l3/options.ts:524–527 refuses a start wait while the next slide peeks in.
  "part-slides/animation/wait-before-the-first-slide": displayField("props.dyn.show_as.start_s", { number: { min: 0.2, max: 5 } }),
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-slides/style/space-between-slides": "NEEDS: L1-G4-21. K6a-22 applies only to stepped slides (dynamic/l3/options.ts:487–493).",
  "part-slides/style/dot-and-tab-colour": "NEEDS: L1-G4-21. Continuous scroll rejects K6a-23.",
  "part-slides/animation/slides-move": "NEEDS: L1-G4-21. Changing to continuous scroll must clear incompatible stepped settings.",
  "part-slides/animation/time-for-one-full-round-continuous-scroll":
    "NEEDS: a SCROLL_TIMES picker for continuous slides. A free number can invalidate the mode.",
  "part-slides/animation/time-on-each-slide-optional": "NEEDS: L1-G4-22. The list widget edits text. Slide times require picked numbers.",
  "part-slides/animation/slide-change-takes": "NEEDS: a conformance sample with a picked slide change. " +
    "dynamic/l3/options.ts:502–506 refuses transition_s without transition, and no checked record stores one.",
  "part-slides/animation/pause-while-touched": "NEEDS: L1-G4-21. Continuous scroll rejects K6a-24.",
  "part-slides/action/when-the-slides-finish": "NEEDS: a stored completion action for this slide deck.",
}, "INLINE");
