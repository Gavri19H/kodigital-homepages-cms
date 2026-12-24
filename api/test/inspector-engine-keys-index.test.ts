import { expect, it } from "vitest";
import { ALL_KEYS, concatKeys, type KeyDef } from "../src/public/leadgen/dynamic/keys";
import { KEYS_2 } from "../src/public/leadgen/dynamic/keys/2";
import { KEYS_5A } from "../src/public/leadgen/dynamic/keys/5a";
import { KEYS_5B } from "../src/public/leadgen/dynamic/keys/5b";
import { KEYS_6A } from "../src/public/leadgen/dynamic/keys/6a";
import { KEYS_6B } from "../src/public/leadgen/dynamic/keys/6b";
import { KEYS_7A } from "../src/public/leadgen/dynamic/keys/7a";
import { KEYS_7B } from "../src/public/leadgen/dynamic/keys/7b";
import { KEYS_8A } from "../src/public/leadgen/dynamic/keys/8a";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import { KEYS_9B } from "../src/public/leadgen/dynamic/keys/9b";
import { KEYS_10 } from "../src/public/leadgen/dynamic/keys/10";
import { KEYS_R6_M01 } from "../src/public/leadgen/dynamic/keys/r6-m01";
import { KEYS_R6_M02 } from "../src/public/leadgen/dynamic/keys/r6-m02";
import { KEYS_R6_M03 } from "../src/public/leadgen/dynamic/keys/r6-m03";
import { KEYS_R6_M04 } from "../src/public/leadgen/dynamic/keys/r6-m04";
import { KEYS_R6_M05 } from "../src/public/leadgen/dynamic/keys/r6-m05";
import { KEYS_R6_M06 } from "../src/public/leadgen/dynamic/keys/r6-m06";
import { KEYS_R6_M07 } from "../src/public/leadgen/dynamic/keys/r6-m07";
import { KEYS_R6_M08 } from "../src/public/leadgen/dynamic/keys/r6-m08";
import { KEYS_R6_P01 } from "../src/public/leadgen/dynamic/keys/r6-p01";
import { KEYS_R6_P02 } from "../src/public/leadgen/dynamic/keys/r6-p02";
import { KEYS_R6_P03 } from "../src/public/leadgen/dynamic/keys/r6-p03";
import { KEYS_R6_P04 } from "../src/public/leadgen/dynamic/keys/r6-p04";
import { KEYS_R6_P05 } from "../src/public/leadgen/dynamic/keys/r6-p05";
import { KEYS_R6_P06 } from "../src/public/leadgen/dynamic/keys/r6-p06";
import { KEYS_R6_P07 } from "../src/public/leadgen/dynamic/keys/r6-p07";
import { KEYS_R6_P08 } from "../src/public/leadgen/dynamic/keys/r6-p08";
import { KEYS_R6_P09 } from "../src/public/leadgen/dynamic/keys/r6-p09";
import { KEYS_R6_P10 } from "../src/public/leadgen/dynamic/keys/r6-p10";
import { KEYS_R6_P11 } from "../src/public/leadgen/dynamic/keys/r6-p11";
import { KEYS_R6_P12 } from "../src/public/leadgen/dynamic/keys/r6-p12";
import { KEYS_R6_P13 } from "../src/public/leadgen/dynamic/keys/r6-p13";
import { KEYS_R6_P14 } from "../src/public/leadgen/dynamic/keys/r6-p14";
import { KEYS_R6_P15 } from "../src/public/leadgen/dynamic/keys/r6-p15";
import { KEYS_R6_P16 } from "../src/public/leadgen/dynamic/keys/r6-p16";
import { KEYS_R6_P17 } from "../src/public/leadgen/dynamic/keys/r6-p17";
import { KEYS_R7_K2 } from "../src/public/leadgen/dynamic/keys/r7-k2";
import { KEYS_R7_K5 } from "../src/public/leadgen/dynamic/keys/r7-k5";
import { KEYS_R7_PARTS } from "../src/public/leadgen/dynamic/keys/r7-parts";
import { KEYS_R7_Y2 } from "../src/public/leadgen/dynamic/keys/r7-y2";
import { KEYS_FB3_INPUTS } from "../src/public/leadgen/dynamic/keys/fb3-inputs";
import { KEYS_FB3_CONTENT } from "../src/public/leadgen/dynamic/keys/fb3-content";
import { KEYS_FB3_VISUALS } from "../src/public/leadgen/dynamic/keys/fb3-visuals";

