// The save plan for an approved looks-copy proposal: which look changes go to which stored place
// (draw-api §2: the funnel's own theme record for theme keys, D9; node.look on the part for "different here"
// keys). Pure and Worker-safe. The HTTP requests for one change come from saveLooks through
// `RequestBuilder` (apply-proposal's lookSaveBuilder).
// Undo is not an inverse look change: `restoreRequests` puts back the target's GET snapshot (so old fields a save
// cleared come back too) through the same admin endpoints.

import type { LookValue, ProposalV1 } from "./types";

export type LookChange = {
  scope: "funnel" | "part";
  /** Funnel id for scope funnel, section id for scope part. */
  targetId: string;
  role: string;
  /** null removes the key. */
  changes: Record<string, LookValue | null>;
  part?: { partType: string; partIndex: number };
};

/** One change -> the requests that save it, given the target's current stored state. */
export type RequestBuilder = (ch: LookChange, current: unknown) => { method: "PATCH" | "PUT"; url: string; body: unknown }[];

/** CONTRACT §6 rule 4: looks are never stored under these names. */
const FORBIDDEN = new Set(["dyn", "display_mode", "continue_timing"]);
function refuse(role: string, key?: string): void {
  if (FORBIDDEN.has(role)) throw new Error(`looks-copy: role "${role}" is not a look (CONTRACT §6 rule 4)`);
  if (key !== undefined && key.split(/[.@]/).some((seg) => FORBIDDEN.has(seg))) {
    throw new Error(`looks-copy: key "${key}" of role "${role}" names a non-look field (CONTRACT §6 rule 4)`);
  }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sortedKeys = <T>(o: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.keys(o).sort(cmp).map((k) => [k, o[k]!]));

/** Proposal -> look changes: part changes first (by section, part type, part index, role), then funnel changes (by role). */
export function planProposal(p: ProposalV1, o: { funnelId: string }): LookChange[] {
  const parts = new Map<string, LookChange>();
  for (const x of p.parts) {
    refuse(x.role, x.key);
    const id = [x.section, x.partType, x.partIndex, x.role].join("\u0000");
    let ch = parts.get(id);
    if (!ch) {
      ch = { scope: "part", targetId: x.section, role: x.role, changes: {}, part: { partType: x.partType, partIndex: x.partIndex } };
      parts.set(id, ch);
    }
    const prev = ch.changes[x.key];
    if (prev !== undefined && JSON.stringify(prev) !== JSON.stringify(x.value)) {
      throw new Error(`looks-copy: two values for ${x.role}.${x.key} on one part (section ${x.section}, ${x.partType} #${x.partIndex})`);
    }
    ch.changes[x.key] = x.value;
  }
  const partList = [...parts.values()].sort((a, b) =>
    cmp(a.targetId, b.targetId) || cmp(a.part!.partType, b.part!.partType) || a.part!.partIndex - b.part!.partIndex || cmp(a.role, b.role));
  const funnelList: LookChange[] = Object.keys(p.theme).sort(cmp).map((role) => {
    const values = p.theme[role]!;
    for (const key of Object.keys(values)) refuse(role, key);
    return { scope: "funnel", targetId: o.funnelId, role, changes: sortedKeys(values) };
  });
  return [...partList.map((ch) => ({ ...ch, changes: sortedKeys(ch.changes) })), ...funnelList].filter((ch) => Object.keys(ch.changes).length > 0);
}

type Node = { type?: unknown; question_id?: unknown; look?: unknown; children?: unknown };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The `partIndex`-th node of `partType` in the section's components, in document (pre-)order, with its index path. */
export function locatePart(section: unknown, partType: string, partIndex: number): { node: Node; nodePath: number[] } | undefined {
  const content = isObj(section) ? section["content_json"] : undefined;
  const roots = isObj(content) && Array.isArray(content["components"]) ? (content["components"] as unknown[]) : [];
  let seen = 0;
  const walk = (list: unknown[], path: number[]): { node: Node; nodePath: number[] } | undefined => {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!isObj(n)) continue;
      if (n["type"] === partType && seen++ === partIndex) return { node: n as Node, nodePath: [...path, i] };
      if (Array.isArray(n["children"])) { const hit = walk(n["children"] as unknown[], [...path, i]); if (hit) return hit; }
    }
    return undefined;
  };
  return walk(roots, []);
}

