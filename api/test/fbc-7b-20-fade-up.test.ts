import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { motionInspectorGroup } from "../src/admin/leadgen/dynamic/l5/motion-inspector";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { scheduleParts } from "../src/public/leadgen/dynamic/l5/client/schedule";
import { projectPartMotion, validatePartMotion } from "../src/public/leadgen/dynamic/l5/motion-option";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("accepts and projects Fade up on the part", () => {
  const motion = { enter: "fade_up" };
  expect(validatePartMotion(motion)).toEqual([]);
  expect(projectPartMotion(motion)).toStrictEqual(motion);
});

it("refuses an unknown entrance and names the valid choices", () => {
  const motion = { enter: "bounce" };
  expect(validatePartMotion(motion)).toStrictEqual([{
    path: "enter", code: "invalid_motion_setting", message: "Choose Follow theme, Fade, Fade up, Fade down, Slide, Pop or None.",
  }]);
  expect(projectPartMotion(motion)).toBeUndefined();
});

it("schedules Fade up and Fade down for the same enter time as Fade", () => {
  for (const enter of ["fade_up", "fade_down", "fade"] as const) {
    expect(scheduleParts([
      { id: "first", enter, start: "show", delay: 0 },
      { id: "next", enter: "none", start: "after_prev", delay: 0 },
    ], 250)).toStrictEqual([
      { id: "first", start: 0, end: 0.25 },
      { id: "next", start: 0.25, end: 0.25 },
    ]);
  }
});

it("rises and fades for the theme's enter time and preserves the other part entrances", async () => {
  vi.useFakeTimers({ now: 0 });
  const nodes: LeadgenComponentNode[] = ["fade", "slide", "pop", "none", undefined, "fade_up"].map(enter => ({
    type: "TextBlock", question_id: enter ?? "absent",
    props: { text: enter ?? "Plain", ...(enter && { dyn: { motion: { enter } } }) },
  }));
  const section = { section_index: 0, section_public_id: "screen", components: projectSectionComponents(nodes) };
  const design = getFunnelDesign();
  const markup = nodes.map(node => renderComponent(node, design)).join("");
  const doc = miniDocument(`<html><body><section data-lg-section data-lg-index="0">${markup}</section></body></html>`);
  const root = doc.querySelector("section")!;
  Object.assign(doc.documentElement.style, motionThemeCssVars({ enter: "pop", speed: "quick" }));
  for (const el of root.querySelectorAll("[data-question-id]")) {
    Object.assign(el, {
      dataset: {},
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
    });
    Object.assign(el.style, { setProperty: (key: string, value: string) => { el.style[key] = value; } });
  }
  const browser = {} as { __LG_DYN__: { c(name: "boot", engine: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" }));
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  browser.__LG_DYN__.c("boot", { config: { sections: [section] }, current: () => 0, sectionEl: () => root });

  const host = (id: string) => root.querySelector(`[data-question-id="${id}"]`)!;
  for (const [id, from, opacity] of [
    ["fade", "none", "0"], ["slide", "translateX(24px)", "0"], ["pop", "scale(.92)", "0"],
    ["none", "none", "1"], ["absent", undefined, undefined], ["fade_up", "translateY(16px)", "0"],
  ] as const) {
    const el = host(id);
    expect(el.style["--lg-dyn-motion-from"], id).toBe(from);
    expect(el.style["--lg-dyn-motion-from-opacity"], id).toBe(opacity);
    expect(el.getAttribute("data-lg-motion"), id).toBe(id === "absent" ? null : "pending");
    expect(el.hasAttribute("data-lg-motion-armed"), id).toBe(id !== "absent");
  }

  const states = () => ["fade_up", "fade", "slide", "pop", "none", "absent"].map(id => host(id).getAttribute("data-lg-motion"));
  vi.advanceTimersByTime(0);
  expect(states()).toEqual(["in", "in", "in", "in", "done", null]);
  vi.advanceTimersByTime(249);
  expect(states()).toEqual(["in", "in", "in", "in", "done", null]);
  vi.advanceTimersByTime(1);
  expect(states()).toEqual(["done", "done", "done", "done", "done", null]);
});

it("validates and projects all 64 live-copy sections without part motion", () => {
  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
  const rows: { public_id: string; content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));
  expect(rows).toHaveLength(64);

  function checkParts(parts: (LeadgenComponentNode | PublicSectionComponent)[], path: string, sectionId: string) {
    for (const part of parts) {
      expect(part, sectionId).not.toHaveProperty(path);
      if (part.children) checkParts(part.children, path, sectionId);
    }
  }

  for (const row of rows) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const { errors, warnings } = validateSectionContent(content);
    const issues = [...errors, ...warnings].filter(issue => issue.path.includes(".dyn.motion"));
    expect(issues, row.public_id).toEqual([]);
    checkParts(content.components, "props.dyn.motion", row.public_id);
    checkParts(projectSectionComponents(content.components, true), "dyn.motion", row.public_id);
  }
});

// Captured from motionInspectorGroup.html() at 5ce78672.
const flagOffMotionHtml = `<style>
.lg-l5-field,.lg-l5-section{min-inline-size:0;border:0;padding:0;margin:0 0 14px}
.lg-l5-field legend{padding:0;margin-bottom:6px;font-size:12px;font-weight:600;color:#5A6470}
.lg-l5-segments{display:flex;flex-wrap:wrap;background:#EDF0F5;border-radius:8px;padding:2px}
.lg-l5-segments label{position:relative;display:flex;flex:1 1 auto;min-width:0;margin:0}
.lg-l5-segments input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.lg-l5-segments span{flex:1;text-align:center;align-content:center;padding:6px;border-radius:6px;color:#6B7486;font-size:12px;font-weight:600;pointer-events:none}
.lg-l5-segments input:checked+span{background:#FFFFFF;color:#1B3A5C;font-weight:700;box-shadow:0 1px 2px rgba(16,24,40,.1)}
.lg-l5-segments input:focus-visible+span{outline:2px solid #1B3A5C;outline-offset:-2px}
@media (forced-colors:active){.lg-l5-segments input:checked+span{outline:1px solid Highlight}}
</style><div class="form-group">
      <label class="form-label" for="lg-l5-motion-enter">Enter</label>
      <select class="form-input" id="lg-l5-motion-enter"><option value="theme">Follow theme (fade up)</option><option value="fade">Fade</option><option value="slide">Slide</option><option value="pop">Pop</option><option value="none">None</option></select>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-l5-motion-start">Starts</label>
      <select class="form-input" id="lg-l5-motion-start"><option value="show">When the screen shows</option><option value="delay">After a delay</option><option value="after_prev">After the part before it</option><option value="scroll">When scrolled into view</option></select>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-l5-motion-delay">Delay (seconds)</label>
      <input class="form-input" id="lg-l5-motion-delay" type="number" min="0" max="30" step="0.1" value="0" disabled>
    </div>
    <div data-l5-countup-slot></div>
    <fieldset class="form-group lg-l5-field"><legend class="form-label">Loop</legend><div class="lg-l5-segments"><label><input type="radio" name="lg-l5-motion-loop" value="none" checked><span>None</span></label><label><input type="radio" name="lg-l5-motion-loop" value="pulse"><span>Pulse</span></label><label><input type="radio" name="lg-l5-motion-loop" value="shine"><span>Shine</span></label><label><input type="radio" name="lg-l5-motion-loop" value="float"><span>Float</span></label></div></fieldset>`;

it("keeps every byte of the flag-off Studio motion inspector", () => {
  expect(motionInspectorGroup.html()).toBe(flagOffMotionHtml);
});
