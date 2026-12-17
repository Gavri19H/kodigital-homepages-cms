import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// SHA-256 of the raw blobs in 8a97af59. Keep the guard independent of local Git history.
const frozen = {
  "leadgen/auction-core.ts": "b2fd8e33cff072636c1ea8c24d60b6762a9fdc876530fa3a11af64b5c4817a94",
  "public/leadgen/auction/banner.ts": "e5618850a912fa2e6f43a60d552c18b3e4577cd72469ad097f838790bc2a9335",
  // #13 (pending Tal/teammate OK): engine.ts gains the server-only Bot score (7 lines) and explain.ts one optional
  // log field; reverting those lines reproduces 64ffabf1… and ee6224e4….
  "public/leadgen/auction/engine.ts": "07cc0b6714205c51ab74c7d386c3080b1b7681b4315f9ef491f86ab6ecd38bff",
  "public/leadgen/auction/explain.ts": "8516d5a1aef86565a572847acd850cb9fb23abd1988234f6cd66d0692a703ec9",
  "public/leadgen/auction/fetch.ts": "b9e3db5b0c361f5dea1425d16643370423da18cd7847745812a09665f5090c15",
  "public/leadgen/auction/offer-parse.ts": "b766774b17bc97d86cdc2f23c4fa4a415d789412ce42a719e442984aadbdc3a1",
  "public/leadgen/auction/parse.ts": "65dec737f3662c379706ceb67bd32e04d89b96f02023a836da5709fcc0deb448",
};
const src = fileURLToPath(new URL("../src/", import.meta.url));

it("keeps the complete live auction file list from 8a97af59", () => {
  const dir = "public/leadgen/auction";
  const files = readdirSync(join(src, dir), { recursive: true, encoding: "utf8", withFileTypes: false })
    .filter(path => !lstatSync(join(src, dir, path)).isDirectory())
    .map(path => dir + "/" + path.replaceAll("\\", "/"));
  expect(["leadgen/auction-core.ts", ...files].sort()).toEqual(Object.keys(frozen).sort());
});

it.each(Object.entries(frozen))("keeps src/%s byte-identical to 8a97af59", (path, sha256) => {
  const file = join(src, path);
  expect(lstatSync(file).isFile()).toBe(true);
  expect(createHash("sha256").update(readFileSync(file)).digest("hex")).toBe(sha256);
});
