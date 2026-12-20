import { expect, it } from "vitest";
import { ratingDef } from "../src/public/leadgen/dynamic/l6/rating";
import { renderReviews } from "../src/public/leadgen/dynamic/reviews/render";
import { roleRegistry } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/rating_avatar";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);
const picture = "portrait.png";
const cases = [
  { face: "letter", avatar: { letter: "A" }, review: { name: "Alex" } },
  { face: "picture", avatar: { picture }, review: { name: "Alex", photo: picture } },
  { face: "absent", avatar: undefined, review: {} },
] as const;

function checkHost(part: string, root: MiniNode, face: typeof cases[number]["face"]) {
  const declarations = registry.declareElements(part);
  expect(declarations).toEqual([{ role: "rating_avatar", selector: "[data-lg-rating-avatar]" }]);
  const hosts = root.querySelectorAll(declarations[0]!.selector);
  expect(hosts).toHaveLength(face === "absent" ? 0 : 1);
  for (const other of root.querySelectorAll("img, [data-lg-rating-stars], [data-lg-rating-star], [data-lg-rating-score], [data-lg-review-name]")) {
    expect(hosts).not.toContain(other);
  }
  if (face === "absent") return;
  const host = hosts[0]!;
  expect(host.tagName).toBe("SPAN");
  if (face === "picture") expect(host.querySelector("img")?.getAttribute("src")).toBe("/media/portrait.png");
  else expect(host.textContent).toBe("A");
}

it("declares only the standalone avatar host, alone or alongside stars and a score", () => {
  expect(role).toMatchObject({ label: "Rating avatar", owner: "S3" });
  expect(role.elements).toHaveLength(2);
  for (const { face, avatar } of cases) {
    for (const show of ["avatar", "stars_avatar"]) {
      const root = parseHtml(ratingDef.renderServer!({ props: { show, avatar, score: "5" } }));
      checkHost("part-rating", root, face);
      if (show === "stars_avatar") {
        expect(root.querySelector("[data-lg-rating-star]")).not.toBeNull();
        expect(root.querySelector("[data-lg-rating-score]")?.textContent).toBe("5");
      }
    }
  }
});

it("declares the same avatar host for review initials and photos, separate from the author and stars", () => {
  for (const { face, review } of cases) {
    const root = parseHtml(renderReviews({
      fields: ["photo_letter", "name", "stars"],
      reviews: [{ stars: 5, ...review }],
    }));
    checkHost("part-reviews", root, face);
    expect(root.querySelector("[data-lg-rating-star]")).not.toBeNull();
    if (face !== "absent") expect(root.querySelector("[data-lg-review-name]")?.textContent).toBe("Alex");
  }
});
