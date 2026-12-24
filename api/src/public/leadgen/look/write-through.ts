// S2-B3 (spec-fix1 R-a): an EXISTING mapped control saved on a newer-engine subject writes THROUGH its mapping row.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language". CONTRACT
// §6 rule 2: "Each value is stored once." ... "for `look` rows, writing through the mapping"; draw-api §3: part >
// funnel's own > saved theme. The editor still writes the control's old field (binder collect); the save path hands
// each old field the save changed to saveLooks (look/save.ts): the new key at
// the control's scope, the old fields mapped to it cleared (leaf only; dyn containers stay). No second converter: the
// old value is read through the row by the projector (project.ts oldFieldOf). The callers decide the engine: an
// older-engine subject never comes here (today's path, byte for byte).
// S2-B4 (read-back): on a newer-engine subject the record the editor opens shows each mapped control's value from the
// new key at its scope, through its row (shownField: the stored value whose forward reading, oldFieldOf, gives exactly
// the stored new keys; an unmatched part preset leaves every chip unpicked), wherever the record lacks that source.
// The view is never stored: a save drops each shown field it sends back as shown (an echo, with the containers the
// stored record lacks) before anything is written.
// "Changed" = the saved old field means other look values than the opened record showed (its own old field, else the
// read-back). A shown field the save removes is the control put back to its default (null: the new keys removed) only
// when the caller says the save was made from the read-back view (`resets`: the Studio's part save) and the save left
// the row's new keys as stored; any other removed field keeps today's path (a planner save that moved it to the new
// key comes through here too). A planner refusal (e.g. the part does not draw the role) keeps today's path for that
// control. Pure: no I/O.
import { lookEntryOf } from "../dynamic/r6-m02/looks";
import { dynOptionGroups } from "../dynamic/registry";
import { snapHeightPx } from "../dynamic/r6-m04/height";
import { isFunnelColour } from "../designs/colour";
import { fieldPaddingBlockForPx } from "../designs/theme";
import { bindingFields, companionTargets, isPartSpacing, isRowMembership, MAX_MEMBERS, placementRun, ROW, rowDestinations, siblingsAt } from "./binding-fields";
import { MAP_ROWS, type MapRow } from "./map/index";
import { drawnInMarkup, exclusivePartners, bindingHomes, itemMembers, lookSpecOf, oldFieldOf, oldToLook, rowFor, rowLookKey, rowRoles } from "./project";
import { dropEmptiedGroups, groupsOfKind, mergedLooks, PART_ENTRIES, rowKeys, saveLooks, withCompanions, type LookChange, type LookSaveRequest } from "./save";
import { frameDrawn, validateLook, widthsUnder, type LookValues } from "./shape";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  return isObj(a) && isObj(b) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const roleLooks = (looks: unknown, role: string): Obj | undefined => isObj(looks) && isObj(looks[role]) ? looks[role] as Obj : undefined;
const at = (record: unknown, segs: readonly string[]): unknown =>
  segs.reduce<unknown>((v, k) => (isObj(v) || Array.isArray(v)) && Object.hasOwn(v, k) ? (v as Obj)[k] : undefined, record);
function setPath(record: Obj, path: string, value: unknown): Obj {
  const segs = path.split(".");
  let o = record;
  for (const k of segs.slice(0, -1)) o = (isObj(o[k]) || Array.isArray(o[k]) ? o[k] : (o[k] = {})) as Obj;
  o[segs.at(-1)!] = value;
  return record;
}

/** One control a save changed: its row, the node's index path (part scope) and its stored value. */
export interface LookEdit { row: MapRow; value: unknown; nodePath?: number[]; selector?: Selector; editedRun?: number[];
  prune?: Parameters<typeof mergedLooks>[1] }
type Selector = { path?: string; row?: number };
type Source = ReturnType<typeof bindingFields>[number] & { row?: number };

export function controls(rows: readonly MapRow[], record: Obj) {
  const out: { row: MapRow; source?: Source }[] = [];
  for (const row of rows) {
    if (!row.binding.fields) { out.push({ row }); continue; }
    const sources = bindingFields(row, record);
    // Replay the mode change or reset before checking its dependent items, regardless of declaration order.
    for (const source of sources) if (!source.path.includes(".$row.")) out.push({ row, source });
    for (const source of sources) if (source.path.includes(".$row.")) {
      for (const { index } of itemMembers(record, source.path)) out.push({ row, source: { ...source, row: index } });
    }
  }
  return out;
}

/** A removed member has no control to edit. Drop its old index before replaying the surviving fields in draft order.
 *  `before` undefined: a duplicate, whose list as it was opened isn't known; every index of its look without a member goes. */
function removals(rows: readonly MapRow[], before: unknown, now: Obj, looks: unknown, nodePath?: number[]) {
  const edits: LookEdit[] = [];
  for (const row of rows) for (const { path, fields } of bindingFields(row, now)) {
    if (!path.includes(".$row.")) continue;
    const { role, key } = fields[0]!, prior = at(looks, [role, key, "items"]);
    if (!isObj(prior) || (nodePath && !same(prior, at(now.look, [role, key, "items"])))) continue;
    const live = new Set([...itemMembers(now, path)].map(m => m.index)), items = { ...prior };
    const known = before === undefined ? Object.keys(prior).map(Number) : [...itemMembers(before, path)].map(m => m.index);
    for (const index of known) if (!live.has(index)) delete items[index];
    if (!same(prior, items)) edits.push({ row, value: null, nodePath,
      prune: { [role]: { [key]: Object.keys(items).length ? { items } : null } } });
  }
  return edits;
}

export function holdsField(record: Obj, field: { path: string; stored: unknown }): boolean {
  return same(at(record, field.path.split(".")), field.stored);
}

/** Every component node of a section content ({ components: [...] }, children walked) with its index path. */
function* walk(nodes: unknown, path: readonly number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}
/** S0-0075: how a headline counts stays in the part's own field until a page script reads motion.count.* (reader.ts: the players read
 *  this field). The group is also the switch ({} counts), so a save that moved its values out switched the counting off. */
const COUNT = "props.dyn.count_up";
const staysInField = (row: MapRow) => row.binding?.owner === "part" && row.look.length === 1 && row.look[0]!.startsWith("motion.count.")
  && bindingHomes(row).some(path => path.startsWith(COUNT + "."));
const counts = (node: Obj | undefined) => isObj(at(node, COUNT.split(".")));
/** The time stays inside what the field takes (dynamic/l3/options.ts), or the whole field would be dropped. */
export const countValue = (path: string, stored: unknown) =>
  path === COUNT + ".seconds" && typeof stored === "number" ? Math.min(10, Math.max(0.3, stored)) : stored;

/** `node` with the counting values an earlier save, or the Looks panel, put into its look back in the field. The look's value is the one
 *  that plays, so it wins, except over a field changed since `was`. The same object when there is none, and for a part that does not
 *  count: its field would switch the counting on. */
