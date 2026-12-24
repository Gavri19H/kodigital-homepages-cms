import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { LOOK_SCOPE, ROLES, lookCss, parseLookKey, partLookSheet, themeLookSheet, validateLook, type LookValue } from "../src/public/leadgen/look/index";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

// P01-MOVES row 113 = RQ-P04-01, -02, -03 and -05 (S0's ruling G1 to G12): a look can store these values, and the
// sheet writes each as the variable or the drawing the order names. Nothing here is about how a movement looks.

const BP = { desktopMin: "760px", mobileMax: "490px" };
const both = (value: string, good: LookValue[], bad: unknown[]) =>
  (["in", "out"] as const).map(phase => [`motion.${phase}.${value}`, good, bad] as const);
const MOVES: (readonly [key: string, good: LookValue[], bad: unknown[]])[] = [
  ...both("direction", ["up", "down", "left", "right", "up_left", "up_right", "down_left", "down_right"], ["north", 1, ""]),
  ...both("distance", [-400, 0, 24, 400, "own", "screen"], [401, "24px", "half", 1.5]),
  ...both("scale_from", [0, 0.92, 1.5], [-0.01, 1.51, "0.9"]),
  ...both("bounce", [0, 0.04, 0.3], [-0.01, 0.31, true]),
  ...both("type", ["none", "fade", "slide", "scale", "fade_up", "fade_down", "pop", "grow", "words"], ["spin"]),
  ["motion.in.start", ["show", "delay", "after_prev", "scroll", "change"], ["leave", "after"]],
  ["motion.out.start", ["leave", "after"], ["show", "change"]],
  ["motion.loop.effect", ["none", "pulse", "shine", "float", "zoom", "wiggle", "marquee", "glow"], ["pop"]],
  ["motion.loop.in_turn", [true, false], ["yes", 1]],
  ["motion.count.carry_on", [true, false], ["yes", 0]],
];

it.each(MOVES)("%s takes the order's values and no other, and is written as its own variable", (key, good, bad) => {
  const [, phase, value] = key.split(".");
  for (const suffix of ["", "@desktop", "@phone"]) {
    for (const v of good) {
      const look = { headline: { "motion.in.duration_ms": 250, "text.size": 20, [key + suffix]: v } };
      expect(validateLook(look, "part"), `${key}${suffix}=${v}`).toEqual([]);
      const drawn = typeof v === "number" && value === "distance" ? `${v}px` : String(v);
      expect(lookCss(LOOK_SCOPE, look, BP)).toContain(`--lg-look-play-${phase}-${value}:${drawn}!important`);
      expect(lookCss(LOOK_SCOPE, look, BP)).toContain("--lg-look-play-in-duration_ms:250ms!important");
    }
    for (const v of [...bad, null]) expect(validateLook({ headline: { [key + suffix]: v } }, "theme"), `${key}${suffix}=${v}`).toHaveLength(1);
  }
});

it("the values stay in their own phase", () => {
  for (const key of ["motion.loop.direction", "motion.count.bounce", "motion.loop.start", "motion.in.in_turn", "motion.in.carry_on"]) {
    expect(parseLookKey(key), key).toBeNull();
  }
});

const STATES = ["open", "focus", "valid", "done", "busy"];
const EFFECTS = ["none", "pop", "glow", "tick", "shake", "pulse", "zoom"];
// No shipped role reaches these five states yet (its selectors are P06's order RQ-P04-10), so a role of this test does.
const box = { id: "button", label: "Box", owner: "test", elements: [{ part: "part-button", selector: ".box" }],
  states: Object.fromEntries([...STATES, "picked"].map(name => [name, `&.${name}`])) };
const draw = (values: Record<string, LookValue>) => lookCss(".root", { button: values }, BP, { roles: [box] as never });

it.each(STATES)("the state %s takes every ordinary state value and an effect, drawn on that state only", name => {
  const values = { [`state.${name}.fill`]: "#123456", [`state.${name}.text_colour`]: "#FFFFFF", [`state.${name}.opacity`]: 0.6,
    [`state.${name}.effect`]: "pop", "state.picked.fill": "#654321" };
  expect(validateLook({ button: values }, "part")).toEqual([]);
  const css = draw(values);
  expect(css).toContain(`.root .box.${name}{background-color:#123456!important;color:#FFFFFF!important;opacity:0.6!important;--lg-look-effect:pop!important}`);
  expect(css).toContain(".root .box.picked{background-color:#654321!important}");
  for (const effect of EFFECTS) expect(validateLook({ button: { [`state.${name}.effect`]: effect } }, "funnel"), effect).toEqual([]);
  for (const effect of ["spin", "", 1, null]) expect(validateLook({ button: { [`state.${name}.effect`]: effect } }, "funnel")).toHaveLength(1);
});

