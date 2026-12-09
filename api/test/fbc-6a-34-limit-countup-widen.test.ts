import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { STUDIO_LIBRARY_GROUPS } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import {
  parseSectionComponents, projectSectionComponents, toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent,
} from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L2_CHOICE_TYPES } from "../src/public/leadgen/dynamic/l2/shared/types";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const stagger = { reveal: "one_by_one", gap_s: 0.3 };
const text = { type: "TextBlock", question_id: "progress", props: { text: "Progress 75" } };
const visual = {
  type: "Visual", question_id: "bars", props: {
    ...defaultVisualProps("bars"),
    bars: { direction: "across", shares: false, items: [{ label: "Day 75", value: { num: 75 } }] },
  },
};
const rating = { type: "Rating", question_id: "rating", props: { stars: 4, show: "stars_avatar", avatar: { letter: "4" } } };

function choice(type: typeof L2_CHOICE_TYPES[number]): LeadgenComponentNode {
  return {
    type, question_id: "route", internal_field: "route", props: { label: "Choose a route" },
    choices: ["Forest", "Coast"].map(label => ({
      label, value: label.toLowerCase(), analytics_id: label.toLowerCase(),
      ...(type === "IconCardAnswerGrid" ? { icon: "shield" } : {}),
      ...(type === "ImageCardAnswerGrid" ? { imageMediaId: `2026/12/${label}.png`, image_alt: label } : {}),
    })),
  };
}

function withDyn(node: DynamicComponentNode, dyn: Record<string, unknown>) {
  return { ...node, props: { ...node.props, dyn } };
}

function validate(node: DynamicComponentNode) {
  return validateSectionContent({ components: [node] });
}

function stored(node: DynamicComponentNode) {
  return parseSectionComponents(JSON.stringify({ components: [node] }));
}

function config(node: DynamicComponentNode) {
  return { sections: [{ components: projectSectionComponents(stored(node)) }] } as LeadgenPublicConfig;
}

let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  packs = (await buildDynamicRuntime()).packs;
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});
afterEach(() => { vi.useRealTimers(); });

describe.each(L2_CHOICE_TYPES)("%s answer reveal", type => {
  const part = choice(type);

  it("saves the reveal with an optional gap and requests its pack", () => {
    for (const gap_s of [undefined, 0.1, 0.3, 0.4, 5]) {
      const limit = { reveal: "one_by_one", ...(gap_s === undefined ? {} : { gap_s }) };
      const node = withDyn(part, { limit });
      expect(validate(node).errors).toEqual([]);
      expect(toPublicComponent(node).dyn?.limit).toStrictEqual(gap_s === 0.4 ? { reveal: "one_by_one" } : limit);
      expect(packsFor(config(node)).first).toContain("l3-layout");
    }
  });

  it("rejects container settings at their fields and projects only the usable reveal", () => {
    const containerFields = { max: 2, min: 1, ranked: true, colour_by_position: true, tap_order: "answer:route", tap_rows: {} };
    for (const [key, value] of Object.entries(containerFields)) {
      for (const allowed of [{}, stagger]) {
        const node = withDyn(part, { limit: { ...allowed, [key]: value } });
        expect(validate(node).errors).toEqual([expect.objectContaining({
          path: `components[0].props.dyn.limit.${key}`,
          message: "On answers, only how they come in and the gap can be set.",
        })]);
        expect(toPublicComponent(node).dyn).toStrictEqual(allowed === stagger ? { limit: stagger } : toPublicComponent(part).dyn);
      }
    }
  });

  it("keeps the reveal prerequisite and gap range", () => {
    for (const [field, limit] of [
      ["gap_s", { ...stagger, gap_s: 0.09 }], ["gap_s", { ...stagger, gap_s: 5.01 }],
      ["gap_s", { gap_s: 0.3 }], ["reveal", { reveal: "all" }],
    ] as const) {
      const path = `components[0].props.dyn.limit.${field}`;
      const stack = withDyn({ type: "Stack", question_id: "stack" }, { limit });
      const issue = validate(stack).errors.find(error => error.path === path);
      expect(issue).toBeDefined();
      expect(validate(withDyn(part, { limit })).errors).toContainEqual(issue);
    }
    for (const limit of [{}, { reveal: undefined, gap_s: undefined }]) {
      expect(validate(withDyn(part, { limit })).ok).toBe(false);
    }
  });
});

