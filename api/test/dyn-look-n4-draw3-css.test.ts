import { expect, it } from "vitest";
import {
  lookAttrs, lookCss, partLookSheet, themeLookSheet, validateLook,
  type LookValue, type LookValues, type RoleDef,
} from "../src/public/leadgen/look";

const bp = { desktopMin: "760px", mobileMax: "490px" };
const phone = "@container lg-page (max-width: 490px)";
const desktop = "@container lg-page (min-width: 760px)";
const draw = (values: LookValues, role = "sub_line") => lookCss(".root", { [role]: values }, bp);
const tint = { colour: "accent", strength: 8 };
const surface = "color-mix(in srgb,var(--lg-dyn-role-accent) 8%,var(--lg-dyn-role-card_background,#fff))";
const ink = "color-mix(in srgb,var(--lg-dyn-role-accent) 8%,transparent)";

const values: [string, LookValue, string][] = [
  ["size.width", "fit", "width:fit-content"],
  ["size.max_width", "72.5%", "max-width:72.5%"],
  ["size.max_width", "0%", "max-width:0%"],
  ["text.size", "0.875rem", "font-size:0.875rem"],
  ["text.size", "1.25em", "font-size:1.25em"],
  ["text.letter_spacing", "-0.125rem", "letter-spacing:-0.125rem"],
  ["text.letter_spacing", "0.16em", "letter-spacing:0.16em"],
  ["text.scale", 2.5, "font-size:37.5px"],
  ["text.colour", tint, `color:${ink}`],
  ["box.fill.colour", tint, `background-color:${surface}`],
  ["box.border.colour", tint, `border-color:${surface}`],
  ["box.shadow.colour", tint, `box-shadow:0px 0px 0px 0px ${ink}`],
  ["box.overlay.colour", tint, `--lg-look-overlay-colour:${ink}`],
  ["place.columns", "3:2", "grid-template-columns:3fr 2fr"],
  ["place.columns", "1:9", "grid-template-columns:1fr 9fr"],
  ["motion.loop.duration_ms", 60000, "--lg-look-motion-loop-duration_ms:60000ms"],
  ["motion.count.curve", [0.25, 0.1, 0.25, 1], "--lg-look-motion-count-curve:cubic-bezier(0.25,0.1,0.25,1)"],
];
for (const ratio of ["1:1", "4:3", "3:4", "16:9", "auto"]) {
  values.push(["size.aspect_ratio", ratio, `aspect-ratio:${ratio.replace(":", " / ")}`]);
}
for (const step of ["sm", "md", "lg", "xl"]) values.push(["box.shadow.step", step, `box-shadow:var(--lg-shadow-${step})`]);
for (const step of ["xs", "sm", "md", "lg", "xl", "xxl"]) {
  values.push(["place.above", `-${step}`, `margin-top:calc(-1 * var(--lg-space-${step}))`],
    ["place.gap", step, `gap:var(--lg-space-${step})`], ["size.height", step, `height:var(--lg-space-${step})`]);
}
for (const effect of ["zoom", "wiggle", "marquee"]) values.push(["motion.loop.effect", effect, `--lg-look-motion-loop-effect:${effect}`]);
for (const type of ["grow", "words"]) values.push(["motion.in.type", type, `--lg-look-motion-in-type:${type}`]);
for (const curve of ["linear", "ease", "ease-in", "ease-out", "ease-in-out"]) {
  values.push(["motion.count.curve", curve, `--lg-look-motion-count-curve:${curve}`]);
}
it.each(values)("writes %s = %j only when stored", (key, value, declaration) => {
  expect(draw({ [key]: value })).toContain(`.root p.lg-subheadline{${declaration}!important}`);
  expect(draw({})).toBe("");
});

