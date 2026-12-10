// S0 (full-editor build): the eight mechanism slices keep the reason rows of their pending controls in their own
// files (spec/pending/M01.ts … M08.ts). The part specs (INLINE rows, their pendingReasons) and spec/pending.ts
// (SHARED rows, PENDING_CONTROLS) merge them back per entry here, so the assembled objects stay exactly as before.
// Integrator-only file: a slice edits only its own Mxx.ts.
import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl, ControlId } from "../../types";
import * as M01 from "./M01";
import * as M02 from "./M02";
import * as M03 from "./M03";
import * as M04 from "./M04";
import * as M05 from "./M05";
import * as M06 from "./M06";
import * as M07 from "./M07";
import * as M08 from "./M08";

type MechanismFile = { INLINE: Readonly<Record<ControlId, string>>; SHARED: Readonly<Record<ControlId, string>> };
const MECHANISMS: readonly MechanismFile[] = [M01, M02, M03, M04, M05, M06, M07, M08];

let catalogueIndex: Map<ControlId, number> | undefined;
function indexOf(id: ControlId): number {
  if (!catalogueIndex) {
    const index = new Map<ControlId, number>();
    const walk = (controls: readonly CatalogueControl[]): void => {
      for (const control of controls) {
        index.set(control.id, index.size);
        if (control.items) walk(control.items);
      }
    };
    for (const entry of CATALOGUE) walk(entry.controls);
    catalogueIndex = index;
  }
  return catalogueIndex.get(id) ?? Number.POSITIVE_INFINITY;
}

// The entry's own rows in their written order, with the mechanism rows of the entry put back in catalogue order
// (each before the first own row that the catalogue draws after it).
export function mechanismRows(
  entry: string, own: Readonly<Record<ControlId, string>>, kind: keyof MechanismFile,
): Record<ControlId, string> {
  const prefix = entry + "/";
  const extra: [ControlId, string][] = [];
  for (const file of MECHANISMS) {
    for (const [id, reason] of Object.entries(file[kind])) if (id.startsWith(prefix)) extra.push([id, reason]);
  }
  for (const [id] of extra) {
    if (Object.hasOwn(own, id)) throw new Error(`Mechanism reason row "${id}" is also in ${entry}'s own rows.`);
  }
  if (extra.length === 0) return { ...own };
  extra.sort((a, b) => indexOf(a[0]) - indexOf(b[0]));
  const merged: Record<ControlId, string> = {};
  let next = 0;
  for (const [id, reason] of Object.entries(own)) {
    while (next < extra.length && indexOf(extra[next]![0]) < indexOf(id)) {
      const [extraId, extraReason] = extra[next++]!;
      merged[extraId] = extraReason;
    }
    merged[id] = reason;
  }
  for (; next < extra.length; next++) merged[extra[next]![0]] = extra[next]![1];
  return merged;
}
