// G-J5: a generic Rating part. Star squares (1-5, halves) in the theme's
// success or accent colour, an optional round letter avatar from a typed or
// picked initial, usable inside a slides container. The theme sets the look.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { projectRatingProps, ratingDef, renderRating, validateRatingProps } from "../src/public/leadgen/dynamic/l6/rating";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

ensureDynamicRegistered();

const stars = (html: string) => parseHtml(html).querySelectorAll("[data-lg-rating-star]").map(el => el.getAttribute("data-lg-rating-star"));

it("draws N star squares with a half square for .5, in the picked theme colour and no fixed colours", () => {
  const four = renderRating(projectRatingProps({ stars: 4.5, colour: "success", show: "stars" }));
  expect(stars(four)).toEqual(["full", "full", "full", "full", "half"]);
  expect(four).toContain("var(--lg-dyn-role-success,var(--lg-success))");
  expect(four).toContain('role="img" aria-label="4.5 out of 5 stars"');
  expect(four).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|white/i);
  const three = renderRating(projectRatingProps({ stars: 3, colour: "accent", show: "stars" }));
  expect(stars(three)).toEqual(["full", "full", "full"]);
  expect(three).toContain("var(--lg-dyn-role-accent,var(--lg-accent))");
  expect(three).not.toContain("--lg-dyn-role-success");
});

