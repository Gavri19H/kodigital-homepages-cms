import type { ControlId } from "../../types";
import { content, motion } from "./reasons";

// M08 — Finish actions + Event-plan / routing links. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-highlight/action/when-it-finishes":
    "NEEDS: a completion action and its destination on BigNumber.",
  "part-loading-steps/action/when-it-finishes":
    "NEEDS: a completion action with a screen or pop-up destination. Continue timing belongs to the section.",
  "part-ring-loader/action/when-it-finishes":
    "NEEDS: a completion action with a screen or pop-up destination. Continue timing belongs to the section.",
  "part-line-chart/action/when-it-finishes":
    "NEEDS: a completion action with a screen or pop-up destination. Section visual timing supports advance and unlock.",
  "part-line-chart/action/events-it-sends":
    "NEEDS: a link to the selected funnel's Event plan in its Connectors tab.",
  "part-bars-chart/action/when-it-finishes":
    "NEEDS: an editor for the completion action and its destination. Continue timing belongs to the screen.",
  "part-bars-chart/action/events-it-sends":
    "NEEDS: the link to this funnel's Event plan. The section Studio has no Event plan anchor.",
  "part-cycle/action/when-it-finishes":
    "NEEDS: an editor for the completion action and its destination. Continue timing belongs to the screen.",
  "part-cycle/action/events-it-sends":
    "NEEDS: the link to this funnel's Event plan. The section Studio has no Event plan anchor.",
  "part-scale/action/when-it-finishes":
    "NEEDS: a Scale finish action and destination binding. The visitor emits a finish event and section timing controls Continue.",
  "part-scale/action/events-it-sends":
    "NEEDS: a quote-aware list link to the selected funnel’s Event plan in its Connectors tab.",
  "part-timer/action/events-it-sends":
    "NEEDS: a quote-aware list link to the selected funnel’s Event plan in its Connectors tab.",
  "part-scratch/action/events-it-sends":
    "NEEDS: a link to the selected quote's Event plan in its Connectors tab.",
  "part-plan-stages/action/when-it-finishes":
    "NEEDS: a stored PlanStages completion action. plan-stages/model.ts:39–42 accepts no finish setting.",
  "part-plan-stages/action/events-it-sends":
    "NEEDS: the selected funnel's Event plan destination. widgets/list.ts:506–511 uses a literal URL.",
  "part-story/action/when-it-finishes":
    "NEEDS: a stored Story completion action. story/model.ts:66–68 accepts no finish setting.",
  "part-story/action/events-it-sends":
    "NEEDS: the selected funnel's Event plan destination. widgets/list.ts:506–511 uses a literal URL.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-highlight/action/when-it-finishes": content,
  "part-loading-steps/action/when-it-finishes": motion,
  "part-ring-loader/action/when-it-finishes": motion,
  "part-line-chart/action/when-it-finishes": motion,
  "part-line-chart/action/events-it-sends": motion,
  "part-bars-chart/action/when-it-finishes": motion,
  "part-bars-chart/action/events-it-sends": motion,
  "part-cycle/action/when-it-finishes": motion,
  "part-cycle/action/events-it-sends": motion,
  "part-scale/action/when-it-finishes": motion,
  "part-scale/action/events-it-sends": motion,
  "part-timer/action/events-it-sends": motion,
  "part-scratch/action/events-it-sends": motion,
  "part-plan-stages/action/when-it-finishes": motion,
  "part-plan-stages/action/events-it-sends": motion,
  "part-story/action/when-it-finishes": motion,
  "part-story/action/events-it-sends": motion,
};