function countsInField(node: Obj, rows: readonly MapRow[], was?: Obj): Obj {
  if (!counts(node)) return node;
  let out = node;
  for (const row of rows) {
    const key = row.look[0]!;
    if (!staysInField(row) || roleLooks(node.look, row.role)?.[key] == null) continue;
    const field = shownField(row, { type: node.type }, node.look);
    if (!field) continue;
    if (out === node) out = structuredClone(node);
    const segs = field.path.split("."), own = at(node, segs);
    if (own == null || !was || same(own, at(was, segs))) setPath(out, field.path, countValue(field.path, field.stored));
    const look = mergedLooks(out.look, { [row.role]: { [key]: null } });
    if (look) out.look = look;
    else delete out.look;
  }
  return out;
}

const componentsOf = (content: unknown) => isObj(content) ? content.components : undefined;

/** The rows of "Height" beside Small / Medium / Large where a drag sizes the very box the look sizes. The name, the address and the amount
 *  stretch as a whole when their edge is dragged, and a car question drawn as a dropdown (each one that asks the model is) has no answer card: a drag stays in the old field there. */
const dragged = (row: MapRow, node: unknown) => row.kind === "look" && row.binding.path === "design_overrides.size.height" && row.look[0] === "size.min_height"
  && !["part-address", "part-amount", "part-name"].includes(row.entry)
  && !(row.role === "answer_card" && isObj(node) && (["DropdownQuestion", "SearchableDropdownQuestion"].includes(String(node.type)) || at(node, ["props", "vehicle_asks"]) === "model"));
/** A height dragged to its own pixels is one more choice of such a row, for the pixels `node` holds: what a step of that height would
 *  store, the text's own space above and below included (designs/theme.ts fieldPaddingBlockForPx). */
function withDragged(row: MapRow, node: unknown): MapRow {
  if (!isObj(node) || !dragged(row, node)) return row;
  const own = at(node, ["design_overrides", "size", "height"]), step = Object.values(row.options)[0]!, options = { ...row.options }, valueMap = [...row.binding.valueMap];
  for (const px of new Set([isObj(own) ? own.custom_px : undefined, roleLooks(node.look, row.role)?.["size.min_height"]])) {
    if (typeof px !== "number" || snapHeightPx(px) !== px) continue;
    const stored = { custom_px: px }, pad = parseFloat(fieldPaddingBlockForPx(px));
    options[optionKey(stored)] = { ...step, "size.min_height": px, ...(step["box.pad.top"] !== undefined && { "box.pad.top": pad, "box.pad.bottom": pad }) };
    valueMap.push({ option: "Custom (drag the edge)", stored } as never);
  }
  return { ...row, options, binding: { ...row.binding, valueMap } };
}

/** The part-owner look rows of the node's catalogue entry (the editor's entry resolution, lookEntryOf), each on the element
 *  this node draws. */
export function partLookRows(node: Obj, rows: readonly MapRow[] = MAP_ROWS, drag = true): MapRow[] {
  const entry = lookEntryOf(PART_ENTRIES, node);
  return entry ? rows.filter(r => r.entry === entry && r.kind === "look" && r.role !== "" && r.binding?.owner === "part").map(r => drag ? withDragged(rowFor(r, node), node) : rowFor(r, node)) : [];
}

/** S2-B4: what a missing source of `row` shows in `record` for all that source's destinations at the
 *  control's scope (`looks`): the stored value (a preset's option, else the value itself, a "<n>px" text as n, a #RRGGBB
 *  colour as own_RRGGBB) at the path the control reads, whose forward reading gives exactly stored new keys; undefined
 *  when no value of the control means them. */
export function shownField(row: MapRow, record: Obj, looks: unknown, selector?: Selector): { path: string; stored: unknown; look: LookValues } | undefined {
  const left = unexplained(row, record, looks), own = row.control === CARD_BORDER[1] ? roleLooks(left, row.role) : undefined;
  return inverseField(row, record, left, selector, false)
    // A width of its own beside the border the choice names: both are shown, each in its place.
    ?? (own && Number(own["box.border.width"]) > 0 ? inverseField(row, record, { ...(left as Obj), [row.role]: { ...own, "box.border.width": 1 } }, selector, false) : undefined);
}

/** A Card's Background and its Border write the same keys ("Outline only" is a border too, stored exactly like None with Border Neutral), and
 *  Border colour and Border width name parts of them again. What is stored can't say who wrote it, so each value is shown once, by the first
 *  of these that accounts for it, and a save writes the whole of what the person then sees, in this order (cardEdits). Nothing is remembered. */
const CARD_BORDER = ["background", "border", "border-colour", "border-width"].map(name => `part-card/style/${name}`);
const cardRow = (control: string) => MAP_ROWS.find(row => row.control === control)!;
/** `looks` without the border values an earlier setting of CARD_BORDER accounts for. */
function unexplained(row: MapRow, record: Obj, looks: unknown): unknown {
  const at = CARD_BORDER.indexOf(row.control), own = roleLooks(looks, row.role);
  if (at < 1 || !own) return looks;
  const left = { ...own };
  for (const before of CARD_BORDER.slice(0, at === 1 ? 1 : 2)) {
    for (const [key, value] of Object.entries(shownField(cardRow(before), record, looks)?.look ?? {})) if (key.startsWith("box.border.") && same(left[key], value)) delete left[key];
  }
  return { ...(looks as Obj), [row.role]: left };
}
/** The edits of one Card with a change to any of CARD_BORDER written out: its stored values go, then Background, Border and a colour and a
 *  width of its own are written, as the panel shows them, so nothing of a former choice is left. Border None ends the last two. */
function cardEdits(edits: LookEdit[], rows: readonly MapRow[], was: Obj, now: Obj, nodePath: number[]): LookEdit[] {
  const role = "info_card", stored = roleLooks(was.look, role), family = CARD_BORDER.flatMap(control => rows.find(row => row.control === control) ?? []);
  // Changed beside these settings (the default picked over a fill or a line none of the choices means takes that value out, inspector/engine.ts).
  const edge = (look?: Obj) => [look?.["box.border.width"], look?.["box.border.colour"]];
  if (!same(edge(stored), edge(roleLooks(now.look, role))) || !edits.some(edit => family.includes(edit.row))) return edits;
  const values = family.map(row => {
    const edit = edits.find(e => e.row === row), shown = shownField(row, was, was.look);
    return { row, pressed: !!edit, keys: Object.keys(shown?.look ?? {}), value: edit ? edit.value : (shown ?? oldFieldOf(row, now))?.stored };
  });
  const [background, border, ...exact] = values;
  // A border of its own takes the place of the one "Outline only" brings: the same background without a border.
  if (background && border?.value != null) {
    const whole = background.row.options[optionKey(background.value)], bare = Object.fromEntries(Object.entries(whole ?? {}).filter(([key]) => !key.startsWith("box.border.")));
    const plain = whole && Object.entries(background.row.options).find(([, option]) => same(option, bare));
    if (plain) background.value = plain[0];
  }
  const write = [background, border, ...exact.filter(v => v.pressed || border?.value !== "none")].filter(v => v !== undefined && v.value != null);
  // A border that none of them accounts for (a line style beside a width of its own) goes with a press on Border only.
  const gone = border?.pressed ? family.flatMap(row => rowKeys(row, role)) : values.flatMap(v => v.keys);
  const prune = { [role]: Object.fromEntries(gone.map(key => [key, null])) } as LookEdit["prune"];
  const back = values.filter(v => v.pressed && v.value === null).map(v => v.row);
  return [...edits.filter(edit => !family.includes(edit.row)),
    ...(back.length ? back : [family[0]!]).map(row => ({ row, value: null, nodePath, prune })),
    ...write.map(v => ({ row: v!.row, value: v!.value, nodePath }))];
}

