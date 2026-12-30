import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { miniDocument } from "./helpers/mini-dom";

afterEach(() => vi.restoreAllMocks());

it("shows a visible reason beside each disabled Unlock after the editor's usage read fails", () => {
  const entry = "part-choice";
  const reportName = entry + "/action/name-in-reports";
  const answerKey = entry + "/action/save-the-answer-as";
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([...specs.SPEC_FILES, {
    lane: "3", entries: [entry], pending: [], bindings: {
      ...std(entry),
      [answerKey]: { kind: "scalar", owner: "part", key: "existing:internal_field", path: "internal_field",
        lock: { when: "live", fields: ["internal_field"] } },
    },
  }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([...specs.TYPE_MAPS, { ButtonAnswerGroup: entry }]);

  // Supply the usage failure marker from the Studio page, then run the real inspector.
  const document = miniDocument(
    '<p id="lg-section-usage-warning" role="alert">Could not check where this section is used — keys stay locked.</p>'
    + renderInspectorV2({ sectionPublicId: "lgs_example", quoteId: null, live: true }),
  );
  const part = { type: "ButtonAnswerGroup", question_id: "q_revenue", question_key: "revenue_report", internal_field: "revenue" };
  const fetch = vi.fn();
  runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__.select(part);", {
    document, window: { addEventListener() {} }, fetch, part,
  });
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  panel.querySelector('[data-insp-tab-btn="Content"]')!.click();

  for (const id of [reportName, answerKey]) {
    const field = panel.querySelector(`[data-insp-control="${id}"]`)!;
    const lock = field.querySelector("[data-insp-lock]")!;
    const button = lock.querySelector("button")!;
    // 99ed2a579 announces a usage failure as an alert.
    const notice = document.getElementById(button.getAttribute("aria-describedby")!)!;
    expect(notice.getAttribute("role")).toBe("alert");
    expect(field.querySelector("input")!.disabled).toBe(true);
    expect(button.textContent).toBe("Unlock…");
    expect(button.disabled).toBe(true);
    expect(notice.textContent).toBe("Could not check where this section is used");
    expect(notice.closest("[hidden]")).toBeNull();
    expect(lock.querySelector('[role="alert"]')).toBe(notice);
    button.click();
    expect(lock.querySelector("dialog")).toBeNull();
  }
  expect(fetch).not.toHaveBeenCalled();

  // The DOM helper does not lay out CSS. Check the served rules for the muted
  // button and the field-local line that can wrap at narrow widths.
  const css = document.querySelector("style[data-insp-styles]")!.textContent;
  const disabled = css.match(/\[data-insp-lock\] > button:disabled[^{}]*\{([^}]+)\}/)?.[1];
  expect(disabled).toContain("background: var(--insp-line)");
  expect(disabled).toContain("color: var(--insp-muted)");
  expect(disabled).toContain("cursor: not-allowed");
  expect(css).toMatch(/\[data-insp-lock\] > button:disabled\[aria-describedby\] \+ \.form-help\s*\{\s*display: block;/);
});
