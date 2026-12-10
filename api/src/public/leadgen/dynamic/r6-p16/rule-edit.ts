export type RuleValues = Record<string, unknown>;

// Only these editable fields are compared. The API also returns ids, derived hashes and version data.
export function rulePatch(saved: RuleValues, edited: RuleValues): RuleValues {
  const next = { ...edited };
  const redirect = next.rule_type === "redirect_direct_offer";
  if (!redirect && saved.rule_type === "redirect_direct_offer") {
    next.target_offer_id = next.redirect_pct = next.redirect_show_seconds = next.redirect_display = next.redirect_url = null;
    next.redirect_url_allowlisted = false;
  } else if (redirect && next.redirect_show_seconds != null && saved.redirect_show_seconds == null) {
    next.redirect_url = null;
    next.redirect_url_allowlisted = false;
    next.redirect_display ??= "banner";
  } else if (redirect && next.redirect_show_seconds == null && saved.redirect_show_seconds != null) {
    next.redirect_display = null;
  }
  const patch: RuleValues = {};
  for (const key of ["rule_name", "rule_type", "priority", "status", "match_mode", "conditions_json",
    "redirect_show_seconds", "redirect_display", "target_offer_id", "redirect_pct", "redirect_url", "redirect_url_allowlisted"]) {
    if (!(key in next)) continue;
    const defaultValue = key === "match_mode" ? "all" : key === "status" ? "active" : null;
    if (JSON.stringify(next[key] ?? defaultValue) !== JSON.stringify(saved[key] ?? defaultValue)) patch[key] = next[key];
  }
  return patch;
}
