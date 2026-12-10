// L2-41 (K2-01): "Hidden on this screen (its text is kept)" — catalogue fn-outline › Part.
// Every side is the real product: the section save validator, the public config projector,
// the server page renderer and the visitor runtime's own dependency + validation code.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynAlwaysPacks, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { evaluateComponents } from "../src/public/leadgen/runtime/dependencies";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { validateSection } from "../src/public/leadgen/runtime/validation";

// Files outside dyn-*.test.ts start with the dynamic lanes off (test/setup-dyn-lanes.ts).
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});

const HEADLINE_TEXT = "Kept headline words";
const QUESTION_LABEL = "Your first name, kept";

const headline: LeadgenComponentNode = {
  type: "TextBlock", question_id: "intro", props: { role: "body", text: HEADLINE_TEXT },
};
const question: LeadgenComponentNode = {
  type: "FreeTextQuestion", question_id: "name", internal_field: "first_name", required: true,
  props: { label: QUESTION_LABEL },
};
const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };

function withHidden(node: LeadgenComponentNode, hidden: unknown): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { hidden } } };
}

function render(nodes: LeadgenComponentNode[]): string {
  return renderSectionComponents(nodes, getFunnelDesign("default"));
}

const scope = globalThis as unknown as { __LG_DYN__?: unknown };
const classicFlag = scope.__LG_DYN__;
afterEach(() => { scope.__LG_DYN__ = classicFlag; });

describe("K2-01 registry entry", () => {
  it("names the stored path, the record and the catalogue control", () => {
    const key = ALL_KEYS.find(entry => entry.id === "K2-01");
    expect(key).toMatchObject({
      record: "part", path: "props.dyn.hidden", owner: "2", status: "new",
      backs: ["fn-outline/part/hidden-on-this-screen-its-text-is-kept"],
    });
    expect(key).not.toHaveProperty("drawnStart");
  });
});

describe("section validator", () => {
  it.each([true, false])("accepts hidden %s on any part", value => {
    const result = validateSectionContent({ components: [withHidden(headline, value), withHidden(question, value), button] });
    expect(result.errors).toEqual([]);
  });

  it.each([["string", "true"], ["number", 1], ["null", null], ["object", {}], ["array", [true]]])(
    "rejects a %s value", (_label, value) => {
      const result = validateSectionContent({ components: [withHidden(question, value), button] });
      expect(result.errors).toEqual([
        { code: "invalid_hidden", path: "components[0].props.dyn.hidden", message: "Hidden on this screen must be on or off." },
      ]);
    });
});

describe("public config", () => {
  it("publishes hidden only when it is on and keeps the part's text", () => {
    const [shown, hidden] = projectSectionComponents([withHidden(headline, false), withHidden(question, true)]);
    expect(shown).not.toHaveProperty("dyn");
    expect(hidden).toMatchObject({ question_id: "name", dyn: { hidden: true }, props: { label: QUESTION_LABEL } });
    expect(hidden!.props).not.toHaveProperty("dyn");
  });

  it("turns on the dynamic engine for that funnel and asks for no pack of its own", () => {
    const config = { sections: [{ components: projectSectionComponents([withHidden(question, true), button]) }] } as unknown as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(true);
    // Only the engine-wide packs every dynamic funnel loads; the hidden key adds none.
    expect(packsFor(config)).toEqual({ first: dynAlwaysPacks().map(entry => entry.pack), later: [] });
  });
});

describe("dyn render", () => {
  it("omits a hidden part from the page", () => {
    const html = render([withHidden(headline, true), withHidden(question, true), button]);
    expect(html).not.toContain(HEADLINE_TEXT);
    expect(html).not.toContain(QUESTION_LABEL);
    expect(html).not.toContain('data-question-id="name"');
    expect(html).toContain("data-lg-continue");
  });

  it("renders the part when hidden is absent or false, the same as today", () => {
    const today = render([headline, question, button]);
    expect(today).toContain(HEADLINE_TEXT);
    expect(today).toContain(QUESTION_LABEL);
    expect(render([withHidden(headline, false), withHidden(question, false), button])).toBe(today);
  });

  it("drops only the hidden part; its neighbours render as without it", () => {
    expect(render([headline, withHidden(question, true), button])).toBe(render([headline, button]));
  });

  it("leaves a hidden group and everything inside it off the page", () => {
    const group = withHidden({ type: "Stack", question_id: "box", props: {}, children: [headline, question] } as LeadgenComponentNode, true);
    expect(validateSectionContent({ components: [group, button] }).errors).toEqual([]);
    const html = render([group, button]);
    expect(html).not.toContain(HEADLINE_TEXT);
    expect(html).not.toContain(QUESTION_LABEL);
  });
});

describe("visitor runtime", () => {
  const hiddenConfig = () => projectSectionComponents([withHidden(question, true), button]) as unknown as LgComponentConfig[];

  it("never shows or requires a hidden part on a dynamic funnel", () => {
    scope.__LG_DYN__ = true;
    const components = hiddenConfig();
    const visibility = evaluateComponents(components, {}).components;
    expect(visibility[0]).toEqual({ question_id: "name", visible: false, required_now: false });
    expect(validateSection(components, {}, visibility)).toEqual([]);
  });

  it("still requires the same part when it is shown", () => {
    scope.__LG_DYN__ = true;
    const shown = projectSectionComponents([withHidden(question, false), button]) as unknown as LgComponentConfig[];
    const visibility = evaluateComponents(shown, {}).components;
    expect(visibility[0]).toMatchObject({ question_id: "name", visible: true });
    expect(validateSection(shown, {}, visibility).map(failure => failure.code)).toEqual(["required"]);
  });

  it("classic engine code path is unchanged (the check sits inside an LG_DYN block)", () => {
    scope.__LG_DYN__ = false;
    const components = hiddenConfig();
    expect(components[0]).toMatchObject({ dyn: { hidden: true } });
    const visibility = evaluateComponents(components, {}).components;
    expect(visibility[0]).toMatchObject({ question_id: "name", visible: true });
  });
});
