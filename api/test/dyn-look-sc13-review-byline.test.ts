import { expect, it } from "vitest";
import { renderReviews } from "../src/public/leadgen/dynamic/reviews/render";
import { roleRegistry } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/review_byline";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);
const declarations = registry.declareElements("part-reviews");
const review = { name: "Alex", text: "Sample review", stars: 4.5 } as const;

function bylines(root: MiniNode) {
  return declarations.flatMap(({ selector }) => root.querySelectorAll(selector));
}

it("addresses the author once as a separate caption or a span grouped with the avatar or inline stars", () => {
  expect(role).toMatchObject({ id: "review_byline", label: "Review byline", owner: "S4" });
  expect(role.elements).toHaveLength(1);
  expect(declarations).toEqual([{ role: "review_byline", selector: "[data-lg-review-name]" }]);

  for (const name_place of ["under_text", "above_photo"] as const) {
    for (const star_place of [undefined, "inline"] as const) {
      const root = parseHtml(renderReviews({
        reviews: [review], fields: ["name", "text", "photo_letter", "stars"], name_place, star_place,
      }));
      const caption = root.querySelector("figcaption")!;
      const grouped = name_place === "above_photo" || star_place === "inline";
      const matches = bylines(root);
      expect(matches).toHaveLength(1);
      expect(matches[0]!.textContent).toBe(review.name);
      expect(matches[0]!.tagName).toBe(grouped ? "SPAN" : "FIGCAPTION");
      expect(grouped ? matches[0]!.parentNode : matches[0]).toBe(caption);
      expect(!!caption.querySelector("[data-lg-rating-avatar]")).toBe(grouped);
      expect(!!caption.querySelector("[data-lg-rating-stars]")).toBe(star_place === "inline");
    }
  }
});

it("excludes body, avatar, stars and metadata even when a review has no name", () => {
  const details = { text: review.text, stars: review.stars, photo: "portrait.png", date: "June", country: "Canada", verified: true };
  const root = parseHtml(renderReviews({
    reviews: [{ ...details, name: review.name }, details],
    fields: ["text", "name", "photo_letter", "stars", "date", "country", "verified_tag"],
  }));
  const cards = root.querySelectorAll("[data-lg-review-card]");
  expect(cards).toHaveLength(2);
  const matches = bylines(root);
  expect(matches).toHaveLength(1);
  expect(matches[0]!.tagName).toBe("SPAN");
  expect(matches[0]!.parentNode).toBe(cards[0]);
  expect(matches[0]!.textContent).toBe(review.name);
  expect(bylines(cards[1]!)).toHaveLength(0);
  for (const selector of [
    "[data-lg-review-text]", "[data-lg-rating-avatar]", "[data-lg-rating-stars]",
    "[data-lg-review-date]", "[data-lg-review-country]", "[data-lg-review-verified]",
  ]) {
    const others = root.querySelectorAll(selector);
    expect(others).toHaveLength(2);
    for (const other of others) expect(matches).not.toContain(other);
  }
});
