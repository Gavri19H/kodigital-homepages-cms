// T31 ([B10] Media library port): admin media CRUD + upload handlers.
//
// Backs the four route registrations in ./api.ts:
//   POST   /api/admin/media/upload -> uploadMediaHandler (multipart)
//   GET    /api/admin/media/:id    -> getMediaHandler
//   PUT    /api/admin/media/:id    -> updateMediaHandler
//   DELETE /api/admin/media/:id    -> deleteMediaHandler
// (port of the legacy admin/api.ts media verbs, adapted to the Phase-3
// tenant model). Split out of api.ts per the sites-handlers.ts /
// pages-crud-handlers.ts / taxonomy-crud-handlers.ts file-size precedent.
//
// Wire contract (the multipart field names the ported media library UI
// sends — these are AUTHORITATIVE, legacy upload-modal parity):
//   file, alt_text, caption, folder (optional, default "/"),
//   site_id (KoDigital tenant extension; "" or absent -> global NULL).
//
// Tenant + safety contract:
//   1. media DOES carry site_id (0002), nullable for the global tier.
//      A request that names a site_id may not read/mutate/delete a row
//      owned by a DIFFERENT site -> 403 TENANT_BOUNDARY_VIOLATION.
//      Global rows (site_id IS NULL) stay visible to every site scope —
//      mirrors the list route's "site rows + globals" predicate.
//   2. Upload verifies a provided site_id resolves in `sites`
//      (400 UNKNOWN_SITE — T7/T30 precedent).
//   3. DELETE returns JSON 200 (never 204): window.api / the modal's
//      fetch json()-parse every response (T30 learning).
//   4. R2 blob delete failure is logged and metadata deletion proceeds
//      (legacy parity — an orphaned blob beats a dangling DB row).
//   5. Every D1 statement is `db.prepare(<static SQL>).bind(...)` — no
//      template-literal SQL (d1-database-safety).
//   6. Round-4 P5c / B-2 10F: an image/svg+xml upload runs through the
//      SHARED sanitizeSvgUpload gate (lib/svg-sanitizer.ts) BEFORE storage —
//      the SAME gate admin/leadgen/assets-handlers.ts's brand-logo endpoint
//      uses, so an SVG uploaded through EITHER route is sanitized. A rejected
//      SVG 400s with a plain-language reason; NOTHING is written to R2/D1.

import type { Context } from "hono";
import type { Env } from "../env";
import { onPublicChange } from "../edge/public-change";
import { buildStorageKey, MAX_UPLOAD_BYTES } from "../media/upload";
import { parseImageSize } from "../media/image-size";
import { sanitizeSvgUpload } from "../lib/svg-sanitizer";
import { cacheExecutionCtx } from "../public/html-pipeline";
import { cfTransform } from "../public/templates/responsive-img";
import { chunk, placeholders } from "./listicles/shared";
import { pictureInUse } from "./media-in-use";
import { siteTagsForPublicRow } from "./pages";

const FONT_UPLOAD_FORMATS = new Map([
  ["font/woff2", { extension: ".woff2", signature: "wOF2" }],
  ["font/woff", { extension: ".woff", signature: "wOFF" }],
]);

// The media dialog sends images and videos. The theme font control uses the same endpoint.
const SUPPORTED_UPLOAD_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/svg+xml",
  "video/mp4",
  "video/webm",
  ...FONT_UPLOAD_FORMATS.keys(),
]);

const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024;

// Static column list shared by INSERT...RETURNING and the :id re-reads.
const MEDIA_COLUMNS =
  "id, site_id, filename, storage_key, mime_type, size_bytes, width, height, alt_text, caption, folder, uploaded_by, created_at, updated_at";

export interface MediaCrudRow {
  id: number;
  site_id: string | null;
  filename: string;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  caption: string | null;
  folder: string | null;
  uploaded_by: string | null;
  created_at: number;
  updated_at: number | null;
}

interface MediaUpdateBody {
  site_id?: unknown;
  alt_text?: unknown;
  caption?: unknown;
  folder?: unknown;
}

