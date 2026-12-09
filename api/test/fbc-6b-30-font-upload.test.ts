import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { MediaCrudRow } from "../src/admin/media-crud-handlers";
import admin from "../src/admin/router";
import serve from "../src/media/serve";
import { PUBLIC_FONT_FILES, PUBLIC_FONT_PRELOAD_PATHS } from "../src/public/assets/public-fonts.generated";
import { createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

const woff2 = Buffer.from(PUBLIC_FONT_FILES.get(PUBLIC_FONT_PRELOAD_PATHS[0])!, "base64");
// Complete WOFF containing a square glyph for U+0041 and an empty .notdef.
const woff = Buffer.from(`
d09GRgABAAAAAAJ4AAoAAAAAAvQAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAABPUy8yAAAA9AAAADsAAABOYGJewWNt
YXAAAAEwAAAAJgAAACwADAB0Z2x5ZgAAAVgAAAAYAAAAGBEiNwBoZWFkAAABcAAAAC0AAAA2ywpC2WhoZWEAAAGg
AAAAHwAAACQFFgH3aG10eAAAAcAAAAAIAAAACASwAABsb2NhAAAByAAAAAYAAAAGAAwAAG1heHAAAAHQAAAAFwAA
ACAABAAFbmFtZQAAAegAAAB5AAABCBMWKsNwb3N0AAACZAAAABMAAAAg/58AMnjaY2BgimCcwMDKwMDUxRTBwMDg
DaEZ4xiMGH4xoAJGZE6Ia3AIgwODI4Mjs8J/CwYGZgWGEwBBrQjbAHjaY2BgYGRgBmIGBh4GFgYFIM0ChCC+4///
EPL/ATCfAQBNkwZ9AAAAAQAAAAAB9AH0AAMAADEhESEB9P4MAfR42mNgZGBgAOLPPv3X4/ltvjIwM78AijBsZYAA
GM34hfELkOJgYALxABOlCJMAAAB42mNgZGBgVvhvwcDAFMHAwJDC+IUBKIICmABMBAMSAAJYAAACWAAAAAAAAAAM
AAB42mNgZGBgYGJgYQDRDFASCQAAAQEACgB42mNgYGBj8GNgZmBk4WRgZJBiYICymRj4gDwIm5lBi0EDymYBsoOg
bFYGMYYaKJsNqGISgy9DKkMKQyZDIoMCgxuQrmAoYShlKAKKBgFxOpCdA5QrwqNOgWyVYUBeEUMxUE0+Qx5Q1pBB
j8EAST+qbl1U3QBO8iXyAAAAeNpjYGYAg/9zGIwYsAAAKoMB0QA=
`, "base64");
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwTpsJAAICATNWh+JUAAAAAElFTkSuQmCC",
  "base64",
);

function mediaLibrary() {
  const db = createDb();
  onTestFinished(() => db.close());
  const objects = new Map<string, { body: Blob; metadata: Pick<R2Object, "size" | "httpEtag" | "httpMetadata"> }>();
  const bucket = {
    put: vi.fn(async (key: string, value: Blob | ArrayBuffer, options: { httpMetadata: R2HTTPMetadata }) => {
      const body = new Blob([value]);
      const metadata = { size: body.size, httpEtag: '"fixture"', httpMetadata: options.httpMetadata };
      objects.set(key, { body, metadata });
      return metadata;
    }),
    async head(key: string) {
      return objects.get(key)?.metadata ?? null;
    },
    async get(key: string) {
      const object = objects.get(key);
      return object ? { ...object.metadata, body: object.body.stream() } : null;
    },
  };
  const env = { ...makeEnv(db), MEDIA: bucket as unknown as R2Bucket };
  function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    return admin.request("/api/admin/media/upload", { method: "POST", body: form }, env);
  }
  return { db, bucket, env, upload };
}

describe.skipIf(!hasSqlite)("media library font uploads", () => {
  it.each([
    ["woff2", "Brand.woff2", woff2],
    ["woff", "Brand.WOFF", woff],
  ] as const)("stores one %s and serves its original bytes by storage key and media id", async (format, filename, bytes) => {
    const { db, bucket, env, upload } = mediaLibrary();
    const type = "font/" + format;
    const response = await upload(new File([bytes], filename, { type }));
    expect(response.status).toBe(201);
    const { item, url } = await response.json() as { item: MediaCrudRow; url: string };
    expect(item.id).toBeGreaterThan(0);
    expect(item).toMatchObject({ filename, mime_type: type, size_bytes: bytes.length, width: null, height: null });
    expect(item.storage_key.endsWith("." + format)).toBe(true);
    expect(url).toBe("/media/" + item.storage_key);
    expect(db.prepare("SELECT * FROM media").all()).toEqual([expect.objectContaining(item)]);
    expect(bucket.put).toHaveBeenCalledTimes(1);
    expect(await bucket.head(item.storage_key)).toMatchObject({ size: bytes.length, httpMetadata: { contentType: type } });

    for (const path of [url, "/media/" + item.id]) {
      const served = await serve.request(path, {}, env);
      expect(served.status).toBe(200);
      expect(served.headers.get("Content-Type")).toBe(type);
      expect(served.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(Buffer.from(await served.arrayBuffer())).toEqual(bytes);
    }
  });

  const fontError = "This font file can't be used. Upload a WOFF2 or WOFF file.";
  const typeError = "Invalid file type. Please select a supported image, MP4, or WebM file.";
  const oversized = new Blob([woff2, new Uint8Array(10 * 1024 * 1024 + 1 - woff2.length)]);
  it.each([
    ["PNG bytes in a .woff2 file", "brand.woff2", "font/woff2", png, fontError],
    ["a PNG declared as WOFF2", "brand.png", "font/woff2", png, fontError],
    ["a WOFF2 named brand.png", "brand.png", "font/woff2", woff2, fontError],
    ["WOFF bytes declared as WOFF2", "brand.woff2", "font/woff2", woff, fontError],
    ["WOFF2 bytes declared as WOFF", "brand.woff", "font/woff", woff2, fontError],
    ["a WOFF with the WOFF2 extension", "brand.woff2", "font/woff", woff, fontError],
    ["a truncated signature", "brand.woff", "font/woff", woff.subarray(0, 3), fontError],
    ["a WOFF2 with a generic MIME", "brand.woff2", "application/octet-stream", woff2, typeError],
    ["TrueType", "brand.ttf", "font/ttf", Uint8Array.of(0, 1, 0, 0), typeError],
    ["OpenType", "brand.otf", "font/otf", Buffer.from("OTTO"), typeError],
    ["a font over 10 MiB", "large.woff2", "font/woff2", oversized, "File too large. Maximum size is 10MB."],
  ] as const)("rejects %s before writing to R2 or D1", async (_reason, filename, type, bytes, error) => {
    const { db, bucket, upload } = mediaLibrary();
    const response = await upload(new File([bytes], filename, { type }));
    expect(response.status).toBe(400);
    expect(bucket.put).not.toHaveBeenCalled();
    expect(db.prepare("SELECT id FROM media").all()).toEqual([]);
    expect(await response.json()).toEqual({ error });
  });
});
