import { inPlainMediaScope } from "../../../templates/responsive-img";
import type { ValueSpan } from "../l1/formats";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { SPAN_TOKEN_RE } from "../shared/variables";
import { readTableProps } from "./model";
import { renderTable } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "table",
    type: "Table",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    // Component pack dependencies are per type. The formatter is needed only by Tables with picked values.
    packs: ["table", "l1"],
    validate(node) {
      const issues: DynIssue[] = [];
      readTableProps(node.props, issues);
      return issues;
    },
    project(node) {
      return { props: readTableProps(node.props), ...partRule(node) };
    },
    renderServer(node) {
      const props = readTableProps(node.props);
      if (props.rows?.some(row => row.some(cell => cell.spans))) {
        // Only the public config carries the templates. The first paint has no visitor answers yet.
        const preview = inPlainMediaScope();
        props.rows = props.rows.map(row => row.map(({ text, spans }) => ({
          text: text.replace(SPAN_TOKEN_RE, (_, key: string) => preview ? (spans?.[key] as ValueSpan | undefined)?.fallback ?? "" : ""),
        })));
      }
      return renderTable(props);
    },
  });
}
