// FIX-Z3 (re-review A2: M8, M6, M7). Regression pins; the person's path is driven in Chromium
// (evidence B/R6/Z3: m8-*.log, m6-*.log, m7-*.log and shots/).
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
// Load order as the editor loads it (the inspector engine first; spec/index sits on an import cycle).
import "../src/admin/leadgen/inspector/engine";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import {
  FUNNEL_TOOL_SCREEN_TABS, QUOTE_OFFER_SCREEN_TABS, QUOTE_OFFER_SCREENS_SCRIPT,
} from "../src/admin/leadgen/inspector/quote-offer-screens";
import { quoteScreensScript } from "../src/admin/leadgen/inspector/spec/screens-engine";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { miniDocument } from "./helpers/mini-dom";

describe("M8: each Funnel tools screen opens from the funnel editor tab a person looks for it on", () => {
  const six = { "fn-board": "builder", "fn-ab": "ab", "fn-analytics": "analytics", "fn-values": "dyn-variables",
    "fn-popups": "dyn-popups", "fn-visits": "dyn-flow" };
  it("maps the six screens to their tabs and the host follows them there", () => {
    expect(FUNNEL_TOOL_SCREEN_TABS).toEqual(six);
    for (const id of Object.keys(six)) expect(quoteScreensScript(), id).toContain(`"id":"${id}"`);
    expect(QUOTE_OFFER_SCREENS_SCRIPT).toContain(JSON.stringify({ ...six, ...QUOTE_OFFER_SCREEN_TABS }));
    // The builder and A/B panels are the screens' own blocks: the host sits beside them, never inside.
    expect(QUOTE_OFFER_SCREENS_SCRIPT).toContain('var BESIDE = ["builder","ab"];');
    expect(QUOTE_OFFER_SCREENS_SCRIPT).toContain("if (!tab || !place(tab)) tab = 'templates';");
    // The tab owns the list, including the open rule’s overlap choice.
    expect(QUOTE_OFFER_SCREENS_SCRIPT).not.toContain("loadPopupRules(");
    expect(popupsQuoteTab.script).toContain("/dyn/l7/settings?quote=");
    expect(popupsQuoteTab.script).toContain("data-l7-rule");
    expect(popupsQuoteTab.script).toContain("if_another_open");
    expect(popupsQuoteTab.script).not.toContain("lg:popup-panel-saved");
    // Visits and links opens first under Flow.
    const homes = { ...six, ...QUOTE_OFFER_SCREEN_TABS } as Record<string, string>;
    expect(Object.keys(homes).find(id => homes[id] === "dyn-flow")).toBe("fn-visits");
  });
});

describe("M6: Create account and the Answers table are reachable by a person", () => {
  const ctx = { sectionPublicId: "lgs_x", quoteId: 16, live: false };
  it("the Create account tile is addable and the palette says it goes at the end", () => {
    const document = miniDocument(addPart.html(ctx as never));
    const tile = document.querySelector('[data-part-id="part-create-account"]')!;
    expect(tile.hasAttribute("disabled")).toBe(false);
    expect(tile.getAttribute("aria-disabled")).toBeNull();
    expect(tile.hasAttribute("data-part-account")).toBe(true);
    expect(tile.textContent.trim()).toBe("Create account");
    // The placement line can be supplied on hover. T118 exercises the
    // rendered line and the actual insertion after a Card selection.
    expect([tile.getAttribute("data-part-hint"), addPart.script].join("\n")).toContain("Adds at the end");
    const attempts: unknown[][] = [];
    const failure = "Check the account fields in Layers.";
    const studio = {
      selected: () => null,
      state: () => ({ content: { components: [] } }),
      insert: (...args: unknown[]) => { attempts.push(args); return null; },
      insertRefusal: () => failure,
    };
    const window = { __LG_INSPECTOR__: {
      module(key: string, mod: { mount(root: unknown, api: typeof studio): void }) {
        expect(key).toBe("add-part");
        mod.mount(document.root, studio);
      },
    } };
    runInNewContext(addPart.script, { document, window });
    const notice = document.querySelector("[data-card-usage-error]")!;
    expect(notice.hidden).toBe(true);
    tile.click();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.slice(0, 2)).toEqual(["Stack", { where: "end" }]);
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe(failure);
    expect(addPart.script).toContain("window.__LG_INSPECTOR__.openView('part-create-account', form.submit || form.password, {})");
  });
  it("the outline draws a Create account row for a registration section and an Answers table row under choice-like parts", () => {
    expect(outline.script).toContain("if (accountForm(state.content.components)) children.appendChild(viewRow('Create account', 'part-create-account'));");
    expect(outline.script).toContain("children.appendChild(viewRow('Answers table', 'part-answers-table', node.question_id));");
    expect(outline.script).toContain("if (entryId === 'part-answer-toast' || entryId === 'part-answers-table') {");
    const names = outline.html({ sectionPublicId: "lgs_x", quoteId: null, live: false } as never);
    expect(names).toContain('"answersTableParts":["Choice","Picture cards","Multi-select","Dropdown"]');
  });
});

describe("M7: the Studio's visible canvas draws values as chips, never as code", () => {
  beforeAll(registerL1StudioGroups);
  it("the full editor paints the preview canvas's value tokens as chips (name, or sample answer under Play samples)", () => {
    const v2 = studioDynClient(true)!.script;
    expect(v2).toContain("var previewCanvas = document.querySelector('iframe.studio-preview-canvas');");
    expect(v2).toContain("decorateCanvasText(doc, doc.body);");
    expect(v2).toContain("nameChips(doc.body, quote, canvasSpans);");
    expect(v2).toContain("sample.setAttribute('data-l1-sample-chip', id);");
    expect(v2).toContain("var mode = document.querySelector('[data-play-mode=\"sample\"]');");
  });
  it("the classic Studio keeps its bytes", () => {
    const classic = studioDynClient(false)?.script ?? "";
    expect(classic).not.toContain("studio-preview-canvas");
    expect(classic).not.toContain("data-l1-sample-chip");
  });
});
