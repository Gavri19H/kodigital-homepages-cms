// C1 · Settings that keep their old field (contract X72, S0-0051 / S0-0053 / S0-0059). map-gen/own-saves.json names each one with the run that pressed,
// saved, loaded and drew every value of it. Here: the list and the map say the same, and pressing one of them never stores a look.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generate, keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { rowHash } from "../scripts/dyn-look/map-gen/spec";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";

const own = JSON.parse(readFileSync(new URL("../scripts/dyn-look/map-gen/own-saves.json", import.meta.url), "utf8")) as Record<string, { hash: string; run: string; why: string }>;
const names = Object.keys(own);
/** These play on an event no proof causes yet: what they store is proven, what they draw is not. They stay on the open list by name. */
const PARTLY = ["part-number/animation/when-the-live-line-appears", "part-date/animation/when-the-live-line-appears", "part-address/animation/when-the-lookup-fills-the-boxes"];

it("the map holds every proven own save, with its reason and nothing of a look", () => {
  const rows = names.map(name => MAP_ROWS.find(r => r.control === name)!);
  expect(rows.filter(r => !r || !keepsOwnSave(r) || r.why !== `Keeps its own save: ${own[r.control]!.why}. Own save, proven.`)).toEqual([]);
  expect(rows.filter(r => r.kind || r.role || r.look_kind || r.look.length || Object.keys(r.options).length)).toEqual([]);
  expect(names.filter(name => !/^github-\d+$/.test(own[name]!.run) || own[name]!.why.length < 20)).toEqual([]);
  expect(names).toEqual([...names].sort());
});
it("a setting that is proven in part only is not on the list", () => expect(PARTLY.filter(name => own[name])).toEqual([]));
it("a proof counts for the row it was made for: another field of the same control is open again", () => {
  const row = MAP_ROWS.find(r => r.control === names[0])!, other = structuredClone(row);
  expect(keepsOwnSave(row)).toBe(true);
  (other.binding as { path?: string }).path = "props.dyn.another";
  expect(rowHash(other)).not.toBe(own[row.control]!.hash);
  expect(keepsOwnSave(other)).toBe(false);
});
it("the generator writes them without a fault", () => expect(generate(false).faults).toEqual([]));
describe.each(names)("%s", name => {
  it("gives no element a value", () => {
    const row = MAP_ROWS.find(r => r.control === name)!, path = row.binding.path || row.binding.owns?.[0], stored = row.binding.valueMap[0]?.stored ?? "accent";
    const part: Record<string, any> = {}; let at = part; const keys = (path ?? "props.x").split(".");
    keys.slice(0, -1).forEach(k => { at = at[k] = {}; }); at[keys.at(-1)!] = stored;
    for (const role of ["answer_card", "answer_text", "input", "big_number", "body_text", "link"]) expect(effectiveLook(role, { rows: [row], old: { part } } as never)).toEqual({});
  });
});