it.each(["cover", "contain"])("fits a role's media with %s, including media in a wrapper", fit => {
  const css = draw({ "box.fit": fit }, "picture");
  expect(css).toContain(".lg-image-block-img:where(img,video)");
  expect(css).toContain(".lg-image-block > :where(img,video)");
  expect(css).toContain(`{object-fit:${fit}!important}`);
  expect(draw({}, "picture")).toBe("");
});

it("blurs only the popup backdrop, including an explicit clear on phones", () => {
  const target = ".root .lg-dyn-popup-host > .lg-dyn-popup-backdrop";
  const css = draw({ "box.backdrop_blur": 4, "box.backdrop_blur@phone": 0 }, "popup");
  expect(css).toContain(`${target}{-webkit-backdrop-filter:blur(4px)!important;backdrop-filter:blur(4px)!important}`);
  expect(css).toContain(`${phone}{${target}{-webkit-backdrop-filter:blur(0px)!important;backdrop-filter:blur(0px)!important}`);
  expect(css).not.toMatch(/data-lg-section|data-l2-toast/);
  expect(draw({}, "popup")).toBe("");
});

it("applies the progress gap to the flex row containing the segments at each width", () => {
  const row = '[data-frame-region="progress"] [data-lg-dyn-progress] > :has(> [data-lg-dyn-seg])';
  const css = draw({ "place.gap": "sm", "place.gap@desktop": 12, "place.gap@phone": 0 }, "progress_row");
  expect(css).toContain(`${row}{gap:var(--lg-space-sm)!important}`);
  expect(css.split(desktop)[1]).toContain(`${row}{gap:12px!important}`);
  expect(css.split(phone)[1]).toContain(`${row}{gap:0px!important}`);
  expect(draw({ "box.visible": false }, "progress_row")).not.toContain("data-lg-dyn-seg");
  expect(draw({}, "progress_row")).toBe("");
});

it("keeps progress corners on the track and visibility on the row", () => {
  expect(draw({ "box.corners.all": 4 }, "progress_track")).toContain("[data-lg-progress-track]{border-radius:4px!important}");
  expect(draw({ "box.visible": false }, "progress_row")).toContain('[data-frame-region="progress"]:not([hidden]){display:none}');
  expect(draw({}, "progress_track")).toBe("");
  expect(draw({}, "progress_row")).toBe("");
});

it.each(["top", "bottom"] as const)("uses the %s toast's own edge for its stored spacing", edge => {
  const selector = `[data-l2-toast=${edge}]`;
  const element = { part: "page", selector, fixedEdge: edge };
  const roles: RoleDef[] = [{ id: "popup", label: "Popup", owner: "S5", elements: [element] }];
  const key = edge === "top" ? "place.above" : "place.below";
  const css = lookCss(".root", { popup: { [key]: "md" } }, bp, { roles });
  expect(css).toBe(`.root ${selector}{${edge}:max(var(--lg-space-md),env(safe-area-inset-${edge}))!important}`);
  expect(lookCss(".root", { popup: {} }, bp, { roles })).toBe("");
});

it.each(["height", "stop"])("writes the pinned fade %s only on pinned_bar", field => {
  const key = `box.overlay.${field}`;
  const css = draw({ [key]: 0, [key + "@desktop"]: 80 }, "pinned_bar");
  expect(css).toContain(`.lg-continue[data-lg-stick]{--lg-look-overlay-${field}:0px!important}`);
  expect(css.split(desktop)[1]).toContain(`--lg-look-overlay-${field}:80px!important`);
  expect(draw({ [key]: 80 }, "button")).toBe("");
  expect(draw({}, "pinned_bar")).toBe("");
});

it("tints both gradient stops and keeps the first when only the second changes", () => {
  const base = { "box.fill.type": "gradient", "box.fill.colour": tint };
  const second = { colour: "#112233", strength: 25 };
  expect(draw({ ...base, "box.fill.colour2": second })).toContain(
    `linear-gradient(180deg, ${surface}, color-mix(in srgb,#112233 25%,var(--lg-dyn-role-card_background,#fff)))`);
  expect(draw(base)).toContain(`linear-gradient(180deg, ${surface}, transparent)`);
});

