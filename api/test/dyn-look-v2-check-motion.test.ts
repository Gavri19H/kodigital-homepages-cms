// Run check 7's page functions in Node with readings independent of the CSS writer.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkLoad, checkOf, phaseKeys, type LoadInput, type Measured } from "../scripts/dyn-look/check7";
import {
  LOOK_SCOPE, LOOK_SHAPE, ROLES, roleById, validateLook, type LookValue, type RoleDef, type StateName,
} from "../src/public/leadgen/look/index";

// Saved value and the raw custom property. Repeated names have different values in every phase.
const readings: Record<string, [LookValue, string]> = {
  "motion.in.type": ["fade_up", "fade_up"],
  "motion.in.distance": [-17, "-17px"],
  "motion.in.duration_ms": [310, "310ms"],
  "motion.in.delay_ms": [0, "0ms"],
  "motion.in.curve": [[0.25, -1, 0.8, 2], "cubic-bezier(0.25,-1,0.8,2)"],
  "motion.in.start": ["after_prev", "after_prev"],
  "motion.in.stagger_ms": [65, "65ms"],
  "motion.in.direction": ["down_left", "down_left"],
  "motion.in.scale_from": [0, "0"],
  "motion.in.bounce": [0.3, "0.3"],
  "motion.out.type": ["pop", "pop"],
  "motion.out.distance": [0, "0px"],
  "motion.out.duration_ms": [0, "0ms"],
  "motion.out.delay_ms": [30000, "30000ms"],
  "motion.out.curve": ["ease-in-out", "ease-in-out"],
  "motion.out.start": ["leave", "leave"],
  "motion.out.direction": ["right", "right"],
  "motion.out.scale_from": [1.5, "1.5"],
  "motion.out.bounce": [0, "0"],
  "motion.loop.duration_ms": [1250, "1250ms"],
  "motion.loop.effect": ["float", "float"],
  "motion.loop.repeat": ["until_touch", "until_touch"],
  "motion.loop.in_turn": [true, "true"],
  "motion.count.duration_ms": [10000, "10000ms"],
  "motion.count.curve": ["linear", "linear"],
  "motion.count.from": [0, "0"],
  "motion.count.in_turn": [false, "false"],
  "motion.count.carry_on": [true, "true"],
};
const keys = Object.keys(readings);
// RQ-P04-31: motion.<phase>.<value> is written as --lg-look-play-<phase>-<value>.
const property = (key: string) => `--lg-look-${key.replace("motion.", "play.").replaceAll(".", "-")}`;
const sample: Measured = { sel: ".sample", n: 0, pseudo: "", visible: true, selfHidden: false,
  after: [], sib: null, css: {}, roles: {} };

// The v2 selector forms, including a complete ancestor selector and two opposite states of the same attribute.
const states = {
  picked: roleById("progress_label")!.states!.picked!,
  hover: roleById("answer_card")!.states!.hover!,
  pressed: "&:active",
  off: '&:is(:disabled,[aria-disabled="true"])',
  wrong: "[data-lg-field].lg-error .sample",
  stuck: "&.lg-frame-progress--sticky",
  upcoming: "&:not([data-lg-step-on])",
  no_step: "&[data-lg-no-step]",
  open: "&[data-open]",
  focus: "&[data-focus]",
  valid: "&[data-valid]",
  done: "&[data-done]",
  busy: "&[data-busy]",
};
const names = Object.keys(states) as StateName[];
const opacity = (name: StateName) => `state.${name}.opacity`;
const stateSamples = Object.fromEntries(names.map((name, i) => [opacity(name), [(i + 1) / 20]]));

function attributes() {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  return {
    attrs, classes,
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    removeAttribute: (k: string) => attrs.delete(k),
    classList: { contains: (s: string) => classes.has(s), add: (s: string) => classes.add(s), remove: (s: string) => classes.delete(s) },
  };
}

