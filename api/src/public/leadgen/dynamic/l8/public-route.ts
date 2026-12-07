import type { DynPublicRoute } from "../registry";
import { resolveCheckoutOffer } from "./resolve";

const MAX_BODY_BYTES = 8 * 1024;
type OfferRequest = Omit<Parameters<typeof resolveCheckoutOffer>[2], "cf" | "userAgent">;

async function readOfferRequest(request: Request): Promise<OfferRequest | null> {
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json" || !request.body
      || Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) return null;

  const bytes = new Uint8Array(MAX_BODY_BYTES);
  const reader = request.body.getReader();
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
    const value: unknown = JSON.parse(decoder.decode(bytes.subarray(0, size)));
    // The resolver validates the quote, source and visitor for all of its callers.
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as OfferRequest : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export const checkoutOfferHandler: DynPublicRoute["handler"] = async c => {
  const body = await readOfferRequest(c.req.raw);
  if (!body) return c.json({ error: "bad_request" }, 400);
  const cf = (c.req.raw as { cf?: Record<string, unknown> }).cf;
  const result = await resolveCheckoutOffer(c.env, c.env.DB, {
    ...body,
    cf: {
      country: typeof cf?.country === "string" ? cf.country : undefined,
      regionCode: typeof cf?.regionCode === "string" ? cf.regionCode : undefined,
    },
    userAgent: c.req.header("User-Agent"),
  }, new Date(), "public");
  return c.json(result.status === 200 ? result.body : { error: result.error }, result.status);
};
