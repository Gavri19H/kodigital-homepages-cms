// Pure adapter (no fs, no DOM; Worker-safe): a measured proposal -> look-shape v1 stored keys and values.
// Every measurement-to-v1 mapping lives in TABLE below. Anything it cannot convert lands in `unmapped`, with a reason.
import { THEME_RECORD_FONT_NAMES } from "../../../public/leadgen/designs/theme";
import { buttonSettings, localMeasurement, propose } from "./propose";
import { lookIssue } from "./proposal-schema";
import { declareElements, lookSources, effectiveLook } from "../../../public/leadgen/look/index";
import type { RoleId, StoredLooks } from "../../../public/leadgen/look/index";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { locatePart } from "./save-plan";
import type { Exception, LookShape, LookValue, Observation, PartLook, Proposal, ProposalV1, Rule, Unmapped } from "./types";

type Pairs = [string, LookValue][];
/** Converts one measured value to stored (key, value) pairs, or returns why it cannot. */
type Conv = (v: string) => Pairs | string;

// ---- value readers (formats written by the measurement capture) ----
const PX = /^(-?\d+(?:\.\d+)?)px$/;
const px = (v: string): number | null => { const m = PX.exec(v); return m ? Math.round(Number(m[1])) : v === "0" ? 0 : null; };
/** "#rrggbb", "#rrggbb@0.5" (alpha) or "none" (no paint) -> "#RRGGBB[AA]". */
function colour(v: string): string | null {
  if (v === "none") return "#00000000";
  const m = /^#([0-9a-f]{6})(?:@([0-9.]+))?$/i.exec(v);
  if (!m) return null;
  const a = m[2] === undefined ? "" : Math.round(Number(m[2]) * 255).toString(16).padStart(2, "0");
  return `#${m[1]}${a}`.toUpperCase();
}
const one = (key: string, x: LookValue | null, why: string): Pairs | string => (x === null ? why : [[key, x]]);
const pick = (key: string, map: Record<string, LookValue>, why: string): Conv => (v) => one(key, map[v] ?? null, why);

