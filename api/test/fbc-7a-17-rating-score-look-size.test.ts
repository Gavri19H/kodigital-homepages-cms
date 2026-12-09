import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument, parseHtml } from "./helpers/mini-dom";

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
const catalogueLine = "Over 151,000 5-star ratings from happy members 😍";
const scoreSelector = "[data-lg-rating-score]";
const lineSelector = "[data-lg-rating-line]";

function publish(props: Record<string, unknown>) {
  const section = content(props);
  expect(validateSectionContent(section).errors).toEqual([]);
  const nodes = parseSectionComponents(JSON.stringify(section));
  const [component] = projectSectionComponents(nodes);
  const html = renderSectionComponents(nodes, getFunnelDesign());
  return { component: component!, html, rating: parseHtml(html).querySelector(".lg-dyn-rating")! };
}

it.each(["stars", "stars_avatar"])("places the escaped score after the %s and the muted line below the row", show => {
  const props = {
    stars: 4.5, colour: "accent", show, ...(show === "stars_avatar" && { avatar: { letter: "A" } }),
    score: "<4 & 5>", line_under_stars: "Top <members> & friends 😍",
  };
  const { component, html, rating } = publish(props);
  expect(component.props).toEqual(props);
  expect(rating.getAttribute("aria-label")).toBe("4.5 out of 5 stars");
  expect(rating.querySelectorAll(scoreSelector)).toHaveLength(1);
  expect(rating.querySelectorAll(lineSelector)).toHaveLength(1);
  const score = rating.querySelector(scoreSelector)!;
  const line = rating.querySelector(lineSelector)!;
  expect(score.textContent).toBe(props.score);
  expect(line.textContent).toBe(props.line_under_stars);
  expect(html).toContain("&lt;4 &amp; 5&gt;");
  expect(html).toContain("Top &lt;members&gt; &amp; friends 😍");
  expect(score.closest('[role="img"]')).toBeNull();
  expect(line.closest('[role="img"]')).toBeNull();
  expect(line.getAttribute("style")).toContain("--lg-dyn-role-text_muted");
  const stars = rating.querySelector("[data-lg-rating-stars]")!;
  expect(score.parentNode).toBe(stars.parentNode);
  expect(score.parentNode!.children.indexOf(score)).toBeGreaterThan(score.parentNode!.children.indexOf(stars));
  expect(line.parentNode!.getAttribute("style")).toContain("flex-direction:column");
  expect(html.indexOf("data-lg-rating-line")).toBeGreaterThan(html.indexOf("data-lg-rating-score"));
});

it("puts the score inside the laurel and keeps the line below the whole badge", () => {
  const { rating } = publish({ show: "laurel", laurel_badge_text: "#1 app", score: "4.8", line_under_stars: catalogueLine });
  const badge = rating.querySelector("[data-lg-rating-laurel]")!;
  expect(rating.querySelectorAll(scoreSelector)).toHaveLength(1);
  expect(badge.querySelector(scoreSelector)!.textContent).toBe("4.8");
  expect(badge.querySelector("[data-lg-rating-laurel-text]")!.textContent).toBe("#1 app");
  expect(badge.querySelector(lineSelector)).toBeNull();
  expect(rating.querySelector(lineSelector)!.textContent).toBe(catalogueLine);
  expect(rating.getAttribute("aria-label")).toBe("5 out of 5 stars");
});

it.each([["left", "flex-start"], ["centre", "center"]])("stacks the big score, stars and line with %s alignment", (alignment, alignItems) => {
  const props = { show: "big_score", score: "4.8", line_under_stars: catalogueLine, alignment };
  const { component, rating } = publish(props);
  expect(component.props).toEqual({ ...defaults, ...props });
  expect(rating.querySelector("[data-lg-rating-avatar]")).toBeNull();
  expect(rating.getAttribute("aria-label")).toBe("5 out of 5 stars");
  const score = rating.querySelector(scoreSelector)!;
  const stars = rating.querySelector("[data-lg-rating-stars]")!;
  const line = rating.querySelector(lineSelector)!;
  expect(rating.children).toEqual([score, stars, line]);
  expect(rating.getAttribute("style")).toContain("flex-direction:column");
  expect(rating.getAttribute("style")).toContain("align-items:" + alignItems);
  expect(score.textContent).toBe("4.8");
  expect(score.getAttribute("style")).toMatch(/font-size:[2-9][.\d]*em/);
  expect(stars.querySelectorAll("[data-lg-rating-star]")).toHaveLength(5);
  expect(line.textContent).toBe(catalogueLine);
});

it.each([{}, { score: "", line_under_stars: "" }, { score: "  ", line_under_stars: catalogueLine }])(
  "uses the stars look when Big score has no visible score (%j)", props => {
    const { component, html, rating } = publish({ ...props, show: "big_score" });
    expect(component.props).toMatchObject({ show: "big_score" });
    expect(rating.querySelector(scoreSelector)).toBeNull();
    expect(rating.querySelector(lineSelector)?.textContent).toBe(props.line_under_stars || undefined);
    expect(html).toBe(publish({ line_under_stars: props.line_under_stars ?? "", show: "stars" }).html);
    if (!props.line_under_stars) expect(html).toBe(publish({}).html);
  },
);

it.each([{}, { stars: 3.5, score: "4.8", line_under_stars: catalogueLine, size: "large", stars_fill: "at_once" }])(
  "uses exactly the stars look for Store badges without a badges table (%j)", props => {
    const { component, html } = publish({ ...props, show: "store_badges" });
    expect(component.props).toEqual({ ...defaults, ...props, show: "store_badges" });
    expect(html).toBe(publish({ ...props, show: "stars" }).html);
  },
);