async function exercise(declared: RoleDef["states"] = {}, plant?: (css: Record<string, string>) => void, missFirstPress = false) {
  const role: RoleDef = { ...roleById("progress_row")!, states: declared, stuckNow: undefined, // the row's mark belongs to its own selector
    elements: [{ part: "frame", selector: sample.sel, tick: " .mark" }] };
  const field = { ...attributes(), parentElement: null, appendChild() {}, matches: (s: string) => s === "[data-lg-field]" };
  field.attrs.set("data-lg-field", "");
  let over = false, down = false;
  const pointer: string[] = [];
  const target = attributes();
  target.classes.add("sample");
  if (declared.upcoming) target.attrs.set("data-lg-step-on", "current");
  const active = (name: StateName) => ({
    picked: target.attrs.has("data-lg-step-on"),
    hover: over,
    pressed: down && over,
    off: target.attrs.has("disabled") || target.attrs.get("aria-disabled") === "true",
    wrong: field.classes.has("lg-error"),
    stuck: target.classes.has("lg-frame-progress--sticky"),
    upcoming: !target.attrs.has("data-lg-step-on"),
    no_step: target.attrs.has("data-lg-no-step"),
    open: target.attrs.has("data-open"),
    focus: target.attrs.has("data-focus"),
    valid: target.attrs.has("data-valid"),
    done: target.attrs.has("data-done"),
    busy: target.attrs.has("data-busy"),
  })[name];
  const el = {
    ...target, parentElement: field, previousElementSibling: null, style: {},
    getClientRects: () => [{}], scrollIntoView() {},
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 80, height: 20 }),
    matches: (s: string) => s === LOOK_SCOPE || s === sample.sel ||
      names.some(name => s === states[name].replace("&", sample.sel) && active(name)) ||
      (s === ".sample:disabled" && target.attrs.has("disabled")),
  };
  const document = {
    body: field, createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [], elementFromPoint: () => el,
    querySelectorAll: (s: string) => s === sample.sel || (s === "[data-check7]" && target.attrs.has("data-check7")) ? [el] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? el : null,
  };
  const saves: Record<string, LookValue>[] = [];
  let saved: Record<string, LookValue> = {};
  const context = createContext({
    document, window: {}, innerWidth: 390, setTimeout() {},
    getComputedStyle() {
      const css: Record<string, string> = {};
      for (const key of keys) if (key in saved) css[property(key)] = readings[key]![1];
      for (const name of names) if (active(name) && opacity(name) in saved) css.opacity = String(saved[opacity(name)]);
      if (Object.keys(saved).length) plant?.(css);
      return { getPropertyValue: (p: string) => css[p] ?? "" };
    },
  });
  let handleDocument: (route: { request(): { url(): string }; fulfill(response: { body: string }): void }) => void;
  const page = {
    mouse: {
      move(x: number, y: number) { over = x === 50 && y === 20; if (over) pointer.push("over"); },
      down() { down = !missFirstPress || saves.length > 0; pointer.push("down"); },
      up() { down = false; pointer.push("up"); },
    },
    route(_match: unknown, handler: typeof handleDocument) { handleDocument = handler; },
    goto(url: string) {
      return handleDocument({ request: () => ({ url: () => url }), fulfill: ({ body }) => page.setContent(body) });
    },
    setContent(_html: string) {},
    evaluate: (source: string) => runInContext(source, context),
  } as unknown as LoadInput["page"];
  const { results } = await checkLoad({
    page, role, first: { ...stateSamples, ...Object.fromEntries(keys.map(k => [k, [readings[k]![0]]])) },
    async draw(look) {
      saved = look ?? {};
      if (look) saves.push(look);
      return "";
    },
  });
  return { results, saves, pointer, target, field };
}

