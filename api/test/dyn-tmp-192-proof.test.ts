// NOT for joining: the proof run of one map row (part-text/style/exact-size), drawn as its older field and driven in the editor. Where it is
// green it prints the entry for scripts/dyn-look/map-gen/landed.json.
import { afterAll, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { closeProof, editorLeg, landedFrom, proveRows } from "./helpers/dyn-look-p05-asold";

afterAll(() => closeProof());
it("part-text/style/exact-size", async () => {
  const row = MAP_ROWS.find(r => r.control === "part-text/style/exact-size")!;
  const drawn = await proveRows([row]), driven = await editorLeg([row]);
  console.log("PROOF " + JSON.stringify({ drawn, driven }));
  expect([...drawn.red, ...driven.red]).toEqual([]);
  expect([...drawn.rows, ...driven.rows].map(r => r.verdict)).toEqual(["proven", "proven"]);
  console.log("LANDED " + JSON.stringify(landedFrom([row], drawn, "s192-lane", [])));
}, 1_800_000);
