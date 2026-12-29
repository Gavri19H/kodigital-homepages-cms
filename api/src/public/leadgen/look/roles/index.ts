// Every look role file in shape.v2.json order, with container roles before their child roles.
// A new role = its shape entry + its file here (one import line + one list entry); look/roles.ts checks the list
// against the shape at load. _template.ts is an example only and is not imported.
import type { RoleDef } from "../roles";
import { role as page } from "./page";
import { role as question_card } from "./question_card";
import { role as column } from "./column";
import { role as header_row } from "./header_row";
import { role as progress_row } from "./progress_row";
import { role as progress_track } from "./progress_track";
import { role as progress_fill } from "./progress_fill";
import { role as progress_label } from "./progress_label";
import { role as pinned_bar } from "./pinned_bar";
import { role as popup } from "./popup";
import { role as footer_row } from "./footer_row";
import { role as frame_background } from "./frame_background";
import { role as back_button } from "./back_button";
import { role as headline } from "./headline";
import { role as sub_line } from "./sub_line";
import { role as body_text } from "./body_text";
import { role as helper_text } from "./helper_text";
import { role as legal_text } from "./legal_text";
import { role as highlight } from "./highlight";
import { role as big_number } from "./big_number";
import { role as field_label } from "./field_label";
import { role as error_text } from "./error_text";
import { role as chart_label } from "./chart_label";
import { role as chart_drawing } from "./chart_drawing";
import { role as answer_list } from "./answer_list";
import { role as answer_card } from "./answer_card";
import { role as answer_text } from "./answer_text";
import { role as answer_picture } from "./answer_picture";
import { role as answer_tick } from "./answer_tick";
import { role as chip } from "./chip";
import { role as button } from "./button";
import { role as button_text } from "./button_text";
import { role as input } from "./input";
import { role as unit_switch } from "./unit_switch";
import { role as slider } from "./slider";
import { role as slider_fill } from "./slider_fill";
import { role as slider_handle } from "./slider_handle";
import { role as info_card } from "./info_card";
import { role as info_card_text } from "./info_card_text";
import { role as group_box } from "./group_box";
import { role as review_card } from "./review_card";
import { role as review_text } from "./review_text";
import { role as picture } from "./picture";
import { role as divider } from "./divider";
import { role as slot } from "./slot";
import { role as header_counter } from "./header_counter";
import { role as rating_mark } from "./rating_mark";
import { role as rating_avatar } from "./rating_avatar";
import { role as review_byline } from "./review_byline";
import { role as slide_control } from "./slide_control";
import { role as compare_handle } from "./compare_handle";
import { role as compare_label } from "./compare_label";
import { role as frame_image } from "./frame_image";
import { role as brand_strip } from "./brand_strip";
import { role as header_logo } from "./header_logo";
import { role as header_name } from "./header_name";
import { role as header_badge } from "./header_badge";
import { role as link } from "./link";
import { role as list_icon } from "./list_icon";
import { role as price } from "./price";
import { role as icon } from "./icon";

export const ROLE_FILES: readonly RoleDef[] = [
  page,
  column,
  question_card,
  header_row,
  progress_row, progress_track, progress_fill, progress_label,
  pinned_bar,
  popup,
  footer_row,
  frame_background,
  back_button,
  headline,
  sub_line,
  body_text,
  helper_text,
  legal_text,
  highlight,
  big_number,
  field_label,
  error_text,
  chart_label,
  chart_drawing,
  answer_list,
  answer_card,
  answer_text,
  answer_picture,
  answer_tick,
  chip,
  button,
  button_text,
  input,
  unit_switch,
  slider,
  slider_fill,
  slider_handle,
  info_card,
  info_card_text,
  group_box,
  review_card,
  review_text,
  picture,
  divider,
  slot,
  header_counter,
  rating_mark,
  rating_avatar,
  review_byline,
  slide_control,
  compare_handle,
  compare_label,
  frame_image,
  brand_strip,
  header_logo,
  header_name,
  header_badge,
  link,
  list_icon,
  price,
  icon,
];
