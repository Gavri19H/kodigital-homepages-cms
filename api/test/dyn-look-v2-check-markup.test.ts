// Run check 7's page functions on synthetic drawings of the old fields. No renderer or reader supplies the answer.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { WIDTHS, checkLoad, checkOf, phaseKeys, type LoadInput, type Width } from "../scripts/dyn-look/check7";
import { LOOK_SCOPE, LOOK_SHAPE, ROLES, roleById, validateLook, type LookValues, type RoleDef } from "../src/public/leadgen/look";
import type { MapBinding, MapRow } from "../src/public/leadgen/look/map/index";
import { PLACES, type Place } from "./helpers/dyn-look-check7-pages";

const omit = vi.hoisted(() => ({ slot: false }));
// The real card-shadow row stays: the panel reads its steps while it loads. No sample here uses its role or keys.
vi.mock(import("../src/public/leadgen/look/map/index"), async original => {
  const real = await original();
  function row(role: string, key: string, binding: MapBinding, options: MapRow["options"] = {}): MapRow {
    return { role, control: role + "/" + key, entry: binding.owner === "part" ? "part-choice" : "theme-progress",
      kind: "look", look_kind: Object.keys(options).length ? "preset" : "value", binding, look: [key],
      options, owner: "S2", why: "", desktop: false };
  }
  const rows = [
    row("slot", "place.row", { owner: "part", path: "", owns: ["layout.row"], valueMap: [] },
      { pair: { "place.row": "with_next" }, single: { "place.row": "own" } }),
    row("progress_row", "place.region", { owner: "frame", path: "progress.position", valueMap: [] }),
    row("answer_picture", "place.order", { kind: "widget", owner: "part", path: "", owns: ["props.dyn.answer_media.place"], valueMap: [] },
      { top: { "place.order": "above" }, background: { "place.order": "behind" } }),
    row("progress_label", "place.variant", { owner: "frame", path: "progress.show_label",
      valueMap: [{ option: "Show", stored: true }, { option: "Hide", stored: false }] },
      { true: { "place.variant": "label" }, false: { "place.variant": "no_label" } }),
    row("answer_card", "place.variant", { owner: "part", path: "", valueMap: [
      { option: "Cards", stored: "tall_cards", path: "props.dyn.answer_style.look" },
    ] }, { tall_cards: { "place.variant": "cards" } }),
    row("answer_card", "state.picked.marker", { owner: "part", path: "props.selected_marker", valueMap: [
      { option: "Outline", stored: "outline", path: "props.dyn.answer_style.picked" },
    ] }, { mark: { "state.picked.marker": "tick" }, wash: { "state.picked.marker": "fill" },
      outline: { "state.picked.marker": "outline" } }),
    row("slot", "place.row", { owner: "part", path: "", valueMap: [] }),
    ...real.MAP_ROWS.filter(r => r.control === "part-card/style/shadow"),
  ]; return { ...real, get MAP_ROWS() { return omit.slot ? rows.slice(1) : rows; } };
});