/** Release 1 stored "Columns on desktop" of the plans as the desktop's key alone. It says what today's two keys say, so its choice is shown
 *  and can be taken back; what is stored stays as it is until then. */
const releasedForm = (row: MapRow, looks: Obj): Obj => row.control === "part-plan-cards/style/columns-on-desktop" && looks["place.layout@desktop"] !== undefined
  && looks["place.layout"] === undefined ? { "place.layout": "stack", ...looks } : looks;

export function inverseField(row: MapRow, record: Obj, looks: unknown, selector: Selector | undefined, markup: boolean) {
  if (isRowMembership(row.binding)) return;
  const b = row.binding;
  const groups = bindingFields(row, record);
  const source = selector?.path !== undefined ? groups.find(s => s.path === selector.path)
    : groups.length === 1 ? groups[0] : undefined;
  if (b.fields && !source) return;
  const list = source && source.path.includes(".$row.");
  const member = list && [...itemMembers(record, source.path)].find(m => Object.is(m.index, selector?.row));
  if (list ? !member : selector?.row !== undefined) return;
  const firstField = source?.fields[0];
  const values = roleLooks(looks, firstField?.role ?? row.role);
  if (!values || (!source && oldFieldOf(row, record))) return;
  const scope = b.owner === "part" || b.owner === "section" ? "part" : b.owner === "theme" ? "theme" : "funnel";
  const homes = bindingHomes(row, record);
  // With several possible destinations, only an option can identify which field to show.
  const home = source?.path ?? (homes.length === 1 ? homes[0] : undefined);
  const selected = selector?.path ?? source?.path;
  const tries: { path: string; stored: unknown }[] = [];
  const trial = (stored: unknown, path = home) => {
    if (path && stored != null && (selected === undefined || path === selected)) tries.push({ path, stored });
  };
  const options = firstField ? firstField.options ?? {} : row.options;
  for (const [key, option] of Object.entries(options)) {
    if (!source && !Object.keys(option).length) continue;
    const entries = b.valueMap.filter(e => optionKey(e.stored) === key);
    if (!entries.length) {
      // Non-string option keys use JSON text. A typed inspector choice always takes precedence.
      if (source) {
        try { trial(JSON.parse(key)); continue; } catch { /* ordinary string */ }
      }
      // A switch lists no choices, and its key is the JSON text of a boolean: "false" as a text would count as on.
      if (key === "true" || key === "false") trial(key === "true");
      trial(key);
    }
    for (const e of entries) trial(e.stored, e.path || home);
  }
  // A value row can store an option at its own path without a preset in row.options.
  for (const e of b.valueMap) {
    if ((source || e.path) && !Object.hasOwn(options, optionKey(e.stored))) trial(e.stored, e.path ?? (b.path ? homes[0] : home));
  }
  const first = row.look[0];
  const raw = firstField ? values[firstField.key] : first === undefined ? undefined : values[rowLookKey(row, first)];
  const v = member ? isObj(raw) && isObj(raw.items) && Object.keys(raw).length === 1 && Object.hasOwn(raw.items, member.index)
    ? raw.items[member.index] : undefined : raw;
  if (member && (typeof v !== "string" || (!markup && member.item[member.leaf] != null))) return;
  // Only direct numbers need the inverse. The options above already name their stored values.
  const numberTrial = (n: number) => {
    const stored = row.factor === undefined ? n : n / row.factor;
    if (Number.isFinite(stored)) trial(stored);
  };
  if (typeof v === "string" && /^-?\d+(\.\d+)?px$/.test(v)) numberTrial(parseFloat(v));
  if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) trial(`own_${v.slice(1)}`);
  if (typeof v === "number") numberTrial(v);
  else if (v !== undefined) trial(v);
  // One choice can be a part of another ("stacked" of "stacked, side by side on a computer"): the one that explains most is meant.
  let found: { path: string; stored: unknown; look: LookValues } | undefined, most = 0;
  for (const t of tries) {
    const segs = t.path.split(".");
    if (member ? firstField?.key === "box.bar_colour" && !isFunnelColour(t.stored)
      : segs.includes("$row") || (!markup && at(record, segs) != null)) continue;
    let expected: Record<string, Obj>;
    if (source) {
      const targets = source.values(t.stored, key => oldToLook(t.stored, lookSpecOf(key), row.factor));
      if (!targets || targets.length !== source.fields.length) continue;
      expected = Object.create(null);
      // As in projection, primary values win collisions with constants.
      for (const { role, key, value } of [...companionTargets(row, scope), ...targets]) (expected[role] ??= {})[key] = value;
    } else {
      const field = oldFieldOf(row, setPath({ type: record.type }, t.path, t.stored));
      if (!field || !same(field.stored, t.stored) || !Object.keys(field.look).length) continue;
      expected = withCompanions(row, field.look, scope);
    }
    // Validate the selected leaf in its stored form. Compare the scalar below, independently of its siblings.
    let candidate = expected;
    if (member && firstField) {
      const { role, key } = firstField, keys = expected[role]!;
      candidate = { ...expected, [role]: { ...keys, [key]: { items: { [member.index]: keys[key] } } } };
    }
    if ((source || row.factor !== undefined || row.companions) && validateLook(candidate, scope).length) continue;
    if (Object.entries(expected).every(([role, keys]) => {
      const stored = roleLooks(looks, role) && releasedForm(row, roleLooks(looks, role)!);
      return stored && Object.entries(keys).every(([k, x]) => Object.hasOwn(stored, k)
        && same(member && role === firstField?.role && k === firstField.key ? v : stored[k], x));
    })) {
      if (member) return { path: member.path, stored: t.stored, look: { [firstField!.key]: { items: { [member.index]: v } } } };
      const keys = Object.values(expected).reduce((n, own) => n + Object.keys(own).length, 0);
      if (keys > most) { most = keys; found = { ...t, look: expected[firstField?.role ?? row.role] as LookValues }; }
    }
  }
  return found;
}

/** Where these looks and this frame show the header; undefined when the looks say nothing about it. `row`: the header's switch, or it is
 *  undefined too. A header that is off in the frame itself is drawn only by an "on" for every width with no value for one width beside it
 *  (frameDrawn, reader.ts markupRecord). */
export function shownAt(row: MapRow, frame: unknown, looks: unknown): { all: boolean; computers: boolean; phones: boolean } | undefined {
  const held = row.binding?.owner === "frame" && row.role === "header_row" ? roleLooks(looks, row.role) : undefined, key = "box.visible";
  if (!held || !row.look.includes(key) || ![key, ...widthsUnder(row.role, key)].some(k => typeof held[k] === "boolean")) return;
  const off = oldFieldOf(row, frame)?.look[key] === false, all = typeof held[key] === "boolean" ? held[key] as boolean : !off;
  if (off && !frameDrawn(row.role, key, held)) return { all, computers: false, phones: false };
  const at = (width: string) => typeof held[key + width] === "boolean" ? held[key + width] as boolean : all;
  return { all, computers: at("@desktop"), phones: at("@phone") };
}
/** The line beside that switch when computers and phones differ. */
export const shownLine = (at: { computers: boolean; phones: boolean }): string | undefined => at.computers === at.phones ? undefined
  : `${at.computers ? "Shown on computers, hidden on phones" : "Shown on phones, hidden on computers"}. Off, then On shows it everywhere.`;