it("uses the fill's automatic ink at each width and keeps explicit text colours", () => {
  const fill = { "box.fill.colour": "#101010", "box.fill.colour@desktop": "#fafafa", "box.fill.colour@phone": "accent" };
  const css = draw({ ...fill, "text.colour": "auto" });
  expect(css).toContain("color:#fff!important");
  expect(css.split(desktop)[1]).toContain("color:#000!important");
  expect(css.split(phone)[1]).toContain("color:var(--lg-dyn-ink-on-accent,contrast-color(var(--lg-dyn-role-accent)))");
  expect(draw({ ...fill, "text.colour": "auto", "text.colour@phone": "success" }).split(phone)[1])
    .toContain("color:var(--lg-dyn-role-success)");
  expect(draw(fill)).not.toMatch(/[{;]color:/);
});

it("keeps the theme shadow and a responsive custom shadow distinct", () => {
  const css = draw({ "box.shadow.step": "sm", "box.shadow.blur@phone": 6 });
  expect(css).toContain("box-shadow:var(--lg-shadow-sm)");
  expect(css.split(phone)[1]).toContain("box-shadow:0px 0px 6px 0px currentColor");
  expect(draw({ "box.shadow.blur": 6 })).not.toContain("--lg-shadow-");
  expect(draw({ "box.shadow.blur": 6, "box.shadow.step": "lg" })).toBe(draw({ "box.shadow.step": "lg" }));
});

it("keeps a part pull-up and its layer together, with no implicit order", () => {
  const above = { "place.above": "-md" };
  const part = { look: { group_box: { ...above, "place.order": "above" } } };
  const css = partLookSheet(".root", part, bp);
  expect(css).toContain("[data-lg-look=");
  expect(css).toContain("margin-top:calc(-1 * var(--lg-space-md))!important");
  expect(css).toContain("position:relative!important;z-index:1!important");
  expect(draw(above, "group_box")).not.toContain("z-index");
  expect(draw({ "place.order": "above" }, "group_box")).not.toContain("margin-top");
});

it("uses content-sized grid columns with each width's grid count", () => {
  const css = draw({ "place.columns": "auto" });
  expect(css).toContain("grid-template-columns:repeat(var(--lg-gc-cols-d,3),auto)!important;justify-content:center!important");
  expect(css.split(phone)[1]).toContain("grid-template-columns:repeat(var(--lg-gc-cols-m,1),auto)!important");
  expect(draw({ "place.columns": "auto", "place.columns@phone": 2 }).split(phone)[1])
    .toContain("grid-template-columns:repeat(2,minmax(0,1fr))");
  expect(draw({ "place.layout": "grid" })).not.toContain("grid-template-columns");
});

it("wraps a flex row and keeps hidden elements hidden", () => {
  const css = draw({ "place.layout": "wrap" });
  expect(css).toContain("flex-direction:row!important;flex-wrap:wrap!important");
  expect(css).toContain(":not([hidden]){display:flex}");
  expect(draw({ "place.layout": "wrap", "box.visible": false })).toContain(":not([hidden]){display:none}");
  expect(draw({})).toBe("");
});

it("cancels wrapping when a responsive layout chooses a single row or stack", () => {
  const css = draw({ "place.layout": "wrap", "place.layout@phone": "stack", "place.layout@desktop": "row" });
  expect(css.split(phone)[1]).toContain("flex-direction:column!important;flex-wrap:nowrap!important");
  expect(css.split(desktop)[1]).toContain("flex-direction:row!important;flex-wrap:nowrap!important");
  expect(draw({ "place.layout": "row" })).not.toContain("flex-wrap");
});

it.each(["once", "forever", "until_touch"])("limits %s to the active loop, including shine", repeat => {
  const css = draw({ "motion.loop.repeat": repeat });
  expect(css).toContain(`.root p.lg-subheadline{--lg-look-motion-loop-repeat:${repeat}!important}`);
  expect(css).toContain(".root p.lg-subheadline[data-lg-loop]:not([data-lg-loop=shine])," +
    `.root p.lg-subheadline[data-lg-loop=shine]::after{animation-iteration-count:${repeat === "once" ? 1 : "infinite"}!important}`);
  expect(draw({ "motion.in.type": "grow" })).not.toContain("iteration-count");
});

// Role files declare the selectors. Exercise both kinds of state pattern through the shared writer.
const roles: RoleDef[] = [
  { id: "group_box", owner: "S4", label: "Group", elements: [{ part: "part-foldout", selector: "[data-lg-fold-body]" }],
    states: { open: '[data-lg-fold-toggle][aria-expanded="true"] + [data-lg-fold-body]' } },
  { id: "pinned_bar", owner: "S5", label: "Bar", elements: [{ part: "part-button", selector: ".lg-continue[data-lg-stick]" }],
    states: { stuck: "&[data-lg-stick-active]" } },
];
const states: [string, LookValue, string][] = [
  ["open.fill", tint, `background-color:${surface}`],
  ["open.border_colour", tint, `border-color:${surface}`],
  ["open.border_width", 2, "border-width:2px"],
  ["open.shadow", { x: 1, y: -1, blur: 4, spread: 0, colour: tint }, `box-shadow:1px -1px 4px 0px ${ink}`],
  ["open.text_colour", tint, `color:${ink}`],
  ["open.opacity", 0.6, "opacity:0.6"],
  ["open.scale", 1.1, "transform:scale(1.1)"],
  ["open.tick", "hide", "--lg-look-tick:hide"],
  ["open.time_ms", 150, "transition-duration:150ms"],
  ["open.curve", "ease-out", "transition-timing-function:ease-out"],
  ["stuck.min_height", 48, "min-height:48px"],
];
it.each(states)("writes state.%s = %j only on the declared state", (key, value, declaration) => {
  const open = key.startsWith("open.");
  const role = open ? "group_box" : "pinned_bar";
  const target = open ? '[data-lg-fold-toggle][aria-expanded="true"] + [data-lg-fold-body]' : ".lg-continue[data-lg-stick][data-lg-stick-active]";
  const css = lookCss(".root", { [role]: { [`state.${key}`]: value } }, bp, { roles });
  expect(css).toContain(`.root ${target}{${declaration}!important`);
  expect(lookCss(".root", { [role]: {} }, bp, { roles })).toBe("");
});

it.each<[string, string, string | number]>([
  ["pinned_bar", "stuck.left", 0],
  ["pinned_bar", "stuck.right", 12],
  ["pinned_bar", "stuck.below", 16],
  ["pinned_bar", "stuck.max_width", 448],
  ...["pop", "glow", "tick", "shake", "pulse"].map<[string, string, string]>(effect => ["group_box", "open.effect", effect]),
])("refuses %s state.%s = %j", (role, key, value) => {
  expect(validateLook({ [role]: { [`state.${key}`]: value } }, "theme"))
    .toMatchObject([{ path: `${role}.state.${key}`, code: "invalid_look" }]);
});

it("sizes a stuck bar when a responsive row height changes", () => {
  const bar = { "state.stuck.min_height": 48, "state.stuck.min_height@phone": 44 };
  const css = lookCss(".root", { pinned_bar: bar }, bp, { roles });
  const target = ".root .lg-continue[data-lg-stick][data-lg-stick-active]";
  expect(css).toContain(`${target}{min-height:48px!important`);
  expect(css.split(phone)[1]).toContain(`${target}{min-height:44px!important`);
  expect(lookCss(".root", { pinned_bar: { ...bar, "size.width": "fit" } }, bp, { roles })).not.toContain("width:auto");
});

it("refuses hover effects and applies opacity only on hover", () => {
  expect(validateLook({ button: { "state.hover.effect": "glow" } }, "theme"))
    .toMatchObject([{ path: "button.state.hover.effect", code: "invalid_look" }]);
  const css = draw({ "state.hover.opacity": 0.6 }, "button");
  expect(css).toContain(".lg-btn.lg-continue:hover");
  expect(css).toContain("{opacity:0.6!important}");
  expect(css).not.toContain(":active");
  expect(draw({}, "button")).toBe("");
});

it.each([
  ["group_box", "anchor", "tl tr bl br"],
  ["popup", "variant", "card sheet full sheet_card toast side_drawer"],
  ["button", "variant", "fill outline soft text_link"],
  ["slider", "variant", "ruler single dual_range stepper from_to radial"],
  ["picture", "variant", "big_text full_screen_photo card"],
  ["answer_list", "variant", "side_by_side stacked big_cards pills"],
  ["answer_card", "variant", "photo_band round_pop label_over label_under small_icon"],
  ["answer_text", "variant", "plain pill band"],
  ["progress_row", "variant", "continuous segments"],
  ["progress_fill", "variant", "tick filled number"],
  ["progress_label", "variant", "centred_label"],
  ["frame_image", "variant", "s m l"],
])("refuses removed %s place.%s choices", (role, field, options) => {
  for (const value of options.split(" ")) {
    expect(validateLook({ [role]: { [`place.${field}`]: value } }, "theme"))
      .toMatchObject([{ path: `${role}.place.${field}`, code: "invalid_look" }]);
  }
});

it.each([
  ["popup", "region", "inline top bottom"],
  ["back_button", "region", "under_header_left in_card below_card footer beside_progress in_header"],
  ["compare_label", "region", "each_side bottom"],
  ["group_box", "region", "full peek"],
  ["progress_track", "variant", "numbered filled_circles dots bar segments down_page"],
  ["frame_image", "region", "above_section below_section above_header below_footer"],
  ["body_text", "frame_align", "left center right"],
])("leaves %s place.%s to markup", (role, field, options) => {
  for (const value of options.split(" ")) {
    const stored = { [`place.${field}`]: value };
    expect(validateLook({ [role]: stored }, "theme")).toEqual([]);
    expect(draw(stored, role)).toBe(draw({}, role));
  }
});

it("refuses indexed frame_image place.variant values", () => {
  const funnel = { frame_image: { "place.variant": { items: { 0: "s", 1: "l" } } } };
  expect(validateLook(funnel, "funnel")).toMatchObject([{ path: "frame_image.place.variant", code: "invalid_look" }]);
});

it.each([
  ["frame_image", "place.region", "above_header", "below_footer"],
  ["body_text", "place.frame_align", "left", "right"],
])("keeps indexed %s %s values in the funnel markup reader", (role, key, first, next) => {
  const funnel = { [role]: { [key]: { items: { 0: first, 1: next } } } };
  expect(validateLook(funnel, "funnel")).toEqual([]);
  expect(themeLookSheet(".root", { funnel }, bp)).toBe(themeLookSheet(".root", {}, bp));
});

it("leaves theme, part and scope bytes alone without a valid stored value", () => {
  expect(themeLookSheet(".root", undefined, bp)).toBe("");
  expect(themeLookSheet(".root", { saved: {}, funnel: {} }, bp)).toBe("");
  expect(lookAttrs({})).toEqual({});
  expect(partLookSheet(".root", [{ children: [{ look: {} }] }], bp)).toBe("");
  const invalid = { "box.fit": "fill", "place.columns": "3:0", "place.above": "-bad", "text.scale": 2.51,
    "box.fill.colour": { colour: "#123456", strength: 101 }, "motion.out.type": "words", "motion.loop.repeat": 3 };
  expect(lookAttrs({ look: { picture: invalid } })).toEqual({});
  expect(draw({ ...invalid, "text.weight": 500 })).toBe(draw({ "text.weight": 500 }));
});
