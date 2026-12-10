import { expect, it } from "vitest";
import { KEYS_7B } from "../src/public/leadgen/dynamic/keys/7b";

it("exports the 35 stored rows in registry order, skipping K7b-05 and K7b-26", () => {
  expect(KEYS_7B).toHaveLength(35); // contract ENGINE-EXT L1-G4-15, L7b-22
  expect(KEYS_7B.map(({ id, record, path }) => [id, record, path])).toEqual([
    ["K7b-01", "part", "props.dyn.motion.turns"],
    ["K7b-02", "part", "props.dyn.motion.hidden_question_appears"],
    ["K7b-03", "part", "props.dyn.motion.picture_motion"],
    ["K7b-04", "part", "props.dyn.motion.line_draws"],
    ["K7b-06", "part-type:LoadingSteps", "props.steps_not_started"],
    ["K7b-07", "part-type:LoadingSteps", "props.step_seconds"],
    ["K7b-08", "part-type:LoadingSteps", "props.tick_appears"],
    ["K7b-09", "part-type:LoadingSteps", "props.look"],
    ["K7b-10", "quote-area:popups", "rules[].trigger"],
    ["K7b-11", "part", "props.dyn.button_look.look"],
    ["K7b-12", "part-type:Timer", "props.digits_change"],
    ["K7b-13", "part-type:Timer", "props.last_minute"],
    ["K7b-14", "part-type:Timer", "props.bar_that_empties"],
    ["K7b-15", "part-type:Timer", "props.timer_id"],
    ["K7b-16", "part-type:InPageProgress", "props.fills_current_step"],
    ["K7b-17", "part-type:InPageProgress", "props.fill_seconds"],
    ["K7b-18", "part-type:InPageProgress", "props.current_step_motion"],
    ["K7b-19", "part-type:InPageProgress", "props.look"],
    ["K7b-20", "part-type:InPageProgress", "props.current_step_from"],
    ["K7b-21", "part", "props.dyn.after_answer.icon"],
    ["K7b-22", "theme", "dyn.toast.appear"],
    ["K7b-23", "theme", "dyn.popups.takes"],
    ["K7b-24", "theme", "dyn.popups.page_behind"],
    ["K7b-25", "quote-area:popups", "rules[].if_another_open"],
    ["K7b-27", "theme", "dyn.popups.close_button"],
    ["K7b-28", "theme", "dyn.popups.tap_outside_closes"],
    ["K7b-29", "theme", "dyn.popups.width_desktop"],
    ["K7b-30", "theme", "dyn.popups.shape"],
    ["K7b-31", "section", "reveal"],
    ["K7b-32", "part-type:LoadingSteps", "props.pause_for_popup"],
    ["K7b-33", "part-type:Timer", "props.digits_look"],
    ["K7b-34", "part-type:InPageProgress", "props.current_step_value"],
    ["K7b-35", "theme", "dyn.toast.leave"],
    ["K7b-36", "part-type:InPageProgress", "props.step_texts"], // contract ENGINE-EXT L1-G4-7, L7b-21
    ["K7b-37", "part-type:InPageProgress", "props.done_steps"], // contract ENGINE-EXT L1-G4-15, L7b-22
  ]);
});

it("assigns each key to lane 7b and one unique dotted path within its record", () => {
  const pathSegment = /^(?:[a-z_][a-z0-9_]*|\*)(?:\[(?:[a-z_][a-z0-9_]*=[a-z0-9_]+)?\])*$/;
  const locations = new Set<string>();
  for (const { id, owner, record, path } of KEYS_7B) {
    expect(owner, id).toBe("7b");
    for (const segment of path.split(".")) {
      expect(segment, `${id} ${path}`).toMatch(pathSegment);
    }
    const location = `${record}/${path}`;
    expect(locations.has(location), location).toBe(false);
    locations.add(location);
  }
});

it("pins the two value additions and the shared button look validator", () => {
  const exceptions = KEYS_7B.filter(key => key.status !== "new" || key.validator !== undefined);
  expect(exceptions.map(({ id, status, validator }) => [id, status, validator])).toStrictEqual([
    ["K7b-10", "value", undefined],
    ["K7b-11", "shared:K5b-02", "5b"],
    ["K7b-30", "value", undefined],
  ]);
});

it("preserves the drawn starts supplied by the catalogue", () => {
  const drawn = KEYS_7B.filter(key => "drawnStart" in key);
  expect(drawn.map(({ id, drawnStart }) => [id, drawnStart])).toEqual([
    ["K7b-01", "Pulse once"],
    ["K7b-02", "Slide down"],
    ["K7b-03", "None"],
    ["K7b-04", "No"],
    ["K7b-06", "Shown, dimmed"],
    ["K7b-08", "Pops in"],
    ["K7b-09", "Bar under label"],
    ["K7b-12", "Tick"],
    ["K7b-13", "Pulses"],
    ["K7b-14", "Smoothly"],
    ["K7b-16", "On open"],
    ["K7b-18", "Pulses once"],
    ["K7b-19", "Numbered"],
    ["K7b-21", "From the message"],
    ["K7b-24", "Dims"],
    ["K7b-25", "Wait, then open"],
    ["K7b-27", "None"],
    ["K7b-28", "False"],
    ["K7b-32", "True"],
    ["K7b-37", "Tick"], // contract ENGINE-EXT L1-G4-15, L7b-22
  ]);
});

it("keeps catalogue control IDs separate when two controls share the popup queue setting", () => {
  expect(KEYS_7B.find(key => key.id === "K7b-25")?.backs).toEqual([
    "part-popup/action/if-another-pop-up-is-open",
    "fn-popups/where-and-how-often/if-another-pop-up-is-open",
  ]);
});
