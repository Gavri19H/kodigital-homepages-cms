import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mediaListPage } from "../src/admin/templates/media";
import serve from "../src/media/serve";
import { buildEnv, makeFakeDb, type PlantedRow } from "./helpers/admin-test-kit";
import { miniDocument } from "./helpers/mini-dom";

const MiB = 1024 * 1024;
const bytes = Uint8Array.of(0, 1, 2, 3, 252, 253, 254, 255);
const etag = '"fixture-v1"';
const asset = (type: string) => new Blob([bytes], { type });

function metadata(blob: Blob) {
  return { httpEtag: etag, size: blob.size, httpMetadata: { contentType: blob.type } };
}

function mediaFixture(initial: Record<string, Blob> = {}, rows: PlantedRow[] = []) {
  const files = new Map(Object.entries(initial));
  const bucket = {
    head: vi.fn(async (key: string) => {
      const blob = files.get(key);
      return blob ? metadata(blob) : null;
    }),
    get: vi.fn(async (key: string, options?: {
      range?: { offset: number; length: number };
      onlyIf?: { etagDoesNotMatch?: string };
    }) => {
      const blob = files.get(key);
      if (!blob) return null;
      if (options?.onlyIf?.etagDoesNotMatch === "fixture-v1") return metadata(blob);
      const range = options?.range;
      const body = range ? blob.slice(range.offset, range.offset + range.length) : blob;
      return { ...metadata(blob), range, body: body.stream() };
    }),
    put: vi.fn(async (key: string, body: Blob | ArrayBuffer, options: { httpMetadata: { contentType: string } }) => {
      const blob = new Blob([body], { type: options.httpMetadata.contentType });
      files.set(key, blob);
      return metadata(blob);
    }),
  };
  const { db, calls } = makeFakeDb([{ match: "INSERT INTO media", row: { id: 1 } }, ...rows]);
  const env = { ...buildEnv(db), MEDIA: bucket as unknown as R2Bucket };
  function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    return admin.request("/api/admin/media/upload", { method: "POST", body: form }, env);
  }
  return { bucket, env, calls, upload };
}

// These headers appeared on both the 200 and 304 responses captured before FC-4.
const legacyHeaders = {
  "cache-control": "public, max-age=31536000, immutable",
  etag: '"fixture-v1"',
  "x-content-type-options": "nosniff",
};

describe("media library uploads", () => {
  it.each(["mp4", "webm"])("serves a complete %s upload and its first two bytes from the returned URL", async (ext) => {
    const { upload, bucket, calls, env } = mediaFixture();
    const type = "video/" + ext;
    const filename = "clip." + ext;
    const uploaded = await upload(new File([bytes], filename, { type }));
    expect(uploaded.status).toBe(201);
    const { url } = await uploaded.json() as { url: string };
    const key = url.slice("/media/".length);
    expect(calls.find(call => call.sql.startsWith("INSERT INTO media"))?.binds).toEqual([
      null, filename, key, type, bytes.length, null, null, null, null, "/", null,
    ]);
    const full = await serve.request(url, {}, env);
    expect(full.status).toBe(200);
    expect(Object.fromEntries(full.headers)).toEqual({
      ...legacyHeaders, "accept-ranges": "bytes", "content-type": type, "content-length": "8",
    });
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(bytes);
    expect(bucket.head).not.toHaveBeenCalled();
    expect(bucket.get.mock.calls[0]?.[1]?.range).toBeUndefined();

    const probe = await serve.request(url, { headers: { Range: "bytes=0-1" } }, env);
    expect(probe.status).toBe(206);
    expect(probe.headers.get("Content-Range")).toBe("bytes 0-1/8");
    expect(new Uint8Array(await probe.arrayBuffer())).toEqual(bytes.slice(0, 2));
  });

  it.each([
    ["clip.mp4", "video/mp4", 50],
    ["clip.webm", "video/webm", 50],
    ["image.png", "image/png", 10],
  ] as const)("accepts %s at its size limit and rejects one byte over before storage", async (name, type, limitMB) => {
    const { upload, bucket, calls } = mediaFixture();
    const file = new File([new Uint8Array(limitMB * MiB)], name, { type });
    expect((await upload(file)).status).toBe(201);
    const over = await upload(new File([file, Uint8Array.of(1)], name, { type }));
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual({ error: `File too large. Maximum size is ${limitMB}MB.` });
    expect(bucket.put).toHaveBeenCalledTimes(1);
    expect(calls.filter(call => call.sql.startsWith("INSERT INTO media"))).toHaveLength(1);
  });

  it("rejects other video MIME types before writing to R2 or D1", async () => {
    const { upload, bucket, calls } = mediaFixture();
    expect((await upload(new File([bytes], "clip.mp4", { type: "video/quicktime" }))).status).toBe(400);
    expect(bucket.put).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["video/mp4", 50 * MiB, ""],
    ["video/webm", 50 * MiB, ""],
    ["video/webm", 50 * MiB + 1, "File too large. Maximum size is 50MB."],
    ["image/png", 10 * MiB + 1, "File too large. Maximum size is 10MB."],
    ["video/quicktime", 1, "Invalid file type. Please select a supported image, MP4, or WebM file."],
  ] as const)("applies the upload dialog's type and size limits to %s (%i bytes)", (type, size, error) => {
    const document = miniDocument(mediaListPage([], []));
    const script = document.querySelectorAll("script").find(node => node.textContent.includes("function handleFileSelect("))!;
    Object.assign(document.getElementById("uploadForm")!, { reset() {} });
    runInNewContext(script.textContent + "\nwindow.openUploadModal();", { document, window: {} });
    const input = document.getElementById("fileInput")!;
    expect(input.getAttribute("accept")?.split(",")).toEqual(["image/*", "video/mp4", "video/webm"]);
    Object.assign(input, { files: [{ name: "clip", type, size }] });
    input.fire("change");
    expect(document.getElementById("uploadError")!.textContent).toBe(error);
    expect(document.getElementById("uploadBtn")!.disabled).toBe(error !== "");
  });
});

