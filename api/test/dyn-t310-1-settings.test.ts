// T310 open rows. Keep separate case ids even when two inventories name the same control.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./helpers/dyn-t226-page";
import { carrier } from "./helpers/dyn-t309-table";
import { run, type Setting } from "./helpers/dyn-t310-settings";

const rows: Setting[] = [
  { piece: 1, id: "T310.1-1 P05:B030", part: "amount", control: "part-amount/style/look", paths: "props.dyn.field_appearance.look props.dyn.number_look.look", values: "sign above 1:big", measure: "field", choices: ["Box with sign", "Label above", "Big number"] },
  { piece: 1, id: "T310.1-2 P05:U003", part: "answer-toast", control: "part-answer-toast/style/look", paths: "props.dyn.answer_toast.look", values: "soft solid outline", measure: "paint", choices: ["Soft", "Solid", "Outline"] },
  { piece: 1, id: "T310.1-3 P05:U018", part: "beforeafter", control: "part-beforeafter/style/look", paths: "props.dyn.compare.look", values: "slider side_by_side", measure: "layout", choices: ["Drag handle", "Side by side"] },
  { piece: 1, id: "T310.1-4 P05:ST-085", part: "button", control: "part-button/style/look", paths: "props.dyn.button_look.look", values: "fill outline soft text_link", measure: "paint", choices: ["Filled", "Outline", "Soft", "Text link"] },
  { piece: 1, id: "T310.1-5 P05:U043", part: "button", control: "part-button/style/look", paths: "props.dyn.button_look.look", values: "fill outline soft text_link", measure: "paint", choices: ["Filled", "Outline", "Soft", "Text link"] },
  { piece: 2, id: "T310.1-6 P05:B068", part: "car", control: "part-car/style/look", paths: "props.dyn.choice_look.car_look", values: "logo_tiles buttons dropdown list_circles", measure: "layout", choices: ["Logo tiles", "Buttons", "Dropdown", "List with circles"] },
  { piece: 2, id: "T310.1-7 P05:B111", part: "contact", control: "part-contact/style/look", paths: "props.dyn.group_look.look", values: "label_above labels_inside underline", measure: "field", choices: ["Labels above", "Labels inside", "Underline"] },
  { piece: 2, id: "T310.1-8 P05:ST-090", part: "dropdown", control: "part-dropdown/style/look", paths: "props.dyn.field_appearance.look props.dyn.choice_look.dropdown_look", values: "closed arrow 1:scroll_wheel", measure: "field", choices: ["Closed box", "Box with arrow", "Scroll wheel"] },
  { piece: 2, id: "T310.1-9 P05:U127", part: "dropdown", control: "part-dropdown/style/look", paths: "props.dyn.field_appearance.look props.dyn.choice_look.dropdown_look", values: "closed arrow 1:scroll_wheel", measure: "field", choices: ["Closed box", "Box with arrow", "Scroll wheel"] },
  { piece: 2, id: "T310.1-10 P05:ST-087", part: "foldout", control: "part-foldout/style/look", paths: "props.dyn.show_as.fold_look", values: "lines cards plain", measure: "paint", choices: ["Lines between", "Cards", "Plain"] },
  { piece: 2, id: "T310.1-11 P05:U164", part: "foldout", control: "part-foldout/style/look", paths: "props.dyn.show_as.fold_look", values: "lines cards plain", measure: "paint", choices: ["Lines between", "Cards", "Plain"] },
  { piece: 3, id: "T310.1-12 P05:B236", part: "highlight", control: "part-highlight/style/look", paths: "props.look", values: "plain card soft_tint circle solid_panel tiles_row number_and_tiles", measure: "layout", choices: ["Plain", "In a card", "Soft tint", "Circle", "Solid panel", "Tiles row", "Number and tiles"] },
  { piece: 3, id: "T310.1-13 P05:B263", part: "iconlist", control: "part-iconlist/style/look", paths: "props.dyn.icon_list_style.look", values: "tick_list tiles cards lines", measure: "layout", choices: ["Tick list", "Tiles, 2 across", "Cards", "Rows with lines"] },
  { piece: 3, id: "T310.1-14 P05:U225", part: "in-page-progress", control: "part-in-page-progress/style/look", paths: "props.look", values: "numbered filled_circles dots bar segments down_page", measure: "layout", choices: ["Numbered", "Filled circles", "Dots", "Bar", "Segments", "Down the page"] },
  { piece: 3, id: "T310.1-15 P05:B328", part: "loading-steps", control: "part-loading-steps/style/look", paths: "props.look", values: "checklist bar_under_label ring", measure: "layout", choices: ["Checklist", "Bar under label", "Ring"] },
  { piece: 4, id: "T310.1-16 P05:U246", part: "multi-select", control: "part-multi-select/style/look", paths: "props.dyn.choice_look.look props.dyn.multi_style.buttons design_overrides.columns", values: "list_ticks list_circles picture_right 1:true pills - 2:2 2:3", measure: "layout", choices: ["List with tick boxes", "List with circles", "Picture on the right", "Buttons", "Pills", "Icon cards", "2 per row", "3 per row"] },
  { piece: 4, id: "T310.1-17 P05:B362", part: "number", control: "part-number/style/look", paths: "props.dyn.number_look.look props.dyn.field_appearance.look", values: "big 1:box 1:underline 1:label_above stepper", measure: "field", choices: ["Big number", "Box", "Underline", "Label above", "Stepper − 3 +"] },
  { piece: 5, id: "T310.1-18 P05:U279", part: "picture-answers", control: "part-picture-answers/style/look", paths: "props.dyn.answer_style.look props.dyn.choice_look.look", values: "photo_band round_pop label_over label_under small_icon 1:picture_right", measure: "layout", choices: ["Photo with label bar", "Round photo rising above", "Label on the photo", "Label under the photo", "Small icon", "Picture on the right"] },
  { piece: 5, id: "T310.1-19 P05:B443", part: "question-group", control: "part-question-group/style/look", paths: "props.dyn.group_look.look", values: "label_left_right label_above two_per_row", measure: "layout", choices: ["Label left, answer right", "Label above", "2 per row"] },
  { piece: 5, id: "T310.1-20 P05:U368", part: "slider", control: "part-slider/style/look", paths: "props.slider_type props.dyn.slider_look.look", values: "single dual_range stepper from_to radial 1:ruler", measure: "layout", choices: ["One handle", "Two handles (range)", "Stepper − 3 +", "From – To boxes", "Dial", "Ruler"] },
  { piece: 6, id: "T310.1-21 P05:U417", part: "story", control: "part-story/style/look", paths: "props.look", values: "big_text full_screen_photo card", measure: "layout", choices: ["Big text", "Full-screen photo", "Card"] },
  { piece: 6, id: "T310.1-22 P05:U453", part: "yes-no", control: "part-yes-no/style/look", paths: "props.dyn.choice_look.look", values: "side_by_side stacked big_cards pills", measure: "layout", choices: ["Side by side", "Stacked", "Big cards", "Pills"] },
  { piece: 6, id: "T310.1-23 P05:U455", part: "yes-no", control: "part-yes-no/style/yes-button/look", paths: "props.dyn.binary_look.yes_fill", values: "filled outline soft link", measure: "yes", choices: ["Filled", "Outline", "Soft", "Text link"] },
  { piece: 6, id: "T310.1-24 P05:U460", part: "yes-no", control: "part-yes-no/style/no-button/look", paths: "props.dyn.binary_look.no_fill", values: "filled outline soft link", measure: "no", choices: ["Filled", "Outline", "Soft", "Text link"] },
  { piece: 7, id: "T310.1-25 P06:U498", part: "theme-frame", control: "theme-frame/background/back-button/look", paths: "back.style", values: "hidden text icon_text arrow_only button round_icon", measure: "back", choices: ["Hidden", "Text only", "Arrow + text", "Arrow only", "Button", "Round icon"] },
  { piece: 8, id: "T310.2-26 P05:U015", part: "answer-toast", control: "part-answer-toast/style/look-for-the-whole-funnel", paths: "props.dyn.answer_toast", values: "outline square", measure: "toast", choices: ["Use this look for every part of this kind", "Back to the funnel default"] },
  { piece: 8, id: "T310.2-30 P05:U160", part: "exit-offer", control: "part-exit-offer/style/look-for-the-whole-funnel", paths: "rules", values: "card button_primary_bg", measure: "exit", choices: ["Use this look for every part of this kind", "Back to the funnel default"] },
  { piece: 8, id: "T310.2-36 P05:U346", part: "popup", control: "part-popup/style/look-for-the-whole-funnel", paths: "dyn.popup_part", values: "soft m", measure: "popup", choices: ["Use this look for every part of this kind", "Back to the funnel default"] },
];

for (const piece of [1,2,3,4,5,6,7,8,9]) describe("piece " + piece, () => {
  const group = rows.filter(r => r.piece === Math.min(piece,8));
  const entries = [...new Set(group.filter(r => r.measure !== "back").map(r => carrier(r.part)))];
  let w: World;
  // The template editor has its own T127 world and two-screen visitor.
  beforeAll(async () => { if (entries.length) w = await world(entries); }, 90_000);
  afterAll(async () => { await w?.close(); }, 30_000);
  for (const row of group) for (const width of piece === 8 ? [390] : piece === 9 ? [1280] : [390, 1280]) {
    it(row.id + " " + row.part + " " + width, async () => {
      await run(w, row, width);
    }, 110_000);
  }
});
