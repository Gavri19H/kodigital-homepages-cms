// WC-1b: the Studio swapType hook switches a Choice between Buttons and Icon cards (and the Buttons looks),
// driven on Walk 01 motivation copied verbatim from the production snapshot (F/prod-snapshot-3, quote 16 walk).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & { id: number; public_id: string; content_json: string };
const [row] = JSON.parse(readFileSync(new URL("./fixtures/wc-1b-walk-choice.json", import.meta.url), "utf8")) as Row[];
afterEach(() => { vi.restoreAllMocks(); });

type Target = { option: string; type: string; look?: string; format?: string };
function openStudio() {
  const content: LeadgenSectionContent = JSON.parse(row!.content_json);
  const part = content.components.find(node => node.internal_field === "motivation")!;
  const view: StudioSectionView = {
    public_id: row!.public_id, section_name: row!.section_name ?? "Walk", status: row!.status ?? "active",
    activity: row!.activity ?? "Walk", vertical: row!.vertical ?? "Walk", headline_text: row!.headline_text ?? "",
    subheadline_text: row!.subheadline_text ?? null, continue_mode: row!.continue_mode ?? "button",
    address_validation_enabled: false, content,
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
    __LG_INSPECTOR__?: { studio: { swapType(node: LeadgenComponentNode, target: Target): boolean } };
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, collectSection: collectSection };
  }());`, { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn() }) as {
    select(id: string): void; selected(): LeadgenComponentNode; collectSection(): { content_json: string };
  };
  island.select(part.question_id!);
  return { island, swap: (target: Target) => window.__LG_INSPECTOR__!.studio.swapType(island.selected(), target) };
}

it("Walk 01: Icon cards -> Buttons -> Pills -> Icon cards keeps answers, ids and every other field and restores the bytes", () => {
  const { island, swap } = openStudio();
  const original = JSON.stringify(island.selected());
  const base = JSON.parse(original) as LeadgenComponentNode;
  expect(base.type).toBe("IconCardAnswerGrid");

  expect(swap({ option: "Buttons", type: "ButtonAnswerGroup" })).toBe(true);
  expect(island.selected()).toEqual({ ...base, type: "ButtonAnswerGroup" });
  expect(JSON.stringify(island.selected())).toBe(original.replace('"type":"IconCardAnswerGrid"', '"type":"ButtonAnswerGroup"'));

  expect(swap({ option: "Pills", type: "ButtonAnswerGroup", look: "pills" })).toBe(true);
  const dyn = base.props!.dyn as Record<string, Record<string, unknown>>;
  expect(island.selected()).toEqual({
    ...base, type: "ButtonAnswerGroup",
    props: { ...base.props, dyn: { ...dyn, choice_look: { ...dyn.choice_look, look: "pills" } } },
  });

  // The current choice is a no-op for the hook.
  expect(swap({ option: "Pills", type: "ButtonAnswerGroup", look: "pills" })).toBe(false);

  expect(swap({ option: "Icon cards", type: "IconCardAnswerGrid" })).toBe(true);
  expect(JSON.stringify(island.selected())).toBe(original);
  expect(island.collectSection().content_json).toBe(row!.content_json);
}, 60_000); // About 5.5 s locally; the GitHub runner is about 3x slower.

it("refuses card targets for a non-choice part and keeps the Accept-format path", () => {
  const { island, swap } = openStudio();
  const original = JSON.stringify(island.selected());
  expect(swap({ option: "Picture answers", type: "ImageCardAnswerGrid" })).toBe(false);
  expect(swap({ option: "Phone", type: "PhoneInputQuestion", format: "phone" })).toBe(false);
  expect(JSON.stringify(island.selected())).toBe(original);
});
