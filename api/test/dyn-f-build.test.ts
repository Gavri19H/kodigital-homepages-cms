import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { buildDynamicPacks, buildRuntimeBundle, readCommittedBundleSource } from "../scripts/build-leadgen-runtime";
import {
  LG_DYN_ENGINE_BYTES,
  LG_DYN_ENGINE_FILE,
  LG_DYN_ENGINE_JS,
  LG_DYN_ENGINE_MAX_BYTES,
} from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LEADGEN_RUNTIME_JS, LEADGEN_RUNTIME_JS_BYTES } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

function hash8(js: string): string {
  return createHash("sha256").update(js).digest("hex").slice(0, 8);
}

function expectPack(lane: string, pack: (typeof LG_DYN_PACKS)[string]): void {
  expect(pack.bytes, lane).toBe(Buffer.byteLength(pack.js));
  expect(pack.bytes, lane).toBe(pack.js.length);
  expect(pack.bytes, lane).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
  expect(pack.file, lane).toBe(`${lane}.${hash8(pack.js)}.js`);
}

describe("dynfunnel runtime build", () => {
  it("rebuilds the 57,320-byte plain engine byte-for-byte and keeps the hooks in the dynamic engine", async () => {
    expect((await buildRuntimeBundle()).moduleSource).toBe(readCommittedBundleSource());
    expect(LEADGEN_RUNTIME_JS_BYTES).toBe(57320);
    expect(LEADGEN_RUNTIME_JS).not.toContain("__LG_DYN__");
    expect(LG_DYN_ENGINE_JS).toContain("window.__LG_DYN__");
    expect(LG_DYN_ENGINE_JS).toContain('"beforeNext"');
  });

  it.each([
    { state: "loading", dynamicWaits: true, plainWaits: true },
    { state: "interactive", dynamicWaits: true, plainWaits: false },
    { state: "complete", dynamicWaits: false, plainWaits: false },
  ])("checks DOMContentLoaded boot timing for both bundles when the document is $state", ({ state, dynamicWaits, plainWaits }) => {
    for (const [bundle, waits] of [[LG_DYN_ENGINE_JS, dynamicWaits], [LEADGEN_RUNTIME_JS, plainWaits]] as const) {
      const document = miniDocument("");
      document.readyState = state;
      const rootLookup = vi.spyOn(document, "getElementById");
      runInNewContext(bundle, { window: {}, document, HTMLElement: MiniNode });
      expect(rootLookup).toHaveBeenCalledTimes(waits ? 0 : 1);
      if (state !== "complete") {
        document.readyState = "interactive";
        document.root.fire("DOMContentLoaded");
      }
      expect(rootLookup).toHaveBeenCalledExactlyOnceWith("lg-funnel-root");
    }
  });

  it("keeps the dynamic engine within its byte budget", () => {
    expect(LG_DYN_ENGINE_MAX_BYTES).toBe(57320 + 2048);
    expect(LG_DYN_ENGINE_BYTES).toBe(Buffer.byteLength(LG_DYN_ENGINE_JS));
    expect(LG_DYN_ENGINE_BYTES).toBe(LG_DYN_ENGINE_JS.length);
    expect(LG_DYN_ENGINE_BYTES).toBeLessThanOrEqual(LG_DYN_ENGINE_MAX_BYTES);
  });

  it("names the dynamic engine after the SHA-256 of its served bytes", () => {
    expect(LG_DYN_ENGINE_FILE).toMatch(/^engine\.[0-9a-f]{8}\.js$/);
    expect(LG_DYN_ENGINE_FILE).toBe(`engine.${hash8(LG_DYN_ENGINE_JS)}.js`);
  });

  it("checks each generated pack's size, byte budget and filename", () => {
    expect(LG_DYN_PACK_MAX_BYTES).toBe(12288);
    for (const [lane, pack] of Object.entries(LG_DYN_PACKS)) expectPack(lane, pack);
  });

  it("builds the dynamic branch of each pack in sorted lane order", async () => {
    const root = mkdtempSync(join(tmpdir(), "leadgen-packs-"));
    try {
      expect(await buildDynamicPacks(root)).toEqual({});
      for (const lane of ["l2", "l1"]) {
        const dir = join(root, lane, "client");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "pack.ts"),
          `if (__LG_DYN__) window.__LG_DYN__.register("${lane}", {}); else throw new Error("plain branch");`);
      }
      const packs = await buildDynamicPacks(root);
      expect(Object.keys(packs)).toEqual(["l1", "l2"]);
      for (const [lane, pack] of Object.entries(packs)) {
        expect(pack.js).toContain(`window.__LG_DYN__.register("${lane}"`);
        expect(pack.js).not.toContain("plain branch");
        expectPack(lane, pack);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
