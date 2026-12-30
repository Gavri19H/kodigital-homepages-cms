import { execFileSync } from "node:child_process";
import { posix } from "node:path";
import { compileFunction, runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { TOAST_LOOKS, toastThemeSection } from "../src/admin/leadgen/dynamic/l5/looks-ui";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { toastViewOf } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { TOAST_STYLES } from "../src/public/leadgen/dynamic/l5/looks";
import { miniDocument } from "./helpers/mini-dom";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
};

function openInspector() {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "layout" }));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  return { client, document };
}

function selectUntouched(client: Inspector, node: LeadgenComponentNode) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const before = JSON.stringify(node);
  client.select(node);
  expect(JSON.stringify(node)).toBe(before);
  const result = client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(before);
}

const children: LeadgenComponentNode[] = [
  { type: "TextBlock", question_id: "left", props: { role: "body", text: "Left column" } },
  { type: "TextBlock", question_id: "right", props: { role: "body", text: "Right column" } },
];
const splitId = "part-columns/style/split";

it("picks each Columns picture, changes only props.ratio, and reopens with the rendered split selected", () => {
  const { client, document } = openInspector();
  const panel = document.querySelector('[data-insp-entry="part-columns"]')!;
  const field = panel.querySelector(`[data-insp-control="${splitId}"]`)!;
  const selected = () => field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option");
  const splits = [["50 / 50", "50/50"], ["60 / 40", "60/40"], ["40 / 60", "40/60"], ["70 / 30", "70/30"]] as const;
  for (const [label, ratio] of splits) {
    const base = { mobile: "keep" };
    const startingProps = ratio === "50/50" ? { ...base, ratio: "60/40" } : base;
    const node: LeadgenComponentNode = { type: "Columns", question_id: "columns", props: startingProps, children };
    selectUntouched(client, node);
    expect(panel.hidden).toBe(false);
    panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
    expect(selected()).toBe(ratio === "50/50" ? "60 / 40" : "50 / 50");

    const picture = field.querySelectorAll("button[data-insp-option]")
      .find(button => button.getAttribute("data-insp-option") === label)!;
    expect(picture.querySelector("[data-insp-drawing] span")).not.toBeNull();
    const expectedProps = ratio === "50/50" ? base : { ...base, ratio };
    const expected = JSON.stringify({ ...node, props: expectedProps });
    picture.click();
    const saved = client.collect(node);
    expect(saved.changed).toBe(true);
    expect(JSON.stringify(saved.record)).toBe(expected);
    selectUntouched(client, saved.record);
    expect(selected()).toBe(label);
    expect(renderComponent(saved.record, getFunnelDesign("default"))).toContain(`data-ratio="${ratio}"`);
  }
});

it("preserves an explicit 50/50 and existing Card backgrounds on open and collect", () => {
  const { client, document } = openInspector();
  selectUntouched(client, { type: "Columns", question_id: "columns", props: { ratio: "50/50" }, children });
  const field = document.querySelector(`[data-insp-control="${splitId}"]`)!;
  expect(field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("50 / 50");

  for (const background of [undefined, "card", "wash", "ghost", "transparent"]) {
    selectUntouched(client, { type: "CardPanel", question_id: "card", children, ...(background && { props: { background } }) });
    expect(document.querySelector('[data-insp-entry="part-card"]')!.hidden).toBe(false);
  }
});

function question(afterAnswer: unknown): LeadgenComponentNode {
  return {
    type: "ButtonAnswerGroup", question_id: "q_time", question_key: "time", internal_field: "preferred_time",
    answer_type: "enum", props: { label: "When?", dyn: { after_answer: afterAnswer } },
    choices: [
      { value: 7, label: "Morning", analytics_id: "morning", icon: "sun", imageMediaId: "sun", image_alt: "Sunrise" },
      { value: false, label: "Later", analytics_id: "later", icon: "clock", imageMediaId: "clock", image_alt: "Clock" },
    ],
  };
}

it.each(["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"] as const)(
  "reads every %s answer in question order, including an answer without a message", type => {
    const action = type === "MultiChoiceCardGroup" ? { then: "message_stay" } : { then: "message_move", delay_ms: 1200 };
    const node: LeadgenComponentNode = {
      ...question({ ...action, messages: { false: { text: "Take your time." } } }),
      type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const before = JSON.stringify(node);
    expect(toastViewOf(node)).toEqual({ questionId: "q_time", answers: ["7", "false"] });
    expect(JSON.stringify(node)).toBe(before);
  },
);

it("uses the Yes/No answer values when the question has no choices array", () => {
  const node: LeadgenComponentNode = {
    type: "TwoButtonYesNo", question_id: "q_ready", internal_field: "ready", answer_type: "boolean",
    props: { yesLabel: "Ready", noLabel: "Later", dyn: { after_answer: {
      then: "message_stay", messages: { false: { text: "Take your time." } },
    } } },
  };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(toastViewOf(node)).toEqual({ questionId: "q_ready", answers: ["true", "false"] });
});

it("requires a question targeted by the editor, an active message mode and a nonempty message map", () => {
  const messages = { false: { text: "Take your time." } };
  const active = question({ then: "message_stay", messages });
  expect(toastViewOf({ ...active, type: "DropdownQuestion" })).toBeNull();
  expect(toastViewOf({ ...active, props: {} })).toBeNull();
  for (const action of [
    { then: "move_after", delay_ms: 500, messages }, { then: "popup", popup: "details", messages },
    { then: "message_stay" }, { then: "message_move", delay_ms: 500, messages: {} },
    { then: "message_stay", messages: ["Later"] },
  ]) expect(toastViewOf(question(action))).toBeNull();
});

it("pairs each stored toast style and label with a picture made from its theme styles", () => {
  expect(TOAST_LOOKS.map(({ stored, option }) => [stored, option])).toEqual([
    ["soft", "Soft"], ["solid", "Solid"], ["outline", "Outline"],
  ]);
  for (const { stored, html } of TOAST_LOOKS) {
    const style = miniDocument(html).querySelector("span")!.getAttribute("style");
    expect(style).toContain(`background:${TOAST_STYLES[stored].bg};`);
    expect(style).toContain(`border:${TOAST_STYLES[stored].border};`);
  }
});

it("renders byte-identical Short messages HTML to a1019481 with and without dyn.toast", () => {
  // Read the original section and its relative imports, including the radio markup and defaults.
  function moduleAtBase(path: string): Record<string, unknown> {
    const source = execFileSync("git", ["show", "a1019481:" + path], { cwd: new URL("../", import.meta.url), encoding: "utf8" });
    const { code } = transformSync(source, { loader: "ts", format: "cjs", target: "es2022" });
    const base = { exports: {} };
    compileFunction(code, ["module", "require"])(base, (id: string) => moduleAtBase(posix.join(posix.dirname(path), id + ".ts")));
    return base.exports;
  }
  const base = moduleAtBase("api/src/admin/leadgen/dynamic/l5/looks-ui.ts").toastThemeSection as typeof toastThemeSection;

  const theme: ThemeRecord = {
    id: "thm_time", name: "Time",
    roles: { brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
      text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  };
  for (const record of [theme, { ...theme, dyn: { toast: { style: "outline", corner: "pill", place: "bottom" } } }]) {
    expect(toastThemeSection.render(record)).toBe(base.render(record));
  }
});
