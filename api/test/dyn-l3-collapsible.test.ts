import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShowAsOptions } from "../src/public/leadgen/dynamic/l3/options";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// Load the visitor module under Vitest so the worker typecheck stays DOM-free.
const { collapsibleHooks, pickTitleIndex, nextOpenSet } = await vi.importActual<{
  collapsibleHooks: {
    decorateComponent(comp: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
  };
  pickTitleIndex(types: string[]): number;
  nextOpenSet(open: number[], clicked: number, single: boolean): number[];
}>("../src/public/leadgen/dynamic/l3/client/collapsible");

describe("fold selection", () => {
  it("selects the earliest text part in document order", () => {
    const titles = ["QuestionHeadline", "TextBlock", "Subheadline"];
    for (const first of titles) {
      for (const prefix of [[], ["Stack", "ImageBlock"]]) {
        const types = [...prefix, first, ...titles];
        expect(pickTitleIndex(types)).toBe(prefix.length);
      }
    }
    expect(pickTitleIndex([])).toBe(-1);
    expect(pickTitleIndex(["CardPanel", "ImageBlock", "textblock"])).toBe(-1);
  });

  it("toggles the clicked index and keeps other open items only in multiple mode", () => {
    for (const open of [[], [1], [3, 0], [0, 1, 2]]) {
      const original = [...open];
      for (const clicked of [0, 1, 2, 3]) {
        for (const single of [false, true]) {
          const next = nextOpenSet(open, clicked, single);
          expect(next.includes(clicked)).toBe(!original.includes(clicked));
          expect(next.filter(i => i !== clicked)).toEqual(single ? [] : original.filter(i => i !== clicked));
          expect(new Set(next).size).toBe(next.length);
          expect(open).toEqual(original);
        }
      }
    }
  });
});

const items = [
  `<article>Intro <div data-component-type="ImageBlock"></div>
    <div data-component-type="Stack"><h3 data-title data-component-type="QuestionHeadline">  Where?  </h3><span>Nearby.</span></div>
    <label data-lg-question="route">Route <input></label> trailing text</article>`,
  '<article><p data-title data-component-type="Subheadline">When?</p><p data-component-type="TextBlock">Today.</p></article>',
  '<article><p data-title data-component-type="TextBlock">What to bring?</p><img alt="Walking shoes"></article>',
];

function section(id: string, entries = items): string {
  return `<section><div data-question-id="${id}">${entries.join("")}</div></section>`;
}

function page(markup = section("faq")) {
  const document = miniDocument(`<html><head></head><body>${markup}</body></html>`);
  Object.assign(document, { createElementNS: (_namespace: string, tag: string) => document.createElement(tag) });
  const emit = vi.fn();
  const matchMedia = vi.fn((_query: string) => ({ matches: false }));
  const getPropertyValue = vi.fn((_name: string) => "");
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { __LG_DYN__: { emit }, matchMedia, getComputedStyle: () => ({ getPropertyValue }) });
  return { document, root: document.querySelector("[data-question-id]")!, emit, matchMedia, getPropertyValue };
}

function decorate(root: MiniNode, showAs?: ShowAsOptions, dynId?: string): void {
  collapsibleHooks.decorateComponent({
    type: "CardPanel", props: {}, question_id: root.getAttribute("data-question-id"),
    dyn_id: dynId, ...(showAs && { dyn: { show_as: showAs } }),
  }, root);
}