// Only the DOM relationships used by the observations. The picked paint and badge exist only during state entry.
class Box {
  parentElement: Box | null = null;
  children: Box[] = [];
  attrs = new Map<string, string>();
  classes = new Set<string>();
  classList = { contains: (s: string) => this.classes.has(s), add: (s: string) => this.classes.add(s),
    remove: (s: string) => this.classes.delete(s) };
  style = {};
  picked: Record<string, string> = {};
  constructor(readonly selectors: string[], readonly css: Record<string, string> = {}, readonly textContent = "", readonly top = 0) {}
  add(child: Box) { child.parentElement = this; this.children.push(child); return child; }
  get nextElementSibling(): Box | null { return this.parentElement?.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getClientRects() { return this.css.display === "none" ? [] : [{}]; }
  getBoundingClientRect() { return { top: this.top, width: 80, height: 20, left: 0 }; }
  matches(s: string) {
    if (s === ".sample.lg-selected") return this.classes.has("lg-selected");
    return this.selectors.includes(s) || s.split(",").some(part => this.selectors.includes(part));
  }
  closest(s: string): Box | null { return this.matches(s) ? this : this.parentElement?.closest(s) ?? null; }
  querySelector(s: string) {
    return this.children.find(child => child.matches(s)) ?? null;
  }
}

const button = () => new Box(["[data-lg-choice]", ".lg-btn-answer"], { display: "flex", "flex-direction": "row" });
function row(pair: boolean) {
  const group = new Box([pair ? ".lg-el-row" : ".lg-stack"]);
  const slot = group.add(new Box([".lg-el"]));
  slot.add(button());
  if (pair) group.add(new Box([".lg-el"])).add(new Box(["p"]));
  return slot;
}
function progress(top: number, inside = false) {
  const root = new Box([".lg-frame"]);
  root.add(new Box([".lg-frame-header"], {}, "", 30));
  root.add(new Box([".lg-frame-back"], {}, "", 90));
  const slot = root.add(new Box([".lg-frame-slot"], {}, "", 150));
  return (inside ? slot : root).add(new Box([".lg-frame-region", ".lg-frame-progress"], {}, "", top));
}
function label(hidden: boolean) {
  return progress(60).add(new Box(["[data-lg-progress-label]"], { display: hidden ? "none" : "block" }, "Step 1"));
}
function marked() {
  const answer = new Box(["[data-lg-choice]", ".lg-card"]);
  answer.add(new Box([".lg-card-check"], {}, "✓"));
  return answer;
}
type Sample = { role: string; key: string; value: string; before: () => Box; after: () => Box; first?: string };
const pair: Sample = { role: "slot", key: "place.row", value: "with_next", before: () => row(false), after: () => row(true) };
const region: Sample = { role: "progress_row", key: "place.region", value: "in_card", before: () => progress(60),
  after: () => progress(170, true) };
const cards: Sample = { role: "answer_card", key: "place.variant", value: "cards", before: button,
  after: () => new Box(["[data-lg-choice]", ".lg-btn-answer"], { display: "flex", "flex-direction": "column",
    "min-height": "140px", "align-items": "center", "justify-content": "center" }) };
const tick: Sample = { role: "answer_card", key: "state.picked.marker", value: "tick", before: button, after: marked };

async function observe(place: Place, sample: Sample, width: Width = 390, omitted?: Place) {
  const { role: id, key, value, first } = sample;
  const role: RoleDef = { ...roleById(id)!, elements: [{ part: id.startsWith("progress") ? "frame" : "part-choice",
    selector: ".sample", tick: " .title" }], states: id === "answer_card" ? { picked: "&.lg-selected" } : {} };
  const saves: LookValues[] = [];
  let target: Box;
  const document = {
    body: { appendChild() {} }, documentElement: new Box(["html"], { "font-size": "16px" }),
    createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => (s === ".sample" && !target.matches(".lg-frame-slot,.lg-progress-track")) ||
      (s === "[data-check7]" && target.attrs.has("data-check7")) ? [target] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? target :
      s.startsWith(LOOK_SCOPE + " ") ? target.closest(s.slice(LOOK_SCOPE.length + 1)) : null,
  };
  const context = createContext({
    window: {}, document, innerWidth: width, setTimeout() {},
    getComputedStyle(box: Box) {
      const picked = target.classes.has("lg-selected");
      const css = { ...box.css, ...(picked && box.picked) };
      if (box.matches(".lg-card-check") && !picked) css.visibility = "hidden";
      return { getPropertyValue: (name: string) => css[name] ?? "" };
    },
  });
  let handleDocument: (route: { request(): { url(): string }; fulfill(response: { body: string }): void }) => void;
  const page = {
    mouse: { move() {} },
    route(_match: unknown, handler: typeof handleDocument) { handleDocument = handler; },
    goto(url: string) {
      return handleDocument({ request: () => ({ url: () => url }), fulfill: ({ body }) => page.setContent(body) });
    },
    setContent(_html: string) {},
    evaluate: (code: string) => runInContext(code, context),
  };
  const { results } = await checkLoad({
    role, page: page as unknown as LoadInput["page"], first: first ? { [key]: [first] } : undefined,
    async draw(look) {
      if (look && key in look) { expect(validateLook({ [id]: look }, "theme")).toEqual([]); saves.push(look); }
      target = look?.[key] === value && place !== omitted ? sample.after() : sample.before();
      if (target.parentElement?.matches(".lg-el-row")) target.parentElement.css["flex-direction"] = width === 390 ? "column" : "row";
      target.selectors.push(LOOK_SCOPE, ".sample");
      // A stale place can still echo the requested value in an attribute or declaration.
      if (look && key in look) {
        target.attrs.set("data-lg-look", JSON.stringify(look));
        target.css["--lg-look-" + key.replaceAll(".", "-")] = String(look[key]);
      }
      return "";
    },
  });
  expect(saves.map(s => s[key]), place + " " + key).toEqual([value]); if (checkOf(key)?.markup) expect(saves).toEqual([{ [key]: value }]); else expect(Object.keys(saves[0]!).filter(k => checkOf(k)?.markup)).toEqual([]);
  expect(validateLook({ [id]: saves[0] }, "theme")).toEqual([]);
  expect([...results.keys()].sort()).toEqual(phaseKeys(role).keys.sort());
  const result = results.get(key)!;
  expect(result.message).not.toContain("no expectation");
  return result;
}

async function everywhere(sample: Sample) {
  for (const place of PLACES) for (const width of WIDTHS) {
    const result = await observe(place, sample, width);
    expect(result.ok, place + " " + width + " " + result.message).toBe(true);
  }
}

describe("check 7 markup observations", () => {
  it("measures the next part in the shared wrapper, including stacked slots, and the return to a lone part", async () => {
    await everywhere(pair);
    await everywhere({ ...pair, before: pair.after, after: pair.before, value: "own" });
    omit.slot = true; const missing = await observe("page", pair).finally(() => { omit.slot = false; });
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain("no markup binding");
    const last = await observe("canvas", { ...pair, after: () => row(true).nextElementSibling! });
    expect(last.ok).toBe(false);
    expect(last.message).toContain("end of shared row");
  });

  it("measures frame order and containment, and the answer picture's placement", async () => {
    await everywhere(region);
    for (const [first, top] of [["top", 0], ["under_header", 60], ["above_unit", 120]] as const) {
      await everywhere({ ...region, before: region.after, first, value: first, after: () => progress(top) });
    }
    const ambiguous = await observe("page", { ...region, before: region.after, value: "above_unit", first: "above_unit", after() {
      const bar = progress(120);
      bar.parentElement!.children.splice(1, 1);
      return bar;
    } });
    expect(ambiguous.ok).toBe(false);
    expect(ambiguous.message).toContain("no separating region");
    await everywhere({ role: "answer_picture", key: "place.order", value: "above", first: "above",
      before: () => button().add(new Box([".lg-card-icon"], { position: "static", "z-index": "auto" })),
      after() {
        const answer = button();
        return answer.add(new Box([".lg-card-icon"], { order: "0", position: "relative", "z-index": "1" }));
    } });
  });

  it("selects a bound variant from the role's own options and measures its actual drawing", async () => {
    const spec = LOOK_SHAPE.values[cards.key]!;
    const variants = typeof spec === "object" ? spec.enum_per_role : undefined;
    expect(Object.keys(variants ?? {})).toEqual(["frame_background", "back_button", "answer_card", "progress_label", "brand_strip", "header_logo", "chart_drawing"]);
    for (const [id, choices] of Object.entries(variants!)) {
      // 837190d978: frame markup can be saved only on the funnel.
      const scope = ["frame_background", "back_button"].includes(id) ? "funnel" : "theme";
      const legal = checkOf(cards.key)!.samples.filter(v => !validateLook({ [id]: { [cards.key]: v } }, scope).length);
      expect(legal.sort()).toEqual([...choices].sort());
    }
    await everywhere(cards);
    await everywhere({ ...cards, role: "progress_label", before: () => label(false), after: () => label(true), value: "no_label" });
    await everywhere({ ...cards, role: "progress_label", before: () => label(false), value: "no_label",
      after: () => progress(60).add(new Box([".lg-progress-track"])) });
    await everywhere({ ...cards, role: "progress_label", before: () => label(true), after: () => label(false), value: "label" });
    const absent = await observe("page", { ...cards, after: () => new Box([]) });
    expect(absent.ok).toBe(false);
    expect(absent.message).toContain("draws nothing");
    const blind = await observe("play", { ...cards, before: cards.after });
    expect(blind.ok).toBe(false);
    expect(blind.message).toContain("every sample equals");
  });

  it("checks a visible picked badge or the selected border and fill, apart from state.picked.tick", async () => {
    expect(checkOf("state.hover.marker")).toBeUndefined();
    await everywhere(tick);
    for (const first of ["outline", "fill"]) {
      await everywhere({ ...tick, first, value: first, after() {
        const answer = button();
        answer.picked = { "border-top-width": "2px", "border-top-style": "solid", "border-top-color": "rgb(1, 2, 3)",
          "background-color": first === "outline" ? "rgb(255, 255, 255)" : "rgb(1, 2, 3)", color: "rgb(255, 255, 255)" };
        return answer;
      } });
    }
    expect((await observe("canvas", { ...tick, after() {
      const answer = marked();
      answer.children[0]!.css.visibility = "hidden";
      return answer;
    } })).ok).toBe(false);
  });
});

describe("planted", () => {
  it("keeps every offered key and reports exactly the place that missed the redraw", async () => {
    expect(PLACES).toEqual(["page", "canvas", "preview", "play"]);
    const samples = [pair, region, cards, tick];
    for (const role of ROLES.filter(r => r.elements.length)) {
      const keys = phaseKeys(role).keys;
      for (const { key } of samples) {
        const offered = key === cards.key ? ["frame_background", "back_button", "answer_card", "progress_label", "brand_strip", "chart_drawing", "header_logo"].includes(role.id)
          : key === "place.region" ? ["legal_text", "progress_row"].includes(role.id) : key === tick.key ? role.id === "answer_card" && !!role.states?.picked : role.id === (key === pair.key ? "slot" : "progress_row");
        expect(keys.includes(key), role.id + " " + key).toBe(offered);
        if (offered) expect(checkOf(key)).toBeDefined();
      }
    }
    for (const sample of samples) {
      const failures: Place[] = [];
      for (const place of PLACES) {
        const result = await observe(place, sample, 390, "play");
        if (!result.ok) {
          expect(result.message).toContain("but the place draws");
          failures.push(place);
        }
      }
      expect(failures, sample.key).toEqual(["play"]);
    }
  });
});
