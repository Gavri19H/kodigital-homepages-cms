import { expect, it } from "vitest";
import { KEYS_7A } from "../src/public/leadgen/dynamic/keys/7a";

it("exports 73 distinct ids and leaves the three dropped ids vacant", () => {
  const ids = KEYS_7A.map(({ id }) => id);
  expect(ids).toHaveLength(73); // contract ENGINE-EXT L1-G4-35, L7a-34
  expect(new Set(ids).size).toBe(ids.length);
  for (const dropped of ["K7a-20", "K7a-21", "K7a-52"]) {
    expect(ids).not.toContain(dropped);
  }
});

it("pins every record and stored path in registry order", () => {
  expect(KEYS_7A.map(({ id, record, path }) => [id, record, path])).toEqual([
    ["K7a-01", "part-type:LoadingSteps", "props.bar_ends"],
    ["K7a-02", "part-type:Visual", "props.ring.ring_ends"],
    ["K7a-03", "part-type:Visual", "props.fill.curve"],
    ["K7a-04", "part-type:Visual", "props.ring.pulse_tick"],
    ["K7a-05", "part-type:Visual", "props.ring.size"],
    ["K7a-06", "part-type:Visual", "props.note_under_chart"],
    ["K7a-07", "part-type:Visual", "props.line.point_labels"],
    ["K7a-08", "part-type:Visual", "props.line.point_markers"],
    ["K7a-09", "part-type:Visual", "props.line.middle_points"],
    ["K7a-10", "part-type:Visual", "props.line.side_label"],
    ["K7a-11", "part-type:Visual", "props.height"],
    ["K7a-12", "part-type:Visual", "props.grid_lines"],
    ["K7a-13", "part-type:Visual", "props.grid_lines_behind"],
    ["K7a-14", "part-type:Visual", "props.line.callout_timing"],
    ["K7a-15", "part-type:Visual", "props.line.points_appear"],
    ["K7a-16", "part-type:Visual", "props.bars.number_headline_follows"],
    ["K7a-17", "part-type:Visual", "props.bars.value_position"],
    ["K7a-18", "part-type:Visual", "props.bars.icon"],
    ["K7a-19", "part", "props.dyn.count_up"],
    ["K7a-22", "part-type:Visual", "props.bars.direction"],
    ["K7a-23", "part-type:Reviews", "props.reviews[].conditional"],
    ["K7a-24", "part-type:Visual", "props.bars.sort"],
    ["K7a-25", "part-type:Visual", "props.cycle.word_middle"],
    ["K7a-26", "part-type:Visual", "props.cycle.words_sit"],
    ["K7a-27", "part-type:Visual", "props.cycle.size"],
    ["K7a-28", "part-type:Visual", "props.cycle.gap_between_words"],
    ["K7a-29", "part-type:Visual", "props.cycle.lines_appear"],
    ["K7a-30", "part-type:Visual", "props.cycle.lit_words"],
    ["K7a-31", "part-type:Visual", "props.cycle.repeat"],
    ["K7a-32", "part-type:Visual", "props.cycle.shape"],
    ["K7a-33", "part-type:Visual", "props.cycle.line_style"],
    ["K7a-34", "part-type:Visual", "props.scale.show_title_page"],
    ["K7a-35", "part-type:Visual", "props.scale.reference_mark"],
    ["K7a-36", "part-type:Visual", "props.scale.numbers_under_zone"],
    ["K7a-37", "part-type:Visual", "props.scale.zone_messages"],
    ["K7a-38", "part-type:Visual", "props.scale.your_zone_label"],
    ["K7a-39", "part-type:Visual", "props.scale.bubble"],
    ["K7a-40", "part-type:Visual", "props.scale.marker"],
    ["K7a-41", "part-type:Visual", "props.scale.track"],
    ["K7a-42", "part-type:Rating", "props.score"],
    ["K7a-43", "part-type:Rating", "props.line_under_stars"],
    ["K7a-44", "part-type:Rating", "props.store_badges"],
    ["K7a-45", "part-type:Rating", "props.laurel_badge_text"],
    ["K7a-46", "part-type:Rating", "props.show"],
    ["K7a-47", "part-type:Rating", "props.size"],
    ["K7a-48", "part-type:Rating", "props.alignment"],
    ["K7a-49", "part-type:Rating", "props.stars_fill"],
    ["K7a-50", "part-type:Rating", "props.fill_seconds"],
    ["K7a-51", "part-type:Rating", "props.avatar.picture"],
    ["K7a-53", "part-type:Reviews", "props.fields"],
    ["K7a-54", "part-type:Reviews", "props.order"],
    ["K7a-55", "part-type:Reviews", "props.name_place"],
    ["K7a-56", "part-type:Reviews", "props.stars_shown"],
    ["K7a-57", "part-type:Reviews", "props.columns_desktop"],
    ["K7a-58", "part-type:Reviews", "props.reviews"],
    ["K7a-59", "part-type:Reviews", "props.layout"],
    ["K7a-60", "part-type:Reviews", "props.card"],
    ["K7a-61", "part-type:PlanStages", "props.small_bar_fills"],
    ["K7a-62", "part-type:PlanStages", "props.next_label"],
    ["K7a-63", "part-type:PlanStages", "props.stages"],
    ["K7a-64", "part-type:Story", "props.logo_photo_slides"],
    ["K7a-65", "part-type:Story", "props.text_comes"],
    ["K7a-66", "part-type:Story", "props.photo_motion"],
    ["K7a-67", "part-type:Story", "props.visitor_can"],
    ["K7a-68", "part-type:Story", "props.slides"],
    ["K7a-69", "part-type:Story", "props.look"],
    ["K7a-70", "part-type:Story", "props.story_bars"],
    ["K7a-71", "part-type:Visual", "props.ring.thickness"],
    ["K7a-72", "part-type:Visual", "props.cycle.arrows"],
    ["K7a-73", "part-type:Visual", "props.scale.marker_look"],
    ["K7a-74", "part-type:PlanStages", "props.tabs_look"],
    ["K7a-75", "part-type:Visual", "props.ring.look"], // contract ENGINE-EXT L1-G4-16, L7a-33
    ["K7a-76", "part-type:Visual", "props.bars.items[].conditional"], // contract ENGINE-EXT L1-G4-35, L7a-34
  ]);
});

