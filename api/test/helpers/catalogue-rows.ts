import { execFileSync } from "node:child_process";
import type { CatalogueControl, CatalogueEntry } from "../../src/admin/leadgen/inspector/types";
import type { MiniDocument } from "./mini-dom";
import { revision } from "./previous-editor";

// Parse the literal JSON rows in the production blob. No candidate catalogue,
// layout transformer, bindings or widget registry participate in expectations.
const catalogue = execFileSync("git", ["show", revision + ":api/src/admin/leadgen/inspector/catalogue.generated.ts"],
  { cwd: import.meta.dirname, encoding: "utf8", maxBuffer: 8 << 20 })
  .split("\n").filter(line => line.startsWith("  {")).map(line => JSON.parse(line.trim().slice(0, -1)) as CatalogueEntry);

export function productionIds(entry: string): string[] {
  const ids = (controls: readonly CatalogueControl[]): string[] => controls.flatMap(c =>
    c.t === "group" ? ids(c.items ?? []) : c.t === "note" ? [] : [c.id]);
  return ids(catalogue.find(e => e.id === entry)!.controls);
}

// The old numeric fields share four preset rows. The eighth member, the
// canvas drag widget, shares Answer height with the two card dimensions.
const choiceFields = [
  ["exact-card-width", "answer-height", "width", 173],
  ["exact-card-height", "answer-height", "height", 89],
  ["minimum-answer-height", "answer-height", "minHeight", 57],
  ["corner-radius", "corners", "corners", 13],
  ["exact-answer-text-size", "answer-text-size", "size", 21],
  ["side-picture-width", "pictures-and-icons-on-the-answers/size", "width", 72],
  ["side-picture-height", "pictures-and-icons-on-the-answers/size", "height", 56],
] as const;

export function choiceInputs(document: MiniDocument, entry: string) {
  const prefix = entry + "/style/";
  const row = (name: string) => document.querySelector('[data-insp-control="' + prefix + name + '"]')!;
  if (row("answer-height").querySelectorAll('[data-insp-widget-slot="r6-m04"]').length !== 1)
    throw Error("Missing shared height widget " + entry);
  return choiceFields.map(([id, parent, key, value]) => {
    const field = row(parent);
    const custom = field.querySelector("[data-exact-custom]");
    if (!custom || custom.hidden || custom.disabled || field.hidden) throw Error("Unavailable Custom " + prefix + parent);
    if (custom.getAttribute("aria-expanded") !== "true") custom.click();
    const inputs = field.querySelectorAll('input[data-inline-key="' + key + '"]');
    const input = inputs[0];
    if (inputs.length !== 1 || !input || input.disabled || input.hidden || input.closest("[data-exact-editor]")?.hidden)
      throw Error("Missing inline input " + prefix + id);
    return { id: prefix + id, input, value };
  });
}

export function styleRowIds(entry: string, inputs?: readonly string[]): string[] {
  const ids = productionIds(entry);
  if (entry === "part-question-group") {
    ids.splice(ids.findIndex(id => !id.startsWith(entry + "/content/")), 0, entry + "/values-beside-text-boxes");
  }
  // Some callers also pass the engine inventory. Check it, never derive the
  // expected order, the omissions or the picker position from it.
  if (inputs) {
    for (const id of ids) if (!inputs.includes(id)) throw Error("Missing control " + id);
    if (inputs.length !== ids.length) throw Error("Unexpected controls " + entry);
  }
  const prefix = entry + "/style/";
  const inline = new Set<string>();
  if (entry === "part-choice" || entry === "part-multi-select") {
    for (const [name] of choiceFields) inline.add(prefix + name);
  }
  if (inline.size || entry === "part-phone") inline.add(prefix + "more-style/height");
  const rows = ids.filter(id => !inline.has(id));
  const next = entry === "part-answers-table" ? entry + "/action/where-each-answer-goes" :
    prefix + (inline.size ? "look-for-the-whole-funnel" : "more-placement/width-in-its-row");
  const index = rows.indexOf(next);
  if (index < 0 || ids.length - rows.length !== inline.size) throw Error("Unknown production layout " + entry);
  rows.splice(index, 0, prefix + "more-style/element");
  return rows;
}
