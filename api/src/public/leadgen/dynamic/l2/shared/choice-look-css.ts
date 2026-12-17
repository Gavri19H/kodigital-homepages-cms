import { sidePicturePixels } from "./media-markup";
import type { ChoiceLook as BaseChoiceLook } from "./types";

// The answer-layout option key. Kept out of L2_KEYS (types.ts) so the packs
// that read L2_KEYS build byte-identical.
export const CHOICE_LOOK_KEY = "choice_look";

// Answer motion stays on the part, including address lookup box fill (K5b-27).
export const ANSWER_MOTION_KEY = "answer_motion";
export const PICK_PLAY = "data-l2-play";
export interface AnswerMotion {
  picked?: "none" | "pop" | "tick_draws" | "glow" | "zoom_the_photo";
  ticked?: "none" | "tick_draws" | "pop";
  lookup_fills_boxes?: "none" | "one_by_one" | "fade";
  wrong?: "none" | "shake";
  list_opens?: "none" | "slide_down" | "fade";
}

export type AnswerLook = "list_circles" | "picture_right" | "list_ticks" | "side_by_side" | "stacked" | "big_cards" | "pills";
export type ChoiceLook = BaseChoiceLook & {
  look?: AnswerLook;
  order?: "no_first" | "yes_first";
  dropdown_look?: "scroll_wheel";
  // R5-A3: List with circles only. Absent = Left (the catalogue drawing).
  circle_side?: "right";
  no_border?: true;
  shadow?: "soft" | "none";
  corner_radius?: number;
  min_height?: number;
  picture_width?: number;
  picture_height?: number;
  circle_size?: number;
};

// Pills use the existing part presentation. An explicit side-by-side is marked so it
// stays two columns under card themes (B4); absent stays unmarked. Car looks keep
// their original attribute, including the circle list shared by both pickers.
export function choiceLookAttribute({ car_look, look }: ChoiceLook): string | undefined {
  return car_look ?? (look === "pills" ? undefined : look);
}

// Only the buttons are answer slots. The Other select contains nested options
// with data-lg-choice, and vehicle year buttons acquire their value after boot.
export const ANSWER_BUTTONS = "button[data-lg-choice],button[data-lg-other-trigger],button[data-lg-vslot]";
export const ANSWER_INDEX = "--lg-l2-answer-index";
export const ANSWER_GAP = "--lg-l2-answer-gap";

// The default theme's phone breakpoint (designs/default-funnel/tokens.ts
// breakpoints.mobileMax). A test keeps the two equal.
export const PHONE_MAX = "480px";
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,currentColor)))";

// Installed when a phone wheel mounts. Keep the ordinary select available to
// the engine and leave the native control visible until its listbox is ready.
export function dropdownWheelCss(): string {
  return `
@media (max-width:${PHONE_MAX}){
.lg-l2-wheel + select.lg-dropdown[aria-hidden="true"]{
  position:absolute;clip-path:inset(50%);width:1px;height:1px;min-height:0;padding:0;border:0;pointer-events:none
}
.lg-l2-wheel{
  --lg-l2-wheel-row:2.75rem;position:relative;display:block;box-sizing:content-box;height:calc(3 * var(--lg-l2-wheel-row));
  overflow-y:auto;overscroll-behavior-y:contain;overflow-anchor:none;scroll-behavior:auto;scroll-snap-type:y mandatory;
  border:1px solid var(--lg-dyn-role-border,var(--lg-role-border,currentColor));border-radius:var(--lg-radius-md,.4em);
  color:var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit));background:var(--lg-dyn-role-card_background,var(--lg-role-card_background,transparent))
}
.lg-l2-wheel::before,.lg-l2-wheel::after{content:"";display:block;height:var(--lg-l2-wheel-row)}
.lg-l2-wheel > [role="option"]{
  display:grid;place-items:center;box-sizing:border-box;min-height:var(--lg-l2-wheel-row);padding:.25em .75em;
  scroll-snap-align:center;text-align:center;overflow-wrap:anywhere;cursor:pointer
}
.lg-l2-wheel > [aria-selected="true"]{
  font-weight:700;background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,${brand}));
  color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)))
}
.lg-l2-wheel:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.lg-l2-wheel[aria-invalid="true"]{border-color:var(--lg-dyn-role-error,var(--lg-role-error,var(--lg-error)))}
}`;
}