it("assigns each stored key to lane 7a and one unique dotted path in its record", () => {
  const segment = /^(?:[a-z_][a-z0-9_]*|\*)(?:\[(?:[a-z_][a-z0-9_]*=[a-z0-9_]+)?\])*$/;
  const locations = new Set<string>();
  for (const { id, owner, record, path } of KEYS_7A) {
    expect(owner, id).toBe("7a");
    for (const name of path.split(".")) expect(name, id).toMatch(segment);
    const location = [record, path].join("/");
    expect(locations.has(location), location).toBe(false);
    locations.add(location);
  }
});

it("pins the widened keys, added values and cross-lane validators", () => {
  const existing = KEYS_7A.filter(({ status }) => status !== "new");
  expect(existing.map(({ id, status }) => [id, status])).toEqual([
    ["K7a-19", "widen"],
    ["K7a-22", "value"],
    ["K7a-46", "widen"],
    ["K7a-51", "value"],
  ]);

  const delegated = KEYS_7A.filter(({ validator }) => validator !== undefined);
  expect(delegated.map(({ id, validator }) => [id, validator])).toEqual([
    ["K7a-01", "7b"],
    ["K7a-19", "6a"],
  ]);
});

it("keeps catalogue start text, empty cells and multi-control bindings", () => {
  const byId = new Map(KEYS_7A.map(key => [key.id, key]));
  expect(byId.get("K7a-03")).toMatchObject({
    type: "enum: steady / slows_end / stops_starts_like_real",
    drawnStart: "Stops and starts like real loading",
    backs: ["part-ring-loader/animation/speed", "part-scale/animation/speed"],
  });
  expect(byId.get("K7a-05")?.backs).toEqual([]);
  expect(byId.get("K7a-05")).not.toHaveProperty("drawnStart");
  expect(byId.get("K7a-36")).toMatchObject({ type: "boolean", drawnStart: "False" });
  expect(byId.get("K7a-42")).toMatchObject({ type: "string", drawnStart: "4.8" });
  expect(byId.get("K7a-46")?.backs).toEqual(["part-rating/style/laurel-badge-text", "part-rating/style/look"]);
  expect(byId.get("K7a-53")?.drawnStart).toBe('["Stars", "Text", "Name"]');
});
