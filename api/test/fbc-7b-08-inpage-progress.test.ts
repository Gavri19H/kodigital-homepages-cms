import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const type = "InPageProgress";
const pack = "inpage-progress";
const looks = ["numbered", "dots", "bar", "segments", "down_page"] as const;
const part = (props: Record<string, unknown> = {}) => ({ type, question_id: "progress", props });
const segments = [
  { label: "First", screens: ["start", "removed"] },
  { label: "Details <b>&</b>", screens: ["details", "more", "popup"] },
  { label: "Finish", screens: ["end"] },
];
const settings = { sections: { segments, hide_on: [], hide_unmapped: false } };
const progress = progressArea.project(settings)!;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function definition() {
  const def = dynComponents().find(component => component.type === type);
  expect(def, "registered InPageProgress component").toBeDefined();
  return def!;
}

it("registers a neutral library tile and selects the pack only on a funnel containing the part", () => {
  expect(definition().packs).toEqual([pack]);
  const tiles = dynLibraryTiles().filter(tile => tile.defaultType === type);
  expect(tiles).toHaveLength(1);
  expect(tiles[0]).toMatchObject({ lane: pack, label: "In-page progress", defaultProps: {}, svg: expect.stringContaining("<svg") });
  // RULING C-16: a newly added In-page progress part gets the design's Steps appear "One by one" written at creation.
  expect(tiles[0]!.defaultProps).toStrictEqual({ dyn: { limit: { reveal: "one_by_one" } } });

  const classic = { sections: [{ components: [{ type: "StepIndicator", question_id: "old", props: {} }] }] };
  const asConfig = (config: object) => config as LeadgenPublicConfig;
  expect(usesDynamic(asConfig(classic))).toBe(false);
  expect(packsFor(asConfig(classic))).toEqual({ first: [], later: [] });
  const mapOnly = packsFor(asConfig({ ...classic, dyn: { quote: { progress } } }));
  expect([...mapOnly.first, ...mapOnly.later]).not.toContain(pack);
  const withPart = asConfig({ sections: [...classic.sections, { components: [toPublicComponent(part())] }] });
  expect(usesDynamic(withPart)).toBe(true);
  expect(packsFor(withPart).first).not.toContain(pack);
  expect(packsFor(withPart).later).toContain(pack);
});

it("accepts all five stored looks and leaves an untouched look absent in public props", () => {
  const def = definition();
  expect(def.validate({ type })).toEqual([]);
  expect(def.project({ type })).toStrictEqual({ props: {} });
  for (const props of [{}, ...looks.map(look => ({ look }))]) {
    const node = part(props);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).props).toStrictEqual(props);
  }
});

it("reports the offending settings in plain language and projects only supported fields", () => {
  const def = definition();
  const unknown = part({ look: "wheel", steps: ["Private step"] });
  const errors = def.validate(unknown);
  expect(errors).toHaveLength(2);
  expect(errors).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: "props.look", message: expect.stringMatching(/numbered.*dots.*bar.*segments.*down the page/i) }),
    expect.objectContaining({ path: "props.steps", message: expect.stringMatching(/steps/i) }),
  ]));
  for (const props of [null, false, "dots", []]) {
    expect(def.validate({ type, props })).toEqual([expect.objectContaining({ path: "props", message: expect.any(String) })]);
  }
  expect(def.project(unknown)).toEqual({ props: {} });
  expect(def.project(part({ look: "dots", steps: [] }))).toEqual({ props: { look: "dots" } });
  const withMotion = part({ dyn: { motion: { enter: "fade" } } });
  expect(validateSectionContent({ components: [withMotion] }).errors).toEqual([]);
  expect(toPublicComponent(withMotion)).toMatchObject({ props: {}, dyn: { motion: { enter: "fade" } } });
});

type BrowserRuntime = {
  c(key: string, ...args: unknown[]): unknown;
  register(lane: string, hooks: object): void;
  vars(ref: string): unknown;
};

async function openPage(props: Record<string, unknown>, map: ProgressSettings | null = progress, late = false) {
  const node = part(props);
  const publicPart = toPublicComponent(node);
  const sections = ["start", "popup", "details", "more", "unmapped", "end"].map((id, index) => ({
    section_public_id: id, section_index: index, components: [publicPart],
    ...(id === "popup" && { display_mode: "popup" }),
  }));
  const config = { sections, ...(map && { dyn: { quote: { progress: map } } }) };
  let current = 2;
  const html = renderComponent(node, getFunnelDesign());
  const doc = miniDocument("<html><head></head><body>" + sections.map((section, i) =>
    `<section data-lg-section data-lg-index="${i}"${i === current ? "" : " hidden"}>${html}</section>`,
  ).join("") + "</body></html>");
  const screens = doc.querySelectorAll("section");
  for (const host of doc.querySelectorAll("[data-lg-dyn]")) {
    Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });
  }
  const shell = (i = current) => screens[i]!.querySelector("[data-lg-inpage-progress]")!;
  const placeholder = shell();
  expect(placeholder, "server-rendered progress placeholder").toBeTruthy();
  expect(placeholder.textContent).toBe("");
  const size = placeholder.getAttribute("style");
  expect(size).toMatch(/(?:^|;)(?:block-size|height):\s*[1-9][.\d]*(?:rem|px)/);

  const browser = new EventTarget() as EventTarget & { __LG_DYN__: BrowserRuntime };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  // Surface any exception the real registry would otherwise log and recover from.
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = browser.__LG_DYN__;
  const registration = vi.spyOn(runtime, "register");
  if (map) await vi.importActual("../src/public/leadgen/dynamic/l6/client/pack-text");
  const boot = () => runtime.c("boot", { config, current: () => current, sectionEl: (i: number) => screens[i] });
  if (late) boot();
  await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  if (!late) boot();
  expect(registration).toHaveBeenCalledWith(pack, expect.any(Object));
  expect(shell()).toBe(placeholder);
  expect(shell().getAttribute("style")).toBe(size);
  return {
    shell, runtime, browser,
    enter(id: string, alsoShown?: string) {
      current = sections.findIndex(section => section.section_public_id === id);
      const indices = [current];
      if (alsoShown) indices.push(sections.findIndex(section => section.section_public_id === alsoShown));
      showPageSections(doc.root, indices);
    },
  };
}

