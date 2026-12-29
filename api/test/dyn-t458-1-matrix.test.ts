import { afterAll, describe, it } from "vitest";
import { WIDTHS } from "../scripts/dyn-look/check7";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { editorLeg, proveRows, closeProof } from "./helpers/dyn-look-p05-asold";
import { targets, offers } from "./helpers/dyn-t458-keys";
import { matrix, finish } from "./helpers/dyn-t458-matrix";
import { requireNone } from "./helpers/dyn-t458-release";

let piece = 7;
for (const role of targets) {
  describe("piece " + piece++, () => {
    afterAll(finish);
    for (const place of PLACES) for (const width of WIDTHS) {
      const label = role.id + " " + place;
      let load: ReturnType<typeof matrix> | undefined;
      const read = () => load ??= matrix(role, place, width).catch(e => new Map([["load", String(e)]]));
      it(`T458.1-2 P05:NT-01 ${label} ${width}`, async () => {
        const issues = await read();
        requireNone("Save and draw " + label, [...issues].map(([k, msg]) => k + " " + msg), "all " + offers(role).length + " keys and choices measured");
      }, 300_000);
      it(`T458.1-4 P05:TR-083 ${label} ${width}`, async () => {
        const issues = await read();
        const groups = { binding: 0, scale: 0, bleed: 0, fixture: 0, other: 0 };
        for (const [key, msg] of issues) {
          const group = key.startsWith("text.scale") ? "scale" : key.startsWith("place.bleed") ? "bleed"
            : /bind|writer|unbound/i.test(msg) ? "binding" : /fixture|no element|no target/i.test(msg) || key === "load" ? "fixture" : "other";
          groups[group]++;
        }
        console.log("T458 check7", label, width, groups);
        requireNone("Reconcile " + label, [...issues].map(([k, msg]) => k + " " + msg), "zero gaps including bindings, scale, bleed and fixtures");
      }, 300_000);
      it(`T458.1-7 P05:TR-146 ${label} ${width}`, async () => {
        const faults = await read();
        requireNone("Measure role motion and visible offers " + label, [...faults].map(([k, msg]) => k + " " + msg), "each offered pair draws on its intended element");
      }, 300_000);
    }
  });
}

// P05 proves both viewport widths in one pass. Share that pass across the
// two width assertions, including failures, so one failure cannot hide another.
const rows = MAP_ROWS.filter(r => r.kind === "look");
for (let i = 0; i < rows.length; i += 5) {
  const batch = rows.slice(i, i + 5);
  describe("piece " + piece++, () => {
    afterAll(closeProof);
    for (const [leg, run] of [["draw as old", proveRows], ["save and reload", editorLeg]] as const) {
      let pass: Promise<string[]> | undefined;
      const check = async () => {
        const result = await run(batch);
        return batch.flatMap(row => {
          const found = result.rows.find(x => x.control === row.control);
          return found?.verdict === "proven" ? [] : [row.control + " " + (found?.verdict ?? "unmeasured") + " " + (found?.changes[0]?.where ?? "")];
        });
      };
      for (const width of WIDTHS) it(`T458.1-3 P01:FL-7 ${leg} ${batch[0]!.control} ${width}`, async () => {
        requireNone(leg, await (pass ??= check().catch(e => [String(e)])), "every old control proven at both widths");
      }, 300_000);
    }
  });
}
