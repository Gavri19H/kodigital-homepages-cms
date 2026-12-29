// Look role "group_box" (draw-api v1 §5): a box that holds other parts — a designless card whose look the theme gives.
// Selectors verified in today's code (public/leadgen/ unless named): the group `<div class="lg-stack">` (components/
// presets.ts renderStack :5599, element :5643, data-component-type from hydration :275-280; today it may carry a panel
// background :5618-5623 and the Card part's shadow / inner space :5632-5641) — Stack → part-group and part-contact
// (the name / email / phone group; admin/leadgen/studio/add-part.ts :96 and :81); the questions group
// `<div class="lg-qgrid">` (presets.ts renderQuestionGrid :5861, element :5870, its gap :5820; QuestionGrid →
// part-question-group, add-part.ts :80; its group_look look / line between questions dynamic/l1/inputs.ts:337-372,
// client dynamic/l1/client/inputs.ts:221 + :228). Only one renderer writes `lg-stack` / `lg-qgrid` (presets.ts :5643 /
// :5870). Not a group box: Stacks of other part types, which the server draws with the same markup and the page script
// marks — slides and marquee `[data-lg-show-as]` (dynamic/l3/client/slides.ts:120, :532; part-slides add-part.ts :99),
// foldout `[data-lg-show-as="collapsible"]` (l3/client/collapsible.ts:152; part-foldout :100), sticky `[data-lg-stick]`
// (l3/client/stick.ts:377; part-sticky :101), scratch card, whose cover canvas is a direct child
// `[data-lg-scratch-cover]` (l3/client/scratch.ts:443 + :475; part-scratch :112). Parts sit in block flow (no list).
// A foldout exposes its body separately from the stack that holds all its items.
import type { RoleDef } from "../roles";

const STACK = '.lg-stack[data-component-type="Stack"]' +
  ":not([data-lg-show-as]):not([data-lg-stick]):not(:has(> [data-lg-scratch-cover]))";
const QUESTION_GRID = '.lg-qgrid[data-component-type="QuestionGrid"]';
const FOLD_BODY = "[data-lg-fold-body]";

export const role: RoleDef = {
  id: "group_box", label: "Group box", owner: "S4",
  elements: [
    // Only the track choice belongs to the deck. Its cards keep their own styles.
    ...["part-slides", "part-reviews"].map(part => ({ part, selector: "[data-lg-slide-track]", only: ["place.region"] })),
    { part: "part-card", selector: ".lg-card-panel", only: ["place.anchor"] },
    { part: "part-grid", selector: ".lg-grid-container", only: ["place.anchor"] },
    { part: "part-group", selector: STACK },
    { part: "part-columns", selector: ".lg-columns" },
    { part: "part-contact", selector: STACK },
    { part: "part-question-group", selector: QUESTION_GRID },
    { part: "part-foldout", selector: FOLD_BODY },
  ],
  states: {
    open: `&:is([data-lg-fold-toggle][aria-expanded="true"] + ${FOLD_BODY})`,
  },
};
