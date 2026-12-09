import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { readProgressProps } from "../src/public/leadgen/dynamic/inpage-progress/model";
import { KEYS_7B } from "../src/public/leadgen/dynamic/keys/7b";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const stepTexts = [
  "Invite a friend with your link",
  "They join and walk their first week",
  "You both get a month free",
];
const segments = [
  { label: "Answers", screens: ["answers"] },
  { label: "Your plan", screens: ["plan"] },
  { label: "Start", screens: ["start"] },
];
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

it("accepts and projects step texts as stored", () => {
  for (const texts of [stepTexts, [], ["  keep both spaces  ", "", ...Array<string>(6).fill("x".repeat(120))]]) {
    const props = { step_texts: texts };
    const issues: DynIssue[] = [];
    const read = readProgressProps(props, issues);
    expect(issues).toEqual([]);
    expect(read).toStrictEqual(props);
    expect(validateSectionContent({ components: [part(props)] }).errors).toEqual([]);
    expect(toPublicComponent(part(props)).props).toStrictEqual(props);
  }
  expect(toPublicComponent(part({})).props).toStrictEqual({});
});

it.each([
  ["nine entries", Array<string>(9).fill("text"), "Enter up to 8 step texts."],
  ["a non-string entry", ["valid", 2], "Enter up to 8 step texts."],
  ["a missing array entry", Array(1), "Enter up to 8 step texts."],
  ["a scalar", "text", "Enter up to 8 step texts."],
  ["121 characters", ["x".repeat(121)], "Each step text can be up to 120 characters."],
] as const)("rejects %s and omits the invalid list from projection", (_name, value, message) => {
  const issues: DynIssue[] = [];
  expect(readProgressProps({ look: "down_page", step_texts: value }, issues)).toStrictEqual({ look: "down_page" });
  expect(issues).toEqual([expect.objectContaining({ path: "props.step_texts", message })]);
});

async function renderParts(...props: Record<string, unknown>[]): Promise<MiniNode[]> {
  const nodes = props.map(part);
  const progress = progressArea.project({ sections: { segments, hide_on: [], hide_unmapped: false } });
  const sections = segments.map(({ screens }, i) => ({
    section_public_id: screens[0], components: i === 1 ? nodes.map(node => toPublicComponent(node)) : [],
  }));
  const markup = nodes.map(node => renderComponent(node, getFunnelDesign())).join("");
  const doc = miniDocument("<html><body>" + sections.map((_, i) =>
    `<section data-lg-section data-lg-index="${i}"${i === 1 ? "" : " hidden"}>${i === 1 ? markup : ""}</section>`,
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
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  const screens = doc.querySelectorAll("section");
  browser.__LG_DYN__.c("boot", {
    config: { sections, dyn: { quote: { progress } } }, current: () => 1, sectionEl: (i: number) => screens[i],
  });
  return doc.querySelectorAll("[data-lg-inpage-progress]");
}

it("draws the three catalogue texts under their corresponding segment labels", async () => {
  const [root] = await renderParts({ look: "down_page", step_texts: stepTexts });
  const list = root!.querySelector("ol")!;
  const rows = list.querySelectorAll("li");
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const label = row.querySelector("[data-lg-inpage-label]")!;
    const lines = row.querySelectorAll("span[data-lg-inpage-text]");
    expect(label.textContent).toBe(segments[i]!.label);
    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(row.all().indexOf(line)).toBeGreaterThan(row.all().indexOf(label));
    expect(line.textContent).toBe(stepTexts[i]);
    expect(line.style.color).toBe("var(--lg-dyn-role-text_muted)");
    expect(parseFloat(line.style.fontSize!)).toBeLessThan(parseFloat(label.style.fontSize ?? list.style.fontSize!));
  });
});

it("preserves empty positions, displays markup literally and ignores texts past the last step", async () => {
  const [root] = await renderParts({ look: "down_page", step_texts: ["", "<b>x</b>", "", "extra"] });
  expect(root!.querySelectorAll("li").map(row => row.querySelector("[data-lg-inpage-text]")?.textContent))
    .toEqual([undefined, "<b>x</b>", undefined]);
  expect(root!.querySelector("b")).toBeNull();
  expect(root!.textContent).not.toContain("extra");
});

function drawnDom(root: MiniNode) {
  // Mini-dom keeps DOM-assigned styles separately from serialized attributes.
  return { html: root.parentNode!.innerHTML, styles: [root, ...root.all()].map(node => node.style) };
}

it.each(["numbered", "dots", "bar", "segments"])("draws identical %s DOM with or without step texts", async look => {
  const [plain, withTexts] = await renderParts({ look }, { look, step_texts: stepTexts });
  expect(plain!.querySelectorAll("li")).toHaveLength(3);
  expect(withTexts!.querySelector("[data-lg-inpage-text]")).toBeNull();
  expect(drawnDom(withTexts!)).toEqual(drawnDom(plain!));
});

it("keeps the original vertical rows for missing, empty or blank step texts", async () => {
  const look = "down_page";
  const [plain, empty, blank] = await renderParts({ look }, { look, step_texts: [] }, { look, step_texts: ["", ""] });
  const rows = plain!.querySelectorAll("li");
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(row.children).toEqual([row.querySelector("[data-lg-inpage-marker]"), row.querySelector("[data-lg-inpage-label]")]);
  }
  expect(drawnDom(empty!)).toEqual(drawnDom(plain!));
  expect(drawnDom(blank!)).toEqual(drawnDom(plain!));
});

it("registers K7b-36 for the catalogue Step text list on the part", () => {
  expect(KEYS_7B.find(key => key.id === "K7b-36")).toStrictEqual({
    id: "K7b-36", record: "part-type:InPageProgress", path: "props.step_texts",
    type: "string[] (≤ 8, one per step in step order)", owner: "7b", status: "new",
    backs: ["part-in-page-progress/content/text-under-each-step-steps-down-the-page/step-text"],
  });
});
