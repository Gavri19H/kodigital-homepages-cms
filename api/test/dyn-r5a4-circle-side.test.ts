// R5-A4: the owner-approved catalogue row "Circle side: Left / Right" (2026-12-10) on the "List with circles" look,
// for Choice (single answer) and Multi-select. Left = no setting (absent); Right = props.dyn.choice_look.circle_side
// "right" (storage, render and save validation: R5-A3). Driven on Walk 07 stress_symptoms as read back from the live
// section (fixtures/r5a2-walk-multi.json), and on the same part as a single-answer Choice.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & { id: number; public_id: string; content_json: string };
const [row] = JSON.parse(readFileSync(new URL("./fixtures/r5a2-walk-multi.json", import.meta.url), "utf8")) as Row[];
afterEach(() => { vi.restoreAllMocks(); });

const content = (): LeadgenSectionContent => JSON.parse(row!.content_json);
const stored = (): LeadgenComponentNode => content().components.find(node => node.internal_field === "stressSymptoms")!;
type Look = Record<string, unknown>;

// The Walk part with the given choice_look (undefined = no layout group), as a Multi-select or a single-answer Choice.
function part(type: "MultiChoiceCardGroup" | "ButtonAnswerGroup", look: Look | undefined): LeadgenComponentNode {
  const base = stored();
  const dyn = { ...(base.props!.dyn as Record<string, unknown>) };
  if (look === undefined) delete dyn.choice_look;
  else dyn.choice_look = look;
  return {
    ...base, type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    props: { ...base.props, dyn },
  } as LeadgenComponentNode;
}

const entryOf = { MultiChoiceCardGroup: "part-multi-select", ButtonAnswerGroup: "part-choice" } as const;

function openInspector(node: LeadgenComponentNode) {
  const entry = entryOf[node.type as keyof typeof entryOf];
  const ctx = { sectionPublicId: null, quoteId: null, live: true };
  const document = miniDocument(engine.renderInspectorV2(ctx, { entries: [entry] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    select(node: LeadgenComponentNode): void; changes(): unknown[];
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  };
  inspector.select(node);
  const field = document.querySelector(`[data-insp-control="${entry}/style/circle-side"]`);
  const pick = (option: "Left" | "Right") => field!.querySelectorAll("[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === option)!.click();
  const pressed = () => field!.querySelectorAll('[aria-pressed="true"]').map(button => button.getAttribute("data-insp-option"));
  return { inspector, field, pick, pressed };
}

const types = ["MultiChoiceCardGroup", "ButtonAnswerGroup"] as const;

it.each(types)("%s: the Circle side row shows only while Look is List with circles", type => {
  for (const look of [{ label: "hidden", look: "list_circles" }, { look: "list_circles", circle_side: "right" }]) {
    const { field, pressed } = openInspector(part(type, look));
    expect(field).not.toBeNull();
    expect(field!.hidden).toBe(false);
    expect(field!.querySelectorAll("[data-insp-option]").map(button => button.getAttribute("data-insp-option"))).toEqual(["Left", "Right"]);
    expect(pressed()).toEqual([look.circle_side === "right" ? "Right" : "Left"]);
  }
  const others: (Look | undefined)[] = [undefined, { label: "hidden" }, { look: "pills" }, { look: "picture_right" }];
  if (type === "MultiChoiceCardGroup") others.push({ look: "list_ticks" });
  for (const look of others) {
    const { field } = openInspector(part(type, look));
    expect(field).not.toBeNull();
    expect(field!.hidden, JSON.stringify(look)).toBe(true);
  }
});

it.each(types)("%s: opening and re-picking write nothing; Right writes only circle_side; Left removes it", type => {
  // Opening (untouched save) and re-picking the shown side write nothing.
  for (const [look, side] of [[{ label: "hidden", look: "list_circles" }, "Left"], [{ look: "list_circles", circle_side: "right" }, "Right"]] as const) {
    const node = part(type, look);
    const before = JSON.stringify(node);
    const { inspector, pick } = openInspector(node);
    expect(inspector.collect(node).changed).toBe(false);
    expect(JSON.stringify(inspector.collect(node).record)).toBe(before);
    pick(side);
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(before);
    expect(JSON.stringify(node)).toBe(before);
  }

  // Right: only choice_look.circle_side is added; every other field keeps its bytes.
  const left = part(type, { label: "hidden", look: "list_circles" });
  const right = openInspector(left);
  right.pick("Right");
  const written = right.inspector.collect(left);
  expect(written.changed).toBe(true);
  expect(written.record).toEqual(part(type, { label: "hidden", look: "list_circles", circle_side: "right" }));
  expect(validateSectionContent({ components: [written.record] }).errors).toEqual([]);

  // Left: the key is removed, nothing else changes.
  const saved = part(type, { label: "hidden", look: "list_circles", circle_side: "right" });
  const back = openInspector(saved);
  back.pick("Left");
  const cleared = back.inspector.collect(saved);
  expect(cleared.changed).toBe(true);
  expect(JSON.stringify(cleared.record)).toBe(JSON.stringify(part(type, { label: "hidden", look: "list_circles" })));
  expect(validateSectionContent({ components: [cleared.record] }).errors).toEqual([]);
});

// Studio's Look picker (studio.swapType): leaving List with circles drops circle_side, which the validator
// refuses on any other look; a saved Right survives re-picking List with circles.
function openStudio(node: LeadgenComponentNode) {
  const section = content();
  section.components = section.components.map(item => item.internal_field === "stressSymptoms" ? node : item);
  const view: StudioSectionView = {
    public_id: row!.public_id, section_name: row!.section_name ?? "Walk", status: row!.status ?? "active",
    activity: row!.activity ?? "Walk", vertical: row!.vertical ?? "Walk", headline_text: row!.headline_text ?? "",
    subheadline_text: row!.subheadline_text ?? null, continue_mode: row!.continue_mode ?? "button",
    address_validation_enabled: false, content: section,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row!.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void;
    __LG_INSPECTOR__?: { studio: { swapType(node: LeadgenComponentNode, target: Record<string, unknown>): boolean } };
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode };
  }());`, {
    document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    fetch: vi.fn(() => new Promise(() => {})), // Studio's background reads; this test drives the model only.
  }) as { select(id: string): void; selected(): LeadgenComponentNode };
  island.select(node.question_id!);
  return { island, swap: (target: Record<string, unknown>) => window.__LG_INSPECTOR__!.studio.swapType(island.selected(), target) };
}

it.each(types)("%s: Studio Look picker drops circle_side when leaving List with circles", type => {
  for (const [option, look] of [["Pills", "pills"], ["Picture on the right", "picture_right"], ["Plain", undefined]] as const) {
    const { island, swap } = openStudio(part(type, { label: "hidden", look: "list_circles", circle_side: "right" }));
    // Re-picking List with circles keeps the saved Right.
    expect(swap({ option: "List with circles", type, look: "list_circles" })).toBe(false);
    expect((island.selected().props!.dyn as Record<string, Look>).choice_look).toEqual({ label: "hidden", look: "list_circles", circle_side: "right" });
    expect(swap({ option, type, ...(look && { look }) })).toBe(true);
    const next = island.selected();
    expect((next.props!.dyn as Record<string, Look>).choice_look).toEqual(look ? { label: "hidden", look } : { label: "hidden" });
    expect(validateSectionContent({ components: [next] }).errors).toEqual([]);
  }
}, 120_000); // Booting Studio takes seconds here and about 3x longer on the GitHub runner.