describe("check 7 motion and state measurements", () => {
  it("has a distinct property and legal samples for each of the 10 + 9 + 4 + 5 phase pairs", () => {
    expect(LOOK_SHAPE.motion.phases.map(p => keys.filter(k => k.startsWith(`motion.${p}.`)).length)).toEqual([10, 9, 4, 5]);
    const defaults = new Set<string>();
    for (const key of keys) {
      const check = checkOf(key);
      expect(check?.props, key).toEqual([property(key)]);
      expect(check!.samples.length).toBeGreaterThan(0);
      for (const { id } of ROLES) {
        for (const v of check!.samples) expect(validateLook({ [id]: { [key]: v } }, "theme"), `${id} ${key}`).toEqual([]);
      }
      defaults.add(`${key.split(".")[2]} ${JSON.stringify(check!.samples[0])}`);
    }
    expect(defaults.size).toBe(28);
  });

  it("rejects every illegal product, unknown phase and unknown value", () => {
    const offered = phaseKeys(roleById("answer_card")!).keys.filter(k => k.startsWith("motion."));
    expect(offered.sort()).toEqual([...keys].sort());
    const illegal = LOOK_SHAPE.motion.phases.flatMap(p => Object.keys(LOOK_SHAPE.motion.values).map(v => `motion.${p}.${v}`))
      .filter(k => !keys.includes(k));
    expect(illegal).toHaveLength(32);
    for (const key of [...illegal, "motion.other.type", "motion.in.other", "motion.duration_ms", "motion.in.type.more"]) {
      expect(checkOf(key), key).toBeUndefined();
    }
  });

  it("keeps px, ms, unitless numbers, booleans and both curve forms, including explicit zero and false", () => {
    const want = (key: string, v: LookValue) => checkOf(key)!.want(v, sample, { look: {}, afterRole: null });
    for (const [key, [v, css]] of Object.entries(readings)) expect(want(key, v), key).toBe(css);
    expect(want("motion.in.stagger_ms", 0)).toBe("0ms");
    expect(want("motion.count.from", -3.5)).toBe("-3.5");
    expect(want("motion.count.in_turn", true)).toBe("true");
    expect(want("motion.out.curve", [0, 0, 1, 1])).toBe("cubic-bezier(0,0,1,1)");
    expect(want("motion.in.curve", "linear")).toBe("linear");
  });

  it("activates and restores only declared selectors, and fails if the reading never enters the state", async () => {
    expect(names).toEqual(LOOK_SHAPE.states.names);
    const { results, pointer, target, field } = await exercise(states);
    for (const name of names) expect(results.get(opacity(name))?.ok, results.get(opacity(name))?.message).toBe(true);
    expect(pointer).toEqual(["over", "over", "down", "up", "over", "over", "down", "up"]);
    expect([...target.attrs]).toEqual(expect.arrayContaining([["data-lg-step-on", "current"], ["data-check7", "0"]]));
    expect(target.attrs.size).toBe(2);
    expect([...target.classes]).toEqual(["sample"]);
    expect([...field.classes]).toEqual([]);
    const native = await exercise({ off: "&:disabled" });
    expect(native.results.get(opacity("off"))?.ok).toBe(true);
    expect(native.target.attrs.has("disabled")).toBe(false);
    expect(native.pointer).toEqual([]);
    expect(native.results.has(opacity("pressed"))).toBe(false);
    // The value alone appears correct, but the hover selector cannot match.
    const missed = await exercise({ hover: "&:hover.unreachable" }, css => { css.opacity = "0.2"; });
    expect(missed.results.get(opacity("hover"))?.ok).toBe(false);
    expect(missed.results.get(opacity("hover"))?.message).toContain("hover");
    expect(missed.results.get(opacity("hover"))?.message).toContain("did not match");
    const empty = await exercise({ wrong: "" });
    expect(empty.results.get(opacity("wrong"))?.ok).toBe(false);
    const noBaseline = await exercise({ pressed: "&:active" }, undefined, true);
    expect(noBaseline.results.get(opacity("pressed"))?.ok).toBe(false);
    expect(noBaseline.results.get(opacity("pressed"))?.message).toContain("baseline");
    expect(noBaseline.pointer).toEqual(["over", "down", "up", "over", "down", "up"]);
  });

  it("reads every saved phase and fails missing or swapped properties independently", async () => {
    const clean = await exercise();
    for (const key of keys) {
      expect(clean.saves.filter(s => key in s).map(s => s[key]), key).toEqual([readings[key]![0]]);
      expect(clean.results.get(key)?.ok, clean.results.get(key)?.message).toBe(true);
    }
    for (const missing of keys) {
      const { results } = await exercise({}, css => { delete css[property(missing)]; });
      expect(keys.filter(k => !results.get(k)?.ok), missing).toEqual([missing]);
      expect(results.get(missing)?.message).toContain("draws nothing");
    }
    const durations = keys.filter(k => k.endsWith(".duration_ms"));
    const { results } = await exercise({}, css => {
      durations.forEach((key, i) => { css[property(key)] = readings[durations[(i + 1) % durations.length]!]![1]; });
    });
    expect(keys.filter(k => !results.get(k)?.ok)).toEqual(durations);
    for (const key of durations) expect(results.get(key)?.message).toContain(property(key));
  });
});
