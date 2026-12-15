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
import { KEYS_R6_M01 } from "./r6-m01";
import { KEYS_R6_M02 } from "./r6-m02";
import { KEYS_R6_M03 } from "./r6-m03";
import { KEYS_R6_M04 } from "./r6-m04";
import { KEYS_R6_M05 } from "./r6-m05";
import { KEYS_R6_M06 } from "./r6-m06";
import { KEYS_R6_M07 } from "./r6-m07";
import { KEYS_R6_M08 } from "./r6-m08";
import { KEYS_R6_P01 } from "./r6-p01";
import { KEYS_R6_P02 } from "./r6-p02";
import { KEYS_R6_P03 } from "./r6-p03";
import { KEYS_R6_P04 } from "./r6-p04";
import { KEYS_R6_P05 } from "./r6-p05";
import { KEYS_R6_P06 } from "./r6-p06";
import { KEYS_R6_P07 } from "./r6-p07";
import { KEYS_R6_P08 } from "./r6-p08";
import { KEYS_R6_P09 } from "./r6-p09";
import { KEYS_R6_P10 } from "./r6-p10";
import { KEYS_R6_P11 } from "./r6-p11";
import { KEYS_R6_P12 } from "./r6-p12";
import { KEYS_R6_P13 } from "./r6-p13";
import { KEYS_R6_P14 } from "./r6-p14";
import { KEYS_R6_P15 } from "./r6-p15";
import { KEYS_R6_P16 } from "./r6-p16";
import { KEYS_R6_P17 } from "./r6-p17";
import { KEYS_R7_K2 } from "./r7-k2";
import { KEYS_R7_K5 } from "./r7-k5";
import { KEYS_R7_PARTS } from "./r7-parts";
import { KEYS_R7_Y2 } from "./r7-y2";
import { KEYS_FB3_INPUTS } from "./fb3-inputs";
import { KEYS_FB3_CONTENT } from "./fb3-content";
import { KEYS_FB3_VISUALS } from "./fb3-visuals";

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

export const ALL_KEYS: readonly KeyDef[] = concatKeys([KEYS_2, KEYS_5A, KEYS_5B, KEYS_6A, KEYS_6B, KEYS_7A, KEYS_7B, KEYS_8A, KEYS_9A, KEYS_9B, KEYS_10,
  // S0: full-editor slices.
  KEYS_R6_M01, KEYS_R6_M02, KEYS_R6_M03, KEYS_R6_M04, KEYS_R6_M05, KEYS_R6_M06, KEYS_R6_M07, KEYS_R6_M08,
  KEYS_R6_P01, KEYS_R6_P02, KEYS_R6_P03, KEYS_R6_P04, KEYS_R6_P05, KEYS_R6_P06, KEYS_R6_P07, KEYS_R6_P08, KEYS_R6_P09,
  KEYS_R6_P10, KEYS_R6_P11, KEYS_R6_P12, KEYS_R6_P13, KEYS_R6_P14, KEYS_R6_P15, KEYS_R6_P16, KEYS_R6_P17,
  KEYS_R7_K2,
  KEYS_R7_K5,
  KEYS_R7_Y2,
  KEYS_R7_PARTS,
  KEYS_FB3_INPUTS,
  KEYS_FB3_CONTENT,
  KEYS_FB3_VISUALS,
]);
