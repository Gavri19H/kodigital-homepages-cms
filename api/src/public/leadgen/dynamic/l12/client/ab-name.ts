// Filled in the browser from Flow > "A/B version names in reports" for the visitor's version.
export const AB_REPORT_NAME = "ready:ab_report_name";

export type AbNameFlow = { ab_names?: ReadonlyArray<{ variant: string; name: string }> };
type Version = { funnel_variant_id?: string; variant_label?: string };

// The per-request assignment wins over the cacheable page config, as in the engine.
export function abReportName(flow: AbNameFlow, config: Version, assignment?: Version): string | undefined {
  const version = assignment?.funnel_variant_id ?? config.funnel_variant_id;
  const row = flow.ab_names?.find(entry => entry.variant === version);
  return row ? row.name : (assignment?.variant_label ?? config.variant_label) || undefined;
}