// Legacy isValidId port: positive decimal integer route param.
function parseNumericId(raw: string | undefined): number | null {
  if (typeof raw !== "string" || !/^[0-9]+$/.test(raw)) return null;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// Multipart values arrive typed `string | File | null` — narrow to a
// non-empty trimmed string or null.
function asFormString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

async function siteExists(db: D1Database, siteId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT id FROM sites WHERE id = ? LIMIT 1")
    .bind(siteId)
    .first<{ id: string }>();
  return row !== null && row !== undefined;
}

// The acting site scope may not touch a row owned by a different site.
// Global rows (site_id NULL) pass every scope.
function crossesTenantBoundary(rowSiteId: string | null, actingSiteId: string | null): boolean {
  return actingSiteId !== null && rowSiteId !== null && rowSiteId !== actingSiteId;
}

function tenantViolation(c: Context<{ Bindings: Env }>): Response {
  return c.json(
    {
      error: "Media belongs to a different site",
      code: "TENANT_BOUNDARY_VIOLATION",
    },
    403,
  );
}

// POST /api/admin/media/upload — multipart upload (file, alt_text,
// caption, folder?, site_id?). R2 put first, then the media row; 201
// { item, url } on success (legacy response shape).
export async function uploadMediaHandler(
  c: Context<{ Bindings: Env }>,
): Promise<Response> {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ error: "Invalid form data" }, 400);
  }

  const fileEntry = form.get("file") as unknown as File | string | null;
  if (fileEntry === null || typeof fileEntry === "string") {
    return c.json({ error: "No file provided" }, 400);
  }
  const file = fileEntry;

  const mimeType = file.type;
  if (!SUPPORTED_UPLOAD_TYPES.has(mimeType)) {
    return c.json(
      { error: "Invalid file type. Please select a supported image, MP4, or WebM file." },
      400,
    );
  }
  const isVideo = mimeType.startsWith("video/");
  const maxBytes = isVideo ? MAX_VIDEO_UPLOAD_BYTES : MAX_UPLOAD_BYTES;
  if (file.size > maxBytes) {
    return c.json({ error: `File too large. Maximum size is ${maxBytes / (1024 * 1024)}MB.` }, 400);
  }
  if (!file.name || file.name.trim() === "") {
    return c.json({ error: "Invalid filename" }, 400);
  }

  const fontFormat = FONT_UPLOAD_FORMATS.get(mimeType);
  if (fontFormat && (
    !file.name.toLowerCase().endsWith(fontFormat.extension) ||
    (await file.slice(0, 4).text()) !== fontFormat.signature
  )) {
    return c.json({ error: "This font file can't be used. Upload a WOFF2 or WOFF file." }, 400);
  }

  // SECURITY CORE (B-2 10F): sanitize BEFORE an SVG can reach R2 / the
  // public serve path — the SAME shared gate the brand-logo endpoint calls
  // (admin/leadgen/assets-handlers.ts). A non-SVG upload is unaffected
  // (isSvg: false) and falls through to the existing raster path unchanged.
  const svgOutcome = await sanitizeSvgUpload(mimeType, file.name, () => file.text());
  if (svgOutcome.isSvg && !svgOutcome.ok) {
    return c.json(
      { error: `This SVG can't be used: ${svgOutcome.reason}.`, code: "svg_rejected" },
      400,
    );
  }

  // The ported UI's wire field names: alt_text + caption (NOT the
  // Phase-1 'alt'); folder defaults to the legacy root folder "/".
  const altText = asFormString(form.get("alt_text"));
  const caption = asFormString(form.get("caption"));
  const folder = asFormString(form.get("folder")) ?? "/";
  const siteId = asFormString(form.get("site_id"));

  if (siteId !== null && !(await siteExists(c.env.DB, siteId))) {
    return c.json({ error: "Unknown site", code: "UNKNOWN_SITE" }, 400);
  }

  const uploadedBy =
    c.req.header("Cf-Access-Authenticated-User-Email")?.trim() || null;

  const storageKey = buildStorageKey(file.name);
  // A sanitized SVG stores its RE-SERIALIZED bytes (never the caller's
  // original bytes) — size_bytes reflects the sanitized length, not
  // file.size, so the library's displayed size matches what is actually
  // served.
  // R2 accepts a File directly. Videos and fonts need neither image
  // dimensions nor a second in-memory copy of their bytes.
  let imageBytes: ArrayBuffer | undefined;
  if (!isVideo && !fontFormat) {
    imageBytes = svgOutcome.isSvg ? svgOutcome.bytes : await file.arrayBuffer();
  }
  const sizeBytes = svgOutcome.isSvg ? svgOutcome.bytes.byteLength : file.size;
  const dimensions = imageBytes ? parseImageSize(imageBytes) : null;

  try {
    await c.env.MEDIA.put(storageKey, imageBytes ?? file, {
      httpMetadata: {
        contentType: mimeType,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
  } catch (err) {
    console.error("R2 upload failed:", err);
    return c.json({ error: "Failed to upload file to storage" }, 500);
  }

  const row = await c.env.DB.prepare(
    "INSERT INTO media (site_id, filename, storage_key, mime_type, size_bytes, width, height, alt_text, caption, folder, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING " +
      MEDIA_COLUMNS,
  )
    .bind(
      siteId,
      file.name,
      storageKey,
      mimeType,
      sizeBytes,
      dimensions?.width ?? null,
      dimensions?.height ?? null,
      altText,
      caption,
      folder,
      uploadedBy,
    )
    .first<MediaCrudRow>();

  if (row === null || row === undefined) {
    return c.json({ error: "Failed to record media row" }, 500);
  }

  if (siteId !== null) {
    // A fresh asset can replace a cached /media/<id> 404. onPublicChange adds the site's nf tag.
    await onPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
      siteId, tags: [], reason: "media.upload",
    });
  }
  return c.json({ item: row, url: "/media/" + storageKey, checks: uploadPictureChecks(form, row) }, 201);
}

