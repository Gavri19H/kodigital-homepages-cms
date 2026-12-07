import { ok } from "node:assert/strict";
import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenChoice } from "../src/public/leadgen/components/content-schema";
import { LEADGEN_ICONS } from "../src/public/leadgen/components/icons.generated";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { AnswerMedia } from "../src/public/leadgen/dynamic/l2/shared/types";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Question = {
  type: string;
  choices: Omit<LeadgenChoice, "analytics_id">[];
  props?: { dyn?: { answer_media?: AnswerMedia; only_this?: { values: string[] } } };
};
interface Inspector {
  populate(node: Question, root: MiniNode): void;
  collect(node: Question, root: MiniNode): void;
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
});
afterEach(__resetDynamicRegistryForTests);

function group() {
  const match = dynInspectorGroups().find(group => group.key === "answer_media");
  ok(match, "Missing Answer media inspector");
  return match;
}

function loadScript(globals: Record<string, unknown> = {}) {
  const register = vi.fn<(key: string, impl: Inspector) => void>();
  runInNewContext(group().script, { ...globals, window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register.mock.calls.map(([key]) => key)).toEqual(["answer_media"]);
  return register.mock.calls[0]![1];
}

function editor() {
  const root = miniDocument(group().html()).root;
  const openMediaPicker = vi.fn<(target: { input: MiniNode; onpick(): void }) => void>();
  const palette = ["🚶", "🥾"];
  const inspector = loadScript({ CHOICE_EMOJI_PALETTE: palette, openMediaPicker, Event });
  return { root, inspector, openMediaPicker, palette };
}

function field(root: MiniNode, name: string) {
  return root.querySelector(`[data-l2="media-${name}"]`)!;
}

function select(input: MiniNode, value: string) {
  input.value = value;
  input.fire("change");
}

// The test DOM exposes bubbling through fire(). Bridge the two inputs that
// dispatch a browser event when a button changes their value programmatically.
function enableDispatch(input: MiniNode) {
  Object.assign(input, { dispatchEvent(event: Event) {
    expect(event.bubbles).toBe(true);
    input.fire(event.type);
  } });
}

it("registers Answer media on the Content tab of all four choice inspectors", () => {
  expect(group()).toMatchObject({
    lane: "l2", key: "answer_media", tab: "content", title: "Answer media",
    target: { kind: "component", forTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"] },
  });
});

it("renders labelled layout controls and a reusable row with every media control", () => {
  const root = miniDocument(group().html()).root;
  const options = (el: MiniNode) => el.querySelectorAll("option").map(opt => [opt.value, opt.textContent]);
  const places = root.querySelectorAll('input[type="radio"][data-l2="media-place"]');
  expect(places.map(el => [el.value, el.parentNode!.textContent.trim()])).toEqual([
    ["left", "Left"], ["right", "Right"], ["top", "Top"], ["background", "Background"],
  ]);
  expect(options(root.querySelector('select[data-l2="media-size"]')!)).toEqual([
    ["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "Extra large"],
  ]);
  expect(root.querySelector('input[type="checkbox"][data-l2="media-bleed"]')!.parentNode!.textContent.trim())
    .toBe("Picture reaches the card edge");
  expect(field(root, "note").textContent).toBe("These cards use the emoji, icon or picture set in Answers.");

  const row = field(root, "template").content!.querySelector('[data-l2="media-row"][data-value]')!;
  expect(options(row.querySelector('select[data-l2="media-kind"]')!)).toEqual([
    ["", "None"], ["emoji", "Emoji"], ["icon", "Icon"], ["picture", "Picture"],
  ]);
  expect(row.querySelector('input[data-l2="media-emoji"]')).toBeTruthy();
  expect(field(row, "palette").querySelector("template")!.content!.querySelector('button[type="button"]')).toBeTruthy();
  const iconOptions = row.querySelectorAll('select[data-l2="media-icon"] option');
  expect(iconOptions.map(opt => opt.value)).toEqual(Object.keys(LEADGEN_ICONS).filter(name => name !== "none"));
  expect(row.querySelector('button[data-l2="media-pick"]')!.textContent).toBe("Choose picture");
  expect(row.querySelector('input[type="hidden"]')).toBeTruthy();
  expect(row.querySelector("img")!.hidden).toBe(true);
  expect(row.querySelector('input[data-l2="media-alt"]')!.parentNode!.textContent.trim()).toBe("Describe the picture");
});

it("compiles and registers populate and collect before the studio initializes its controls", () => {
  expect(() => new Script(group().script)).not.toThrow();
  expect(loadScript()).toEqual({ populate: expect.any(Function), collect: expect.any(Function) });
});

it("leaves an answer unchanged until the operator fills in its media", () => {
  const { root, inspector } = editor();
  const node: Question = { type: "ButtonAnswerGroup", choices: [{ value: "walk", label: "Walking" }] };
  inspector.populate(node, root);
  const row = field(root, "row");
  for (const kind of ["picture", "emoji"]) {
    select(field(row, "kind"), kind);
    inspector.collect(node, root);
    expect(node.props).toBeUndefined();
  }
  field(row, "emoji").value = "🚶";
  inspector.collect(node, root);
  expect(node.props?.dyn?.answer_media?.items?.walk).toEqual({ kind: "emoji", emoji: "🚶" });
  field(row, "emoji").value = "";
  inspector.collect(node, root);
  expect(node.props?.dyn).not.toHaveProperty("answer_media");
});

it.each(["ButtonAnswerGroup", "MultiChoiceCardGroup"])("saves and reopens all three kinds on %s", type => {
  const { root, inspector, openMediaPicker, palette } = editor();
  const node: Question = { type, choices: [
    { value: 0, label: "Walking" }, { value: false, label: "Hiking" }, { value: "__proto__", label: "Cycling" },
  ] };
  inspector.populate(node, root);
  inspector.collect(node, root);
  expect(node.props).toBeUndefined();
  expect(root.querySelector('[data-l2="media-place"][value="left"]')!.checked).toBe(true);
  expect(field(root, "size").value).toBe("m");
  for (const event of ["input", "change"]) root.addEventListener(event, () => inspector.collect(node, root));
  const row = (value: string) => root.querySelector(`[data-l2="media-row"][data-value="${value}"]`)!;
  const visibleFields = (el: MiniNode) => el.querySelectorAll("[data-media-fields]")
    .filter(panel => !panel.hidden).map(panel => panel.getAttribute("data-media-fields"));
  expect(visibleFields(row("0"))).toEqual([]);
  select(field(row("0"), "kind"), "emoji");
  expect(visibleFields(row("0"))).toEqual(["emoji"]);
  const buttons = field(row("0"), "palette").querySelectorAll("button");
  expect(buttons.map(button => button.textContent)).toEqual(palette);
  enableDispatch(field(row("0"), "emoji"));
  buttons[1]!.click();
  expect(node.props?.dyn?.answer_media?.items?.["0"]).toEqual({ kind: "emoji", emoji: "🥾" });

  select(field(row("false"), "kind"), "picture");
  expect(visibleFields(row("false"))).toEqual(["picture"]);
  const alt = field(row("false"), "alt");
  alt.value = "A mountain trail";
  alt.fire("input");
  field(row("false"), "pick").click();
  expect(openMediaPicker).toHaveBeenCalledTimes(1);
  const target = openMediaPicker.mock.calls[0]![0];
  expect(target.input).toBe(field(row("false"), "key"));
  enableDispatch(target.input);
  const photo = "2026/12/trail.png";
  target.input.value = photo;
  target.onpick();
  expect(node.props?.dyn?.answer_media?.items?.false?.media).toBe(photo);
  expect(field(row("false"), "preview").getAttribute("src")).toBe(mediaUrl(photo));

  select(field(row("__proto__"), "kind"), "icon");
  select(field(row("__proto__"), "icon"), "bike");
  expect(visibleFields(row("__proto__"))).toEqual(["icon"]);
  for (const radio of root.querySelectorAll('[data-l2="media-place"]')) radio.checked = radio.value === "right";
  select(field(root, "size"), "l");
  field(root, "bleed").checked = true;
  field(root, "bleed").fire("change");
  const saved: AnswerMedia = { place: "right", size: "l", bleed: true, items: {
    "0": { kind: "emoji", emoji: "🥾" }, false: { kind: "picture", media: photo, alt: alt.value },
    ["__proto__"]: { kind: "icon", icon: "bike" },
  } };
  expect(node.props?.dyn?.answer_media).toEqual(saved);
  expect(dynOptionGroups().find(g => g.key === "answer_media")!.validate(saved, node)).toEqual([]);
  inspector.populate(node, root);
  expect(field(root, "bleed").checked).toBe(true);
  expect(field(root, "size").value).toBe("l");
  expect(root.querySelector('[data-l2="media-place"][value="right"]')!.checked).toBe(true);
  expect(field(row("0"), "emoji").value).toBe("🥾");
  expect(field(row("false"), "alt").value).toBe("A mountain trail");
  expect(field(row("false"), "preview").hidden).toBe(false);
  expect(field(row("__proto__"), "icon").value).toBe("bike");
  select(field(row("false"), "kind"), "icon");
  expect(Object.keys(node.props!.dyn!.answer_media!.items!.false!).sort()).toEqual(["icon", "kind"]);
});

it("prunes removed values at collect, rebuilds renamed and added answers, and clears the last item", () => {
  const { root, inspector } = editor();
  const node: Question = { type: "MultiChoiceCardGroup", choices: [
    { value: "old", label: "Old answer" }, { value: "keep", label: "Keep" },
  ], props: { dyn: { only_this: { values: ["keep"] }, answer_media: { place: "left", size: "m", items: {
    old: { kind: "emoji", emoji: "🥾" }, keep: { kind: "icon", icon: "bike" },
  } } } } };
  inspector.populate(node, root);
  node.choices = [{ value: "keep", label: "<New label>" }, { value: "new", label: "Added" }];
  inspector.collect(node, root);
  expect(node.props!.dyn!.answer_media!.items).toEqual({ keep: { kind: "icon", icon: "bike" } });
  inspector.populate(node, root);
  const rows = root.querySelectorAll('[data-l2="media-row"]');
  expect(rows.map(row => [row.getAttribute("data-value"), field(row, "label").textContent, field(row, "kind").value]))
    .toEqual([["keep", "<New label>", "icon"], ["new", "Added", ""]]);
  select(field(rows[0]!, "kind"), "");
  inspector.collect(node, root);
  expect(node.props!.dyn).toEqual({ only_this: { values: ["keep"] } });
});

it.each(["IconCardAnswerGrid", "ImageCardAnswerGrid"])("edits layout while keeping %s media in Answers", type => {
  const { root, inspector } = editor();
  const choices = [{ value: "walk", label: "Walk", emoji: "🚶", imageMediaId: "walk.png", image_alt: "A walker" }];
  inspector.populate({ type: "ButtonAnswerGroup", choices }, root);
  expect(field(root, "rows").children).toHaveLength(1);
  const node: Question = { type, choices: structuredClone(choices) };
  inspector.populate(node, root);
  expect(field(root, "rows").hidden).toBe(true);
  expect(root.querySelectorAll('[data-l2="media-row"]')).toHaveLength(0);
  expect(field(root, "note").hidden).toBe(false);
  inspector.collect(node, root);
  expect(node.props).toBeUndefined();
  const left = root.querySelector('[data-l2="media-place"][value="left"]')!;
  field(root, "size").value = "s";
  inspector.collect(node, root);
  expect(node.props?.dyn?.answer_media).toEqual({ place: "left", size: "s" });
  expect(left.checked).toBe(true);
  field(root, "size").value = "m";
  inspector.collect(node, root);
  expect(node.props?.dyn).not.toHaveProperty("answer_media");
  left.checked = true;
  inspector.collect(node, root);
  expect(node.props?.dyn?.answer_media).toEqual({ place: "left", size: "m" });
  field(root, "size").value = "xl";
  field(root, "bleed").checked = true;
  inspector.collect(node, root);
  expect(node.props?.dyn?.answer_media).toEqual({ place: "left", size: "xl", bleed: true });
  expect(node.choices).toEqual(choices);
});
