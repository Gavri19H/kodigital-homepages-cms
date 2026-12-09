// INT-F3: shells published by the previous release reference that build's
// content-hashed dynamic engine/pack URLs. The new build must keep serving
// them byte-identical with the same immutable headers, leave current hashes
// unchanged, and still 404 (no-store) an unknown hash.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { buildDynLegacy } from "../scripts/build-dyn-legacy";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_LEGACY_FILES } from "../src/public/leadgen/dynamic/client/dyn-legacy.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";

const { db } = makeFakeDb([{
  match: "FROM domains d INNER JOIN sites",
  row: { site_id: "site-a", hostname: "thecontentandcareer.com", vertical_slug: "jobs", status: "active",
    content_version: 1, settings_version: 1 },
}]);
const env = buildEnv(db);
const IMMUTABLE = "public, max-age=31536000, immutable";

function get(file: string): Promise<Response> {
  return Promise.resolve(leadgenPublicRouter.request(`https://thecontentandcareer.com/lg/runtime/dyn/${file}`, {}, env));
}
const sha8 = (js: string) => createHash("sha256").update(js).digest("hex").slice(0, 8);

describe("/lg/runtime/dyn previous-release fallback", () => {
  it("serves the production pages' engine and packs byte-equal with immutable headers", async () => {
    // Referenced by the live thecontentandcareer.com /lg/walk + /lg/walkfit shells (release 75683aaf).
    for (const file of ["engine.c2b76f76.js", "l1-calc.d295fac2.js", "l1.e76848a3.js"]) {
      expect(Object.hasOwn(LG_DYN_LEGACY_FILES, file)).toBe(true);
    }
    const files = Object.keys(LG_DYN_LEGACY_FILES);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const res = await get(file);
      expect(res.status, file).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe(IMMUTABLE);
      expect(res.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      const body = await res.text();
      expect(body).toBe(LG_DYN_LEGACY_FILES[file]);
      // The URL's hash is the production content hash: the bytes are the published ones.
      expect(sha8(body)).toBe(file.split(".").at(-2));
    }
  });

  it("leaves the current engine and every current pack unchanged", async () => {
    const current = [[LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const,
      ...Object.values(LG_DYN_PACKS).map(pack => [pack.file, pack.js] as const)];
    for (const [file, js] of current) {
      const res = await get(file);
      expect(res.status, file).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe(IMMUTABLE);
      expect(await res.text()).toBe(js);
    }
  });

  it("404s an unknown hash and object-prototype names with no-store", async () => {
    for (const file of ["engine.deadbeef.js", "l1.00000000.js", "constructor", "__proto__", "toString"]) {
      const res = await get(file);
      expect(res.status, file).toBe(404);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });
});

describe("build-dyn-legacy", () => {
  function release(engine: string, packs: Record<string, string>, legacy?: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "dyn-legacy-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const client = join(dir, "src/public/leadgen/dynamic/client");
    mkdirSync(client, { recursive: true });
    writeFileSync(join(client, "dyn-engine.generated.ts"),
      `export const LG_DYN_ENGINE_JS = ${JSON.stringify(engine)};\nexport const LG_DYN_ENGINE_FILE = ${JSON.stringify(`engine.${sha8(engine)}.js`)};\n`);
    const manifest = Object.fromEntries(Object.entries(packs).map(([name, js]) => [name, { file: `${name}.${sha8(js)}.js`, js }]));
    writeFileSync(join(dir, "src/public/leadgen/dynamic/packs.generated.ts"), `export const LG_DYN_PACKS = ${JSON.stringify(manifest)};\n`);
    if (legacy) writeFileSync(join(client, "dyn-legacy.generated.ts"), `export const LG_DYN_LEGACY_FILES = ${JSON.stringify(legacy)};\n`);
    return dir;
  }

  it("copies the engine and packs by hashed name and carries the older legacy set forward", async () => {
    const older = "older();";
    const { files } = await buildDynLegacy(release("e();", { l1: "p();" }, { [`l1.${sha8(older)}.js`]: older }));
    expect(files).toEqual({ [`engine.${sha8("e();")}.js`]: "e();", [`l1.${sha8(older)}.js`]: older, [`l1.${sha8("p();")}.js`]: "p();" });
  });

  it("refuses an entry whose bytes do not match its hash", async () => {
    await expect(buildDynLegacy(release("e();", {}, { "l1.00000000.js": "tampered();" }))).rejects.toThrow(/hashes to/);
  });
});
