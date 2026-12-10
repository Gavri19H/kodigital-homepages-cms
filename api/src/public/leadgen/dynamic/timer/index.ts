import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readTimerProps } from "./model";
import { renderTimer } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "timer",
    type: "Timer",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["timer"],
    validate(node) {
      const issues: DynIssue[] = [];
      readTimerProps(node.props, issues);
      return issues;
    },
    project(node) {
      return { props: readTimerProps(node.props), ...partRule(node) };
    },
    renderServer: renderTimer,
  });
  registerDynLibraryTile({
    lane: "timer",
    dataName: "timer countdown digits",
    label: "Timer",
    defaultType: "Timer",
    defaultProps: {},
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="14" r="8"/><path d="M9 2h6m-3 0v4m0 4v4l3 2"/></svg>',
  });
}
