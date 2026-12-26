// Check 7's CSS comparisons in Node. Run the real page functions against independent, synthetic CSSOM readings.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { AFTER_KEY, EXPECT, checkLoad, checkOf, phaseKeys, type LoadInput, type Measured } from "../scripts/dyn-look/check7";
import {
  LOOK_SCOPE, LOOK_SHAPE, ROLES, lookKeyOffered, roleById, validateLook, type LookValue, type RoleDef,
} from "../src/public/leadgen/look/index";
import v1 from "../src/public/leadgen/look/shape.v1.json";

type Css = Record<string, string>;
type Look = Record<string, LookValue>;
// Saved sample, computed longhands, and a planted error. The two offsets share one translate.
const readings: Record<string, [LookValue, Css, Css]> = {
  "box.border.sides": ["bottom", {
    "border-top-width": "0px", "border-right-width": "0px", "border-bottom-width": "3px", "border-left-width": "0px",
    "border-bottom-style": "solid", "border-bottom-color": "rgb(39, 101, 145)",
  }, { "border-left-width": "3px" }],
  "box.visible": [false, { display: "none" }, {}], // plant a layout box despite display:none
  "text.balance": [true, { "text-wrap-style": "balance" }, { "text-wrap-style": "auto" }],
  "text.scale": [1.25, { "font-size": "23px" }, { "font-size": "20px" }],
  "size.box_sizing": ["content", { "box-sizing": "content-box" }, { "box-sizing": "border-box" }],
  "size.basis": [81, { "flex-basis": "81px" }, { "flex-basis": "auto" }],
  "place.offset_x": [-13, { translate: "-13px 18px" }, { translate: "0px 18px" }],
  "place.offset_y": [18, { translate: "-13px 18px" }, { translate: "-13px" }],
  "place.self": ["end", { "justify-self": "end", "align-self": "end" }, { "align-self": "start" }],
  "place.content_align": ["right", { "text-align": "right", "justify-content": "flex-end" }, { "justify-content": "center" }],
  "place.bleed": [true, { width: "400px", "padding-left": "0px", "padding-right": "0px" }, { "padding-right": "6px" }],
  "place.order": ["behind", { position: "relative", "z-index": "-1" }, { "z-index": "1" }],
  "state.stuck.above": [24, { "margin-top": "24px" }, { "margin-top": "0px" }],
  "state.stuck.min_height": [71, { "min-height": "71px", "align-content": "center", "box-sizing": "border-box" }, { "min-height": "70px" }],
  "state.stuck.pad_y": [10, { "padding-top": "10px", "padding-bottom": "10px" }, { "padding-bottom": "0px" }],
  "state.no_step.visible": [false, { display: "none" }, { display: "block" }],
};
const keys = Object.keys(readings);
const role: RoleDef = {
  ...roleById("progress_row")!, elements: [{ part: "frame", selector: ".sample", tick: " .mark" }],
  states: { stuck: "&.stuck", no_step: "&.no_step" }, stuckNow: undefined, // the row's mark belongs to its own selector
};

