import type { Env } from "../../../../../env";

export const STRIPE_API_VERSION = "2025-10-29.clover";
const STRIPE_API_BASE = "https://api.stripe.com";

export interface StripeCall {
  method: "GET" | "POST" | "DELETE";
  path: string;
  params?: Record<string, unknown>;
  idempotencyKey?: string;
  onIdempotentReplay?: () => void;
}

export interface StripeApi {
  call<T>(c: StripeCall): Promise<T>;
}

export class StripeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly type?: string,
    readonly declineCode?: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "StripeApiError";
  }
}

export type LegacyStripeMetadata = { createdAt: string; alternatives: Record<string, unknown>[] };

// D1 writes UTC without a zone.
export function stripeAttemptTime(createdAt: string): number {
  return Date.parse(createdAt.replace(" ", "T") + "Z");
}

export function stripeReplayWindowOpen(createdAt: string): boolean {
  return Date.now() - stripeAttemptTime(createdAt) < 24 * 60 * 60 * 1000;
}

// A legacy D1 reservation may have stopped either side of the provider write. A new object always
// receives current metadata. Only Stripe's parameter mismatch permits replay with historical labels.
export async function stripeCreateWithLegacyMetadata<T>(api: StripeApi, request: StripeCall, legacy?: LegacyStripeMetadata): Promise<T> {
  try {
    return await api.call<T>(request);
  } catch (error) {
    if (!legacy || request.method !== "POST" || !request.idempotencyKey) throw error;
    let failure: unknown = error;
    const current = JSON.stringify(request.params?.metadata);
    for (const metadata of legacy.alternatives) {
      if (!(failure instanceof StripeApiError) || failure.status !== 400 || failure.code === "idempotency_key_in_use" ||
          (failure.type !== "idempotency_error" && failure.code !== "idempotency_error") || !stripeReplayWindowOpen(legacy.createdAt)) break;
      if (JSON.stringify(metadata) === current) continue;
      try {
        return await api.call<T>({ ...request, params: { ...request.params, metadata } });
      } catch (retryError) {
        failure = retryError;
      }
    }
    throw failure;
  }
}

// stripe-node names the error classes. This REST client receives their wire types.
const stripeErrorTypes = new Map([
  ["card_error", "StripeCardError"], ["invalid_request_error", "StripeInvalidRequestError"],
  ["authentication_error", "StripeAuthenticationError"], ["permission_error", "StripePermissionError"],
  ["rate_limit_error", "StripeRateLimitError"], ["invalid_grant", "StripeInvalidGrantError"],
  ["idempotency_error", "StripeIdempotencyError"], ["api_connection_error", "StripeConnectionError"],
  ["api_error", "StripeAPIError"],
]);

export function stripeCauseAudit(cause: unknown) {
  if (!(cause instanceof StripeApiError)) return { type: null, code: null, message: null };
  const type = cause.type === undefined ? (cause.status === 0 ? "StripeConnectionError" : null)
    : stripeErrorTypes.get(cause.type) ?? cause.type;
  return { type, code: cause.code ?? null, message: cause.message };
}
export type StripeCauseAudit = ReturnType<typeof stripeCauseAudit>;

export function stripeCreateRetryKind(cause: unknown, audited: StripeCauseAudit): "connection" | "server" | undefined {
  const status = cause instanceof StripeApiError && Number.isFinite(cause.status) ? cause.status : undefined;
  if ((status !== undefined && status >= 400 && status < 500) ||
      audited.type === "StripeCardError" || audited.type === "StripeInvalidRequestError" ||
      audited.type === "StripeAuthenticationError" || audited.type === "StripePermissionError" ||
      audited.type === "StripeRateLimitError" || audited.type === "StripeInvalidGrantError" ||
      audited.type === "StripeIdempotencyError" || audited.code === "idempotency_error") return undefined;
  if (status !== undefined && status >= 500) return "server";
  if (audited.type === "StripeConnectionError") return "connection";
  if (audited.type === "StripeAPIError" || audited.message === "An unknown error occurred") return "server";
  return undefined;
}

// Stripe refuses a ticked PayPal with this code when the account has PayPal turned off (TEST probe, 2026-12-08).
export function stripePaypalNotActive(cause: unknown): boolean {
  return cause instanceof StripeApiError && cause.status === 400 && cause.code === "payment_intent_invalid_parameter" &&
    /\bpaypal\b/iu.test(cause.message);
}

