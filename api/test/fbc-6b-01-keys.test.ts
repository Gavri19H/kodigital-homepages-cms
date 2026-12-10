import { expect, it } from "vitest";
import { KEYS_6B } from "../src/public/leadgen/dynamic/keys/6b";

it("exports 41 stored keys owned by 6b with distinct IDs and record/path pairs", () => {
  const ids = KEYS_6B.map(key => key.id);
  const locations = KEYS_6B.map(({ record, path }) => JSON.stringify([record, path]));

  // contract fn-ai-pictures crop, L6b-31
  expect(KEYS_6B).toHaveLength(41);
  expect(ids).not.toContain("K6b-05");
  expect(new Set(ids).size).toBe(KEYS_6B.length);
  expect(new Set(locations).size).toBe(KEYS_6B.length);
  for (const { id, owner } of KEYS_6B) expect(owner, id).toBe("6b");
});

it("matches each ID to its record, stored path and type in registry order", () => {
  expect(KEYS_6B.map(({ id, record, path, type }) => [id, record, path, type])).toEqual([
    ["K6b-01", "part", "props.dyn.answer_media.tile_size", "enum: small / medium / large / fill_row"],
    ["K6b-02", "part-type:BigNumber", "props.number_mode", "enum: one / range"],
    ["K6b-03", "part-type:BigNumber", "props.tiles_under_number", "array of rows"],
    ["K6b-04", "part-type:BigNumber", "props.inside_tile", "enum: value_over_label / label_above_value_icon"],
    ["K6b-06", "part-type:BigNumber", "props.number", "ValueRef (a typed number or a value)"],
    ["K6b-07", "part-type:BigNumber", "props.look",
      "enum: plain / card / soft_tint / circle / solid_panel / tiles_row / number_and_tiles"],
    ["K6b-08", "part", "props.dyn.picture.crop", "object: { x, y, w, h } (0–1) + focus { x, y } (0–1)"],
    ["K6b-09", "part", "props.dyn.picture.picture_changes", "boolean"],
    ["K6b-10", "part", "props.dyn.picture.per_answer", "array of rows"],
    ["K6b-11", "part", "props.dyn.picture.shadow", "enum: none / soft"],
    ["K6b-12", "part-type:ImageBlock", "props.image_fit", "enum: cover / contain"],
    ["K6b-13", "part", "props.dyn.picture.edge_to_edge", "boolean"],
    ["K6b-14", "part-type:Table", "props.columns", "string[] (the column headings)"],
    ["K6b-15", "part-type:Table", "props.rows[][].spans", "SpanMap (`l2/shared/types.ts:3`): answers and values in cells"],
    ["K6b-16", "part-type:Table", "props.look", "enum: lines / striped / card"],
    ["K6b-17", "part-type:Table", "props.rows_appear", "enum: one_by_one (absent = together)"],
    ["K6b-18", "part", "props.dyn.icon_list.columns_phones", "enum: 1 / 2"],
    ["K6b-19", "part", "props.dyn.icon_list.icon_size", "enum: small / medium / large"],
    ["K6b-20", "part", "props.dyn.icon_list.ticks", "enum: shown / tick_one_one"],
    ["K6b-21", "part", "props.dyn.icon_list.items", "array: [{ icon, title, line }]"],
    ["K6b-22", "part", "props.dyn.icon_list.items[].icon",
      "object: { kind: emoji / icon / picture, emoji?, icon?, media? } (AnswerMediaItem shape)"],
    ["K6b-23", "part", "props.dyn.icon_list.colour", "theme role (today: success / accent)"],
    ["K6b-24", "part", "props.dyn.trust_look.logo_colour", "enum: original / greyed_out"],
    ["K6b-25", "part", "props.dyn.trust_look.badges_look", "enum: pills"],
    ["K6b-26", "part", "props.dyn.trust_look.logos_title", "string"],
    ["K6b-27", "part", "props.dyn.legal.links",
      "array: [{ label, to: site_page / popup / text_popup, page? / popup? / text? }]"],
    ["K6b-28", "part", "props.dyn.legal.link_colour", "theme role (one of the 14)"],
    ["K6b-29", "part", "props.dyn.trust_look.logos_motion", "enum: still / scroll_loop"],
    ["K6b-30", "part-type:BigNumber", "props.number_to", "ValueRef: the far end of a range (absent = a single value)"],
    ["K6b-31", "part", "props.dyn.legal.links[].url", "string: a web address (absent = the page link as today)"],
    ["K6b-32", "part-type:Table", "props.text_size", "enum: small / medium"],
    ["K6b-33", "part-type:Table", "props.alignment", "enum: left / centre"],
    ["K6b-34", "part-type:BigNumber", "props.before", "string"],
    ["K6b-35", "part-type:BigNumber", "props.after", "string"],
    ["K6b-36", "part-type:BigNumber", "props.label", "string"],
    ["K6b-37", "part-type:BigNumber", "props.small_line", "string"],
    ["K6b-38", "part-type:BigNumber", "props.tiles_per_row", "enum: 1 / 2 / 3 / 4"],
    ["K6b-39", "part-type:Table", "props.rows", "SpanText[][]"],
    ["K6b-40", "part-type:Table", "props.heading_row", "boolean"],
    ["K6b-41", "part-type:Table", "props.last_column", "enum: bold / a theme role, one of the 14 (absent = same as the others)"],
    ["K6b-42", "part", "props.dyn.picture.crop_to", "enum: face / centre / top"], // contract fn-ai-pictures crop, L6b-31
  ]);
});

