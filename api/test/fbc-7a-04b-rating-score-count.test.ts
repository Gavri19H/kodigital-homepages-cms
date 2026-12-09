import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const caption = "Over 151,000 5-star ratings";
const rating = { stars: 4.5, score: "4.8", line_under_stars: caption };
const scoreSelector = "[data-lg-rating-score]";
const lineSelector = "[data-lg-rating-line]";

interface Hooks {
  renderComponent?(part: PublicSectionComponent, host: MiniNode): boolean;
  decorateComponent?(part: PublicSectionComponent, host: MiniNode): void;
  screenEnter?(index: number, section: object, root: MiniNode): void;
  screenLeave?(index: number, section: object): void;
}

// Adapt mini-dom's text nodes to the browser's SHOW_TEXT walker.
function* textNodes(root: MiniNode): Generator<{ data: string }> {
  for (const child of root.childNodes) {
    if (child.nodeType === 3) {
      yield { get data() { return child.text; }, set data(value) { child.text = value; } };
    } else {
      yield* textNodes(child);
    }
  }
}

function visit(props: Record<string, unknown>, reduced = false, values: Record<string, string> = {}) {
  const content = { components: [{ type: "Rating", question_id: "review", props }] };
  expect(validateSectionContent(content).errors).toEqual([]);
  const nodes = parseSectionComponents(JSON.stringify(content));
  const components = projectSectionComponents(nodes);
  const part = components[0]!;
  const section = { components };
  const packs = packsFor({ sections: [section] } as LeadgenPublicConfig).first;
  const html = renderSectionComponents(nodes, getFunnelDesign());
  const doc = miniDocument(`<html><body><section>${html}</section></body></html>`);
  const root = doc.querySelector("section")!;
  Object.assign(root, { contains: (node: MiniNode) => root.all().includes(node) });
  const host = root.querySelector(`[data-lg-dyn-id="${part.dyn_id}"]`)!;
  Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });

  let now = 0;
  let nextFrame = 0;
  const frames = new Map<number, (time: number) => void>();
  const hooks: Hooks[] = [];
  const context = createContext({
    window: { __LG_DYN__: {
      register: (_lane: string, hook: Hooks) => hooks.push(hook),
      vars: (ref: string) => values[ref],
    } },
    document: { ...doc, createTreeWalker(source: MiniNode) {
      const nodes = textNodes(source);
      return { nextNode: () => nodes.next().value ?? null };
    } },
    Element: MiniNode, Node: { TEXT_NODE: 3 }, NodeFilter: { SHOW_TEXT: 4 },
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    performance: { now: () => now },
    requestAnimationFrame(draw: (time: number) => void) { frames.set(++nextFrame, draw); return nextFrame; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  // Also exercise a plain Rating when another part has already loaded l3.
  for (const name of ["l1", "l6-rating", "l3"]) runInContext(LG_DYN_PACKS[name]!.js, context);
  for (const hook of hooks) {
    hook.renderComponent?.(part, host);
    if (part.dyn) hook.decorateComponent?.(part, host);
  }
  return {
    part, html, host, packs, frames,
    text: (selector: string) => host.querySelector(selector)?.textContent,
    enter: () => hooks.forEach(hook => hook.screenEnter?.(0, section, root)),
    leave: () => hooks.forEach(hook => hook.screenLeave?.(0, section)),
    frame(time: number) {
      now = time;
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time);
    },
  };
}

it.each([
  { count_up: {}, from: "0.0", middle: "3.6", duration: 1500 },
  { count_up: { from: 0.8, seconds: 2 }, from: "0.8", middle: "3.8", duration: 2000 },
])("counts just the score, restores on leave and restarts with $count_up", ({ count_up, from, middle, duration }) => {
  const page = visit({ ...rating, dyn: { count_up } });
  expect(page.part.dyn?.count_up).toEqual({ on: true, ...count_up });
  expect(page.packs).toEqual(expect.arrayContaining(["l1", "l6-rating", "l3"]));
  const stars = page.host.querySelector("[data-lg-rating-stars]")!;
  const starMarkup = stars.innerHTML;
  const readFrame = (time: number) => {
    page.frame(time);
    expect(stars.innerHTML).toBe(starMarkup);
    expect(page.host.querySelector(".lg-dyn-rating")!.getAttribute("aria-label")).toBe("4.5 out of 5 stars");
    return [page.text(scoreSelector), page.text(lineSelector)];
  };
  page.enter();
  const firstVisit = [readFrame(0), readFrame(duration / 2)];
  page.leave();
  expect(page.frames.size).toBe(0);
  expect(page.text(scoreSelector)).toBe("4.8");
  page.enter();
  const secondVisit = [readFrame(duration), readFrame(duration * 1.5), readFrame(duration * 2)];
  expect(firstVisit).toEqual([[from, caption], [middle, caption]]);
  expect(secondVisit).toEqual([[from, caption], [middle, caption], ["4.8", caption]]);
});

it("counts a picked score while the picked review total in the line stays fixed", () => {
  const page = visit({
    score: "{{v:s}}", line_under_stars: "Over {{v:n}} 5-star ratings",
    dyn: { count_up: {}, vars: { spans: { s: { var: "answer:score" }, n: { var: "answer:total" } } } },
  }, false, { "answer:score": "4.8", "answer:total": "151,000" });
  page.enter();
  expect([page.text(scoreSelector), page.text(lineSelector)]).toEqual(["4.8", caption]);
  page.frame(0);
  page.frame(750);
  expect([page.text(scoreSelector), page.text(lineSelector)]).toEqual(["3.6", caption]);
  page.frame(1500);
  expect([page.text(scoreSelector), page.text(lineSelector)]).toEqual(["4.8", caption]);
});

it.each([
  { show: "stars", line_under_stars: caption },
  { show: "avatar", score: "4.8", avatar: { letter: "7" }, line_under_stars: caption },
  { show: "store_badges", score: "4.8", store_badges: [{ store: "app_store", score: "4.9" }] },
])("leaves other numbers alone when the $show look has no visible main score", props => {
  const page = visit({ ...props, dyn: { count_up: {} } });
  expect(page.host.querySelector(scoreSelector)).toBeNull();
  const original = page.host.innerHTML;
  page.enter();
  for (const time of [0, 750, 1500]) {
    page.frame(time);
    expect(page.host.innerHTML).toBe(original);
  }
});

it("shows the final score immediately on every visit with reduced motion", () => {
  const page = visit({ ...rating, dyn: { count_up: { from: 1, seconds: 2 } } }, true);
  for (let visit = 0; visit < 2; visit++) {
    page.enter();
    expect(page.frames.size).toBe(0);
    expect([page.text(scoreSelector), page.text(lineSelector)]).toEqual(["4.8", caption]);
    page.leave();
  }
});

it("preserves the server markup and schedules no count when the setting is absent", () => {
  const page = visit(rating);
  expect(page.html).toBe(visit({ ...rating, dyn: {} }).html);
  expect(page.part.dyn).toBeUndefined();
  expect(page.packs).not.toContain("l3");
  const original = page.host.innerHTML;
  page.enter();
  expect(page.frames.size).toBe(0);
  page.frame(750);
  page.leave();
  expect(page.host.innerHTML).toBe(original);
  expect([page.text(scoreSelector), page.text(lineSelector)]).toEqual(["4.8", caption]);
});
