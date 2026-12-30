import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ratingInspector } from "../src/admin/leadgen/dynamic/l6/rating-inspector";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { RATING_DEFAULTS, RATING_STARS } from "../src/public/leadgen/dynamic/l6/rating";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Part = { type: string; question_id: string; props?: Record<string, unknown> };
interface Inspector {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}
interface ClassicGroup {
  populate(node: Part, root: MiniNode): void;
  collect(node: Part, root: MiniNode): void;
}
const scale = "part-scale";
const rating = "part-rating";
// Neither stored type occurs in the W0 live copy. Use their real library defaults.
const scalePart = () => ({ type: "Visual", question_id: "bmi", props: defaultVisualProps("scale") });
const ratingPart = () => ({ type: "Rating", question_id: "review", props: { ...RATING_DEFAULTS } });
const entries = [
  { entry: scale, node: scalePart, count: 46, toggle: "number-counts-up-with-the-marker" },
  { entry: rating, node: ratingPart, count: 33, toggle: "score-counts-up" },
];

function drawn(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => c.items ? drawn(c.items) : c.t === "note" ? [] : [c.id]);
}
function claims(bindings: Readonly<Record<string, Binding>>, entry: string): string[] {
  return Object.entries(bindings).filter(([id]) => id.startsWith(entry + "/")).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers.filter(other => other !== id)] : [id]);
}
function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }

let html: string;
let scripts: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  // Mount just the real Rating group with the Studio's registration and collection scripts.
  const groups = vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([ratingInspector]);
  try {
    const panels = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [scale, rating] });
    html = `<main id="lg-studio-inspector"><aside>${studioDynInspectorPanels().content}</aside>${panels}</main>`;
    scripts = new Script(studioDynClient()!.script + "\n" + inspectorClientScript());
  } finally {
    groups.mockRestore();
  }
});

function open(node: Part) {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector; __LG_STUDIO_DYN__: { _groups: { l6_rating: ClassicGroup } } };
  scripts.runInNewContext({ document, window, Event });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} } });
  client.select(node);
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext({ document, window });
  return {
    client,
    field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!,
    classic: window.__LG_STUDIO_DYN__._groups.l6_rating,
    classicRoot: document.querySelector("aside [data-dyn-group]")!,
  };
}

describe.each(entries)("$entry catalogue bindings", ({ entry, node: makeNode, count, toggle }) => {
  it("claims each drawing exactly once or gives its prerequisite in the owning spec", () => {
    const ids = drawn(CATALOGUE.find(item => item.id === entry)!.controls);
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect(ids).toHaveLength(count);
    expect([...claims(spec.bindings, entry), ...pending].sort()).toEqual(ids.sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    for (const [id, binding] of Object.entries(std(entry))) {
      if (id === scale + "/style/more-placement/pull-up-over-the-part-above") {
        expect(spec.bindings[id], id).toMatchObject({ kind: "scalar", forTypes: ["Visual"], path: "props.dyn.pull_up" });
        const node = makeNode();
        valid({ ...node, props: { ...node.props, dyn: { pull_up: { step: "sm" } } } });
      } else if (binding.kind === "scalar" && binding.forTypes && !binding.forTypes.includes(makeNode().type)) {
        expect(pending, id).toContain(id);
      } else expect(spec.bindings[id], id).toEqual(binding);
    }
    for (const [id, b] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/") || b.kind !== "scalar" || b.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(item => item.id === b.key);
      expect(key?.path, id).toBe(b.path);
      expect([b.owner, "part-type:" + makeNode().type], id).toContain(key?.record);
    }
  });

  it("selects a validated live node and preserves its exact JSON during populate and collect", () => {
    const node = makeNode();
    valid(node);
    expect(entryForNode(node)).toBe(entry);
    const before = JSON.stringify(node);
    const { client, field } = open(node);
    for (const id of drawn(CATALOGUE.find(item => item.id === entry)!.controls)) {
      expect(field(id)?.hidden, id).toBe([scale + "/style/segment-count", scale + "/style/segment-gap", scale + "/style/segment-corners"].includes(id)); // part-scale.ts:35: shown only when track is Blocks
    }
    expect(JSON.stringify(node)).toBe(before);
    expect(client.changes()).toEqual([]);
    const result = client.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(before);
    expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected))
      .toEqual({ changed: false, paths: [], record: node });
  });

  it("enables count-up by presence, preserves authored timing, and clears only that option", () => {
    const id = entry + "/animation/" + toggle;
    expect(spec.bindings[id]).toMatchObject({ key: "K7a-19", forTypes: [makeNode().type], presence: { on: {} } });
    function pick(node: Part, on: boolean) {
      const state = load(node, { live: true });
      touch(state, id);
      const result = collect(state, spec.bindings, control => control === id ? on : unexpected(control), unexpected);
      valid(result.record);
      return result;
    }
    const node = makeNode();
    const path = "props.dyn.count_up";
    expect(pick(node, true)).toEqual({ changed: true, paths: [path],
      record: { ...node, props: { ...node.props, dyn: { count_up: {} } } } });
    const configured = { ...node, props: { ...node.props, dyn: { count_up: { seconds: 2, from: 7 } } } };
    expect(pick(configured, true)).toEqual({ changed: false, paths: [], record: configured });
    expect(pick(configured, false)).toEqual({ changed: true, paths: [path],
      record: { ...node, props: { ...node.props, dyn: {} } } });
  });
});