/** A setting the page draws in its own markup (Content / Full) is out of force while the scope's looks hold a value that
 *  excludes it (a fixed width): the editor then marks no option, and pressing one, also the stored one, is an edit.
 *  The same for the header's switch beside a value of the funnel's own for computers or phones (shownAt). */
function outOfForce(row: MapRow, looks: unknown, frame: unknown): boolean {
  const at = shownAt(row, frame, looks);
  if (at && (at.computers !== at.all || at.phones !== at.all)) return true;
  const held = row.binding?.owner === "frame" && row.look_kind === "value" ? roleLooks(looks, row.role) : undefined;
  return !!held && row.look.some(key => drawnInMarkup(key) && exclusivePartners(key).some(other => held[other] != null));
}

/** What the page draws in place of a setting that is out of force, in words: every width that is set, then what the
 *  other screens follow. Shown under the setting, since a value for another screen size has no field of its own. */
export function inForce(row: MapRow, frame: Obj, looks: unknown): string | undefined {
  if (shownAt(row, frame, looks) || !outOfForce(row, looks, frame)) return;
  const held = roleLooks(looks, row.role)!, key = row.look.find(drawnInMarkup)!;
  const set = exclusivePartners(key).filter(other => held[other] != null);
  const words = set.map(other => {
    const value = held[other], on = other.endsWith("@desktop") ? "desktop" : other.endsWith("@phone") ? "phones" : "every screen";
    return `${other.startsWith("size.max_width") ? "at most " : ""}${typeof value === "number" ? value + "px" : value} on ${on}`;
  });
  const own = held[key] ?? oldFieldOf(row, frame)?.stored;
  const choice = row.binding.valueMap.find(entry => same(entry.stored, own))?.option ?? "The template's width";
  return `In force: ${words.join(", ")}.${set.some(other => !other.includes("@")) ? "" : ` ${choice} on other screens.`}`;
}

/** The editor view distinguishes a custom value from a missing preset (the default). A part carries the controls whose
 *  stored look none of their options means; a frame has its own list (`unmatched`), so no save can store it. */
function readBack(record: Obj, rows: readonly MapRow[], looks: unknown, owner: "part" | "frame" = "part", unmatched = new Set<string>()): Obj {
  const matched = new Set<string>();
  const candidates: MapRow[] = [], hidden = owner === "frame" ? rows.filter(row => outOfForce(row, looks, record)) : [];
  const shown = controls(rows, record).flatMap(({ row, source }) => {
    if (hidden.includes(row)) return [];
    const field = shownField(row, record, looks, source);
    if (row.binding.owner === owner && row.binding.kind !== "widget" && row.look_kind === "preset") {
      if (field) {
        for (const key of Object.keys(field.look)) matched.add(row.role + ":" + key);
      } else if (!oldFieldOf(row, record)) candidates.push(row);
    }
    return field ?? [];
  });
  // Presets can overlap. A matching border chip alone does not imply a custom background.
  for (const row of candidates) {
    // The stored rival wins on the page (an exact text size beside Small, Medium, Large), so no chip is the value, not the default either.
    if (owner === "part" && rowDestinations(row).some(({ role, key }) => exclusivePartners(key).some(rival => roleLooks(looks, role)?.[rival] != null))) {
      unmatched.add(row.control);
      continue;
    }
    // A Card without a fill of its own has the default Background, whatever its border is.
    if (row.control === CARD_BORDER[0] && roleLooks(looks, row.role)?.["box.fill.colour"] == null) continue;
    const stored = rowDestinations(row).filter(({ role, key }) => roleLooks(looks, role)?.[key] != null);
    if (!stored.some(({ role, key }) => !matched.has(role + ":" + key))) continue;
    // A partial match cannot select a chip, but one option may still explain every stored key.
    const compatible = Object.values(row.options).some(option => {
      const primary = Object.fromEntries(Object.entries(option).map(([key, value]) => [rowLookKey(row, key), value]));
      const expected = withCompanions(row, primary, owner === "part" ? "part" : "funnel");
      return stored.every(({ role, key }) => same(expected[role]?.[key], roleLooks(looks, role)?.[key]));
    });
    if (!compatible) unmatched.add(row.control);
  }
  for (const row of hidden) unmatched.add(row.control);
  const flagged = owner === "part" && unmatched.size > 0, stale = hidden.filter(row => oldFieldOf(row, record));
  if (!shown.length && !flagged && !stale.length) return record;
  const out = structuredClone(record);
  for (const row of stale) {
    const segs = bindingHomes(row)[0]!.split(".");
    delete (at(out, segs.slice(0, -1)) as Obj)[segs.at(-1)!];
  }
  for (const f of shown) setPath(out, f.path, structuredClone(f.stored));
  if (flagged) out.unmatched_presets = [...unmatched];
  return out;
}

// A section rollback restores the original field and removes the saved pair in
// the same PATCH. That field is neither a read-back echo nor another chip edit.
function restoresSpacing(row: MapRow, now: Obj, looks: unknown): boolean {
  return isPartSpacing(row) && row.look.every(key =>
    roleLooks(looks, row.role)?.[key] != null && roleLooks(now.look, row.role)?.[key] == null);
}

/** `now` without the fields of `rows` the save sent back as the view showed them on `stored` (removed, with each
 *  container on the path that `stored` lacks); the same object when there is none. */
function withoutEchoes(stored: Obj, now: Obj, rows: readonly MapRow[], looks: unknown): Obj {
  let out = now;
  for (const { row, source } of controls(rows, stored)) {
    if (restoresSpacing(row, now, looks)) continue;
    const f = shownField(row, stored, looks, source);
    if (!f || !(source ? holdsField(out, f) : same(oldFieldOf(row, out)?.look, f.look))) continue;
    if (out === now) out = structuredClone(now);
    const segs = f.path.split("."), leaf = segs.at(-1)!, home = at(stored, segs.slice(0, -1));
    // A leaf the stored record keeps (e.g. null) goes back as stored; else it and its new empty containers go.
    if (isObj(home) && Object.hasOwn(home, leaf)) { (at(out, segs.slice(0, -1)) as Obj)[leaf] = structuredClone(home[leaf]); continue; }
    for (let n = segs.length; n > 0; n--) {
      const parent = at(out, segs.slice(0, n - 1)), leaf = segs[n - 1]!;
      const had = at(stored, segs.slice(0, n));
      // A group below props.dyn that held a setting of its own, cleared in this save, goes too: the part check refuses
      // an empty one (as save.ts dropEmptiedGroups). A group stored empty stays as stored, and so does one that makes the kind.
      const cleared = n > 2 && segs[0] === "props" && segs[1] === "dyn" && isObj(had) && Object.keys(had).length > 0
        && !groupsOfKind(stored).includes(segs.slice(0, n).join("."));
      if (!isObj(parent) || (n < segs.length && (!isObj(parent[leaf]) || Object.keys(parent[leaf] as Obj).length
        || (had !== undefined && !cleared)))) break;
      delete parent[leaf];
    }
  }
  return out;
}

