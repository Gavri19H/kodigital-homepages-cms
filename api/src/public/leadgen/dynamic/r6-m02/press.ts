// The press of "Use for whole funnel" for the kinds in look/funnel-look-roles.json (PLAN-P05 W20): what the open funnel
// takes, what the part gives up and how the quote's old store stands after it. Pure: the route reads and saves.
import type { MapRow } from "../../look/map/index";
import type { LookValue, Looks, RoleId } from "../../look/shape";
import { planFunnelLookPress, type PartLooks } from "./funnel-look";

export interface FunnelLookChange {
  scope: "funnel" | "part"; targetId: string; role: RoleId; changes: Record<string, LookValue | null>;
  part?: { partType: string; partIndex: number };
}
export interface FunnelLookSave {
  changes: FunnelLookChange[];
  /** Absent when the old store stays as it is. */
  clearOld?: { quoteId: number; before: PartLooks; after: PartLooks };
}

/** null: no listed kind on this part, so today's press runs. "lost": a value of the press has no place yet. */
export function funnelLookSave(input: {
  funnel: string; section: string; part: { partType: string; partIndex: number }; node: Record<string, unknown>;
  look: Record<string, unknown>; kinds: readonly RoleId[]; rows: readonly MapRow[]; quoteId: number; before: PartLooks;
  /** The own looks of the quote's other funnels. */
  others: readonly (Looks | undefined)[];
  /** The own looks of the other funnels that place this section, whatever their quote. */
  sharing: readonly (Looks | undefined)[];
}): FunnelLookSave | null | "lost" {
  const { carried, partLooks, lost } = planFunnelLookPress({ ...input, partLooks: input.before });
  if (lost) return "lost";
  const roles = Object.entries(carried) as [RoleId, Record<string, LookValue>][];
  if (!roles.length) return null;
  const changes: FunnelLookChange[] = [];
  for (const [role, values] of roles) {
    changes.push({ scope: "funnel", targetId: input.funnel, role, changes: values });
    // Another funnel on the same screen draws the part's own value until it holds the same look itself.
    const given = Object.keys(values).filter(key => input.sharing.every(looks =>
      JSON.stringify((looks?.[role] as Record<string, unknown> | undefined)?.[key]) === JSON.stringify(values[key])));
    if (given.length) changes.push({ scope: "part", targetId: input.section, role, part: input.part, changes: Object.fromEntries(given.map(key => [key, null])) });
  }
  return { changes, ...(JSON.stringify(partLooks) !== JSON.stringify(input.before) && { clearOld: { quoteId: input.quoteId, before: input.before, after: partLooks } }) };
}
