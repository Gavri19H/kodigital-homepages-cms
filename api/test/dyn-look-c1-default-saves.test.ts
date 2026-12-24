// A person picks a setting, saves, and picks its default again: that must save. A default that is stored by clearing its key can leave an
// empty group behind, and the save check refuses an empty group (part-address, "None" after "Shake").
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const bindings = JSON.parse(inspectorBootstrapJson()).bindings as Record<string, Binding>;
const errors = (node: unknown) => validateSectionContent({ components: [structuredClone(node)] } as never, "button").errors.map(e => `${e.path}: ${e.message}`);
/** The part as Studio adds it; `pick` after `first`, each saved. Null: this part doesn't take `first` (it needs another setting), nothing to judge. */
function again(id: string, first: string, pick: string): { stored: unknown; refused: string[] } | null {
  const entry = id.split("/")[0]!, node = makePart(entry, 1) as Record<string, unknown>;
  prepare[entry]?.(node as never);
  const press = (from: unknown, option: string) => { const state = load(from, { live: false }); touch(state, id); return collect(state, bindings, () => option, () => {}).record; };
  const known = errors(node), one = press(node, first);
  if (errors(one).some(e => !known.includes(e))) return null;
  const two = press(one, pick);
  return { stored: two, refused: errors(two).filter(e => !known.includes(e)) };
}
const rows = Object.entries(bindings).flatMap(([id, b]) => {
  if (b.kind !== "scalar" || (b.owner ?? "part") !== "part" || b.path.includes("$row") || b.multi || typeof b.absentOption !== "string" || !Object.hasOwn(ADD_PART_TYPES, id.split("/")[0]!)) return [];
  const other = b.valueMap?.find(v => v.option !== b.absentOption);
  return other ? [{ id, first: other.option, pick: b.absentOption }] : [];
});

/** The Studio's own group editors take the emptied group away after the binder: saved in the real editor by dyn-look-c1-default-saves-browser. */
const CLEANED_BY_STUDIO = ["part-button/style/more-style/width-in-its-row", "part-picture-answers/style/card-shadow", "part-yes-no/style/look",
  "part-card/animation/parts-inside-appear", "part-group/animation/parts-inside-appear"];

it("every default that is stored as nothing can be picked again and saved", () => {
  const judged = rows.map(r => ({ ...r, result: again(r.id, r.first, r.pick) })), seen = judged.filter(r => r.result);
  console.log(`defaults judged: ${seen.length} of ${rows.length}`);
  expect(seen.length).toBeGreaterThan(100);
  const refused = seen.filter(r => r.result!.refused.length);
  expect(refused.filter(r => !CLEANED_BY_STUDIO.includes(r.id)).map(r => `${r.id}: ${r.first}, then ${r.pick}: ${r.result!.refused[0]}`)).toEqual([]);
  expect(refused.map(r => r.id).sort(), "a name that is no longer needed goes from the list").toEqual([...CLEANED_BY_STUDIO].sort());
});

it.each([["when-the-answer-is-wrong", "wrong", "Shake"], ["when-the-lookup-fills-the-boxes", "lookup_fills_boxes", "Fade"]])(
  "part-address %s: None is stored as none, as the other parts do", (control, field, first) => {
    const result = again(`part-address/animation/${control}`, first, "None");
    expect(result?.refused).toEqual([]);
    expect((result!.stored as { props: { dyn: { answer_motion: unknown } } }).props.dyn.answer_motion).toEqual({ [field]: "none" });
  });
