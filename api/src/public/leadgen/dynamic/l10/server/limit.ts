// Port of the live payment Worker's payment-worker/src/ratelimit.ts: Cloudflare's native rate-limit
// binding PAY_RATE_LIMIT (wrangler.toml: limit 30, period 60), keyed by IP with a separate allowance for price reads,
// allowing the request when the binding is absent, the IP is missing, or the limiter fails.

export interface RateLimitEnv {
  readonly PAY_RATE_LIMIT?: RateLimit;
}

function rateLimitError(code: string, status: number, message: string): Response {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

type RateLimitUnavailableReason = "binding-absent" | "ip-missing" | "limiter-error";

function allowWhenUnavailable(reason: RateLimitUnavailableReason): undefined {
  console.warn(`RATELIMIT_UNAVAILABLE reason=${reason}`);
  return undefined;
}

/** Returns a named over-limit response, or undefined when the request may proceed. */
export async function enforcePaymentRateLimit(
  request: Request,
  env: RateLimitEnv,
  path: string,
): Promise<Response | undefined> {
  const limiter = env.PAY_RATE_LIMIT;
  if (limiter === undefined || typeof limiter.limit !== "function") {
    return allowWhenUnavailable("binding-absent");
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp === null || clientIp.trim().length === 0) {
    return allowWhenUnavailable("ip-missing");
  }

  let outcome: RateLimitOutcome;
  try {
    outcome = await limiter.limit({ key: path === "pay/regular-prices" ? "prices:" + clientIp : clientIp });
  } catch {
    return allowWhenUnavailable("limiter-error");
  }

  if (typeof outcome?.success !== "boolean") {
    return allowWhenUnavailable("limiter-error");
  }
  if (!outcome.success) {
    return rateLimitError(
      "RATE_LIMIT_EXCEEDED",
      429,
      "Too many payment attempts. Please wait a minute and try again.",
    );
  }
  return undefined;
}
