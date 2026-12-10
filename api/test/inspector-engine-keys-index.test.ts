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

it("concatenates all eleven lane arrays in lane order", () => {
  for (const [owner, keys] of lanes) expect(Array.isArray(keys), owner).toBe(true);
  expect(ALL_KEYS).toEqual(lanes.flatMap(([, keys]) => keys));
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