// GET /api/admin/media/:id — single item; optional ?site_id= scope is
// tenant-guarded. 400 invalid id; 403 cross-tenant; 404 unknown.
export async function getMediaHandler(
  c: Context<{ Bindings: Env }>,
): Promise<Response> {
  const id = parseNumericId(c.req.param("id"));
  // Picture parts store a storage key, including pictures older than the list's 200 rows.
  const key = c.req.param("id") === "by-key" ? c.req.query("storage_key") : undefined;
  if (id === null && !key) return c.json({ error: "Invalid media ID" }, 400);

  const numericId = key && /^\d+$/.test(key) ? parseNumericId(key) : id;
  const row = await c.env.DB.prepare(
    "SELECT " + MEDIA_COLUMNS + (numericId === null ? " FROM media WHERE storage_key = ? LIMIT 1" : " FROM media WHERE id = ? LIMIT 1"),
  )
    .bind(numericId ?? key)
    .first<MediaCrudRow>();
  if (row === null || row === undefined) {
    return c.json({ error: "Media not found" }, 404);
  }

  const siteId = asFormString(c.req.query("site_id"));
  if (crossesTenantBoundary(row.site_id, siteId)) return tenantViolation(c);

  if (key) {
    const width = Number(c.req.query("box_width"));
    const checks = pictureSizeFindings(row, {
      width: Number.isFinite(width) && width > 0 ? width : 0,
      scale: c.req.query("box_scale") === "2" ? 2 : 1,
      firstScreen: c.req.query("first_screen") === "1",
    });
    return c.json({ item: row, checks, upload_limit: MAX_UPLOAD_BYTES });
  }
  const counts = await mediaUsedIn(c.env.DB, [row.storage_key]);
  return c.json({ item: row, used_in: counts[row.storage_key] ?? 0 });
}

