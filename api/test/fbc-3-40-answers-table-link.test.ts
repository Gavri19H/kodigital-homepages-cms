import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import sections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const table = "part-answers-table";
const viewLink = `a[data-insp-view="${table}"]`;
const questions = CATALOGUE.filter(entry => entry.group === "Parts · Questions");

afterEach(() => { vi.restoreAllMocks(); });

it("places one Full answers table link below each catalogue Answers row that offers it", () => {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false },
    { entries: questions.map(entry => entry.id) }));
  const hosts = questions.filter(entry => !entry.inside).flatMap(entry => entry.controls.filter(control =>
    control.tab === "Content" && control.t === "table" && control.label === "Answers"));
  const links = document.querySelectorAll(viewLink);
  expect(links.map(link => link.closest("[data-insp-control]")!.getAttribute("data-insp-control")))
    .toEqual(hosts.map(control => control.id));
  for (const [index, link] of links.entries()) {
    expect(hosts[index]!.drawn).toMatchObject({ add: expect.stringContaining("Full answers table ›") });
    expect(link.textContent).toBe("Full answers table ›");
    expect(link.getAttribute("href")).toBe("#");
    expect(link.closest('[aria-disabled="true"], [data-insp-widget-slot]')).toBeNull();
    const row = link.parentNode!;
    const slot = row.querySelector("[data-insp-widget-slot]");
    expect(slot).toBeTruthy();
    expect(row.children.indexOf(link)).toBeGreaterThan(row.children.indexOf(slot!));
  }
});

it.each([
  { section: 17, types: ["ButtonAnswerGroup", "DropdownQuestion"] },
  { section: 22, types: ["ImageCardAnswerGrid"] },
  { section: 40, types: ["MultiChoiceCardGroup"] },
])("opens the selected question's table and returns without a write on copied section $section", ({ section, types }) => {
  const row = sections.find(item => item.id === section)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const parts = types.map(type => content.components.find(node => node.type === type)!);
  const entries = parts.map(part => engine.entryForNode(part)!);

  // A read-only field exposes the destination's actual record. The links use their shipped bindings.
  const title = table + "/content/answer-details-open-a-row/title";
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([...specs.SPEC_FILES, {
    lane: "3", entries: [], pending: [],
    bindings: { [title]: { kind: "readonly", source: "computed", describe: "Selected part", path: "question_id" } },
  }]);
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [...entries, table] }));
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Answer options", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row.public_id, quoteId: null });
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const panel = document.querySelector(`[data-insp-entry="${table}"]`)!;
  // MiniNode lacks the DOM primitive C2 uses to insert Back before the tabs.
  Object.assign(panel, { insertBefore(node: MiniNode, reference: MiniNode | null) {
    if (!reference) return panel.appendChild(node);
    node.parentNode?.removeChild(node);
    panel.childNodes.splice(panel.childNodes.indexOf(reference), 0, node);
    node.parentNode = panel;
    return node;
  } });
  const localStorage = { getItem: () => null, setItem: vi.fn() };
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const studio: { select(id: string): void; collect(): { content_json: string }; canSave(): boolean; changes(): unknown[] } =
    runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
      return { select: selectComponent, collect: collectSection, canSave: inspectorApi.canSave, changes: inspectorApi.changes };
    }());`, { document, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: async () => Response.json({}),
      window: { localStorage, location: { search: "?inspector=2", href: "https://studio.test/" }, addEventListener() {} } });
  function expectUntouched() {
    expect(studio.changes()).toEqual([]);
    expect(studio.canSave()).toBe(false);
    expect(studio.collect().content_json).toBe(row.content_json);
    expect(localStorage.setItem).not.toHaveBeenCalled();
  }
  for (const [index, part] of parts.entries()) {
    studio.select(part.question_id);
    const host = document.querySelector(`[data-insp-entry="${entries[index]}"]`)!;
    expect(host.hidden).toBe(false);
    expect(host.querySelector(viewLink)!.click().defaultPrevented).toBe(true);
    expect(host.hidden).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector(`[data-insp-control="${title}"]`)!.querySelector("input")!.value).toBe(part.question_id);
    // Design: checklist D-10, S0 ruling on rows 1524 and 1537. The saved-values switch is a developer tool; the table's own tools stay usable here.
    expect(panel.querySelectorAll("input").filter(input => /saved values on the preview/.test(input.getAttribute("aria-label") ?? ""))).toEqual([]);
    const tool = panel.querySelector(`[data-insp-control="${table}/content/row-tools"]`)!.querySelector("button")!;
    const hidden = tool.closest("[hidden]");
    expect(hidden && Object.fromEntries(hidden.attrs)).toBeNull();
    expectUntouched();
    panel.querySelector("[data-insp-back]")!.click();
    expect(panel.hidden).toBe(true);
    expect(host.hidden).toBe(false);
    expectUntouched();
  }
});
