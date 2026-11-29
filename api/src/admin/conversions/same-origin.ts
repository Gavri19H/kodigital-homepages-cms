// Browser write guard for CMS-only Conversions JSON routes (same rule as
// people.ts): a write needs a JSON body (a cross-site form cannot send one
// without a preflight) and, when the browser says where the request came
// from, that it came from this same site. Access still authenticates every
// request before this runs.
const JSON_TYPE = /^application\/json(?:;\s*charset=utf-8)?$/iu;

export type SameOriginJsonVerdict = "ok" | "cross_origin" | "not_json";

export function checkSameOriginJsonWrite(request: Request): SameOriginJsonVerdict {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) return "cross_origin";
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "cross_origin";
  return JSON_TYPE.test(request.headers.get("content-type") ?? "") ? "ok" : "not_json";
}
