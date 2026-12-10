import { beforeAll, expect, it, vi, afterAll } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
afterAll(() => vi.unstubAllGlobals());
it("draws the stored Walk loader message, title, thickness, colour, alignment and status in first paint", () => {
  const part = { type: "LoadingSteps", question_id: "steps", design_overrides: { featureColor: "accent" },
    props: { steps: ["🔍 Analyzing your answers", "📋 Assessing your Military Walking plan"], title: "Preparing <your> plan",
      fill: { seconds: 5, show: "none", messages: ["Analyzing your profile...", "Finalizing your plan..."] },
      bars: { thickness: "thick", tick: false }, align: "center", label_size: "small" } };
  const html = renderComponent(part, getFunnelDesign());
  const doc = miniDocument(html);
  expect(doc.querySelector("ol")!.getAttribute("aria-label")).toBe("Preparing <your> plan");
  expect(doc.querySelector("[data-lg-step-message]")!.textContent).toBe("Analyzing your profile...");
  expect(html).toContain("--lg-dyn-role-accent");
  expect(html).toContain("text-align:center");
  expect(html).toContain("height:.625rem");
  expect(doc.querySelector("[data-lg-step-status]")!.textContent).toBe("");
});
it("escapes timer copy on the server and retains a place for a selected Values timer", () => {
  const html = renderComponent({ type: "Timer", question_id: "offer", props: { timer_id: "t1", dyn: {
    timer_face: { before: "Ends in <3", under: "minutes · seconds", colour: "accent", size: "small" },
  } } }, getFunnelDesign());
  expect(html).toContain("Ends in &lt;3");
  expect(html).toContain("minutes · seconds");
  expect(html).toContain("--lg-dyn-role-accent");
});
