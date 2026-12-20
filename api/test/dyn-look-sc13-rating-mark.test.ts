import { expect, it } from "vitest";
import { RATING_STARS, ratingDef } from "../src/public/leadgen/dynamic/l6/rating";
import { renderReviews } from "../src/public/leadgen/dynamic/reviews/render";
import { roleRegistry } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/rating_mark";
import { parseHtml } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);

function checkMarks(part: string, html: string, scores: readonly number[], tag: "SPAN" | "SVG") {
  const declarations = registry.declareElements(part);
  expect(declarations).toEqual([{ role: "rating_mark", selector: "[data-lg-rating-star]" }]);
  const doc = parseHtml(html);
  const groups = doc.querySelectorAll("[data-lg-rating-stars], [data-lg-rating-badge-stars]");
  expect(groups).toHaveLength(scores.length);

  // Identify hosts by position independently of the role selector. Exact node identity
  // excludes groups, nested paths, fill layers, scores and avatars from the matches.
  const matches = declarations.flatMap(({ selector }) => doc.querySelectorAll(selector));
  const hosts = groups.flatMap((group, i) => {
    const stars = scores[i]!;
    expect(group.children).toHaveLength(Math.ceil(stars));
    group.children.forEach((host, j) => {
      expect(host.tagName).toBe(tag);
      expect(host.getAttribute("data-lg-rating-star")).toBe(j < Math.floor(stars) ? "full" : "half");
    });
    return group.children;
  });
  expect(matches).toHaveLength(hosts.length);
  hosts.forEach((host, i) => expect(matches[i]).toBe(host));
  return doc;
}

it("declares each standalone rating mark once, including animated and store badge marks", () => {
  expect(role).toMatchObject({ id: "rating_mark", label: "Rating mark", owner: "S3" });
  expect(role.elements).toHaveLength(2);
  for (const stars of RATING_STARS) {
    for (const stars_fill of [undefined, "one_by_one", "at_once"] as const) {
      const html = ratingDef.renderServer!({ props: {
        stars, show: "stars_avatar", avatar: { letter: "A" }, score: String(stars),
        ...(stars_fill && { stars_fill }),
      } });
      const doc = checkMarks("part-rating", html, [stars], "SPAN");
      expect(doc.querySelectorAll("[data-lg-rating-fill]")).toHaveLength(stars_fill ? Math.ceil(stars) : 0);
      expect(doc.querySelectorAll("[data-lg-rating-score]")).toHaveLength(1);
      expect(doc.querySelectorAll("[data-lg-rating-avatar]")).toHaveLength(1);
    }
  }
  const badges = ratingDef.renderServer!({ props: {
    show: "store_badges", stars: 2.5, store_badges: [{ store: "app_store", score: "2.5" }],
  } });
  checkMarks("part-rating", badges, [2.5], "SPAN");
});

it("declares each boxed or unboxed review mark once across full and fractional ratings", () => {
  const reviews = RATING_STARS.map(stars => ({ stars, name: "A", text: "Sample" }));
  for (const star_style of [undefined, "unboxed"] as const) {
    const html = renderReviews({
      reviews, star_style, star_place: "inline", fields: ["stars", "name", "photo_letter", "text"],
    });
    const doc = checkMarks("part-reviews", html, RATING_STARS, star_style ? "SVG" : "SPAN");
    expect(doc.querySelectorAll("[data-lg-rating-avatar]")).toHaveLength(reviews.length);
    expect(doc.querySelector("[data-lg-rating-stars] path")).not.toBeNull();
  }
  checkMarks("part-reviews", renderReviews({ reviews, stars_shown: false }), [], "SPAN");
});
