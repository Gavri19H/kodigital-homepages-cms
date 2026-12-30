import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { assertDynamicBudgets, buildDynamicPacks, buildRuntimeBundle, readCommittedBundleSource } from "../scripts/build-leadgen-runtime";
import {
  LG_DYN_ENGINE_BYTES,
  LG_DYN_ENGINE_FILE,
  LG_DYN_ENGINE_JS,
  LG_DYN_ENGINE_MAX_BYTES,
} from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LEADGEN_RUNTIME_JS, LEADGEN_RUNTIME_JS_BYTES } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

function hash8(js: string): string {
  return createHash("sha256").update(js).digest("hex").slice(0, 8);
}

function expectPack(name: string, pack: (typeof LG_DYN_PACKS)[string]): void {
  expect(pack.bytes, name).toBe(Buffer.byteLength(pack.js));
  expect(pack.bytes, name).toBe(pack.js.length);
  expect(pack.bytes, name).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
  expect(pack.file, name).toBe(`${name}.${hash8(pack.js)}.js`);
}

describe("dynfunnel runtime build", () => {
  it("rebuilds the plain engine byte-for-byte and keeps the hooks in the dynamic engine", async () => {
    expect((await buildRuntimeBundle()).moduleSource).toBe(readCommittedBundleSource());
    expect(LEADGEN_RUNTIME_JS_BYTES).toBe(57213); // T455: 57068 -> 57213, the repairs' last form (57145, 57136 and 57261 in between)
    expect(LEADGEN_RUNTIME_JS).not.toContain("__LG_DYN__");
    expect(LG_DYN_ENGINE_JS).toContain("window.__LG_DYN__");
    expect(LG_DYN_ENGINE_JS).toContain('"beforeNext"');
  });

  it("stops the plain build at a planted second closing mark or an opening mark inside a block", async () => {
    await expect(buildRuntimeBundle()).resolves.toHaveProperty("moduleSource", readCommittedBundleSource());
    const root = mkdtempSync(join(tmpdir(), "leadgen-marks-"));
    try {
      const dir = join(root, "src/public/leadgen/runtime");
      mkdirSync(dir, { recursive: true });
      const entry = join(dir, "marks.ts");
      const build = (...lines: string[]) => {
        writeFileSync(entry, lines.join("\n") + "\n");
        return buildRuntimeBundle(entry);
      };
      const open = "/*LG_DYN*/";
      const close = "/*END_LG_DYN*/";
      const { js } = await build('send("first");', `${open} send("dynamic");`, close, 'send("quote_complete");');
      expect(js).toContain("quote_complete");
      expect(js).not.toContain("dynamic");
      // The second closing mark would take quote_complete out with the block.
      await expect(build(`${open} send("dynamic");`, `${close} send("quote_complete");`, close))
        .rejects.toThrow(/marks\.ts:2:0: ERROR: .*LG_DYN mark left in the plain engine/);
      await expect(build(`${open} send("dynamic"); ${close}`, 'send("quote_complete");', close))
        .rejects.toThrow(/marks\.ts:3:0: ERROR: .*LG_DYN mark left in the plain engine/);
      await expect(build(`${open} send("dynamic");`, 'send("quote_complete");', `${open} send("again"); ${close}`))
        .rejects.toThrow(/marks\.ts:3:0: ERROR: .*LG_DYN mark left in the plain engine/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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
    expect(LG_DYN_ENGINE_MAX_BYTES).toBe(65536); // contract speed rule: limit is the measured speed gate (integrator f278b4e4)
    expect(LG_DYN_ENGINE_BYTES).toBe(Buffer.byteLength(LG_DYN_ENGINE_JS));
    expect(LG_DYN_ENGINE_BYTES).toBe(LG_DYN_ENGINE_JS.length);
    expect(LG_DYN_ENGINE_BYTES).toBeLessThanOrEqual(LG_DYN_ENGINE_MAX_BYTES);
  });

  it("calls every ruleValue hook and keeps the first defined result", () => {
    const runtime: LgDynRuntime = runInNewContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", { window: {} });
    const later = vi.fn(() => 1);
    runtime.register("skip", { ruleValue: () => undefined });
    runtime.register("first", { ruleValue: () => null });
    runtime.register("later", { ruleValue: later });

    expect(runtime.c("ruleValue", "dyn:unit")).toBeNull();
    expect(later).toHaveBeenCalledExactlyOnceWith("dyn:unit");
  });

  it("names the dynamic engine after the SHA-256 of its served bytes", () => {
    expect(LG_DYN_ENGINE_FILE).toMatch(/^engine\.[0-9a-f]{8}\.js$/);
    expect(LG_DYN_ENGINE_FILE).toBe(`engine.${hash8(LG_DYN_ENGINE_JS)}.js`);
  });

  it("checks each generated pack's size, byte budget and filename", () => {
    expect(LG_DYN_PACK_MAX_BYTES).toBe(49152); // contract speed rule: limit is the measured speed gate (integrator f278b4e4)
    for (const [name, pack] of Object.entries(LG_DYN_PACKS)) expectPack(name, pack);
  });

  it("builds the dynamic branch of matching entries in sorted pack-name order", async () => {
    const root = mkdtempSync(join(tmpdir(), "leadgen-packs-"));
    try {
      expect(await buildDynamicPacks(root)).toEqual({});
      for (const [lane, file, name] of [
        ["l2", "pack.ts", "l2"],
        ["l1", "pack-extra.ts", "l1-extra"],
        ["l1-base", "pack-9-tools.ts", "l1-base-9-tools"],
        ["l1", "pack.ts", "l1"],
      ] as const) {
        const dir = join(root, lane, "client");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, file),
          `if (__LG_DYN__) window.__LG_DYN__.register("${name}", {}); else throw new Error("plain branch");`);
      }
      for (const suffix of ["", "Upper", "a_b", "a".repeat(25)]) {
        writeFileSync(join(root, "l1", "client", `pack-${suffix}.ts`), "");
      }
      const packs = await buildDynamicPacks(root);
      expect(Object.keys(packs)).toEqual(["l1", "l1-base-9-tools", "l1-extra", "l2"]);
      for (const [name, pack] of Object.entries(packs)) {
        expect(pack.js).toContain(`window.__LG_DYN__.register("${name}"`);
        expect(pack.js).not.toContain("plain branch");
        expectPack(name, pack);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks the default and extra packs against independent 12 KiB budgets", async () => {
    const root = mkdtempSync(join(tmpdir(), "leadgen-packs-"));
    try {
      const client = join(root, "l3", "client");
      mkdirSync(client, { recursive: true });
      const entries = [["pack.ts", "l3"], ["pack-extra.ts", "l3-extra"]] as const;
      const writePack = (file: string, payloadBytes: number) =>
        writeFileSync(join(client, file), `window["${file}"] = "${"x".repeat(payloadBytes)}";`);
      const halfBudget = LG_DYN_PACK_MAX_BYTES / 2;
      for (const [file] of entries) writePack(file, halfBudget);

      const packs = await buildDynamicPacks(root);
      expect(Object.keys(packs)).toEqual(["l3", "l3-extra"]);
      expect(packs.l3!.bytes + packs["l3-extra"]!.bytes).toBeGreaterThan(LG_DYN_PACK_MAX_BYTES);
      const engine = { file: LG_DYN_ENGINE_FILE, js: LG_DYN_ENGINE_JS, bytes: LG_DYN_ENGINE_BYTES };
      assertDynamicBudgets(engine, packs);

      for (const [file, name] of entries) {
        expectPack(name, packs[name]!);
        expect(packs[name]!.js).toContain(file);
        writePack(file, LG_DYN_PACK_MAX_BYTES);
        const oversized = await buildDynamicPacks(root);
        expect(() => assertDynamicBudgets(engine, oversized)).toThrow(oversized[name]!.file);
        writePack(file, halfBudget);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects two entries with the same pack name", async () => {
    const root = mkdtempSync(join(tmpdir(), "leadgen-packs-"));
    try {
      for (const [lane, file] of [["l3", "pack-extra.ts"], ["l3-extra", "pack.ts"]] as const) {
        const client = join(root, lane, "client");
        mkdirSync(client, { recursive: true });
        writeFileSync(join(client, file), "");
      }
      await expect(buildDynamicPacks(root)).rejects.toThrow('Duplicate dynamic pack "l3-extra"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
