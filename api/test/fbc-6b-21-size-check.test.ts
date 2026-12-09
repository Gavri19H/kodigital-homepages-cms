import { crc32, deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pictureSizeFindings, type MediaCrudRow, type PictureBox, type SizeFinding } from "../src/admin/media-crud-handlers";
import admin from "../src/admin/router";
import { addSite, createDb, hasSqlite, makeEnv, type SqliteDb } from "./helpers/x06-ai-kit";

const box: PictureBox = { width: 640 };
const tile: PictureBox = { width: 240, scale: 2, maxBytes: 300 * 1024 };
const picture = { width: 640, height: 480, size_bytes: 1024 };

describe("pictureSizeFindings", () => {
  it.each([
    [639, box, ["smaller_than_box"]],
    [640, box, []],
    [479, tile, ["smaller_than_box"]],
    [480, tile, []],
  ] as const)("checks %i pixels against %o", (width, target, codes) => {
    expect(pictureSizeFindings({ ...picture, width }, target).map(f => f.code)).toEqual(codes);
  });

  it.each([
    [409_600, { ...box, firstScreen: true }, []],
    [409_601, { ...box, firstScreen: true }, ["first_screen_heavy"]],
    [409_601, box, []],
    [307_199, tile, []],
    [307_200, tile, ["too_heavy"]],
    [307_201, tile, ["too_heavy"]],
  ] as const)("checks %i stored bytes against %o", (size_bytes, target, codes) => {
    expect(pictureSizeFindings({ ...picture, size_bytes }, target).map(f => f.code)).toEqual(codes);
  });

  // The first measured picture is 3:2. The later square must not become the reference.
  const set = [{ width: null, height: 10 }, { width: 300, height: 200 }, { width: 100, height: 100 }];
  it.each([
    [1469, ["different_shape"]], [1470, []], [1500, []], [1530, []], [1531, ["different_shape"]],
  ] as const)("checks %i × 1000 against the two-percent tolerance on the first known ratio", (width, codes) => {
    expect(pictureSizeFindings({ ...picture, width, height: 1000 }, box, set).map(f => f.code)).toEqual(codes);
  });

  it("keeps fractional SVG widths at both shape boundaries", () => {
    const reference = [{ width: 22, height: 10 }];
    for (const width of [21.56, 22.44]) {
      expect(pictureSizeFindings({ ...picture, width, height: 10 }, { width: 20 }, reference)).toEqual([]);
    }
    const outside = pictureSizeFindings({ ...picture, width: 22.440001, height: 10 }, { width: 20 }, reference);
    expect(outside.map(f => f.code)).toEqual(["different_shape"]);
  });

  it("has no shape warning when the set has no measured picture", () => {
    expect(pictureSizeFindings(picture, box, [{ width: 90, height: null }])).toEqual([]);
  });

  it.each([
    { width: null, height: 100 }, { width: 40, height: null }, { width: null, height: null },
  ])("leaves an unknown $width × $height size for the caller to count", dimensions => {
    const row = { ...dimensions, size_bytes: 500_000 };
    expect(pictureSizeFindings(row, { ...tile, firstScreen: true }, set)).toEqual([]);
  });

  it("returns all applicable warnings with one-line measurements and the corresponding fixes", () => {
    const findings = pictureSizeFindings({ width: 40, height: 80, size_bytes: 409_601 }, { ...tile, firstScreen: true }, set);
    expect(findings).toHaveLength(4);
    for (const [code, fix, numbers] of [
      ["smaller_than_box", "pick_larger", ["40", "480"]],
      ["first_screen_heavy", "served_resize", ["409601", "400"]],
      ["too_heavy", "served_resize", ["409601", "300"]],
      ["different_shape", "served_resize", ["40", "80", "300", "200"]],
    ] as const) {
      const finding = findings.find(f => f.code === code);
      expect(finding).toMatchObject({ severity: "warning", fix });
      expect(finding!.message).not.toMatch(/[\r\n]/);
      for (const number of numbers) expect(finding!.message.replaceAll(",", "")).toContain(number);
    }
  });
});

// Valid monochrome PNGs. An ancillary padding chunk gives the large uploads an exact byte size.
function pngChunk(name: string, data: Buffer) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(name, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function png(width: number, height: number, sizeBytes?: number): File {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 1;
  const scanlines = Buffer.alloc((Math.ceil(width / 8) + 1) * height);
  const chunks = [
    Buffer.from("89504e470d0a1a0a", "hex"), pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines)), pngChunk("IEND", Buffer.alloc(0)),
  ];
  if (sizeBytes !== undefined) {
    const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    chunks.splice(2, 0, pngChunk("paDd", Buffer.alloc(sizeBytes - length - 12)));
  }
  return new File([Buffer.concat(chunks)], "picture.png", { type: "image/png" });
}

