import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const content = (props: Record<string, unknown>) => ({ components: [{ type: "Rating", question_id: "badge", props }] });
const defaults = { stars: 5, colour: "success", show: "stars" };
const empty = [0, 0, 0, 0, 0];
const final = [100, 100, 100, 100, 50];

function saved(props: Record<string, unknown>) {
  const section = content(props);
  expect(validateSectionContent(section).errors).toEqual([]);
  const nodes = parseSectionComponents(JSON.stringify(section));
  return { component: projectSectionComponents(nodes)[0]!, html: renderSectionComponents(nodes, getFunnelDesign()) };
}

function visitor(props: Record<string, unknown>, reduce = false, motionToken = "") {
  const { component, html } = saved(props);
  const document = miniDocument(`<html><body><section>${html}</section><section></section></body></html>`);
  const screens = document.querySelectorAll("section");
  for (const screen of screens) Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  const host = screens[0]!.querySelector('[data-lg-dyn="Rating"]')!;
  const register = vi.fn<(lane: string, hooks: Record<string, (...args: unknown[]) => unknown>) => void>();
  const answers = new Map<string, string>();
  const frames = new Map<number, (ms: number) => void>();
  let nextFrame = 0;
  let now = 0;
  const context = {
    window: { __LG_DYN__: { register, vars: (ref: string) => answers.get(ref) } },
    document, Element: MiniNode, Node: { TEXT_NODE: 3 },
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && reduce }),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => name === "--lg-dyn-motion-reduce" ? motionToken : "" }),
    performance: { now: () => now },
    requestAnimationFrame: (cb: (ms: number) => void) => { frames.set(++nextFrame, cb); return nextFrame; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  };
  runInNewContext(LG_DYN_PACKS["l6-rating"]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent!(component, host)).toBe(true);
  const layers = host.querySelectorAll("[data-lg-rating-fill]");
  return {
    host, component, answers, frames,
    widths: () => layers.map(el => parseFloat(el.style.width ?? el.getAttribute("style")!.match(/(?:^|;)width:([^;]+)/)![1]!)),
    enter: (index = 0) => hooks.screenEnter!(index, {}, screens[index]),
    leave: (index = 0) => hooks.screenLeave?.(index, {}),
    advance(ms: number) {
      now += ms;
      const pending = [...frames.values()];
      frames.clear();
      for (const draw of pending) draw(now);
    },
    decorateVariables() {
      runInNewContext(LG_DYN_PACKS.l1!.js, context);
      const l1 = register.mock.calls.find(([lane]) => lane === "l1")![1];
      l1.decorateComponent!(component, host);
      return () => l1.screenEnter!();
    },
  };
}

it.each([
  ["one_by_one", [100, 100, 50, 0, 0], [100, 100, 100, 100, 25]],
  ["at_once", [50, 50, 50, 50, 25], [90, 90, 90, 90, 45]],
] as const)("fills 4½ accent stars %s from track to the saved rating in two seconds", (mode, halfway, nearEnd) => {
  const props = { stars: 4.5, colour: "accent", show: "laurel", stars_fill: mode, fill_seconds: 2 };
  const page = visitor(props);
  expect(page.component.props).toEqual(props);
  for (const star of page.host.querySelectorAll("[data-lg-rating-star]")) {
    expect(star.getAttribute("style")).toContain("background:var(--lg-dyn-role-border,var(--lg-border))");
    expect(star.querySelector("[data-lg-rating-fill]")!.getAttribute("style")).toContain("background:var(--lg-dyn-role-accent,var(--lg-accent))");
  }
  expect(page.widths()).toEqual(empty);
  page.enter();
  expect(page.widths()).toEqual(empty);
  page.advance(1000);
  expect(page.widths()).toEqual(halfway);
  page.advance(800);
  expect(page.widths()).toEqual(nearEnd);
  page.advance(200);
  expect(page.widths()).toEqual(final);
  expect(page.frames.size).toBe(0);
});

it("uses 0.8 seconds when Takes is absent and replays on return, including an interrupted fill", () => {
  const page = visitor({ stars: 4.5, stars_fill: "one_by_one" });
  expect(page.component.props).toEqual({ ...defaults, stars: 4.5, stars_fill: "one_by_one" });
  page.enter(1);
  expect(page.frames.size).toBe(0);
  page.leave(1);
  page.enter();
  page.advance(400);
  expect(page.widths()).toEqual([100, 100, 50, 0, 0]);
  page.leave();
  expect(page.frames.size).toBe(0);
  page.advance(2000);
  page.enter();
  expect(page.widths()).toEqual(empty);
  page.advance(800);
  expect(page.widths()).toEqual(final);
  page.leave();
  page.enter();
  expect(page.widths()).toEqual(empty);
});

it.each(["one_by_one", "at_once"])("shows the final %s stars immediately under reduced motion", mode => {
  const page = visitor({ stars: 4.5, stars_fill: mode }, true);
  page.enter();
  expect(page.widths()).toEqual(final);
  expect(page.frames.size).toBe(0);
});

it("honours the count-up theme's explicit motion override", () => {
  const page = visitor({ stars: 4.5, stars_fill: "at_once" }, true, " 0 ");
  page.enter();
  page.advance(400);
  expect(page.widths()).toEqual([50, 50, 50, 50, 25]);
});

