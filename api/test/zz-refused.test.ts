import { it } from "vitest";
import { readFileSync } from "node:fs";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { put, plainPart, valuesOf } from "./helpers/dyn-look-p05-asold";
import { ownedPaths } from "./helpers/dyn-look-behaviour-probe";
it("refusals", () => {
  ensureDynamicRegistered();
  const fx = JSON.parse(readFileSync("test/fixtures/dyn-look-p05-allparts.json", "utf8")), cap = JSON.parse(readFileSync("test/fixtures/dyn-look-p05-oldside.json", "utf8"));
  const b = JSON.parse(inspectorBootstrapJson()).bindings;
  const list = readFileSync(process.env.LIST!, "utf8").split("\n").filter(Boolean);
  for (const c of list) {
    const row = MAP_ROWS.find(r => r.control === c)!; const s = fx.screens.find((x: any) => x.entry === row.entry); if (!s) { console.log(c, "NO SCREEN"); continue; }
    const comps = JSON.parse(typeof s.section.content_json === "string" ? s.section.content_json : JSON.stringify(s.section.content ?? s.section.content_json)).components;
    const own = comps.find((x: any) => x.type !== "QuestionHeadline"); const vs = valuesOf(row, cap);
    const B = b[c]; console.log("##", c, JSON.stringify({ show: B?.showIf, absent: B?.absentOption, seed: B?.seed, ctl: B?.control, w: B?.widget, cfg: B?.config })?.slice(0, 400));
    if (typeof vs === "string") { console.log("  ", vs); continue; }
    for (const [n, base] of [["added", plainPart(row.entry, own)], ["sample", own]] as const) for (const v of vs) {
      const bare = structuredClone(base); for (const p of new Set([...ownedPaths(row), ...v.writes.map(w => w.path)])) put(bare, p, null);
      const old = structuredClone(bare); for (const w of v.writes) put(old, w.path, w.value);
      const e = (x: any) => validateSectionContent({ components: [structuredClone(x)] } as never, "button").errors.map(y => `${y.path}: ${y.message}`); const k = e(bare), r = e(old).filter(x => !k.includes(x));
      console.log("  ", n, v.option, JSON.stringify(v.writes.map(w => [w.path, w.value])).slice(0, 120), r.length ? "REFUSED " + r[0] : "ok");
    }
  }
}, 120000);
