import { readFileSync } from "node:fs";
import vitest from "vitest/package.json" with { type: "json" };

// Vitest 4's BlobReporter writes a flatted table. Strings *inside* table
// objects and arrays are indices. Resolve each slot once, including cycles.
export function readBlob(path) {
  const table = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(table) || !Array.isArray(table[0])) throw Error("invalid blob");
  for (const item of table) {
    if (typeof item === "string") continue;
    for (const key of Object.keys(item)) {
      const ref = item[key];
      if (typeof ref !== "string") continue;
      if (!/^\d+$/.test(ref) || !Object.hasOwn(table, ref)) throw Error("invalid blob reference");
      item[key] = table[ref];
    }
  }
  const [version, files, errors] = table[0];
  if (version !== vitest.version || !Array.isArray(files) || !files.length || !Array.isArray(errors)) {
    throw Error("incompatible or empty blob");
  }
  return { files, errors };
}
