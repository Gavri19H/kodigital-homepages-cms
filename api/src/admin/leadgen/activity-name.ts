// Keep option values and filter keys intact, including names entered by the editor.
export function activityName(value: string): string {
  return value === "quote_funnel" ? "Quote funnel" : value;
}
