// Renews script-names.ts, today's file names of the visitor's scripts, from the built scripts, and prints old -> new.
// From api/, after npm run build:leadgen-runtime:  node test/helpers/renew-script-names.mjs [another api folder]
// Nothing changed: it says so and writes nothing. Anything not found exactly once: it stops with an error and writes nothing.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const api = process.argv[2] ?? join(import.meta.dirname, "../..");
const place = join(api, "test/helpers/script-names.ts");
const dynamic = join(api, "src/public/leadgen/dynamic");
const stop = (why) => { console.error("STOPPED, nothing written: " + why); process.exit(1); };
const one = (text, pattern, what) => {
  const found = [...text.matchAll(pattern)];
  if (found.length !== 1) stop(`${what} found ${found.length} times instead of once`);
  return found[0][1];
};

const built = new Map();
// The build names a script after the first eight digits of its sha256 (scripts/build-leadgen-runtime.ts).
function add(script, name, literal) {
  const digest = createHash("sha256").update(JSON.parse(literal)).digest("hex").slice(0, 8);
  if (name !== `${script}.${digest}.js`) stop(`the built ${script} is named ${name}, its content says ${digest}: build again`);
  if (built.has(script)) stop(`${script} is built twice`);
  built.set(script, name);
}
const engine = readFileSync(join(dynamic, "client/dyn-engine.generated.ts"), "utf8");
add("engine", one(engine, /^export const LG_DYN_ENGINE_FILE = "([^"]+)";$/gm, "the engine's name"),
  one(engine, /^export const LG_DYN_ENGINE_JS = (".*");$/gm, "the engine's script"));
const packs = readFileSync(join(dynamic, "packs.generated.ts"), "utf8");
const entries = [...packs.matchAll(/^  "([^"]+)": \{\n    "file": "([^"]+)",\n    "js": (".*"),\n/gm)];
const files = packs.match(/^    "file": /gm)?.length ?? 0;
if (!entries.length || entries.length !== files) stop(`${entries.length} of ${files} packs could be read`);
for (const [, script, name, literal] of entries) add(script, name, literal);

const before = readFileSync(place, "utf8");
const held = [...before.matchAll(/^  "([^"]+)": "[^"]*",$/gm)].map(([, script]) => script);
for (const script of held) if (!built.has(script)) stop(`${script} stands in script-names.ts but is not built any more: take it out by hand`);
let after = before;
const changed = [];
for (const [script, name] of built) {
  const old = one(before, new RegExp(`^  "${script}": "(${script}\\.[0-9a-f]{8}\\.js)",$`, "gm"), `${script} in script-names.ts (a new script is added by hand, there and in dyn-r7-live-render)`);
  if (before.split(`"${old}"`).length !== 2) stop(`${old} does not stand exactly once in script-names.ts`);
  if (old === name) continue;
  after = after.replace(`"${old}"`, `"${name}"`);
  changed.push(`${old} -> ${name}`);
}
if (!changed.length) console.log(`nothing changed: all ${built.size} names in script-names.ts are today's`);
else {
  writeFileSync(place, after);
  console.log(changed.join("\n"));
}
