// Media serve handler: GET /media/<key> -> R2 object body.
//
// Hot path for image/asset delivery. Three guarantees the AC pins down:
//   1. ETag header == R2.httpEtag for the object (so CDN/browser revalidation
//      lines up with R2's strong validator).
//   2. Cache-Control: public, max-age=31536000, immutable — uploads are
//      content-addressed (storage_key is unique), so every key is safe to
//      cache for one year.
//   3. Content-Type matches whatever the upload pipeline stored in
//      httpMetadata.contentType (with a safe octet-stream fallback).
//
// Conditional GET: if If-None-Match matches the stored httpEtag, R2's
// `onlyIf.etagDoesNotMatch` returns an R2Object without a body, which we
// translate to a 304 Not Modified.
//
// Round-4 P5c / B-2 10F (defense-in-depth): every response also carries
// `X-Content-Type-Options: nosniff` so a browser never content-sniffs a
// mislabeled response into an executable type. The PRIMARY defense against a
// malicious SVG is upload-time sanitization (lib/svg-sanitizer.ts, wired into
// BOTH admin/media-crud-handlers.ts and admin/leadgen/assets-handlers.ts) —
// nosniff narrows the blast radius further but does not by itself neutralize
// a correctly-labeled image/svg+xml document navigated to directly.

import { Hono } from "hono";
import type { Env } from "../env";

export const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

const FALLBACK_CONTENT_TYPE = "application/octet-stream";

function stripQuotes(etag: string): string {
  return etag.replace(/^W\//, "").replace(/^"|"$/g, "");
}

function hasBody(
  obj: R2Object | R2ObjectBody | null,
): obj is R2ObjectBody {
  return obj !== null && "body" in obj && (obj as R2ObjectBody).body !== undefined;
}

interface ByteRange {
  offset: number;
  length: number;
}

function parseByteRange(header: string, size: number): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match) return null;
  const [, first, last] = match;

  if (first === "") {
    const length = Math.min(Number(last), size);
    return length > 0 ? { offset: size - length, length } : null;
  }

  const offset = Number(first);
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  return offset <= end ? { offset, length: end - offset + 1 } : null;
}

const serve = new Hono<{ Bindings: Env }>();

// Route: GET /media/* — public asset delivery.
serve.get("/media/*", async (c) => {
  const key = c.req.path.replace(/^\/media\//, "");
  if (key === "") return c.json({ error: "Missing media key" }, 400);
  // F18: the vehicle list lives in the same bucket under vehicles/. It is
  // served only by /api/vehicles/v1/… — never here, where the changing live
  // pointer (vehicles/live.json) would be cached for a year as immutable.
  let decodedKey = key;
  try {
    decodedKey = decodeURIComponent(key);
  } catch {
    // Malformed escapes fall through to the normal lookup (which 404s).
  }
  if (/^vehicles(\/|$)/i.test(decodedKey.replace(/^\/+/, ""))) {
    return c.json({ error: "Not Found" }, 404);
  }

  // RESCUE-4: a media reference may be a NUMERIC media-table id (e.g. a
  // logo_media_id / hero_image_media_id site setting written before the
  // storage_key fix). /media/39 would 404 — R2 is keyed by storage_key, not the
  // integer id — which broke the live logo + hero. Resolve a bare-integer key to
  // its storage_key via D1; the normal storage_key path is untouched.
  let resolvedKey = key;
  if (/^[0-9]+$/.test(key)) {
    const mediaRow = await c.env.DB.prepare(
      "SELECT storage_key FROM media WHERE id = ? LIMIT 1",
    )
      .bind(Number(key))
      .first<{ storage_key: string | null }>();
    if (
      mediaRow !== null &&
      typeof mediaRow.storage_key === "string" &&
      mediaRow.storage_key.length > 0
    ) {
      resolvedKey = mediaRow.storage_key;
    }
  }

  const rangeHeader = c.req.header("range");
  let range: ByteRange | null = null;
  if (rangeHeader !== undefined) {
    const meta = await c.env.MEDIA.head(resolvedKey);
    if (meta === null) return c.json({ error: "Not Found", path: c.req.path }, 404);
    range = parseByteRange(rangeHeader, meta.size);
    if (range === null) {
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${meta.size}`,
          "Accept-Ranges": "bytes",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }

  const ifNoneMatch = c.req.header("if-none-match");
  const rangeOptions = range ? { range } : undefined;
  const options = ifNoneMatch
    ? { ...rangeOptions, onlyIf: { etagDoesNotMatch: stripQuotes(ifNoneMatch) } }
    : rangeOptions;
  const obj = options
    ? await c.env.MEDIA.get(resolvedKey, options)
    : await c.env.MEDIA.get(resolvedKey);

  if (obj === null) return c.json({ error: "Not Found", path: c.req.path }, 404);

  const headers = new Headers();
  headers.set("ETag", obj.httpEtag);
  headers.set("Cache-Control", MEDIA_CACHE_CONTROL);
  // B-2 10F defense-in-depth: never let a browser content-sniff a served
  // asset into an executable type (applies to every response, incl. 304).
  headers.set("X-Content-Type-Options", "nosniff");

  if (!hasBody(obj)) {
    // Conditional GET hit: precondition matched, body suppressed by R2.
    return new Response(null, { status: 304, headers });
  }

  const contentType = obj.httpMetadata?.contentType ?? FALLBACK_CONTENT_TYPE;
  headers.set("Content-Type", contentType);
  if (range || /^video\//i.test(contentType)) {
    headers.set("Accept-Ranges", "bytes");
  }
  if (range) {
    const end = range.offset + range.length - 1;
    headers.set("Content-Range", `bytes ${range.offset}-${end}/${obj.size}`);
  }
  const length = range?.length ?? obj.size;
  if (typeof length === "number") {
    headers.set("Content-Length", String(length));
  }
  return new Response(obj.body, { status: range ? 206 : 200, headers });
});

export default serve;
