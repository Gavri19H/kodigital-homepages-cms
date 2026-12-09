import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { ADD_PART_TYPES, searchParts } from "../src/admin/leadgen/studio/add-part";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { evaluateComponents } from "../src/public/leadgen/runtime/dependencies";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const reviews = [
  { stars: 4.5, text: ' Clear <steps> & "examples".\nThank you! ', name: "Lee & Jo" },
  { stars: 1, text: "Easy to read.", name: "<Sam>" },
  { stars: 5, text: "A helpful review.", name: "Alex" },
];
const part = (props: unknown) => ({ type: "Reviews", question_id: "reviews_one", props });
const errors = (props: unknown) => validateSectionContent({ components: [part(props)] }).errors;

function publish(parts: object[]) {
  const nodes = parseSectionComponents(JSON.stringify({ components: parts }));
  const components = projectSectionComponents(nodes);
  const markup = renderSectionComponents(nodes, getFunnelDesign());
  return { components, markup, config: { sections: [{ components }] } as LeadgenPublicConfig };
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

it("offers a searchable Reviews tile that adds one neutral, valid review", () => {
  const tile = dynLibraryTiles().find(item => item.defaultType === "Reviews");
  expect(tile).toMatchObject({
    lane: "reviews", label: "Reviews", dataName: "testimonials carousel cards slider quotes social proof",
    svg: expect.stringContaining('stroke="currentColor"'),
    defaultProps: { reviews: [{ stars: 5, text: expect.stringMatching(/\S/), name: expect.stringMatching(/\S/) }] },
  });
  const seed = ADD_PART_TYPES["part-reviews"];
  expect(seed?.defaultProps).toEqual(tile!.defaultProps);
  expect(errors(seed!.defaultProps)).toEqual([]);
  expect(searchParts("Reviews")[0]?.entryId).toBe("part-reviews");
});

it("publishes the stored reviews and serves three direct cards in star, text, name order", () => {
  expect(errors({ reviews })).toEqual([]);
  const { components, config, markup } = publish([part({ reviews })]);
  expect(components).toEqual([{ type: "Reviews", question_id: "reviews_one", dyn_id: "reviews_one", props: { reviews } }]);
  expect(usesDynamic(config)).toBe(true);
  expect(dynComponents().find(def => def.type === "Reviews")?.packs).toEqual(["reviews"]);
  expect(packsFor(config).first).toContain("reviews");
  const host = miniDocument(markup).querySelector('[data-lg-dyn="Reviews"]')!;
  expect(host.getAttribute("data-lg-dyn-id")).toBe("reviews_one");
  expect(host.children).toHaveLength(reviews.length);
  for (const [i, row] of reviews.entries()) {
    const card = host.children[i]!;
    const [rating, text, name] = card.children;
    expect(rating?.getAttribute("aria-label")).toBe(row.stars + " out of 5 stars");
    expect(card.querySelectorAll('[data-lg-rating-star="full"]')).toHaveLength(Math.floor(row.stars));
    expect(card.querySelectorAll('[data-lg-rating-star="half"]')).toHaveLength(Number(!Number.isInteger(row.stars)));
    expect(text?.textContent).toBe(row.text);
    expect(name?.textContent).toBe(row.name);
    expect(text?.children).toHaveLength(0);
    expect(name?.children).toHaveLength(0);
  }
  expect(markup).toContain("&lt;steps&gt; &amp; &quot;examples&quot;");
  expect(markup).toContain("&lt;Sam&gt;");
  expect(markup).toContain("--lg-dyn-role-card_background");
  expect(markup).toContain("--lg-radius-lg");
  expect(markup).toContain("--lg-space-md");
});

it("accepts half-star increments and the inclusive row, text and name limits", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({
    stars: 1 + (i % 9) / 2, text: "🌿".repeat(1000), name: "🌱".repeat(80),
  }));
  expect(errors({ reviews: rows })).toEqual([]);
});

it("requires a list with at least one review and identifies the first row over the limit", () => {
  for (const value of [undefined, null, {}, []]) {
    expect(errors({ reviews: value })).toContainEqual(expect.objectContaining({
      path: "components[0].props.reviews", message: expect.stringMatching(/1.*review/i),
    }));
  }
  expect(errors({ reviews: Array(51).fill(reviews[0]) })).toContainEqual(expect.objectContaining({
    message: expect.stringMatching(/review 51.*50/i),
  }));
});

