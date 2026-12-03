// FIXES #11: the credential type follows the inbound login choice on screen,
// even before it is saved. "Token in the link" (auth mode query_token) needs a
// token ("bearer_token"), and only then is the Generate button shown.
import { isRecord } from "./product-state";

/** The inbound auth mode in a connection's (possibly unsaved) settings. */
export function inboundAuthMode(config: unknown): string | null {
  const auth = isRecord(config) && isRecord(config.auth) ? config.auth : null;
  return typeof auth?.mode === "string" ? auth.mode : null;
}

export function isTokenInLink(config: unknown): boolean {
  return inboundAuthMode(config) === "query_token";
}

/** Which credential type to preselect, and whether Generate is shown for it. */
export function credentialDefault(
  authMode: string | null,
  types: ReadonlyArray<string>,
): { type: string; showGenerate: boolean } {
  if (authMode === "query_token" && types.includes("bearer_token")) return { type: "bearer_token", showGenerate: true };
  return { type: types[0] ?? "", showGenerate: false };
}

/** Generate is shown only for a token used in the link. */
export function showGenerate(authMode: string | null, type: string): boolean {
  return authMode === "query_token" && type === "bearer_token";
}
