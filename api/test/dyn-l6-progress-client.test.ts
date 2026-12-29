import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

type Section = {
  section_public_id: string;
  display_mode?: "screen" | "popup";
  components?: { question_key: string; internal_field: string; choices?: { value: string; label: string }[];
    props?: Record<string, unknown> }[];
};
const screen = (id: string): Section => ({ section_public_id: id });
const popup: Section = { section_public_id: "help", display_mode: "popup" };
const palette = { line: "#285d97", track: "primary-wash", labels: "#465574" };

function visitor(
  style: "dyn_sections" | "dyn_counter", sections: Section[], progress: ProgressSettings, current: string,
  options: { visible?: () => number[]; late?: boolean; bare?: boolean; reduced?: boolean; answers?: Record<string, string> } = {},
) {
  ensureDynamicRegistered();
  const frame = options.bare ? `<div data-lg-dyn-progress="${style}"></div>` : renderQuoteFrame({
    frame: effectiveFrame("centered", {
      progress: { style, position: "under_header", width: "content" }, mobile: { progress_position: "top" },
    }).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: sections.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><body>${frame}</body></html>`);
  const mount = doc.querySelector(`[data-lg-dyn-progress="${style}"]`)!;
  const region = mount.closest('[data-frame-region="progress"]') ?? mount;
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  doc.readyState = "loading";
  const context = createContext({
    window: new EventTarget(), document: doc, HTMLElement: MiniNode, CustomEvent,
    getComputedStyle: (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }),
    matchMedia: (query: string) => ({ matches: options.reduced === true && query === "(prefers-reduced-motion: reduce)" }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(hook: "boot" | "screenEnter" | "answer", ...args: unknown[]): void;
  };
  const index = (id: string) => sections.findIndex(section => section.section_public_id === id);
  const answers = { ...options.answers };
  const engine = {
    config: { sections: sections.map(section => ({ components: [], ...section })), dyn: { quote: { progress } } },
    visible: options.visible, answers: () => answers, current: () => index(current), sectionEl: () => null,
  };
  // No section hosts are replayed by the registry. The first drawing must come from boot itself.
  if (options.late) runtime.c("boot", engine);
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  if (!options.late) runtime.c("boot", engine);
  return {
    doc, mount, region,
    answer(field: string, value: string) {
      answers[field] = value;
      runtime.c("answer", field, value);
    },
    enter(id: string, shownOnPage = id) {
      current = id;
      const shown = index(shownOnPage);
      runtime.c("screenEnter", shown, sections[shown], doc.createElement("section"));
    },
  };
}

function fillOf(root: MiniNode, height: string): MiniNode {
  const tracks = root.all().filter(node => node.style.backgroundColor === "var(--lg-primary-wash)");
  expect(tracks).toHaveLength(1);
  const track = tracks[0]!;
  expect(track.style.height).toBe(height);
  expect(Number.parseFloat(track.style.borderRadius!)).toBeGreaterThan(0);
  const fills = track.all().filter(node => node.style.backgroundColor === palette.line);
  expect(fills).toHaveLength(1);
  return fills[0]!;
}

function expectWidth(fill: MiniNode, done: number, total: number) {
  expect(fill.style.width).toMatch(/%$/);
  expect(Number.parseFloat(fill.style.width!)).toBeCloseTo(done / total * 100, 2);
}

function expectMobileBand(region: MiniNode) {
  // The reordered mobile frame is a flex column. Its content-width band has auto side margins.
  expect(region.parentNode!.classList.contains("lg-frame--m-progress-top")).toBe(true);
  expect(region.classList.contains("lg-frame-progress--w-content")).toBe(true);
  expect(region.style.width).toBe("100%");
}

function expectAria(root: MiniNode, done: number, total: number) {
  const bar = root.getAttribute("role") === "progressbar" ? root : root.querySelector('[role="progressbar"]');
  expect(bar?.getAttribute("aria-valuenow")).toBe(String(done));
  expect(bar?.getAttribute("aria-valuemax")).toBe(String(total));
  return bar!;
}

describe("the walk header's labelled segments", () => {
  function formattedSegment() {
    const segments = [{
      label: "{{v:route}} by {{v:date}}", screens: ["start"],
      spans: {
        route: { var: "answer:route", format: "words" },
        date: { var: "answer:date", format: "date_md_short" },
      },
    }];
    return visitor("dyn_sections", [{
      section_public_id: "start", components: [
        { question_key: "route", internal_field: "route", choices: [
          { value: "park_v", label: "Park loop" }, { value: "beach_v", label: "Beach stroll" },
        ], props: { other: { enabled: true, choices: [{ value: "hills_v", label: "Hills walk" }] } } },
        { question_key: "date", internal_field: "date" },
      ],
    }], { sections: { segments, hide_on: [], hide_unmapped: false } }, "start", {
      answers: { route: "park_v", date: "2027-03-01" },
    });
  }

  it("formats both variables in the visible segment label and updates the choice on answer", () => {
    const p = formattedSegment();
    const label = p.mount.querySelector("[data-lg-dyn-seg]")!.children[0]!;
    expect(label.textContent).toBe("Park loop by Mar 1");
    p.answer("route", "beach_v");
    expect(label.textContent).toBe("Beach stroll by Mar 1");
  });

  it("uses the formatted active segment as the accessible progress name", () => {
    const p = formattedSegment();
    expect(p.mount.getAttribute("aria-label")).toBe("Park loop by Mar 1");
    p.answer("date", "2027-04-02");
    expect(p.mount.getAttribute("aria-label")).toBe("Park loop by Apr 2");
    expectAria(p.mount, 0, 1);
  });

  it("uses the supplementary choice label in the visible and accessible progress names", () => {
    const p = formattedSegment();
    p.answer("route", "hills_v");
    const label = p.mount.querySelector("[data-lg-dyn-seg]")!.children[0]!;
    expect(label.textContent).toBe("Hills walk by Mar 1");
    expect(p.mount.getAttribute("aria-label")).toBe("Hills walk by Mar 1");
  });
  it.each([false, true])("draws 3/9/6 mapped screens on late boot and navigation with count_current=%s", countCurrent => {
    const ids = Array.from({ length: 18 }, (_, i) => `question-${i + 1}`);
    const about = ids.slice(0, 3);
    const body = ids.slice(3, 12);
    const plan = ids.slice(12);
    const segments = [
      { label: "About You", screens: about }, { label: "Your Body", screens: [...body].reverse() },
      { label: "Your Plan", screens: plan },
    ];
    const sections = [...about.map(screen), popup, ...body.map(screen), ...plan.map(screen)];
    const p = visitor("dyn_sections", sections, { sections: {
      segments, hide_on: [], hide_unmapped: true, count_current: countCurrent,
    } }, body[1]!, { late: true });
    expectMobileBand(p.region);
    const drawn = () => p.mount.querySelectorAll("[data-lg-dyn-seg]");
    const labelOf = (node: MiniNode, i: number) => node.all().find(el => el.textContent === segments[i]!.label)!;
    const labels = drawn().map(labelOf);
    expect(labels.map(label => label.textContent)).toEqual(segments.map(segment => segment.label));
    expect(drawn()[0]!.parentNode!.style.gap).toBe("8px");
    for (const label of labels) {
      expect(label.style.fontSize).toBe("10px");
      expect(label.style.textTransform).toBe("uppercase");
      expect([".5px", "0.5px"]).toContain(label.style.letterSpacing);
    }
    expect(labels[0]!.style.fontWeight).toBe("600");
    expect(["bold", "700"]).toContain(labels[1]!.style.fontWeight);
    const future = labels[2]!.style;
    expect(future.color !== labels[1]!.style.color || Number(future.opacity || "1") < 1).toBe(true);
    const fills = drawn().map(node => fillOf(node, "5px"));
    for (const fill of fills) {
      expect(fill.style.transition?.replace(/\s+/g, "")).toMatch(/^width(?:0?\.35s|350ms)cubic-bezier\(0?\.4,0,0?\.2,1\)$/);
    }
    function check(id: string) {
      const done = ids.slice(0, ids.indexOf(id) + Number(countCurrent));
      expect(p.region.hidden).toBe(false);
      const bar = expectAria(p.region, done.length, ids.length);
      const namedBy = bar.getAttribute("aria-labelledby")?.split(/\s+/).map(ref => p.doc.getElementById(ref)?.textContent) ?? [];
      const spoken = [...namedBy, bar.getAttribute("aria-label"), bar.getAttribute("aria-valuetext")].join(" ");
      const active = segments.find(segment => segment.screens.includes(id));
      expect(segments.filter(segment => spoken.includes(segment.label))).toEqual([active]);
      for (const [i, segment] of segments.entries()) {
        // An existing fill receives a new width, so CSS can transition from the last screen.
        const node = drawn()[i]!;
        const fill = fillOf(node, "5px");
        expect(fill).toBe(fills[i]);
        expectWidth(fill, segment.screens.filter(member => done.includes(member)).length, segment.screens.length);
        if (segment.screens.includes(id)) expect(["bold", "700"]).toContain(labelOf(node, i).style.fontWeight);
      }
    }
    check(body[1]!);
    p.enter(plan[0]!, body[2]!);
    check(plan[0]!);
    p.enter(about[1]!);
    check(about[1]!);
  });

  it("hides only the progress region on chosen, unmapped and pop-up screens, then restores it", () => {
    const sections = [screen("start"), popup, screen("interlude"), screen("goal")];
    const p = visitor("dyn_sections", sections, { sections: {
      segments: [{ label: "Your Plan", screens: ["start", "help", "removed", "goal"] }],
      hide_on: ["start"], hide_unmapped: true,
    } }, "start");
    for (const id of ["start", "interlude", "help"]) {
      p.enter(id);
      expect(p.region.hidden).toBe(true);
      expect(p.doc.querySelector('[data-frame-region="logo"]')!.closest("[hidden]")).toBeNull();
      p.enter("goal");
      expect(p.region.hidden).toBe(false);
      expectAria(p.region, 1, 2);
      expectWidth(fillOf(p.mount, "5px"), 1, 2);
    }
  });

  it("keeps an unmapped screen visible when requested and hides a standalone placeholder on a chosen screen", () => {
    const p = visitor("dyn_sections", [screen("start"), screen("break"), screen("end")], { sections: {
      segments: [{ label: "Progress", screens: ["start", "end"] }], hide_on: ["end"], hide_unmapped: false,
    } }, "break", { bare: true, reduced: true });
    expect(p.mount.hidden).toBe(false);
    const fill = fillOf(p.mount, "5px");
    expectWidth(fill, 1, 2);
    expect(["", "none"]).toContain(fill.style.transition ?? "");
    p.enter("end");
    expect(p.mount.hidden).toBe(true);
    p.enter("start");
    expect(p.mount.hidden).toBe(false);
    expectWidth(fillOf(p.mount, "5px"), 0, 2);
  });
});

describe("the walk-fit counter and bar", () => {
  it.each(["dyn_sections", "dyn_counter"] as const)("recounts %s when the eligible path changes", style => {
    let visible = [0, 2, 3];
    const p = visitor(style, ["a", "b", "c", "d"].map(screen), {
      counter: { hide_on: [] },
      sections: { segments: [{ label: "All", screens: ["a", "b", "c", "d"] }], count_current: true, hide_unmapped: false, hide_on: [] },
    }, "c", { visible: () => visible });
    expectAria(p.region, 2, 3);
    if (style === "dyn_counter") expect(p.mount.querySelector("[data-lg-dyn-counter]")!.textContent).toBe("2 / 3");
    expectWidth(fillOf(p.mount, style === "dyn_counter" ? "6px" : "5px"), 2, 3);
    visible = [0, 1, 2, 3];
    p.enter("d");
    expectAria(p.region, 4, 4);
  });

  it("draws 7 / 52 from screen order, redraws on screenEnter and restores the bar after a hidden question", () => {
    const questions = Array.from({ length: 52 }, (_, i) => screen(`question-${i + 1}`));
    const sections = [...questions.slice(0, 3), popup, ...questions.slice(3)];
    const ids = sections.filter(section => section.display_mode !== "popup").map(section => section.section_public_id);
    const seventh = ids[6]!;
    const p = visitor("dyn_counter", sections, { counter: { hide_on: [ids[7]!] } }, seventh, { reduced: true });
    expectMobileBand(p.region);
    function check(id: string) {
      const n = ids.indexOf(id) + 1;
      const counter = p.mount.querySelector("[data-lg-dyn-counter]")!;
      expect(counter.textContent).toBe(`${n} / ${ids.length}`);
      expect(counter.all().find(el => el.textContent.trim() === `/ ${ids.length}`)?.style.color).toBe(palette.labels);
      expect(p.region.hidden).toBe(false);
      expectAria(p.region, n, ids.length);
      const fill = fillOf(p.mount, "6px");
      expect(fill.parentNode!.style.width).toBe("100%");
      expectWidth(fill, n, ids.length);
      expect(["", "none"]).toContain(fill.style.transition ?? "");
    }
    check(seventh);
    p.enter(popup.section_public_id);
    expect(p.region.hidden).toBe(true);
    p.enter(seventh);
    check(seventh);
    p.enter(ids[7]!);
    expect(p.region.hidden).toBe(true);
    p.enter(ids[8]!, popup.section_public_id);
    check(ids[8]!);
  });
});

it.each(["dyn_sections", "dyn_counter"] as const)("finishes %s at 2 of 2 when the middle step is skipped", style => {
  const ids = ["start", "optional", "end"];
  let eligible = [0, 2];
  const p = visitor(style, ids.map(screen), { fill: { fills: "steps_passed" },
    sections: { segments: ids.map(id => ({ label: id, screens: [id] })), count_current: true, hide_on: [], hide_unmapped: false },
  }, "start", { visible: () => eligible });
  expectAria(p.region, 1, 2);
  p.enter("end");
  expectAria(p.region, 2, 2);
  if (style === "dyn_counter") {
    expect(p.mount.querySelector("[data-lg-dyn-counter]")!.textContent).toBe("2 / 2");
    expectWidth(fillOf(p.mount, "6px"), 2, 2);
  } else expect(p.mount.textContent).not.toContain("optional");
  eligible = [0, 1, 2];
  p.enter("optional");
  expectAria(p.region, 2, 3);
});
