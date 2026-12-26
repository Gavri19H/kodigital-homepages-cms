// P01, S0 row 4344: whoever types ONE shadow number moves the shadow that is there. The save takes the numbers nobody typed from the shadow
// in effect (part, funnel, theme, step, the design's own) and stores them with it; over none it is a soft shadow, never a hard dark bar.
// Reset of that one box brings the whole old shadow back. The page's drawing of a stored shadow is not changed. The real planner, markup
// and sheets, drawn at 390 and 1280; what the live version stored is drawn as live draws it (X71).
import { describe, expect, it } from "vitest";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { active, drawnAs, liveSide, state, today, widths, type State } from "./helpers/dyn-look-p01-drawn";

type A = any;
const live = await liveSide("adc461aaeb92f6a53c038849ededb61fa08498bf");
const names = ["x", "y", "blur", "spread", "colour"], keys = names.map(name => "box.shadow." + name), step = "box.shadow.step";
const five = (...v: (number | string)[]) => Object.fromEntries(keys.map((k, i) => [k, v[i]!])) as LookValues;
const typed = five(5, 9, 35, 4, "#345678"), md = five(0, 4, 8, 0, "#1B3A5C0F"), sm = five(0, 1, 3, 0, "#1B3A5C0F"), soft = five(0, 8, 24, 0, "#1B3A5C14"), theirs = five(1, 2, 13, 3, "#224466");
const target: Record<string, string> = { info_card: "lg-card-panel", button: "lg-continue" };
const line = (v: LookValues) => ({ x: v[keys[0]!], y: v[keys[1]!], blur: v[keys[2]!], spread: v[keys[3]!], ink: String(v[keys[4]!]).toUpperCase() });
const shadows = (s: State, role: string, by = today) => drawnAs(s, target[role]!, by).map(p => p.shadow);
const press = (s: State, role: string, scope: string, changes: A, by = today) => by.save(s, scope, { role, changes });
const looks = (s: State, scope: string, role: string) => ((scope === "theme" ? s.theme.looks : scope === "funnel" ? s.inline?.looks : s.parts[0].look) ?? {})[role];
const page = (role: string, theme: A = {}, inline?: A, node: A = {}): State => ({ ...state(role === "button" ? "part-button" : "part-card", node, theme), ...(inline && { inline }) });

