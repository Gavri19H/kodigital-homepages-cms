import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { renderStudioSeedData, studioCanvasDocument, studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { defaultVisualProps, type VisualKind } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

const design = getFunnelDesign("default");
const kinds: VisualKind[] = ["line", "bars", "scale", "ring", "cycle"];
const styleId = "lg-l6-canvas-preview";

function content(selected: VisualKind[]) {
  return { components: selected.map((kind, i) => ({
    // The Studio signature still lists only built-in types. Registered parts
    // arrive through the same saved section JSON and renderer.
    type: "Visual" as LeadgenComponentNode["type"], question_id: "visual" + i,
    props: defaultVisualProps(kind), design_overrides: { featureColor: "#715137" },
  })) };
}

function canvas(selected: VisualKind[]) {
  return miniDocument(studioCanvasFrameSrcdoc(content(selected), design));
}

function studio(initial: ReturnType<typeof canvas> | null, seed = "") {
  ensureDynamicRegistered();
  const document = miniDocument(`<html><head></head><body>${seed}<iframe id="lg-studio-canvas-frame"></iframe></body></html>`);
  const frame = Object.assign(document.querySelector("iframe")!, { contentDocument: initial });
  const group = dynInspectorGroups().find(group => group.key === "l6_visual")!;
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group() {} } } });
  return { document, frame };
}

it("draws each chosen kind inside its selectable Visual using the canvas theme and local colour override", () => {
  ensureDynamicRegistered();
  const frameDoc = canvas(kinds);
  const { document } = studio(frameDoc);
  const style = frameDoc.head!.querySelector("#" + styleId);
  expect(style?.tagName).toBe("STYLE");
  const css = style!.textContent.replace(/data:image\/svg\+xml,([^"]+)/g, (_url, svg: string) => decodeURIComponent(svg));
  expect(css).toContain("var(--lg-dyn-visual-line,var(--lg-primary))");
  expect(css).toContain("var(--lg-border)");
  expect(css).toContain("pointer-events:none");
  expect(css).not.toMatch(/#[a-f\d]{3,8}\b|url\(["']?https?:/i);
  const drawing = { line: "<path", bars: "<rect", scale: "<path", ring: "<circle", cycle: "<circle" };
  const inkRules = kinds.map((kind, i) => {
    const root = frameDoc.querySelector(`.lg-dyn-visual--${kind}`)!;
    expect(root.closest('[data-lg-dyn="Visual"]')?.getAttribute("data-lg-dyn-id")).toBe("visual" + i);
    expect(root.getAttribute("style")).toContain("--lg-dyn-visual-line:#715137");
    expect(root.getAttribute("role")).toBe("img");
    const rule = css.match(new RegExp(`\\.studio-canvas-render \\.lg-dyn-visual--${kind}::after\\s*\\{([^}]+)\\}`));
    expect(rule?.[1]).toContain(drawing[kind]);
    return rule![1];
  });
  expect(new Set(inkRules).size).toBe(kinds.length);
  expect(document.querySelector("#" + styleId)).toBeNull();
  const visitor = miniDocument(renderComponent(content(["ring"]).components[0]!, design));
  expect(visitor.querySelector("style")).toBeNull();
  expect(visitor.querySelector(".lg-dyn-visual--ring")!.innerHTML).toBe("");
});

it("resolves Accent from the active canvas, muted text from Studio roles, and a literal hex on the same canvas", () => {
  ensureDynamicRegistered();
  const section = content(["line", "bars", "ring"]);
  const choices = ["accent", "text_muted", "#715137"];
  section.components.forEach((node, i) => { node.design_overrides.featureColor = choices[i]!; });
  const frameDoc = miniDocument(studioCanvasFrameSrcdoc(section, design));
  const seed = renderStudioSeedData();
  const { document } = studio(frameDoc, seed);
  const roles = JSON.parse(document.getElementById("lg-studio-meta")!.textContent).roles;
  const preview = frameDoc.head!.querySelector("#" + styleId)!.textContent;
  const canvasTheme = frameDoc.getElementById("lg-studio-canvas-render")!.querySelector("style")!.textContent;
  expect(canvasTheme).toContain("--lg-accent:" + design.color.accent);
  expect(preview).toContain("--lg-dyn-role-accent:var(--lg-accent)");
  expect(preview).toContain("--lg-dyn-role-text_muted:" + roles.text_muted);
  const expected = ["var(--lg-dyn-role-accent)", "var(--lg-dyn-role-text_muted)", "#715137"];
  const visuals = frameDoc.querySelectorAll(".lg-dyn-visual");
  expect(visuals).toHaveLength(expected.length);
  visuals.forEach((root, i) => {
    expect(root.getAttribute("style")).toContain("--lg-dyn-visual-line:" + expected[i]);
  });
});

it("installs once per loaded frame document and keeps the stylesheet across canvas rerenders", () => {
  const { frame } = studio(null);
  const first = canvas(["line"]);
  frame.contentDocument = first;
  frame.fire("load");
  const style = first.head!.querySelector("#" + styleId);
  expect(style?.tagName).toBe("STYLE");
  const region = first.getElementById("lg-studio-canvas-render")!;
  region.innerHTML = studioCanvasDocument(content(["scale", "ring"]), design);
  expect(region.querySelectorAll(".lg-dyn-visual").map(el => el.getAttribute("aria-label"))).toEqual(["scale", "ring"]);
  expect(first.head!.querySelector("#" + styleId)).toBe(style);
  frame.fire("load");
  expect(first.querySelectorAll("#" + styleId)).toEqual([style]);
  frame.contentDocument = canvas(["cycle"]);
  frame.fire("load");
  expect(frame.contentDocument.head!.querySelector("#" + styleId)?.textContent).toBe(style!.textContent);
  expect(frame.contentDocument.querySelector("script")).toBeNull();
});
