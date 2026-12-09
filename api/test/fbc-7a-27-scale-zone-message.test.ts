import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const zones = [{ upto: 25, label: "Normal" }, { upto: 30, label: "Overweight" }, { upto: 40, label: "Obese" }];
const messages = [
  { zone: 2, message: "🤔 Risks for an unhealthy BMI\nYour value is {{v:bmi}}." },
  { zone: 0, message: "Great, {{v:person}}, you are in a healthy range" },
  { zone: 1, message: "Your value is {{v:bmi}}, {{v:person}}." },
];
function scaleProps(settings: Record<string, unknown> = {}) {
  return {
    kind: "scale", title: "Body Mass Index", fill: { mode: "value", seconds: 1, show: "none" },
    start: { var: "answer:bmi" }, min: { num: 15 }, max: { num: 45 },
    scale: { zones, you_label: "You", ...settings },
  };
}

it("projects sparse, out-of-order rows by zone position and preserves the full 500-character message", () => {
  const rows = [{ zone: 2, message: "x".repeat(500) }, { zone: 0, message: "  First line\nSecond line  " }];
  const props = scaleProps({ zone_messages: rows });
  expect(validateVisualProps(props)).toEqual([]);
  expect(projectVisualProps(props)).toStrictEqual(props);
  const sixZones = Array.from({ length: 6 }, (_, index) => ({ upto: index + 1, label: String(index + 1) }));
  const full = scaleProps({ zones: sixZones, zone_messages: sixZones.map(({ label }, zone) => ({ zone, message: label })) });
  expect(validateVisualProps(full)).toEqual([]);
  expect(projectVisualProps(full)).toStrictEqual(full);
});

it.each([
  { reason: "negative zone", row: { zone: -1, message: "Hello" }, field: ".zone", hint: /zone/i },
  { reason: "missing zone", row: { message: "Hello" }, field: ".zone", hint: /zone/i },
  { reason: "unlisted zone", row: { zone: zones.length, message: "Hello" }, field: ".zone", hint: /zone/i },
  { reason: "fractional zone", row: { zone: 1.5, message: "Hello" }, field: ".zone", hint: /zone/i },
  { reason: "text zone", row: { zone: "1", message: "Hello" }, field: ".zone", hint: /zone/i },
  { reason: "duplicate zone", row: { zone: 0, message: "Twice" }, field: ".zone", hint: /already|once|different/i },
  { reason: "missing message", row: { zone: 1 }, field: ".message", hint: /message|text/i },
  { reason: "empty message", row: { zone: 1, message: "" }, field: ".message", hint: /message|text/i },
  { reason: "whitespace message", row: { zone: 1, message: " \n " }, field: ".message", hint: /message|text/i },
  { reason: "numeric message", row: { zone: 1, message: 12 }, field: ".message", hint: /message|text/i },
  { reason: "overlong message", row: { zone: 1, message: "x".repeat(501) }, field: ".message", hint: /500/ },
  { reason: "unknown field", row: { zone: 1, message: "Hello", extra: true }, field: ".extra", hint: /extra/i },
  { reason: "missing row", row: null, field: "", hint: /zone.*message/i },
])("names the second row and the problem for a $reason", ({ row, field, hint }) => {
  const props = scaleProps({ zone_messages: [{ zone: 0, message: "First" }, row] });
  const issues = validateVisualProps(props);
  expect(issues).toHaveLength(1);
  expect(issues[0]?.path).toBe(`props.scale.zone_messages[1]${field}`);
  expect(issues[0]?.message).toMatch(/row 2\b/i);
  expect(issues[0]?.message).toMatch(hint);
  expect(projectVisualProps(props)).toStrictEqual(scaleProps());
});

it("requires a table and accepts an explicitly empty one", () => {
  expect(validateVisualProps(scaleProps({ zone_messages: {} }))).toEqual([
    expect.objectContaining({ path: "props.scale.zone_messages", message: expect.stringMatching(/list|table|rows/i) }),
  ]);
  const empty = scaleProps({ zone_messages: [] });
  expect(validateVisualProps(empty)).toEqual([]);
  expect(projectVisualProps(empty)).toStrictEqual(empty);
});

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

let fresh: typeof LG_DYN_PACKS;
beforeAll(async () => { fresh = (await buildDynamicRuntime()).packs; });

