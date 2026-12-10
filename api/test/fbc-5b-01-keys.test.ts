import { expect, it } from "vitest";
import { KEYS_5B } from "../src/public/leadgen/dynamic/keys/5b";

it("exports the stored IDs, record paths and backing control IDs in registry order", () => {
  const requiredMessageControls = [
    "choice", "picture-answers", "multi-select", "yes-no", "dropdown", "number", "slider",
    "date", "email", "phone", "name", "address", "zip", "free-text", "amount", "car", "question-group",
  ].map(part => `part-${part}/action/if-it-is-not-answered-say`);
  const textBoxControls = [
    "dropdown", "number", "date", "email", "phone", "name", "address", "zip", "free-text", "amount",
  ].map(part => `part-${part}/style/text-in-the-box`);

  // contract fn-values-picker/format/round-to, L5b-41
  expect(KEYS_5B).toHaveLength(41);
  expect(KEYS_5B.map(({ id, record, path, backs }) => [id, record, path, backs])).toEqual([
    ["K5b-01", "part", "props.dyn.button_look.sub_line", ["part-button/content/small-line-under-the-label"]],
    ["K5b-02", "part", "props.dyn.button_look.look", []],
    ["K5b-03", "section", "continue_timing.mode", ["part-button/action/can-be-tapped"]],
    ["K5b-04", "part", "props.dyn.messages.if_not_answered", requiredMessageControls],
    ["K5b-05", "part", "props.dyn.input_look.text_box", textBoxControls],
    ["K5b-06", "part", "props.dyn.live_line.live_line_under", [
      "part-number/content/live-line-under-the-answer", "part-date/content/live-line-under-the-date",
    ]],
    ["K5b-07", "part", "props.dyn.live_line.live_line_look", ["part-number/style/live-line-look"]],
    ["K5b-08", "part", "props.dyn.live_line.live_line_appears", [
      "part-number/animation/when-the-live-line-appears", "part-date/animation/when-the-live-line-appears",
    ]],
    ["K5b-09", "part", "props.dyn.number_look.look", []],
    ["K5b-10", "part", "props.dyn.slider_look.number_format", ["part-slider/content/number-format"]],
    ["K5b-11", "part", "props.dyn.slider_look.value_shown", ["part-slider/style/value-shown"]],
    ["K5b-12", "part", "props.dyn.slider_look.track_thickness", ["part-slider/style/track-thickness"]],
    ["K5b-13", "part", "props.dyn.slider_look.while_dragging", ["part-slider/animation/while-dragging"]],
    ["K5b-14", "part", "props.dyn.slider_look.look", []],
    ["K5b-15", "part", "props.dyn.date_look.add_no_specific", ["part-date/content/add-a-no-specific-date-answer"]],
    ["K5b-16", "part", "props.dyn.date_look.no_date_label", ["part-date/content/its-label"]],
    ["K5b-17", "part", "props.dyn.input_look.clear_button_box", ["part-date/style/clear-button-in-the-box"]],
    ["K5b-18", "part", "props.dyn.date_look.date_order", ["part-date/style/date-order"]],
    ["K5b-19", "part", "props.dyn.date_look.look", []],
    ["K5b-20", "part", "props.dyn.email_check.suggest_fix_common", [
      "part-email/content/suggest-a-fix-for-common-typos-gmial-com-gmail-com",
    ]],
    ["K5b-21", "part", "props.dyn.email_check.blocked_domains", ["part-email/content/emails-that-are-never-accepted"]],
    ["K5b-22", "part", "props.dyn.phone_country.country", ["part-phone/content/country"]],
    ["K5b-24", "part", "props.dyn.input_look.name_full", []],
    ["K5b-25", "part", "props.dyn.input_look.name_layout", []],
    ["K5b-26", "part", "props.dyn.input_look.layout_boxes", ["part-address/style/layout-of-the-boxes"]],
    ["K5b-27", "part", "props.dyn.answer_motion.lookup_fills_boxes", ["part-address/animation/when-the-lookup-fills-the-boxes"]],
    ["K5b-28", "part", "props.dyn.zip_town.show_town_under", ["part-zip/content/show-the-town-under-the-box"]],
    ["K5b-29", "part", "props.dyn.input_look.box_size", ["part-free-text/content/box-size"]],
    ["K5b-30", "part", "props.dyn.input_look.format", ["part-amount/content/show-thousands-separators-while-typing"]],
    ["K5b-32", "part", "props.dyn.group_look.look", ["part-question-group/style/look", "part-contact/style/look"]],
    ["K5b-33", "part", "props.dyn.group_look.line_between_questions", ["part-question-group/style/line-between-questions"]],
    ["K5b-35", "quote-area:variables", "timers[].counts_to", []],
    ["K5b-36", "quote-area:variables", "timers[].at_zero", ["fn-values/timer/at-zero-also"]],
    ["K5b-37", "part", "props.dyn.vars.spans.*.format", ["fn-values-picker/format/letters"]],
    ["K5b-38", "part", "props.dyn.vars.spans.*.fallback", [
      "fn-values-picker/format/if-there-is-no-answer-show", "part-exit-offer/content/when-an-answer-is-empty-show",
    ]],
    ["K5b-39", "quote-area:variables", "calcs[].tree.op", [
      "fn-values/calculation/words-for-each-answer-when-chosen", "fn-values/calculation/kind",
    ]],
    ["K5b-41", "part", "props.dyn.button_look.letters", ["part-button/style/letters"]],
    ["K5b-42", "part", "props.dyn.button_look.width", ["part-button/style/width"]],
    ["K5b-43", "section", "continue_timing.part", ["part-button/action/which-part"]],
    ["K5b-44", "section", "continue_timing.until", ["part-button/action/until-then"]],
    ["K5b-45", "part", "props.dyn.vars.spans.*.round", ["fn-values-picker/format/round-to"]],
  ]);
});

