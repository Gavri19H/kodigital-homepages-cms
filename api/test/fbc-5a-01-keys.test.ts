import { expect, it } from "vitest";
import { KEYS_5A } from "../src/public/leadgen/dynamic/keys/5a";

it("exports the 19 stored keys in TSV order with their paths and statuses", () => {
  expect(KEYS_5A).toHaveLength(19);
  expect(KEYS_5A.map(({ id, path, status }) => [id, path, status])).toEqual([
    ["K5a-01", "props.dyn.answer_order.order", "new"],
    ["K5a-02", "props.dyn.answer_order.keep_special_last", "new"],
    ["K5a-03", "props.dyn.units.switch_place", "new"],
    ["K5a-04", "props.dyn.units.switch_look", "new"],
    ["K5a-05", "props.dyn.limit.reveal", "widen"],
    ["K5a-06", "props.dyn.limit.gap_s", "widen"],
    ["K5a-08", "props.dyn.answer_motion.picked", "new"],
    ["K5a-09", "props.dyn.answer_motion.ticked", "new"],
    ["K5a-10", "props.dyn.answer_motion.wrong", "new"],
    ["K5a-11", "props.dyn.after_answer.go_to", "new"],
    ["K5a-12", "props.dyn.after_answer.then", "value"],
    ["K5a-13", "props.dyn.choice_look.look", "new"],
    ["K5a-17", "props.dyn.choice_look.order", "new"],
    ["K5a-18", "props.dyn.answer_motion.list_opens", "new"],
    ["K5a-19", "props.dyn.choice_look.dropdown_look", "new"],
    ["K5a-20", "props.dyn.after_answer.message_valid", "new"],
    ["K5a-21", "props.dyn.answer_motion.valid", "new"],
    ["K5a-22", "props.dyn.choice_look.car_look", "new"],
    ["K5a-23", "props.dyn.tick_box.look", "new"],
  ]);
});

it("omits the four dropped ids", () => {
  const ids = KEYS_5A.map(({ id }) => id);
  for (const dropped of ["K5a-07", "K5a-14", "K5a-15", "K5a-16"]) {
    expect(ids).not.toContain(dropped);
  }
});

it("assigns each record and path pair to a single lane 5a part setting", () => {
  const locations = new Set<string>();
  for (const { id, record, path, owner } of KEYS_5A) {
    expect(owner, id).toBe("5a");
    expect(record, id).toBe("part");
    expect(path, id).toMatch(/^props\.dyn\./);
    const location = `${record}:${path}`;
    expect(locations.has(location), location).toBe(false);
    locations.add(location);
  }
});

it("delegates validation for the two widened settings to lane 6a", () => {
  const delegated = KEYS_5A.filter(({ validator }) => validator !== undefined);
  expect(delegated.map(({ id, validator }) => [id, validator])).toEqual([
    ["K5a-05", "6a"],
    ["K5a-06", "6a"],
  ]);
});

it("preserves the registered types and drawn starts", () => {
  expect(KEYS_5A.map(({ type, drawnStart }) => [type, drawnStart])).toEqual([
    ["enum: as_listed / shuffled", "As listed"],
    ["boolean", "True"],
    ["enum: above_answers / under_headline", "Above the answers"],
    ["enum: hidden / segmented / text_links", undefined],
    ["enum: one_by_one (absent = all together)", "One after another"],
    ["number (seconds; floor 0.1, `options.ts:435`)", "0.1"],
    ["enum: none / pop / tick_draws / glow / zoom_the_photo", "Pop; picture answers: Zoom the photo"],
    ["enum: none / tick_draws / pop", "Tick draws in"],
    ["enum: none / shake", "Shake"],
    ["map: answer value → screen public id", undefined],
    ["enum value added: go_to (today: move_after / message_move / message_stay / popup)", undefined],
    [
      "enum: list_circles / picture_right / list_ticks / side_by_side / stacked / big_cards / pills",
      "per entry: choice List with circles; multi-select Picture on the right; yes-no Side by side",
    ],
    ["enum: no_first / yes_first", "No first"],
    ["enum: none / slide_down / fade", "Slide down"],
    ["enum: scroll_wheel", undefined],
    ["SpanText `{text, spans?}`", undefined],
    ["enum: none / tick_appears", "None"],
    ["enum: logo_tiles / buttons / dropdown / list_circles", "Logo tiles"],
    ["enum: switch", undefined],
  ]);
});

it("links each key to its ordered catalogue control ids", () => {
  function controls(parts: readonly string[], path: string) {
    return parts.map(part => `part-${part}/${path}`);
  }
  const choices = ["choice", "picture-answers", "multi-select"];
  const afterAnswerParts = [
    "number", "slider", "date", "email", "phone", "name", "address", "zip", "free-text",
    "amount", "tick-box", "question-group",
  ];
  expect(Object.fromEntries(KEYS_5A.map(({ id, backs }) => [id, backs]))).toEqual({
    "K5a-01": controls(choices, "content/answer-order"),
    "K5a-02": controls(choices, "content/keep-only-this-answer-answers-and-other-last-when-shuffled"),
    "K5a-03": controls(choices, "content/units-for-these-answers/switch-sits"),
    "K5a-04": [
      ...controls(choices, "content/units-for-these-answers/unit-switch-on-the-page"),
      "part-number/style/unit-switch",
    ],
    "K5a-05": controls([...choices, "car"], "animation/answers-come-in"),
    "K5a-06": controls([...choices, "car"], "animation/gap-between-answers"),
    "K5a-08": controls([...choices, "yes-no", "car"], "animation/when-an-answer-is-picked"),
    "K5a-09": ["part-tick-box/animation/when-ticked"],
    "K5a-10": controls([
      ...choices, "dropdown", "number", "date", "email", "phone", "name", "address", "zip",
      "free-text", "amount", "car", "tick-box", "question-group", "contact",
    ], "animation/when-the-answer-is-wrong"),
    "K5a-11": [
      ...controls(["choice", "picture-answers", "yes-no", "dropdown", "car"], "action/next-screen-per-answer"),
      ...controls(["slider", "phone", "zip", "tick-box", "question-group"], "action/after-the-answer"),
    ],
    "K5a-12": controls(afterAnswerParts, "action/after-the-answer"),
    "K5a-13": [],
    "K5a-17": ["part-yes-no/style/order"],
    "K5a-18": ["part-dropdown/animation/when-the-list-opens"],
    "K5a-19": [],
    "K5a-20": controls(afterAnswerParts, "action/message-after-the-answer/message-when-the-answer-is-valid"),
    "K5a-21": controls(["email", "phone", "name", "zip", "free-text", "amount"], "animation/when-the-answer-is-valid"),
    "K5a-22": [],
    "K5a-23": [],
  });
});
