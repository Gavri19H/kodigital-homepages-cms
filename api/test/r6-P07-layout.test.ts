import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
afterAll(() => vi.unstubAllGlobals());

type Fields = Record<string, any>;
type Part = LeadgenComponentNode & { props: Fields };
type Entry = "columns" | "grid" | "slides" | "foldout" | "sticky";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const realIds: Record<Entry, string> = {
  columns: "q_mxdxujig_6sih", grid: "q_mxeg1t7h_bils", slides: "q_mxes6sew_elwt",
  foldout: "q_mxegklcs_69h7", sticky: "q_mxeqz884_2xvp",
};
const parts = new Map<string, Part>();
function index(nodes: Part[]) {
  for (const node of nodes) {
    parts.set(node.question_id, node);
    index((node.children || []) as Part[]);
  }
}
if (existsSync(snapshot)) {
  for (const row of JSON.parse(readFileSync(snapshot, "utf8"))) index(JSON.parse(row.content_json).components);
} else {
  // Portable snapshot extracts. Keep real content, nesting and child identities in CI as well.
  const screens = JSON.parse(readFileSync(new URL("./fixtures/dyn-g-t10-walk-screens.json", import.meta.url), "utf8"));
  for (const screen of Object.values(screens) as { components: Part[] }[]) index(screen.components);
  const rows = JSON.parse(readFileSync(new URL("./fixtures/wc-3-walk-sections.json", import.meta.url), "utf8"));
  for (const row of rows) index(JSON.parse(row.content_json).components);
}
const sampleType: Record<Entry, string> = { columns: "Columns", grid: "GridContainer", slides: "CardPanel", foldout: "Stack", sticky: "Stack" };
function sample(entry: Entry, dyn: Fields): Part {
  const source = parts.get(realIds[entry]) || [...parts.values()].find(node => node.type === sampleType[entry] && node.children?.length);
  if (!source) throw new Error("Missing snapshot container for " + entry);
  const part = structuredClone(source);
  part.props = { ...part.props, dyn: structuredClone(dyn) };
  return part;
}
const sectionId = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
const answers = [{ id: "answer:areas", label: "Areas", multiChoice: true, choices: [{ value: "legs", label: "Legs" }] },
  { id: "answer:goals", label: "Goals", multiChoice: true, choices: [{ value: "fit", label: "Fitness" }] }];
const popup = "lgs_01M9AXS6A8W666PJ4N1W8SGTT9";
function open(entry: Entry, node: Part, quoteId: number | null = null) {
  const name = "part-" + entry;
  const html = renderInspectorV2({ live: true, quoteId, sectionPublicId: sectionId }, { entries: [name] });
  const document = miniDocument('<div id="lg-section-editor" data-section-public-id="' + sectionId + '"></div>' + html);
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_id: 16 }, { quote_id: 17 }], rules: [] } });
    const id = Number(new URL(url, "http://localhost").searchParams.get("quote_id"));
    if (url.includes("/variables?")) return Response.json({ answers: [answers[id === 17 ? 1 : 0]] });
    if (url.includes("/screens?")) return Response.json({ screens: [{ id: id === 16 ? popup : "lgs_other", name: "Gift " + id, popup: true }] });
    throw new Error("Unexpected editor request " + url);
  });
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, fetch, URLSearchParams });
  api.populate(name, node);
  expect(api.changes()).toEqual([]);
  expect(JSON.stringify(api.collect(node).record)).toBe(JSON.stringify(node));
  expect(api.collect(node).changed).toBe(false);
  function field(id: string) {
    const row = document.querySelector('[data-insp-control="' + name + '/' + id + '"]')!;
    const tab = row.closest("[data-insp-tab]")!.getAttribute("data-insp-tab");
    document.querySelector('[data-insp-tab-btn="' + tab + '"]')!.click();
    return row;
  }
  return { api, field, fetch };
}

