// Writes test/fixtures/dyn-look-own-places.json from the result files of a run of the own-save proof (asold-own-*.json): which places don't draw
// a setting the page draws. Settings the run didn't press keep their line. The rule is test/helpers/p05-own/places.ts.
//   npx tsx scripts/dyn-look/own-places.ts <result file> …
import { readFileSync, writeFileSync } from "node:fs";
import { KNOWN_FILE, knownPlaces } from "../../test/helpers/p05-own/places";

const known = knownPlaces(), before = Object.keys(known).length, seen = new Map<string, Set<string>>();
for (const file of process.argv.slice(2)) for (const r of JSON.parse(readFileSync(file, "utf8")) as { control: string; unseen?: string[] }[]) {
  const places = seen.get(r.control) ?? seen.set(r.control, new Set()).get(r.control)!;
  for (const u of r.unseen ?? []) places.add(u.split(":")[0]!);
}
for (const [control, places] of seen) if (places.size) known[control] = [...places].sort(); else delete known[control];
writeFileSync(KNOWN_FILE, JSON.stringify(Object.fromEntries(Object.entries(known).sort(([a], [b]) => a < b ? -1 : 1)), null, 1) + "\n");
console.log(`pressed ${seen.size}, not drawn everywhere ${[...seen.values()].filter(p => p.size).length}, on the list ${before} before, ${Object.keys(known).length} now`);
