import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { CompareOptions } from "../src/public/leadgen/dynamic/l3/content-types";
import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { roleRegistry } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/compare_handle";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);
const writers = [
  { marker: "[data-lg-compare-handle]", box: "[data-lg-compare]", shade: "[data-lg-compare-shade]" },
  { marker: "[data-p06-compare-handle]", box: "[data-p06-compare-preview]", shade: "[data-p06-compare-shade]" },
];
afterEach(() => vi.unstubAllGlobals());

it.each(writers)("declares only the slider host for $marker", async ({ marker, box, shade }) => {
  expect(role).toMatchObject({ id: "compare_handle", label: "Compare handle", owner: "S5" });
  expect(role.elements).toHaveLength(2);
  const declarations = registry.declareElements("part-beforeafter");
  expect(declarations).toStrictEqual(writers.map(({ marker }) => ({ role: "compare_handle", selector: marker })));

  const components = (["slider", "side_by_side"] as const).map(look => ({
    type: "ImageBlock", question_id: look,
    props: { dyn: { compare: { look, right: "right.png", gradient: true, start: 40 } satisfies CompareOptions } },
  }));
  const doc = miniDocument(`<head></head><section id="lg-studio-canvas-render">${components.map(part =>
    `<div data-question-id="${part.question_id}" data-lg-compare-custom><img class="lg-image-block-img"></div>`
  ).join("")}</section>`);
  const client = marker === "[data-lg-compare-handle]";
  if (client) {
    vi.stubGlobal("document", doc);
    const { compareHooks } = await vi.importActual<{
      compareHooks: { decorateComponent(component: { dyn: { compare: CompareOptions } }, host: MiniNode): void };
    }>("../src/public/leadgen/dynamic/l3/client/compare");
    for (const part of components) {
      compareHooks.decorateComponent(part.props, doc.querySelector(`[data-question-id="${part.question_id}"]`)!);
    }
  } else {
    const document = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
    Object.assign(document.querySelector("iframe")!, { contentDocument: doc });
    runInNewContext(valueCanvasScript, {
      document, window: {}, MutationObserver: class { observe() {} },
      inspector: { studio: { state: () => ({ content: { components } }) } },
    }, { microtaskMode: "afterEvaluate" });
  }

  const slider = doc.querySelector(`[data-question-id="slider"] ${box}`)!;
  const pair = doc.querySelector(`[data-question-id="side_by_side"] ${box}`)!;
  expect(pair.querySelectorAll("img")).toHaveLength(2);
  expect(pair.querySelector(marker)).toBeNull();
  const images = slider.querySelectorAll("img");
  expect(images).toHaveLength(2);
  expect(slider.querySelector(shade)).not.toBeNull();
  const handle = slider.querySelector(marker)!;
  expect(handle.parentNode).toBe(slider);
  // Across both boxes, neither the images, shade nor nested knob gets a declaration.
  const matches = declarations.flatMap(({ selector }) => doc.querySelectorAll(selector));
  expect(matches).toHaveLength(1);
  expect(matches[0]).toBe(handle);

  function checkPosition(percent: number) {
    expect(handle.style.left).toBe(percent + "%");
    expect(images[1]!.style.clipPath).toBe(`inset(0 0 0 ${percent}%)`);
    if (client) expect(handle.getAttribute("aria-valuenow")).toBe(String(percent));
  }
  checkPosition(40);
  if (!client) return;
  expect(handle.getAttribute("role")).toBe("slider");
  expect(handle.getAttribute("aria-valuemin")).toBe("0");
  expect(handle.getAttribute("aria-valuemax")).toBe("100");
  const knob = handle.querySelector("span")!;
  expect(knob.getAttribute("aria-hidden")).toBe("true");
  handle.fire("keydown", { key: "ArrowRight" });
  checkPosition(45);
  const pointer = (type: string, clientX: number) => ({ type, clientX, pointerId: 1, button: 0 });
  knob.fire("pointerdown", pointer("pointerdown", 25));
  expect(handle.focused).toBe(true);
  checkPosition(25);
  slider.fire("pointermove", pointer("pointermove", 75));
  checkPosition(75);
  slider.fire("pointerup", pointer("pointerup", 75));
  slider.fire("pointermove", pointer("pointermove", 30));
  checkPosition(75);
});