it("saves the Contact library tile's existing Stack reveal", () => {
  const tile = STUDIO_LIBRARY_GROUPS.flatMap(group => group.tiles).find(entry => entry.label === "Contact")!;
  expect(tile).toMatchObject({ defaultType: "Stack", childTypes: ["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"] });
  const children = tile.childTypes!.map(type => ({
    type, question_id: type.toLowerCase(), ...(type === "NameFieldsGroup" ? {} : { internal_field: type.toLowerCase() }),
  }));
  for (const limit of [{ reveal: "one_by_one" }, stagger]) {
    const node = withDyn({ type: tile.defaultType, question_id: "contact", children }, { limit });
    expect(validate(node).errors).toEqual([]);
    expect(toPublicComponent(node).dyn).toStrictEqual({ limit });
  }
});

it.each([visual, rating])("saves $type count-up through the same projection as text", part => {
  for (const count_up of [{}, { from: -2, seconds: 0.75 }, { from: 0, seconds: 1.5, in_turn: true }]) {
    const node = withDyn(part, { count_up });
    expect(validate(node).errors).toEqual([]);
    const expected = toPublicComponent(withDyn(text, { count_up })).dyn;
    expect(expected?.count_up).toMatchObject({ on: true });
    expect(toPublicComponent(node).dyn).toStrictEqual(expected);
    expect(packsFor(config(node)).first).toContain("l3");
  }
});

const stack = { type: "Stack", question_id: "items", props: {}, children: [text, { ...text, question_id: "goal" }] };
it.each([...L2_CHOICE_TYPES.map(choice), stack, visual, rating, text])("keeps the unconfigured $type output", part => {
  const empty = withDyn(part, {});
  expect(validate(part).errors).toEqual([]);
  expect(validate(empty)).toEqual(validate(part));
  expect(JSON.stringify(toPublicComponent(empty))).toBe(JSON.stringify(toPublicComponent(part)));
  expect(renderSectionComponents(stored(empty), getFunnelDesign())).toBe(renderSectionComponents(stored(part), getFunnelDesign()));
  expect(usesDynamic(config(empty))).toBe(usesDynamic(config(part)));
  const packs = packsFor(config(part));
  expect(packsFor(config(empty))).toEqual(packs);
  expect(packs.first).not.toContain("l3");
  expect(packs.first).not.toContain("l3-layout");
});

// Supply the browser's SHOW_TEXT walk over the mini DOM's actual text nodes.
function* textNodes(root: MiniNode): Generator<{ data: string }> {
  for (const child of root.childNodes) {
    if (child.nodeType === 3) {
      yield { get data() { return child.text; }, set data(value) { child.text = value; } };
    } else {
      yield* textNodes(child);
    }
  }
}

interface PackHooks {
  renderComponent?(component: PublicSectionComponent, el: MiniNode): boolean;
  decorateComponent?(component: PublicSectionComponent, el: MiniNode): void;
  screenEnter?(index: number, section: object, root: MiniNode): void;
}