it("omits the four IDs that bind existing settings or were merged", () => {
  const ids = KEYS_5B.map(key => key.id);
  for (const dropped of ["K5b-23", "K5b-31", "K5b-34", "K5b-40"]) {
    expect(ids).not.toContain(dropped);
  }
});

it("assigns one unique dotted storage path per record and key", () => {
  // KEYS.md allows snake_case names, map wildcards, array items and filtered array items.
  const pathSegment = /^(?:[a-z_][a-z0-9_]*|\*)(?:\[(?:[a-z_][a-z0-9_]*=[a-z0-9_]+)?\])*$/;
  const seen = new Set<string>();
  for (const { id, record, path } of KEYS_5B) {
    for (const segment of path.split(".")) expect(segment, `${id} ${path}`).toMatch(pathSegment);
    const location = `${record}/${path}`;
    expect(seen.has(location), `${id} repeats ${location}`).toBe(false);
    seen.add(location);
  }
});

it("pins ownership, value extensions and delegated validators", () => {
  const statuses = new Map([
    ["K5b-03", "value"], ["K5b-09", "widen"], ["K5b-37", "value"], ["K5b-39", "value"],
  ]);
  const validators = new Map([["K5b-03", "6a"], ["K5b-09", "5a"], ["K5b-27", "5a"]]);
  for (const key of KEYS_5B) {
    expect(key.owner, key.id).toBe("5b");
    expect(key.status, key.id).toBe(statuses.get(key.id) ?? "new");
    expect(key.validator, key.id).toBe(validators.get(key.id));
  }
});

it("preserves the documented types and optional drawn starts", () => {
  const descriptors = Object.fromEntries(KEYS_5B.map(({ id, type, drawnStart }) => [
    id, drawnStart === undefined ? [type] : [type, drawnStart],
  ]));
  expect(descriptors).toEqual({
    "K5b-01": ["string"],
    "K5b-02": ["enum: fill / outline / soft / text_link", "Filled"],
    "K5b-03": ['union value added: { mode: "valid_answers" }'],
    "K5b-04": ["string"],
    "K5b-05": ["enum: left / centre", "Left"],
    "K5b-06": ["object"],
    "K5b-07": ["enum: banner / card / plain_text", "Banner"],
    "K5b-08": ["enum: none / fade_up / slide_down / count_up", "Fade up"],
    "K5b-09": ["enum value added: stepper (today: big); forTypes += Amount (CurrencyInputQuestion) for the existing big look"],
    "K5b-10": ["string: `FORMAT_DEFS` id (thousands / compact / dec2 / whole)", "whole"],
    "K5b-11": ["enum: big_above / bubble_over_handle / hidden", "Big above"],
    "K5b-12": ["enum: thin / medium / thick", "Medium"],
    "K5b-13": ["enum: none / number_counts / handle_grows", "Number counts"],
    "K5b-14": ["enum: ruler"],
    "K5b-15": ["boolean", "True"],
    "K5b-16": ["string"],
    "K5b-17": ["boolean", "False"],
    "K5b-18": ["enum: day_month_year / month_day_year / by_country", "By the visitor’s country"],
    "K5b-19": ["enum: day_month_year_boxes / scroll_wheels / calendar_on_page / year_only"],
    "K5b-20": ["boolean", "True"],
    "K5b-21": ["string[] (plain domains, matched exactly)"],
    "K5b-22": ["object"],
    "K5b-24": ["boolean (true = first and last name in one box)"],
    "K5b-25": ["enum: side_by_side / stacked", "Side by side"],
    "K5b-26": ["enum: street_then_city_state / one_under_another / one_box_only", "Street, then city · state · ZIP"],
    "K5b-27": ["enum: none / one_by_one / fade", "Fill in one by one"],
    "K5b-28": ["boolean", "True"],
    "K5b-29": ["enum: one_line / several_lines", "One line"],
    "K5b-30": ["string: `FORMAT_DEFS` id (thousands)", "thousands"],
    "K5b-32": ["enum: label_left_right / label_above / two_per_row / labels_inside / underline", "Labels above"],
    "K5b-33": ["boolean", "True"],
    "K5b-35": ['object: { kind: "date" / "value", value: ValueRef }'],
    "K5b-36": ["enum: hide_parts / go_screen; + `timers[].at_zero_screen` (screen public id)", "Hide timer parts"],
    "K5b-37": ["string: `FORMAT_DEFS` id; new ids text_lower / text_capitalised / text_caps"],
    "K5b-38": ["string"],
    "K5b-39": [
      "CalcNode `op` values added: answer_words (args: answer var + map answer value → words), points_total (args: answer vars + points per answer); at any depth of the tree",
    ],
    // contract part-button Style and Action, L5b-40
    "K5b-41": ["enum: as_typed / caps_spaced", "CAPITALS, spaced"],
    "K5b-42": ["enum: fit / full", "Full width"],
    "K5b-43": ["string: question_id of a part on this screen"],
    "K5b-44": ["enum: dimmed / hidden", "Dimmed"],
    // contract fn-values-picker/format/round-to, L5b-41
    "K5b-45": ["enum: whole / dec1 / dec2", "Whole"],
  });
});