const media = "/api/admin/media/upload";
const brandLogo = "/api/admin/leadgen/assets/brand-logo";
const samples: {
  name: string; width: number; height: number; sizeBytes?: number;
  fields: Record<string, string>; codes: SizeFinding["code"][];
}[] = [
  { name: "wide", width: 4000, height: 800, fields: { box_width: "640" }, codes: [] },
  { name: "tiny", width: 40, height: 40, fields: { box_width: "640" }, codes: ["smaller_than_box"] },
  { name: "tall", width: 400, height: 3000, fields: { box_width: "240", box_scale: "2" }, codes: ["smaller_than_box"] },
  { name: "9.9 MB", width: 1280, height: 720, sizeBytes: Math.round(9.9 * 1024 * 1024),
    fields: { box_width: "640", first_screen: "1" }, codes: ["first_screen_heavy"] },
];

describe.skipIf(!hasSqlite)("picture checks through the admin router", () => {
  let db: SqliteDb;
  let env: ReturnType<typeof makeEnv>;
  beforeEach(() => {
    db = createDb();
    addSite(db, "pictures", "Pictures", "finance");
    env = makeEnv(db, false);
    vi.spyOn(env.MEDIA, "put");
  });
  afterEach(() => db.close());

  function upload(path: string, file: File, fields: Record<string, string> = {}) {
    const form = new FormData();
    form.set("file", file);
    if (path === brandLogo) form.set("site_id", "pictures");
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return admin.request(path, { method: "POST", body: form }, env);
  }

  function storedUpload(): MediaCrudRow {
    // Keep the original JSON field order, substituting only values minted by the real upload.
    const rows = db.prepare(
      "SELECT id, site_id, filename, storage_key, mime_type, size_bytes, width, height, " +
      "alt_text, caption, folder, uploaded_by, created_at, updated_at FROM media",
    ).all();
    expect(rows).toHaveLength(1);
    expect(env.MEDIA.put).toHaveBeenCalledTimes(1);
    return rows[0] as MediaCrudRow;
  }

  it.each(samples)("checks the $name upload and stores one original", async ({ width, height, sizeBytes, fields, codes }) => {
    const file = png(width, height, sizeBytes);
    const reply = await upload(media, file, fields);
    expect(reply.status).toBe(201);
    expect(storedUpload()).toMatchObject({ width, height, size_bytes: sizeBytes ?? file.size });
    const body = await reply.json() as { checks?: SizeFinding[] };
    expect(body.checks?.map(f => f.code)).toEqual(codes);
  });

  it.each(samples)("preserves the exact no-box JSON for the $name upload", async ({ width, height, sizeBytes }) => {
    const reply = await upload(media, png(width, height, sizeBytes));
    expect(reply.status).toBe(201);
    const item = storedUpload();
    expect(await reply.text()).toBe(JSON.stringify({ item, url: "/media/" + item.storage_key }));
  });

  it.each([true, false])("keeps the 10.5 MB refusal and writes nothing (box supplied: %s)", async withBox => {
    const reply = await upload(media, png(1280, 720, 10.5 * 1024 * 1024), withBox ? { box_width: "640" } : {});
    expect(reply.status).toBe(400);
    expect(await reply.text()).toBe('{"error":"File too large. Maximum size is 10MB."}');
    expect(env.MEDIA.put).not.toHaveBeenCalled();
    expect(db.prepare("SELECT id FROM media").all()).toEqual([]);
  });

  it("returns the brand logo's scaled-width and first-screen warnings from its stored row", async () => {
    const reply = await upload(brandLogo, png(400, 3000, 409_601), { box_width: "240", box_scale: "2", first_screen: "true" });
    expect(reply.status).toBe(200);
    const row = storedUpload();
    expect(row).toMatchObject({ site_id: "pictures", width: 400, height: 3000, size_bytes: 409_601 });
    const body = await reply.json() as { checks?: SizeFinding[] };
    expect(body.checks?.map(f => f.code).sort()).toEqual(["first_screen_heavy", "smaller_than_box"]);
    expect(body.checks).toEqual(pictureSizeFindings(row, { width: 240, scale: 2, firstScreen: true }));
  });

  it.each([{}, { box_scale: "2", first_screen: "true" }] as Record<string, string>[])(
    "preserves the exact brand-logo JSON without box_width (%o)", async fields => {
      const reply = await upload(brandLogo, png(40, 40), fields);
      expect(reply.status).toBe(200);
      const row = storedUpload();
      expect(await reply.text()).toBe(JSON.stringify({
        ok: true, media_id: row.id, storage_key: row.storage_key, url: "/media/" + row.storage_key,
        mime_type: row.mime_type, size_bytes: row.size_bytes, sanitized: false,
      }));
    },
  );

  it.each([[media, 201], [brandLogo, 200]] as const)("checks the stored sanitized SVG size on %s", async (path, status) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><!--' + " ".repeat(409_600) + '--></svg>';
    const file = new File([svg], "logo.svg", { type: "image/svg+xml" });
    const reply = await upload(path, file, { box_width: "640", first_screen: "true" });
    expect(reply.status).toBe(status);
    expect(file.size).toBeGreaterThan(409_600);
    const row = storedUpload();
    expect(row).toMatchObject({ width: 640, height: 480 });
    expect(row.size_bytes).toBeLessThan(409_600);
    expect(await reply.json()).toHaveProperty("checks", []);
  });
});
