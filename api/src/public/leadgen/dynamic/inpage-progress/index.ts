import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { featureColour, isObject } from "../r6-p12/settings";
import { displayLook, readProgressProps } from "./model";
import { renderProgressPlaceholder } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "inpage-progress",
    type: "InPageProgress",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["inpage-progress"],
    validate(node) {
      const issues: DynIssue[] = [];
      readProgressProps(node.props, issues);
      featureColour(node, issues);
      return issues;
    },
    project(node) {
      const colour = featureColour(node);
      const dyn = isObject(node.props) && isObject(node.props.dyn) ? node.props.dyn : {};
      const gap = isObject(dyn.limit) && dyn.limit.reveal === "one_by_one" ? dyn.limit.gap_s : undefined;
      return { props: readProgressProps(node.props), ...(colour && { progress_colour: colour }),
        ...(gap === 0.4 && { progress_gap_s: gap }), ...partRule(node) };
    },
    renderServer(node) {
      return renderProgressPlaceholder(displayLook(node.props));
    },
  });
  registerDynLibraryTile({
    lane: "inpage-progress",
    dataName: "in-page progress steps stepper numbered dots bar segments down the page",
    label: "In-page progress",
    defaultType: "InPageProgress",
    // RULING C-16: a newly added part gets the design's Animation › Steps appear "One by one" written at creation;
    // parts saved without it keep today's look (absent = today).
    defaultProps: { dyn: { limit: { reveal: "one_by_one" } } },
    // X5: the flag-off Studio palette keeps inserting what it did before.
    classicDefaultProps: {},
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 12h4m4 0h4"/><circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="20" cy="12" r="2"/></svg>',
  });
}
