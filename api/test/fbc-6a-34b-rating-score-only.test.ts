import { runInNewContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { projectRatingProps, renderRating } from "../src/public/leadgen/dynamic/l6/rating";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let l3: string;
beforeAll(async () => {
  l3 = (await buildDynamicRuntime()).packs.l3!.js;
});

const pickedScore = '<span data-lg-var="answer:score">4.8</span>';

function ratingMarkup(value: string | null = "4.8") {
  const props = projectRatingProps({ stars: 4.5, show: "stars_avatar", avatar: { letter: "4" } });
  const face = miniDocument(renderRating(props)).querySelector(".lg-dyn-rating")!.innerHTML;
  // builder/L7a: api/src/public/leadgen/dynamic/l6/rating.ts:261, normal-size score.
  // A picked value is the span L1 inserts inside the rendered score or line.
  const score = value === null ? "" : `<span data-lg-rating-score style="font-weight:700;line-height:1;overflow-wrap:anywhere;color:var(--lg-dyn-role-text_primary,var(--lg-text))">${value}</span>`;
  return '<div class="lg-dyn-rating" role="group" aria-label="4.5 out of 5 stars" style="display:flex;flex-direction:column;align-items:flex-start;gap:var(--lg-space-xs,.25rem);text-align:start">' +
    `<div style="display:flex;align-items:center;gap:var(--lg-space-sm,.75rem)">${face}${score}</div>` +
    '<span data-lg-rating-line style="overflow-wrap:anywhere;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted))">Over <span data-lg-var="answer:reviews">151,000</span> 5-star ratings</span></div>';
}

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
  decorateComponent?(component: PublicSectionComponent, host: MiniNode): void;
  screenEnter?(index: number, section: object, root: MiniNode): void;
  screenLeave?(index: number): void;
}

function mount(type: "Rating" | "TextBlock", markup: string, reducedMotion = false) {
  const doc = miniDocument(`<html><body><section><div data-lg-dyn-id="part">${markup}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  const host = Object.assign(screen.querySelector('[data-lg-dyn-id="part"]')!, { dataset: {} as Record<string, string> });
  const hooks: PackHooks[] = [];
  const frames = new Map<number, (time: number) => void>();
  let nextFrame = 0;
  runInNewContext(l3, {
    window: { __LG_DYN__: { register: (_pack: string, hook: PackHooks) => hooks.push(hook) } },
    document: { ...doc, createTreeWalker(root: MiniNode) {
      const nodes = textNodes(root);
      return { nextNode: () => nodes.next().value ?? null };
    } },
    NodeFilter: { SHOW_TEXT: 4 },
    matchMedia: (query: string) => ({ matches: reducedMotion && query === "(prefers-reduced-motion: reduce)" }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame(draw: (time: number) => void) { frames.set(++nextFrame, draw); return nextFrame; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  const component = { type, question_id: "part", props: {}, dyn: { count_up: { on: true } } };
  for (const hook of hooks) hook.decorateComponent?.(component, host);
  return {
    host, frames,
    enter() { for (const hook of hooks) hook.screenEnter?.(0, {}, screen); },
    leave() { for (const hook of hooks) hook.screenLeave?.(0); },
    frame(time: number) { for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time); },
  };
}

it.each([["literal", "4.8"], ["picked", pickedScore]])("counts only the %s Rating score on every frame", (_kind, value) => {
  const page = mount("Rating", ratingMarkup(value));
  const score = page.host.querySelector("[data-lg-rating-score]")!;
  const line = page.host.querySelector("[data-lg-rating-line]")!;
  const original = page.host.innerHTML;
  const changedOutsideScore: number[] = [];
  const scores: string[] = [];
  page.enter();
  for (let time = 0; time <= 1500; time += 15) {
    page.frame(time);
    if (time % 750 === 0) scores.push(score.textContent);
    if (time === 750) expect(line.textContent).toBe("Over 151,000 5-star ratings");
    // Compare the entire host, allowing only the score's text node to differ.
    if (page.host.innerHTML !== original.replace(">4.8<", `>${score.textContent}<`)) changedOutsideScore.push(time);
  }
  expect(scores).toEqual(["0.0", "3.6", "4.8"]);
  expect(changedOutsideScore).toEqual([]);
  expect(page.host.dataset.lgCountup).toBe("done");
});

it("shows the final score immediately with reduced motion", () => {
  const page = mount("Rating", ratingMarkup(pickedScore), true);
  const original = page.host.innerHTML;
  page.enter();
  expect(page.host.dataset.lgCountup).toBe("done");
  expect(page.host.querySelector("[data-lg-rating-score]")!.textContent).toBe("4.8");
  expect(page.frames.size).toBe(0);
  expect(page.host.innerHTML).toBe(original);
});

it("restores a picked score on leave and restarts it on re-entry", () => {
  const page = mount("Rating", ratingMarkup(pickedScore));
  const score = page.host.querySelector("[data-lg-rating-score]")!;
  const original = page.host.innerHTML;
  for (const start of [0, 1000]) {
    page.enter();
    page.frame(start);
    expect(score.textContent).toBe("0.0");
    page.frame(start + 750);
    expect(page.host.innerHTML).toBe(original.replace(">4.8<", ">3.6<"));
    page.leave();
    expect(page.frames.size).toBe(0);
    expect(page.host.dataset.lgCountup).toBeUndefined();
    expect(page.host.innerHTML).toBe(original);
  }
});

it("finishes at the first frame when only the caption has a picked number", () => {
  const page = mount("Rating", ratingMarkup(null));
  const original = page.host.innerHTML;
  page.enter();
  for (const time of [0, 750, 1500]) {
    page.frame(time);
    expect(page.host.dataset.lgCountup).toBe("done");
    expect(page.frames.size).toBe(0);
    expect(page.host.innerHTML).toBe(original);
  }
});

// Text output at 0, 750 and 1500 ms from the pre-change builder/L6a l3 pack.
it.each([
  { source: "literal", number: "<em>400</em>", expected: ["Day 0: 0 steps", "Day 6: 300 steps", "Day 8: 400 steps"] },
  { source: "picked", number: '<span data-lg-var="answer:steps">400</span>', expected: ["Day 8: 0 steps", "Day 8: 300 steps", "Day 8: 400 steps"] },
])("preserves the pre-change Text frames for a $source number", ({ number, expected }) => {
  const page = mount("TextBlock", `<p>Day 8: ${number} steps</p>`);
  page.enter();
  const texts = [0, 750, 1500].map(time => {
    page.frame(time);
    return page.host.textContent;
  });
  expect(texts).toEqual(expected);
  expect(page.host.dataset.lgCountup).toBe("done");
});
