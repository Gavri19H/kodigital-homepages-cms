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

// "connection_unavailable": Core does not know this connection (404), so
// signing in again would not help.
export type StoredSignIn = "present" | "missing" | "connection_unavailable" | "unavailable";

const MAX_RESPONSE_BYTES = 262_144;
export const CORE_CONNECTION_READ_PATH = "/api/admin/conversions/v1/connections/";

// The reply text, or null when it is longer than the cap (read in bytes as it
// streams in, never buffered past the cap).
async function readCappedText(response: Response): Promise<string | null> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
}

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
    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined);
      return "connection_unavailable";
    }
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      return "unavailable";
    }
    const text = await readCappedText(response);
    if (text === null) return "unavailable";
    const payload = JSON.parse(text) as unknown;
    const result = isRecord(payload) ? payload.result : undefined;
    if (!isRecord(result) || result.connection_id !== connectionId || result.adapter_type !== adapterType
        || typeof result.credential_present !== "boolean") return "unavailable";
    return result.credential_present ? "present" : "missing";
  } catch {
    return "unavailable";
  }
}
