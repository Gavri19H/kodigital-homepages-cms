import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { readProgressProps, type ProgressLook } from "../src/public/leadgen/dynamic/inpage-progress/model";
import { KEYS_7B } from "../src/public/leadgen/dynamic/keys/7b";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const choices = ["tick", "filled", "number"] as const;
const part = (props: Record<string, unknown>, index = 0) => ({
  type: "InPageProgress", question_id: `progress_${index}`, props,
});

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(choices)("validates and projects %s as stored", done_steps => {
  const props = { done_steps };
  const issues: DynIssue[] = [];
  const read = readProgressProps(props, issues);
  expect(issues).toEqual([]);
  expect(read).toStrictEqual(props);
  expect(validateSectionContent({ components: [part(props)] }).errors).toEqual([]);
  expect(toPublicComponent(part(props)).props).toStrictEqual(props);
});

it("omits an absent choice and gives the allowed choices for an invalid value", () => {
  expect(toPublicComponent(part({})).props).toStrictEqual({});
  const node = part({ done_steps: "other", look: "numbered" });
  const issues: DynIssue[] = [];
  expect(readProgressProps(node.props, issues)).toStrictEqual({ look: "numbered" });
  expect(issues).toMatchObject([{
    path: "props.done_steps", message: "Choose Tick, Filled or Number stays for done steps.",
  }]);
  expect(toPublicComponent(node).props).toStrictEqual({ look: "numbered" });
});

async function openPage(look: ProgressLook) {
  const nodes = [{ look }, ...choices.map(done_steps => ({ look, done_steps }))].map(part);
  const screenIds = ["answers", "plan", "start"];
  const progress = progressArea.project({ sections: {
    segments: screenIds.map(id => ({ label: id, screens: [id] })), hide_on: [], hide_unmapped: false,
  } });
  const partScreen = 2;
  let current = partScreen;
  const sections = screenIds.map((id, i) => ({
    section_public_id: id, components: i === partScreen ? nodes.map(node => toPublicComponent(node)) : [],
  }));
  const markup = nodes.map(node => renderComponent(node, getFunnelDesign())).join("");
  const doc = miniDocument("<html><body>" + sections.map((_, i) =>
    `<section data-lg-section data-lg-index="${i}"${i === current ? "" : " hidden"}>${i === partScreen ? markup : ""}</section>`,
  ).join("") + "</body></html>");
  for (const host of doc.querySelectorAll("[data-lg-dyn]")) {
    Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });
  }
  const browser = new EventTarget() as EventTarget & { __LG_DYN__: { c(name: string, api: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  const screens = doc.querySelectorAll("section");
  browser.__LG_DYN__.c("boot", {
    config: { sections, dyn: { quote: { progress } } }, current: () => current, sectionEl: (i: number) => screens[i],
  });
  const roots = doc.querySelectorAll("[data-lg-inpage-progress]");
  expect(roots).toHaveLength(4);
  return {
    plain: roots[0]!, tick: roots[1]!, filled: roots[2]!, numberStays: roots[3]!,
    backToFirstStep() {
      current = 0;
      showPageSections(doc.root, [current, partScreen]);
    },
  };
}

function drawnDom(root: MiniNode) {
  // Mini-dom serializes attributes and text, and stores assigned styles separately.
  return { html: root.parentNode!.innerHTML, styles: [root, ...root.all()].map(node => node.style) };
}

function markerAppearance(root: MiniNode) {
  return root.querySelectorAll("[data-lg-inpage-marker]").map(({ textContent, style }) => ({
    badge: textContent, background: style.backgroundColor, border: style.borderColor, color: style.color ?? "",
  }));
}

it.each(["numbered", "down_page"] as const)("draws the chosen badges only on completed %s steps", async look => {
  const { plain, tick, filled, numberStays, backToFirstStep } = await openPage(look);
  const brand = "var(--lg-dyn-role-brand_primary)";
  const tinted = { background: `color-mix(in srgb, ${brand} 15%, transparent)`, border: brand, color: "" };
  const solid = { background: brand, border: brand, color: "var(--lg-dyn-role-button_primary_text)" };
  const current = { badge: "3", ...tinted };
  const rows = plain.querySelectorAll("li");
  expect(plain.querySelector('[aria-current="step"]')).toBe(rows[2]);
  expect(markerAppearance(plain)).toEqual([{ badge: "✓", ...tinted }, { badge: "✓", ...tinted }, current]);
  expect(drawnDom(tick)).toEqual(drawnDom(plain));
  expect(markerAppearance(filled)).toEqual([{ badge: "1", ...solid }, { badge: "2", ...solid }, current]);
  expect(markerAppearance(numberStays)).toEqual([{ badge: "1", ...tinted }, { badge: "2", ...tinted }, current]);

  backToFirstStep();
  expect(plain.querySelector('[aria-current="step"]')).toBe(rows[0]);
  for (const root of [tick, filled, numberStays]) expect(markerAppearance(root)).toEqual(markerAppearance(plain));
});

it.each(["dots", "bar", "segments"] as const)("keeps the %s DOM identical for all Done steps choices", async look => {
  const { plain, tick, filled, numberStays } = await openPage(look);
  expect(plain.querySelectorAll("li")).toHaveLength(3);
  for (const root of [tick, filled, numberStays]) expect(drawnDom(root)).toEqual(drawnDom(plain));
});

it("registers the Done steps control on the in-page progress part", () => {
  expect(KEYS_7B.find(key => key.id === "K7b-37")).toStrictEqual({
    id: "K7b-37", record: "part-type:InPageProgress", path: "props.done_steps",
    type: "enum: tick / filled / number", owner: "7b", status: "new", drawnStart: "Tick",
    backs: ["part-in-page-progress/style/done-steps"],
  });
});