describe("public media delivery", () => {
  it("matches the before-change status, complete header snapshot, and body for images without Range", async () => {
    const { env, bucket } = mediaFixture({ "asset.png": asset("image/png") });
    const full = await serve.request("/media/asset.png", {}, env);
    expect(full.status).toBe(200);
    expect(Object.fromEntries(full.headers)).toEqual({
      ...legacyHeaders, "content-length": "8", "content-type": "image/png",
    });
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(bytes);

    const cached = await serve.request("/media/asset.png", { headers: { "If-None-Match": etag } }, env);
    expect(cached.status).toBe(304);
    expect(Object.fromEntries(cached.headers)).toEqual(legacyHeaders);
    expect(await cached.text()).toBe("");

    const missing = await serve.request("/media/missing.png", {}, env);
    expect(missing.status).toBe(404);
    expect(Object.fromEntries(missing.headers)).toEqual({ "content-type": "application/json" });
    expect(await missing.text()).toBe('{"error":"Not Found","path":"/media/missing.png"}');
    expect(bucket.head).not.toHaveBeenCalled();
    expect(bucket.get.mock.calls.every(([, options]) => options?.range === undefined)).toBe(true);
  });

  it.each([
    ["bytes=0-1", 0, 1],
    ["bytes=2-4", 2, 4],
    ["bytes=7-", 7, 7],
    ["bytes=-3", 5, 7],
    ["bytes=4-999", 4, 7],
    ["bytes=-99", 0, 7],
  ] as const)("returns 206 for %s with only the requested bytes read from R2", async (range, start, end) => {
    const { env, bucket } = mediaFixture({ "clip.mp4": asset("video/mp4") });
    const response = await serve.request("/media/clip.mp4", { headers: { Range: range } }, env);
    const length = end - start + 1;
    expect(bucket.get.mock.calls).toEqual([["clip.mp4", { range: { offset: start, length } }]]);
    expect(response.status).toBe(206);
    expect(Object.fromEntries(response.headers)).toEqual({
      ...legacyHeaders,
      "accept-ranges": "bytes",
      "content-length": String(length),
      "content-range": `bytes ${start}-${end}/8`,
      "content-type": "video/mp4",
    });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes.slice(start, end + 1));
  });

  it.each([
    "", "items=0-1", "bytes=0-1,3-4", "bytes=one-2", "bytes=-", "bytes=-0", "bytes=4-3", "bytes=8-9",
  ])("returns 416 and the object size for invalid or unsatisfiable Range %j", async (range) => {
    const { env, bucket } = mediaFixture({ "clip.webm": asset("video/webm") });
    const response = await serve.request("/media/clip.webm", { headers: { Range: range } }, env);
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */8");
    expect(await response.text()).toBe("");
    expect(bucket.get).not.toHaveBeenCalled();
  });

  it("distinguishes an empty object from a missing one when a range is requested", async () => {
    const { env, bucket } = mediaFixture({ "empty.mp4": new Blob([]) });
    const request = { headers: { Range: "bytes=0-1" } };
    const empty = await serve.request("/media/empty.mp4", request, env);
    expect(empty.status).toBe(416);
    expect(empty.headers.get("Content-Range")).toBe("bytes */0");
    const missing = await serve.request("/media/missing.mp4", request, env);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Content-Range")).toBeNull();
    expect(bucket.get).not.toHaveBeenCalled();
  });

  it("uses the resolved storage key for a range and preserves ETag revalidation", async () => {
    const { env, bucket } = mediaFixture({ "clip.webm": asset("video/webm") }, [
      { match: "SELECT storage_key FROM media", row: { storage_key: "clip.webm" } },
    ]);
    const response = await serve.request("/media/1", { headers: { Range: "bytes=0-1", "If-None-Match": etag } }, env);
    expect(bucket.head).toHaveBeenCalledWith("clip.webm");
    expect(bucket.get).toHaveBeenCalledWith("clip.webm", {
      range: { offset: 0, length: 2 }, onlyIf: { etagDoesNotMatch: "fixture-v1" },
    });
    expect(response.status).toBe(304);
    expect(Object.fromEntries(response.headers)).toEqual(legacyHeaders);
    expect(await response.text()).toBe("");
  });
});
