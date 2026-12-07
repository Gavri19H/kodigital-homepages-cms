import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

// The same v4 shape the intent route accepts (server/intent.ts UUID_V4).
const UUID_V4 = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/iu;

interface Exports {
  newAttemptId(): string;
  CheckoutError: new (code: string, message: string, status?: number, reason?: string, orderId?: string) =>
    Error & { code: string; status?: number; reason?: string; orderId?: string };
}

// Build the browser module as the pack does and run it with the page's own crypto object.
const bundle = buildSync({
  stdin: {
    resolveDir: fileURLToPath(new URL("../src/public/leadgen/dynamic/l10/client/", import.meta.url)),
    contents: `import { CheckoutError, newAttemptId } from "./common"; globalThis.__exports = { CheckoutError, newAttemptId };`,
    loader: "ts",
  },
  bundle: true, format: "iife", target: "es2019", write: false,
}).outputFiles[0]!.text;

function load(crypto: object): Exports {
  const sandbox = createContext({ window: { __LG_DYN__: {} }, crypto });
  runInContext(bundle, sandbox);
  return (sandbox as { __exports: Exports }).__exports;
}

describe("L10 attempt ids", () => {
  it("builds a valid v4 id from getRandomValues on an HTTP page without randomUUID", () => {
    // Insecure contexts expose getRandomValues but not randomUUID.
    const getRandomValues = vi.fn((array: Uint8Array) => webcrypto.getRandomValues(array));
    const { newAttemptId } = load({ getRandomValues });
    const ids = Array.from({ length: 200 }, () => newAttemptId());
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getRandomValues).toHaveBeenCalled();
  });

  it("uses randomUUID where the page provides it", () => {
    const randomUUID = vi.fn(() => "0b6c2f4e-8d1a-4c3b-9e7f-112233445566");
    const getRandomValues = vi.fn();
    const { newAttemptId } = load({ randomUUID, getRandomValues });
    expect(newAttemptId()).toBe("0b6c2f4e-8d1a-4c3b-9e7f-112233445566");
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it("keeps every CheckoutError field", () => {
    const { CheckoutError } = load({ getRandomValues: vi.fn() });
    const error = new CheckoutError("PRICE_LIST_NOT_ALLOWED", "Try again.", 403, "declined", "order-1");
    expect(error.message).toBe("Try again.");
    expect({ code: error.code, status: error.status, reason: error.reason, orderId: error.orderId })
      .toEqual({ code: "PRICE_LIST_NOT_ALLOWED", status: 403, reason: "declined", orderId: "order-1" });
  });
});
