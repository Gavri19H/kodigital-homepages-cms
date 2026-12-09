import type { DynIssue } from "../registry";

interface TrustLook {
  logo_colour: "greyed_out";
}

export function readTrustLook(value: unknown, issues: DynIssue[] = []): TrustLook | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    issues.push({ path: "", code: "invalid_trust_look", message: "Choose the Trust settings or clear them." });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== "logo_colour") {
      issues.push({ path: key, code: "invalid_trust_look", message: "This setting is unavailable for Trust." });
    }
  }
  const colour = (value as Record<string, unknown>).logo_colour;
  if (colour === undefined || colour === "original") return;
  if (colour !== "greyed_out") {
    issues.push({ path: "logo_colour", code: "invalid_trust_look", message: "Choose Original colours or Greyed out." });
    return;
  }
  if (!issues.length) return { logo_colour: colour };
}