/** The stored looks of `ch.role` at `ch`'s target, read from the target's GET body (section detail, or funnel {theme}). */
export function currentRoleLooks(ch: LookChange, body: unknown): Record<string, unknown> | undefined {
  let looks: unknown;
  if (ch.scope === "part") {
    const at = locatePart(body, ch.part!.partType, ch.part!.partIndex);
    if (!at) throw new Error(`looks-copy: section ${ch.targetId} has no ${ch.part!.partType} #${ch.part!.partIndex}`);
    looks = at.node.look;
  } else {
    const theme = isObj(body) ? body["theme"] : undefined;
    looks = isObj(theme) ? theme["looks"] : undefined;
  }
  const role = isObj(looks) ? looks[ch.role] : undefined;
  return isObj(role) ? role : undefined;
}

/** A target's stored state as apply-proposal reads it: part → the section API record (GET /sections/:id); funnel →
 *  { theme: GET /funnels/:id/theme .theme, frame: GET /funnels/:id/frame .frame_config }. */
export type TargetState = unknown;
type SaveRequest = ReturnType<RequestBuilder>[number];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const LG = "/api/admin/leadgen";
/** Section fields S2's part save may change besides content_json (look/save.ts SECTION_FIELDS). */
const SECTION_FIELDS = ["dyn", "continue_timing", "design_overrides_json", "image_json"] as const;

/** The requests that put `ch`'s target back to `snapshot` (its state before the run), given its state `now`; [] when
 *  nothing differs. Part: PATCH the section's previous content_json (and any section field the save changed) — the
 *  caller sends it with If-Match of `now`; `undo` has the save store these parts as they are, where a returning older
 *  field would else be a new choice (sections-handlers.ts writeLooksThrough). Funnel: PUT the previous theme looks (and dyn groups), or the whole previous
 *  theme_json when another theme field changed; PUT the previous frame when it changed. */
export function restoreRequests(ch: Pick<LookChange, "scope" | "targetId">, snapshot: TargetState, now: TargetState): SaveRequest[] {
  const id = encodeURIComponent(ch.targetId);
  const was = isObj(snapshot) ? snapshot : {};
  const is = isObj(now) ? now : {};
  if (ch.scope === "part") {
    const body: Record<string, unknown> = {};
    if (!same(was["content_json"], is["content_json"])) Object.assign(body, { content_json: was["content_json"], undo: true });
    for (const f of SECTION_FIELDS) if (!same(was[f], is[f])) body[f] = was[f] ?? null;
    return Object.keys(body).length ? [{ method: "PATCH", url: `${LG}/sections/${id}`, body }] : [];
  }
  const out: SaveRequest[] = [];
  const t0 = isObj(was["theme"]) ? was["theme"] : undefined;
  const t1 = isObj(is["theme"]) ? is["theme"] : {};
  const rest = (t: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(t ?? {}).filter(([k]) => k !== "looks" && k !== "dyn"));
  if (t0 !== undefined && !same(rest(t0), rest(t1))) {
    out.push({ method: "PUT", url: `${LG}/funnels/${id}/theme`, body: { theme_json: { ...t0, looks: t0["looks"] ?? {} } } });
  } else {
    const body: Record<string, unknown> = {};
    const l0 = isObj(t0?.["looks"]) ? t0["looks"] : {}, l1 = isObj(t1["looks"]) ? t1["looks"] : {};
    const looks: Record<string, Record<string, unknown> | null> = {};
    for (const role of new Set([...Object.keys(l0), ...Object.keys(l1)])) {
      if (same(l0[role], l1[role])) continue;
      const r0 = isObj(l0[role]) ? l0[role] : undefined, r1 = isObj(l1[role]) ? l1[role] : {};
      if (!r0) { looks[role] = null; continue; }
      looks[role] = Object.fromEntries([...new Set([...Object.keys(r0), ...Object.keys(r1)])]
        .filter((k) => !same(r0[k], r1[k])).map((k) => [k, r0[k] ?? null]));
    }
    if (Object.keys(looks).length) body["looks"] = looks;
    const d0 = isObj(t0?.["dyn"]) ? t0["dyn"] : {}, d1 = isObj(t1["dyn"]) ? t1["dyn"] : {};
    const dyn = Object.fromEntries([...new Set([...Object.keys(d0), ...Object.keys(d1)])]
      .filter((g) => !same(d0[g], d1[g])).map((g) => [g, d0[g] ?? null]));
    if (Object.keys(dyn).length) body["dyn"] = dyn;
    if (Object.keys(body).length) out.push({ method: "PUT", url: `${LG}/funnels/${id}/theme`, body });
  }
  if (!same(was["frame"], is["frame"])) {
    out.push({ method: "PUT", url: `${LG}/funnels/${id}/frame`, body: { frame_config_json: isObj(was["frame"]) ? was["frame"] : {} } });
  }
  return out;
}
