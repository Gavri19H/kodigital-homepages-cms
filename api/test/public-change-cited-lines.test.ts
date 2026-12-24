// The public change manifest cites code as file:line. edge-route-sweep only asks that such a line exists, so code added
// above it moves the citation onto something else unseen. Here each cited line must still hold the text it was cited for.
// Moved: correct the number in the manifest. Changed or new: check it still proves the reason, then put its text here.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import texts from "./fixtures/public-change-cited-lines.json";
import manifest from "./fixtures/public-change-manifest.json";

type Entry = { effect?: string; reason?: string };
const cited = (entry: Entry) => [...(entry.reason ?? "").matchAll(/\b((?:src|test)\/[\w./-]+):([1-9]\d*)/g)].map(([, file, line]) => ({ file: file!, line: Number(line) }));
const lines = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8").split("\n").map(line => line.trim());

function faults(list: Record<string, Entry>, kept: Record<string, string[]>, read = lines): string[] {
  const found: string[] = [];
  for (const [route, entry] of Object.entries(list)) {
    const at = cited(entry), want = kept[route] ?? [];
    if (at.length !== want.length) { found.push(`${route}: cites ${at.length} lines, ${want.length} are kept here`); continue; }
    at.forEach(({ file, line }, i) => {
      const source = read(file);
      if (source[line - 1] === want[i]) return;
      const now = source.flatMap((text, n) => text === want[i] ? [n + 1] : []);
      found.push(`${route}: ${file}:${line} ` + (now.length ? `moved to ${now.join(" or ")}` : `was ${JSON.stringify(want[i])}, is ${JSON.stringify(source[line - 1] ?? null)}`));
    });
  }
  for (const route of Object.keys(kept)) if (!(route in list)) found.push(`${route}: kept here, not in the manifest`);
  return found;
}

it("every line the public change manifest cites still holds its text", () => {
  expect(Object.values(manifest as Record<string, Entry>).flatMap(cited).length).toBeGreaterThan(100);
  expect(faults(manifest, texts)).toEqual([]);
});

it("says what is wrong: moved, changed, not kept, gone", () => {
  const list = { "GET /a": { reason: "Reads (src/a.ts:2)." } }, read = (source: string[]) => () => source;
  expect(faults(list, { "GET /a": ["two"] }, read(["one", "two"]))).toEqual([]);
  expect(faults(list, { "GET /a": ["two"] }, read(["one", "new", "two"]))).toEqual(["GET /a: src/a.ts:2 moved to 3"]);
  expect(faults(list, { "GET /a": ["two"] }, read(["one", "2"]))).toEqual(['GET /a: src/a.ts:2 was "two", is "2"']);
  expect(faults(list, {}, read(["one", "two"]))).toEqual(["GET /a: cites 1 lines, 0 are kept here"]);
  expect(faults({}, { "GET /a": ["two"] })).toEqual(["GET /a: kept here, not in the manifest"]);
});