it("keeps an unmatched Scale curve, stores a slower finish, and clears the curve for steady fill", () => {
  const node = scalePart();
  node.props.fill.curve = "stops_starts_like_real";
  node.props.fill.pause_for_popup = true;
  valid(node);
  const before = JSON.stringify(node);
  const { client, field } = open(node);
  const control = field(scale + "/animation/speed");
  expect(control.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(client.collect(node).record)).toBe(before);
  const slowerFinish = control.querySelectorAll("[data-insp-option]")
    .find(option => option.getAttribute("data-insp-option") === "Slows at the end");
  slowerFinish!.click();
  const slower = client.collect(node);
  expect(slower).toEqual({ changed: true, record: { ...node, props: { ...node.props,
    fill: { ...node.props.fill, curve: "slows_end" } } } });
  valid(slower.record);
  control.querySelector('[data-insp-option="Steady"]')!.click();
  const result = client.collect(node);
  expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props,
    fill: { ...defaultVisualProps("scale").fill, pause_for_popup: true } } } });
  expect(client.changes().map(x => x.path)).toEqual(["props.fill.curve"]);
  valid(result.record);
  expect(JSON.stringify(node)).toBe(before);
});

it.each([["value", "start"], ["lowest", "min"], ["highest", "max"]])(
  "edits the Scale %s through its ValueRef picker", (slug, path) => {
    const node = scalePart();
    const { client, field } = open(node);
    const input = field(scale + "/content/" + slug).querySelector('input[type="number"]')!;
    input.value = "28.4";
    input.fire("input");
    const result = client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, [path]: { num: 28.4 } } } });
    expect(client.changes().map(x => x.path)).toEqual(["props." + path]);
    valid(result.record);
  },
);

it("opens a valid Scale without a scale object and edits only its duration", () => {
  const node = { type: "Visual", question_id: "sparse-scale", props: { kind: "scale", fill: defaultVisualProps("scale").fill } };
  valid(node);
  const { client, field } = open(node);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  const takes = field(scale + "/animation/takes").querySelector("input")!;
  for (const seconds of [0.2, 1.2, 60]) {
    takes.value = String(seconds);
    takes.fire("input");
    const result = client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, fill: { ...node.props.fill, seconds } } } });
    expect(client.changes().map(change => change.path)).toEqual(["props.fill.seconds"]);
    valid(result.record);
  }
});

it.each([{ stored: "4.5" }, { stored: null }])("keeps out-of-type Rating stars $stored until replaced", ({ stored }) => {
  const node = { ...ratingPart(), props: { stars: stored } };
  const before = JSON.stringify(node);
  const { client, field } = open(node);
  const stars = field(rating + "/content/stars").querySelector("select")!;
  const kept = stars.querySelector("option[disabled]")!;
  expect(kept.textContent).toBe("Custom (kept)");
  expect(stars.value).toBe(kept.value);
  expect(JSON.stringify(client.collect(node).record)).toBe(before);
  const toggle = field(rating + "/animation/score-counts-up").querySelector("input")!;
  toggle.checked = true;
  toggle.fire("change");
  expect(client.collect(node).record.props?.stars).toBe(stored);
  stars.value = "4.5";
  stars.fire("change");
  const result = client.collect(node);
  expect(result.record.props?.stars).toBe(4.5);
  valid(result.record);
});

it("offers every numeric Rating step, edits just stars and removes the field on its default", () => {
  const node = { ...ratingPart(), props: { colour: "accent", show: "avatar", avatar: { letter: "DJ" }, stars: 4 } };
  valid(node);
  const { client, field } = open(node);
  const stars = field(rating + "/content/stars").querySelector("select")!;
  expect(stars.querySelectorAll("option").map(o => o.value)).toEqual(RATING_STARS.map(String));
  expect(stars.value).toBe("4");
  stars.value = "2.5";
  stars.fire("change");
  const changed = client.collect(node);
  expect(changed).toEqual({ changed: true, record: { ...node, props: { ...node.props, stars: 2.5 } } });
  expect(client.changes().map(x => x.path)).toEqual(["props.stars"]);
  valid(changed.record);
  stars.value = "5";
  stars.fire("change");
  const cleared = client.collect(node);
  const { stars: _stars, ...other } = node.props;
  expect(cleared).toEqual({ changed: true, record: { ...node, props: other } });
  valid(cleared.record);
});