// Layout rules for the answer-layout settings. The attributes come from the
// server markup, so these rules also serve a script-free preview.
export function choiceLookCss(classic = false): string {
  const group = ":is(.lg-answer-group,.lg-card-grid)";
  const cols = `${group}[data-l2-phone-cols][data-l2-phone-cols]`;
  const sub = "[data-l2-subtitles]>[data-lg-choice]";
  const list = '[data-component-type][data-l2-look="list_circles"]';
  const row = `${list} > button[data-lg-choice]`;
  const ticks = '[data-component-type][data-l2-look="list_ticks"]';
  const tickRow = `${ticks} > button[data-lg-choice]`;
  // Only a List with circles stores a circle side (choice-look.ts), so the attribute alone marks the look.
  // Four attributes keep the specificity of the list rule this one follows.
  const circleRight = '[data-component-type][data-l2-circle="right"][data-l2-circle][data-l2-circle]';
  // Circle rows take their height from the label and the active theme's padding.
  const rowLayout = "grid-column:1 / -1;display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:var(--lg-space-sm,.5rem)";
  // A placed icon can give a button its own flex direction and order. Keep
  // the new lists horizontal with the selection marker ahead of the icon.
  const mediaRow = `[data-l2-place]:not([data-lg-vehicle]):is(${list},${ticks}) > button[data-lg-choice]:not([hidden])`;
  // Place the media in its own column so even a button's bare text stays in
  // the label column. The same grid accommodates card titles and subtitles.
  const picture = `${group}[data-component-type][data-l2-look="picture_right"]`;
  const pictureRow = `${picture} > button:is(.lg-btn-answer,.lg-card)[data-lg-choice]:not([hidden])`;
  // Look alone decorates the existing buttons. Keep their source markup
  // unchanged until the editor saves a media size.
  const defaultPhoto = classic ? "" : `\n${picture}:not([data-l2-size]) > button[data-lg-choice] > .lg-card-img{--lg-l2-size:${sidePicturePixels("l")}px}`;
  const markedPicture = `${pictureRow}:has(> .lg-check-hollow,> .lg-card-check)`;
  const media = ":is(.lg-card-img,.lg-card-img-placeholder,.lg-card-icon,.lg-l2-media)";
  const subtitle = ":is(.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub)";
  const markers = ":is(.lg-check-hollow,.lg-check-badge,.lg-card-check,.lg-card-logo)";
  // The ring separates the brand dot from a selected answer with the same fill.
  const card = "var(--lg-dyn-role-card_background,var(--lg-role-card_background,var(--lg-card,transparent)))";
  // Any answer part: the label sits right before the marked part, before the
  // field box that holds it, before a choice's unit switch, or before the
  // picture-tile <style> (presets.ts renderCardGrid).
  const hidden = "[data-l2-label=hidden]";
  return `
.lg-label:has(+style+${hidden}),.lg-label:has(+${hidden},+*>${hidden},+[data-l2-choice-units]+${hidden}),.lg-label:has(+${group}[data-l2-label=hidden]){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
${row}:not([hidden]){${rowLayout};box-sizing:border-box;width:100%;min-width:0;min-height:0;overflow-wrap:anywhere;text-align:left}
${tickRow}:not([hidden]),${list} > button[data-lg-other-trigger]:not([hidden]),${picture} > button[data-lg-other-trigger]:not([hidden]){${rowLayout};min-height:2.75rem;padding:.5rem .75rem;text-align:start}
${mediaRow}{flex-direction:row}
${mediaRow}::before{order:-2}
${circleRight} > button[data-lg-choice]:not([hidden])::before{order:1;margin-inline-start:auto}
${row} > ${markers},${tickRow} > ${markers}{position:absolute;visibility:hidden}
${row}::before,${tickRow}::before{content:"";box-sizing:border-box;flex:none;width:1em;height:1em;border:2px solid var(--lg-dyn-role-border,var(--lg-role-border,var(--lg-border,currentColor)));border-radius:50%}
${tickRow}::before{order:-2;border-radius:0}
${row}[aria-checked="true"]::before,${row}.lg-selected::before,${tickRow}[aria-checked="true"]::before{border-color:${brand};background-color:${brand};box-shadow:inset 0 0 0 2px ${card}}
${tickRow}[aria-checked="true"]::before{content:"✓" / "";display:grid;place-content:center;line-height:1;color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,${card}));box-shadow:0 0 0 1px ${card}}

${pictureRow}{
  grid-column:1 / -1;display:grid;grid-template-columns:[label] minmax(0,1fr) [media] auto;grid-template-rows:auto;
  align-content:center;align-items:center;justify-items:left;gap:0 var(--lg-space-sm,.5rem);
  box-sizing:border-box;width:100%;min-width:0;min-height:2.75rem;padding:.5rem .75rem;text-align:left
}
${pictureRow}:dir(rtl){grid-template-columns:[media] auto [label] minmax(0,1fr)}
${markedPicture}{grid-template-columns:[mark] auto [label] minmax(0,1fr) [media] auto}
${markedPicture}:dir(rtl){grid-template-columns:[media] auto [label] minmax(0,1fr) [mark] auto}
${pictureRow} > :is(.lg-check-hollow,.lg-check-badge,.lg-card-check){grid-column:mark;grid-row:1 / -1;position:static}
${pictureRow}:has(> ${subtitle}){grid-template-rows:auto auto}
${pictureRow} > :is(.lg-card-title,.lg-tscard-title,.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub){grid-column:label;min-width:0;text-align:left}
${pictureRow} > ${media}{
  grid-column:media;grid-row:1 / -1;justify-self:right;position:relative;inset:auto;z-index:auto;opacity:initial;
  box-sizing:border-box;width:var(--lg-l2-size,2rem);height:var(--lg-l2-size,2rem);max-width:100%;max-height:none;margin:0;padding:0
}
${pictureRow} > .lg-card-icon > svg,${pictureRow} > .lg-l2-media > :is(img,svg){width:100%;height:100%;object-fit:contain}${defaultPhoto}
.lg-yesno[data-l2-look="stacked"] > button[data-lg-choice]{grid-column:1 / -1;width:100%}
.lg-answer-group.lg-yesno[data-l2-look="side_by_side"][data-l2-look]{grid-template-columns:repeat(2,minmax(0,1fr))}
.lg-yesno[data-l2-order="no_first"] > button[data-lg-choice="false"]{order:-1}
.lg-answer-group.lg-yesno[data-l2-look="big_cards"] > button[data-lg-choice]{display:flex;align-items:center;justify-content:center;min-height:8.75rem;text-align:center}
@media (max-width:${PHONE_MAX}){
${cols}{grid-template-columns:repeat(var(--lg-l2-phone-cols),minmax(0,1fr))}
${cols}>*{grid-column-start:auto;grid-column-end:auto}
${group}[data-l2-phone-cols="1"]{--lg-l2-phone-cols:1}
${group}[data-l2-phone-cols="2"]{--lg-l2-phone-cols:2}
${list}[data-l2-phone-cols="2"] > button[data-lg-choice],${ticks}[data-l2-phone-cols="2"] > button[data-lg-choice],${picture}[data-l2-phone-cols="2"] > button:is(.lg-btn-answer,.lg-card)[data-lg-choice]:not([hidden]){grid-column:auto}
}
${sub}:has(>.lg-l2-sub){flex-wrap:wrap}
${sub}>.lg-l2-sub{display:block;flex-basis:100%;font-size:.85em;font-weight:400;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,inherit))}
${sub}:is([aria-checked=true],[aria-pressed=true])>.lg-l2-sub{color:inherit}
`;
}

