import { contentField, localColour, pixels } from "../content/fields";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { slideChange, choices, displayField, layoutKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

import { layoutWidget } from "./part-columns";

export const entry = "part-slides";

const move = entry + "/animation/slides-move";
const stepped = { control: move, equals: ["One at a time"] };
const round = entry + "/animation/time-for-one-full-round-continuous-scroll";
const times = entry + "/animation/time-on-each-slide-optional";
const duration = entry + "/animation/slide-change-takes";
const finish = entry + "/action/when-the-slides-finish";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-slides"),
  [entry + "/style/tab-track-colour"]: contentField("20", localColour),
  [entry + "/style/tab-track-border"]: contentField("21", {
    absentOption: "Theme", valueMap: choices({ None: "none" }),
  }),
  [entry + "/animation/fade-rise"]: contentField("22", pixels(0, 200)),
  [move]: layoutWidget(move, "r6-p07", "move", ["show_as", "display_details"]),
  [round]: layoutWidget(round, "r6-p07-3", "round", ["show_as.scroll_s"]),
  [times]: layoutWidget(times, "r6-p07-3", "times", ["show_as.times"]),
  [duration]: layoutWidget(duration, "r6-p07-3", "duration", ["show_as.transition_s"]),
  [entry + "/style/space-between-slides"]: {
    ...layoutKey("K6a-22"), absentOption: "Small", valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
    showIf: stepped,
  },
  [entry + "/style/dot-and-tab-colour"]: {
    ...layoutKey("K6a-23"), colour: "theme-role", absentOption: "Theme: Brand", showIf: stepped,
  },
  [entry + "/animation/pause-while-touched"]: {
    ...layoutKey("K6a-24"), absentOption: "No", valueMap: choices({ No: false, Yes: true }), showIf: stepped,
  },
  // C-20: one setting shown in three places (this, Section settings › When to move on, the Continue button's
  // Can be tapped): the section's l4 continue_timing. A timer or visual timing reads as Custom (kept).
  [finish]: {
    kind: "scalar", owner: "section", path: "continue_timing", key: "existing:continue_timing (l4/continue-timing.ts:15)",
    absentOption: "Nothing", showIf: stepped,
    valueMap: [
      { option: "Move on to the next screen", stored: { mode: "slides" } },
      { option: "Turn on Continue", stored: { mode: "slides", after: "unlock" } },
    ],
  },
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
    absentOption: "Dots", valueMap: choices({ Dots: "dots", "Progress dashes": "dashes", Tabs: "tabs", Arrows: "arrows", "Swipe only": "swipe" }),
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

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
