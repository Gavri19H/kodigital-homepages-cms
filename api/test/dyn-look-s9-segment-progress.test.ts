import { afterEach, expect, it, vi } from "vitest";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Sections = NonNullable<ProgressSettings["sections"]>;
const base: Sections = {
  segments: [
    { label: "First", screens: ["a", "b", "popup", "removed"] },
    { label: "Second", screens: ["c"] },
    { label: "Third", screens: ["d"] },
  ],
  hide_on: ["d"], hide_unmapped: false, count_current: false,
};
const segmented: Sections = { ...base, look: "segments", gap_px: 6, corner_px: 3 };
const screens = ["a", "popup", "b", "c", "pause", "d"].map(section_public_id => ({
  section_public_id, components: [], ...(section_public_id === "popup" && { display_mode: "popup" }),
}));
const runtime = { vars: vi.fn<(ref: string) => string | undefined>() };
afterEach(() => vi.unstubAllGlobals());

async function draw(sections: Sections, bySteps = false) {
  const doc = miniDocument('<html><body><div data-frame-region="progress" ' +
    'class="lg-frame-progress--active-own_123456 lg-frame-progress--upcoming-own_789abc">' +
    '<div data-lg-dyn-progress="dyn_sections"></div></div></body></html>');
  const host = doc.querySelector("[data-lg-dyn-progress]")!;
  const region = host.parentNode!;
  const win = Object.assign(new EventTarget(), { __LG_DYN__: runtime });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  doc.documentElement.style["--lg-dyn-visuals-track"] = "primary-wash";
  vi.stubGlobal("getComputedStyle", (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }));

  // Exercise the current browser sources without importing DOM types into the Worker project.
  const client = "../src/public/leadgen/dynamic/l6/client/";
  await vi.importActual(client + "pack-text");
  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(index: number, section: object, node: MiniNode): void };
  }>(client + "progress");
  const hooks = progressHooks();
  const progress = progressArea.project({ sections, ...(bySteps && { fill: { fills: "steps_passed" } }) });
  const config = { sections: screens, dyn: { quote: { progress } } };
  let current = 0;
  hooks.boot({ config, current: () => current });
  return {
    host, region, win,
    labels: () => host.querySelectorAll("[data-lg-progress-label]"),
    fills: () => host.querySelectorAll("[data-lg-progress-fill]"),
    enter(id: string, shown = id) {
      current = screens.findIndex(screen => screen.section_public_id === id);
      const index = screens.findIndex(screen => screen.section_public_id === shown);
      hooks.screenEnter(index, screens[index]!, doc.root);
    },
  };
}

it("projects optional section settings without changing segment membership or adding defaults", () => {
  for (const options of [
    {}, { look: "continuous", label: "each" }, { look: "segments" },
    { look: "segments", gap_px: 0, corner_px: 24, label: "centred" },
    { look: "segments", gap_px: 24, corner_px: 0 }, { gap_px: 1.5, corner_px: 2.5 },
  ]) {
    const value = { sections: { ...base, ...options } };
    expect(progressArea.validate(value)).toEqual([]);
    expect(progressArea.project(value)).toStrictEqual(value);
  }
});

it("rejects invalid modes, pixel values and a separate segment count at their own paths", () => {
  const invalidPixels = [-1, 24.1, NaN, Infinity, "5", false, null];
  for (const [key, values] of Object.entries({
    look: ["dots", null], label: ["center", true], gap_px: invalidPixels, corner_px: invalidPixels, count: [3],
  })) {
    for (const bad of values) {
      const value = { sections: { ...segmented, [key]: bad } };
      expect(progressArea.validate(value)).toEqual([expect.objectContaining({
        code: "invalid_progress_setting", path: `sections.${key}`,
      })]);
      expect(progressArea.project(value)).toBeUndefined();
    }
  }
});

it("sizes one track per segment and keeps the theme track colour and step counting", async () => {
  for (const [gap_px, corner_px] of [[0, 24], [24, 0], [1.5, 2.5]] as const) {
    const p = await draw({ ...segmented, gap_px, corner_px, count_current: true, hide_unmapped: true }, true);
    const cells = p.host.querySelectorAll("[data-lg-dyn-seg]");
    expect(cells).toHaveLength(base.segments.length);
    expect(cells[0]!.parentNode!.style.gap).toBe(`${gap_px}px`);
    for (const cell of cells) {
      const track = cell.querySelector("[data-lg-progress-track]")!;
      expect(track.style).toMatchObject({ borderRadius: `${corner_px}px`, backgroundColor: "var(--lg-primary-wash)" });
      expect(track.querySelector("[data-lg-progress-fill]")!.style.borderRadius).toBe("inherit");
    }
    expect(p.host.getAttribute("aria-valuemax")).toBe("3");
    expect(p.fills().map(fill => fill.style.width)).toEqual(["0%", "0%", "0%"]);
    p.enter("b");
    expect(p.fills().map(fill => fill.style.width)).toEqual(["100%", "0%", "0%"]);
    for (const hidden of ["pause", "d", "popup"]) {
      p.enter(hidden);
      expect(p.region.hidden).toBe(true);
    }
    p.enter("c");
    expect(p.region.hidden).toBe(false);
    expect(p.host.getAttribute("aria-valuenow")).toBe("2");
  }
});

