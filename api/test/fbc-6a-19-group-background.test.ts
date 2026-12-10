import { describe, expect, it } from "vitest";
import {
  LEADGEN_PANEL_BACKGROUNDS, type LeadgenComponentNode, validateSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { parseDom } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign();
const dark = resolveTokens(base, {
  palette: {
    page_background: "#1C1F2F", card_background: "#383A4B", surface_wash: "#30354B",
    text_primary: "#FFFFFF", text_muted: "#CED4DA",
  },
  card_defaults: { border_role: "accent", border_width_px: 3 },
  scales: { radius: "round" },
}).design as typeof base;

function group(background?: string): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "group",
    props: { direction: "horizontal", align: "end", gap: "l", ...(background === undefined ? {} : { background }) },
    children: [{ type: "TextBlock", question_id: "details", props: { role: "body", text: "Details" } }],
  };
}

function card(background: string): LeadgenComponentNode {
  return { type: "CardPanel", question_id: "card", props: { background } };
}

describe.each([{ name: "default", design: base }, { name: "dark", design: dark }])(
  "Group backgrounds in the $name theme", ({ design }) => {
    it.each(LEADGEN_PANEL_BACKGROUNDS)("draws %s with the Card surface and the Group gap", background => {
      const stack = group(background);
      const panel = card(background);
      expect(validateSectionContent({ components: [stack, panel] }).errors).toEqual([]);

      const groupStyle = parseDom(renderComponent(stack, design))[0]!.inline;
      const cardStyle = parseDom(renderComponent(panel, design))[0]!.inline;
      expect(Object.fromEntries(groupStyle)).toEqual({
        gap: design.stack.gapL,
        background: cardStyle.get("background"),
        border: design.cardPanel.border,
        "border-radius": cardStyle.get("border-radius"),
        padding: cardStyle.get("padding"),
      });
    });
  },
);

// Captured by renderComponent at 2289c205 before changing renderStack.
it("preserves the bytes of nested Groups with no background", () => {
  const outer: LeadgenComponentNode = { type: "Stack", question_id: "outer", children: [group()] };
  expect(validateSectionContent({ components: [outer] }).errors).toEqual([]);
  expect(renderComponent(outer, base)).toBe(
    '<div class="lg-stack" data-component-type="Stack" data-question-id="outer" data-direction="vertical" data-align="stretch" style="gap:1rem">' +
    '<div class="lg-stack" data-component-type="Stack" data-question-id="group" data-direction="horizontal" data-align="end" style="gap:1.5rem">' +
    '<p class="lg-text-body" data-component-type="TextBlock" data-question-id="details">Details</p></div></div>',
  );
});

it("preserves the bytes of a Soft wash Card", () => {
  expect(renderComponent(card("wash"), base)).toBe(
    '<div class="lg-card-panel" data-component-type="CardPanel" data-question-id="card" data-width="full" style="max-width:100%;background:#E8EEF4;box-shadow:0 4px 8px rgba(27,58,92,.06);border-radius:14px;padding:24px 20px"></div>',
  );
});

it.each(["unknown", "outline"])("refuses %s with the Stack background choices", background => {
  const stack = group(background);
  expect(validateSectionContent({ components: [stack] })).toMatchObject({
    ok: false,
    errors: [{
      code: "container_prop_invalid", path: "components[0].props.background",
      message: "'Background' on the Stack must be one of: Card background, Soft fill, Faint fill or Transparent. Pick one of those.",
    }],
  });
  expect(renderComponent(stack, base)).toBe(renderComponent(group(), base));
});
