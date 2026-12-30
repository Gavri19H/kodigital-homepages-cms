// Z1 (review A2 dead-control scan): on a Rating part, a choice whose second step is still empty ("Pick a theme
// colour" before a colour, "Open a pop-up" before a pop-up, "Open a link" before its link) waits. Before, its refusal
// was thrown on every later collect, so every other control of the part stopped turning Save on.
import { Script } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const entry = "part-rating";
type Inspector = { select(node: Part): void; changes(): { path: string }[]; collect(node: Part): { record: Part; changed: boolean } };
let panels: string, client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] });
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function open() {
  // Rating is a dynamic part type (not in the classic component union).
  const node = { type: "Rating", question_id: "q_rating", props: { stars: 5, size: "large" } } as unknown as Part;
  const document = miniDocument("<body>" + panels + "</body>");
  const inspector: Inspector = client.runInNewContext({ document, window: { addEventListener() {} }, console: { error() {}, log() {}, warn() {} } });
  inspector.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  const row = (id: string) => panel.querySelector(`[data-insp-control="${entry}/${id}"]`)!;
  const option = (id: string, label: string) => row(id).querySelectorAll("[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === label)!;
  return { node, inspector, row, option };
}

it.each([
  ["style/star-colour", "Pick a theme colour"],
  ["action/on-tap", "Open a pop-up"],
  ["action/on-tap", "Open a link"],
])("%s › %s waits for its second step and the part's other controls keep working", (id, label) => {
  const { node, inspector, option } = open();
  option(id, label).click();
  expect(inspector.changes()).toEqual([]);
  expect(() => inspector.collect(node)).not.toThrow();
  option("style/size", "Small").click();
  expect(inspector.changes().map(change => change.path)).toEqual(["props.size"]);
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect((saved.record.props as { size: string }).size).toBe("small");
});

it("Pick a theme colour then a colour writes the colour", () => {
  const { node, inspector, option, row } = open();
  option("style/star-colour", "Pick a theme colour").click();
  const select = row("style/star-colour").querySelector("select[data-p10-rating-colour]")!;
  select.value = "brand_secondary";
  select.fire("change");
  expect(inspector.changes().map(change => change.path)).toEqual(["props.colour"]);
  expect((inspector.collect(node).record.props as { colour: string }).colour).toBe("brand_secondary");
});
