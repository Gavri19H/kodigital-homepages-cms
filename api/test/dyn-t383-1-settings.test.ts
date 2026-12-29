// T383. Case numbers are global across the five parts. Category cases exercise
// several controls in one it, collecting failures independently.
import { afterAll, beforeAll, describe, it } from "vitest";
import { Session, type Setting, type Value } from "./helpers/dyn-t383-page";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";

const cases = [
  ["T383.1-1 P05:CAT-29", "part-highlight", "props.look"],
  ["T383.1-2 P02:B245", "part-highlight/style/panel-colour", "props.panel_colour"],
  ["T383.1-3 P02:B244", "part-highlight/style/tile-labels", "props.dyn.highlight_style.tile_labels"],
  ["T383.1-4 P03:B261", "part-highlight/animation/gap-between-tiles", "props.dyn.highlight_style.tile_gap_s"],
  ["T383.1-5 P03:B242", "part-highlight/style/tiles-per-row", "props.tiles_per_row"],
  ["T383.1-6 P04:B260", "part-highlight/animation/tiles-appear", "props.dyn.highlight_style.tiles_appear"],
  ["T383.1-7 P06:B239", "part-highlight/style/label-position", "props.dyn.highlight_style.label_position"],
  ["T383.1-8 P06:B243", "part-highlight/style/inside-a-tile", "props.inside_tile"],
  ["T383.1-9 P04:B255", "part-highlight/animation/count-up-when-shown", "props.dyn.count_up"],
  ["T383.1-10 P04:B256", "part-highlight/animation/count-up-from", "props.dyn.count_up.from"],
  ["T383.1-11 P04:B257", "part-highlight/animation/count-up-time", "props.dyn.count_up.seconds"],
  ["T383.1-12 P04:B258", "part-highlight/animation/speed", "props.dyn.count_up.speed"],
  ["T383.1-13 P02:B237", "part-highlight/style/number-size", "props.dyn.highlight_style.number_size"],
  ["T383.1-14 P02:U224", "part-highlight/style/exact-number-size", "props.dyn.highlight_style.number_size_px"],
  ["T383.1-15 P06:B238", "part-highlight/style/number-weight", "props.dyn.highlight_style.number_weight"],
  ["T383.2-16 P09:B581", "part-trust/style/font", "props.dyn.text_look.font"],
  ["T383.2-17 P05:CAT-59", "part-trust", "props.dyn.trust_look.logo_colour"],
  ["T383.2-18 P05:B587", "part-trust/style/badges-look", "props.layout"],
  ["T383.2-19 P02:B582", "part-trust/style/background", "props.dyn.text_look.background"],
  ["T383.2-20 P02:B583", "part-trust/style/box-colour", "props.dyn.text_look.box_colour"],
  ["T383.2-21 P02:B584", "part-trust/style/box-strength", "props.dyn.text_look.box_strength"],
  ["T383.2-22 P02:B586", "part-trust/style/box-shape", "props.dyn.text_look.box_shape"],
  ["T383.2-23 P03:B585", "part-trust/style/box-width", "props.dyn.text_look.box_width"],
  ["T383.3-24 P02:B428", "part-plan-stages/style/picture-shape", "props.dyn.plan_stage.picture_shape"],
  ["T383.3-25 P04:B439", "part-plan-stages/animation/stage-change", "props.dyn.plan_stage.transition"],
  ["T383.3-26 P04:B440", "part-plan-stages/animation/stage-change-takes", "props.dyn.plan_stage.duration_s"],
  ["T383.3-27 P06:B429", "part-plan-stages/style/card", "props.dyn.plan_stage.card"],
  ["T383.3-28 P06:B441", "part-plan-stages/animation/next-stage-peeks-in", "props.dyn.plan_stage.peek"],
  ["T383.3-29 P05:CAT-42", "part-plan-stages", "part-plan-stages"],
  ["T383.3-30 P05:B427", "part-plan-stages/style/tabs-look", "props.tabs_look"],
  ["T383.4-31 P03:B265", "part-iconlist/style/icon-size", "props.dyn.icon_list.icon_size"],
  ["T383.4-32 P03:B278", "part-iconlist/animation/gap-between-items", "props.dyn.icon_list_style.gap_s"],
  ["T383.4-33 P03:B264", "part-iconlist/style/columns-on-phones", "props.dyn.icon_list.columns_phones"],
  ["T383.4-34 P04:B279", "part-iconlist/animation/ticks", "props.dyn.icon_list.ticks"],
  ["T383.4-35 P06:B277", "part-iconlist/animation/items-appear", "props.dyn.icon_list_style.items_appear"],
  ["T383.5-36 P05:CAT-55", "part-table", "props.look"],
  ["T383.5-37 P04:B547", "part-table/animation/rows-appear", "props.rows_appear"],
  ["T383.5-38 P06:B539", "part-table/style/last-column", "props.last_column"],
] as const;