/** The edit of `row` between the record the editor opened (`stored`, shown through the read-back) and the saved one
 *  (`now`); null when it is no change to write through. `looks` / `nowLooks`: the scope's new keys before / in the save. */
function editOf(row: MapRow, stored: Obj | undefined, now: Obj, looks: unknown, nowLooks: unknown, resets: boolean, source?: Source) {
  if (source) {
    const index = source.row;
    const selector = { path: source.path, ...(index !== undefined && { row: index }) };
    const segs = source.path.replace("$row", String(index)).split(".");
    const own = at(stored, segs), next = at(now, segs);
    const was = own ?? (stored && shownField(row, stored, looks, selector)?.stored);
    if (next != null) return same(next, was) ? null : { value: next, selector };
    if (!resets || was == null || own != null) return null;
    const kept = [...source.fields, ...companionTargets(row)].every(({ role, key }) =>
      same(roleLooks(looks, role)?.[key], roleLooks(nowLooks, role)?.[key]));
    return kept ? { value: null, selector } : null;
  }
  const off = outOfForce(row, looks, stored);
  const own = stored && !off && oldFieldOf(row, stored);
  const was = own || (stored && !off && shownField(row, stored, looks)) || undefined;
  const next = oldFieldOf(row, now);
  if (next && !resets && restoresSpacing(row, now, looks)) return null;
  if (next) return same(next.look, was?.look) ? null : { value: next.stored };
  if (!resets || !was || own) return null;
  const kept = rowRoles(row).every(role => rowKeys(row, role).every(k =>
    same(roleLooks(looks, role)?.[k], roleLooks(nowLooks, role)?.[k])));
  return kept ? { value: null } : null;
}

/** Id of a part duplicated since the last save → the part it was made from and the look it carried then, as the Studio tells it. */
export type PartCopies = Readonly<Record<string, { from: string; look?: unknown }>>;
/** A duplicate has no stored record yet. It is compared with the stored part it was made from (`source`, the nearest stored one before it),
 *  wearing the look the COPY was made with: that part may have been saved otherwise since. So every rule of a save is the original's own.
 *  Is there no such part, or is it another kind by now, the copy's fields count as set in this save: only its look shows how it was opened. */
function copyAsOpened(node: Obj, look: unknown, source: Obj | undefined, rows: readonly MapRow[]): Obj {
  const alike = source && source.type === node.type && same(groupsOfKind(source), groupsOfKind(node));
  const { children: _children, look: _look, ...own } = alike ? source : structuredClone(node), out = own as Obj;
  if (!alike) for (const { row, source: field } of controls(partLookRows(node, rows), node)) {
    for (const path of field ? [field.path.replace("$row", String(field.row))] : [...bindingHomes(row, node), ...row.binding.valueMap.flatMap(e => e.path ?? [])]) {
      const segs = path.split("."), home = at(out, segs.slice(0, -1));
      if (!home || typeof home !== "object" || !Object.hasOwn(home, segs.at(-1)!)) continue;
      delete (home as Obj)[segs.at(-1)!];
      dropEmptiedGroups(out, path, "part");
    }
  }
  return isObj(look) ? { ...out, look } : out;
}
/** What each part of a save is compared with: its stored record by its question id, a duplicate as it was made, else nothing. */
function openedAs(before: unknown, rows: readonly MapRow[], copies: PartCopies = {}) {
  const opened = byQuestion(before), made = (id: string) => Object.hasOwn(copies, id) ? copies[id] : undefined;
  return (node: Obj): { was?: Obj; copied?: true } => {
    const id = typeof node.question_id === "string" ? node.question_id : "", was = opened.get(id), copy = was ? undefined : made(id);
    if (!copy) return { was };
    const seen = new Set([id]);
    let from: string | undefined = copy.from;
    while (from !== undefined && !opened.has(from) && !seen.has(from)) { seen.add(from); from = made(from)?.from; }
    return { was: copyAsOpened(node, copy.look, from === undefined ? undefined : opened.get(from), rows), copied: true };
  };
}
const byQuestion = (content: unknown) => {
  const opened = new Map<string, Obj>();
  for (const [node] of walk(componentsOf(content))) {
    if (typeof node.question_id === "string" && !opened.has(node.question_id)) opened.set(node.question_id, node);
  }
  return opened;
};

const membershipRows = (rows: readonly MapRow[]) => rows.filter(r => r.kind === "look" && isRowMembership(r.binding));
type Group = { ids: unknown[]; join: string; shown?: string };
const unchanged = (a?: Group, b?: Group) => a?.join === b?.join && same(a?.ids, b?.ids);

/** Compare ordered members, never the arbitrary token. The terminal member may have no look at all. */
function groups(content: unknown, rows: readonly MapRow[], editor = false) {
  const result = new Map<unknown, Group>(), actions = membershipRows(rows);
  if (!actions.length) return result;
  const ids = new Set([...walk(componentsOf(content))].map(([n]) => at(n, ["layout", "row"])));
  let serial = 0;
  for (const [node, path] of walk(componentsOf(content))) {
    if (result.has(node.question_id)) continue;
    const run = placementRun(siblingsAt(content, path), path.at(-1)!, editor);
    if (run.members.length < 2 || run.members.length > MAX_MEMBERS || !run.members.some(n => partLookRows(n, actions).length)) continue;
    const group: Group = { ids: run.members.map(n => n.question_id), join: run.join };
    if (!editor && run.members.some(n => !n.layout?.row)) {
      do { group.shown = "row_" + serial++; } while (ids.has(group.shown));
    }
    for (const id of group.ids) result.set(id, group);
  }
  return result;
}

function membershipEdits(before: unknown, after: unknown, rows: readonly MapRow[]) {
  const old = groups(before, rows), next = groups(after, rows, true), edits: LookEdit[] = [];
  const visited = new Set<unknown>();
  for (const [node, path] of walk(componentsOf(after))) {
    const id = node.question_id;
    if (visited.has(id) || unchanged(old.get(id), next.get(id))) continue;
    const list = siblingsAt(after, path), first = path.at(-1)!;
    let last = first;
    while (list[last + 1] && [old, next].some(m => m.get(list[last]!.question_id)?.ids.includes(list[last + 1]!.question_id))) last++;
    const affected = list.slice(first, last + 1);
    if (affected.length > MAX_MEMBERS) continue;
    for (const n of affected) visited.add(n.question_id);
    // Taking out the middle leaves the old id on two now isolated siblings.
    const removed = affected.find(n => !n.layout?.row && !next.has(n.question_id));
    const selected = removed ?? node;
    const actions = membershipRows(partLookRows(selected, rows));
    const shortcut = removed && actions.find(r => r.options.own?.[ROW] === "own");
    const row = shortcut || actions.find(r => r.look_kind === "value");
    if (!row) continue;
    const value = removed ? (shortcut || affected.length === 3 ? "own" : null) : next.get(id)?.join ?? null;
    edits.push({ row, nodePath: [...path.slice(0, -1), list.indexOf(selected)], value, editedRun: [first, last] });
  }
  return edits;
}

