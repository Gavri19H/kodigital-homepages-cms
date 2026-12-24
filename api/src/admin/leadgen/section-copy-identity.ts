import {
  isDualRangeSlider, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../../public/leadgen/components/content-schema";
import { answerRefNames } from "../../public/leadgen/dynamic/l1/answer-key";
import { originalName } from "../../leadgen/copy-name";
import { readVehicleSource, vehicleSnapshotFieldOf } from "../../leadgen/vehicles/props";
import { isRecord, walkContent } from "./dynamic/check/traps";

// REQUESTS row 2954 (2). A question that Duplicate puts beside its original needs its own identity and save name:
// with the original's, the two share one answer and partners receive the wrong one.

/** One copy action. All sections of a duplicated page carry the same one, so they can name each other's questions. */
export { isCopyId } from "../../leadgen/copy-name";
// References are limited to 64 characters (l2/units.ts, l2/hidden-typing.ts), including derived endings.
const MAX_BASE = 44;

// Not offers-handlers' parseJsonColumn: importing that file from here changes the order the editor's own files load in.
const parseJsonColumn = (stored: string): unknown => { try { return JSON.parse(stored); } catch { return null; } };
const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null;
export const partsOf = (contentJson: string): unknown[] => {
  const content = parseJsonColumn(contentJson);
  return isRecord(content) && Array.isArray(content.components) ? content.components : [];
};

export type Question = Record<string, unknown> & { type: string };
export function questionsOf(nodes: readonly unknown[]): Question[] {
  const found: Question[] = [];
  walkContent(nodes, node => {
    if (node.type !== "ValidationError" &&
      (text(node.internal_field) || node.type === "NameFieldsGroup" || node.type === "AddressAutocompleteQuestion")) {
      found.push(node as unknown as Question);
    }
  });
  return found;
}

function nameParts(question: Question): unknown[] {
  const fields = isRecord(question.props) && Array.isArray(question.props.fields) ? question.props.fields : [];
  return [text(fields[0]) ?? "first", text(fields[1]) ?? "last", ...fields.slice(2)];
}

/** The names a question's answers are saved under, without its id and label. */
export function saveNamesOf(question: Question): string[] {
  const own = text(question.internal_field);
  const props = isRecord(question.props) ? question.props : {};
  const names = own ? [own] : [];
  if (question.type === "NameFieldsGroup") names.push(...nameParts(question).slice(0, 2) as string[]);
  if (question.type === "AddressAutocompleteQuestion" && isRecord(props.maps) && isRecord(props.maps.fills)) {
    for (const target of Object.values(props.maps.fills)) if (text(target)) names.push(target as string);
  }
  return names;
}

/** Names the engine makes from a question's own name (content-schema.ts, knownAnswerFieldsIn). */
function derivedEndings(question: Question): string[] {
  if (question.type === "AddressAutocompleteQuestion") return ["_street", "_street2", "_city", "_state", "_zip"];
  if (isDualRangeSlider(question)) return ["_min", "_max"];
  return readVehicleSource(question.type, question.props)?.asks === "make" ? [vehicleSnapshotFieldOf("")] : [];
}

const identityOf = (question: Question): string[] =>
  [text(question.question_id), text(question.question_key), ...saveNamesOf(question)].filter(name => name !== null);

export function questionNames(nodes: readonly unknown[]): Set<string> {
  return new Set(questionsOf(nodes).flatMap(identityOf));
}

/** Old name -> new name, and the same for the "q_<id>" spelling that texts and rules use. */
export interface CopyNames { names: ReadonlyMap<string, string>; refs: ReadonlyMap<string, string> }

export function copyNames(contents: readonly string[], copyId: string): CopyNames {
  const names = new Map<string, string>(), refs = new Map<string, string>();
  const questions = contents.flatMap(content => questionsOf(partsOf(content)));
  const originals = new Set(questions.flatMap(identityOf));
  const used = new Set(originals);
  const derived = new Map<string, string[]>();
  for (const question of questions) {
    const own = text(question.internal_field) ?? text(question.question_id);
    const endings = derivedEndings(question);
    if (!own || !endings.length) continue;
    derived.set(own, endings);
    for (const ending of endings) used.add(own + ending);
  }
  for (const name of originals) {
    const base = originalName(name).slice(0, MAX_BASE);
    const endings = derived.get(name) ?? [];
    const limit = 64 - Math.max(0, ...endings.map(ending => ending.length));
    let next = `${base}_c${copyId}`;
    for (let n = 2; used.has(next) || endings.some(ending => used.has(next + ending)); n++) {
      const suffix = `_c${copyId}_${n}`;
      next = base.slice(0, limit - suffix.length) + suffix;
    }
    used.add(next);
    names.set(name, next);
  }
  for (const question of questions) {
    const id = text(question.question_id);
    if (id) refs.set(answerRefNames({ question_id: id })[0]!, answerRefNames({ question_id: names.get(id)! })[0]!);
  }
  for (const [own, endings] of derived) {
    for (const ending of endings) {
      if (!names.has(own + ending)) names.set(own + ending, names.get(own)! + ending);
    }
  }
  return { names, refs };
}

// The settings that name a question. A choice's saved value, a label or a text may be spelled the same: they stay.
const REFERENCES = new Set([
  "question_id", "question_key", "internal_field", "when", "must_match", "follow", "part", "vehicle_make_field", "vehicle_year_field",
]);

function renameIn(value: unknown, key: string, copy: CopyNames): unknown {
  if (typeof value === "string") {
    if (value.startsWith("answer:")) {
      const ref = value.slice(7);
      return "answer:" + (copy.refs.get(ref) ?? copy.names.get(ref) ?? ref);
    }
    if (!REFERENCES.has(key)) return value;
    return (key === "must_match" ? copy.refs.get(value) : undefined) ?? copy.names.get(value) ?? copy.refs.get(value) ?? value;
  }
  if (Array.isArray(value)) return value.map(item => renameIn(item, key, copy));
  if (!isRecord(value)) return value;
  const next = Object.fromEntries(Object.entries(value).map(([name, inner]) => [
    key === "tap_rows" ? copy.names.get(name) ?? name : name,
    key === "fills" && typeof inner === "string" ? copy.names.get(inner) ?? inner : renameIn(inner, name, copy),
  ]));
  if (value.type === "NameFieldsGroup") {
    next.props = { ...(isRecord(next.props) ? next.props : {}),
      fields: nameParts(value as Question).map(part => typeof part === "string" ? copy.names.get(part) ?? part : part) };
  }
  return next;
}

export interface CopyColumns { content_json: string; continue_timing_json?: string | null; dyn_json?: string | null }

/** The copy's own columns, or null when nothing in them names a copied question: then the stored bytes stay. */
export function renamedColumns<T extends CopyColumns>(source: T, copy: CopyNames): { row: T; content: LeadgenSectionContent } | null {
  const row = { ...source };
  let changed = false;
  for (const column of ["content_json", "continue_timing_json", "dyn_json"] as const) {
    const stored = source[column];
    const before = typeof stored === "string" ? parseJsonColumn(stored) : null;
    if (before === null) continue;
    const after = JSON.stringify(renameIn(before, "", copy));
    if (after === JSON.stringify(before)) continue;
    row[column] = after;
    changed = true;
  }
  return changed ? { row, content: { components: partsOf(row.content_json) as LeadgenComponentNode[] } } : null;
}