/** Count each saved section once for every storage key it references. */
export async function mediaUsedIn(
  db: D1Database,
  storageKeys: readonly string[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = Object.create(null);
  for (const key of storageKeys) counts[key] = 0;

  for (const keys of chunk(Object.keys(counts), 80)) {
    const { results } = await db.prepare(
      "WITH documents(section_id, body) AS (" +
        "SELECT id, content_json FROM leadgen_sections UNION ALL " +
        "SELECT id, image_json FROM leadgen_sections WHERE image_json IS NOT NULL" +
      ") SELECT field.atom AS storage_key, COUNT(DISTINCT documents.section_id) AS used_in " +
      "FROM documents CROSS JOIN json_tree(CASE WHEN json_valid(body) THEN body END) AS field " +
      "WHERE field.type = 'text' AND json_quote(field.atom) IN (" + placeholders(keys.length) + ") " +
      "GROUP BY field.atom",
    )
      .bind(...keys.map(key => JSON.stringify(key)))
      .all<{ storage_key: string; used_in: number }>();
    for (const row of results) counts[row.storage_key] = row.used_in;
  }
  return counts;
}

// PUT /api/admin/media/:id — metadata update (alt_text, caption,
// folder). Legacy partial semantics: fields absent from the body are
// RETAINED; folder only moves when a non-empty value is sent. The
// acting site scope rides body.site_id (T30 categories precedent).
export async function updateMediaHandler(
  c: Context<{ Bindings: Env }>,
): Promise<Response> {
  const id = parseNumericId(c.req.param("id"));
  if (id === null) return c.json({ error: "Invalid media ID" }, 400);

  const existing = await c.env.DB.prepare(
    "SELECT " + MEDIA_COLUMNS + " FROM media WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<MediaCrudRow>();
  if (existing === null || existing === undefined) {
    return c.json({ error: "Media not found" }, 404);
  }

  let body: MediaUpdateBody;
  try {
    body = await c.req.json<MediaUpdateBody>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const siteId = asFormString(body.site_id);
  if (crossesTenantBoundary(existing.site_id, siteId)) {
    return tenantViolation(c);
  }

  const nextAltText =
    body.alt_text !== undefined ? asFormString(body.alt_text) : existing.alt_text;
  const nextCaption =
    body.caption !== undefined ? asFormString(body.caption) : existing.caption;
  const nextFolder = asFormString(body.folder);
  const tags = nextAltText !== existing.alt_text || nextCaption !== existing.caption
    ? await siteTagsForPublicRow(c.env.DB, existing.site_id)
    : null;

  try {
    await c.env.DB.prepare(
      "UPDATE media SET alt_text = ?, caption = ?, folder = COALESCE(?, folder), updated_at = unixepoch() WHERE id = ?",
    )
      .bind(nextAltText, nextCaption, nextFolder, id)
      .run();
  } catch (err) {
    const message = err instanceof Error ? err.message : "update failed";
    return c.json({ error: "Failed to update media: " + message }, 500);
  }

  if (tags !== null) {
    await onPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
      siteId: existing.site_id, tags, reason: "media.update",
    });
  }
  const row = await c.env.DB.prepare(
    "SELECT " + MEDIA_COLUMNS + " FROM media WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<MediaCrudRow>();
  return c.json({ item: row ?? existing });
}

// DELETE /api/admin/media/:id — refused (409) while a saved place shows
// the file; then R2 blob first (failure logged, not fatal), then the metadata row. Optional ?site_id= scope is
// tenant-guarded. Responds 200 JSON (never 204 — json()-parsed client).
export async function deleteMediaHandler(
  c: Context<{ Bindings: Env }>,
): Promise<Response> {
  const id = parseNumericId(c.req.param("id"));
  if (id === null) return c.json({ error: "Invalid media ID" }, 400);

  const existing = await c.env.DB.prepare(
    "SELECT " + MEDIA_COLUMNS + " FROM media WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<MediaCrudRow>();
  if (existing === null || existing === undefined) {
    return c.json({ error: "Media not found" }, 404);
  }

  const siteId = asFormString(c.req.query("site_id"));
  if (crossesTenantBoundary(existing.site_id, siteId)) {
    return tenantViolation(c);
  }

  try {
    const place = await pictureInUse(c.env, existing);
    if (place !== null) return c.json({ error: `In use: ${place}. Remove it there first.` }, 409);
  } catch (err) {
    const message = err instanceof Error ? err.message : "delete failed";
    return c.json({ error: "Failed to delete media: " + message }, 500);
  }

  const tags = await siteTagsForPublicRow(c.env.DB, existing.site_id);
  try {
    await c.env.MEDIA.delete(existing.storage_key);
  } catch (err) {
    console.error("Failed to delete from R2:", err);
  }

  try {
    await c.env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
  } catch (err) {
    const message = err instanceof Error ? err.message : "delete failed";
    return c.json({ error: "Failed to delete media: " + message }, 500);
  }

  await onPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
    siteId: existing.site_id, tags, reason: "media.delete",
  });
  return c.json({ deleted: true, id, storage_key: existing.storage_key });
}

/** Build on-demand crop URLs from the original media row. */
export function cropRequest(
  row: Pick<MediaCrudRow, "storage_key" | "width" | "height">,
  box: { width: number; height: number },
  crop: "face" | "centre" | "top" | { x: number; y: number },
): { src: string; srcset: string; fits: boolean } {
  if (!Number.isFinite(box.width) || box.width <= 0 || !Number.isFinite(box.height) || box.height <= 0) {
    throw new RangeError("Crop box dimensions must be positive, finite numbers");
  }
  const storedWidth = row.width ?? 0;
  const storedHeight = row.height ?? 0;
  const measured = storedWidth >= 1 && storedHeight >= 1;
  const fits = measured && storedWidth >= box.width && storedHeight >= box.height;

  let gravity = "";
  if (crop === "face" || crop === "top") {
    gravity = `,gravity=${crop}`;
  } else if (typeof crop === "object" && Number.isFinite(crop.x) && Number.isFinite(crop.y)) {
    const x = Math.min(1, Math.max(0, crop.x));
    const y = Math.min(1, Math.max(0, crop.y));
    gravity = `,gravity=(x=${x},y=${y})`;
  }

  // Keep old keys and scale-down options consistent with imageCandidate
  // in public/leadgen/components/presets.ts:150-153.
  const path = "/media/" + row.storage_key.replace(/\s/g, encodeURIComponent);
  function candidate(scale: number): string {
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    const options = measured
      ? `width=${width},height=${height},fit=cover${gravity}`
      : `width=${width},fit=scale-down`;
    return cfTransform(path, `${options},format=auto,quality=75`);
  }

  // An undersized original supplies a single crop in the box's aspect ratio.
  const scale = measured && !fits
    ? Math.min(Math.floor(storedWidth) / box.width, Math.floor(storedHeight) / box.height)
    : 1;
  const src = candidate(scale);
  if (src === path) return { src, srcset: "", fits };
  const srcset = scale < 1 ? `${src} 1x` : `${src} 1x, ${candidate(2)} 2x`;
  return { src, srcset, fits };
}

export interface PictureBox {
  width: number;
  scale?: number;
  /** A picture for this box must be under this byte count. */
  maxBytes?: number;
  firstScreen?: boolean;
}

export interface SizeFinding {
  code: "smaller_than_box" | "first_screen_heavy" | "too_heavy" | "different_shape";
  severity: "warning";
  message: string;
  fix: "served_resize" | "pick_larger";
}

type StoredPictureSize = Pick<MediaCrudRow, "width" | "height" | "size_bytes">;
type PictureDimensions = Pick<MediaCrudRow, "width" | "height">;
const FIRST_SCREEN_MAX_BYTES = 400 * 1024;

function hasPictureDimensions(size: PictureDimensions): size is { width: number; height: number } {
  return (size.width ?? 0) > 0 && (size.height ?? 0) > 0;
}

/** Rows with missing dimensions count as unknown in the Check panel and have no findings. */
export function pictureSizeFindings(
  row: StoredPictureSize,
  box: PictureBox,
  set?: readonly PictureDimensions[],
): SizeFinding[] {
  if (!hasPictureDimensions(row)) return [];

  const findings: SizeFinding[] = [];
  const requiredWidth = box.width * (box.scale ?? 1);
  if (row.width < requiredWidth) {
    findings.push({
      code: "smaller_than_box", severity: "warning", fix: "pick_larger",
      message: `This picture is ${row.width} px wide. This box needs at least ${requiredWidth} px.`,
    });
  }
  if (box.firstScreen && row.size_bytes > FIRST_SCREEN_MAX_BYTES) {
    findings.push({
      code: "first_screen_heavy", severity: "warning", fix: "served_resize",
      message: `This picture is ${row.size_bytes} bytes. The first-screen limit is ${FIRST_SCREEN_MAX_BYTES / 1024} KB.`,
    });
  }
  if (box.maxBytes !== undefined && row.size_bytes >= box.maxBytes) {
    const limit = box.maxBytes % 1024 === 0 ? `${box.maxBytes / 1024} KB` : `${box.maxBytes} bytes`;
    findings.push({
      code: "too_heavy", severity: "warning", fix: "served_resize",
      message: `This picture is ${row.size_bytes} bytes. Pictures for this box must be under ${limit}.`,
    });
  }

  const reference = set?.find(hasPictureDimensions);
  if (reference) {
    const ratio = row.width / row.height;
    const referenceRatio = reference.width / reference.height;
    // Fractional SVG dimensions can round past exactly 2% when the two ratios are divided.
    if (Math.abs(ratio / referenceRatio - 1) > 0.02 + 2 * Number.EPSILON) {
      findings.push({
        code: "different_shape", severity: "warning", fix: "served_resize",
        message: `This ${row.width} × ${row.height} px picture differs in shape by more than 2% from the set’s ${reference.width} × ${reference.height} px picture.`,
      });
    }
  }
  return findings;
}

/** Shared multipart binding. An omitted width keeps checks out of the upload JSON. */
export function uploadPictureChecks(form: FormData, row: StoredPictureSize): SizeFinding[] | undefined {
  const width = Number(asFormString(form.get("box_width")));
  if (!Number.isFinite(width) || width <= 0) return undefined;
  const scale = Number(asFormString(form.get("box_scale")));
  const firstScreen = asFormString(form.get("first_screen"));
  return pictureSizeFindings(row, {
    width,
    scale: Number.isFinite(scale) && scale > 0 ? scale : undefined,
    firstScreen: firstScreen === "true" || firstScreen === "1" || firstScreen === "on",
  });
}