/** Part scope: the controls of `after` (a section content) whose old field changed from `before` (the stored
 *  content, as the editor was shown it). A node is matched by its question id; a node new in this save is compared
 *  with nothing. `resets`: the save was made from the read-back view. */
export function partLookEdits(before: unknown, after: unknown, rows: readonly MapRow[] = MAP_ROWS, resets = false, copies?: PartCopies): LookEdit[] {
  const openedOf = openedAs(before, rows, copies);
  const out: LookEdit[] = resets && membershipRows(rows).length ? membershipEdits(before, after, rows) : [];
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const { was, copied } = openedOf(node);
    const local = partLookRows(node, rows);
    if (was?.look) out.push(...removals(local, copied ? undefined : was, node, was.look, nodePath));
    const own: LookEdit[] = [], line = node.type === "CardPanel" && roleLooks(was?.look, "info_card")?.["box.border.style"], left = roleLooks(node.look, "info_card");
    // A Card's line style alone, taken out with the default Border, is no change of the settings that share the border.
    const nowLooks = line && left && left["box.border.style"] === undefined ? { ...(node.look as Obj), info_card: { ...left, "box.border.style": line } } : node.look;
    for (const { row, source } of controls(local, node)) {
      if (isRowMembership(row.binding) || staysInField(row)) continue;
      const edit = editOf(row, was, node, was?.look, nowLooks, resets, source);
      if (edit) own.push({ row, nodePath, ...edit });
    }
    out.push(...(resets && was && node.type === "CardPanel" ? cardEdits(own, local, was, node, nodePath) : own));
  }
  return out;
}

/** S2-B4: a section content as the editor is shown it (each part's shown fields set; the same object when none). */
export function partReadBack(content: unknown, rows: readonly MapRow[] = MAP_ROWS): unknown {
  let out: Obj | undefined;
  const runs = groups(content, rows);
  for (const [node, nodePath] of walk(componentsOf(content))) {
    let shown = node;
    if (isObj(node.look)) {
      const local = partLookRows(node, rows), whole = countsInField(node, local);
      shown = readBack(whole, local.filter(row => !staysInField(row)), whole.look);
    }
    const run = runs.get(node.question_id);
    if (run?.shown) {
      shown = setPath(structuredClone(shown), "layout.row", run.shown);
      if (run.join === "with_next_keep") setPath(shown, "layout.mobile", "keep");
    }
    if (shown === node) continue;
    out ??= structuredClone(content) as Obj;
    const list = nodePath.slice(0, -1).reduce<unknown>((nodes, i) => (nodes as Obj[])[i]!.children, out.components) as Obj[];
    list[nodePath.at(-1)!] = { ...shown, ...(node.children !== undefined && { children: list[nodePath.at(-1)!]!.children }) };
  }
  return out ?? content;
}

/** S2-B4: `after` without the shown fields the save sent back unchanged (the same object when none). */
export function partWithoutEchoes(before: unknown, after: Obj, rows: readonly MapRow[] = MAP_ROWS, copies?: PartCopies): Obj {
  const openedOf = openedAs(before, rows, copies);
  const old = groups(before, rows), next = groups(after, rows, true);
  let out: Obj | undefined;
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const { was, copied } = openedOf(node);
    let kept = was && isObj(was.look) ? withoutEchoes(was, node, partLookRows(copied ? node : was, rows).filter(row => !staysInField(row)), was.look) : node;
    if (Object.hasOwn(kept, "unmatched_presets")) {
      kept = { ...kept };
      delete kept.unmatched_presets;
    }
    const run = old.get(node.question_id);
    if (was && run?.shown && unchanged(run, next.get(node.question_id)) && isObj(kept.layout)) {
      const layout = { ...kept.layout };
      for (const k of ["row", "mobile"]) {
        if (isObj(was.layout) && Object.hasOwn(was.layout, k)) layout[k] = was.layout[k];
        else delete layout[k];
      }
      kept = { ...kept, layout };
      if (!was.layout && !Object.keys(layout).length) delete kept.layout;
    }
    if (kept === node) continue;
    out ??= structuredClone(after);
    const list = nodePath.slice(0, -1).reduce<unknown>((nodes, i) => (nodes as Obj[])[i]!.children, out.components) as Obj[];
    list[nodePath.at(-1)!] = { ...kept, ...(node.children !== undefined && { children: list[nodePath.at(-1)!]!.children }) };
  }
  return out ?? after;
}

/** `after` with the counting values of every part back in its field (countsInField); the same object when there is none to put back. */
export function partCountsInField(before: unknown, after: Obj, rows: readonly MapRow[] = MAP_ROWS): Obj {
  const opened = byQuestion(before);
  let out: Obj | undefined;
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const kept = isObj(node.look) ? countsInField(node, partLookRows(node, rows), opened.get(node.question_id as string)) : node;
    if (kept === node) continue;
    out ??= structuredClone(after);
    const list = siblingsAt(out, nodePath) as Obj[], i = nodePath.at(-1)!;
    list[i] = { ...kept, ...(node.children !== undefined && { children: list[i]!.children }) };
  }
  return out ?? after;
}

/** True for a number the part's own setting refuses, such as 61 where the box ends at 60. */
function refusedNumber(content: unknown, { row, value, nodePath }: LookEdit): boolean {
  const [, key, field] = /^props\.dyn\.(\w+)\.(\w+)$/.exec(typeof value === "number" ? row.binding?.path ?? "" : "") ?? [];
  const stored = key && nodePath && siblingsAt(content, nodePath)[nodePath.at(-1)!];
  if (!stored) return false;
  const node = setPath(structuredClone(stored), row.binding.path!, value) as Obj & { props: { dyn: Obj } };
  const group = dynOptionGroups().find(def => def.key === key && (def.forTypes === "*" || def.forTypes.includes(String(node.type))));
  return !!group?.validate(node.props.dyn[key], node).some(issue => issue.path === field);
}

/** The keys of the stored `looks` that go when a value of `row` takes over that no look can say: the key its choices are about (its first
 *  one), each value the last choice brought along that is still the choice's own, and a setting that excludes this one (an exact height
 *  beside a dragged one: the last hand counts), with what it brought along. A value set by hand stays, and so does one that another
 *  setting in use stands on (Alignment's margins, the box an exact width is measured on). */
function stepKeys(row: MapRow, looks: Obj | undefined, rows: readonly MapRow[]): string[] {
  const main = row.look[0], options = Object.values(row.options);
  if (!main || !looks) return [];
  const others = rows.filter(other => other.control !== row.control && other.role === row.role);
  const partners = exclusivePartners(main).filter(key => looks[key] !== undefined), rivals = others.filter(other => other.look.some(key => partners.includes(key)));
  const stoodOn = (key: string) => others.some(other => !rivals.includes(other) && ((other.look as readonly string[]).includes(key)
    || (rowKeys(other).includes(key) && looks[other.look[0]!] !== undefined)));
  const choice = options.find(option => same(option[main], looks[main])) ?? {};
  const brought = Object.entries(choice).filter(([key, value]) => key !== main && same(value, looks[key])
    && (options.some(option => Object.hasOwn(option, key) && !same(option[key], value)) || !stoodOn(key))).map(([key]) => key);
  const theirs = rivals.flatMap(rival => Object.entries(rival.companions ?? {}).filter(([key, value]) => same(value, looks[key]) && !stoodOn(key)).map(([key]) => key));
  return [...new Set([...looks[main] === undefined ? [] : [main], ...brought, ...partners, ...theirs])];
}