function mount(node: DynamicComponentNode, pack: "l3" | "l3-layout") {
  const nodes = stored(node);
  const component = toPublicComponent(nodes[0]!);
  const html = renderSectionComponents(nodes, getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const screen = doc.querySelector("section")!;
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  const host = component.dyn_id ? screen.querySelector(`[data-lg-dyn-id="${component.dyn_id}"]`)!
    : screen.querySelector(`[data-question-id="${component.question_id}"]`)!;
  const dataset: Record<string, string> = {};
  Object.assign(host, { dataset });
  const hooks: PackHooks[] = [];
  const frames: ((time: number) => void)[] = [];
  const observe = vi.fn();
  const context = createContext({
    window: { __LG_DYN__: { register: (_lane: string, hook: PackHooks) => hooks.push(hook), vars: () => undefined } },
    document: { ...doc, createTreeWalker(root: MiniNode) {
      const nodes = textNodes(root);
      return { nextNode: () => nodes.next().value ?? null };
    } },
    NodeFilter: { SHOW_TEXT: 4 }, MutationObserver: class { observe = observe; },
    getComputedStyle: () => ({ display: "block", getPropertyValue: () => "" }),
    matchMedia: () => ({ matches: false }), setTimeout, clearTimeout,
    requestAnimationFrame: (callback: (time: number) => void) => frames.push(callback),
  });
  if (component.type === "Visual") {
    // Fill the reserved server host with the real bar drawer before l3 sees its text.
    Object.assign(host.querySelector(".lg-dyn-visual")!.style, { getPropertyValue: () => "" });
    for (const name of ["l6-text", "l6-bars", "l6"]) runInContext(packs[name]!.js, context);
    for (const drawer of hooks.splice(0)) drawer.renderComponent?.(component, host);
  }
  runInContext(packs[pack]!.js, context);
  return {
    host, dataset, observe,
    enter() {
      for (const hook of hooks) {
        if (component.dyn) hook.decorateComponent?.(component, host);
        hook.screenEnter?.(0, {}, screen);
      }
    },
    frame(time: number) { for (const draw of frames.splice(0)) draw(time); },
  };
}

it.each(L2_CHOICE_TYPES)("leaves the rendered %s answers to the choice pack", type => {
  const part = choice(type);
  const plain = mount(part, "l3-layout");
  const page = mount(withDyn(part, { limit: stagger }), "l3-layout");
  expect(page.host.querySelectorAll("[data-lg-choice]")).toHaveLength(2);
  plain.enter();
  page.enter();
  plain.frame(0);
  page.frame(0);
  expect(page.observe.mock.calls.length).toBe(0);
  expect(page.host.innerHTML).toBe(plain.host.innerHTML);
});

it("still staggers real Stack children at the authored gap", () => {
  vi.useFakeTimers();
  const page = mount(withDyn(stack, { limit: stagger }), "l3-layout");
  page.enter();
  page.frame(0);
  const states = () => page.host.querySelectorAll("[data-lg-reveal]").map(el => el.getAttribute("data-lg-reveal"));
  expect(states()).toEqual(["shown", "wait"]);
  vi.advanceTimersByTime(299);
  expect(states()).toEqual(["shown", "wait"]);
  vi.advanceTimersByTime(1);
  expect(states()).toEqual(["shown", "shown"]);
});

it("leaves numeric text in the Visual host to its drawer", () => {
  const plain = mount(visual, "l3");
  const page = mount(withDyn(visual, { count_up: {} }), "l3");
  expect(plain.host.textContent).toContain("Day 75");
  plain.enter();
  page.enter();
  for (const time of [0, 750, 1500]) {
    plain.frame(time);
    page.frame(time);
    expect(page.host.innerHTML).toBe(plain.host.innerHTML);
    expect(page.dataset).toEqual(plain.dataset);
  }
});

it("counts visible TextBlock numbers only when enabled", () => {
  const plain = mount(text, "l3");
  const page = mount(withDyn(text, { count_up: { from: 1, seconds: 1 } }), "l3");
  const original = plain.host.textContent;
  plain.enter();
  page.enter();
  plain.frame(0);
  page.frame(0);
  expect(plain.host.textContent).toBe(original);
  expect(page.dataset.lgCountup).toBe("running");
  expect(page.host.textContent).toBe(original.replace(/\d+/, "1"));
  page.frame(1000);
  expect(page.dataset.lgCountup).toBe("done");
  expect(page.host.innerHTML).toBe(plain.host.innerHTML);
});

// contract part-rating, L6a-34b
it("finishes count-up without changing a Rating that has no score element", () => {
  const page = mount(withDyn(rating, { count_up: { from: 1, seconds: 1 } }), "l3");
  const original = page.host.innerHTML;
  expect(page.host.querySelector("[data-lg-rating-score]")).toBeNull();
  expect(page.host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("4");
  page.enter();
  for (const time of [0, 500, 1000]) {
    page.frame(time);
    expect(page.dataset.lgCountup).toBe("done");
    expect(page.host.innerHTML).toBe(original);
  }
});