it("identifies the widened fields, shared table spans and delegated validator", () => {
  const exceptions = KEYS_6B.filter(key => key.status !== "new" || key.validator !== undefined);
  expect(exceptions.map(({ id, status, validator }) => [id, status, validator])).toStrictEqual([
    ["K6b-12", "widen", "8a"],
    ["K6b-15", "shared:K6b-39", undefined],
    ["K6b-23", "widen", undefined],
  ]);
});

it("preserves the catalogue's drawn starts and control IDs for each key", () => {
  const controls = KEYS_6B.filter(key => key.drawnStart !== undefined || key.backs.length > 0);
  expect(controls.map(({ id, drawnStart, backs }) => [id, drawnStart, backs])).toStrictEqual([
    ["K6b-01", "Fill the row", ["part-picture-answers/style/tile-size"]],
    ["K6b-02", "A range (from – to)", ["part-highlight/content/number"]],
    ["K6b-03", undefined, ["part-highlight/content/tiles-under-the-number"]],
    ["K6b-04", "Value over label", ["part-highlight/style/inside-a-tile"]],
    ["K6b-07", "Number and tiles", ["part-highlight/style/look"]],
    ["K6b-08", undefined, ["part-picture/content/crop"]],
    ["K6b-09", "False", ["part-picture/content/picture-changes-with-an-answer"]],
    ["K6b-10", undefined, ["part-picture/content/picture-for-each-answer"]],
    ["K6b-11", "None", ["part-picture/style/shadow"]],
    ["K6b-16", "Card", []],
    ["K6b-18", "2", ["part-iconlist/style/columns-on-phones"]],
    ["K6b-19", "Medium", ["part-iconlist/style/icon-size"]],
    ["K6b-20", "Shown", ["part-iconlist/animation/ticks"]],
    ["K6b-24", "Greyed out", ["part-trust/style/logos"]],
    ["K6b-25", undefined, ["part-trust/style/badges-look"]],
    ["K6b-29", "Still", ["part-trust/style/logos"]],
    ["K6b-30", undefined, ["part-highlight/content/the-number"]],
    ["K6b-31", undefined, ["part-legal/content/links-in-the-text"]],
    ["K6b-32", "Medium", ["part-table/style/text-size"]],
    ["K6b-33", "Left", ["part-table/style/alignment"]],
    ["K6b-38", "3", ["part-highlight/style/tiles-per-row"]],
    ["K6b-42", "Keep the face in frame", ["fn-ai-pictures/size-and-crop/crop-to-the-box"]], // contract fn-ai-pictures crop, L6b-31
  ]);
});
