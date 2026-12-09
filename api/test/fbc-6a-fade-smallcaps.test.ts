import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { parseDom } from "./helpers/leadgen-visible-paint";

beforeAll(() => registerDynamicLanes([l3]));
afterAll(__resetDynamicRegistryForTests);

const design = getFunnelDesign();
const child: LeadgenComponentNode = { type: "TextBlock", question_id: "offer", props: { role: "body", text: "Your offer" } };
const subtitle: LeadgenComponentNode = { type: "Subheadline", question_id: "sub", bind: "section_subheadline" };
const copy = { headline_text: "", subheadline_text: "Your <Plan> & details" };

function stack(to?: string, background?: string): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "area", children: [child],
    props: { ...(to && { dyn: { stick: { to } } }), ...(background && { background }) },
  };
}

function withLook(node: LeadgenComponentNode, look: string): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { text_look: { look } } } };
}

function projected(node: LeadgenComponentNode) {
  return projectSectionComponents(parseSectionComponents(JSON.stringify({ components: [node] })))[0];
}

describe("Sticky area · Fades into the page", () => {
  it("accepts the fade on the existing Stack background field and publishes it with its stick position", () => {
    const node = stack("bottom", "fade");
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projected(node)).toMatchObject({ type: "Stack", props: { background: "fade" }, dyn: { stick: { to: "bottom" } } });
    expect(projected(stack("bottom"))?.props).not.toHaveProperty("background");
  });

  it.each([["top", "top"], ["bottom", "bottom"], ["bottom_after_first", "bottom"]])(
    "fades from the content towards the %s pinned edge, with the active theme's page colour", (position, edge) => {
      const node = stack(position, "fade");
      const dark = resolveTokens(design, { palette: { page_background: "#172634" } }).design as typeof design;
      for (const theme of [design, dark]) {
        const [area, offer] = parseDom(renderComponent(node, theme));
        const background = area?.inline.get("background");
        expect(background).toContain(`linear-gradient(to ${edge},transparent,var(--lg-dyn-role-page_background,${theme.page.backgroundColor})`);
        expect(offer?.text).toBe("Your offer");
        expect(area?.inline.has("opacity")).toBe(false);
      }
    },
  );

  it("keeps the fade exclusive to a pinned Stack and lists it when a Sticky area background is invalid", () => {
    for (const node of [stack(undefined, "fade"), { ...stack("bottom", "fade"), type: "CardPanel" } as const]) {
      expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.background",
      }));
      expect(renderComponent(node, design)).not.toContain("linear-gradient");
    }
    expect(validateSectionContent({ components: [stack("bottom", "other")] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.background", message: expect.stringContaining("Fades into the page"),
    }));
    expect(validateSectionContent({ components: [stack("side", "fade")] }).ok).toBe(false);
    expect(renderComponent(stack("side", "fade"), design)).toBe(renderComponent(stack(), design));
  });

  it("preserves Page colour and the existing panel backgrounds byte for byte", () => {
    for (const background of [undefined, "card", "wash", "ghost", "transparent"]) {
      expect(renderComponent(stack("bottom", background), design)).toBe(renderComponent(stack(undefined, background), design));
    }
  });
});

describe("Subheadline · Small capitals", () => {
  it("saves and projects the Subheadline look", () => {
    const node = withLook(subtitle, "small_caps");
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projected(node)?.dyn).toEqual({ text_look: { look: "small_caps" } });
  });

  it("draws compact, spaced capitals in the Subheadline colour and preserves the bound copy", () => {
    const node = withLook(subtitle, "small_caps");
    const html = renderSectionComponents([node], design, copy);
    const line = parseDom(html).find(el => el.classes.has("lg-subheadline"));
    expect(Object.fromEntries(line!.inline)).toMatchObject({
      "font-variant-caps": "all-small-caps", "font-weight": "600", "letter-spacing": ".1em", color: design.subheadline.color,
    });
    expect(html).toContain(">Your &lt;Plan&gt; &amp; details</p>");
  });

  it("restricts Small capitals to Subheadline and preserves Muted line when absent or plain", () => {
    for (const node of [child, { type: "QuestionHeadline", question_id: "heading", props: { text: "Your plan" } } as const]) {
      const invalid = withLook(node, "small_caps");
      expect(validateSectionContent({ components: [invalid] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.dyn.text_look.look",
      }));
      expect(renderComponent(invalid, design)).toBe(renderComponent(node, design));
    }
    expect(renderSectionComponents([withLook(subtitle, "plain")], design, copy))
      .toBe(renderSectionComponents([subtitle], design, copy));
    expect(projected(subtitle)?.dyn).toBeUndefined();
  });
});