// contract fn-outline "Hidden on this screen", L2-41: lane 2's keys file joins the registry first.
const lanes = [
  ["2", KEYS_2], ["5a", KEYS_5A], ["5b", KEYS_5B], ["6a", KEYS_6A], ["6b", KEYS_6B], ["7a", KEYS_7A],
  ["7b", KEYS_7B], ["8a", KEYS_8A], ["9a", KEYS_9A], ["9b", KEYS_9B], ["10", KEYS_10],
] as const;

const answerOrder: KeyDef = {
  id: "K5a-01", owner: "5a", record: "part", path: "props.dyn.answer_order.order",
  type: "enum: as_listed / shuffled", status: "new", backs: [],
};
const buttonSubLine: KeyDef = {
  id: "K5b-01", owner: "5b", record: "part", path: "props.dyn.button_look.sub_line",
  type: "string", status: "new", backs: [],
};

// R6 (S0 scaffold): each full-editor slice exports its own storage keys (keys/r6-<slice>.ts, ids KR6-<SLICE>-NN); the
// index appends them after the eleven lane arrays in slice order (M01–M08, P01–P17). FULL-INT: the pin follows the
// regenerated registry (merged slices add keys; unmerged slices export empty arrays).
const r6 = [KEYS_R6_M01, KEYS_R6_M02, KEYS_R6_M03, KEYS_R6_M04, KEYS_R6_M05, KEYS_R6_M06, KEYS_R6_M07, KEYS_R6_M08, KEYS_R6_P01, KEYS_R6_P02, KEYS_R6_P03, KEYS_R6_P04, KEYS_R6_P05, KEYS_R6_P06, KEYS_R6_P07, KEYS_R6_P08, KEYS_R6_P09, KEYS_R6_P10, KEYS_R6_P11, KEYS_R6_P12, KEYS_R6_P13, KEYS_R6_P14, KEYS_R6_P15, KEYS_R6_P16, KEYS_R6_P17] as const;
it("concatenates all eleven lane arrays in lane order, then the R6 and R7 slice arrays in slice order", () => {
  for (const [owner, keys] of lanes) expect(Array.isArray(keys), owner).toBe(true);
  for (const keys of r6) expect(Array.isArray(keys)).toBe(true);
  expect(KEYS_R7_K5.map(key => key.id)).toEqual([
    "KR7-K5-01", "KR7-K5-02", "KR7-K5-03", "KR7-K5-04", "KR7-K5-05", "KR7-K5-06", "KR7-K5-07", "KR7-K5-08",
  ]);
  expect(KEYS_R7_Y2.map(key => key.id)).toEqual(["KR7-Y2-01", "KR7-Y2-02", "KR7-Y2-03", "KR7-Y2-04", "KR7-Y2-05"]);
  expect(KEYS_FB3_VISUALS.map(key => key.id)).toEqual(Array.from({ length: 24 }, (_, i) => "KFB3-V-" + String(i + 1).padStart(2, "0")));
  expect(KEYS_R7_PARTS.map(key => key.id)).toEqual([
    "KR7-PART-01", "KR7-PART-02", "KR7-PART-03", "KR7-PART-04", "KR7-PART-05", "KR7-PART-06", "KR7-PART-07",
  ]);
  expect(ALL_KEYS).toEqual([...lanes.flatMap(([, keys]) => keys), ...r6.flat(), ...KEYS_R7_K2, ...KEYS_R7_K5, ...KEYS_R7_Y2, ...KEYS_R7_PARTS,
    ...KEYS_FB3_INPUTS, ...KEYS_FB3_CONTENT, ...KEYS_FB3_VISUALS]);
});

it("assigns each key to the lane that exports it", () => {
  for (const [owner, keys] of lanes) {
    for (const key of keys) expect(key.owner, key.id).toBe(owner);
  }
});

it("rejects duplicate key ids across lanes", () => {
  const duplicate = { ...buttonSubLine, id: answerOrder.id };
  expect(() => concatKeys([[answerOrder], [duplicate]])).toThrow(/^Duplicate key id "K5a-01"$/);
});

it("preserves both keys when their ids differ", () => {
  expect(concatKeys([[answerOrder], [buttonSubLine]])).toEqual([answerOrder, buttonSubLine]);
});