const rows: Setting[] = [];
type Choices = Record<string, Value>;
function add(piece: number, n: number, measure: string, choices: Choices, suffix?: string, stored?: string) {
  const [id, key, path] = cases[n - 1]!;
  const part = key.split("/")[0]!;
  rows.push({ piece, n, id, part, control: suffix ? part + "/" + suffix : key,
    path: stored ?? path, choices, measure });
}
const colours = (base: string): Choices => ({[base]: null, ...Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, role]))});
const nums = (...values: number[]) => Object.fromEntries(values.map(v => [String(v), v]));
const toggle = { On: true, Off: false };
const reveal = { "One by one": "one_by_one", "All at once": null };
const align = { Left: "start", Centre: "center" };
const stage = "props.dyn.plan_stage.";
const motion = "props.dyn.motion.";
add(1, 1, "highlight", { Plain:"plain", "In a card":"card", "Soft tint":"soft_tint", Circle:"circle",
  "Solid panel":"solid_panel", "Tiles row":"tiles_row", "Number and tiles":"number_and_tiles" }, "style/look");
add(1, 1, "numberInk", colours("Theme: Text"), "style/number-colour", "props.dyn.highlight_style.number_colour");
add(1, 1, "align", {...align, Right:"end"}, "style/alignment", "layout.align");
add(2, 2, "panel", colours("Theme: Brand"));
add(2, 3, "tileCase", { Aa:"normal", "CAPITALS, spaced":"caps_spaced" });
add(2, 4, "tileGap", nums(.25,.55));
add(2, 5, "tiles", {"1 (stacked rows)":1, "2":2, "3":3, "4":4});
add(2, 6, "tileReveal", reveal);
add(3, 7, "position", {"Under the number":"under", "Above the number":"above", "Beside it":"beside"});
add(3, 8, "inside", {"Value over label":"value_over_label", "Label above, value with icon":"label_above_value_icon"});
add(3, 9, "count", {On:true, Off:null});
add(3, 10, "from", nums(20,65));
add(3, 11, "time", nums(.6,1.2));
add(3, 12, "speed", {Steady:"steady", "Slows at the end":"slows_end"});
add(3, 13, "number", {Large:"large","Extra large":"extra_large",Huge:"huge"});
add(3, 14, "exact", {"37":37,"58":58,"":null});
add(3, 15, "weight", {Regular:"regular","Semi-bold":"semi_bold",Bold:"bold","Extra bold":"extra_bold",Black:"black"});

add(4, 16, "font", {Theme:null, "System sans":"system_sans"});
add(4, 17, "grey", {"Original colours":"original", "Greyed out":"greyed_out"}, "style/logos");
add(4, 17, "scroll", {Still:"still","Scroll slowly in a loop":"scroll_loop"}, "animation/logos", "props.dyn.trust_look.logos_motion");
add(4, 17, "align", align, "style/alignment", "layout.align");
add(4, 17, "iconInk", colours("Theme: Success"), "style/icon-colour", "design_overrides.iconColor");
add(4, 18, "badges", {"Side by side":"horizontal","One per line":"stacked",Pills:"pills"});
add(5, 19, "background", {None:"none", "Soft box in a theme colour":"soft_box_theme_colour",Role:null});
add(5, 20, "boxInk", colours("Automatic"));
add(5, 21, "strength", {"Light tint":null,Solid:"solid"});
add(5, 22, "shape", {Box:null,Pill:"pill"});
add(5, 23, "width", {"Part width":null,"Hug the words":"fit_content"});

