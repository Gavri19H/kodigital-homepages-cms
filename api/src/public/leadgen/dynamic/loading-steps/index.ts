import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readLoadingStepsProps } from "./model";
import { featureColour } from "../r6-p12/settings";
import { renderLoadingSteps } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "loading-steps",
    type: "LoadingSteps",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["loading-steps"],
    validate(node) {
      const issues: DynIssue[] = [];
      readLoadingStepsProps(node.props, issues);
      featureColour(node, issues);
      return issues;
    },
    project(node) {
      return { props: readLoadingStepsProps(node.props), ...partRule(node) };
    },
    renderServer(node) {
      return renderLoadingSteps(readLoadingStepsProps(node.props), featureColour(node));
    },
  });
  registerDynLibraryTile({
    lane: "loading-steps",
    dataName: "loading steps loader checklist bars ring",
    label: "Loading steps",
    defaultType: "LoadingSteps",
    // RULING C-16: a newly added part gets the design's Animation › Speed "Slows at the end" written at creation;
    // parts saved without it keep today's steady fill (absent = today).
    defaultProps: { steps: ["Step one", "Step two"], fill: { curve: "slows_end" } },
    addedProps: { steps: [], fill: { curve: "slows_end" } },
    // X5: the flag-off Studio palette keeps inserting what it did before.
    classicDefaultProps: { steps: ["Step one", "Step two"] },
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m2 6 2 2 4-4m3 3h10m-10 9h10"/><circle cx="5" cy="16" r="2.5"/></svg>',
  });
}
