import { describe, expect, it, onTestFinished, vi } from "vitest";
import { cropRequest, type MediaCrudRow } from "../src/admin/media-crud-handlers";
import admin from "../src/admin/router";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

const square = { width: 300, height: 300 };
// Complete 400 × 3000 monochrome PNG, including its compressed scanlines.
const tallPng = Buffer.from(`
iVBORw0KGgoAAAANSUhEUgAAAZAAAAu4AQAAAADnS9N0AAAAqklEQVR42u3BAQ0AAADCoPdP7ewB
FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3VcYAAQOJ9AEAAAAASUVORK5CYII=
`, "base64");

describe("cropRequest", () => {
  it.skipIf(!hasSqlite)("uses the dimensions from one upload for all four crops without another write", async () => {
    const db = createDb();
    onTestFinished(() => db.close());
    const env = makeEnv(db);
    const put = vi.spyOn(env.MEDIA, "put");
    const form = new FormData();
    form.set("file", new File([tallPng], "portrait.png", { type: "image/png" }));
    const upload = await admin.request("/api/admin/media/upload", { method: "POST", body: form }, env);
    expect(upload.status).toBe(201);
    expect(put).toHaveBeenCalledTimes(1);
    const [key] = put.mock.calls[0]!;
    const body = await upload.json() as { item: MediaCrudRow; url: string };
    expect(body).toEqual({
      item: {
        id: expect.any(Number), site_id: null, filename: "portrait.png", storage_key: key,
        mime_type: "image/png", size_bytes: tallPng.byteLength, width: 400, height: 3000,
        alt_text: null, caption: null, folder: "/", uploaded_by: null,
        created_at: expect.any(Number), updated_at: null,
      },
      url: `/media/${key}`,
    });

    const changes = db.prepare("SELECT total_changes() AS writes");
    const afterUpload = changes.get();
    for (const [crop, gravity] of [
      ["face", ",gravity=face"],
      ["centre", ""],
      ["top", ",gravity=top"],
      [{ x: 0.5, y: 0.3 }, ",gravity=(x=0.5,y=0.3)"],
    ] as const) {
      const options = `fit=cover${gravity},format=auto,quality=75`;
      const single = `/cdn-cgi/image/width=300,height=300,${options}${body.url}`;
      const double = `/cdn-cgi/image/width=600,height=600,${options}${body.url}`;
      expect(cropRequest(body.item, square, crop)).toEqual({
        src: single, srcset: `${single} 1x, ${double} 2x`, fits: true,
      });
    }
    expect(put).toHaveBeenCalledTimes(1);
    expect(changes.get()).toEqual(afterUpload);
    const get = await admin.request(`/api/admin/media/${body.item.id}`, {}, env);
    expect(get.status).toBe(200);
    // contract media-used-in-count, L6b-09
    expect(await get.json()).toEqual({ item: body.item, used_in: 0 });
  });

  it.each([
    { width: 40, height: 40, box: square, cropSize: "width=40,height=40" },
    { width: 900, height: 40, box: { width: 300, height: 200 }, cropSize: "width=60,height=40" },
    { width: 40, height: 900, box: { width: 300, height: 150 }, cropSize: "width=40,height=20" },
  ])("keeps an undersized $width × $height source within both stored dimensions", ({ width, height, box, cropSize }) => {
    const src = `/cdn-cgi/image/${cropSize},fit=cover,gravity=top,format=auto,quality=75/media/small.png`;
    expect(cropRequest({ storage_key: "small.png", width, height }, box, "top"))
      .toEqual({ src, srcset: `${src} 1x`, fits: false });
  });

  it.each([
    { width: null, height: 800 },
    { width: 800, height: null },
    { width: null, height: null },
  ])("uses scale-down for legacy dimensions $width × $height", (size) => {
    const row = { storage_key: "old/portrait photo.png", ...size };
    const single = "/cdn-cgi/image/width=300,fit=scale-down,format=auto,quality=75/media/old/portrait%20photo.png";
    const double = "/cdn-cgi/image/width=600,fit=scale-down,format=auto,quality=75/media/old/portrait%20photo.png";
    expect(cropRequest(row, square, "face")).toEqual({
      src: single, srcset: `${single} 1x, ${double} 2x`, fits: false,
    });
  });

  it("uses the original media URL when transforms are off", () => {
    const row = { storage_key: "portrait.png", width: 400, height: 3000 };
    expect(withPlainMediaUrls(() => cropRequest(row, square, "face")))
      .toEqual({ src: "/media/portrait.png", srcset: "", fits: true });
  });
});
