import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type LeadgenComponentNode, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderCardPanel } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { KEYS_6A } from "../src/public/leadgen/dynamic/keys/6a";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import liveSections from "./fixtures/fbc-8a-live-sections.json";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const base = getFunnelDesign();

function card(background?: string): LeadgenComponentNode {
  return { type: "CardPanel", question_id: "card", ...(background === undefined ? {} : { props: { background } }) };
}

it("accepts Outline only on a Card", () => {
  expect(validateSectionContent({ components: [card("outline")] })).toStrictEqual({
    ok: true, errors: [], warnings: [],
  });
});

it("refuses an unknown Card background and lists Outline only among the choices", () => {
  const { errors } = validateSectionContent({ components: [card("bogus")] });
  expect(errors).toEqual([{
    code: "container_prop_invalid",
    path: "components[0].props.background",
    message: expect.stringContaining("Card background, Soft fill, Faint fill, Transparent or Outline only"),
  }]);
});

it("refuses outline on a Stack and lists its original four choices", () => {
  const stack = { type: "Stack", question_id: "stack", props: { background: "outline" } };
  expect(validateSectionContent({ components: [stack] }).errors).toEqual([{
    code: "container_prop_invalid",
    path: "components[0].props.background",
    message: "'Background' on the Stack must be one of: Card background, Soft fill, Faint fill or Transparent. Pick one of those.",
  }]);
});

// Full renderCardPanel strings captured at 5ce78672 before adding outline.
const defaultCardHtml = '<div class="lg-card-panel" data-component-type="CardPanel" data-question-id="card" data-width="full" style="max-width:100%;background:#FFFFFF;box-shadow:0 4px 8px rgba(27,58,92,.06);border-radius:14px;padding:24px 20px"></div>';
it.each([
  [undefined, defaultCardHtml],
  ["card", defaultCardHtml],
  ["wash", '<div class="lg-card-panel" data-component-type="CardPanel" data-question-id="card" data-width="full" style="max-width:100%;background:#E8EEF4;box-shadow:0 4px 8px rgba(27,58,92,.06);border-radius:14px;padding:24px 20px"></div>'],
  ["ghost", '<div class="lg-card-panel" data-component-type="CardPanel" data-question-id="card" data-width="full" style="max-width:100%;background:#F2F6FA;box-shadow:0 4px 8px rgba(27,58,92,.06);border-radius:14px;padding:24px 20px"></div>'],
  ["transparent", '<div class="lg-card-panel" data-component-type="CardPanel" data-question-id="card" data-width="full" style="max-width:100%;background:transparent;box-shadow:0 4px 8px rgba(27,58,92,.06);border-radius:14px;padding:24px 20px"></div>'],
] as const)("preserves the exact Card HTML for background %s", (background, expected) => {
  expect(renderCardPanel(card(background), base)).toBe(expected);
});

it("renders Outline only with a transparent background and the default Card border", () => {
  const html = renderCardPanel(card("outline"), base);
  expect(html).toContain(`background:${base.cardPanel.backgroundTransparent};`);
  expect(html).toContain(`border:${base.cardPanel.border};`);
});

it("follows the theme's Card border role and width", () => {
  const { design, roles } = resolveTokens(base, {
    card_defaults: { border_role: "accent", border_width_px: 3 },
  });
  const html = renderCardPanel(card("outline"), design as typeof base);
  expect(html).toContain("background:transparent;");
  expect(html).toContain(`border:3px solid ${roles.accent};`);
});

it("preserves the full validation result for each live-copy section", () => {
  // The fixture matched all W0 section ids, content_json values and HEAD results at 5ce78672.
  expect(liveSections).toHaveLength(64);
  for (const row of liveSections) {
    expect(validateSectionContent(JSON.parse(row.content_json)), `section ${row.id}`)
      .toStrictEqual(row.validation_at_a1019481);
  }
});

it("registers K6a-51 as a value of the existing Card background setting", () => {
  expect(KEYS_6A.find(key => key.id === "K6a-51")).toStrictEqual({
    id: "K6a-51",
    record: "part-type:CardPanel",
    path: "props.background",
    type: "enum value added: outline (today: card / wash / ghost / transparent)",
    owner: "6a",
    status: "value",
    backs: ["part-card/style/background"],
  });
});