it.each([
  ["missing row", null, ""],
  ["missing stars", { text: "Words", name: "Lee" }, ".stars"],
  ["star string", { ...reviews[0], stars: "4.5" }, ".stars"],
  ["too few stars", { ...reviews[0], stars: 0.5 }, ".stars"],
  ["too many stars", { ...reviews[0], stars: 5.5 }, ".stars"],
  ["quarter stars", { ...reviews[0], stars: 3.25 }, ".stars"],
  ["missing text", { stars: 5, name: "Lee" }, ".text"],
  ["blank text", { ...reviews[0], text: " \n " }, ".text"],
  ["long text", { ...reviews[0], text: "a".repeat(1001) }, ".text"],
  ["missing name", { stars: 3, text: "Words" }, ".name"],
  ["blank name", { ...reviews[0], name: "  " }, ".name"],
  ["long name", { ...reviews[0], name: "a".repeat(81) }, ".name"],
  ["unknown field", { ...reviews[0], badgeColour: "red" }, ".badgeColour"],
] as const)("identifies review 2 and its field for %s", (_label, row, field) => {
  expect(errors({ reviews: [reviews[0], row] })).toContainEqual(expect.objectContaining({
    path: "components[0].props.reviews[1]" + field, message: expect.stringMatching(/review 2\b/i),
  }));
});

it("rejects unknown part settings and leaves review rows free of deck settings", () => {
  expect(errors({ reviews, unknown: true })).toContainEqual(expect.objectContaining({
    path: "components[0].props.unknown", message: expect.stringContaining("unknown"),
  }));
  expect(errors({ reviews: [{ ...reviews[0], pause_while_touched: true }] })).toContainEqual(expect.objectContaining({
    path: "components[0].props.reviews[0].pause_while_touched", message: expect.stringMatching(/review 1/i),
  }));
});

it("uses the real Reviews pack and visibility pass to hide and reveal the whole part", async () => {
  const conditional = { when: "__device", op: "eq", value: "phone" };
  const node = { ...part({ reviews }), conditional };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { components, markup } = publish([node]);
  expect(components[0]?.conditional).toEqual(conditional);
  const doc = miniDocument("<section>" + markup + "</section>");
  const section = doc.querySelector("section")!;
  const host = section.querySelector('[data-lg-dyn="Reviews"]')!;
  const register = vi.fn<(lane: string, hooks: { renderComponent(comp: object, host: MiniNode): boolean }) => void>();
  vi.stubGlobal("window", { __LG_DYN__: { register } });
  vi.stubGlobal("__LG_DYN__", true);
  await vi.importActual("../src/public/leadgen/dynamic/reviews/client/pack");
  expect(register).toHaveBeenCalledWith("reviews", expect.objectContaining({ renderComponent: expect.any(Function) }));
  const hooks = register.mock.calls[0]![1];
  expect(hooks.renderComponent({ ...components[0], type: "Rating" }, host)).toBe(false);
  expect(host.hasAttribute("data-lg-node")).toBe(false);
  expect(hooks.renderComponent(components[0]!, host)).toBe(true);
  expect(host.getAttribute("data-lg-node")).toBe("reviews_one");
  const { applyComponentVisibility } = await vi.importActual<{
    applyComponentVisibility(section: MiniNode, visibility: ReturnType<typeof evaluateComponents>["components"]): void;
  }>("../src/public/leadgen/runtime/render");
  for (const device of ["desktop", "phone", "desktop"]) {
    applyComponentVisibility(section, evaluateComponents(components, { __device: device }).components);
    expect(host.hidden).toBe(device !== "phone");
  }
});

it("preserves ordinary section validation, projection, and served markup with the pack absent", () => {
  const parts = [{ type: "TextBlock", question_id: "ordinary", props: { role: "body", text: "Intro" } }];
  const validation = validateSectionContent({ components: parts });
  expect(validation.ok).toBe(true);
  const enabled = publish(parts);
  expect(usesDynamic(enabled.config)).toBe(false);
  expect(packsFor(enabled.config)).toEqual({ first: [], later: [] });
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(validateSectionContent({ components: parts })).toEqual(validation);
  const classic = publish(parts);
  expect(JSON.stringify(enabled.components)).toBe(JSON.stringify(classic.components));
  expect(enabled.markup).toBe(classic.markup);
});
