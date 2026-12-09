import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Settings = Record<string, unknown>;
const zones = [{ upto: 25, label: "Normal" }, { upto: 30, label: "Overweight" }, { upto: 40, label: "Obese" }];
function scaleProps(settings: Settings = {}) {
  return {
    kind: "scale", start: { var: "answer:bmi" }, min: { num: 15 }, max: { num: 45 },
    fill: { mode: "value", seconds: 1, show: "none" }, scale: { zones, you_label: "You", ...settings },
  };
}

it.each([
  { key: "show_title_page", valid: [true, false], invalid: ["true", 1, null], message: "Show the title on the page must be on or off." },
  { key: "numbers_under_zone", valid: [true, false], invalid: ["false", 0, null], message: "Numbers under the zone edges must be on or off." },
  { key: "your_zone_label", valid: ["bold", "same_as_others"], invalid: ["normal", false, null], message: "Choose a supported visitor's zone label style." },
])("validates and projects the stored $key choices independently", ({ key, valid, invalid, message }) => {
  for (const value of valid) {
    const props = scaleProps({ [key]: value });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toStrictEqual(props);
  }
  for (const value of invalid) {
    const props = scaleProps({ [key]: value });
    expect(validateVisualProps(props)).toEqual([{ path: `props.scale.${key}`, code: "invalid_visual_field", message }]);
    expect(projectVisualProps(props)).toStrictEqual(scaleProps());
  }
});

interface Hooks {
  renderComponent(component: Settings, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

let fresh: typeof LG_DYN_PACKS;
beforeAll(async () => { fresh = (await buildDynamicRuntime()).packs; });

function draw(props: Settings, packs = fresh) {
  const doc = miniDocument(`<html lang="en"><body><section data-lg-section-id="result">
    <div data-lg-dyn="Visual" data-lg-dyn-id="scale">${visualDef.renderServer!({ props })}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const values: Settings = { "answer:person": "<Sam>", "answer:bmi": 28.4 };
  const spans = { person: { var: "answer:person" }, missing: { var: "answer:missing" } };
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
  const part = (name: string) => root.querySelector(`[data-lg-dyn-scale-${name}]`);
  return {
    root, part,
    answer(key: string, value: unknown) { values[`answer:${key}`] = value; hooks.answer(key, value); },
    appearance: () => ({ html: host.innerHTML, elements: host.all().map(el => [Reflect.get(el, "dir"), { ...el.style }]) }),
  };
}

it("keeps the base projection and complete drawing when the settings are absent", () => {
  const props = { ...scaleProps(), title: "BMI for {{v:person}}" };
  expect(validateVisualProps(props)).toEqual([]);
  expect(projectVisualProps(props)).toStrictEqual(props);
  const base = draw(props, LG_DYN_PACKS);
  const absent = draw(props);
  const explicit = draw({ ...props, scale: { ...props.scale, show_title_page: false, numbers_under_zone: true, your_zone_label: "bold" } });
  for (const page of [absent, explicit]) {
    expect(page.appearance()).toEqual(base.appearance());
    expect(page.root.getAttribute("aria-label")).toBe("BMI for <Sam>");
    expect(page.part("top-row")).toBeNull();
  }
});

it.each(["", "Normal - 25.1"])("places the accessible title first with reference %j and refills it on answer changes", reference_mark => {
  const page = draw({ ...scaleProps({ show_title_page: true, reference_mark }), title: "BMI for {{v:person}}" });
  for (const person of ["<Sam>", "Lee"]) {
    const row = page.part("top-row");
    const title = page.part("title");
    expect(title?.textContent).toBe(`BMI for ${person}`);
    expect(title!.textContent).toBe(page.root.getAttribute("aria-label"));
    expect(title!.children).toHaveLength(0);
    expect(page.part("chart")!.children[0]).toBe(row);
    expect(row!.children[0]).toBe(title);
    if (reference_mark) {
      expect(row!.children[1]).toBe(page.part("reference-mark"));
      expect(row!.children[1]!.textContent).toBe(reference_mark);
    } else {
      expect(row!.children).toHaveLength(1);
    }
    page.answer("person", "Lee");
  }
});

it("omits an empty title and creates a row only for a populated reference", () => {
  for (const title of [undefined, "", "  ", "{{v:missing}}"]) {
    const props = title === undefined ? {} : { title };
    const page = draw({ ...scaleProps({ show_title_page: true }), ...props });
    expect(page.part("top-row")).toBeNull();
    expect(page.root.getAttribute("aria-label")).toBe("scale");
    const withReference = draw({ ...scaleProps({ show_title_page: true, reference_mark: "Normal" }), ...props });
    const row = withReference.part("top-row")!;
    expect(row.children).toEqual([withReference.part("reference-mark")]);
    expect(row.style.justifyContent).toBe("flex-end");
  }
});

it("removes the tick row and its space while keeping the grid, marker and zone labels", () => {
  const page = draw({ ...scaleProps({ numbers_under_zone: false }), grid_lines_behind: "dashed" });
  expect(page.part("ticks")).toBeNull();
  expect(page.part("chart")!.children).toEqual([page.part("pill"), page.part("track-frame"), page.part("labels")]);
  expect(page.part("grid")!.children).toHaveLength(zones.length + 1);
  expect(page.part("pill")!.textContent).toBe("You 28.4");
  expect(page.part("labels")!.children.map(el => el.textContent)).toEqual(zones.map(zone => zone.label));
});

it("draws the original minimum, every zone edge and the separate maximum when numbers are enabled or absent", () => {
  for (const settings of [{ numbers_under_zone: true }, {}]) {
    const ticks = draw(scaleProps(settings)).part("ticks")!;
    expect(ticks.children.map(el => el.textContent)).toEqual(["15", "25", "30", "40", "45"]);
    expect(ticks.style.height).toBe("1.4em");
  }
});

it.each(["same_as_others", "bold", undefined])("applies %s label emphasis as the visitor moves between zones", your_zone_label => {
  const page = draw(scaleProps(your_zone_label === undefined ? {} : { your_zone_label }));
  for (const [value, active] of [[28.4, 1], [25, 0], [36, 2], [undefined, -1]] as const) {
    page.answer("bmi", value);
    const labels = page.part("labels")!.children;
    expect(labels.map(el => el.textContent)).toEqual(zones.map(zone => zone.label));
    expect(labels.map(el => [el.style.fontWeight, el.style.opacity])).toEqual(zones.map((_, index) =>
      index === active && your_zone_label !== "same_as_others" ? ["700", "1"] : ["400", "0.55"]));
  }
});
