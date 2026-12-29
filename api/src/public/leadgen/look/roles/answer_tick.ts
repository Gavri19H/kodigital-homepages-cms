// Look role "answer_tick" (draw-api v1 §5; CR-S4-1 pseudo + ancestor state): the mark that shows an answer is picked.
// Selectors verified in today's code (at c49b65c1; components/presets.ts unless named):
// - mark-mode ring and ✓ disc `.lg-check-hollow` / `.lg-check-badge` (selectedMarkerMarkup :751-758) inside the answer:
//   buttons :893 (ButtonAnswerGroup :1812 → part-choice; TwoButtonYesNo :1911 → part-yes-no), vehicle buttons :1870
//   (part-car), multi-select cards :2311 (part-multi-select). Rules: designs/default-funnel/styles.ts:698
//   (selectedMarkRules) and :546-565 (selectedMarkCardRules); the disc shows when its answer is picked.
// - mark-mode corner ✓ `.lg-card-check` :2042 + :2148 (renderCardGrid :1976: IconCardAnswerGrid → part-choice,
//   ImageCardAnswerGrid → part-picture-answers, vehicle logo cards → part-car); styles.ts:491, shown picked :507.
// - list-look marks drawn as the answer button's ::before (dynamic/l2/shared/choice-look-css.ts `row` :87-88 and
//   `tickRow` :89-90; drawn :124-125, picked :126-127): circles for every choice type and the car look, ticks for
//   multi-select only (dynamic/l2/choice-look.ts:23-29 and :52; attribute :164).
// - pick motion "Tick draws" ✓ drawn as the picked button's ::after (choice-look-css.ts `fallbackTick` :184, drawn
//   :199-203; attribute dynamic/l2/choice-look.ts:292, accepted for the choice types :215 — car questions included).
// - tick box: the page script's checkbox `[data-l2-tick]` (dynamic/l2/client/tick-box.ts:241-242, :274 → part-tick-box),
//   the switch look's knob ::before (tick-box.ts:207-214), the "Tick draws" ✓ ::after (choice-look-css.ts:180-182 +
//   :198-205); picked = :checked.
// - plans: the radio dot `.l9-dot` (dynamic/l9/model.ts:712-713, dynamic/l9/client/plans.ts:289 + :302; list look,
//   circle left, one-tap) and its picked inner dot ::after (dynamic/l9/plan-css.ts:69-71), and the plan's ✓ ::after of
//   the "Tick" picked look (plan-css.ts:49, dynamic/l9/client/style.ts:131) → part-plan-cards, part-checkout,
//   part-addon-offer. The page root, not the part, holds the plan look (style.ts:11), so the ✓ is named on the plan.
// Picked: the answer's own state (runtime/render.ts `.lg-selected` + aria-checked; styles.ts sel() adds the
// data-selected twin) and, for marks inside an answer or plan, the complete ancestor form.
// Not here: answer card 004's ✓ after the picture label is answer_card's X56 tick (answer_card.ts PICTURE_LABEL).
import type { RoleDef, RoleElement } from "../roles";
import { WRONG_ANSWER } from "./answer_card";

const RING = ".lg-check-hollow";
const DISC = ".lg-check-badge";
const CORNER = ".lg-card-check";
const CIRCLE_ROW = '[data-component-type][data-l2-look="list_circles"] > button[data-lg-choice]';
const TICK_ROW = '[data-component-type][data-l2-look="list_ticks"] > button[data-lg-choice]';
const PLAY_TICK = '[data-l2-picked="tick_draws"]:not([data-l2-look="list_ticks"]) [data-lg-choice].lg-selected[data-l2-play]' +
  ":not(:has(> .lg-check-badge)):not(:has(> .lg-card-check))";
const PLAY_TICK_CIRCLES = '[data-l2-picked="tick_draws"][data-l2-look="list_circles"] [data-lg-choice].lg-selected[data-l2-play]';
const TICK_BOX = "[data-l2-tick]";
const SWITCH_KNOB = "[data-l2-switch] [data-l2-tick]";
const TICK_BOX_PLAY = '[data-l2-ticked="tick_draws"] [data-l2-tick]:checked[data-l2-play]';
const PLAN_DOT = ".l9-dot";
const PLAN = "[data-l9-plan]";

const CHOICE_PARTS = ["part-choice", "part-picture-answers", "part-multi-select", "part-car"];
const PLAN_PARTS = ["part-plan-cards", "part-checkout", "part-addon-offer"];
const on = (parts: string[], el: Omit<RoleElement, "part">): RoleElement[] => parts.map(part => ({ part, ...el }));
const inPicked = (mark: string) =>
  [".lg-selected", '[aria-checked="true"]', '[data-selected="true"]'].map(s => `[data-lg-choice]${s} ${mark}`);

export const role: RoleDef = {
  id: "answer_tick", label: "Answer tick", owner: "S4",
  elements: [
    ...on(["part-choice", "part-yes-no", "part-multi-select", "part-car"], { selector: RING }),
    ...on(["part-choice", "part-yes-no", "part-multi-select", "part-car"], { selector: DISC }),
    ...on(["part-choice", "part-picture-answers", "part-car"], { selector: CORNER }),
    ...on(CHOICE_PARTS, { selector: CIRCLE_ROW, pseudo: "::before" }),
    { part: "part-multi-select", selector: TICK_ROW, pseudo: "::before" },
    ...on(CHOICE_PARTS, { selector: PLAY_TICK, pseudo: "::after" }),
    ...on(CHOICE_PARTS, { selector: PLAY_TICK_CIRCLES, pseudo: "::after" }),
    { part: "part-tick-box", selector: TICK_BOX, tick: ":where([data-l2-tick]) + span" },
    { part: "part-tick-box", selector: SWITCH_KNOB, pseudo: "::before" },
    { part: "part-tick-box", selector: TICK_BOX_PLAY, pseudo: "::after" },
    ...on(PLAN_PARTS, { selector: PLAN_DOT }),
    ...on(PLAN_PARTS, { selector: PLAN_DOT, pseudo: "::after" }),
    ...on(PLAN_PARTS, { selector: PLAN, pseudo: "::after" }),
  ],
  states: {
    wrong: WRONG_ANSWER,
    picked: [
      '&[aria-checked="true"]', "&.lg-selected", '&[aria-selected="true"]', "&:checked",
      ...inPicked(DISC), ...inPicked(CORNER),
      `${PLAN}[aria-checked="true"] ${PLAN_DOT}`,
    ].join(", "),
  },
};