it("shows a round letter avatar beside the stars or alone, from a typed letter", () => {
  const both = parseHtml(renderRating(projectRatingProps({ stars: 5, show: "stars_avatar", avatar: { letter: "<s" } })));
  const avatar = both.querySelector("[data-lg-rating-avatar]")!;
  expect(avatar.textContent).toBe("<s");
  expect(avatar.getAttribute("style")).toContain("border-radius:var(--lg-radius-full,50%)");
  expect(both.querySelectorAll("[data-lg-rating-star]")).toHaveLength(5);
  const alone = parseHtml(renderRating(projectRatingProps({ stars: 5, show: "avatar", avatar: { letter: "T" } })));
  expect(alone.querySelectorAll("[data-lg-rating-star]")).toHaveLength(0);
  expect(alone.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("T");
  const hidden = renderRating(projectRatingProps({ stars: 5, show: "stars", avatar: { letter: "T" } }));
  expect(hidden).not.toContain("data-lg-rating-avatar");
});

it("accepts only picked values and reports each invalid setting at its field", () => {
  expect(validateRatingProps({ stars: 5, colour: "success", show: "stars" })).toEqual([]);
  expect(validateRatingProps({ stars: 2.5, colour: "accent", show: "stars_avatar", avatar: { var: "answer:name" } })).toEqual([]);
  const paths = (props: unknown) => validateRatingProps(props).map(issue => issue.path);
  expect(paths({ stars: 6 })).toEqual(["props.stars"]);
  expect(paths({ stars: 0.5 })).toEqual(["props.stars"]);
  expect(paths({ stars: 4.25 })).toEqual(["props.stars"]);
  expect(paths({ colour: "#00b67a" })).toEqual(["props.colour"]);
  expect(paths({ show: "avatar" })).toEqual(["props.avatar"]);
  expect(paths({ show: "avatar", avatar: { letter: "abc" } })).toEqual(["props.avatar.letter"]);
  expect(paths({ show: "avatar", avatar: { letter: "A", var: "answer:name" } })).toEqual(["props.avatar"]);
  expect(paths({ show: "avatar", avatar: { var: "name" } })).toEqual(["props.avatar.var"]);
  expect(paths({ size: 3 })).toEqual(["props.size"]);
});

it("is a library part that saves, publishes and renders inside a slides container with its own pack", () => {
  expect(dynLibraryTiles().find(tile => tile.defaultType === "Rating")).toMatchObject({ label: "Rating", lane: "l6" });
  const review = (n: number) => ({ type: "Rating", question_id: `stars_${n}`, props: { stars: 5, colour: "success", show: "stars" } });
  const slides = {
    type: "Stack", question_id: "reviews",
    children: [review(1), { type: "TextBlock", question_id: "quote_1", props: { text: "Great plan" } },
      { type: "Rating", question_id: "who_1", props: { stars: 5, show: "avatar", avatar: { letter: "S" } } }],
    props: { dyn: { show_as: { mode: "slides", continue_through: true } } },
  };
  expect(validateSectionContent({ components: [slides] }).errors).toEqual([]);
  const markup = renderSectionComponents([slides] as never, getFunnelDesign());
  const doc = parseHtml(markup);
  const parts = doc.querySelectorAll('[data-lg-dyn="Rating"]');
  expect(parts).toHaveLength(2);
  expect(parts[0]!.querySelectorAll("[data-lg-rating-star]")).toHaveLength(5);
  expect(parts[1]!.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("S");
  expect(toPublicComponent(review(1)).props).toEqual({ stars: 5, colour: "success", show: "stars" });
  const published = projectSectionComponents([slides] as never);
  expect(published.filter(part => part.type === "Rating").map(part => part.props))
    .toEqual([review(1).props, { stars: 5, colour: "success", show: "avatar", avatar: { letter: "S" } }]);
  const config = { sections: [{ components: published }] } as unknown as LeadgenPublicConfig;
  expect(packsFor(config).first).toEqual(expect.arrayContaining(["l1", "l6-rating"]));
  expect(ratingDef.packs).toEqual(["l1", "l6-rating"]);
});

it("fills the avatar with the first letter of a picked answer and follows later answers", () => {
  const doc = miniDocument('<html><body><section></section></body></html>');
  const values = new Map<string, unknown>([["answer:name", "sarah"]]);
  const register = vi.fn<(lane: string, hooks: Record<string, (...args: unknown[]) => unknown>) => void>();
  const context = createContext({ window: { __LG_DYN__: { register, vars: (ref: string) => values.get(ref), emit: vi.fn() } }, document: doc });
  runInContext(LG_DYN_PACKS["l6-rating"]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const props = projectRatingProps({ stars: 4, show: "stars_avatar", avatar: { var: "answer:name" } });
  const host = doc.querySelector("section")!.appendChild(doc.createElement("div"));
  host.innerHTML = renderRating(props);
  expect(host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("");
  expect(hooks.renderComponent!({ type: "Visual", props: {} }, host)).toBe(false);
  expect(hooks.renderComponent!({ type: "Rating", props }, host)).toBe(true);
  expect(host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("S");
  values.set("answer:name", " jo");
  hooks.answer!("name", " jo");
  expect(host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("J");
  values.delete("answer:name");
  hooks.screenEnter!(0, {}, host);
  expect(host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("");
});

it("edits stars, colour, show and the avatar letter or variable in the Studio, all picked except the typed letter", () => {
  const document = miniDocument(`<body><main data-lg-quote-id="17"><aside id="lg-studio-inspector"><div data-studio-panel="content">
    ${studioDynInspectorPanels().content}</div></aside></main></body>`);
  const root = document.querySelector('[data-dyn-group="l6_rating"]')!;
  expect(root).toBeTruthy();
  for (const key of ["stars", "colour", "show"]) expect(root.querySelector(`#lg-l6-rating-${key}`)!.tagName).toBe("SELECT");
  expect(root.querySelector("#lg-l6-rating-stars")!.querySelectorAll("option").map(el => el.getAttribute("value")))
    .toEqual(["1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5"]);
  const client = runInNewContext(`(function () {
    ${studioDynClient()!.script}
    return { populate: populateDynGroups, collect: collectDynGroups };
  }())`, {
    document, window: { location: new URL("https://studio.example/admin") }, URLSearchParams, Event, fetch: vi.fn(),
    state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone, MutationObserver: class { observe() {} disconnect() {} },
    cleanupEmpty: () => {}, console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  }) as { populate(node: unknown, tab: string): void; collect(node: unknown): void };
  const picked = root.querySelector("#lg-l6-rating-var")!;
  Object.assign(picked, { dispatchEvent: (event: Event) => !picked.fire(event.type).defaultPrevented });
  const node = { type: "Rating", props: { stars: 4.5, colour: "accent", show: "stars_avatar", avatar: { var: "answer:name" } } };
  client.populate(node, "content");
  const field = (key: string) => root.querySelector(`#lg-l6-rating-${key}`)!;
  expect(field("stars").value).toBe("4.5");
  expect(field("colour").value).toBe("accent");
  expect(field("show").value).toBe("stars_avatar");
  expect(field("letter").disabled).toBe(true);
  expect(root.querySelector("[data-l6-rating-help]")!.textContent).toContain("answer:name");
  root.querySelector("[data-l6-rating-clear]")!.click();
  field("letter").value = "M";
  field("letter").fire("input");
  field("stars").value = "3";
  field("stars").fire("change");
  expect(node.props).toEqual({ stars: 3, colour: "accent", show: "stars_avatar", avatar: { letter: "M" } });
  expect(validateRatingProps(node.props)).toEqual([]);
});