/** What the last choice of `row` wrote and the new one does not: it would stay and be drawn under the new choice (side by side on a computer
 *  under "One under another"). Only values that are still that choice's own, and never one that another setting of the part writes as well:
 *  nobody can tell who set it. */
function leftBehind(row: MapRow, looks: Obj | undefined, value: unknown, rows: readonly MapRow[]): string[] {
  const next = row.look_kind === "preset" ? row.options[optionKey(value)] : undefined;
  if (!looks || !next || !Object.keys(next).length) return [];
  const stored = (key: string) => rowLookKey(row, key as never) as string;
  const last = Object.values(row.options).filter(option => Object.entries(option).every(([key, own]) => same(own, looks[stored(key)])))
    .sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0] ?? {};
  const others = rows.filter(other => other.control !== row.control).flatMap(other => rowKeys(other, row.role));
  return Object.keys(last).filter(key => !Object.hasOwn(next, key)).map(stored).filter(key => !others.includes(key));
}

/** `content` with each edit written through its row (in row order: a later control wins, as the projector reads
 *  them); the same object when no edit could be planned. A refused number or bar colour stays in its old field, where
 *  the save's own check names it. Removed list items leave first, so the edits meet the list as it now is; then the list's
 *  own edits, then the rest. */
export function writePartEdits(content: Obj, edits: readonly LookEdit[], rows: readonly MapRow[] = MAP_ROWS): Obj {
  let out = content;
  const turn = (edit: LookEdit) => edit.prune ? 0 : edit.selector?.row !== undefined ? 1 : 2;
  for (const edit of [...edits].sort((a, b) => turn(a) - turn(b))) {
    const { row, value, nodePath, selector, editedRun, prune } = edit;
    if (refusedNumber(out, edit)) continue;
    if (prune && nodePath) {
      out = structuredClone(out);
      const node = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, look = mergedLooks(node.look, prune);
      if (look) node.look = look;
      else delete node.look;
      continue;
    }
    const control = { id: row.control, value, ...selector };
    let hand: Obj = {};
    if (nodePath && isObj(value) && dragged(row, siblingsAt(out, nodePath)[nodePath.at(-1)!])) {
      const was = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, gone = stepKeys(row, roleLooks(was.look, row.role), partLookRows(was, rows));
      out = structuredClone(out);
      const own = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, look = mergedLooks(own.look, { [row.role]: Object.fromEntries(gone.map(key => [key, null])) } as never);
      if (look) own.look = look;
      else delete own.look;
      hand = Object.fromEntries(["box.pad.top", "box.pad.bottom"].flatMap(key => { const pad = roleLooks(look, row.role)?.[key]; return pad === undefined ? [] : [[key, pad]]; }));
    }
    if (nodePath && !selector) {
      const was = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, looks = roleLooks(was.look, row.role), gone = leftBehind(row, looks && releasedForm(row, looks), value, partLookRows(was, rows));
      if (gone.length) {
        out = structuredClone(out);
        const own = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, look = mergedLooks(own.look, { [row.role]: Object.fromEntries(gone.map(key => [key, null])) } as never);
        if (look) own.look = look;
        else delete own.look;
      }
    }
    const node = nodePath && siblingsAt(out, nodePath)[nodePath.at(-1)!];
    const plan = (content_json: Obj) => planned({ scope: "part", targetId: "write-through", role: row.role, changes: {}, control },
      { section: { content_json }, nodePath, editedRun }, rows.map(r => withDragged(rowFor(r, node), node)));
    const bar = selector?.row !== undefined && row.binding.fields?.find(f => f.key === "box.bar_colour" && f.path === selector.path);
    if (bar) {
      out = barColour(out, nodePath!, bar.role, plan);
      continue;
    }
    const requests = plan(out);
    // A value no look can say (a height dragged to its own pixels, beside Small / Medium / Large) stays in its old field: the look
    // of the last choice goes then, or that one would be drawn instead.
    if (!requests && !selector && node && row.look_kind === "preset" && isObj(value)) {
      const look = mergedLooks(node.look, Object.fromEntries(rowRoles(row).map(role =>
        [role, Object.fromEntries(stepKeys(row, roleLooks(node.look, role), partLookRows(node, rows)).map(key => [key, null]))])));
      if (same(look, node.look)) continue;
      out = structuredClone(out);
      const own = siblingsAt(out, nodePath!)[nodePath!.at(-1)!]!;
      if (look) own.look = look;
      else delete own.look;
      continue;
    }
    const body = requests?.length === 1 ? requests[0]!.body as Obj : undefined;
    // Only the part's own fields: a plan that clears a section column keeps today's path (no such row today).
    if (body && Object.keys(body).length === 1 && isObj(body.content_json)) out = body.content_json;
    // A space above or below that was set by hand is no part of what the drag takes over: it stays.
    if (Object.keys(hand).length) {
      out = structuredClone(out);
      const own = siblingsAt(out, nodePath!)[nodePath!.at(-1)!]!;
      own.look = mergedLooks(own.look, { [row.role]: hand } as never);
    }
  }
  return out;
}

/** `content` with one bar's own colour written. The plan takes it only while "A colour per bar" is on, but the colour is kept in every
 *  mode, so it is planned with that mode lent and the part's own mode put back. */
function barColour(content: Obj, nodePath: number[], role: string, plan: (content: Obj) => LookSaveRequest[] | undefined): Obj {
  const MODE = "box.bar_colour_mode", nodeOf = (c: Obj) => siblingsAt(c, nodePath)[nodePath.at(-1)!]!;
  const was = roleLooks(nodeOf(content).look, role)?.[MODE], lent = structuredClone(content);
  setPath(nodeOf(lent), `look.${role}`, { ...roleLooks(nodeOf(lent).look, role), [MODE]: "per_bar" });
  const requests = plan(lent), body = requests?.length === 1 ? requests[0]!.body as Obj : undefined;
  if (!body || Object.keys(body).length !== 1 || !isObj(body.content_json)) return content;
  const kept = roleLooks(nodeOf(body.content_json).look, role);
  if (kept) {
    if (was === undefined) delete kept[MODE];
    else kept[MODE] = was;
  }
  return body.content_json;
}

/** A choice of `row` that has no look value ("Medium", "Centre"): saved as a look alone it reads as nothing chosen. */
export function looklessChoice(row: MapRow, value: unknown): boolean {
  const key = optionKey(value);
  return value != null && Object.hasOwn(row.options, key) && !Object.keys(row.options[key]!).length;
}

/** The frame settings with such a choice: a pick there is not the same as no pick, so they also offer "Follow the
 *  template" (inspector/render.ts). The editor sends null for it. */
export const followsTemplate = (row: MapRow): boolean => row.kind === "look" && row.binding?.owner === "frame" &&
  Object.values(row.options).some(look => !Object.keys(look).length);