it("edits the Rating Value with the existing variable picker and restores the original avatar on undo", () => {
  const node = { ...ratingPart(), props: { show: "avatar", avatar: { letter: "DJ" } } };
  valid(node);
  const before = JSON.stringify(node);
  const { client, field } = open(node);
  const value = field(rating + "/content/value");
  const picked = value.querySelector("[data-dyn-pick-only]")!;
  expect(picked.closest("[hidden]")).toBeNull();
  expect(value.querySelector("#lg-l6-rating-stars")?.closest("[hidden]")).toBeTruthy();
  expect(value.querySelector("#lg-l6-rating-letter")?.closest("[hidden]")).toBeTruthy();
  picked.value = "{{v:s2}}";
  picked.setAttribute("data-dyn-spans", JSON.stringify({ s2: { var: "answer:first_name" } }));
  picked.fire("input");
  const edited = client.collect(node);
  expect(edited).toEqual({ changed: true, record: { ...node, props: { show: "avatar", avatar: { var: "answer:first_name" } } } });
  expect(client.changes().map(x => x.path)).toEqual(["props.avatar"]);
  valid(edited.record);
  Object.assign(picked, { dispatchEvent: (event: Event) => picked.fire(event.type) });
  value.querySelector("[data-l6-rating-clear]")!.click();
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  expect(JSON.stringify(node)).toBe(before);
});

it.each(["stars", "stars_avatar", "avatar"])("clears a picked avatar variable only when %s permits an empty avatar", show => {
  const node = { ...ratingPart(), props: { avatar: { var: "answer:first_name" }, show } };
  valid(node);
  const { client, field } = open(node);
  const value = field(rating + "/content/value");
  const clear = value.querySelector("[data-l6-rating-clear]")!;
  const picked = value.querySelector("[data-dyn-pick-only]")!;
  Object.assign(picked, { dispatchEvent: (event: Event) => picked.fire(event.type) });
  if (show === "stars") {
    expect(clear.hidden || clear.disabled).toBe(false);
    clear.click();
    const result = client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { show } } });
    valid(result.record);
  } else {
    expect(clear.hidden || clear.disabled).toBe(true);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  }
});

it.each(["laurel", "big_score", "store_badges"])("preserves a stored %s Rating and picture across classic saves", show => {
  const avatar = { picture: "2026/12/07/avatar.webp" };
  const node = { ...ratingPart(), props: { show, avatar, colour: "legacy-role", stars: 4.5 } };
  const before = JSON.stringify(node);
  const { classic, classicRoot } = open(node);
  classic.populate(node, classicRoot);
  classic.collect(node, classicRoot);
  expect(JSON.stringify(node)).toBe(before);
  for (const name of ["show", "colour"]) {
    const select = classicRoot.querySelector("#lg-l6-rating-" + name)!;
    const kept = select.querySelector("option[disabled]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(select.value).toBe(kept.value);
  }
  classicRoot.querySelector("#lg-l6-rating-stars")!.value = "3.5";
  classic.collect(node, classicRoot);
  expect(node.props).toEqual({ show, avatar, colour: "legacy-role", stars: 3.5 });
  classicRoot.querySelector("#lg-l6-rating-colour")!.value = "accent";
  classic.collect(node, classicRoot);
  expect(node.props).toEqual({ show, avatar, colour: "accent", stars: 3.5 });
  expect(node.props.avatar).toBe(avatar);
});

it("leaves all implicit Rating settings absent in classic Studio", () => {
  const node: Part = { type: "Rating", question_id: "sparse" };
  valid(node);
  const before = JSON.stringify(node);
  const { classic, classicRoot } = open(node);
  classic.populate(node, classicRoot);
  classic.collect(node, classicRoot);
  expect(JSON.stringify(node)).toBe(before);
});

it("restores the exact stored JSON after clearing and retyping a classic avatar", () => {
  const node = { ...ratingPart(), props: { avatar: { letter: "DJ" }, stars: 4, show: "stars_avatar" } };
  valid(node);
  const before = JSON.stringify(node);
  const { classic, classicRoot } = open(node);
  classic.populate(node, classicRoot);
  const letter = classicRoot.querySelector("#lg-l6-rating-letter")!;
  letter.value = "";
  classic.collect(node, classicRoot);
  classic.populate(node, classicRoot);
  letter.value = "DJ";
  classic.collect(node, classicRoot);
  expect(JSON.stringify(node)).toBe(before);
});
