import type { DynPublicRoute } from "../registry";
import { resolveCheckoutOffer } from "./resolve";

const MAX_BODY_BYTES = 8 * 1024;
// A sample answer draft can hold 65,536 characters, plus the signed link and visit metadata.
const MAX_VISIT_BODY_BYTES = 256 * 1024;
type OfferRequest = Omit<Parameters<typeof resolveCheckoutOffer>[2], "cf" | "userAgent">;

async function readOfferRequest(request: Request, limit: number): Promise<OfferRequest | null> {
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json" || !request.body
      || Number(request.headers.get("Content-Length")) > limit) return null;

  const bytes = new Uint8Array(limit);
  const reader = request.body.getReader();
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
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
  const reached = c.req.query("reached") === "1";
  const body = await readOfferRequest(c.req.raw, reached ? MAX_VISIT_BODY_BYTES : MAX_BODY_BYTES);
  if (!body || (reached && !body.visit)) return c.json({ error: "bad_request" }, 400);
  const cf = (c.req.raw as { cf?: Record<string, unknown> }).cf;
  const result = await resolveCheckoutOffer(c.env, c.env.DB, {
    ...body,
    visit: reached ? body.visit : undefined,
    cf: {
      country: typeof cf?.country === "string" ? cf.country : undefined,
      regionCode: typeof cf?.regionCode === "string" ? cf.regionCode : undefined,
    },
    userAgent: c.req.header("User-Agent"),
  }, new Date(), "public");
  if (result.status === 204) return c.body(null, 204);
  return c.json(result.status === 200 ? result.body : { error: result.error }, result.status);
};