const labels = (root: MiniNode) => root.querySelectorAll("[data-lg-inpage-label]").map(label => label.textContent);
const currentLabel = (root: MiniNode) => root.querySelector('[aria-current="step"]')?.querySelector("[data-lg-inpage-label]")?.textContent;

it.each(looks)("draws the %s look inside its reserved space with the mapped second step current", async look => {
  const page = await openPage(look === "numbered" ? {} : { look });
  const root = page.shell();
  expect(root.closest("[hidden]")).toBeNull();
  expect(root.getAttribute("data-lg-inpage-progress")).toBe(look);
  expect(root.querySelector("b")).toBeNull();
  expect(labels(root)).toEqual(segments.map(segment => segment.label));
  expect(currentLabel(root)).toBe(segments[1]!.label);
  const list = root.querySelector("ol")!;
  expect(list.getAttribute("aria-label")).toBe("Progress");
  expect(list.style.flexDirection).toBe(look === "down_page" ? "column" : "row");
  const marks = list.querySelectorAll("[data-lg-inpage-marker]");
  if (look === "bar") {
    expect(marks).toHaveLength(0);
    expect(parseFloat(root.querySelector("[data-lg-inpage-fill]")!.style.width!)).toBeCloseTo(200 / 3);
  } else {
    expect(marks).toHaveLength(3);
    if (look === "segments") expect(marks[1]!.style.width).toBe("100%");
    else expect(marks[1]!.style.borderRadius).toBe("50%");
    if (look === "numbered" || look === "down_page") {
      expect(marks.map(mark => mark.textContent)).toEqual(["✓", "2", "3"]);
    } else {
      expect(marks.every(mark => mark.textContent === "")).toBe(true);
    }
  }
  const styles = root.all().flatMap(el => Object.values(el.style)).join(" ");
  expect(styles).toContain("var(--lg-dyn-role-border");
  expect(styles).toContain("var(--lg-dyn-role-brand_primary");
  expect(styles).toContain("var(--lg-dyn-role-text_primary");
});

it("replays a late-loaded pack and tracks the current screen through grouped screens, pop-ups and Back", async () => {
  const page = await openPage({ look: "bar" }, progress, true);
  expect(currentLabel(page.shell())).toBe(segments[1]!.label);
  page.enter("more");
  expect(currentLabel(page.shell())).toBe(segments[1]!.label);
  page.enter("end", "start");
  expect(currentLabel(page.shell())).toBe("Finish");
  expect(page.shell().querySelector("[data-lg-inpage-fill]")!.style.width).toBe("100%");
  page.enter("popup");
  expect(page.shell().closest("[hidden]")).toBeTruthy();
  page.enter("unmapped");
  expect(labels(page.shell())).toHaveLength(3);
  expect(currentLabel(page.shell())).toBeUndefined();
  page.enter("details");
  expect(currentLabel(page.shell())).toBe(segments[1]!.label);
  expect(page.shell().querySelectorAll('[aria-current="step"]')).toHaveLength(1);
});

it("brings the current step into view inside a long vertical list", async () => {
  const map = progressArea.project({ sections: { ...settings.sections, segments: [
    ...Array.from({ length: 7 }, (_, i) => ({ label: String(i + 1), screens: [] })),
    { label: "Last", screens: ["end"] },
  ] } })!;
  const page = await openPage({ look: "down_page" }, map);
  const root = page.shell(5);
  // mini-dom has no layout engine. Give the viewport and last row their measured edges.
  Object.assign(root, { clientHeight: 96, scrollHeight: 264, scrollTop: 0, getBoundingClientRect: () => ({ top: 20, bottom: 116 }) });
  root.querySelectorAll("li")[7]!.getBoundingClientRect = () => ({
    top: 258, bottom: 284, height: 26, left: 0, right: 100, width: 100,
  });
  page.enter("end");
  await Promise.resolve();
  expect(currentLabel(root)).toBe("Last");
  expect(root).toHaveProperty("scrollTop", 168);
});

it("uses the existing progress label formatter for a mapped label containing a picked value", async () => {
  const map = progressArea.project({ sections: { ...settings.sections, segments: [
    segments[0], { label: "{{v:name}}", screens: ["details"], spans: { name: { var: "ready:name" } } }, segments[2],
  ] } })!;
  const page = await openPage({}, map);
  page.runtime.vars = ref => ref === "ready:name" ? "Chosen & ready" : undefined;
  page.browser.dispatchEvent(new Event(EVENT_DYN_VARS));
  expect(currentLabel(page.shell())).toBe("Chosen & ready");
});

it.each([null, {}, { sections: { ...settings.sections, segments: [] } }])(
  "hides the part without drawing steps when the segment map is missing or empty (%j)", async map => {
    const page = await openPage({}, map);
    for (const id of ["details", "end"]) {
      page.enter(id);
      expect(page.shell().closest("[hidden]")).toBeTruthy();
      expect(page.shell().closest("[data-lg-dyn]")!.hidden).toBe(true);
      expect(page.shell().textContent).toBe("");
      expect(page.shell().querySelector("ol")).toBeNull();
    }
  },
);
