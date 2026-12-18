// S2-B3 (spec-fix1 R-a): an EXISTING mapped control saved on a newer-engine subject writes THROUGH its mapping row.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language". CONTRACT
// §6 rule 2: "Each value is stored once." ... "for `look` rows, writing through the mapping"; draw-api §3: part >
// funnel's own > saved theme. The editor still writes the control's old field (binder collect); the save path hands
// each old field the save changed to the one save plan (planLookSave → lookSaveRequests, look/save.ts): the new key at
// the control's scope, the old fields mapped to it cleared (leaf only; dyn containers stay). No second converter: the
// old value is read through the row by the projector (project.ts oldFieldOf). The callers decide the engine: an
// older-engine subject never comes here (today's path, byte for byte).
// "Changed" = the save holds the old field and it means other look values than in the record the editor opened
// (`before`). An old field the save removes keeps today's path (the binder already removed it; a planner save that
// moved it to the new key comes through here too). A planner refusal (e.g. the part does not draw the role) keeps
// today's path for that control. Pure: no I/O.
import { PART_LOOK_TYPES, lookEntryOf } from "../dynamic/r6-m02/looks";
import { MAP_ROWS, type MapRow } from "./map/index";
import { oldFieldOf } from "./project";
import { lookSaveRequests, mergedLooks, planLookSave, type LookSaveRequest } from "./save";
import type { LookValues } from "./shape";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a?: LookValues, b?: LookValues) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One control a save changed: its row, the node's index path (part scope) and its stored value. */
export interface LookEdit { row: MapRow; value: unknown; nodePath?: number[] }

/** Every component node of a section content ({ components: [...] }, children walked) with its index path. */
function* walk(nodes: unknown, path: readonly number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}
const componentsOf = (content: unknown) => isObj(content) ? content.components : undefined;

/** The part-owner look rows of the node's catalogue entry (the editor's entry resolution, lookEntryOf). */
export function partLookRows(node: Obj, rows: readonly MapRow[] = MAP_ROWS): MapRow[] {
  const entry = lookEntryOf(PART_LOOK_TYPES, node);
  return entry ? rows.filter(r => r.entry === entry && r.kind === "look" && r.role !== "" && r.binding?.owner === "part") : [];
}

/** The edit of `row` between the opened record and the saved one; null when it is no change to write through. */
function editOf(row: MapRow, was: unknown, now: Obj): { value: unknown } | null {
  const next = oldFieldOf(row, now);
  if (!next || same(next.look, was === undefined ? undefined : oldFieldOf(row, was)?.look)) return null;
  return { value: next.stored };
}

/** Part scope: the controls of `after` (a section content) whose old field changed from `before` (the content the
 *  editor opened). A node is matched by its question id; a node new in this save is compared with nothing. */
export function partLookEdits(before: unknown, after: unknown, rows: readonly MapRow[] = MAP_ROWS): LookEdit[] {
  const opened = new Map<string, Obj>();
  for (const [node] of walk(componentsOf(before))) {
    if (typeof node.question_id === "string" && !opened.has(node.question_id)) opened.set(node.question_id, node);
  }
  const out: LookEdit[] = [];
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const was = typeof node.question_id === "string" ? opened.get(node.question_id) : undefined;
    for (const row of partLookRows(node, rows)) {
      const edit = editOf(row, was, node);
      if (edit) out.push({ row, nodePath, ...edit });
    }
  }
  return out;
}

/** `content` with each edit written through its row (in row order: a later control wins, as the projector reads
 *  them); the same object when no edit could be planned. */
export function writePartEdits(content: Obj, edits: readonly LookEdit[], rows: readonly MapRow[] = MAP_ROWS): Obj {
  let out = content;
  for (const { row, value, nodePath } of edits) {
    const requests = planned(() => planLookSave({ scope: "part", targetId: "write-through", rows,
      current: { section: { content_json: out }, nodePath }, control: { id: row.control, value } }));
    const body = requests?.length === 1 ? requests[0]!.body as Obj : undefined;
    // Only the part's own fields: a plan that clears a section column keeps today's path (no such row today).
    if (body && Object.keys(body).length === 1 && isObj(body.content_json)) out = body.content_json;
  }
  return out;
}

/** Funnel scope (S2-B3b, the frame save): the frame-owner look controls of `after` (the frame config saved) whose old
 *  field changed from `before` (the stored one). */
export function frameLookEdits(before: unknown, after: Obj, rows: readonly MapRow[] = MAP_ROWS): LookEdit[] {
  return rows.filter(r => r.kind === "look" && r.role !== "" && r.binding?.owner === "frame").flatMap(row => {
    const edit = editOf(row, isObj(before) ? before : {}, after);
    return edit ? [{ row, ...edit }] : [];
  });
}

/** The funnel's theme_json and frame config with each frame edit written through its row: the new keys merged into
 *  theme_json.looks (beside theme_id or inside the funnel's own theme; no other key changes), the frame's old fields
 *  cleared. undefined when no edit could be planned. */
export function writeFrameEdits(funnelId: string, theme: Obj, frame: Obj, edits: readonly LookEdit[],
  rows: readonly MapRow[] = MAP_ROWS): { theme: Obj; frame: Obj } | undefined {
  let out: { theme: Obj; frame: Obj } | undefined;
  for (const { row, value } of edits) {
    const current = out ?? { theme, frame };
    const requests = planned(() => planLookSave({ scope: "funnel", targetId: funnelId, rows, current, control: { id: row.control, value } }));
    const looks = requests?.[0]?.body as Obj | undefined;
    // Only {looks} on the funnel's theme and the frame: a plan that clears a theme field keeps today's path (none today).
    if (!looks || Object.keys(looks).length !== 1 || !isObj(looks.looks)) continue;
    const cleared = requests!.find(r => r.url.endsWith("/frame"))?.body as Obj | undefined;
    const merged = mergedLooks(current.theme.looks, looks.looks as Parameters<typeof mergedLooks>[1]);
    const next: Obj = { ...current.theme };
    if (merged) next.looks = merged;
    else delete next.looks;
    out = { theme: next, frame: isObj(cleared?.frame_config_json) ? cleared.frame_config_json : current.frame };
  }
  return out;
}

/** The requests of a plan, or undefined when the planner refuses it (today's path for that control). */
function planned(plan: () => Parameters<typeof lookSaveRequests>[0]): LookSaveRequest[] | undefined {
  try {
    return lookSaveRequests(plan());
  } catch {
    return undefined;
  }
}