const more = "content/settings-for-the-chosen-way/";
const rank = { ranked: true, min: 1, max: 4 };
const scratch = { cover: "success", text: "Tap here", confetti: true, hint: true, popup };
const slide = { mode: "slides", nav: "arrows", transition: "fade" };
type Case = [string, Fields, string, unknown, unknown, string, unknown, unknown];
const layout: Case[] = [
  ["content/show-the-parts-as", { steps: { colour: "success" }, limit: { min: 2 } }, "mode", "Steps", "Ranked list", "limit", { ranked: true, min: 2 }, "wrong"],
  [more + "over-picture-place", { over_picture: { picture: "first", place: "middle" } }, "chips", "Middle", "Bottom", "over_picture.place", "bottom", "wrong"],
  [more + "over-picture-backing", { over_picture: { picture: "first", backing: "card" } }, "chips", "Theme card", "None", "over_picture.backing", undefined, "wrong"],
  [more + "ranked-list-order", { limit: { ...rank, tap_order: "answer:areas" } }, "chips", "By the tap order of an answer", "As built", "limit.tap_order", undefined, "wrong"],
  [more + "ranked-list-colour-by-position", { limit: { ...rank, colour_by_position: true } }, "toggle", true, false, "limit.colour_by_position", false, "wrong"],
  [more + "ranked-list-multi-choice-answer", { limit: { ...rank, tap_order: "answer:areas" } }, "select", "answer:areas", "answer:goals", "limit.tap_order", "answer:goals", "wrong"],
  [more + "scratch-text-on-the-cover", { scratch }, "text", "Tap here", "Reveal my gift", "scratch.text", "Reveal my gift", "x".repeat(81)],
  [more + "scratch-cover", { scratch }, "cover", "A theme colour", "accent", "scratch.cover", "accent", "violet"],
  [more + "scratch-hand-hint-until-the-first-touch", { scratch }, "toggle", true, false, "scratch.hint", false, "wrong"],
  [more + "scratch-confetti-on-reveal", { scratch }, "toggle", true, false, "scratch.confetti", false, "wrong"],
  [more + "scratch-when-revealed-open", { scratch }, "select", popup, "lgs_other", "scratch.popup", "lgs_other", "bad id!"],
];
const cases: [Entry, ...Case][] = [];
for (const entry of ["columns", "grid"] as const) {
  for (const row of layout) cases.push([entry, ...row]);
  cases.push([entry, "animation/" + (entry === "grid" ? "tiles-appear" : "columns-appear"),
    { limit: { min: 2, reveal: "one_by_one", gap_s: 0.65 } }, "reveal",
    entry === "grid" ? "One by one" : "Left then right", entry === "grid" ? "All at once" : "Together",
    "limit", { min: 2 }, { reveal: "sideways" }]);
}
cases.push(["grid", "animation/gap-between-them", { limit: { reveal: "one_by_one", gap_s: 0.65 } }, "number", "0.65", "0.8", "limit.gap_s", 0.8, 6]);
for (const row of [
  ["animation/slides-move", { ...slide, autoplay_s: 4, times: [3], transition_s: 0.7 }, "move", "One at a time", "Continuous scroll", "show_as", { mode: "slides", scroll_s: 30 }, { mode: "slides", scroll_s: 30, nav: "tabs" }],
  ["animation/time-for-one-full-round-continuous-scroll", { mode: "slides", scroll_s: 36 }, "select", "36", "45", "show_as.scroll_s", 45, 11],
  ["animation/time-on-each-slide-optional", { ...slide, times: [3, 6] }, "times", "3", "1.4", "show_as.times", [1.4, 6], [1.3]],
  ["animation/slide-change-takes", { ...slide, transition_s: 0.7 }, "select", "0.7", "0.3", "show_as.transition_s", 0.3, 1.1],
  ["style/space-between-slides", { ...slide, space_between_slides: "medium" }, "chips", "Medium", "Large", "show_as.space_between_slides", "large", "wide"],
  ["style/dot-and-tab-colour", { ...slide, dot_tab_colour: "accent" }, "select", "accent", "success", "show_as.dot_tab_colour", "success", "#fff"],
  ["animation/pause-while-touched", { ...slide, pause_while_touched: true }, "chips", "Yes", "No", "show_as.pause_while_touched", undefined, "no"],
] as Case[]) cases.push(["slides", row[0], { show_as: row[1] }, ...row.slice(2)] as unknown as [Entry, ...Case]);
cases.push(
  ["foldout", "style/title-size", { show_as: { mode: "collapsible" }, display_details: { title_size: "small", line_colour: "accent" } }, "chips", "Small", "Large", "display_details.title_size", "large", "huge"],
  ["foldout", "style/line-colour", { show_as: { mode: "collapsible" }, display_details: { title_size: "large", line_colour: "accent" } }, "select", "accent", "success", "display_details.line_colour", "success", "purple"],
  ["sticky", "style/leave-room-so-nothing-is-covered-footer-last-part-phone-edge", { stick: { to: "top", leave_room: false } }, "toggle", false, true, "stick.leave_room", undefined, "yes"],
);
function set(root: Fields, path: string, value: unknown) {
  const keys = path.split(".");
  const field = keys.pop()!;
  for (const key of keys) root = root[key] ??= {};
  if (value === undefined) delete root[field];
  else root[field] = value;
}
function choose(row: MiniNode, label: string) {
  const btn = row.querySelector('[data-insp-option="' + label + '"]')!;
  expect(btn?.disabled, label).toBe(false);
  btn.click();
}
it.each(cases)("%s/%s reads a stored value, saves only the edit and refuses malformed storage", async (entry, suffix, dyn, kind, before, edit, path, after, bad) => {
  const id = "part-" + entry + "/" + suffix;
  expect(spec.pending, id).not.toContain(id);
  expect(PENDING_CONTROLS[id]).toBeUndefined();
  const node = sample(entry, dyn);
  const ui = open(entry, node);
  const row = ui.field(suffix);
  expect(row.hidden).toBe(false);
  expect(row.querySelector("[data-insp-option-unavailable]")).toBeNull();
  if (["chips", "cover", "mode", "reveal", "move"].includes(kind)) {
    expect(row.querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(before);
    if (kind === "cover") {
      const role = row.querySelector("select")!;
      expect(role.value).toBe("success");
      role.value = String(edit);
      role.fire("change");
    } else choose(row, String(edit));
  } else {
    const input = row.querySelector(kind === "select" || kind === "times" ? "select" : "input")!;
    if (kind === "toggle") {
      expect(input.checked).toBe(before);
      input.checked = Boolean(edit);
    } else {
      expect(input.value).toBe(before);
      if (kind === "select") await vi.waitFor(() => expect(input.querySelectorAll("option").map(option => option.value)).toContain(edit));
      input.value = String(edit);
    }
    input.fire("change");
  }
  const saved = ui.api.collect(node);
  const expected = structuredClone(node);
  if (kind === "mode") delete expected.props.dyn.steps;
  set(expected.props.dyn, path, after);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual(expected);
  expect(validateSectionContent({ components: [expected] }).errors).toEqual([]);
  set(expected.props.dyn, path, bad);
  expect(validateSectionContent({ components: [expected] }).errors.length).toBeGreaterThan(0);
  expect(saved.record.children).toEqual(node.children);
});

it("discovers each using funnel once, and uses the explicit funnel when opened from it", async () => {
  const id = more + "scratch-when-revealed-open";
  for (const quoteId of [null, 16] as const) {
    const ui = open("grid", sample("grid", { scratch }), quoteId);
    const picker = ui.field(id).querySelector("select")!;
    await vi.waitFor(() => expect(picker.querySelectorAll("option").find(option => option.value === popup)?.textContent).toBe("Gift 16"));
    const urls = ui.fetch.mock.calls.map(([url]) => url);
    expect(urls.some(url => url.endsWith("/usage"))).toBe(quoteId === null);
    expect(urls.filter(url => url.includes("/screens?")).length).toBe(quoteId === null ? 2 : 1);
  }
});
it("prunes a reveal-only limit and leaves new parts without P07 settings", () => {
  const node = sample("columns", { limit: { reveal: "one_by_one", gap_s: 0.3 } });
  const ui = open("columns", node);
  choose(ui.field("animation/columns-appear"), "Together");
  expect(ui.api.collect(node).record.props.dyn?.limit).toBeUndefined();
  for (const type of Object.values(sampleType)) {
    const props = ui.api.seedNewPart(type);
    expect(props.dyn?.limit?.reveal).toBeUndefined();
    expect(props.dyn?.display_details).toBeUndefined();
  }
});

// C-20: "When the slides finish" is the section's l4 continue_timing (test/c20-slides-finish.test.ts), never a part key.
it("no longer stores When the slides finish on the part and refuses the retired display_details.finish", () => {
  const node = sample("slides", { show_as: slide });
  const ui = open("slides", node);
  const row = ui.field("action/when-the-slides-finish");
  expect(row.querySelector("[data-insp-option-unavailable]")).toBeNull();
  expect(ui.api.collect(node).changed).toBe(false);
  const retired = sample("slides", { show_as: slide, display_details: { finish: "next" } });
  expect(validateSectionContent({ components: [retired] }).errors.length).toBeGreaterThan(0);
});

// P07 H1: a saved Columns / Grid "Scratch to reveal" reopens as Columns / Grid (its Show the parts as and Scratch ·
// settings live there, catalogue 20-content.js:498-513), while a Stack / Card Scratch card keeps the Scratch card part.
it.each([
  ["columns", "part-columns"], ["grid", "part-grid"],
] as const)("reopens a saved %s Scratch to reveal as %s, on the server and in the Studio client", (entry, expected) => {
  const node = sample(entry, { scratch });
  expect(entryForNode(node)).toBe(expected);
  const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: sectionId }, { entries: [expected, "part-scratch"] });
  const document = miniDocument('<div id="lg-section-editor" data-section-public-id="' + sectionId + '"></div>' + html);
  const fetch = vi.fn(async () => Response.json({ usage: { variants: [], rules: [] }, answers: [], screens: [] }));
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, fetch, URLSearchParams });
  api.select(node);
  const shown = document.querySelectorAll("[data-insp-entry]").filter(panel => !panel.hidden).map(panel => panel.getAttribute("data-insp-entry"));
  expect(shown).toEqual([expected]);
  const row = document.querySelector('[data-insp-control="' + expected + '/content/show-the-parts-as"]')!;
  expect(row.querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Scratch to reveal");
  expect(api.collect(node).changed).toBe(false);
});
it("keeps the Scratch card part for Stack and Card scratch, and other show-as routes for Columns / Grid", () => {
  const container = (type: string, dyn: Fields) => ({ ...sample("columns", {}), type, props: { dyn } }) as unknown as Part;
  expect(entryForNode(container("Stack", { scratch }))).toBe("part-scratch");
  expect(entryForNode(container("Stack", { scratch: { cover: "brand_primary" } }))).toBe("part-scratch");
  expect(entryForNode(container("CardPanel", { scratch }))).toBe("part-scratch");
  expect(entryForNode(container("Columns", { scratch, show_as: { mode: "collapsible" } }))).toBe("part-foldout");
  expect(entryForNode(container("GridContainer", { scratch, show_as: { mode: "slides" } }))).toBe("part-slides");
  expect(entryForNode(container("Columns", {}))).toBe("part-columns");
});

