import { isFunnelTokenRole, type FunnelTokenRole } from "../../designs/theme";
import { varsOption } from "../l1/vars-option";
import type { SpanText } from "../l2/shared/types";
import type { DynIssue } from "../registry";

export interface TableProps {
  columns?: string[];
  rows?: SpanText[][];
  heading_row?: boolean;
  look?: "lines" | "striped" | "card";
  last_column?: "bold" | FunnelTokenRole;
  text_size?: "small" | "medium";
  alignment?: "left" | "centre";
  rows_appear?: "one_by_one";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function issue(issues: DynIssue[] | undefined, path: string, message: string): void {
  issues?.push({ path, code: "invalid_table", message });
}

function shortText(value: unknown): value is string {
  return typeof value === "string" && [...value].length <= 120;
}

function readColumns(value: unknown, issues?: DynIssue[]): string[] | undefined {
  if (!Array.isArray(value) || value.length < 2 || value.length > 5) {
    issue(issues, "props.columns", "Add a label column and 1 to 4 value columns.");
    return;
  }
  const columns: string[] = [];
  for (const [index, heading] of value.entries()) {
    if (shortText(heading)) columns.push(heading);
    else issue(issues, `props.columns[${index}]`, "Use up to 120 characters for the column heading.");
  }
  if (columns.length === value.length) return columns;
}

function readCell(value: unknown, path: string, issues?: DynIssue[]): SpanText | undefined {
  if (!isRecord(value)) {
    issue(issues, path, "Enter the text for this cell.");
    return;
  }
  if (!shortText(value.text)) {
    issue(issues, path + ".text", "Use up to 120 characters for the cell text.");
    return;
  }
  if (issues) {
    for (const key of Object.keys(value)) {
      if (key !== "text" && key !== "spans") issue(issues, path + "." + key, "A cell can contain text and picked values.");
    }
  }
  const cell: SpanText = { text: value.text };
  if (value.spans !== undefined) {
    const vars = { spans: value.spans };
    if (issues) {
      for (const problem of varsOption.validate(vars, {})) issues.push({ ...problem, path: path + "." + problem.path });
    }
    const projected = varsOption.project(vars, {}) as Pick<SpanText, "spans"> | undefined;
    if (projected?.spans) cell.spans = projected.spans;
  }
  return cell;
}

function readRows(value: unknown, width: number | undefined, issues?: DynIssue[]): SpanText[][] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) {
    issue(issues, "props.rows", "Add between 1 and 30 rows.");
    return;
  }
  if (width === undefined) return;
  const rows: SpanText[][] = [];
  for (const [index, rawRow] of value.entries()) {
    const path = `props.rows[${index}]`;
    if (!Array.isArray(rawRow) || rawRow.length !== width) {
      issue(issues, path, `Enter one cell for each of the ${width} columns.`);
      continue;
    }
    const row: SpanText[] = [];
    for (const [column, rawCell] of rawRow.entries()) {
      const cell = readCell(rawCell, `${path}[${column}]`, issues);
      if (cell) row.push(cell);
    }
    // Keep column positions even if a stored row is malformed.
    if (row.length === width) rows.push(row);
  }
  if (rows.length) return rows;
}

export function readTableProps(props: unknown, issues?: DynIssue[]): TableProps {
  const result: TableProps = {};
  if (props === undefined) return result;
  if (!isRecord(props)) {
    issue(issues, "props", "Enter the table settings as a group.");
    return result;
  }
  if (props.columns !== undefined) {
    const columns = readColumns(props.columns, issues);
    if (columns) result.columns = columns;
  }
  if (props.rows !== undefined) {
    if (props.columns === undefined) issue(issues, "props.columns", "Add the columns for these rows.");
    const rows = readRows(props.rows, result.columns?.length, issues);
    if (rows) result.rows = rows;
  }
  for (const [key, value] of Object.entries(props)) {
    const path = "props." + key;
    switch (key) {
      case "columns":
      case "rows":
      case "dyn": // Option groups have their own validators and projection.
        break;
      case "heading_row":
        if (typeof value === "boolean") result.heading_row = value;
        else issue(issues, path, "Choose whether to show the column headings.");
        break;
      case "look":
        if (value === "lines" || value === "striped" || value === "card") result.look = value;
        else issue(issues, path, "Choose Lines, Striped or Card.");
        break;
      case "last_column":
        if (value === "bold" || isFunnelTokenRole(value)) result.last_column = value;
        else issue(issues, path, "Choose Bold or pick a theme colour for the bold last column.");
        break;
      case "text_size":
        if (value === "small" || value === "medium") result.text_size = value;
        else issue(issues, path, "Choose Small or Medium text.");
        break;
      case "alignment":
        if (value === "left" || value === "centre") result.alignment = value;
        else issue(issues, path, "Choose Left or Centre alignment.");
        break;
      case "rows_appear":
        if (value === "one_by_one") result.rows_appear = value;
        else issue(issues, path, "Choose One by one or clear the setting to show all rows at once.");
        break;
      default:
        issue(issues, path, `The Table has no setting named '${key}'.`);
    }
  }
  return result;
}
