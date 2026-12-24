import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readPlanStagesProps } from "./model";
import { renderPlanStages } from "./render";
import { inPlainMediaScope } from "../../../templates/responsive-img";
import { planStageOptions } from "../r6-p08/stages";

export function register(): void {
  registerDynComponent({
    lane: "plan-stages", type: "PlanStages",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["l1", "plan-stages"],
    validate(node) {
      const issues: DynIssue[] = [];
      readPlanStagesProps(node.props, issues);
      return issues;
    },
    project(node) {
      return { props: readPlanStagesProps(node.props), ...partRule(node) };
    },
    renderServer(node) {
      return renderPlanStages(readPlanStagesProps(node.props), planStageOptions(node), inPlainMediaScope());
    },
  });
  registerDynLibraryTile({
    lane: "plan-stages", defaultType: "PlanStages", label: "Plan stages",
    dataName: "tabs stages journey transformation next step through",
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 5h8m2 0h8"/><rect x="3" y="9" width="18" height="11" rx="2"/></svg>',
    defaultProps: { stages: [
      { tab: "Stage 1", title: "First stage", text: "Introduce the first step of your plan." },
      { tab: "Stage 2", title: "Second stage", text: "Describe the next step of your plan." },
    ] },
    addedProps: { stages: [] },
  });
}