it("updates one centred label and the same fills on forward, answer and back events", async () => {
  let choice = "Blue";
  runtime.vars.mockImplementation(ref => ref === "answer:choice" ? choice : undefined);
  const segments = base.segments.map((segment, i) => i === 1
    ? { ...segment, label: "Pick {{v:choice}}", spans: { choice: { var: "answer:choice", format: "words" } } }
    : segment);
  const p = await draw({ ...segmented, label: "centred", segments, hide_on: [] });
  const label = p.labels()[0]!;
  const fills = p.fills();
  expect(label.closest("[data-lg-dyn-seg]")).toBeNull();
  expect(p.host.querySelector("[data-lg-dyn-seg]")!.parentNode!.style.gap).toBe("6px");
  expect(fills.map(fill => fill.parentNode!.style.borderRadius)).toEqual(["3px", "3px", "3px"]);
  expect(p.host.getAttribute("aria-valuemax")).toBe("4");
  function check(text: string, done: number, widths: string[]) {
    expect(p.region.hidden).toBe(false);
    expect(p.labels()).toHaveLength(1);
    expect(p.labels()[0]).toBe(label);
    expect(label.textContent).toBe(text);
    expect(label.hidden).toBe(false);
    expect(label.style).toMatchObject({ textAlign: "center", fontWeight: "700", color: "#123456" });
    expect(label.hasAttribute("data-lg-step-on")).toBe(true);
    expect(p.host.getAttribute("aria-label")).toBe(text);
    expect(p.host.getAttribute("aria-valuenow")).toBe(String(done));
    expect(p.fills().map(fill => fill.style.width)).toEqual(widths);
    p.fills().forEach((fill, i) => expect(fill).toBe(fills[i]));
  }
  check("First", 0, ["0%", "0%", "0%"]);
  p.enter("c", "b");
  check("Pick Blue", 2, ["100%", "0%", "0%"]);
  choice = "Green";
  p.win.dispatchEvent(new Event(EVENT_DYN_VARS));
  check("Pick Green", 2, ["100%", "0%", "0%"]);
  p.enter("d");
  check("Third", 3, ["100%", "100%", "0%"]);
  p.enter("c");
  check("Pick Green", 2, ["100%", "0%", "0%"]);
  p.enter("pause");
  expect(p.region.hidden).toBe(false);
  expect(label.textContent).toBe("");
  expect(label.hasAttribute("data-lg-step-on")).toBe(false);
  expect(p.host.getAttribute("aria-label")).toBe("Progress");
  p.enter("b");
  check("First", 1, ["50%", "0%", "0%"]);
});

it("keeps each label by default, with the original geometry when the look is unset or continuous", async () => {
  const dormant = { gap_px: 0, corner_px: 0, label: "centred" as const };
  for (const options of [base, { ...base, ...dormant }, { ...base, ...dormant, look: "continuous" },
    segmented, { ...segmented, label: "each" }] as const) {
    const p = await draw(options);
    p.enter("c");
    const labels = p.labels();
    expect(labels.map(label => label.textContent)).toEqual(["First", "Second", "Third"]);
    expect(labels.map(label => label.style.fontWeight)).toEqual(["600", "700", "500"]);
    expect(labels.map(label => label.style.color)).toEqual(["#123456", "#123456", "#789abc"]);
    expect(labels.map(label => label.hasAttribute("data-lg-step-on"))).toEqual([true, true, false]);
    const cells = p.host.querySelectorAll("[data-lg-dyn-seg]");
    expect(cells[0]!.parentNode!.style.gap).toBe(options.look === "segments" ? "6px" : "8px");
    cells.forEach((cell, i) => {
      expect(cell.children[0]).toBe(labels[i]);
      expect(cell.children[1]!.style.borderRadius).toBe(options.look === "segments" ? "3px" : "999px");
    });
  }
});
