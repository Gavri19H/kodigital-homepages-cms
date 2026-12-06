// Which display a report definition can use. Shared by the Reports screen and its tests
// (the screen file is JSX, which the API typecheck does not load).
import { fieldFor, type Dataset, type Operator, type ReportField } from "./catalog";

export type DisplayMode = "table" | "pivot" | "line" | "area" | "bar" | "stacked_bar" | "pie_donut" | "kpi";
export type Filter = { readonly field_id: string; readonly operator: Operator; readonly value?: string };

export function displayReason(
  mode: DisplayMode,
  dataset: Dataset,
  dimensions: ReadonlyArray<string>,
  measures: ReadonlyArray<string>,
  filters: ReadonlyArray<Filter>,
): string | null {
  const fields = measures.map((id) => fieldFor(dataset, id)).filter(Boolean) as ReportField[];
  const money = fields.some((field) => field.requiredDimension !== undefined);
  const additive = fields.every((field) => field.additive !== false);
  if (mode === "table") return null;
  if (mode === "pivot") return dimensions.length < 1 ? "Pivot needs at least one grouping." : null;
  if (mode === "kpi") {
    if (dimensions.length > 0) return "KPI cards cannot have a grouping.";
    if (measures.length < 1 || measures.length > 4) return "KPI cards need one to four measures.";
    return null;
  }
  if (mode === "line" || mode === "area") {
    if (!dimensions.includes("dimension.day")) return "Line and area charts require Date.";
    const context = dimensions.filter((id) => id !== "dimension.day"
      && filters.some((filter) => filter.field_id === id && filter.operator === "equals"));
    const series = dimensions.filter((id) => id !== "dimension.day" && !context.includes(id));
    if (series.length > 1) return "Use Date, at most one series grouping, and equality-filtered context groupings.";
    if (fields.some((field) => field.requiredDimension
      && !context.includes(field.requiredDimension))) {
      return "Currency charts require the currency grouping to have one exact “is” filter.";
    }
    if (measures.length !== 1 && !(measures.length === 2 && fields.some((field) => field.id === "measure.fx_missing_count"))) {
      return "Line and area charts use one value measure plus its required FX-quality measure.";
    }
    return null;
  }
  if (mode === "bar") {
    if (dimensions.length < 1) return "Bar charts need one category.";
    const context = dimensions.slice(1).filter((id) => filters.some(
      (filter) => filter.field_id === id && filter.operator === "equals",
    ));
    const series = dimensions.slice(1).filter((id) => !context.includes(id));
    if (series.length > 1) return "Use one category, at most one series grouping, and equality-filtered context groupings.";
    if (fields.some((field) => field.requiredDimension
      && !context.includes(field.requiredDimension))) {
      return "Currency charts require the currency grouping to have one exact “is” filter.";
    }
    if (measures.length !== 1 && !(measures.length === 2 && fields.some((field) => field.id === "measure.fx_missing_count"))) {
      return "Bar charts use one value measure plus its required FX-quality measure.";
    }
    return null;
  }
  if (mode === "stacked_bar") {
    if (dimensions.length !== 2) return "Stacked bars need exactly a category and stack grouping.";
    if (measures.length !== 1 || !additive || money) return "Stacked bars require one additive non-currency measure.";
    return null;
  }
  if (dimensions.length !== 1) return "Pie/donut needs exactly one slice grouping.";
  if (measures.length !== 1 || !additive || money) return "Pie/donut requires one additive non-currency measure.";
  return null;
}