// One element in a 400px content box. State readings exist only between entry and reversion of that state.
async function exercise(options: { wrong?: string; blind?: boolean; initial?: "stuck" | "no_step" } = {}) {
  const saves: Look[] = [];
  const classes = new Set(["sample"]);
  const attrs = new Map<string, string>();
  let saved: Look = {};
  function observed() {
    const css: Css = { display: "block", width: "260px", "font-size": "18.4px", "box-sizing": "border-box" };
    const active = (key: string) => key in saved && (!key.startsWith("state.") || classes.has(key.split(".")[1]!));
    for (const key of keys) if (active(key)) Object.assign(css, readings[key]![1]);
    if (options.wrong && active(options.wrong)) Object.assign(css, readings[options.wrong]![2]);
    if (options.blind) css["font-size"] = "0px";
    return css;
  }
  const body = { appendChild() {}, parentElement: null };
  const container: Css = {
    "container-type": "inline-size", width: "440px", "box-sizing": "border-box", "padding-left": "18px",
    "padding-right": "18px", "border-left-width": "2px", "border-right-width": "2px",
  };
  const el = {
    parentElement: body, previousElementSibling: null, style: {}, children: [], childNodes: [{ nodeType: 3, textContent: "Item" }],
    getClientRects: () => observed().display !== "none" || (options.wrong === "box.visible" && "box.visible" in saved) ? [{}] : [],
    getBoundingClientRect: () => ({ width: 260, height: 30, top: 0, bottom: 30 }),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    classList: { contains: (s: string) => classes.has(s), add: (s: string) => classes.add(s), remove: (s: string) => classes.delete(s) },
    matches: (s: string) => s === LOOK_SCOPE || (s.startsWith(".sample.") && classes.has(s.slice(8))),
  };
  const document = {
    body, createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => s === ".sample" || (s === "[data-check7]" && attrs.has("data-check7")) ? [el] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? el : null,
  };
  const context = createContext({
    document, innerWidth: 640, setTimeout() {},
    getComputedStyle: (node: unknown) => {
      const css = node === body ? container : observed();
      return { ...css, getPropertyValue: (p: string) => css[p] ?? "" };
    },
  });
  Object.assign(context, { window: context });
  Object.assign(document, { defaultView: context });
  let handleDocument: (route: { request(): { url(): string }; fulfill(response: { body: string }): void }) => void;
  const page = {
    mouse: { move() {} },
    route(_match: unknown, handler: typeof handleDocument) { handleDocument = handler; },
    goto(url: string) {
      return handleDocument({ request: () => ({ url: () => url }), fulfill: ({ body }) => page.setContent(body) });
    },
    setContent(_html: string) {},
    evaluate: (source: string) => runInContext(source, context),
  } as unknown as LoadInput["page"];
  const result = await checkLoad({
    role, page, first: Object.fromEntries(keys.map(k => [k, [readings[k]![0]]])),
    async draw(look) {
      if (options.initial) classes.add(options.initial);
      attrs.clear();
      if (look) saves.push(look);
      saved = look ?? {};
      return "";
    },
  });
  return { saves, results: result.results };
}