it("keeps Avatar only free of stars and places the optional line under the avatar", () => {
  const { rating } = publish({ show: "avatar", avatar: { letter: "E" }, score: "4.8", line_under_stars: "Rated by Eve" });
  expect(rating.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("E");
  expect(rating.querySelector("[data-lg-rating-stars]")).toBeNull();
  expect(rating.querySelector(scoreSelector)).toBeNull();
  expect(rating.querySelector(lineSelector)!.textContent).toBe("Rated by Eve");
});

it.each(["small", "medium", "large"])("scales the stars, avatar, score and wreath together at size %s", size => {
  for (const show of ["stars_avatar", "laurel", "big_score"]) {
    const props = { show, score: "4.8", avatar: { picture: "faces/jo.webp" } };
    const { component, html, rating } = publish({ ...props, size });
    expect(component.props).toEqual({ ...defaults, ...props, size });
    const scale = Number(rating.getAttribute("style")!.match(/font-size:([\d.]+)em/)?.[1] ?? 1);
    if (size === "small") expect(scale).toBeLessThan(1);
    if (size === "large") expect(scale).toBeGreaterThan(1);
    if (size === "medium") expect(html).toBe(publish(props).html);
    expect(rating.querySelector("[data-lg-rating-star]")!.getAttribute("style")).toContain("width:1.5em;height:1.5em");
    expect(rating.querySelector(scoreSelector)!.getAttribute("style")).not.toMatch(/font-size:[\d.]+(?:px|rem)/);
    if (show === "stars_avatar") {
      expect(rating.querySelector("[data-lg-rating-avatar]")!.getAttribute("style")).toContain("width:2.5em;height:2.5em");
    }
    if (show === "laurel") expect(rating.querySelector("[data-lg-rating-laurel] svg")!.getAttribute("height")).toBe("2.75em");
  }
});

it("fills picked score and line values through the L1 pack and refreshes both as text", () => {
  const dyn = { vars: { spans: { s1: { var: "answer:score" }, s2: { var: "answer:name" } } } };
  const { component, html } = publish({ show: "big_score", score: "{{v:s1}}", line_under_stars: "Rated by {{v:s2}}", dyn });
  expect(component.dyn).toEqual(dyn);
  const document = miniDocument(`<html><body><section>${html}</section></body></html>`);
  const host = document.querySelector('[data-lg-dyn="Rating"]')!;
  const values = new Map<string, string>([["answer:score", "4.8"], ["answer:name", "A & B"]]);
  const register = vi.fn<(lane: string, hooks: Record<string, (...args: unknown[]) => unknown>) => void>();
  runInNewContext(LG_DYN_PACKS.l1!.js, {
    window: { __LG_DYN__: { register, vars: (ref: string) => values.get(ref) } },
    document, Element: MiniNode, Node: { TEXT_NODE: 3 },
  });
  const hooks = register.mock.calls.find(([lane]) => lane === "l1")![1];
  hooks.decorateComponent!(component, host);
  const score = host.querySelector(scoreSelector)!;
  const line = host.querySelector(lineSelector)!;
  expect(score.querySelector('[data-lg-var="answer:score"]')!.textContent).toBe("4.8");
  expect(line.textContent).toBe("Rated by A & B");
  values.set("answer:score", "4.9");
  values.set("answer:name", "<Team>");
  hooks.screenEnter!();
  expect(score.textContent).toBe("4.9");
  expect(line.textContent).toBe("Rated by <Team>");
  expect(line.querySelector("team")).toBeNull();
});

it("accepts 12 score characters and 120 line characters, including supplementary Unicode characters", () => {
  const props = { score: "😍".repeat(12), line_under_stars: "a".repeat(119) + "😍" };
  expect(publish(props).component.props).toEqual({ ...defaults, ...props });
});

it.each([
  ["score", "1".repeat(13), /12 characters/i], ["score", 4.8, /text|12 characters/i],
  ["line_under_stars", "x".repeat(121), /120 characters/i], ["line_under_stars", null, /text|120 characters/i],
  ["size", 3, /small.*medium.*large/i], ["size", "huge", /small.*medium.*large/i],
  ["show", "ribbon", /look/i],
] as const)("rejects invalid %s (%s) at its saved path", (key, value, message) => {
  expect(validateSectionContent(content({ [key]: value })).errors).toEqual([expect.objectContaining({
    path: `components[0].props.${key}`, message: expect.stringMatching(message),
  })]);
});

it("preserves the published props and exact HTML of an existing centred avatar rating", () => {
  const props = { show: "avatar", alignment: "centre", avatar: { letter: "J" } };
  const { component, html } = publish(props);
  expect(component.props).toEqual({ ...defaults, ...props });
  expect(html).toBe('<div class="lg-question-card"><div data-lg-dyn="Rating" data-lg-dyn-id="badge">' +
    '<div class="lg-dyn-rating" style="display:flex;align-items:center;gap:var(--lg-space-sm,.75rem);justify-content:center">' +
    '<span data-lg-rating-avatar aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;' +
    'flex:none;width:2.5em;height:2.5em;border-radius:var(--lg-radius-full,50%);' +
    'background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)));' +
    'color:var(--lg-dyn-ink-on-wash,var(--lg-dyn-role-text_primary,var(--lg-text)));font-weight:700;line-height:1">J</span></div></div></div>');
});
