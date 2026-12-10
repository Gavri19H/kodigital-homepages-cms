// R5-A2: the Multi-select Look picker was drawn disabled ("Not available yet") although the catalogue
// defines its looks and choice_look.look stores them. Ruling C-6: "List with circles" follows the approved
// catalogue drawing (circle on the left, ahead of the answer media); the catalogue has no circle-side control.
// Driven on Walk 07 stress_symptoms as read back from the live section (fixtures/r5a2-walk-multi.json).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { computedLayers, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument } from "./helpers/mini-dom";

type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & { id: number; public_id: string; content_json: string };
const [row] = JSON.parse(readFileSync(new URL("./fixtures/r5a2-walk-multi.json", import.meta.url), "utf8")) as Row[];
afterEach(() => { vi.restoreAllMocks(); });

const content = (): LeadgenSectionContent => JSON.parse(row!.content_json);
const stored = (): LeadgenComponentNode => content().components.find(node => node.internal_field === "stressSymptoms")!;
type Target = { option: string; type: string; look?: string; format?: string };

function openStudio() {
  const view: StudioSectionView = {
    public_id: row!.public_id, section_name: row!.section_name ?? "Walk", status: row!.status ?? "active",
    activity: row!.activity ?? "Walk", vertical: row!.vertical ?? "Walk", headline_text: row!.headline_text ?? "",
    subheadline_text: row!.subheadline_text ?? null, continue_mode: row!.continue_mode ?? "button",
    address_validation_enabled: false, content: content(),
  };
  // The swap remains inside Multi-select throughout this real Studio round trip.
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(context => render(context, { entries: ["part-multi-select"] }));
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
  }());`, {
    document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    fetch: vi.fn(() => new Promise(() => {})), // Studio's background reads; this test drives the model only.
  }) as {
    select(id: string): void; selected(): LeadgenComponentNode; collectSection(): { content_json: string };
  };
  island.select(stored().question_id!);
  return { island, swap: (target: Target) => window.__LG_INSPECTOR__!.studio.swapType(island.selected(), target) };
}

it("Walk 07: Icon cards -> each list look -> Icon cards keeps answers, ids and every other field and restores the bytes", () => {
  const { island, swap } = openStudio();
  const original = JSON.stringify(island.selected());
  const base = JSON.parse(original) as LeadgenComponentNode;
  const dyn = base.props!.dyn as Record<string, Record<string, unknown>>;
  expect(base.type).toBe("MultiChoiceCardGroup");
  expect(dyn.choice_look).toEqual({ label: "hidden" });

  for (const [option, look] of [
    ["List with circles", "list_circles"], ["List with tick boxes", "list_ticks"], ["Pills", "pills"], ["Picture on the right", "picture_right"],
  ] as const) {
    expect(swap({ option, type: "MultiChoiceCardGroup", look })).toBe(true);
    const next = island.selected();
    expect(next).toEqual({ ...base, props: { ...base.props, dyn: { ...dyn, choice_look: { label: "hidden", look } } } });
    expect(validateSectionContent({ components: [next] }).errors).toEqual([]);
    // Re-picking the current look writes nothing.
    const now = JSON.stringify(next);
    expect(swap({ option, type: "MultiChoiceCardGroup", look })).toBe(false);
    expect(JSON.stringify(island.selected())).toBe(now);
  }
  // A Multi-select never becomes a single-answer part through this picker.
  expect(swap({ option: "Buttons", type: "ButtonAnswerGroup" })).toBe(false);
  expect(swap({ option: "Icon cards", type: "MultiChoiceCardGroup" })).toBe(true);
  expect(JSON.stringify(island.selected())).toBe(original);
  expect(island.collectSection().content_json).toBe(row!.content_json);
}, 60_000); // Booting Studio takes seconds here and about 3x longer on the GitHub runner.

it("draws the Multi-select Look enabled, shows the stored look, and opening or re-picking it writes nothing", () => {
  const node = stored();
  const before = JSON.stringify(node);
  const ctx = { sectionPublicId: null, quoteId: null, live: true };
  const document = miniDocument(engine.renderInspectorV2(ctx, { entries: ["part-multi-select"] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} }) as {
    select(node: LeadgenComponentNode): void; changes(): unknown[];
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  };
  inspector.select(node);
  const look = document.querySelector('[data-insp-control="part-multi-select/style/look"]')!;
  expect(look.querySelector("[data-insp-pending-note]")).toBeNull();
  const buttons = look.querySelectorAll("[data-insp-option]");
  expect(buttons.filter(button => !button.hasAttribute("disabled")).map(button => button.getAttribute("data-insp-option")))
    .toEqual(["List with tick boxes", "List with circles", "Picture on the right", "Buttons", "Pills", "Icon cards", "2 per row", "3 per row"]);
  expect(buttons.filter(button => button.hasAttribute("disabled"))).toEqual([]);
  expect(look.querySelectorAll('[aria-pressed="true"]').map(button => button.getAttribute("data-insp-option"))).toEqual(["Icon cards"]);
  buttons.find(button => button.getAttribute("data-insp-option") === "Icon cards")!.click();
  expect(inspector.changes()).toEqual([]);
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
});

it.each(["ButtonAnswerGroup", "MultiChoiceCardGroup"])("List with circles on %s: the circle first, as the catalogue draws it", type => {
  const base = stored();
  const node = {
    ...base, type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    props: { ...base.props, dyn: { ...(base.props!.dyn as Record<string, unknown>), choice_look: { label: "hidden", look: "list_circles" } } },
  } as LeadgenComponentNode;
  const html = renderComponent(node, defaultFunnelDesign);
  expect(html).toContain('data-l2-look="list_circles"');
  const elements = parseDom(`<main data-funnel-design="default-funnel">${html}</main>`);
  const rows = elements.filter(el => el.attrs.has("data-lg-choice"));
  expect(rows).toHaveLength(5);
  const rules = [...rulesFor(funnelChromeCss(defaultFunnelDesign), "mobile"), ...rulesFor(answerMediaPreviewCss([node]), "mobile")];
  for (const row of rows) {
    const { own, pseudos } = computedLayers(rules, row, elements);
    expect(own.get("text-align")?.value).toBe("left");
    const circle = pseudos.get("::before")!;
    expect(circle.get("border-radius")?.value).toBe("50%");
    // ::before is the row's first box; nothing moves it after the label or pushes it to the far end.
    expect(circle.get("order")?.value ?? "-2").toBe("-2");
    expect(circle.get("margin-inline-start")).toBeUndefined();
  }
});

it("keeps the tick box ahead of the answer media in List with tick boxes", () => {
  const base = stored();
  const node = { ...base, props: { ...base.props, dyn: { ...(base.props!.dyn as Record<string, unknown>), choice_look: { look: "list_ticks" } } } } as LeadgenComponentNode;
  const elements = parseDom(`<main data-funnel-design="default-funnel">${renderComponent(node, defaultFunnelDesign)}</main>`);
  const rules = [...rulesFor(funnelChromeCss(defaultFunnelDesign), "mobile"), ...rulesFor(answerMediaPreviewCss([node]), "mobile")];
  for (const row of elements.filter(el => el.attrs.has("data-lg-choice"))) {
    const box = computedLayers(rules, row, elements).pseudos.get("::before")!;
    expect(box.get("order")?.value).toBe("-2");
    expect(box.get("margin-inline-start")).toBeUndefined();
  }
});

// R5-A3: choice_look.circle_side. Absent = Left (catalogue); "right" = text left, circle at the far end
// (approved walk renders 01/05/08). Only List with circles accepts it.
function circles(type: string, extra: Record<string, unknown>): LeadgenComponentNode {
  const base = stored();
  return {
    ...base, type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    props: { ...base.props, dyn: { ...(base.props!.dyn as Record<string, unknown>), choice_look: { look: "list_circles", ...extra } } },
  } as LeadgenComponentNode;
}

it.each(["ButtonAnswerGroup", "MultiChoiceCardGroup"])("Circle side Right on %s: text left, circle at the far end", type => {
  const node = circles(type, { circle_side: "right" });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const html = renderComponent(node, defaultFunnelDesign);
  expect(html).toContain('data-l2-circle="right"');
  const elements = parseDom(`<main data-funnel-design="default-funnel">${html}</main>`);
  const rules = [...rulesFor(funnelChromeCss(defaultFunnelDesign), "mobile"), ...rulesFor(answerMediaPreviewCss([node]), "mobile")];
  const rows = elements.filter(el => el.attrs.has("data-lg-choice"));
  expect(rows).toHaveLength(5);
  for (const row of rows) {
    const { own, pseudos } = computedLayers(rules, row, elements);
    expect(own.get("text-align")?.value).toBe("left");
    const circle = pseudos.get("::before")!;
    expect(circle.get("order")?.value).toBe("1");
    expect(circle.get("margin-inline-start")?.value).toBe("auto");
  }
});

it("leaves List with circles without a circle side byte-identical, and refuses the side on other looks", () => {
  const plain = circles("MultiChoiceCardGroup", {});
  expect(renderComponent(plain, defaultFunnelDesign)).not.toContain("data-l2-circle");
  expect(validateSectionContent({ components: [circles("MultiChoiceCardGroup", { circle_side: "left" })] }).errors).not.toEqual([]);
  const ticks = circles("MultiChoiceCardGroup", { look: "list_ticks", circle_side: "right" });
  expect(validateSectionContent({ components: [ticks] }).errors).not.toEqual([]);
});
