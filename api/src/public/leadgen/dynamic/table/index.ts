import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readTableProps } from "./model";
import { renderTable } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "table",
    type: "Table",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["table"],
    validate(node) {
      const issues: DynIssue[] = [];
      readTableProps(node.props, issues);
      return issues;
    },
    project(node) {
      return { props: readTableProps(node.props), ...partRule(node) };
    },
    renderServer(node) {
      return renderTable(readTableProps(node.props));
    },
  });
}
