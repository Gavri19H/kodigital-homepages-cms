import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { miniDocument } from "./helpers/mini-dom";

const originalRows = [
  { stars: 4.5, text: "Walk & stretch <daily>.", name: "Élise" },
  { stars: 2, text: "Easy to follow.", name: "Jo" },
];
const fullRow = {
  ...originalRows[0]!, photo: 'reviews/Élise & "Jo".png', date: "9 <Dec>", country: "Trinidad & Tobago", verified: true,
};
const displayOrder = ["photo_letter", "stars", "text", "name", "date", "country", "verified_tag"];

function publish(props: { reviews: unknown[]; fields?: unknown }) {
  const content = { components: [{ type: "Reviews", question_id: "walk_fit", props }] };
  const errors = validateSectionContent(content).errors;
  const nodes = parseSectionComponents(JSON.stringify(content));
  const components = projectSectionComponents(nodes);
  const html = renderSectionComponents(nodes, getFunnelDesign());
  return { errors, components, html, cards: miniDocument(html).querySelectorAll("[data-lg-review-card]") };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("matches the L7a-22 projection and served bytes for the same stored Reviews node", () => {
  const { errors, components, html } = publish({ reviews: originalRows });
  expect(errors).toEqual([]);
  // Captured from projectSectionComponents and renderSectionComponents at 64d9cbf1.
  expect(JSON.stringify(components)).toBe(JSON.stringify([{
    type: "Reviews", question_id: "walk_fit", props: { reviews: originalRows }, dyn_id: "walk_fit",
  }]));
  expect(createHash("sha256").update(html).digest("hex")).toBe("2e40294116cdbf7740745a9249a224e6af88b3432091fce3c542a5f3913e3ef6");
});

it("draws all seven fields in card order even when the stored selection is reversed", () => {
  const props = { reviews: [fullRow], fields: [...displayOrder].reverse() };
  const { errors, components, cards } = publish(props);
  expect(errors).toEqual([]);
  expect(components[0]?.props).toEqual(props);
  expect(cards[0]!.children).toHaveLength(7);
  const [avatar, stars, text, name, date, country, verified] = cards[0]!.children;
  expect(avatar!.querySelector("img")?.getAttribute("src")).toBe('/media/reviews/Élise & "Jo".png');
  expect(avatar!.textContent).toBe("");
  expect(stars!.getAttribute("aria-label")).toBe("4.5 out of 5 stars");
  expect([text, name, date, country].map(node => node!.textContent)).toEqual([
    fullRow.text, fullRow.name, fullRow.date, fullRow.country,
  ]);
  expect(date!.children).toHaveLength(0);
  expect(verified!.getAttribute("aria-label")).toBe("Verified");
  expect(verified!.textContent).toContain("✓");
});

it("can show any one field by itself", () => {
  const all = publish({ reviews: [fullRow], fields: displayOrder }).cards[0]!;
  for (const [index, field] of displayOrder.entries()) {
    const { errors, cards } = publish({ reviews: [fullRow], fields: [field] });
    expect(errors, field).toEqual([]);
    expect(cards[0]!.children, field).toHaveLength(1);
    const only = cards[0]!.children[0]!;
    expect(only.innerHTML).toBe(all.children[index]!.innerHTML);
    expect(only.getAttribute("aria-label")).toBe(all.children[index]!.getAttribute("aria-label"));
  }
});

it("keeps saved metadata when the field picker is absent and draws the original three fields", () => {
  const props = { reviews: [fullRow, { ...originalRows[1]!, verified: false }] };
  const { errors, components, html } = publish(props);
  expect(errors).toEqual([]);
  expect(components[0]?.props).toEqual(props);
  expect(html).toBe(publish({ reviews: originalRows }).html);
});

it("uses the first character of a name without a photo in the round Rating avatar", () => {
  const reviews = ["  élise ", "🌿 Walk"].map(name => ({ ...originalRows[0]!, name }));
  const { errors, cards } = publish({ reviews, fields: ["photo_letter"] });
  expect(errors).toEqual([]);
  expect(cards.map(card => card.textContent)).toEqual(["É", "🌿"]);
  for (const card of cards) {
    expect(card.querySelector("img")).toBeNull();
    const style = card.querySelector("[data-lg-rating-avatar]")?.getAttribute("style");
    expect(style).toContain("--lg-radius-full");
    expect(style).toContain("--lg-dyn-role-surface_wash");
    expect(style).toContain("--lg-dyn-role-text_primary");
  }
});

it("leaves no slots for missing metadata and falls back to the review text only when needed", () => {
  const reviews = [fullRow, { ...originalRows[1]!, date: "  ", country: "", verified: false }, originalRows[0]!];
  const { errors, cards } = publish({ reviews, fields: ["country", "verified_tag", "date"] });
  expect(errors).toEqual([]);
  expect(cards.map(card => card.children.map(child => child.textContent))).toEqual([
    [fullRow.date, fullRow.country, "✓"], [originalRows[1]!.text], [originalRows[0]!.text],
  ]);
  expect(cards[1]!.querySelector("[data-lg-review-text]")).toBeTruthy();
});

it("falls back to the name on an incomplete stored row with no text", () => {
  for (const row of [{ stars: 4, name: "Jo" }, { stars: 4, text: "  ", name: "Jo" }]) {
    const { cards } = publish({ reviews: [row], fields: ["text", "date"] });
    expect(cards).toHaveLength(1);
    expect(cards[0]!.children).toHaveLength(1);
    expect(cards[0]!.querySelector("[data-lg-review-name]")?.textContent).toBe("Jo");
  }
});

it("omits the avatar entirely when an incomplete stored row has neither photo nor name", () => {
  const { cards } = publish({ reviews: [{ stars: 3 }, { stars: 4, text: "A quiet walk." }], fields: ["photo_letter", "text"] });
  expect(cards).toHaveLength(1);
  expect(cards[0]!.getAttribute("style")).not.toContain("margin-block-start");
  expect(cards[0]!.children).toHaveLength(1);
  expect(cards[0]!.querySelector("[data-lg-review-text]")?.textContent).toBe("A quiet walk.");
});

it("rejects empty, malformed, unknown and duplicate field choices with a picker message", () => {
  for (const fields of [[], null, true, 1, "stars", {}, [null], [["name"]], ["Stars"], ["name", "other"], ["text", "text"]]) {
    const { errors, components } = publish({ reviews: originalRows, fields });
    expect(errors, JSON.stringify(fields)).toContainEqual(expect.objectContaining({
      path: expect.stringMatching(/^components\[0\]\.props\.fields\b/),
      message: expect.stringMatching(/choose|select|pick|at least one|only once/i),
    }));
    expect(components[0]?.props).not.toHaveProperty("fields");
  }
});

it("accepts the media-key and Unicode date and country limits and preserves an explicit false tag", () => {
  const row = { ...fullRow, photo: "a".repeat(300), date: "🌿".repeat(40), country: "🌱".repeat(80), verified: false };
  const props = { reviews: [row], fields: ["date", "country", "verified_tag"] };
  const { errors, components, cards } = publish(props);
  expect(errors).toEqual([]);
  expect(components[0]?.props).toEqual(props);
  expect(cards[0]!.children.map(child => child.textContent)).toEqual([row.date, row.country]);
});

it("identifies the review with an invalid photo and never serves that key as an image", () => {
  const badKeys = [
    "", null, 7, MEDIA_PENDING_REF, "p".repeat(301), " p.png", "p.png ", "https://example.test/p.png", "data:photo",
    "p.png?v=1", "p.png#top", "p\\p.png", "/p.png", "p//p.png", "p/", ".", "a/./p", "..", "a/../p",
  ];
  for (const photo of badKeys) {
    const { errors, cards } = publish({ reviews: [fullRow, { ...originalRows[1]!, photo }], fields: ["photo_letter"] });
    expect(errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.reviews[1].photo", message: expect.stringMatching(/review 2/i),
    }));
    expect(errors.find(error => error.path.endsWith(".photo"))?.message).toMatch(/media library/i);
    expect(cards[1]!.querySelector("img")).toBeNull();
    expect(cards[1]!.textContent).toBe("J");
  }
});

it("names the row and field for overlong or mistyped dates, countries and verified tags", () => {
  for (const [field, value] of [
    ["date", "🌿".repeat(41)], ["date", 9], ["country", "🌱".repeat(81)], ["country", null],
    ["verified", "true"], ["verified", 1], ["verified", null],
  ] as const) {
    const { errors } = publish({ reviews: [fullRow, { ...originalRows[1]!, [field]: value }] });
    const issue = errors.find(error => error.path === "components[0].props.reviews[1]." + field);
    expect(issue?.message).toMatch(/review 2\b/i);
    expect(issue?.message.toLowerCase()).toContain(field);
    expect(issue?.message).not.toMatch(/no field named/i);
  }
});
