import { KEYS_2 } from "./2";
import { KEYS_5A } from "./5a";
import { KEYS_5B } from "./5b";
import { KEYS_6A } from "./6a";
import { KEYS_6B } from "./6b";
import { KEYS_7A } from "./7a";
import { KEYS_7B } from "./7b";
import { KEYS_8A } from "./8a";
import { KEYS_9A } from "./9a";
import { KEYS_9B } from "./9b";
import { KEYS_10 } from "./10";

export type ExecLane = "1"|"2"|"3"|"4"|"5a"|"5b"|"6a"|"6b"|"7a"|"7b"|"8a"|"8b"|"9a"|"9b"|"10";

export interface KeyDef {
  id: string;                 // "K5a-01"
  record: "part" | "section" | "theme" | "frame" | `part-type:${string}` | `quote-area:${string}`;
  path: string;               // stored path inside the record, exactly as in the table below
  type: string;               // the table's type column (enum values listed)
  owner: ExecLane;            // "5a"
  validator?: ExecLane;       // the lane that writes the validator, when it is not the owner
  status: "new" | "value" | "widen" | `shared:${string}`;   // dropped ids are not exported
  drawnStart?: unknown;       // the catalogue's drawn value, seeded on NEW parts only
  backs: readonly string[];   // catalogue control ids (ENGINE.md §2) this key stores
}

export function concatKeys(lists: readonly (readonly KeyDef[])[]): readonly KeyDef[] {
  const keys = lists.flat();
  const seen = new Set<string>();
  for (const { id } of keys) {
    if (seen.has(id)) {
      throw new Error(`Duplicate key id "${id}"`);
    }
    seen.add(id);
  }
  return keys;
}

export const ALL_KEYS: readonly KeyDef[] = concatKeys([KEYS_2, KEYS_5A, KEYS_5B, KEYS_6A, KEYS_6B, KEYS_7A, KEYS_7B, KEYS_8A, KEYS_9A, KEYS_9B, KEYS_10]);
