// A person picks a setting, saves, and picks its default again: that must save. A default that is stored by clearing its key can leave an
// empty group behind, and the save check refuses an empty group (part-address, "None" after "Shake").
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorBootstrapJson, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { miniDocument } from "./helpers/mini-dom";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const bindings = JSON.parse(inspectorBootstrapJson()).bindings as Record<string, Binding>;
const clientScript = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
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
const CLEANED_BY_STUDIO = ["part-picture-answers/style/card-shadow", "part-yes-no/style/look",
  "part-card/animation/parts-inside-appear", "part-group/animation/parts-inside-appear"];

it("every default that is stored as nothing can be picked again and saved", () => {
  const judged = rows.map(r => ({ ...r, result: again(r.id, r.first, r.pick) })), seen = judged.filter(r => r.result);
  console.log(`defaults judged: ${seen.length} of ${rows.length}`);
  expect(seen.length).toBeGreaterThan(100);
  const refused = seen.filter(r => r.result!.refused.length);
  expect(refused.filter(r => !CLEANED_BY_STUDIO.includes(r.id)).map(r => `${r.id}: ${r.first}, then ${r.pick}: ${r.result!.refused[0]}`)).toEqual([]);
  expect(refused.map(r => r.id).sort(), "a name that is no longer needed goes from the list").toEqual([...CLEANED_BY_STUDIO].sort());
});

it("part-address: None for a wrong answer is stored as none, as the other parts do; for the lookup nothing is left", () => {
  const stored = (control: string, first: string) => (again(`part-address/animation/${control}`, first, "None")!.stored as { props?: { dyn?: { answer_motion?: unknown } } }).props?.dyn?.answer_motion;
  expect(stored("when-the-answer-is-wrong", "Shake")).toEqual({ wrong: "none" });
  expect(stored("when-the-lookup-fills-the-boxes", "Fade")).toBeUndefined();
});

/** The canvas writes straight into the part (fine-tune, drag), while the panel still holds the part as it was opened. */
it("a default picked after the canvas wrote beside it keeps what the canvas wrote", () => {
  const wrong: string[] = [], judged: string[] = [];
  const groups = Object.entries(bindings).filter(([id, b]) => b.kind === "scalar" && b.pruneEmpty && (b.owner ?? "part") === "part" && !b.path.includes("$row") && typeof b.absentOption === "string"
    && b.path.includes(".") && b.path.split(".").slice(0, -1).join(".") !== "props" && Object.hasOwn(ADD_PART_TYPES, id.split("/")[0]!));
  for (const [id, b] of groups) {
    if (b.kind !== "scalar") continue;
    const entry = id.split("/")[0]!, other = b.valueMap?.find(v => v.option !== b.absentOption);
    if (!other) continue;
    const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
    const button = (option: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-option="${option}"]`);
    if (!button(b.absentOption as string)) continue; // a list, not buttons
    const node = makePart(entry, 1) as Record<string, any>, keys = b.path.split("."), leaf = keys.pop()!;
    prepare[entry]?.(node as never);
    const group = () => keys.reduce<any>((o, k) => o?.[k], node);
    keys.reduce<any>((o, k) => o[k] ??= {}, node)[leaf] = other.stored;
    if (Object.keys(group()).length !== 1) continue; // its group never gets empty
    const client = clientScript.runInNewContext({ document, window: {} });
    client.select(node);
    if (button(other.option)?.getAttribute("aria-pressed") !== "true") continue; // this form of the part keeps it elsewhere
    group().from_the_canvas = 4;
    button(b.absentOption as string)!.click();
    judged.push(id);
    const saved = client.collect(node).record, left = keys.reduce<any>((o, k) => o?.[k], saved);
    if (JSON.stringify(left) !== '{"from_the_canvas":4}') wrong.push(`${id}: ${JSON.stringify(left)} is left`);
  }
  console.log(`defaults beside a canvas edit: ${judged.length}`);
  expect(judged).toContain("part-button/style/more-style/width-in-its-row");
  expect(wrong).toEqual([]);
});
