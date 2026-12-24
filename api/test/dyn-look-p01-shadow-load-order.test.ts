import { expect, it, vi } from "vitest";

// The button's old inline shadow (r6-p04) reads look/css. Whichever file a caller loads first,
// both must be complete: the old shadow stays inline alone, and moves whole into the sheet with a look.
const css = "../src/public/leadgen/look/css";
const options = "../src/public/leadgen/dynamic/r6-p04/index";

for (const [first, second] of [[options, css], [css, options]] as const) {
  it("draws the button's old shadow with " + first.split("leadgen/")[1] + " loaded first", async () => {
    vi.resetModules();
    await import(first);
    await import(second);
    const { ensureDynamicRegistered } = await import("../src/public/leadgen/dynamic");
    ensureDynamicRegistered();
    const { renderSectionComponents } = await import("../src/public/leadgen/components/presets");
    const { getFunnelDesign } = await import("../src/public/leadgen/designs/registry");
    const { partLookSheet } = await import(css) as typeof import("../src/public/leadgen/look/css");
    const design = getFunnelDesign();
    const draw = (look?: Record<string, unknown>) => {
      const node = { type: "ContinueButton", question_id: "next",
        props: { label: "Continue", dyn: { button_style: { shadow: "soft" } } }, ...(look && { look }) };
      const html = renderSectionComponents([node] as never, design as never,
        { headline_text: "", subheadline_text: "", picture_branding: null, dynamicVisitor: true } as never);
      return { html, sheet: partLookSheet("#lg-funnel-root", [node], design.breakpoints, { design }) };
    };
    const old = draw();
    expect(old.html).toContain("box-shadow:0 3px 12px rgb(0 0 0 / 18%)!important");
    expect(old.sheet).not.toContain("box-shadow");
    const changed = draw({ button: { "box.shadow.blur": 20 } });
    expect(changed.html).not.toContain("box-shadow");
    expect(changed.sheet).toMatch(/box-shadow:0px 3px 20px 0px/);
  });
}
