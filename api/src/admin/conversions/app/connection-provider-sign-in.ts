// "Connect with provider" (OAuth) for Connections whose provider signs the user
// in: Microsoft Excel today, Google Data Manager once its Google client is set.
//
// One fixed return address is registered with each provider: the Connections
// list screen. Before leaving for the provider, the screen remembers which
// Connection and which single-use state it started (this browser tab only).
// When the provider sends the browser back with ?code=&state=, the screen
// finishes the sign-in for that Connection. Core checks the state belongs to
// this signed-in admin, this Connection and this return address, and that it is
// unused and under five minutes old; the code is useless without the PKCE
// verifier, which never leaves the service.

export const PROVIDER_SIGN_IN_ADAPTERS: ReadonlyArray<string> = Object.freeze(["microsoft_excel", "google_data_manager"]);
export const PROVIDER_SIGN_IN_RETURN_PATH = "/admin/conversions/connections";
const PENDING_KEY = "ko-conversions-provider-sign-in";
const CONNECTIONS_PATH = "/api/admin/conversions/v1/connections";
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const PENDING_MAX_AGE_MS = 10 * 60_000;

type Request = (action: string, path: string, options: { method: "POST"; body: unknown }) => Promise<unknown>;
interface SessionStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
interface Pending { readonly connection_id: string; readonly state_id: string; readonly started_at: number }

export function providerSignInAdapter(adapter: string): boolean {
  return PROVIDER_SIGN_IN_ADAPTERS.includes(adapter);
}

export function providerSignInRedirectUri(origin: string): string {
  return `${origin}${PROVIDER_SIGN_IN_RETURN_PATH}`;
}

function result(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)
      || !("result" in payload) || Object.keys(payload).length !== 1) {
    throw new Error("The service returned an invalid response.");
  }
  const value = (payload as { result: unknown }).result;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The service returned an invalid response.");
  }
  return value as Record<string, unknown>;
}

/** Starts sign-in; returns the provider address to send the browser to. */
export async function beginProviderSignIn(
  connectionId: string,
  deps: { request: Request; storage: SessionStore; origin: string; now?: () => number },
): Promise<string> {
  if (!UUID_V7.test(connectionId)) throw new Error("This Connection cannot be connected.");
  const started = result(await deps.request(
    `connection.oauth:${connectionId}`,
    `${CONNECTIONS_PATH}/${connectionId}/oauth/start`,
    { method: "POST", body: { redirect_uri: providerSignInRedirectUri(deps.origin) } },
  ));
  if (typeof started.authorization_url !== "string" || typeof started.state_id !== "string"
      || !UUID_V7.test(started.state_id)) {
    throw new Error("The service returned an invalid sign-in start.");
  }
  const address = new URL(started.authorization_url);
  if (address.protocol !== "https:" || !["login.microsoftonline.com", "accounts.google.com"].includes(address.hostname)) {
    throw new Error("The service returned an invalid sign-in start.");
  }
  const pending: Pending = { connection_id: connectionId, state_id: started.state_id, started_at: (deps.now ?? Date.now)() };
  deps.storage.setItem(PENDING_KEY, JSON.stringify(pending));
  return address.href;
}

export type ProviderSignInReturn =
  | { readonly kind: "none" }
  | { readonly kind: "connected"; readonly connectionId: string }
  | { readonly kind: "failed"; readonly connectionId: string | null; readonly message: string };

function readPending(storage: SessionStore): Pending | null {
  try {
    const value = JSON.parse(storage.getItem(PENDING_KEY) ?? "null") as Partial<Pending> | null;
    if (!value || typeof value.connection_id !== "string" || !UUID_V7.test(value.connection_id)
        || typeof value.state_id !== "string" || typeof value.started_at !== "number") return null;
    return value as Pending;
  } catch {
    return null;
  }
}

/** True when the current address is a provider sign-in return. */
export function isProviderSignInReturn(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("state") && (params.has("code") || params.has("error"));
}

/** Finishes a provider sign-in return. Call once when the screen opens with ?code=&state=. */
export async function completeProviderSignIn(
  search: string,
  deps: { request: Request; storage: SessionStore; origin: string; now?: () => number },
): Promise<ProviderSignInReturn> {
  if (!isProviderSignInReturn(search)) return { kind: "none" };
  const params = new URLSearchParams(search);
  const pending = readPending(deps.storage);
  deps.storage.removeItem(PENDING_KEY);
  if (!pending || pending.state_id !== params.get("state")) {
    return { kind: "failed", connectionId: null, message: "This sign-in was not started from this browser tab. Open the Connection and choose Connect with provider again." };
  }
  if ((deps.now ?? Date.now)() - pending.started_at > PENDING_MAX_AGE_MS) {
    return { kind: "failed", connectionId: pending.connection_id, message: "The sign-in took too long. Choose Connect with provider again." };
  }
  if (params.has("error")) {
    return { kind: "failed", connectionId: pending.connection_id, message: "The provider sign-in was cancelled or refused. Nothing was saved." };
  }
  try {
    const completed = result(await deps.request(
      `connection.oauth.complete:${pending.connection_id}`,
      `${CONNECTIONS_PATH}/${pending.connection_id}/oauth/complete`,
      {
        method: "POST",
        body: {
          state_id: pending.state_id,
          authorization_code: params.get("code") ?? "",
          redirect_uri: providerSignInRedirectUri(deps.origin),
        },
      },
    ));
    if (completed.connected !== true) throw new Error("not connected");
    return { kind: "connected", connectionId: pending.connection_id };
  } catch {
    return { kind: "failed", connectionId: pending.connection_id, message: "The sign-in could not be finished. Choose Connect with provider again." };
  }
}
