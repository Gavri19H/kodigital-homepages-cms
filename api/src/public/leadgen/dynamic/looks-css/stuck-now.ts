// Order 211: a fill, border colour or shadow a pinned bar has only while it is held at the edge. CSS can't ask for that,
// so stick.ts marks such a bar with data-lg-stick-now. This variable tells it which bars have one stored; without it the
// script neither listens nor marks, and the page is the same as before.
import type { LookRoleExtra } from "../../look/extras";
import type { Looks, LookValues, RoleId } from "../../look/shape";

const STUCK_DRAWING = /^state\.stuck\.(?!above|min_height|pad_y)/;
const drawsStuck = (values?: LookValues): boolean => Object.keys(values ?? {}).some(key => STUCK_DRAWING.test(key));

export const stuckNowExtras: readonly LookRoleExtra[] = (["pinned_bar", "progress_row"] as const).map(role => ({
  role,
  css: (values, selectors) => drawsStuck(values) && selectors.length ? `${selectors.join(",")}{--lg-look-stuck:1;background-color:#123456!important}` : "",
}));

/** The frame's progress row is no part, so no part asks for the script that marks it. */
export function stuckRowPacks(looks?: Looks): string[] {
  const roles = looks as Partial<Record<RoleId, LookValues>> | undefined;
  return drawsStuck(roles?.pinned_bar) || drawsStuck(roles?.progress_row) ? ["l3-stick"] : [];
}