/** Where the shadow in effect comes from, and which one it is. */
const cases: [string, string, string, State, LookValues][] = [
  ["a card's design shadow, on the theme", "info_card", "theme", page("info_card"), md],
  ["a card's design shadow, on the funnel", "info_card", "funnel", page("info_card"), md],
  ["a card's design shadow, on the part", "info_card", "part", page("info_card"), md],
  ["the theme's five numbers, on the funnel", "info_card", "funnel", page("info_card", { looks: { info_card: theirs } }), theirs],
  ["the theme's five numbers, on the part", "info_card", "part", page("info_card", { looks: { info_card: theirs } }), theirs],
  ["the theme's step, on the part", "info_card", "part", page("info_card", { looks: { info_card: { [step]: "sm" } } }), sm],
  ["the funnel's five numbers, on the part", "info_card", "part", page("info_card", { looks: { info_card: sm } }, { looks: { info_card: theirs } }), theirs],
  ["the funnel's numbers with the mark, on the part", "info_card", "part", page("info_card", { looks: { info_card: { [step]: "sm" } } }, { looks: { info_card: { ...theirs, [step]: "own" } } }), theirs],
  ["the card's own old Large, on the part", "info_card", "part", page("info_card", {}, undefined, { "props.shadow": "lg" }), soft],
  ["the theme's old Soft button, on the theme", "button", "theme", page("button", { button_style: { fill: "soft" } }), soft],
  ["the theme's old Soft button, on the funnel", "button", "funnel", page("button", { button_style: { fill: "soft" } }), soft],
  ["the theme's old Soft button, on the part", "button", "part", page("button", { button_style: { fill: "soft" } }), soft],
  ["no shadow at all, on the theme", "button", "theme", page("button"), md],
  ["no shadow at all, on the funnel", "button", "funnel", page("button"), md],
  ["no shadow at all, on the part", "button", "part", page("button"), md],
  ["an old Filled button, on the funnel", "button", "funnel", page("button", { button_style: { fill: "fill" } }), md],
  ["a card with Shadow None, on the part", "info_card", "part", page("info_card", {}, undefined, { "props.shadow": "none" }), md],
];
describe.each(cases)("one number over %s", (_, role, scope, s, under) => {
  for (const end of ["", "@phone", "@desktop"]) it.each(keys)("%s" + end, key => {
    const next = press(s, role, scope, { [key + end]: typed[key]! }), whole = { ...under, [key]: typed[key]! };
    expect(looks(next, scope, role)).toEqual(Object.fromEntries(keys.map(k => [k + end, whole[k]])));
    const before = shadows(s, role);
    shadows(next, role).forEach((shadow, i) => expect(shadow, "at " + widths[i]).toEqual(active(end, widths[i]!) ? line(whole) : before[i]));
    // Reset of that box: the whole old shadow, and nothing left of the press.
    const back = press(next, role, scope, { [key + end]: null });
    expect(shadows(back, role)).toEqual(before);
    if (!s.parts[0].props?.shadow) expect(back).toEqual({ ...s, ...(scope === "funnel" && { inline: { ...s.inline, looks: s.inline?.looks } }), theme: { ...s.theme, looks: s.theme.looks } });
  });
});
it("a second number changes only itself, and its Reset gives the shadow's own number back", () => {
  const s = page("button", { button_style: { fill: "soft" } }), one = press(s, "button", "funnel", { [keys[1]!]: 5 }), two = press(one, "button", "funnel", { [keys[0]!]: 3 });
  expect(looks(two, "funnel", "button")).toEqual({ ...soft, [keys[1]!]: 5, [keys[0]!]: 3 });
  expect(press(two, "button", "funnel", { [keys[0]!]: null }).inline).toEqual(one.inline);
  expect(looks(press(one, "button", "funnel", Object.fromEntries(keys.map(k => [k, null]))), "funnel", "button")).toBeUndefined();
});
it("a number for phones over the level's own whole shadow is stored alone", () => {
  const s = press(page("button"), "button", "part", theirs);
  expect(looks(press(s, "button", "part", { [keys[2] + "@phone"]: 30 }), "part", "button")).toEqual({ ...theirs, [keys[2] + "@phone"]: 30 });
});
it("neighbours stay: fill, corners and another width's shadow", () => {
  const s = press(page("info_card"), "info_card", "part", { "box.fill.colour": "#3579AC", "box.corners.all": 5, [keys[0] + "@desktop"]: 2 });
  const next = press(s, "info_card", "part", { [keys[1] + "@phone"]: 7 });
  expect(looks(next, "part", "info_card")).toEqual({ ...looks(s, "part", "info_card"), ...Object.fromEntries(Object.entries({ ...md, [keys[1]!]: 7 }).map(([k, v]) => [k + "@phone", v])) });
  expect(press(next, "info_card", "part", { [keys[1] + "@phone"]: null })).toEqual(s);
});
// One case per number: all five in one took 20 s here and 88 s on a slow machine of GitHub (limit 60).
it.each(keys)("a single number live stored is drawn as live draws it, also after another setting is saved, until a shadow number is pressed: %s", key => {
  for (const [, role, scope, s] of cases) for (const end of ["", "@phone", "@desktop"]) {
    const stored = press(s, role, scope, { [key + end]: typed[key]! }, live), before = shadows(stored, role, live);
    expect(shadows(stored, role), [role, scope, key + end].join(" ")).toEqual(before);
    expect(shadows(press(stored, role, scope, { "box.corners.all": 6 }), role)).toEqual(before);
  }
});
