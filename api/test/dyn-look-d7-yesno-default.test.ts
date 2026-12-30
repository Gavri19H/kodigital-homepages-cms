// CRA-015: with no look stored, the Yes / No panel shows the look the page draws. A theme whose answers are cards draws
// one column, so that is "Stacked"; every other theme draws two columns, "Side by side".
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.unstubAllGlobals(); });

const plain = resolveTokens(defaultFunnelDesign, {}).design;
const card = resolveTokens(defaultFunnelDesign, { button_defaults: { layout: "card", selected: "mark" } }).design;
const node = (dyn?: object) => ({ type: "TwoButtonYesNo", question_id: "q_yes", internal_field: "yes", answer_type: "boolean", ...(dyn && { props: { dyn } }) }) as any;
const look = (value: string, more = {}) => node({ choice_look: { ...more, look: value } });

function open(design: unknown, record: any) {
  const options = { entries: ["part-yes-no"], ...(design ? { design } : {}) } as any;
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, options));
  const inspector: any = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  inspector.select(record);
  const buttons = document.querySelector('[data-insp-control="part-yes-no/style/look"]')!.querySelectorAll("[data-insp-option]");
  return {
    inspector,
    shown: () => buttons.filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.getAttribute("data-insp-option")),
    press: (label: string) => buttons.find(b => b.getAttribute("data-insp-option") === label)!.click(),
    saved: () => inspector.collect(record).record,
  };
}

it("shows what the page draws when nothing is stored", () => {
  expect(renderComponent(node(), card as never)).toContain("--lg-cols:1");
  expect(renderComponent(node(), plain as never)).not.toContain("--lg-cols:1");
  expect(open(card, node()).shown()).toEqual(["Stacked"]);
  expect(open(plain, node()).shown()).toEqual(["Side by side"]);
  expect(open(undefined, node()).shown()).toEqual(["Side by side"]);
});

it("under a card theme Side by side is a stored choice, and Stacked goes back to nothing stored", () => {
  const start = node({ choice_look: { label: "hidden" } });
  const ui = open(card, start);
  expect(ui.inspector.collect(start).changed).toBe(false);
  ui.press("Side by side");
  expect(ui.saved()).toEqual(look("side_by_side", { label: "hidden" }));
  expect(ui.shown()).toEqual(["Side by side"]);
  ui.press("Stacked");
  expect(ui.saved()).toEqual(start);
  ui.press("Side by side");
  // Stored, opened again: the choice is still shown.
  expect(open(card, ui.saved()).shown()).toEqual(["Side by side"]);
});

it.each([["side_by_side", "Side by side"], ["stacked", "Stacked"], ["big_cards", "Big cards"], ["pills", "Pills"]])(
  "a stored %s opens as itself under both themes and is left alone", (stored, label) => {
    for (const design of [plain, card]) {
      const record = look(stored), ui = open(design, record);
      expect(ui.shown()).toEqual([label]);
      expect(ui.inspector.collect(record).changed).toBe(false);
    }
  });

it("a new Yes / No part still stores no look of its own", () => {
  for (const design of [plain, card]) {
    expect(open(design, node()).inspector.seedNewPart("TwoButtonYesNo").dyn?.choice_look?.look).toBeUndefined();
  }
});
