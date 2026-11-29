// Server-side check, before the CMS records a Google key reference as
// present: does the engine (Core) hold a stored sign-in for this connection?
// The CMS asks Core's own connection read (GET /api/admin/conversions/v1/
// connections/:id, operation connections.read) with the signed actor of the
// person saving, exactly as the /v1 proxy does, and trusts only Core's
// credential_present answer. Anything unexpected is "unavailable" (fail closed).
import type { Env } from "../../env";
import {
  ACTOR_CONTEXT_HEADER,
  ACTOR_REQUEST_ID_HEADER,
  issuePermanentActorContext,
} from "./actor-envelope";
import type { PermanentConversionsAuthority } from "./permanent-authority";

export type StoredSignIn = "present" | "missing" | "unavailable";

const MAX_RESPONSE_BYTES = 262_144;
export const CORE_CONNECTION_READ_PATH = "/api/admin/conversions/v1/connections/";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function coreConnectionStoredSignIn(
  env: Env,
  authority: PermanentConversionsAuthority,
  connectionId: string,
  adapterType: string,
): Promise<StoredSignIn> {
  const core = env.CONVERSIONS_CORE;
  if (core === undefined || typeof core.fetch !== "function") return "unavailable";
  try {
    const actor = await issuePermanentActorContext(env, authority);
    const response = await core.fetch(new Request(`https://kodigital-conversions-core${CORE_CONNECTION_READ_PATH}${connectionId}`, {
      method: "GET",
      headers: {
        accept: "application/json",
        [ACTOR_CONTEXT_HEADER]: JSON.stringify(actor.envelope),
        [ACTOR_REQUEST_ID_HEADER]: actor.requestId,
      },
      redirect: "manual",
    }));
    if (response.status === 404) return "missing";
    if (response.status !== 200) return "unavailable";
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) return "unavailable";
    const payload = JSON.parse(text) as unknown;
    const result = isRecord(payload) ? payload.result : undefined;
    if (!isRecord(result) || result.connection_id !== connectionId || result.adapter_type !== adapterType
        || typeof result.credential_present !== "boolean") return "unavailable";
    return result.credential_present ? "present" : "missing";
  } catch {
    return "unavailable";
  }
}
