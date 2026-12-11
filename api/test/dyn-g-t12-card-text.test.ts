// T12 (conductor ruling): a Solid card can take a picked "Text colour on the card".
// Automatic (nothing saved) is today's pairing. On a dark theme where Text and
// Button text are both white, a Solid card on the Text role is white on white
// unless the operator picks a readable text colour such as Page background.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

ensureDynamicRegistered();

// Walk-fit dark (walkfit-build-plan.md A1.2): Text and Button text are both #FFFFFF.
const walkfitDark = {
  id: "thm_walkfit", name: "Walk-fit dark",
  roles: { brand_primary: "#A00101", accent: "#389150", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF",
    success: "#389150", error: "#BB2931" },
  extra_roles: { button_primary_bg: "#A00101", button_primary_text: "#FFFFFF", text_muted: "#8696A6", border: "#2E3644",
    surface_wash: "#2E3644", brand_secondary: "#383A4B" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
} as unknown as ThemeRecord;
const roles = resolveTokens(defaultFunnelDesign, null, null, walkfitDark).roles as Record<string, string>;

type Node = LeadgenComponentNode;
const card = (cardColour?: Record<string, unknown>): Node => ({
  type: "CardPanel", question_id: "sheet",
  children: [{ type: "TextBlock", question_id: "line", props: { role: "body", text: "Total per day: 0.32 USD" } }],
  props: { ...(cardColour && { dyn: { card_colour: cardColour } }) },
} as Node);
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
// The fill and text roles the server wrote on the card, resolved through the theme.
function drawnContrast(html: string): number {
  const fill = html.match(/background:var\(--lg-dyn-role-([a-z_]+)\)/)![1]!;
  const text = html.match(/;color:var\(--lg-dyn-role-([a-z_]+)\)/)![1]!;
  return contrast(roles[fill]!, roles[text]!);
}

describe("T12 Solid card text colour", () => {
  it("on a dark theme, a Solid Text card with its text on Page background is readable", () => {
    expect(roles.text_primary).toBe("#FFFFFF");
    expect(roles.button_primary_text).toBe("#FFFFFF");
    const node = card({ colour: "text_primary", strength: "solid", text: "page_background" });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ card_colour: { colour: "text_primary", strength: "solid", text: "page_background" } });
    const html = renderComponent(node, defaultFunnelDesign);
    // C-11 (P06 H4): the Solid card also hands its Text soft boxes their tint.
    expect(html).toContain(";background:var(--lg-dyn-role-text_primary);border-color:var(--lg-dyn-role-text_primary);color:var(--lg-dyn-role-page_background)"
      + ";--lg-text-box-tint:var(--lg-dyn-role-card_background,#fff);--lg-text-box-base:var(--lg-dyn-role-text_primary)\"");
    expect(drawnContrast(html)).toBeGreaterThanOrEqual(4.5);
  });

  it("Automatic keeps today's pairing byte-identical (white on white on this theme, which is why the pick exists)", () => {
    const html = renderComponent(card({ colour: "text_primary", strength: "solid" }), defaultFunnelDesign);
    expect(html).toContain(";color:var(--lg-dyn-role-button_primary_text)"
      + ";--lg-text-box-tint:var(--lg-dyn-role-card_background,#fff);--lg-text-box-base:var(--lg-dyn-role-text_primary)\"");
    expect(drawnContrast(html)).toBe(1);
    expect(toPublicComponent(card({ colour: "text_primary", strength: "solid" })).dyn)
      .toEqual({ card_colour: { colour: "text_primary", strength: "solid" } });
  });

  it("refuses a text colour on a Light tint card or outside the theme colours", () => {
    expect(errors(card({ colour: "success", text: "page_background" })).map(e => e.path))
      .toEqual(["components[0].props.dyn.card_colour.text"]);
    expect(errors(card({ colour: "success", strength: "solid", text: "#000000" })).map(e => e.path))
      .toEqual(["components[0].props.dyn.card_colour.text"]);
  });

  it("Studio picks the text colour, Automatic by default, saved only for Solid, and restored", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "card_colour")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script) && /^[\x00-\x7f]*$/.test(group.html())).toBe(true);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const field = (id: string) => root.querySelector("#lg-l3-card_colour" + id)!;
    expect(root.querySelector('label[for="lg-l3-card_colour_text"]')!.textContent).toBe("Text colour on the card");
    const options = field("_text").querySelectorAll("option");
    expect([options[0]!.getAttribute("value"), options[0]!.textContent]).toEqual(["", "Automatic"]);
    expect(options.map(o => o.getAttribute("value"))).toContain("page_background");
    const node = card() as Node & { props: Record<string, unknown> };
    handlers!.populate(node, root);
    expect(field("_text").value).toBe("");
    field("").value = "text_primary";
    field("_text").value = "page_background";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "text_primary" } });
    field("_strength").value = "solid";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "text_primary", strength: "solid", text: "page_background" } });
    expect(errors(node)).toEqual([]);
    field("_text").value = "";
    handlers!.populate(node, root);
    expect(field("_text").value).toBe("page_background");
    field("_text").value = "";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "text_primary", strength: "solid" } });
  });
});
