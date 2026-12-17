// The save plan for an approved looks-copy proposal: which look changes go to which stored place
// (draw-api §2: the funnel's own theme record for theme keys, D9; node.look on the part for "different here"
// keys). Pure and Worker-safe. The HTTP requests for one change come from S2's save functions through
// `RequestBuilder` (filled at S2's M3 by lookSaveRequests(planLookSave(...))) — never built here.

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

/** One change -> the requests that save it, given the target's current stored state. Filled by S2 (slice a6b). */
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

/** The change that restores the previous values of `ch`'s keys (null where the key was absent). */
export function inverseChange(ch: LookChange, current: Record<string, unknown> | undefined): LookChange {
  const changes: Record<string, LookValue | null> = {};
  for (const key of Object.keys(ch.changes)) {
    changes[key] = current !== undefined && Object.prototype.hasOwnProperty.call(current, key) ? (current[key] as LookValue) : null;
  }
  return { ...ch, changes };
}

type Node = { type?: unknown; look?: unknown; children?: unknown };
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
