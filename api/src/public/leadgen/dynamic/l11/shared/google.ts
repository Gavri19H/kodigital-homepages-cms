// Embedded in the plan editor's script too, so both functions stay plain.
import type { CellField, Connector } from "./model";

/** Google Analytics: the ready-made connection, or a plain web address of Google's own collector. */
export function isGoogleAnalytics(connector: Pick<Connector, "preset" | "web">): boolean {
  return connector.preset === "ga4_server" || /^https?:\/\/([^/?#@]+\.)?google-analytics\.com([:/?#]|$)/i.test((connector.web && connector.web.url) || "");
}

/** The hashed em and ph are the two fields Google takes for a person. */
export function isGoogleHash(field: Pick<CellField, "name" | "transforms">): boolean {
  return /(^|\.)(em|ph)$/.test(field.name) && (field.transforms || []).indexOf("sha256") >= 0;
}
