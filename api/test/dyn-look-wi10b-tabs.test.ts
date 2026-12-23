// WI-10b (PLAN-P07, S0 rows 704-708, REQUESTS line 1939 C): all part panels have the same four tabs, and moving the rows of the old
// Action tab loses none of them and draws none twice. A "setting" is a catalogue row a person can set: not a note, not the frame around a group.
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const PARTS = CATALOGUE.filter(entry => entry.kind === "part");
const flat = (controls: readonly CatalogueControl[]): CatalogueControl[] => controls.flatMap(c => [c, ...flat(c.items ?? [])]);
const settings = (controls: readonly CatalogueControl[]) => flat(controls).filter(c => c.t !== "note" && c.t !== "group");
/** Two switches for developers stand on the developer page since P07's second merge (WI-03), not on the panel. */
const DEVELOPER = ["show-saved-values-on-the-preview-editor-only", "show-which-offer-each-answer-reaches-editor-only"].map(id => `part-answers-table/style/${id}`);
/** Part id and Raw part data leave the panel too (WI-03b), by a style or by not being drawn: rewrite 8 and checks/WI-03b.cjs prove that, so they are not counted here. */
const NOT_COUNTED = /\/(part-id|raw-part-data)$/;
const panel = (id: string): MiniNode => parseHtml(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [id] })).querySelector(`[data-insp-entry="${id}"]`)!;
const drawnIn = (node: MiniNode) => [...node.querySelectorAll("[data-insp-control]")].map(e => e.getAttribute("data-insp-control")!);

describe("WI-10b: one set of tabs on every part", () => {
  it("knows all part panels", () => { expect(PARTS.length).toBeGreaterThan(55); });

  it.each(PARTS.map(p => p.id))("%s has Content, Style, Animation and Show when, in this order", id => {
    const root = panel(id);
    expect([...root.querySelectorAll("[data-insp-tab-btn]")].map(e => e.getAttribute("data-insp-tab-btn"))).toEqual(["Content", "Style", "Animation", "Show when"]);
    expect([...root.querySelectorAll("[data-insp-tab]")].map(e => e.getAttribute("data-insp-tab"))).toEqual(["Content", "Style", "Animation", "Show when"]);
  });

  it("every setting of the catalogue is drawn exactly once on its part's panel, but for two developer switches", () => {
    const wrong: string[] = [];
    for (const part of PARTS) {
      const drawn = drawnIn(panel(part.id));
      for (const { id } of settings(part.controls)) { if (NOT_COUNTED.test(id)) continue; const n = drawn.filter(d => d === id).length; if (n !== (DEVELOPER.includes(id) ? 0 : 1)) wrong.push(`${id}: ${n} times`); }
    }
    expect(wrong).toEqual([]);
  });

  it("every rule that sat on the Action tab stands in Show when", () => {
    const wrong: string[] = [];
    for (const part of PARTS) {
      const tab = panel(part.id).querySelector('[data-insp-tab="Show when"]'), here = tab ? drawnIn(tab) : [];
      for (const c of settings(part.controls.filter(x => x.tab === "Action"))) if (c.t === "rule" && !here.includes(c.id)) wrong.push(c.id);
    }
    expect(wrong).toEqual([]);
  });

  it("what the prototype does not draw stands in one closed group \"After\" in Content", () => {
    const wrong: string[] = [];
    let parts = 0;
    for (const part of PARTS) {
      const content = panel(part.id).querySelector('[data-insp-tab="Content"]')!;
      const groups = [...content.querySelectorAll("details")].filter(d => d.querySelector("summary")?.textContent.trim() === "After");
      parts += groups.length ? 1 : 0;
      if (groups.length > 1) wrong.push(`${part.id}: ${groups.length} groups`);
      for (const group of groups) {
        if (group.hasAttribute("open")) wrong.push(`${part.id}: open`);
        if (!drawnIn(group).length) wrong.push(`${part.id}: empty`);
      }
    }
    expect(wrong).toEqual([]);
    expect(parts, "parts with the group").toBeGreaterThan(0);
  });
});