describe("check 7 ordinary and state CSS additions", () => {
  it("covers the shape delta and keeps each restricted value in its declared state", () => {
    const additions = Object.entries(LOOK_SHAPE.values)
      .filter(([k, s]) => !(k in v1.values) && (typeof s === "string" || s.reader !== "markup")).map(([k]) => k);
    for (const [value, spec] of Object.entries(LOOK_SHAPE.states.values)) {
      if (value in v1.states.values || typeof spec === "string" || spec.reader === "markup") continue;
      if (value === "effect") continue; // On every state, and a variable only (dyn-look-p01-moves-shape).
      for (const state of LOOK_SHAPE.states.names) {
        const key = `state.${state}.${value}`;
        if (spec.only_on?.includes(state)) additions.push(key);
        else expect(checkOf(key), key).toBeUndefined();
      }
    }
    // The step names' own weights are drawn on progress_label only (dyn-look-check7), not on this row.
    expect(additions).toHaveLength(23);
    expect(additions.sort()).toEqual([...keys, "box.fit", "box.backdrop_blur", "box.shadow.step", "state.busy.spinner", "state.done.visible", "state.picked.text_weight", "state.upcoming.text_weight"].sort());
    for (const key of additions) expect(checkOf(key), `check 7 knows what ${key} draws`).toBeDefined();
    const phase = phaseKeys(role).keys;
    expect(phase).toContain(AFTER_KEY);
    for (const key of keys) {
      expect(phase.filter(k => k === key)).toEqual([key]);
      expect(checkOf(key)?.props.some(prop => !prop.startsWith("--")), key).toBe(true);
    }
  });

  it("offers legal samples for every key on every allowed role", () => {
    for (const key of keys) {
      const samples = checkOf(key)!.samples;
      expect(samples.length, key).toBeGreaterThan(0);
      for (const { id } of ROLES) {
        if (!lookKeyOffered(id, key)) continue;
        for (const value of samples) expect(validateLook({ [id]: { [key]: value } }, "theme"), `${id} ${key}`).toEqual([]);
      }
    }
  });

  it("saves conflicting values apart, including when the page starts pinned", async () => {
    for (const initial of [undefined, "stuck", "no_step"] as const) {
      const { saves, results } = await exercise({ initial });
      expect(results.get("state.no_step.visible")?.ok, results.get("state.no_step.visible")?.message).toBe(true);
      const round = (key: string) => saves.find(s => key in s)!;
      for (const save of saves) expect(validateLook({ [role.id]: save }, "theme")).toEqual([]);
      for (const key of keys) expect(saves.filter(s => key in s), key).toHaveLength(1);
      for (const key of ["box.visible", "state.no_step.visible"]) expect(round(key)).toEqual({ [key]: false });
      for (const [a, b] of [
        ["text.size", "text.scale"], ["size.width", "size.basis"], ["size.height", "size.box_sizing"],
        ["text.align", "place.content_align"], ["place.align", "place.content_align"], ["place.layout", "place.content_align"],
        ["place.bleed", "place.left"], ["place.bleed", "size.width"], ["place.bleed", "box.pad.right"],
        ["place.above", "state.stuck.above"], ["box.pad.top", "state.stuck.pad_y"], ["size.min_height", "state.stuck.min_height"],
      ] as const) {
        expect(round(a), a).toBeDefined();
        expect(round(a), `${a} and ${b}`).not.toBe(round(b));
      }
      const sides = round("box.border.sides");
      expect(sides).toMatchObject({ "box.border.width": 3, "box.border.style": "solid", "box.border.colour": "#276591" });
      expect(saves.some(s => !("box.border.sides" in s) && ["width", "style", "colour"].every(p => `box.border.${p}` in s))).toBe(true);
      expect(round("place.offset_x")).toMatchObject({
        "place.offset_x": -13, "place.offset_y": 18, "place.offset_x@phone": -13, "place.offset_y@phone": 18,
      });
    }
  });

  it("compares combined longhands, both translate axes and each element's own baseline", async () => {
    const { results } = await exercise();
    for (const key of keys) expect(results.get(key)?.ok, `${key} ${results.get(key)?.message}`).toBe(true);
    const el: Measured = { role: "answer_card", sel: ".lg-card", n: 2, pseudo: "", visible: true, selfHidden: false,
      roles: {}, after: [], sib: null, css: { "font-size": "99px" } };
    const base = new Map<string, Css>([["1", { "font-size": "16px" }], ["2", { "font-size": "21px", "--check7-media-inset": "13px" }]]);
    const ctx = { look: {}, afterRole: null, base };
    expect(checkOf("text.scale")!.want(0.8, el, ctx)).toBe("16.8px");
    const picture = { ...el, role: "answer_picture" };
    const bleed = checkOf("place.bleed")!;
    expect(bleed.want(true, picture, ctx)).toBe("-13px -13px calc(100% + 26px)");
    const edges = { "margin-left": "-13px", "margin-right": "-13px", "min-width": "calc(100% + 26px)" };
    expect(bleed.drawn!(edges, picture, true)).toBe(bleed.want(true, picture, ctx));
    expect(bleed.drawn!({ ...edges, "margin-right": "0px" }, picture, true)).not.toBe(bleed.want(true, picture, ctx));
    const align = checkOf("place.content_align")!;
    const css = { "align-items": "flex-start", "justify-content": "center", "text-align": "left" };
    expect(align.drawn!(css, el)).toBe("flex-start left");
    expect(align.drawn!(css, { ...el, sel: ".lg-btn" })).toBe("center left");
    const order = checkOf("place.order")!;
    for (const [value, want] of [["before", "-1"], ["after", "1"], ["above", "relative 1"], ["behind", "relative -1"]] as const) {
      expect(order.want(value, el, ctx)).toBe(want);
    }
  });

  it("fails a planted wrong reading for every key, an unchanged baseline and a missing expectation", async () => {
    for (const wrong of keys) {
      const { results } = await exercise({ wrong });
      expect(keys.filter(key => !results.get(key)?.ok), wrong).toEqual([wrong]);
      expect(results.get(wrong)?.message).toContain("but the place draws");
    }
    expect((await exercise({ blind: true })).results.get("text.scale")?.message).toContain("every sample equals");
    const key = "size.basis", original = EXPECT[key]!;
    try {
      Reflect.deleteProperty(EXPECT, key);
      expect((await exercise()).results.get(key)).toEqual({ ok: false, message: "check7.ts has no expectation for this key" });
    } finally { Object.assign(EXPECT, { [key]: original }); }
  });
});