export function stripeApiBase(env: Env, mode: "test" | "live"): string {
  if (mode === "test") {
    const base = (env as Env & { DYN_STRIPE_API_BASE?: string }).DYN_STRIPE_API_BASE;
    if (base) return base;
  }
  return STRIPE_API_BASE;
}

function appendParam(form: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      const suffix = entry !== null && typeof entry === "object" ? `[${index}]` : "[]";
      appendParam(form, key + suffix, entry);
    });
  } else if (value !== null && typeof value === "object") {
    for (const [child, entry] of Object.entries(value)) {
      appendParam(form, `${key}[${child}]`, entry);
    }
  } else {
    form.append(key, value === null ? "" : String(value));
  }
}

export function createStripeApi(
  secretKey: string,
  opts: { base?: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): StripeApi {
  const base = (opts.base ?? STRIPE_API_BASE).replace(/\/+$/u, "");
  const fetchImpl = opts.fetchImpl ?? fetch;

  function errorText(value: unknown, idempotencyKey?: string): string | undefined {
    if (typeof value !== "string") return undefined;
    let text = value;
    if (idempotencyKey) {
      text = text.split(idempotencyKey).join("[REDACTED_IDEMPOTENCY_KEY]");
      // A failed recovery call can quote its original create key as well.
      if (idempotencyKey.endsWith("-r1") && idempotencyKey.length > 3) {
        text = text.split(idempotencyKey.slice(0, -3)).join("[REDACTED_IDEMPOTENCY_KEY]");
      }
    }
    text = text.replace(/\b(?:sk|rk)_(?:test|live)_[A-Za-z0-9_]+\b/g, "[REDACTED_STRIPE_KEY]")
      .replace(/\b(?:pi|seti|src)_[A-Za-z0-9_]+_secret_[A-Za-z0-9_]+\b/g, "[REDACTED_STRIPE_CLIENT_SECRET]");
    return secretKey ? text.replaceAll(secretKey, "[REDACTED]") : text;
  }

  return {
    async call<T>({ method, path, params, idempotencyKey, onIdempotentReplay }: StripeCall): Promise<T> {
      const url = new URL(`${base}/${path.replace(/^\/+/, "")}`);
      const form = method === "GET" ? url.searchParams : new URLSearchParams();
      for (const [key, value] of Object.entries(params ?? {})) appendParam(form, key, value);

      const headers: Record<string, string> = {
        Authorization: `Bearer ${secretKey}`,
        "Stripe-Version": STRIPE_API_VERSION,
      };
      if (idempotencyKey !== undefined) headers["Idempotency-Key"] = idempotencyKey;
      if (method !== "GET") headers["Content-Type"] = "application/x-www-form-urlencoded";

      const signal = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
      let response: Response | undefined;
      let payload: unknown;
      try {
        response = await fetchImpl(url.href, {
          method, headers, signal, redirect: "manual",
          body: method === "GET" ? undefined : form.toString(),
        });
        if (response.status === 204) return undefined as T;
        payload = await response.json();
      } catch (cause) {
        // Keep a received HTTP error even if reading its body fails. The create
        // handler needs that status to decide whether a second write is safe.
        if (!response || response.ok) {
          if (signal.aborted || (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError"))) {
            throw new StripeApiError(0, "Stripe request timed out", "timeout");
          }
          if (!response || cause instanceof TypeError) throw new StripeApiError(0, "Stripe request failed", "network_error");
        }
        // A non-JSON body can contain credentials. Only expose its HTTP status and request ID.
      }

      if (!response.ok || payload === undefined) {
        const error = (payload as { error?: Record<string, unknown> } | null)?.error;
        throw new StripeApiError(
          response.status,
          errorText(error?.message, idempotencyKey) ?? `Stripe request failed (HTTP ${response.status})`,
          errorText(error?.code, idempotencyKey),
          errorText(error?.type, idempotencyKey),
          errorText(error?.decline_code, idempotencyKey),
          errorText(response.headers.get("Request-Id") ?? error?.request_id, idempotencyKey),
        );
      }
      if (onIdempotentReplay && response.headers.get("idempotent-replayed")?.trim().toLowerCase() === "true") onIdempotentReplay();
      return payload as T;
    },
  };
}