it("the older states take an effect too, and an element inside does not inherit it", () => {
  expect(validateLook({ answer_picture: { "state.picked.effect": "zoom" }, answer_card: { "state.wrong.effect": "shake" } }, "theme")).toEqual([]);
  const looks = { answer_card: { "state.picked.effect": "pop" } };
  for (const sheet of [themeLookSheet(LOOK_SCOPE, { saved: looks }, BP), partLookSheet(LOOK_SCOPE, [{ type: "ChoiceQuestion", look: looks }], BP)]) {
    expect(sheet).toContain('@property --lg-look-effect{syntax:"*";inherits:false}');
  }
});

it("Done can take the element away, on one width too", () => {
  expect(draw({ "state.done.visible": false })).toBe(".root .box.done:not([hidden]){display:none}");
  expect(draw({ "state.done.visible": false, "state.done.visible@desktop": true })).toMatch(/760px.*\.box\.done:not\(\[hidden\]\)\{display:revert\}/);
  for (const name of ["open", "focus", "valid", "busy"]) expect(parseLookKey(`state.${name}.visible`), name).toBeNull();
});

it("Busy draws the old pay button's ring after the words; Hide takes it away", () => {
  const css = draw({ "state.busy.spinner": "show", "state.busy.opacity": 0.6 });
  expect(css).toContain('.root .box.busy::after{content:""!important;');
  expect(css).toContain("inline-size:1em!important;block-size:1em!important");
  expect(css).toContain("border:2px solid currentColor!important;border-inline-end-color:transparent!important;border-radius:50%!important");
  expect(css).toContain(".root .box.busy:not([hidden])::after{display:inline-block}");
  expect(css).toContain("opacity:0.6!important");
  expect(draw({ "state.busy.spinner": "hide" })).toContain(".root .box.busy::after{content:none!important}");
  expect(draw({ "state.busy.opacity": 0.6 })).not.toContain("::after");
  expect(validateLook({ button: { "state.busy.spinner": true } }, "part")).toHaveLength(1);
  expect(parseLookKey("state.done.spinner")).toBeNull();
});

it("a section saves and reads back the new values, twice, and refuses a wrong one whole", async () => {
  const db = seed();
  const save = (values: object) => call(db, "PATCH", `/api/admin/leadgen/sections/${SEC.b}`, { content_json: { components: [
    { type: "QuestionHeadline", question_id: "b", props: { text: "b" }, look: { headline: values } }] } });
  const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.b) as { content_json: string })
    .content_json).components[0].look?.headline;
  const values = { "text.size": 20, "motion.in.type": "slide", "motion.in.direction": "left", "motion.in.distance": "screen",
    "motion.out.start": "after", "state.focus.fill": "#123456" };
  for (let round = 0; round < 2; round++) {
    const reply = await save(values);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    expect(stored()).toEqual(values);
  }
  expect((await save({ ...values, "motion.in.direction": "north" })).status).toBe(400);
  expect(stored()).toEqual(values);
  db.close();
});

it("the editor offers none of them before a script plays them, and keeps every older choice", () => {
  const unplayed = /motion.+direction|scale_from|bounce|out\.start|loop\.in_turn|carry_on|\.effect"|spinner/;
  for (const { id } of ROLES) for (const tab of lookPanelRole(id).tabs) {
    expect(tab.keys.filter(k => k.key !== "motion.loop.effect" && unplayed.test(`${k.key}"`)).map(k => k.key), id).toEqual([]);
  }
  const control = (key: string, role: "headline" | "pinned_bar" = "headline") => lookPanelRole(role).tabs.flatMap(tab => tab.keys).find(k => k.key === key)?.control;
  expect(control("motion.in.distance")).toMatchObject({ kind: "number", min: -400, max: 400 });
  expect(control("motion.out.distance", "pinned_bar")).toMatchObject({ kind: "number", min: -400, max: 400 });
  expect(control("motion.in.start")).toMatchObject({ kind: "select", options: ["show", "delay", "after_prev", "scroll"] });
  // Only the pinned bar leaves (look/motion-played.ts), and its player has Grow for leaving too (l3/client/stick.ts).
  const leaving = control("motion.out.type", "pinned_bar");
  expect(leaving?.kind === "select" && [...leaving.options].sort()).toEqual(["fade", "fade_down", "fade_up", "grow", "none", "pop", "scale", "slide"]);
  expect(control("motion.loop.effect")).toMatchObject({ kind: "select", options: ["none", "pulse", "shine", "float", "zoom", "wiggle", "marquee"] });
});
