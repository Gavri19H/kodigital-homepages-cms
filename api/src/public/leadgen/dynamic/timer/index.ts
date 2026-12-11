import { isObject, timerFace } from "../r6-p12/settings";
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
      if (node.question_key !== undefined && (typeof node.question_key !== "string" || !node.question_key.trim())) {
        issues.push({ path: "question_key", code: "invalid_timer_name", message: "Enter a name for reports or clear it." });
      }
      return issues;
    },
    project(node) {
      return { props: readTimerProps(node.props), ...partRule(node) };
    },
    renderServer(node, definitions?: Parameters<typeof renderTimer>[1]) {
      const dyn = isObject(node.props) && isObject(node.props.dyn) ? node.props.dyn : {};
      const face = dyn.timer_face === undefined ? undefined : timerFace(dyn.timer_face);
      return renderTimer(node, definitions, face);
    },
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