function expectOpen(root: MiniNode, indices: number[]): void {
  root.children.forEach((item, index) => {
    expect(item.querySelector("[data-lg-fold-toggle]")!.getAttribute("aria-expanded")).toBe(String(indices.includes(index)));
    expect(item.querySelector("[data-lg-fold-body]")!.hidden).toBe(!indices.includes(index));
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("visitor collapsible containers", () => {
  it("moves the original titles, text nodes and live question controls into labelled folds", async () => {
    // R3: the collapsible container registers from its own pack.
    const register = vi.fn();
    vi.stubGlobal("window", { __LG_DYN__: { register } });
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-fold");
    expect(register.mock.calls).toEqual([["l3", collapsibleHooks]]);
    vi.unstubAllGlobals();
    const { document, root } = page();
    const titles = root.querySelectorAll("[data-title]");
    const bodyNodes = root.children.map((item, i) => item.childNodes.filter(node => node !== titles[i]));
    const input = root.querySelector("input")!;
    const changed = vi.fn();
    input.addEventListener("change", changed);
    input.value = "Park loop";

    decorate(root, { mode: "collapsible" });
    expect(root.getAttribute("data-lg-show-as")).toBe("collapsible");
    const toggles = root.querySelectorAll("button[data-lg-fold-toggle]");
    expect(toggles).toHaveLength(items.length);
    toggles.forEach((toggle, i) => {
      expect(toggle.getAttribute("type")).toBe("button");
      expect(toggle.children[0]).toBe(titles[i]);
      expect(toggle.querySelector("svg")!.getAttribute("stroke")).toBe("currentColor");
      const body = root.children[i]!.querySelector("[data-lg-fold-body]")!;
      expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toBe(body);
      expect(body.getAttribute("role")).toBe("region");
      expect(document.getElementById(body.getAttribute("aria-labelledby")!)).toBe(toggle);
      const moved = body.children[0]!.childNodes;
      expect(moved).toHaveLength(bodyNodes[i]!.length);
      bodyNodes[i]!.forEach((node, j) => expect(moved[j]).toBe(node));
    });
    expectOpen(root, []);
    toggles[0]!.click();
    const movedInput = root.querySelector("[data-lg-fold-body] input")!;
    expect(movedInput).toBe(input);
    expect(movedInput.value).toBe("Park loop");
    movedInput.fire("change");
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("emits the current trimmed title once per visitor open and keeps independent items open", () => {
    const { root, emit } = page();
    const part = "quote_faq";
    decorate(root, { mode: "collapsible" }, part);
    const toggles = root.querySelectorAll("[data-lg-fold-toggle]");
    const titles = root.querySelectorAll("[data-title]");
    titles[2]!.textContent = "   " + "Updated question ".repeat(9) + "   ";
    const open = new Set<number>();
    const expected = [];
    for (const index of [0, 2, 0, 1, 1, 2, 2]) {
      toggles[index]!.click();
      if (!open.delete(index)) {
        open.add(index);
        expected.push(["collapsible_opened", { part, index, text: titles[index]!.textContent.trim().slice(0, 100) }]);
      }
      expectOpen(root, [...open]);
      expect(emit.mock.calls).toEqual(expected);
    }
    collapsibleHooks.screenEnter(0, {}, root.closest("section")!);
    expectOpen(root, []);
    expect(emit.mock.calls).toEqual(expected);
  });

  it("restores the first item on entry to its section and closes peers in single mode", () => {
    const { document, root, emit } = page(section("faq") + section("other"));
    const other = document.querySelector('[data-question-id="other"]')!;
    const options = { mode: "collapsible", first_open: true, single_open: true } as const;
    decorate(root, options);
    decorate(other, options);
    decorate(root, options);
    expect(document.querySelectorAll("style#lg-l3-fold")).toHaveLength(1);
    const bodies = document.querySelectorAll("[data-lg-fold-body]");
    expect(new Set(bodies.map(body => body.id)).size).toBe(items.length * 2);
    expectOpen(root, [0]);
    expectOpen(other, [0]);
    expect(emit).not.toHaveBeenCalled();

    const index = 1;
    for (const host of [root, other]) {
      const toggle = host.querySelectorAll("[data-lg-fold-toggle]")[index]!;
      toggle.click();
      expectOpen(host, [index]);
      expect(emit).toHaveBeenLastCalledWith("collapsible_opened", {
        part: host.getAttribute("data-question-id"), index, text: toggle.textContent.trim(),
      });
    }
    collapsibleHooks.screenEnter(0, {}, root.closest("section")!);
    expectOpen(root, [0]);
    expectOpen(other, [index]);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it("leaves title-only and untitled items intact and counts their original positions", () => {
    const entries = [
      '<article> <div> <p data-component-type="TextBlock">Just a heading</p> </div> </article>',
      '<article><img alt="Map"> Route overview</article>',
      items[1]!,
    ];
    const { root, emit } = page(section("faq", entries));
    const untouched = root.children.slice(0, 2).map(item => item.innerHTML);
    decorate(root, { mode: "collapsible", first_open: true });
    expect(root.children.slice(0, 2).map(item => item.innerHTML)).toEqual(untouched);
    const toggles = root.querySelectorAll("[data-lg-fold-toggle]");
    expect(toggles).toHaveLength(1);
    expect(toggles[0]!.getAttribute("aria-expanded")).toBe("false");
    toggles[0]!.click();
    expect(emit.mock.calls).toEqual([["collapsible_opened", {
      part: "faq", index: entries.length - 1, text: toggles[0]!.textContent.trim(),
    }]]);
  });

  it("ignores list and slides containers", () => {
    const { document, root } = page();
    const before = document.root.innerHTML;
    decorate(root);
    decorate(root, { mode: "slides" });
    expect(document.root.innerHTML).toBe(before);
  });

  it("skips transitions for reduced motion unless the theme opts out", () => {
    const { root, matchMedia, getPropertyValue } = page();
    matchMedia.mockImplementation(query => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    getPropertyValue.mockImplementation(name => name === "--lg-dyn-motion-reduce" ? "1" : "0");
    decorate(root, { mode: "collapsible" });
    const toggle = root.querySelector("[data-lg-fold-toggle]")!;
    const body = root.querySelector("[data-lg-fold-body]")!;
    const layout = vi.spyOn(body, "getBoundingClientRect");
    toggle.click();
    expect(root.getAttribute("data-lg-fold-motion")).toBe("false");
    expect(layout).not.toHaveBeenCalled();
    toggle.click();
    expect(body.hidden).toBe(true);
    getPropertyValue.mockReturnValue(" 0 ");
    toggle.click();
    expect(root.getAttribute("data-lg-fold-motion")).toBe("true");
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it("hides the region after closing motion and keeps a reopened region visible", async () => {
    const { root } = page();
    decorate(root, { mode: "collapsible" });
    const toggle = root.querySelector("[data-lg-fold-toggle]")!;
    const body = root.querySelector("[data-lg-fold-body]")!;
    // mini-dom has no layout engine. Supply the browser's completion signals.
    const pending: { finish(): void; cancel(): void }[] = [];
    Object.assign(body, { getAnimations: () => [
      { transitionProperty: "opacity", finished: Promise.resolve() },
      { transitionProperty: "grid-template-rows", finished: new Promise<void>((finish, cancel) => pending.push({ finish, cancel })) },
    ] });
    toggle.click();
    toggle.click();
    await Promise.resolve();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(body.hidden).toBe(false);
    expect(body).toHaveProperty("inert", true);
    toggle.click();
    pending[0]!.cancel();
    await Promise.resolve();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body.hidden).toBe(false);
    toggle.click();
    pending[1]!.finish();
    await Promise.resolve();
    expect(body.hidden).toBe(true);
  });
});