/** "1/1/1/1 solid #DDDDDD" (one width, one colour) -> width, style, colour. */
function border(v: string): { width: number; style: string; colour: string } | string {
  const m = /^([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+) (\S+) (\S+)$/.exec(v);
  const c = m ? colour(m[6] ?? "") : null;
  if (!m || !c || new Set(m.slice(1, 5)).size > 1) return "border differs by side";
  return { width: Math.round(Number(m[1])), style: m[5] ?? "", colour: c };
}
/** "#000000@0.1 0px 4px 12px 0px" (one outer shadow) -> parts. r3: layers that draw nothing (colour none or fully clear)
 *  are dropped: one visible layer is that shadow, none is no shadow; two visible layers stay unstored. */
function shadow(v: string): { x: number; y: number; blur: number; spread: number; colour: string } | string {
  if (v === "none") return { x: 0, y: 0, blur: 0, spread: 0, colour: "#00000000" };
  const layers = v.split(/,\s*(?![^(]*\))/);
  if (layers.length > 1) {
    const seen = layers.filter((l) => !/^#[0-9A-F]{6}00$/.test(colour(l.trim().split(" ")[0] ?? "") ?? ""));
    return seen.length === 0 ? shadow("none") : seen.length === 1 ? shadow(seen[0]!.trim()) : "inset, layered or cut-off shadow";
  }
  const m = /^(\S+) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px$/.exec(v);
  const c = m ? colour(m[1] ?? "") : null;
  if (!m || !c) return "inset, layered or cut-off shadow";
  const [x, y, blur, spread] = m.slice(2, 6).map((n) => Math.round(Number(n))) as [number, number, number, number];
  return { x, y, blur, spread, colour: c };
}
/** "12px" | "50%" | "12px/0px/12px/0px" (distinct values only) -> corner keys. */
const corners: Conv = (v) => {
  const n = v.split("/").map((s) => (/%$/.test(s) ? (parseFloat(s) >= 50 ? 999 : null) : px(s))).map((x) => (x !== null && x >= 999 ? 999 : x));
  if (n.some((x) => x === null)) return "percent or oval corners";
  if (n.length === 1) return [["box.corners.all", n[0] as number]];
  if (n.length === 4) return (["tl", "tr", "br", "bl"] as const).map((k, i) => [`box.corners.${k}`, n[i] as number]);
  return "corners differ but the measure kept only the distinct values";
};
const pad: Conv = (v) => {
  const n = v === "0" ? [0, 0, 0, 0] : v.split("/").map(Number);
  if (n.length !== 4 || n.some((x) => !Number.isFinite(x))) return "padding not t/r/b/l";
  return (["top", "right", "bottom", "left"] as const).map((k, i) => [`box.pad.${k}`, Math.round(n[i] as number)]);
};
const sizePx = (key: string): Conv => (v) => { const n = px(v); return one(key, n === null ? null : `${n}px`, "not a pixel size"); };
/** r3: a stored height also sets the same minimum height (a section's own minimum would otherwise beat it). */
const height = (n: number): Pairs => [["size.height", `${n}px`], ["size.min_height", n]];
const pxKey = (key: string): Conv => (v) => one(key, px(v), "not a pixel size");
const colourKey = (key: string): Conv => (v) => one(key, colour(v), "gradient or picture, not one colour");

function readEntrance(v: string) {
  if (v === "no movement") return null;
  if (v.startsWith("moved with its list ")) return "the list moved as one block (a layout change), not an entrance";
  const m = /^(fade-in |fade-out )?(slide (-?\d+)px )?(sideways -?\d+px )?(\d+)→(\d+)ms$/.exec(v);
  if (!m) return "motion not readable";
  if (m[1] === "fade-out " || m[4]) return "fade-out or sideways entry has no v1 value (CONTRACT §22 X13)";
  if (!m[1] && !m[2]) return null;
  const start = Number(m[5]), stop = Number(m[6]);
  // r4 B6: a slide over 0 ms (between two sampled frames) is the element moved by a layout change, not an entrance
  if (m[2] && !m[1] && stop === start) return "moved in one jump (a layout change), not an entrance";
  return { start, stop, distance: m[2] ? Number(m[3]) : undefined };
}

function motionIn(v: string): Pairs | string {
  const entry = readEntrance(v);
  if (typeof entry === "string") return entry;
  if (!entry) return [["motion.in.type", "none"]];
  const { start: delay, stop, distance } = entry;
  const out: Pairs = [["motion.in.type", distance === undefined ? "fade" : "slide"]];
  if (distance !== undefined) out.push(["motion.in.distance", distance]);
  out.push(["motion.in.delay_ms", delay], ["motion.in.duration_ms", stop - delay]);
  return out;
}

// observePair times changes of matched, settled elements from load or the previous tap.
// Rebase both endpoints before grouping. Equal capture times can mean different delays on two cards.
function relativeEntrances(p: Proposal, obs: Observation[]): { proposal: Proposal; rows: Observation[] } {
  const enter = (x: { prop: string }) => x.prop === "motion.enter";
  const card = (x: Observation) => `${x.origCard}\u0000${x.width}`;
  const times = /(\d+)→(\d+)ms$/;
  const firstPaint = new Map<string, number>();
  let widest = 0;
  for (const x of obs) {
    widest = Math.max(widest, x.width);
    if (!enter(x)) continue;
    const m = times.exec(x.orig);
    if (m) firstPaint.set(card(x), Math.min(firstPaint.get(card(x)) ?? Infinity, Number(m[1])));
  }
  if (!firstPaint.size) return { proposal: p, rows: obs };

  // Keep the original visibility decision. Only rows covered by a rule or listed as
  // exceptions can become part overrides when the relative times differ.
  const rules = p.rules.filter(enter);
  const values = new Map(rules.map(r => [`${r.width}\u0000${r.role}`, r.value]));
  const key = (x: Observation | Exception, item?: string) => "card" in x
    ? [x.card, x.width, x.role, x.value, x.item].join("\u0000")
    : [x.origCard, x.width, x.role, x.orig, item].join("\u0000");
  const listed = new Set(p.exceptions.filter(enter).map(e => key(e)));
  const eligible = new Set<string>();
  const rows = obs.map(x => {
    if (!enter(x)) return x;
    const entry = readEntrance(x.orig);
    const origin = firstPaint.get(card(x)) ?? 0;
    // Keep the measured description intact for unsupported entries reported in unmapped.
    const orig = typeof entry === "string" ? x.orig : !entry ? "no movement"
      : x.orig.replace(times, `${entry.start - origin}→${entry.stop - origin}ms`);
    const row = { ...x, orig };
    const rule = (x.width === widest ? values.get(`desktop\u0000${x.role}`) : undefined) ?? values.get(`all\u0000${x.role}`);
    const item = x.item ?? x.el;
    if (x.orig === rule || listed.has(key(x)) || listed.has(key(x, item))) {
      eligible.add(key(row));
      eligible.add(key(row, item));
    }
    return row;
  });
  // Filter after grouping so a relative time equal to the other page's raw time cannot create an exception.
  const motion = propose(rows.filter(enter), { visible: () => true });
  // The proposer sees only motion rows here. The full run may have measured movement only on desktop.
  if (rules.every(r => r.width === "desktop")) for (const r of motion.rules) r.width = "desktop";
  return {
    proposal: {
      rules: [...p.rules.filter(r => !enter(r)), ...motion.rules],
      exceptions: [...p.exceptions.filter(e => !enter(e)), ...motion.exceptions.filter(e => eligible.has(key(e)))],
    },
    rows,
  };
}

/** The one mapping table. roles: measured element -> v1 role ([box role, text role] when one element is both; {prop: role} for page/column).
 *  props: measured property -> stored keys. `desktop` = the value only exists on wide pages, so it is always stored as key@desktop. */
export const TABLE: {
  roles: Record<string, string | [string, string] | Record<string, string>>;
  props: Record<string, { conv: Conv; desktop?: true }>;
} = {
  roles: {
    headline: "headline", "sub-line": "sub_line", "body text": "body_text", "helper text": "helper_text", "legal text": "legal_text",
    highlight: "highlight", "highlight number": "big_number", chip: "chip",
    "answer card": "answer_card", "answer card+text": ["answer_card", "answer_text"], "answer text": "answer_text",
    "answer icon/picture": "answer_picture", "answer tick/circle": "answer_tick",
    button: "button", "button+text": ["button", "button_text"], "button text": "button_text",
    input: "input", "unit switch": "unit_switch", "input label": "field_label", "question label": "field_label",
    "info card": "info_card", "info card text": "info_card_text", "group box": "group_box", picture: "picture",
    "chart/scale/tab label": "chart_label", "chart drawing": "chart_drawing", "review card": "review_card", "review text": "review_text",
    "progress row": "progress_row", "progress track": "progress_track", "progress fill": "progress_fill",
    // X34: alignment and font sit on the band (they pass down to the labels); colour, size, case and spacing on
    // progress_label (picked = the active step); weight has no key (X35: the script keeps 700/500)
    "progress label": {
      "text.align": "progress_row", "text.font": "progress_row", "space.above": "progress_row",
      "text.colour": "progress_label", "state.picked.text": "progress_label", "text.size": "progress_label", "text.case": "progress_label", "text.letter-spacing": "progress_label", "text.line-height": "progress_label", // X46
    }, "header row": "header_row", "header text": "header_row",
    "page/column": { "page.bg": "page", "column.box": "column", "column.padding-x": "column" }, "pinned rows": "pinned_bar", toast: "popup", timer: "big_number",
  },
  props: {
    // Text size keeps half pixels (shape step 0.5): 14.5px must not round to 15.
    "text.size": { conv: (v) => { const m = PX.exec(v); return one("text.size", m ? Math.round(Number(m[1]) * 2) / 2 : null, "not a pixel size"); } },
    "text.weight": { conv: (v) => one("text.weight", /^\d+$/.test(v) ? Number(v) : null, "weight not a number") },
    "text.font": { conv: (v) => { const f = fontName(v); return f ? [["text.font", f]] : "font not in the CMS font list"; } },
    "text.colour": { conv: colourKey("text.colour") },
    "text.letter-spacing": { conv: (v) => { const n = v === "normal" ? 0 : PX.test(v) ? parseFloat(v) : null; return one("text.letter_spacing", n === null ? null : Math.round(n * 10) / 10, "not a pixel spacing"); } },
    "text.line-height": { conv: (v) => { if (/^\d+(\.\d+)?x$/.test(v)) return [["text.line_height", v]]; const n = px(v); return one("text.line_height", n === null ? null : `${n}px`, "\"normal\" line height has no v1 value"); } },
    "text.case": { conv: pick("text.case", { uppercase: "upper", lowercase: "lower", capitalize: "title", none: "none" }, "case not in the list") },
    "text.align": { conv: pick("text.align", { left: "left", center: "center", right: "right", justify: "justify" }, "alignment not in the list") },
    "text.italic": { conv: pick("text.italic", { italic: true, oblique: true, normal: false }, "style not italic/normal") },
    "text.decoration": { conv: pick("text.decoration", { none: "none", underline: "underline", "line-through": "strike" }, "decoration not in the list") },
    "box.fill": { conv: colourKey("box.fill.colour") },
    "fade.height": { conv: pxKey("box.overlay.height") },
    "fade.stop": { conv: pxKey("box.overlay.stop") },
    "toast.above": { conv: pxKey("place.above") },
    "toast.below": { conv: pxKey("place.below") },
    "box.border": { conv: (v) => { if (v === "none") return [["box.border.style", "none"]]; const b = border(v); return typeof b === "string" ? b : [["box.border.width", b.width], ["box.border.style", b.style], ["box.border.colour", b.colour]]; } },
    "box.corners": { conv: corners },
    "picture.corners": { conv: corners },
    "box.shadow": { conv: (v) => { const s = shadow(v); return typeof s === "string" ? s : [["box.shadow.x", s.x], ["box.shadow.y", s.y], ["box.shadow.blur", s.blur], ["box.shadow.spread", s.spread], ["box.shadow.colour", s.colour]]; } },
    "box.padding": { conv: pad },
    "box.width": { conv: sizePx("size.width") },
    "box.height": { conv: (v) => { const n = px(v); return n === null ? "not a pixel size" : height(n); } },
    "picture.size": { conv: (v) => { const m = /^(\d+|fill)x(\d+)$/.exec(v); return m ? [["size.width", m[1] === "fill" ? "fill" : `${m[1]}px`], ...height(Number(m[2]))] : "size not WxH"; } },
    "circle.variant": { conv: pick("place.variant", { list: "list" }, "not a circle list") },
    "circle.side": { conv: pick("place.order", { left: "before", right: "after" }, "not a circle side") },
    "circle.size": { conv: (v) => { const n = px(v); return n === null ? "not a pixel size" : [["size.width", `${n}px`], ["size.height", `${n}px`]]; } },
    "sheet.width": { conv: sizePx("size.width") },
    "sheet.padding": { conv: pad },
    "sheet.above": { conv: pxKey("place.above") },
    "space.above": { conv: pxKey("place.above") },
    // a frame band's distance from the page top (it is the first thing on the page): its place above
    "band.top": { conv: pxKey("place.above") },
    "space.first-top": { conv: pxKey("place.above") },
    "page.bg": { conv: colourKey("box.fill.colour") },
    // The original draws no box here: no fill, no border, no shadow (a frame band our frame would otherwise fill).
    "box.presence": { conv: (v) => (v === "no box" ? [["box.fill.colour", "#00000000"], ["box.border.style", "none"], ["box.shadow.colour", "#00000000"]] : "a box is drawn: its values come from box.*") },
    // A box's children: row (alignment, sideways gap) or stack.
    "inner.layout": { conv: pick("place.layout", { row: "row", stack: "stack" }, "not row or stack") },
    "inner.align": { conv: pick("place.align", { center: "center", start: "start", end: "end" }, "children aligned unevenly") },
    "inner.gap": { conv: pxKey("place.gap") },
    // Column box to its leftmost / rightmost endpoints ("right/left"), desktop only (the phone page has no column box).
    "column.padding-x": { desktop: true, conv: (v) => { const n = v.split("/").map(Number); return n.length === 2 && n.every(Number.isFinite) ? [["box.pad.right", n[0]!], ["box.pad.left", n[1]!]] : "no column box"; } },
    "column.box": { desktop: true, conv: (v) => { const m = /^(\d+)px wide at x-?\d+ (\S+)/.exec(v); const c = m ? colour(m[2] ?? "") : null; return m ? [["size.max_width", Number(m[1])], ...(c ? ([["box.fill.colour", c]] as Pairs) : [])] : "no column box"; } },
    "state.off": { conv: v => colourKey("state.off.fill")(v.split(" text ")[0]!) },
    "state.hover.fill": { conv: colourKey("state.hover.fill") },
    "state.picked.fill": { conv: colourKey("state.picked.fill") },
    "state.picked.border": { conv: (v) => { if (v === "none") return [["state.picked.border_width", 0]]; const b = border(v); return typeof b === "string" ? b : [["state.picked.border_colour", b.colour], ["state.picked.border_width", b.width]]; } },
    "state.picked.shadow": { conv: (v) => { if (v === "none") return [["state.picked.shadow", "none"]]; const s = shadow(v); return typeof s === "string" ? s : [["state.picked.shadow", s]]; } },
    "state.picked.text": { conv: colourKey("state.picked.text_colour") },
    // r4 B3: a picked transform that is a pure scale. X61: no transform is scale 1 (stored, so one card type's scale never
    // becomes the theme's for cards that measured none)
    "state.picked.tf": { conv: (v) => { if (v === "" || v === "none") return [["state.picked.scale", 1]]; const m = /^matrix\(([\d.]+), 0, 0, ([\d.]+), 0, 0\)$/.exec(v); return m && m[1] === m[2] ? [["state.picked.scale", Number(m[1])]] : "transform other than a scale"; } },
    "motion.enter": { conv: motionIn },
  },
};

/** Measured font family (lower-cased, maybe a stack) → the CMS font name, or undefined when the CMS has no such font. */
const fontName = (v: string): string | undefined => {
  const first = v.split(",")[0]!.trim().replace(/^["']|["']$/g, "").toLowerCase();
  return (THEME_RECORD_FONT_NAMES as readonly string[]).find((n) => n.toLowerCase() === first);
};
const AFTER = "space.above_after.";
const FRAME_ROLES = new Set(["page", "column", "header_row", "progress_row", "pinned_bar", "popup", "footer_row"]);
const BELOW = / \(below (.+)\)$/;
const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const same = (a: LookValue | undefined, b: LookValue | undefined) => JSON.stringify(a) === JSON.stringify(b);
const elOf = (role: string) => role.replace(BELOW, "").split(" › ").slice(1).join(" › ");

/** v1 role of a measured element for one property (undefined = no v1 role). */
function v1Role(el: string, prop: string): string | undefined {
  const r = TABLE.roles[el];
  if (typeof r === "string" || r === undefined) return r;
  if (Array.isArray(r)) return prop.startsWith("text.") ? r[1] : r[0];
  return r[prop];
}

/** (v1 role, stored pairs, desktop-only) for one measured (role, prop, value), or why not. */
function convert(role: string, prop: string, value: string, shape: LookShape): { role: string; pairs: Pairs; desktop: boolean } | string {
  const el = elOf(role);
  const v1 = v1Role(el, prop);
  if (!v1) return typeof TABLE.roles[el] === "object" && !Array.isArray(TABLE.roles[el]) ? `"${el}" ${prop} has no key yet` : `no v1 role for "${el}"`;
  if ((v1 === "button_text" || v1 === "info_card_text") && (prop === "space.above" || prop.startsWith(AFTER)))
    return "the surrounding box owns this gap";
  if (prop === "state.hover.fill" && v1 !== "button") return "hover fill only measured for buttons";
  if (!shape.roles.some((r) => r.id === v1)) return "role not in shape";
  if (prop.startsWith(AFTER)) {
    const before = v1Role(prop.slice(AFTER.length), "space.above");
    const n = px(value);
    if (!before) return `no v1 role for preceding "${prop.slice(AFTER.length)}"`;
    return n === null ? "not a pixel size" : { role: v1, pairs: [[`place.above_after.${before}`, n]], desktop: false };
  }
  const row = TABLE.props[prop];
  if (!row) return "no v1 key for this property";
  const conv = row.conv(value);
  // r3: the minimum height goes with a stored height only where the shape has that key
  const pairs = typeof conv === "string" ? conv : conv.filter(([k]) => k !== "size.min_height" || shape.values[k] !== undefined);
  return typeof pairs === "string" ? pairs : { role: v1, pairs, desktop: !!row.desktop };
}

type Loc = { section: string; partType: string; partIndex: number };
type Slot = { base: Omit<PartLook, "value">; phone?: LookValue; desk?: LookValue; src: Exception };

// Historical DOM order can omit hidden siblings. Count same-type parts in stored
// pre-order (as locatePart does), including the ones that did not render.
function storedParts(content: unknown, partType: string) {
  const parts: { props?: { role?: string } }[] = [];
  const byId = new Map<string, number | undefined>();
  const visit = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (node?.type === partType) {
        const id = node.question_id;
        if (id) byId.set(id, byId.has(id) ? undefined : parts.length);
        parts.push(node);
      }
      visit(node?.children);
    }
  };
  visit((content as { components?: unknown } | undefined)?.components);
  return { parts, byId };
}

type ObservedPart = Observation & { questionId?: string; inferred?: boolean };

/** Resolve the element before voting. Renaming an already chosen rule would
 * keep the sizes and exceptions of other variants mixed into its value. */
function locatedRoles(p: Proposal, obs: ObservedPart[], content?: Record<string, unknown>) {
  const sections = new Map<string, ReturnType<typeof storedParts>>();
  const original = new Map<Observation, Observation>();
  const group = (x: Observation) => x.section + "\u0000" + x.partType;
  const position = (x: Observation) => group(x) + "\u0000" + x.partIndex;
  const unstable = new Set<string>(), marked = new Set<string>();
  // Hidden siblings can shift DOM order between captures. Keep the measurements
  // for theme votes, but only a stored marker can locate a part in a shifting group.
  if (!content) {
    const indexById = new Map<string, number>(), idByIndex = new Map<string, string>();
    for (const x of obs) {
      if (!x.section || x.partIndex === undefined || (x.partType !== "TextBlock" && x.partType !== "ContinueButton")) continue;
      const at = position(x);
      if (x.questionId) {
        const id = group(x) + "\u0000" + x.questionId;
        if ((indexById.has(id) && indexById.get(id) !== x.partIndex) ||
            (idByIndex.has(at) && idByIndex.get(at) !== x.questionId)) unstable.add(group(x));
        indexById.set(id, x.partIndex);
        idByIndex.set(at, x.questionId);
      } else if (!x.inferred) marked.add(at);
    }
  }
  const rows = obs.map(x => {
    const before = elOf(x.role);
    let el = before, partIndex = x.partIndex;
    if (!content && (x.questionId || x.inferred) && (unstable.has(group(x)) || marked.has(position(x))))
      return { ...x, partIndex: undefined };
    if (before === "answer icon/picture" && (x.partType === "MultiChoiceCardGroup" || (!x.partType && x.part === "part-multi-select"))) {
      el = "answer other picture";
    } else if (content && x.section && (x.partType === "TextBlock" || x.partType === "ContinueButton")) {
      const key = group(x);
      if (!sections.has(key)) sections.set(key, storedParts(content[x.section], x.partType));
      const { parts, byId } = sections.get(key)!;
      if (x.questionId) partIndex = byId.get(x.questionId);
      else if (x.inferred && (parts.length !== 1 || partIndex !== 0)) partIndex = undefined;
      const node = partIndex === undefined ? undefined : parts[partIndex];
      if (node && x.partType === "TextBlock" && /^(headline|chip|body text)$/.test(before)) {
        // renderTextBlock defaults to heading. Leave helper, legal, badges and inline runs alone.
        const role = node.props?.role;
        if (role === "body") el = "body text";
        else if (role === "category_label") el = "chip";
        else if (!["helper", "legal", "reassurance", "secure_badge"].includes(role ?? "")) el = "headline";
        if (x.inferred && el !== before) return { ...x, partIndex: undefined };
      }
    }
    if (el === before) return partIndex === x.partIndex ? x : { ...x, partIndex };
    const row = { ...x, partIndex, el, role: x.role.replace(" › " + before, " › " + el) };
    original.set(row, x);
    return row;
  });
  if (!original.size) return { proposal: p, rows };
  const roles = new Set([...original].flatMap(([row, x]) => [row.role.replace(BELOW, ""), x.role.replace(BELOW, "")]));
  const affected = (x: { role: string }) => roles.has(x.role.replace(BELOW, ""));

  // As for relativeEntrances, only rows covered by the original rule or
  // listed as exceptions are eligible for a new local exception.
  const widest = obs.reduce((w, x) => Math.max(w, x.width), 0);
  const rules = new Map(p.rules.filter(affected).map(r => [[r.role, r.prop, r.width].join("\u0000"), r.value]));
  const listed = new Set(p.exceptions.filter(affected).map(e => [e.card, e.width, e.role, e.prop, e.value, e.item].join("\u0000")));
  const visible = (row: Observation) => {
    const x = original.get(row) ?? row, role = x.role.replace(BELOW, "");
    const props = x.prop === "space.above" ? [x.prop, AFTER + (BELOW.exec(x.role)?.[1] ?? "none")] : [x.prop];
    return props.some(prop => {
      const desktop = x.width === widest ? rules.get([role, prop, "desktop"].join("\u0000")) : undefined;
      return x.orig === (desktop ?? rules.get([role, prop, "all"].join("\u0000"))) ||
        [undefined, x.item ?? x.el].some(item => listed.has([x.origCard, x.width, role, prop, x.orig, item].join("\u0000")));
    });
  };
  // The full run can have a phone capture without any of these roles.
  const phoneW = obs.reduce((w, x) => Math.min(w, x.width), Infinity);
  const revised = propose(rows.filter(affected), { visible, phoneW });
  return {
    proposal: {
      rules: [...p.rules.filter(r => !affected(r)), ...revised.rules],
      exceptions: [...p.exceptions.filter(e => !affected(e)), ...revised.exceptions],
    },
    rows,
  };
}

/** A value measured once for the whole page (e.g. text smoothing set on body), with the run it came from. */
export interface PageFact { role: string; key: string; value: LookValue; source: string }

export function toV1(
  proposal: Proposal,
  observations: Observation[],
  o: { funnel: string; shape: LookShape; roles?: string[]; cards?: string[]; rulesOnly?: boolean; facts?: PageFact[]; content?: Record<string, unknown> },
): ProposalV1 & { buttonSettings?: ReturnType<typeof buttonSettings> } {
  const located = locatedRoles(proposal, observations, o.content);
  const { proposal: p, rows: obs } = relativeEntrances(located.proposal, located.rows);
  const { shape } = o;
  const suffix = shape.desktop.suffix;
  const keepRole = (r: string | undefined) => !o.roles || (r !== undefined && o.roles.includes(r));
  // These are per-ContinueButton content suggestions, outside the v1 look keys.
  const settings = o.rulesOnly || !(keepRole("button") || keepRole("pinned_bar")) ? []
    : buttonSettings(o.cards ? obs.filter(x => o.cards!.includes(x.origCard)) : obs)
      .filter(x => !o.content || locatePart({ content_json: o.content[x.section] }, x.partType, x.partIndex));
  const unm = new Map<string, Unmapped>();
  const miss = (x: Rule | Exception, where: Unmapped["where"], reason: string, v1?: string) => {
    if (o.roles && !keepRole(v1)) return;
    const k = [x.role, x.prop, x.value, where, reason].join("\u0000");
    const u = unm.get(k);
    if (u) u.n += 1;
    else unm.set(k, { role: x.role, prop: x.prop, value: x.value, where, reason, n: 1 });
  };
  /** Converted pairs that pass the shape; the rest go to unmapped. */
  const good = (x: Rule | Exception, where: Unmapped["where"]) => {
    const c = convert(x.role, x.prop, x.value, shape);
    if (typeof c === "string") return miss(x, where, c, v1Role(elOf(x.role), x.prop)), null;
    if (!keepRole(c.role)) return null;
    const pairs = c.pairs.filter(([k, v]) => { const i = lookIssue(c.role, k, v, shape); return i ? (miss(x, where, i, c.role), false) : true; });
    // A visual's width, height and minimum describe one measured rectangle.
    if (x.prop === "picture.size" && localMeasurement(x.role, x.prop) && pairs.length !== c.pairs.length) return null;
    return { ...c, pairs };
  };

  // Theme: one key per rule; "desktop" rules (and desktop-only props) get the suffix.
  // Two measured roles can land on one v1 key: the rule that covers more rows wins, the other goes to unmapped.
  const theme: Record<string, Record<string, LookValue>> = {};
  const src = new Map<string, string>(); // "<v1 role>.<key without @desktop>" -> measured role that set it first
  const by = new Map<string, string>(); // same key -> "<measured role> <measured prop>" that owns it at every width
  // X45: a line-height rule covering under half its own rows (its role's values scatter) never owns a key shared with
  // one that agrees (ponytail: line height only; other keys keep "more rows wins" until G2 reviews what it would move)
  const agrees = (r: Rule) => (r.prop !== "text.line-height" || r.covered * 2 >= r.of ? 1 : 0);
  const typed = new Map<Rule, { why: string; v1: string }>(); // rules that lost a shared key: their cards are not drawn by the theme
  const rules = [...p.rules].sort((a, b) => agrees(b) - agrees(a) || b.covered - a.covered || cmp(a.role, b.role) || cmp(a.prop, b.prop) || cmp(a.width, b.width));
  // r2 (test 7's box rule, counted over the v1 role): a box measured on under half of the cards its v1 role is measured on
  // is one kind's box (e.g. one question type's answer words drawn on a band): that kind's parts keep it, not the theme
  const v1Cards = new Map<string, Set<string>>(); // v1 role -> cards it is measured on
  const measured = new Map<string, Set<string>>(); // "<v1 role>\0<prop>" -> cards where any measured role measured it
  const widths = [...new Set((obs.length ? obs.filter(x => !x.prop.startsWith("pin.")) : p.exceptions).map((x) => x.width))].sort((a, b) => a - b);
  const phoneW = widths[0];
  const deskW = widths.length > 1 ? widths[widths.length - 1] : undefined;
  // A button without a confirmed change must not inherit another button's hover fill.
  const partKey = (x: Partial<Loc>) => [x.section, x.partType, x.partIndex].join("\u0000");
  const probe = (x: Observation) => [x.origCard, x.width, partKey(x)].join("\u0000");
  const changed = new Set(obs.filter(x => x.prop === "state.hover.fill").map(probe));
  const unconfirmed = new Map<number, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, v: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
  for (const x of obs) {
    const button = (x.prop === "state.hover" && x.item === "button") || (x.partType === "ContinueButton" && x.partIndex !== undefined);
    if (button && !changed.has(probe(x))) {
      if (!unconfirmed.has(x.width)) unconfirmed.set(x.width, new Set());
      unconfirmed.get(x.width)!.add(x.partIndex === undefined ? x.origCard : partKey(x));
    }
    for (const r of new Set([v1Role(elOf(x.role), "box.fill"), v1Role(elOf(x.role), "text.colour")])) if (r) add(v1Cards, r, x.origCard);
    const v = v1Role(elOf(x.role), x.prop);
    if (v) add(measured, `${v}\u0000${x.prop}`, x.origCard);
  }
  const unconfirmedDesktop = deskW === undefined ? undefined : unconfirmed.get(deskW);
  for (const r of rules) {
    const c = good(r, "rule");
    if (!c) continue;
    const seen = measured.get(`${c.role}\u0000${r.prop}`)?.size ?? 0, all = v1Cards.get(c.role)?.size ?? 0;
    const localHover = r.prop === "state.hover.fill" && c.role === "button" &&
      (r.width === "desktop" ? !!unconfirmedDesktop : unconfirmed.size > 0);
    if (localHover || (/^box\.|^state\.\w+\.(fill|border|shadow)$/.test(r.prop) && seen * 2 < all)) {
      const why = localHover ? "another button has no confirmed hover fill change"
        : `a box measured on ${seen} of the ${all} cards of ${c.role}: one kind's box, not the theme's`;
      if (!o.rulesOnly) typed.set(r, { why, v1: c.role }); else miss(r, "rule", why, c.role);
      continue;
    }
    for (const [k, v] of c.pairs) {
      const key = r.width === "desktop" || c.desktop ? k + suffix : k;
      const t = (theme[c.role] ??= {});
      // Two measured roles on one v1 key: the one covering more rows owns the key at every width, so a desktop-only
      // rule of the smaller role never overrides the bigger role's value on desktop.
      // (owner = measured role + measured property: two measured kinds can name one key, e.g. place.above_after.progress_row)
      const owner = by.get(`${c.role}.${k}`);
      // (a band's "no box" and its measured box at another width are one element: not two owners)
      const presence = owner !== undefined && owner.startsWith(r.role + " ") && [owner.slice(r.role.length + 1), r.prop].includes("box.presence") && !(key in t);
      if (owner !== undefined && owner !== `${r.role} ${r.prop}` && !presence) {
        // r2: another measured role keeps the theme key (any question type); the cards whose own value the page then does
        // not draw get it as "different here" on their parts
        const why = `${c.role}.${k} is set from another measurement (${owner})`;
        if (!same(t[key] ?? t[k], v)) {
          if (!o.rulesOnly) typed.set(r, { why, v1: c.role });
          else miss(r, "rule", why, c.role);
          // motionIn emits type first. A losing entrance cannot supply timing or distance to the winner.
          if (r.prop === "motion.enter") break;
        }
      }
      else if (key in t && !same(t[key], v)) miss(r, "rule", `${c.role}.${key} already set by another rule`, c.role);
      else { t[key] = v; src.set(`${c.role}.${k}`, r.role); by.set(`${c.role}.${k}`, `${r.role} ${r.prop}`); }
      // A card's picked/hover text colour is the colour of the words inside it: the words (answer_text) carry their
      // own colour, so they need the state colour too, or they keep their settled colour on the state fill.
      if (c.role === "answer_card" && /^state\.\w+\.text_colour$/.test(k)) (theme["answer_text"] ??= {})[key] ??= v;
    }
  }

  bottomPadToGap(theme, suffix);

  // Parts: one "different here" per located part; phone value = key, desktop value = key@desktop.
  const byCard = new Map<string, Observation[]>();
  for (const x of obs) {
    const k = `${x.origCard}\u0000${x.width}`;
    byCard.set(k, [...(byCard.get(k) ?? []), x]);
  }
  const locate = (e: Exception): Loc[] => {
    const after = e.prop.startsWith(AFTER) ? e.prop.slice(AFTER.length) : null;
    const locs = new Map<string, Loc>();
    const conflicts = new Set<string>();
    for (const x of byCard.get(`${e.card}\u0000${e.width}`) ?? []) {
      const kind = BELOW.exec(x.role)?.[1] ?? "none";
      const propOk = after !== null ? x.prop === "space.above" && kind === after : x.prop === e.prop;
      if (!propOk || x.role.replace(BELOW, "") !== e.role) continue;
      if (e.item !== undefined && (x.item ?? x.el) !== e.item) continue;
      if (x.section === undefined || x.partType === undefined || x.partIndex === undefined) continue;
      const id = `${x.section}\u0000${x.partType}\u0000${x.partIndex}`;
      if (x.orig === e.value) locs.set(id, { section: x.section, partType: x.partType, partIndex: x.partIndex });
      else if (localMeasurement(e.role, e.prop)) conflicts.add(id);
    }
    for (const id of conflicts) locs.delete(id);
    return [...locs.values()];
  };
  const slots = new Map<string, Slot>();
  // r2: a part holds one value per key (the save step folds a part's elements into one), so an element's own value is
  // never an exception of its own: its (card, width, role, prop) is decided below by what most of the card's elements measured
  const listed = o.rulesOnly ? [] : p.exceptions.filter((e) => !o.cards || o.cards.includes(e.card));
  const exceptions = listed.filter((e) => e.item === undefined);
  const itemGroups = new Set(listed.filter((e) => e.item !== undefined).map((e) => [e.card, e.width, e.role, e.prop].join("\u0000")));
  // X56/r2: a losing rule joins as a card exception on each listed card where its rows measured its value; an element that
  // measured another value keeps its own (element-level) exception, and a card whose own value differs never matches
  const own = new Set<string>();
  const fromType = new Map<Exception, Rule>();
  for (const r of typed.keys())
    for (const x of obs) {
      const after = r.prop.startsWith(AFTER) ? r.prop.slice(AFTER.length) : null;
      const propOk = after !== null ? x.prop === "space.above" && (BELOW.exec(x.role)?.[1] ?? "none") === after : x.prop === r.prop;
      if (!propOk || x.role.replace(BELOW, "") !== r.role || x.orig !== r.value || (r.width === "desktop" && x.width !== deskW)) continue;
      if (o.cards && !o.cards.includes(x.origCard)) continue;
      const id = [x.origCard, x.width, r.role, r.prop].join("\u0000");
      if (own.has(id)) continue;
      own.add(id);
      const e: Exception = { card: x.origCard, width: x.width, role: r.role, prop: r.prop, value: r.value };
      exceptions.push(e);
      fromType.set(e, r);
    }
  // r2 (E2): every measured value of a listed card is compared with what the page then draws at its width (the theme);
  // a value off by more than the measurement's 2 px becomes "different here", also where the old captures judged the
  // difference invisible (the stored value, not the old build, now decides what is drawn)
  if (!o.rulesOnly && (o.cards || itemGroups.size)) {
    const near = (a: LookValue | undefined, b: LookValue) => {
      const n = (v: LookValue | undefined) => (typeof v === "number" ? v : typeof v === "string" && /^-?[\d.]+px$/.test(v) ? parseFloat(v) : NaN);
      return Number.isNaN(n(b)) ? same(a, b) : Math.abs(n(a) - n(b)) <= 2;
    };
    const done = new Map(exceptions.map((e) => [[e.card, e.width, e.role, e.prop].join("\u0000"), e.value] as const)); // a card value already set
    const groups = new Map<string, { e: Exception; rows: Observation[]; off: Observation[] }>();
    for (const x of obs) {
      if (localMeasurement(x.role, x.prop)) continue; // already resolved per owner, never by the card majority
      if (x.width !== phoneW && x.width !== deskW) continue;
      const kind = x.prop === "space.above" ? BELOW.exec(x.role)?.[1] : undefined;
      const role = x.role.replace(BELOW, ""), prop = kind ? AFTER + kind : x.prop;
      const id = [x.origCard, x.width, role, prop].join("\u0000");
      if ((done.has(id) && !itemGroups.has(id)) || (o.cards ? !o.cards.includes(x.origCard) : !itemGroups.has(id))) continue;
      const c = convert(role, prop, x.orig, shape);
      if (typeof c === "string" || (c.desktop && x.width !== deskW)) continue;
      const g = groups.get(id) ?? groups.set(id, { e: { card: x.origCard, width: x.width, role, prop, value: done.get(id) ?? x.orig }, rows: [], off: [] }).get(id)!;
      g.rows.push(x);
      const t = theme[c.role] ?? {};
      if (c.pairs.some(([k, v]) => !near(x.width === deskW ? t[k + suffix] ?? t[k] : t[k], v))) g.off.push(x);
    }
    for (const { e, rows: rs, off } of groups.values()) {
      if (!off.length) continue;
      // one value for the card: the one most of its elements measured (a tie keeps the drawn value); the others are listed
      const drawnOk = (v: string) => rs.some((x) => x.orig === v && !off.includes(x));
      const n = new Map<string, number>();
      for (const x of rs) n.set(x.orig, (n.get(x.orig) ?? 0) + 1);
      const set = done.get([e.card, e.width, e.role, e.prop].join("\u0000")); // the card's value is already set
      const m = set ?? [...n].sort((a, b) => b[1] - a[1] || Number(drawnOk(b[0])) - Number(drawnOk(a[0])) || cmp(a[0], b[0]))[0]![0];
      if (set === undefined && !drawnOk(m)) exceptions.push({ ...e, value: m });
      for (const x of rs)
        if (x.orig !== m && (set !== undefined || off.includes(x))) miss({ ...e, value: x.orig }, "exception", "elements of one part differ: a part holds one value (the one most of them measured)", v1Role(elOf(e.role), e.prop));
    }
  }
  const unplaced = new Set<Rule>(); // a type value placed on no part stays listed as today
  exceptions.sort((a, b) => a.width - b.width || cmp(a.role, b.role) || cmp(a.prop, b.prop) || cmp(a.card, b.card) || cmp(a.item ?? "", b.item ?? ""));
  for (const e of exceptions) {
    const at = e.width === phoneW ? "phone" : e.width === deskW ? "desk" : null;
    if (!at) { miss(e, "exception", "width is neither phone nor desktop", v1Role(elOf(e.role), e.prop)); continue; }
    const c = good(e, "exception");
    if (!c || !c.pairs.length) continue;
    // r3: written differently but drawn the same as the theme at this width (e.g. a layered shadow that is "none"): not "different here"
    if (c.pairs.every(([k, v]) => same(v, (at === "desk" ? theme[c.role]?.[k + suffix] : undefined) ?? theme[c.role]?.[k]))) continue;
    // A frame element is theme-only (X13). A part may also declare that role, e.g. a pinned button.
    if (FRAME_ROLES.has(c.role) && !(e.role.startsWith("part-") && declareElements(e.role.split(" › ")[0]!).some(el => el.role === c.role))) {
      miss(e, "exception", "frame role is theme-level in v1 (CONTRACT §22 X13)", c.role);
      continue;
    }
    const locs = locate(e);
    if (!locs.length) {
      const r = fromType.get(e);
      if (!r) miss(e, "exception", "part not located", c.role);
      else if (!unplaced.has(r)) { unplaced.add(r); miss(r, "rule", typed.get(r)!.why, typed.get(r)!.v1); }
      continue;
    }
    for (const loc of locs)
      for (const [k, v] of c.pairs) {
        // A base key also applies on desktop. There is no phone-only override.
        if (k === "state.hover.fill" && at === "phone" &&
          (unconfirmedDesktop?.has(e.card) || unconfirmedDesktop?.has(partKey(loc)))) {
          miss(e, "exception", "phone-only hover fill would override an unconfirmed desktop hover", c.role);
          continue;
        }
        const key = c.desktop ? k + suffix : k;
        const id = [loc.section, loc.partType, loc.partIndex, c.role, key, e.item ?? ""].join("\u0000");
        const s: Slot = slots.get(id) ?? { base: { card: e.card, ...loc, role: c.role, key, ...(e.item !== undefined ? { item: e.item } : {}) }, src: e };
        slots.set(id, s);
        const slot = c.desktop ? "desk" : at;
        if (s[slot] !== undefined && !same(s[slot], v)) miss(e, "exception", `${c.role}.${key} already set on this part`, c.role);
        else s[slot] = v;
      }
  }
  /** r2: what the page draws for this part on desktop when the part has no desktop value of its own: the theme's
   *  key@desktop, else its key (not the measured role's own rule: another role may own the theme key). */
  const deskTarget = (s: Slot): LookValue | undefined => theme[s.base.role]?.[s.base.key + suffix] ?? theme[s.base.role]?.[s.base.key];
  const parts: PartLook[] = [];
  const push = (x: PartLook) => {
    parts.push(x);
    // as in the theme: a card's state text colour is the colour of the words inside it, so the part's words get it too
    if (x.role === "answer_card" && /^state\.\w+\.text_colour(@|$)/.test(x.key) && keepRole("answer_text")) {
      const w = { ...x, role: "answer_text" };
      if (!parts.some((y) => y.card === w.card && y.section === w.section && y.partType === w.partType && y.partIndex === w.partIndex && y.role === w.role && y.key === w.key && y.item === w.item)) parts.push(w);
    }
  };
  for (const s of slots.values()) {
    const { base, phone, desk } = s;
    const desktopOnly = base.key.endsWith(suffix);
    const d = desk ?? (phone !== undefined && deskW !== undefined && !desktopOnly ? deskTarget(s) : undefined);
    if (phone !== undefined) push({ ...base, value: phone });
    if (d !== undefined && !same(d, phone)) push({ ...base, key: desktopOnly ? base.key : base.key + suffix, value: d });
  }
  // X61 (d): a part's old field is the part saying "different here" (§6 rule 3, read through the mapping, A11). Where it
  // resolves (S2's lookSources) to another value than a theme key of this proposal, the measured card drew the theme's
  // value, so the part stores it (the save clears the old field). Only located, listed cards; only with their content.
  if (o.content && !o.rulesOnly) {
    const lo = (v: unknown) => typeof v === "string" ? v.toUpperCase() : JSON.stringify(v);
    // the v1 roles measured on each located part (a part is checked only for a role measured on it)
    const measured = new Map<string, Set<string>>();
    const at = (x: Observation) => [x.origCard, x.section, x.partType, x.partIndex].join("\u0000");
    for (const x of obs) {
      if (!x.section || !x.partType || x.partIndex === undefined || (o.cards && !o.cards.includes(x.origCard))) continue;
      const c = convert(x.role, x.prop, String(x.orig ?? ""), shape); if (typeof c === "string") continue;
      if (!measured.has(at(x))) measured.set(at(x), new Set()); measured.get(at(x))!.add(c.role);
    }
    const seenPart = new Set<string>();
    for (const x of obs) {
      if (!measured.has(at(x))) continue;
      const pk = at(x); if (seenPart.has(pk)) continue; seenPart.add(pk);
      const section = x.section!, partType = x.partType!, partIndex = x.partIndex!;
      const sec = o.content[section]; const hit = sec ? locatePart({ content_json: sec }, partType, partIndex) : undefined; if (!hit) continue;
      const node = hit.node as Record<string, unknown>;
      for (const [role, keys] of Object.entries(theme)) {
        if (!keepRole(role) || !measured.get(pk)!.has(role)) continue;
        const src = { node: node["look"], old: { part: { node } }, rows: MAP_ROWS } as unknown as StoredLooks;
        const from = lookSources(role as RoleId, src), got = effectiveLook(role as RoleId, src);
        for (const [k, w] of Object.entries(from)) {
          if (w.from !== "old" || w.level !== "part") continue;
          for (const key of [k, k + suffix]) {
            const v = keys[key]; if (v === undefined || lo(v) === lo(got[k])) continue;
            if (!parts.some((y) => y.section === section && y.partType === partType && y.partIndex === partIndex && y.role === role && y.key === key))
              parts.push({ card: x.origCard, section, partType, partIndex, role, key, value: v });
          }
        }
      }
    }
  }
  // r4 B2: any part rule beats a theme rule (S2 css.ts), so a part that stores a base key also stores the theme's state
  // twin of it (its own measured state value is already a part key when it differs)
  const TWIN: Record<string, RegExp> = { border_colour: /^box\.border\./, border_width: /^box\.border\./, fill: /^box\.fill\.colour/, shadow: /^box\.shadow\./ };
  for (const x of [...parts]) {
    for (const [k, v] of Object.entries(theme[x.role] ?? {})) {
      const t = /^state\.\w+\.(\w+)(@desktop)?$/.exec(k); const base = t && TWIN[t[1]!];
      if (!base || !base.test(x.key)) continue;
      if (!parts.some((y) => y.card === x.card && y.section === x.section && y.partType === x.partType && y.partIndex === x.partIndex && y.role === x.role && y.key === k && y.item === x.item))
        parts.push({ ...x, key: k, value: v });
    }
  }
  // Resolve numeric exceptions first. A flexible answer spans the same column
  // gutters at different widths. A single sample or a fixed grid is insufficient.
  const answer = theme.answer_card, base = "size.width", wide = base + suffix;
  if (deskW && keepRole("answer_card") && !lookIssue("answer_card", base, "fill", shape)) {
    type Sample = Observation & { answerSpan?: { column: number; left: number; right: number } };
    const sets = new Map<string, Sample[]>();
    for (const x of obs) {
      if (x.prop !== "box.width" || v1Role(x.el, x.prop) !== "answer_card") continue;
      const id = [x.funnel, x.origCard, x.section ? partKey(x) : x.role].join("\u0000");
      if (!sets.has(id)) sets.set(id, []);
      sets.get(id)!.push(x);
    }
    const flexible: Sample[] = [];
    let shared = true, matches = false;
    for (const rows of sets.values()) {
      const phone = rows.find(x => x.width === phoneW), desk = rows.find(x => x.width === deskW);
      const span = phone?.answerSpan;
      const fills = phone && span && desk?.answerSpan && Math.abs(desk.answerSpan.column - span.column) > 2 &&
        rows.every(x => x.answerSpan && Math.abs(x.answerSpan.left - span.left) <= 2 && Math.abs(x.answerSpan.right - span.right) <= 2 &&
          Math.abs(parseFloat(x.orig) - parseFloat(phone.orig) - (x.answerSpan.column - span.column)) <= 2);
      if (fills) {
        flexible.push(phone);
        if (phone.orig === answer?.[base] && desk.orig === answer[wide]) matches = true;
      } else if (!parts.some(y => y.role === "answer_card" && y.key === base && partKey(y) === partKey(rows[0]!))) shared = false;
    }
    const promote = shared && matches;
    if (promote && answer) answer[base] = answer[wide] = "fill";
    if (!shared && matches && o.rulesOnly && answer) {
      miss({ card: "", role: "answer_card", prop: "box.width", width: deskW, value: String(answer[base]) },
        "rule", "mixed answer layouts need located width exceptions", "answer_card");
      delete answer[base];
      delete answer[wide];
    }
    for (const x of flexible) {
      if (o.rulesOnly || (o.cards && !o.cards.includes(x.origCard)) || !x.section || !x.partType || x.partIndex === undefined) continue;
      const own = parts.filter(y => y.role === "answer_card" && partKey(y) === partKey(x) && (y.key === base || y.key === wide));
      if (promote && !own.length) continue;
      for (const key of [base, wide]) {
        const prev = own.find(y => y.key === key);
        if (prev) prev.value = "fill";
        else parts.push({ card: x.origCard, section: x.section, partType: x.partType, partIndex: x.partIndex, role: "answer_card", key, value: "fill" });
      }
    }
  }
  // A used width belongs to the row, not to each cell of the target grid.
  // Only switch layouts when every sampled viewport agrees for that part.
  if (!o.rulesOnly && keepRole("answer_card")) {
    const groups = new Map<string, Observation[]>();
    for (const x of obs) {
      if (x.prop !== "box.width" || !x.section || x.partIndex === undefined ||
          v1Role(x.el, x.prop) !== "answer_card" || (o.cards && !o.cards.includes(x.origCard)) ||
          !["ButtonAnswerGroup", "SingleChoiceCardGroup", "PictureAnswerGroup"].includes(x.partType ?? "")) continue;
      const id = partKey(x);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(x);
    }
    for (const rows of groups.values()) {
      if (!rows.every(x => (x as Observation & { stackedAnswers?: boolean }).stackedAnswers)) continue;
      const x = rows[0]!;
      const target = { card: x.origCard, section: x.section!, partType: x.partType!, partIndex: x.partIndex! };
      parts.push({ ...target, role: "answer_list", key: "place.columns", value: 1 });
      for (const key of [base, wide]) {
        if (key === wide && !deskW) continue;
        const own = parts.find(y => partKey(y) === partKey(x) && y.role === "answer_card" && y.key === key);
        if (own) own.value = "fill";
        else parts.push({ ...target, role: "answer_card", key, value: "fill" });
      }
    }
  }
  const answers: NonNullable<ProposalV1["answerSettings"]> = [];
  const exitMeasured = new Set<string>();
  if (!o.rulesOnly && keepRole("answer_card")) for (const x of obs) {
    if (x.prop !== "motion.exit" || !x.section || x.partIndex === undefined ||
        !["ButtonAnswerGroup", "SingleChoiceCardGroup", "PictureAnswerGroup"].includes(x.partType ?? "") ||
        (o.cards && !o.cards.includes(x.origCard))) continue;
    const id = [x.section, x.partType, x.partIndex].join("/");
    if (exitMeasured.has(id)) continue;
    exitMeasured.add(id);
    const [delay, duration] = x.orig.split("/").map(Number);
    if (!delay || !duration) continue;
    const target = { card: x.origCard, section: x.section, partType: x.partType!, partIndex: x.partIndex };
    answers.push({ ...target, after_answer: { then: "move_after", delay_ms: delay } });
    parts.push({ ...target, role: "answer_card", key: "motion.out.type", value: "fade" },
      { ...target, role: "answer_card", key: "motion.out.duration_ms", value: duration },
      { ...target, role: "answer_card", key: "motion.out.delay_ms", value: Math.max(0, delay - duration) });
  }
  parts.sort((a, b) => cmp(a.card, b.card) || cmp(a.section, b.section) || a.partIndex - b.partIndex || cmp(a.role, b.role) || cmp(a.key, b.key) || cmp(a.item ?? "", b.item ?? ""));

  // X47: page-level measured facts (one computed value the whole page inherits), checked like any key
  for (const f of o.facts ?? []) {
    if (!keepRole(f.role)) continue;
    const i = lookIssue(f.role, f.key, f.value, shape);
    if (i) unm.set(`fact ${f.key}`, { role: `fact (${f.source})`, prop: f.key, value: String(f.value), where: "rule", reason: i, n: 1 } as Unmapped);
    else (theme[f.role] ??= {})[f.key] ??= f.value;
  }
  const sortedTheme: ProposalV1["theme"] = {};
  for (const r of Object.keys(theme).sort(cmp)) {
    const keys = theme[r] ?? {};
    sortedTheme[r] = Object.fromEntries(Object.keys(keys).sort(cmp).map((k) => [k, keys[k] as LookValue]));
  }
  const unmapped = [...unm.values()].sort((a, b) => cmp(a.role, b.role) || cmp(a.prop, b.prop) || cmp(a.where, b.where) || cmp(a.value, b.value) || cmp(a.reason, b.reason));
  return {
    version: 1,
    funnel: o.funnel,
    theme: sortedTheme,
    parts,
    ...(answers.length && { answerSettings: answers }),
    ...(settings.length && { buttonSettings: settings }),
    unmapped,
    counts: {
      rules: rules.length,
      exceptions: exceptions.length,
      themeKeys: Object.values(sortedTheme).reduce((n, k) => n + Object.keys(k).length, 0),
      partKeys: parts.length,
      unmapped: unmapped.reduce((n, u) => n + u.n, 0),
    },
  };
}

/** CONTRACT X30 (one owner per gap): where a role draws nothing on its bottom side at a width (no visible fill, no border,
 *  no visible shadow), its bottom padding is invisible space and belongs to the gap below. Store its box.pad.bottom as 0
 *  at that width. The measured gaps already hold that space: observe measures from the upper element's content bottom
 *  when its box draws nothing, and a container's padding lies inside the gap from its last child. */
export function bottomPadToGap(theme: Record<string, Record<string, LookValue>>, suffix: string): void {
  const at = (role: string, k: string, desk: boolean): LookValue | undefined =>
    desk ? theme[role]?.[k + suffix] ?? theme[role]?.[k] : theme[role]?.[k];
  const clear = (v: LookValue | undefined) => v === undefined || (typeof v === "string" && /^#[0-9A-F]{6}00$/i.test(v));
  const bg = (desk: boolean) => (desk ? at("column", "box.fill.colour", true) ?? at("page", "box.fill.colour", true) : at("page", "box.fill.colour", false));
  const draws = (role: string, desk: boolean) => {
    const fill = at(role, "box.fill.colour", desk);
    const border = at(role, "box.border.style", desk) !== undefined && at(role, "box.border.style", desk) !== "none" && at(role, "box.border.width", desk) !== 0;
    return (!clear(fill) && !same(fill, bg(desk))) || border || !clear(at(role, "box.shadow.colour", desk));
  };
  const PB = "box.pad.bottom";
  for (const role of Object.keys(theme).sort(cmp)) {
    const t = theme[role]!;
    if (t[PB] === undefined && t[PB + suffix] === undefined) continue;
    // X42: a fixed height keeps its bottom padding (the content is placed inside it; the gap below runs from its edge)
    const fixed = (desk: boolean) => { const h = at(role, "size.height", desk); return typeof h === "string" && /px$/.test(h); };
    const zero = [false, true].map((desk) => !draws(role, desk) && !fixed(desk));
    if (!zero[0] && !zero[1]) continue;
    const was = [at(role, PB, false), at(role, PB, true)];
    const next = [zero[0] ? 0 : was[0], zero[1] ? 0 : was[1]];
    if (next[0] === undefined) delete t[PB]; else t[PB] = next[0];
    if (next[1] === undefined || same(next[1], next[0])) delete t[PB + suffix]; else t[PB + suffix] = next[1];
  }
}
