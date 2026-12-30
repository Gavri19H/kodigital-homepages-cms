// Z1 (review A2 M1, ruling C-15): Card › Style draws Card colour, Strength and Text colour on the card once each, and
// the Strength and Text colour rows write the Card colour group's stored field (props.dyn.card_colour).
import { Script, runInNewContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const entry = "part-card";
const style = entry + "/style/";
type Inspector = { select(node: Part): void; changes(): { path: string }[]; collect(node: Part): { record: Part; changed: boolean } };
let panels: string, client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] });
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function open(cardColour?: Record<string, string>) {
  const node: Part = { type: "CardPanel", question_id: "q_card", props: cardColour ? { dyn: { card_colour: cardColour } } : {}, children: [] };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const document = miniDocument("<body>" + panels + "</body>");
  const groups: Record<string, unknown> = Object.create(null);
  const scope = { document, window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group(id: string, impl: unknown) { groups[id] = impl; } } } };
  runInNewContext(dynInspectorGroups().find(group => group.key === "card_colour")!.script, scope);
  const inspector: Inspector = client.runInNewContext(scope);
  inspector.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  for (const tab of panel.querySelectorAll("[data-insp-tab]")) tab.hidden = false; // the Style tab, as if picked
  const row = (id: string) => panel.querySelector(`[data-insp-control="${style}${id}"]`)!;
  const shown = (el: MiniNode | null) => {
    for (let at = el; at; at = at.parentNode) if (at.hidden || at.hasAttribute("data-insp-row-elsewhere")) return false;
    return true;
  };
  // Every visible "Strength" / "Text colour on the card" / "Card colour" caption in the Style tab.
  const captions = (label: string) => panel.querySelectorAll("label, .form-label")
    .filter(el => el.closest('[data-insp-tab="Style"]') && el.textContent.trim() === label && shown(el)).length;
  return { node, inspector, row, shown, captions };
}

it("draws each catalogue row once: the group's own Strength and Text colour copies are not shown", () => {
  const { row, shown, captions } = open({ colour: "success", strength: "solid" });
  expect(captions("Card colour")).toBe(1);
  expect(captions("Strength")).toBe(1);
  expect(captions("Card text colour")).toBe(1);
  expect(shown(row("strength"))).toBe(true);
  expect(shown(row("text-colour-on-the-card"))).toBe(true);
  expect(row("strength").querySelector('[data-insp-option="Solid"]')!.getAttribute("aria-pressed")).toBe("true");
});

it("Strength shows once a colour is picked; Text colour only on a Solid card", () => {
  const theme = open();
  expect(theme.shown(theme.row("strength"))).toBe(false);
  expect(theme.shown(theme.row("text-colour-on-the-card"))).toBe(false);
  const tint = open({ colour: "success" });
  expect(tint.shown(tint.row("strength"))).toBe(true);
  expect(tint.shown(tint.row("text-colour-on-the-card"))).toBe(false);
});

it("the Strength row writes the stored strength and the Text colour row the stored text colour", () => {
  const { node, inspector, row, shown } = open({ colour: "success" });
  expect(inspector.changes()).toEqual([]);
  row("strength").querySelector('[data-insp-option="Solid"]')!.click();
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.card_colour"]);
  expect(shown(row("text-colour-on-the-card"))).toBe(true);
  const text = row("text-colour-on-the-card").querySelector("select")!;
  text.value = "brand_secondary";
  text.fire("change");
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect((saved.record.props as { dyn: unknown }).dyn).toEqual({ card_colour: { colour: "success", strength: "solid", text: "brand_secondary" } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});

it("opening the card writes nothing", () => {
  const { node, inspector } = open({ colour: "success", strength: "solid", text: "brand_secondary" });
  const before = JSON.stringify(node);
  expect(inspector.changes()).toEqual([]);
  expect(inspector.collect(node).changed).toBe(false);
  expect(JSON.stringify(node)).toBe(before);
});
