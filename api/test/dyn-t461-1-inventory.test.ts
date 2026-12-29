import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEADGEN_RUNTIME_JS, LEADGEN_RUNTIME_JS_BYTES } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { LG_DYN_ENGINE_JS, LG_DYN_ENGINE_BYTES, LG_DYN_ENGINE_MAX_BYTES } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
describe("piece 1", () => {
  it("T461.1-3 P09:R8-106 legacy auction fields", () => {
    const types = read("../src/admin/leadgen/db-types.ts");
    const migrations = readdirSync(new URL("../migrations/", import.meta.url))
      .filter(f => /^\d{4}_.*\.sql$/.test(f)).sort().map(f => read("../migrations/" + f)).join("\n");
    const dropped = (key: string) => new RegExp("ALTER\\s+TABLE\\s+leadgen_auctions\\s+DROP\\s+(?:COLUMN\\s+)?" + key + "\\b", "i").test(migrations);
    expect.soft(!dropped("dyn_settings_json") && /dyn_settings_json\??:/.test(types),
      "Read auction schema → expected the active card settings column to remain").toBe(true);
    const lines = types.split("\n");
    const i = lines.findIndex(line => /dyn_winner_logic\??:/.test(line));
    const note = lines.slice(Math.max(0, i - 3), i + 1).filter(l => /\/\/|\/\*|^\s*\*/.test(l)).join(" ");
    expect(i < 0 ? dropped("dyn_winner_logic") : /unused|legacy|deprecated|reserved|no longer|never (?:read|used)|not used/i.test(note),
      "Read dyn_winner_logic → " + (note.trim() || "no documentation") + ", expected retirement or an explicit legacy note").toBe(true);
  });

  it("T461.1-4 P09:R7-256 deployment inventory 0085–0095", () => {
    const range = (file: string) => /^00(?:8[5-9]|9[0-5])_.*\.sql$/.test(file);
    const disk = readdirSync(new URL("../migrations/", import.meta.url)).filter(range).sort();
    const listed = Array.from(read("../../.github/workflows/deploy.yml").matchAll(/^\s*#\s*-\s*(\S+\.sql)\s*$/gm), m => m[1]!).filter(range).sort();
    const diff = [...new Set([...disk, ...listed])].filter(f => !disk.includes(f) || listed.filter(l => l === f).length !== 1);
    expect(diff.length, "Read deploy.yml → " + diff.join(", ") + " differ, expected each disk file exactly once").toBe(0);
  });

  it("T461.2-9 S0:ENGINE-ROOM both shipped scripts gain room under F18", () => {
    const build = read("../scripts/build-leadgen-runtime.ts");
    for (const [name, script, size, limit, start] of [
      ["MAX_BUNDLE_BYTES", LEADGEN_RUNTIME_JS, LEADGEN_RUNTIME_JS_BYTES, 57344, 57339],
      ["LG_DYN_ENGINE_MAX_BYTES", LG_DYN_ENGINE_JS, LG_DYN_ENGINE_BYTES, 65536, 65491],
    ] as const) {
      const cap = Number(build.match(new RegExp("export const " + name + " = ([0-9_]+)"))?.[1]!.replaceAll("_", ""));
      const bytes = Buffer.byteLength(script);
      expect.soft(cap === limit && (limit !== 65536 || LG_DYN_ENGINE_MAX_BYTES === limit),
        "Read " + name + " → " + cap + ", expected unchanged " + limit).toBe(true);
      expect.soft(bytes === size && bytes > 1000 && bytes < start,
        "Measured " + name + " → " + bytes + " bytes (declared " + size + "), expected below " + start).toBe(true);
    }
  });
});

describe("piece 2", () => {
  for (const [part, controls] of Object.entries({
    divider: ["content/word-in-the-middle-of-the-line", "style/line", "style/line-width", "animation/line-draws-in"],
    iconlist: ["style/columns-on-phones", "style/icon-size", "animation/ticks"],
    trust: ["style/badges-look", "style/logos", "animation/logos"],
  })) {
    it("T461.1-1 P06:R8-193 look bindings " + part, () => {
      const rows: { control: string; look: string[] }[] = JSON.parse(read("../src/public/leadgen/look/map/part-" + part + ".json"));
      for (const tail of controls) {
        const id = "part-" + part + "/" + tail;
        const paths = rows.find(x => x.control === id)?.look;
        expect.soft(paths?.some(p => !!p.trim()) ?? false,
          "Read " + id + " → " + JSON.stringify(paths ?? "missing") + ", expected a style path").toBe(true);
      }
    });
  }
});