add(6, 24, "picture", {Wide:"wide",Square:"square",None:"none"});
add(6, 25, "change", {"Funnel default":"theme",Fade:"fade","Slide across":"across","Leave upward":"up"});
add(6, 26, "duration", nums(.2,.3,.4,.5,.7,1));
add(6, 27, "card", {Plain:"plain",Outline:"outline",Filled:"filled"});
add(6, 28, "peek", toggle);
// The other six stage settings have their own cases above and below.
add(7, 29, "stage", {"Day one":"Day one","Start here":"Start here"}, "content/stages", "props.stages.0.tab");
add(7, 29, "bar", toggle, "content/a-small-bar-fills-by-stage-25-50", "props.small_bar_fills");
add(7, 29, "tap", toggle, "action/tapping-a-tab-jumps-to-that-stage", stage+"tap_tabs");
add(7, 29, "through", toggle, "action/continue-goes-through-the-stages-first",stage+"continue_through");
add(7, 29, "next", {"Next step":"Next step","Keep going":"Keep going","":null}, "action/button-on-the-stages-before-the-last","props.next_label");
add(7, 29, "last", {Finish:"Finish",Done:"Done"}, "action/button-on-the-last-stage",stage+"last_label");
add(7, 29, "auto", nums(0,1,2), "animation/auto-play", stage+"autoplay_s");
add(7, 29, "enter", {"Funnel default":null,None:"none","Fade up":"fade_up","Fade down":"fade_down","Slide in":"slide",Pop:"pop"}, "animation/how-it-appears",motion+"enter");
add(7, 29, "starts", {"With the section timing":null,"When the part above finishes":"after_prev","When scrolled into view":"scroll"}, "animation/starts",motion+"start");
add(7, 29, "wait", nums(.3,.7), "animation/extra-wait-before-it-starts",motion+"delay_s");
add(7, 29, "loop", {No:null,Pulse:"pulse",Shine:"shine",Float:"float"}, "animation/keeps-drawing-attention",motion+"loop");
add(7, 29, "finish", {Nothing:null,"Turn on the Continue button":"unlock","Move on to the next screen":"next"}, "action/when-it-finishes", "dyn.finish_then");
add(6, 30, "tabs", {Pills:"pills",Underline:"underline",Numbers:"numbers",Dots:"dots"});

add(8, 31, "iconSize", {Small:"small",Medium:"medium",Large:"large"});
add(8, 32, "itemGap", nums(.2,.55));
add(8, 33, "phones", {"1":1,"2":2});
add(8, 34, "ticks", {Shown:"shown","Tick in one by one":"tick_one_one"});
add(8, 35, "itemReveal", reveal);
add(9, 36, "table", {Lines:"lines",Striped:"striped",Card:"card"}, "style/look");
add(9, 36, "tableSize", {Small:"small",Medium:"medium"}, "style/text-size","props.text_size");
add(9, 36, "tableAlign", {Left:"left",Centre:"centre"}, "style/alignment","props.alignment");
add(9, 37, "rowReveal", reveal);
add(9, 38, "lastColumn", {"Same as the others":null, Bold:"bold", "Bold, in a theme colour":"brand_primary"});

for (const piece of new Set(rows.map(r => r.piece))) describe("piece " + piece, () => {
  const group = rows.filter(r => r.piece === piece);
  let session: Session;
  beforeAll(async () => { session = await Session.start(group[0]!.part); }, 240_000);
  afterAll(async () => { await session?.close(); }, 60_000);
  for (const n of new Set(group.map(r => r.n))) {
    const settings = group.filter(r => r.n === n);
    for (const width of [390,1280]) it(settings[0]!.id + " " + width, async () => {
      const errors: string[] = [];
      for (const row of settings) {
        try { errors.push(...await session.exercise(row, width)); }
        catch (e) { errors.push(row.control + " " + String(e).replace(/\s+/g," ").slice(0,220)); }
      }
      if (errors.length) throw Error(errors.join("\n"));
    }, 600_000);
  }
});