// A pending component (or enclosing part) starts its answers when L5 lets it enter.
const enteringAnswer = `[data-l2-motion="one_by_one"] > :is(${ANSWER_BUTTONS}):not([data-lg-motion="pending"] *)`;
const enter = "lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease)";
const stagger = `calc(var(${ANSWER_INDEX}) * var(${ANSWER_GAP},0.4s))`;
export const answerRevealCss = `
@keyframes lg-l2-answer-show{from{visibility:hidden}to{visibility:visible}}
${enteringAnswer}{
  animation:${enter} backwards,lg-l2-answer-show 0s backwards;
  animation-delay:${stagger}
}
@media (prefers-reduced-motion: reduce){${enteringAnswer}{animation:none}}
`;

// Installed only for a part with an active pick or tick effect. Keep existing
// choice marks when present and draw a temporary check for unmarked buttons.
export function pickMotionCss(): string {
  const time = "var(--lg-dyn-motion-ms,var(--lg-transition-step))";
  const button = `[data-lg-choice].lg-selected[${PICK_PLAY}]`;
  const box = `[data-l2-tick]:checked[${PICK_PLAY}]`;
  const draw = '[data-l2-picked="tick_draws"]';
  const tickBox = `[data-l2-ticked="tick_draws"] ${box}`;
  const mark = ":is(.lg-check-badge,.lg-card-check)";
  const fallbackTick = `${draw}:not([data-l2-look="list_ticks"]) ${button}:not(:has(> ${mark}))::after,${draw}[data-l2-look="list_circles"] ${button}::after`;
  const ink = "var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card,currentColor)))";
  return `
@media (prefers-reduced-motion:no-preference){
@keyframes lg-l2-pick-pop{50%{scale:1.06}}
@keyframes lg-l2-pick-glow{50%{box-shadow:0 0 .75em .15em ${brand}}}
@keyframes lg-l2-pick-draw{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
@keyframes lg-l2-pick-zoom{50%{scale:1.1}}
${enteringAnswer}[${PICK_PLAY}]{--lg-l2-pick-entry:${enter} ${stagger} backwards,lg-l2-answer-show 0s ${stagger} backwards}
[data-l2-picked="pop"] ${button},[data-l2-ticked="pop"] ${box}{animation:var(--lg-l2-pick-entry,none),lg-l2-pick-pop ${time} ease-out}
[data-l2-picked="glow"] ${button}{animation:var(--lg-l2-pick-entry,none),lg-l2-pick-glow ${time} ease-out}
[data-l2-picked="zoom_the_photo"] ${button}{overflow:hidden}
[data-l2-picked="zoom_the_photo"] ${button} img.lg-card-img{animation:lg-l2-pick-zoom ${time} ease-out}
${draw} ${button},${tickBox}{position:relative}
${tickBox}:not([role="switch"]){-webkit-appearance:none;appearance:none;box-sizing:border-box;border-radius:.2em;background:${brand}}
${fallbackTick},${tickBox}::after{
  content:"✓" / "";position:absolute;pointer-events:none;display:grid;place-items:center;
  line-height:1;color:${ink};background:${brand};animation:lg-l2-pick-draw ${time} ease-out
}
${fallbackTick}{inset-block-start:.2em;inset-inline-end:.2em;width:1.15em;height:1.15em;border-radius:50%}
${tickBox}::after{inset:0;background:transparent}
${tickBox}[role="switch"]::after{inset-inline-end:50%}
${draw} ${button} > ${mark},${draw}[data-l2-look="list_ticks"] ${button}::before{animation:lg-l2-pick-draw ${time} ease-out}
}
`;
}

export function listOpenCss(): string {
  // The plain dropdown is the select. Searchable and vehicle dropdowns wrap it.
  const select = (value: string) => {
    const part = `[data-l2-list-opens="${value}"]`;
    return `select.lg-dropdown:is(${part},${part} *)`;
  };
  const slide = select("slide_down");
  const fade = select("fade");
  const active = `:is(${slide},${fade})`;
  const time = "var(--lg-dyn-motion-ms,var(--lg-transition-step))";
  return `
@media (prefers-reduced-motion:no-preference){
@supports (appearance:base-select) and selector(select::picker(select):popover-open){
${active},${active}::picker(select){appearance:base-select}
${active}::picker-icon{display:none}
${slide}::picker(select):popover-open{animation:lg-l2-list-slide ${time} ease-out}
${fade}::picker(select):popover-open{animation:lg-l2-list-fade ${time} ease-out}
@keyframes lg-l2-list-slide{from{translate:0 -.5rem}to{translate:0 0}}
@keyframes lg-l2-list-fade{from{opacity:0}to{opacity:1}}
}
}
`;
}