/** A control's id in the words of its panel, with its group: "theme-progress/look/thickness" is "Progress thickness",
 *  "theme-header/header/show-the-header" is "Show the header". The label's help text in brackets is left out. */
export function settingName(control: string): string {
  const [entry = "", ...path] = control.split("/").map(slug => slug.replace(/-/g, " "));
  if (!path.length) return entry;
  const words = path.at(-1)!.replace(/(?<=.) (e g|from site settings|must contain|icons with) .*$/, "");
  const area = entry === "theme frame" ? path.at(-2)! : entry.replace("theme ", "");
  const name = area.split(" ").some(word => word.length > 3 && words.split(" ").includes(word)) ? words
    : words.startsWith("show the ") ? words.replace("show the ", `show the ${area} `) : `${area} ${words}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The one field of a page-frame setting that is stored as a look. A save that merely lacks it is no reset (the planner
 *  sends such frames), so the inspector sends null for a setting the person cleared (engine.ts saveOwner). Not the logo
 *  strip: its layout has a null of its own. */
export function clearedByNull(row: MapRow): string | undefined {
  if (row.kind !== "look" || row.binding?.owner !== "frame") return;
  const homes = bindingHomes(row);
  return homes.length === 1 && !homes[0]!.includes("$row") && !homes[0]!.startsWith("brand_logos.") ? homes[0] : undefined;
}

/** Takes those nulls out of the sent frame; each is an edit that also removes the funnel's stored look. */
export function takeCleared(frame: Obj, rows: readonly MapRow[] = MAP_ROWS): LookEdit[] {
  return rows.flatMap(row => {
    const segs = clearedByNull(row)?.split(".");
    if (!segs || at(frame, segs) !== null) return [];
    for (let n = segs.length; n > 0; n--) { // the field, then the groups it leaves empty
      const parent = at(frame, segs.slice(0, n - 1)) as Obj, value = parent[segs[n - 1]!];
      if (isObj(value) && Object.keys(value).length) break;
      delete parent[segs[n - 1]!];
    }
    return [{ row, value: null }];
  });
}

const frameRows = (rows: readonly MapRow[]) => rows.filter(r => r.kind === "look" && r.role !== "" && r.binding?.owner === "frame");

/** Funnel scope (S2-B3b, the frame save): the frame-owner look controls of `after` (the frame config saved) whose old
 *  field changed from `before` (the stored one, as the editor was shown it with the funnel's own looks `looks`).
 *  `cleared`: the fields a person emptied; any other missing field was only not sent. */
export function frameLookEdits(before: unknown, after: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS, cleared: readonly string[] = []): LookEdit[] {
  const local = frameRows(rows), fields = controls(local, after);
  // The planner sends a raw frame after the theme PUT. Its missing echoes are not editor resets.
  const clearing = fields.some(({ source }) => {
    if (source?.row === undefined) return false;
    const path = source.path.replace("$row", String(source.row)).split(".");
    return at(before, path) != null && at(after, path) == null;
  });
  return removals(local, before, after, looks).concat(fields.flatMap(({ row, source }) => {
    const path = row.binding && "path" in row.binding ? String(row.binding.path) : "";
    const emptied = cleared.some(c => path === c || path.startsWith(c + "."));
    const edit = editOf(row, isObj(before) ? before : {}, after, looks, looks, emptied || (!clearing && source?.row !== undefined), source);
    return edit ? [{ row, ...edit }] : [];
  }));
}

/** S2-B4: the stored frame config as the editor is shown it with the funnel's own looks (the same object when none). */
export function frameReadBack(frame: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS, unmatched?: Set<string>): Obj {
  return readBack(frame, frameRows(rows), looks, "frame", unmatched);
}

/** S2-B4: the saved frame config without the shown fields the save sent back unchanged (the same object when none). */
export function frameWithoutEchoes(before: unknown, after: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS): Obj {
  const stored = isObj(before) ? before : {};
  let out = withoutEchoes(stored, after, frameRows(rows).filter(row => !outOfForce(row, looks, stored)), looks);
  // The view leaves out a field that is out of force: a save that does not set it keeps what is stored.
  for (const row of frameRows(rows)) if (outOfForce(row, looks, stored) && !oldFieldOf(row, after)) {
    const kept = oldFieldOf(row, stored);
    if (kept) out = setPath(structuredClone(out), bindingHomes(row)[0]!, kept.stored);
  }
  return out;
}

/** The funnel's theme_json and frame config with each frame edit written through its row. A companion may also
 *  clear a field on the funnel's own theme. undefined when no edit could be planned. `kept`: the lookless choices that
 *  something below the funnel contradicts; they stay in their frame field, or the value below would show again. */
export function writeFrameEdits(funnelId: string, theme: Obj, frame: Obj, edits: readonly LookEdit[],
  rows: readonly MapRow[] = MAP_ROWS, kept: readonly LookEdit[] = []): { theme: Obj; frame: Obj } | undefined {
  let out: { theme: Obj; frame: Obj } | undefined;
  for (const edit of edits) {
    const { row, value, selector, prune } = edit;
    const current = out ?? { theme, frame };
    if (prune) {
      out = { ...current, theme: { ...current.theme, looks: mergedLooks(current.theme.looks, prune) } };
      if (!out.theme.looks) delete out.theme.looks;
      continue;
    }
    const control = { id: row.control, value, ...selector };
    const requests = planned({ scope: "funnel", targetId: funnelId, role: row.role, changes: {}, control }, current, rows);
    if (!requests && selector?.row !== undefined) throw new Error("Choose a valid setting for an existing frame item.");
    const body = requests?.[0]?.body as Obj | undefined;
    if (!body) continue;
    const cleared = requests!.find(r => r.url.endsWith("/frame"))?.body as Obj | undefined;
    let next: Obj;
    if (isObj(body.theme_json)) next = body.theme_json;
    else if (isObj(body.looks)) {
      next = { ...current.theme };
      if (isObj(body.dyn)) next.dyn = { ...(isObj(next.dyn) ? next.dyn : {}), ...body.dyn };
      const merged = mergedLooks(current.theme.looks, body.looks as Parameters<typeof mergedLooks>[1]);
      if (merged) next.looks = merged;
      else delete next.looks;
    } else continue;
    // The frame's own settings know one value for every width: the pick also takes the value stored for one width.
    const widths = row.look.flatMap(key => widthsUnder(row.role, key));
    if (widths.length) {
      const looks = mergedLooks(next.looks, { [row.role]: Object.fromEntries(widths.map(key => [key, null])) });
      next = { ...next, looks };
      if (!looks) delete next.looks;
    }
    out = { theme: next, frame: isObj(cleared?.frame_config_json) ? cleared.frame_config_json : current.frame };
    if (kept.includes(edit)) out.frame = setPath(structuredClone(out.frame), bindingHomes(row)[0]!, value);
  }
  return out;
}

/** The requests of a plan, or undefined when the planner refuses it (today's path for that control). */
function planned(change: LookChange, current: unknown, rows: readonly MapRow[]): LookSaveRequest[] | undefined {
  try {
    return saveLooks([change], { scope: change.scope, current, rows, dryRun: true }).requests;
  } catch {
    return undefined;
  }
}
