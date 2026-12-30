// T386. Each piece owns one disposable T308 world. Catalogue ids are fixed,
// including the representative controls of the six category rows.
import { afterAll, beforeAll, describe, it } from "vitest";
import { Session, type Setting, type Value } from "./helpers/dyn-t386-settings";

const colours = { accent: "accent", brand_primary: "brand_primary" }; // plus all offered roles
const wrong = { None: "none", Shake: "shake" };
const valid = { None: "none", "Tick appears": "tick_appears" };
const reveal = { "All together": null, "One after another": "one_by_one" };
const looks = { "Label above": "label_above", "Label inside": "label_inside", "Box only": "box", Underline: "underline" };
const numbers = (...values: number[]) => Object.fromEntries(values.map(n => [String(n), n]));
function row(piece: number, name: string, control: string, path: string, measure: string,
  choices: Record<string, Value>): Setting {
  return { piece, name: "T386." + name, part: control.split("/")[0]!, control, path, measure, choices };
}

const rows = [
  row(1, "1-1 P05:CAT-09", "part-car/style/look", "props.dyn.choice_look.car_look", "car_look", { "Logo tiles": "logo_tiles", Buttons: "buttons", Dropdown: "dropdown", "List with circles": "list_circles" }),
  row(1, "1-2 P02:B072", "part-car/style/more-style/answer-text-colour", "props.choice_text.text_color_role", "textColor", colours),
  row(1, "1-3 P03:B069", "part-car/style/on-phones", "props.dyn.choice_look.phone_cols", "phones", { "Same as above": null, "1 per row": 1, "2 per row": 2 }),
  row(2, "1-4 P04:B081", "part-car/animation/answers-come-in", "props.dyn.limit.reveal", "reveal", reveal),
  row(2, "1-5 P04:B070", "part-car/style/picked-answer-looks", "props.selected_marker", "marker", { Filled: "wash", Outline: "outline", "Tick mark": "mark", "Funnel default": null }),
  row(2, "1-6 P04:B082", "part-car/animation/when-an-answer-is-picked", "props.dyn.answer_motion.picked", "picked", { None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }),
  row(2, "1-7 P04:B083", "part-car/animation/when-the-answer-is-wrong", "props.dyn.answer_motion.wrong", "wrong", wrong),
  row(3, "2-8 P02:U049", "part-button/style/white-fade-behind-the-button", "props.dyn.button_look.fade", "fade", { On: true, Off: false }),
  row(3, "2-9 P03:U048", "part-button/style/maximum-pinned-width", "props.dyn.button_look.max_width_px", "cap", numbers(242, 318)),
  row(3, "2-10 P03:U046", "part-button/style/side-inset-when-pinned", "props.dyn.button_look.inset_px", "sides", numbers(35, 0)),
  row(3, "2-11 P03:U047", "part-button/style/bottom-inset-when-pinned", "props.dyn.button_look.bottom_px", "bottom", numbers(28, 0)),
  row(4, "2-12 P02:U045", "part-button/style/letters", "props.dyn.button_look.letters", "letters", { Aa: "as_typed", "CAPITALS, spaced": "caps_spaced" }),
  row(4, "2-13 P05:CAT-08", "part-button/style/look", "props.dyn.button_look.look", "button", { Filled: "fill", Outline: "outline", Soft: "soft", "Text link": "text_link" }),
  row(4, "2-13 P05:CAT-08", "part-button/style/width", "props.dyn.button_look.width", "width", { "Fits the text": "fit", "Full width": "full" }),
  row(5, "2-14 P04:U059", "part-button/animation/pulse-period", "props.dyn.motion.pulse_s", "pulse", numbers(2.5, 1)),
  row(5, "2-15 P04:U050", "part-button/style/disabled-fill", "props.dyn.button_look.disabled_fill", "disabled", colours),
  row(5, "2-16 P04:U057", "part-button/animation/when-it-turns-on", "props.dyn.motion.turns", "turns", { None: "none", "Pulse once": "pulse_once", Glow: "glow" }),
  row(6, "3-17 P02:U149", "part-email/style/label-size", "props.dyn.field_appearance.label_size", "labelSize", numbers(23, 13)),
  row(6, "3-18 P02:U150", "part-email/style/label-weight", "props.dyn.field_appearance.label_weight", "labelWeight", { Theme: null, Regular: 400, Medium: 500, "Semi-bold": 600, Bold: 700 }),
  row(6, "3-19 P04:B202", "part-email/animation/when-the-answer-is-valid", "props.dyn.answer_motion.valid", "valid", valid),
  row(6, "3-20 P04:B203", "part-email/animation/when-the-answer-is-wrong", "props.dyn.answer_motion.wrong", "wrong", wrong),
  row(6, "3-21 P05:CAT-21", "part-email/style/look", "props.dyn.field_appearance.look", "field", looks),
  row(6, "3-22 P02:B192", "part-email/style/border-opacity", "props.dyn.field_appearance.border_opacity", "opacity", numbers(25, 80)),
  row(6, "3-23 P03:U148", "part-email/style/exact-box-height", "props.dyn.field_appearance.box_height", "height", numbers(74, 58)),
  row(7, "4-24 P04:B218", "part-free-text/animation/when-the-answer-is-valid", "props.dyn.answer_motion.valid", "valid", valid),
  row(7, "4-25 P04:B219", "part-free-text/animation/when-the-answer-is-wrong", "props.dyn.answer_motion.wrong", "wrong", wrong),
  row(7, "4-26 P05:CAT-24", "part-free-text/style/look", "props.dyn.field_appearance.look", "field", looks),
  row(7, "4-27 P02:U182", "part-free-text/style/box-corner-radius", "props.dyn.field_appearance.box_radius", "radius", numbers(23, 0)),
  row(7, "4-28 P02:B207", "part-free-text/style/border-opacity", "props.dyn.field_appearance.border_opacity", "opacity", numbers(25, 80)),
  row(7, "4-29 P02:U181", "part-free-text/style/box-fill", "props.dyn.field_appearance.box_fill", "fill", colours),
  row(8, "5-30 P04:B170", "part-date/animation/when-the-answer-is-wrong", "props.dyn.answer_motion.wrong", "wrong", wrong),
  row(8, "5-31 P05:CAT-17", "part-date/style/more-style/icon-colour", "design_overrides.iconColor", "icon", colours),
  row(8, "5-32 P04:B169", "part-date/animation/when-the-live-line-appears", "props.dyn.live_line.live_line_appears", "live", { None: "none", "Fade up": "fade_up", "Slide down": "slide_down" }),
  row(9, "6-33 P04:B122", "part-contact/animation/when-the-answer-is-wrong", "props.dyn.answer_motion.wrong", "wrong", wrong),
  row(9, "6-34 P05:CAT-14", "part-contact/style/look", "props.dyn.group_look.look", "group", { "Labels above": "label_above", "Labels inside": "labels_inside", Underline: "underline" }),
  row(9, "6-35 P03:B112", "part-contact/style/direction", "props.direction", "direction", { "Top to bottom": "vertical", "Side by side (stacks on phones)": "horizontal" }),
  row(9, "6-36 P04:B121", "part-contact/animation/boxes-come-in", "props.dyn.limit.reveal", "boxes", reveal),
];

for (const piece of new Set(rows.map(r => r.piece))) describe("piece " + piece, () => {
  const group = rows.filter(r => r.piece === piece);
  let session: Session | undefined, issue: unknown;
  beforeAll(async () => {
    try { session = await Session.start(group[0]!.part); } catch (e) { issue = e; }
  }, 600_000);
  afterAll(async () => { await session?.close(); }, 60_000);
  for (const width of [390, 1280]) for (const name of new Set(group.map(r => r.name))) {
    it(name + " " + width, async () => {
      if (!session) throw Error(name + " " + width + " pressed=open stored=? canvas=? visitor=? " + String(issue).replace(/\s+/g, " "));
      const red: string[] = [];
      for (const r of group.filter(r => r.name === name)) {
        try { await session.exercise(r, width); } catch (e) { red.push(String(e).replace(/\s+/g, " ")); }
      }
      if (red.length) throw Error(red.join(" | "));
    }, 600_000);
  }
});
