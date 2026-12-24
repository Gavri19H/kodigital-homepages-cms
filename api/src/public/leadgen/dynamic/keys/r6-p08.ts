import type { KeyDef } from "./index";

export const KEYS_R6_P08: readonly KeyDef[] = [
  {
    id: "KR6-P08-01", record: "part-type:CardPanel", path: "props.dyn.card_border",
    type: "enum: none / neutral / brand / accent", owner: "4", status: "new",
    backs: ["part-card/style/border"],
  },
  {
    id: "KR6-P08-02", record: "part", path: "props.dyn.scratch_stars",
    type: "true: show stars when the scratch cover opens", owner: "4", status: "new",
    backs: ["part-scratch/animation/celebrate-on-reveal"],
  },
  {
    id: "KR6-P08-11", record: "part-type:Story", path: "props.dyn.story_settings.text_size",
    type: "enum: large / extra_large, or own size in px (8–144)", owner: "7a", status: "new", backs: ["part-story/style/text-size"],
  },
  {
    id: "KR6-P08-12", record: "part-type:Story", path: "props.dyn.story_settings.last_slide",
    type: "enum: stop / loop", owner: "7a", status: "new", backs: ["part-story/animation/at-the-last-slide"],
  },
  {
    id: "KR6-P08-13", record: "part-type:Story", path: "props.dyn.story_settings.transition_s",
    type: "number: slide change duration in seconds", owner: "7a", status: "new",
    backs: ["part-story/animation/slide-change-takes"],
  },
  {
    id: "KR6-P08-21", record: "part-type:PlanStages", path: "props.dyn.plan_stage.picture_shape",
    type: "enum: wide / square / none", owner: "4", status: "new", backs: ["part-plan-stages/style/picture-shape"],
  },
  {
    id: "KR6-P08-22", record: "part-type:PlanStages", path: "props.dyn.plan_stage.card",
    type: "enum: plain / outline / filled", owner: "4", status: "new", backs: ["part-plan-stages/style/card"],
  },
  {
    id: "KR6-P08-23", record: "part-type:PlanStages", path: "props.dyn.plan_stage.tap_tabs",
    type: "boolean", owner: "4", status: "new", backs: ["part-plan-stages/action/tapping-a-tab-jumps-to-that-stage"],
  },
  {
    id: "KR6-P08-24", record: "part-type:PlanStages", path: "props.dyn.plan_stage.transition",
    type: "enum: theme / fade / across / up", owner: "4", status: "new", backs: ["part-plan-stages/animation/stage-change"],
  },
  {
    id: "KR6-P08-25", record: "part-type:PlanStages", path: "props.dyn.plan_stage.duration_s",
    type: "number: stage change duration in seconds", owner: "4", status: "new", backs: ["part-plan-stages/animation/stage-change-takes"],
  },
  {
    id: "KR6-P08-26", record: "part-type:PlanStages", path: "props.dyn.plan_stage.autoplay_s",
    type: "number: 0 or 1–30 seconds", owner: "4", status: "new", backs: ["part-plan-stages/animation/auto-play"],
  },
  {
    id: "KR6-P08-27", record: "part-type:PlanStages", path: "props.dyn.plan_stage.peek",
    type: "boolean", owner: "4", status: "new", backs: ["part-plan-stages/animation/next-stage-peeks-in"],
  },
  {
    id: "KR6-P08-28", record: "part-type:PlanStages", path: "props.dyn.plan_stage.continue_through",
    type: "boolean", owner: "4", status: "new", backs: ["part-plan-stages/action/continue-goes-through-the-stages-first"],
  },
  {
    id: "KR6-P08-29", record: "part-type:PlanStages", path: "props.dyn.plan_stage.last_label",
    type: "string: up to 80 characters", owner: "4", status: "new", backs: ["part-plan-stages/action/button-on-the-last-stage"],
  },
];