function draw(props: ReturnType<typeof scaleProps>, bmi?: unknown, packs = fresh) {
  const doc = miniDocument(`<html lang="en"><body><section data-lg-section-id="result">
    <div data-lg-dyn="Visual" data-lg-dyn-id="scale">${visualDef.renderServer!({ props })}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  doc.documentElement.style["--lg-dyn-visuals-labels"] = "#263345";
  doc.documentElement.style["--lg-dyn-visuals-track"] = "#ced8e1";
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const values: Record<string, unknown> = { "answer:bmi": bmi, "answer:person": "<Sam>" };
  const spans = { bmi: { var: "answer:bmi", format: "as_is" }, person: { var: "answer:person" } };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const context = createContext({
    document: doc, window: { __LG_DYN__: { register, vars: (key: string) => values[key], emit() {} } },
    getComputedStyle: computed, matchMedia: () => ({ matches: true }), performance: { now: () => 0 },
    setTimeout: () => 1, clearTimeout() {},
  });
  for (const pack of visualDef.packs) runInContext(packs[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "scale", ...visualDef.project({ props }), dyn: { vars: { spans } } }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  return {
    host, root,
    message: () => host.querySelector("[data-lg-dyn-scale-zone-message]"),
    answer(key: string, value: unknown) { values[`answer:${key}`] = value; hooks.answer(key, value); },
    appearance: () => ({ html: host.innerHTML, styles: host.all().map(el => [Reflect.get(el, "dir"), { ...el.style }]) }),
  };
}

it("keeps the base projection, markup and styles when no messages are stored", () => {
  const props = scaleProps();
  expect(validateVisualProps(props)).toEqual([]);
  expect(projectVisualProps(props)).toStrictEqual(props);
  const base = draw(props, undefined, LG_DYN_PACKS);
  const current = draw(props);
  for (const bmi of [undefined, 25, 35]) {
    base.answer("bmi", bmi);
    current.answer("bmi", bmi);
    expect(current.appearance()).toEqual(base.appearance());
    expect(current.host.querySelector("[aria-live]")).toBeNull();
  }
});

it("matches the same zone as the marker across boundaries and refills a stable polite region on answer changes", () => {
  const renamed = zones.map((zone, index) => ({ ...zone, label: `Range ${index + 1}` }));
  const page = draw(scaleProps({ zones: renamed, zone_messages: messages }), 25);
  const live = page.message()?.closest('[aria-live="polite"]');
  expect(live).toBeTruthy();
  expect(live!.closest('[role="img"]')).toBeNull();
  expect(page.host.all().indexOf(page.root)).toBeLessThan(page.host.all().indexOf(live!));
  for (const [value, zone, text] of [
    [25, 0, "Great, <Sam>, you are in a healthy range"],
    [25.1, 1, "Your value is 25.1, <Sam>."],
    [30, 1, "Your value is 30, <Sam>."],
    [34, 2, "🤔 Risks for an unhealthy BMI\nYour value is 34."],
  ] as const) {
    page.answer("bmi", value);
    const box = page.message()!;
    expect(box.closest('[aria-live="polite"]')).toBe(live);
    expect(box.textContent).toBe(text);
    expect(box.querySelector("strong")?.textContent).toBe(zone === 2 ? "🤔 Risks for an unhealthy BMI" : undefined);
    expect(page.host.querySelectorAll("[data-lg-dyn-scale-zone]")[zone]!.style.fontWeight).toBe("700");
    expect(box.querySelector("sam")).toBeNull();
    expect(box.style.borderTop).toBe("1px solid #ced8e1");
    expect(box.style.color).toBe("#263345");
    expect(box.style.whiteSpace).toMatch(/^pre-(line|wrap)$/);
    expect(box.style.wordBreak).toBe("keep-all");
    expect(box.style.overflowWrap).toBe("normal");
    expect(box.style.hyphens).toBe("none");
  }
  page.answer("bmi", 25);
  page.answer("person", "Lee");
  expect(page.message()!.textContent).toBe("Great, Lee, you are in a healthy range");
  const sameText = page.message()!.firstChild;
  page.answer("bmi", 24);
  expect(page.message()!.firstChild).toBe(sameText);
});

it("removes the divider and message for a missing answer, unassigned zone, or value beyond the last zone", () => {
  const page = draw(scaleProps({ zone_messages: [messages[1]] }));
  expect(page.message()).toBeNull();
  for (const value of [0, "0", 23]) {
    page.answer("bmi", value);
    expect(page.message()?.textContent).toBe("Great, <Sam>, you are in a healthy range");
  }
  for (const value of [28, 45, "", "  ", null, undefined]) {
    page.answer("bmi", 25);
    page.answer("bmi", value);
    expect(page.message()).toBeNull();
    expect(page.host.all().some(el => el.style.borderTop)).toBe(false);
  }
});

it("draws no empty box when the message resolves to blank, and treats operator and visitor markup as text", () => {
  const page = draw(scaleProps({ zone_messages: [{ zone: 1, message: "{{v:person}}" }, { zone: 0, message: "<b>Great</b>" }] }), 25);
  expect(page.message()?.textContent).toBe("<b>Great</b>");
  expect(page.message()!.children).toHaveLength(0);
  page.answer("person", " ");
  page.answer("bmi", 28);
  expect(page.message()).toBeNull();
  page.answer("person", "<i>Lee</i>\nMore words");
  expect(page.message()?.textContent).toBe("<i>Lee</i>\nMore words");
  expect(page.message()!.children).toHaveLength(0);
});