it.each([undefined, "Top <team> & friends"])("renders the laurel wreath with badge text %s", text => {
  const props = { stars: 4.5, colour: "success", show: "laurel", ...(text && { laurel_badge_text: text, avatar: { letter: "Q" } }) };
  const { html, component } = saved(props);
  expect(component.props).toEqual(props);
  const row = parseHtml(html).querySelector(".lg-dyn-rating")!;
  const badge = row.querySelector("[data-lg-rating-laurel]")!;
  expect(row.querySelector("[data-lg-rating-avatar]")).toBeNull();
  expect(badge.querySelectorAll("[data-lg-rating-star]").map(star => star.getAttribute("data-lg-rating-star")))
    .toEqual(["full", "full", "full", "full", "half"]);
  const wreath = badge.querySelectorAll("svg").filter(svg => !svg.closest("[data-lg-rating-star]"));
  expect(wreath.length).toBeGreaterThan(0);
  for (const svg of wreath) {
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("fill")).toBe("var(--lg-dyn-role-success,var(--lg-success))");
    expect(svg.querySelector("path")).toBeTruthy();
  }
  expect(html).toContain('aria-label="4.5 out of 5 stars"');
  const caption = badge.querySelector("[data-lg-rating-laurel-text]");
  expect(caption?.textContent).toBe(text);
  if (text) {
    expect(html).toContain("Top &lt;team&gt; &amp; friends");
    expect(html.indexOf("data-lg-rating-laurel-text")).toBeGreaterThan(html.indexOf('data-lg-rating-star="half"'));
    expect(caption!.closest('[role="img"]')).toBeNull();
  }
});

it("fills the badge text with the part's picked L1 variable as text", () => {
  const dyn = { vars: { spans: { who: { var: "answer:name" } } } };
  const page = visitor({ show: "laurel", laurel_badge_text: "Rated by {{v:who}}", dyn });
  expect(page.component.dyn).toEqual(dyn);
  page.answers.set("answer:name", "Jo & Lee");
  const refill = page.decorateVariables();
  const caption = page.host.querySelector("[data-lg-rating-laurel-text]")!;
  expect(caption.textContent).toBe("Rated by Jo & Lee");
  page.answers.set("answer:name", "<Team>");
  refill();
  expect(caption.textContent).toBe("Rated by <Team>");
  expect(caption.querySelector("team")).toBeNull();
});

it.each([0.2, 60])("saves the Visual fill-time boundary of %s seconds without enabling fill", seconds => {
  const { html, component } = saved({ fill_seconds: seconds, laurel_badge_text: "For the badge" });
  expect(component.props).toEqual({ ...defaults, fill_seconds: seconds, laurel_badge_text: "For the badge" });
  expect(html).toBe(saved({}).html);
});

it.each([
  ["stars_fill", "once", /one by one.*at once/i],
  ["stars_fill", null, /one by one.*at once/i],
  ["fill_seconds", 0.19, /0\.2.*60 seconds/i],
  ["fill_seconds", 60.01, /0\.2.*60 seconds/i],
  ["fill_seconds", "0.8", /0\.2.*60 seconds/i],
  ["fill_seconds", NaN, /0\.2.*60 seconds/i],
  ["laurel_badge_text", 5, /text.*laurel badge|laurel badge.*text/i],
] as const)("identifies an invalid %s (%s) at the saved path", (key, value, message) => {
  expect(validateSectionContent(content({ [key]: value })).errors).toEqual([expect.objectContaining({
    path: `components[0].props.${key}`, message: expect.stringMatching(message),
  })]);
});

it("preserves the exact static star HTML and projection and schedules no motion with the settings absent", () => {
  const { html, component } = saved({ stars: 1 });
  expect(component.props).toEqual({ ...defaults, stars: 1 });
  expect(html).toBe('<div class="lg-question-card"><div data-lg-dyn="Rating" data-lg-dyn-id="badge">' +
    '<div class="lg-dyn-rating" role="img" aria-label="1 out of 5 stars" style="display:flex;align-items:center;gap:var(--lg-space-sm,.75rem)">' +
    '<span data-lg-rating-stars style="display:inline-flex;gap:2px"><span data-lg-rating-star="full" ' +
    'style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:1.5em;height:1.5em;' +
    'border-radius:var(--lg-radius-sm,3px);overflow:hidden;background:var(--lg-dyn-role-success,var(--lg-success))">' +
    '<svg width="50%" height="50%" viewBox="0 0 14 14" style="position:relative" aria-hidden="true">' +
    '<path d="M7 1L8.8 5.1L13 5.6L9.9 8.4L10.8 12.5L7 10.3L3.2 12.5L4.1 8.4L1 5.6L5.2 5.1L7 1Z" ' +
    'fill="var(--lg-dyn-ink-on-success,var(--lg-dyn-role-card_background,var(--lg-card)))"/></svg></span></span></div></div></div>');
  const page = visitor({ stars: 4.5 });
  page.enter();
  expect(page.widths()).toEqual([]);
  expect(page.frames.size).toBe(0);
});
