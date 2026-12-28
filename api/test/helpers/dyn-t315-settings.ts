// The P05 category rows also exercise controls outside the individual look rows.
export type Setting = {
  piece: number; id: string; control: string; path: string; measure: string; choices: string[];
};
const rows: Setting[] = [];
function group(piece: number, prefix: string, root: string) {
  return (key: string, suffix: string, path: string, measure: string, values: string) => {
    const n = Number(key.split(" ")[0]);
    rows.push({piece, id: "T315."+(n<84?3:4)+"-"+key, control: prefix+suffix, path:root+path, measure, choices: values.split(" ")});
  };
}
const chart = group(1,"theme-charts/charts/","dyn.visuals.");
const colours = "#c53877 #178674";
chart("58 P06:B620","bad","bad","bad",colours);
chart("59 P05:CAT-63","line","line","line",colours);
chart("59 P05:CAT-63","fill-under-a-line","fill","fill",colours);
chart("59 P05:CAT-63","labels","labels","labels",colours);
chart("60 P06:B618","good","good","good",colours);
chart("61 P06:B622","highlight","highlight","highlight",colours);
chart("62 P06:B619","middle","mid","mid",colours);
chart("63 P06:B621","track","track","track",colours);
const font = group(2,"theme-fonts/fonts/","typography.");
const size = group(3,"theme-fonts/sizes/","typography.");
font("64 P09:U484","all-heading-fonts","headline_font","headingFont","select");
font("65 P09:U485","body-font","body_font","bodyFont","select");
size("66 P09:U487","body-text-size","size","bodySize","s m l");
size("67 P09:U488","body-text-size-exact","base_px","bodySize","19 14");
font("68 P05:CAT-64","heading-weight","headline_weight","weight","400 500 600 700 800 unset");
size("68 P05:CAT-64","heading-size-exact","headline_px","headingSize","select");
font("69 P09:U483","heading-font","headline_font","headingFont","roboto poppins inter space_grotesk");
size("70 P09:U489","heading-size","display_size","headingSize","m l xl xxl");
size("71 P09:U490","line-height","line_height","lineHeight","tight normal airy");
size("72 P09:U491","small-labels","small_labels","labelsCase","as_written capitals_spaced");
font("73 P09:U486","your-own-font","font_media","upload","upload");
const popup = group(4,"theme-popups/pop-up-frame/","dyn.popups.");
popup("74 P06:U543","backdrop-darkness","backdrop","dark","72 23");
popup("75 P06:U547","backdrop-fade","backdrop_ms","fade","450 200");
popup("76 P06:U544","close-button","close_button","close","none top_right");
popup("77 P06:U542","corners","corner","popupRadius","none small medium large unset");
popup("78 P05:CAT-67","panel-colour","panel_colour","panelColour",colours);
popup("78 P05:CAT-67","shadow","shadow","popupShadow","none soft strong");
popup("78 P05:CAT-67","tap-outside-closes-the-pop-up","tap_outside_closes","outside","true false");
popup("79 P06:U541","shape","shape","shape","card sheet full side_drawer sheet_card toast");
popup("80 P09:U546","sheet-font","font","sheetFont","unset lexend roboto poppins");
popup("81 P06:U549","sheet-slides-down","exit_ms","exit","450 200");
popup("82 P06:U548","sheet-slides-up","enter_ms","enter","450 200");
popup("83 P06:U545","width-on-desktop","width_desktop","width","360 580");
const part = group(5,"part-defaults/","");
const defaults = group(6,"part-defaults/","");
part("84 P05:B178","shapes/borders","dyn.shape.border","border","none thin medium thick");
part("85 P04:B187","motion/change-to-the-next-screen","dyn.motion.screen","screen","fade slide none");
part("86 P05:B176","shapes/corners","dyn.shape.corners","radius","square soft rounded round pill");
part("87 P05:B177","shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px","dyn.shape.radius_px","radius","23 7");
defaults("88 P05:B185","checkout-plans/crossed-price","dyn.checkout.crossed","crossed","strike strike_muted strike_colour");
defaults("89 P02:B186","checkout-plans/crossed-price-colour","dyn.checkout.crossed_colour","crossColour","role");
part("90 P05:CAT-18","buttons/corners","dyn.button_defaults.radius","buttonRadius","sm md lg xl full");
part("90 P05:CAT-18","cards/corners","card_defaults.radius","cardRadius","sm md lg xl full");
defaults("90 P05:CAT-18","short-messages/corners","dyn.toast.corner","toastRadius","rounded pill square");
part("91 P05:B173","fields/field-look","controls.field_look","field","outline filled underline");
part("92 P04:B175","fields/focus-colour","controls.field_focus_role","focus","role");
part("93 P04:B172","buttons/hover-and-pressed-colour","button_defaults.hover","hover","unset same darker");
part("94 P05:B174","fields/label","controls.field_label","label","above_field inside_field");
part("95 P04:B188","motion/picked-answer-motion-stored-read-by-question-parts","dyn.motion.selected","selected","filled outline tick");
defaults("96 P04:B184","checkout-plans/picked-plan","dyn.checkout.selected","picked","outline filled tick");
defaults("97 P05:B183","checkout-plans/plans-shown-as","dyn.checkout.plans","plans","cards list tabs");
defaults("98 P06:B182","short-messages/position","dyn.toast.place","place","inline top bottom");
part("99 P05:B179","shapes/shadows","scales.shadow","shadow","none low mid high");
part("100 P05:B180","shapes/spacing","scales.spacing","spacing","compact regular roomy");
defaults("101 P06:B181","short-messages/style","dyn.toast.style","toast","soft solid outline");
// Keep each category in one it. Two long font lists have a world each.
for (const r of rows) {
  const n = Number(r.id.split("-")[1]!.split(" ")[0]);
  r.piece = n < 64 ? 1 : n === 64 ? 2 : n === 65 ? 3 : n === 68 ? 4 : n < 74 ? 5 :
    n < 79 ? 6 : n < 84 ? 7 : [84,85,86,87,95,99,100].includes(n) ? 8 : 9;
  if ([88,89,96,97,98,101].includes(n)) r.piece = 10;
  if ([66,67,71,72].includes(n)) r.piece=11;
  if ([74,75,76,77].includes(n)) r.piece=12;
  if ([81,82,83].includes(n)) r.piece=13;
  if ([85,95,99,100].includes(n)) r.piece=14;
  if ([90].includes(n)) r.piece=15;
  if ([89,92].includes(n)) r.piece=16;
  if ([98,101].includes(n)) r.piece=17;
}
export const settings = rows;
