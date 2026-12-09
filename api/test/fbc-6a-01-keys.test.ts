import { expect, it } from "vitest";
import { KEYS_6A } from "../src/public/leadgen/dynamic/keys/6a";

it("exports the stored ids in TSV order with their exact records and paths", () => {
  // contract ENGINE-EXT L1-G4-9, L6a-36
  expect(KEYS_6A).toHaveLength(48);
  expect(KEYS_6A.map(({ id, record, path }) => [id, record, path])).toEqual([
    ["K6a-01", "part", "props.dyn.spacing.space_above_below"],
    ["K6a-03", "part", "props.dyn.text_look.weight"],
    ["K6a-04", "part", "props.dyn.text_look.look"],
    ["K6a-05", "part", "props.dyn.text_look.background"],
    ["K6a-06", "part", "props.dyn.text_look.box_shape"],
    ["K6a-07", "part", "props.dyn.text_motion.words_appear"],
    ["K6a-08", "part", "props.dyn.count_up.speed"],
    ["K6a-09", "part", "props.dyn.compare.rows_under_pictures"],
    ["K6a-10", "part", "props.dyn.compare.shape"],
    ["K6a-11", "part", "props.dyn.compare.handle_colour"],
    ["K6a-12", "part", "props.dyn.compare.handle_hint"],
    ["K6a-13", "part", "props.dyn.compare.look"],
    ["K6a-14", "part", "props.dyn.divider_look.word_middle_line"],
    ["K6a-15", "part", "props.dyn.divider_look.line"],
    ["K6a-16", "part", "props.dyn.divider_look.line_width"],
    ["K6a-17", "part", "props.dyn.divider_look.line_colour"],
    ["K6a-19", "part-type:Stack", "props.background"],
    ["K6a-20", "part-type:Columns", "props.align"],
    ["K6a-21", "part-type:Columns", "props.gap"],
    ["K6a-22", "part", "props.dyn.show_as.space_between_slides"],
    ["K6a-23", "part", "props.dyn.show_as.dot_tab_colour"],
    ["K6a-24", "part", "props.dyn.show_as.pause_while_touched"],
    ["K6a-25", "part", "props.dyn.show_as.transition"],
    ["K6a-26", "part", "props.dyn.show_as.open_sign"],
    ["K6a-27", "part", "props.dyn.show_as.opening"],
    ["K6a-28", "part", "props.dyn.show_as.fold_look"],
    ["K6a-29", "part-type:Stack", "props.shadow"],
    ["K6a-30", "part-type:Stack", "props.padding"],
    ["K6a-31", "part", "props.dyn.stick.leave_room"],
    ["K6a-32", "part", "props.dyn.stick.arrives"],
    ["K6a-33", "part", "props.dyn.stick.hide"],
    ["K6a-34", "part", "props.dyn.scratch.under_cover"],
    ["K6a-35", "part", "props.dyn.scratch.how_opens"],
    ["K6a-36", "part", "props.dyn.scratch.cover_pattern"],
    ["K6a-37", "part", "props.dyn.scratch.size"],
    ["K6a-38", "part", "props.dyn.scratch.reveal_at_percent"],
    ["K6a-39", "part", "props.dyn.scratch.gift_appears"],
    ["K6a-40", "part", "props.dyn.scratch.saved_as"],
    ["K6a-42", "part", "props.dyn.scratch.on_reveal"],
    ["K6a-43", "quote-area:progress", "fill.fills"],
    ["K6a-44", "quote-area:flow", "screens[].header"],
    ["K6a-45", "quote-area:flow", "screens[].logo"],
    ["K6a-46", "quote-area:flow", "screens[].background"],
    ["K6a-47", "quote-area:flow", "screens[].keep_on_top"],
    ["K6a-48", "quote-area:flow", "screens[].background_role"],
    ["K6a-49", "quote-area:flow", "screens[].background_media"],
    ["K6a-50", "part", "props.dyn.label_for_input"],
    // contract ENGINE-EXT L1-G4-9, L6a-36
    ["K6a-51", "part-type:CardPanel", "props.background"],
  ]);
});

it("omits the dropped ids and retains the transition value extension", () => {
  const ids = KEYS_6A.map(key => key.id);
  for (const dropped of ["K6a-02", "K6a-18", "K6a-41"]) {
    expect(ids).not.toContain(dropped);
  }
  for (const key of KEYS_6A) {
    // contract ENGINE-EXT L1-G4-9, L6a-36
    expect(key.status, key.id).toBe(["K6a-25", "K6a-51"].includes(key.id) ? "value" : "new");
  }
});

it("keeps lane 6a ownership and identifies the validators for part types and screens", () => {
  const validators: Record<string, string> = {
    "part-type:Stack": "8a",
    "part-type:Columns": "8a",
    "quote-area:flow": "10",
  };
  for (const key of KEYS_6A) {
    expect(key.owner, key.id).toBe("6a");
    expect(key.validator, key.id).toBe(validators[key.record]);
  }
});

it("uses each storage path only once within its record", () => {
  const pairs = KEYS_6A.map(({ record, path }) => JSON.stringify([record, path]));
  expect(new Set(pairs).size).toBe(pairs.length);
});

it("uses catalogue control ids and preserves shared and empty bindings", () => {
  for (const key of KEYS_6A) {
    for (const control of key.backs) {
      expect(control, key.id).toMatch(/^[a-z0-9-]+(?:\/[a-z0-9-]+){2,}$/);
    }
  }
  expect(KEYS_6A.find(key => key.id === "K6a-01")?.backs).toHaveLength(59);
  expect(KEYS_6A.find(key => key.id === "K6a-24")?.backs).toEqual([
    "part-slides/animation/pause-while-touched",
    "part-reviews/animation/more-motion/pause-while-touched",
  ]);
  expect(KEYS_6A.filter(key => key.backs.length === 0).map(key => key.id)).toEqual([
    "K6a-17", "K6a-25", "K6a-28", "K6a-42",
  ]);
});
