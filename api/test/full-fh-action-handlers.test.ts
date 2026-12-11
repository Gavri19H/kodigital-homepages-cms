// FULL-FH: every action button the inspector draws has a registered handler.
// An action binding draws its catalogue buttons with data-insp-action="<id>" and the hover title "Not available yet"
// (render.ts); only the engine's action(<id>, handler) removes that title and makes the click do something
// (engine.ts). This renders EVERY catalogue entry with the real merged spec bindings (engine.renderInspectorV2), reads
// every data-insp-action button of every control row, and checks each id against the handlers the editor scripts
// register (scripts/inspector/action-handlers.ts reads every `.action(<id>, handler)` site in src/).
import { describe, expect, it } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { actionHandlerSites } from "../scripts/inspector/action-handlers";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const API = new URL("..", import.meta.url).pathname;
const handlers = actionHandlerSites(API);
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, { kind: string; action?: string }>;

function closestControl(node: MiniNode | null): string | null {
  for (let el = node; el; el = el.parentNode) {
    const id = el.getAttribute?.("data-insp-control");
    if (id) return id;
  }
  return null;
}

// control id → the action ids its drawn buttons dispatch.
function drawnActions(): Map<string, Set<string>> {
  const html = engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false },
    { entries: CATALOGUE.map(entry => entry.id) });
  const document = miniDocument(html);
  const out = new Map<string, Set<string>>();
  for (const button of document.querySelectorAll("[data-insp-action]")) {
    const control = closestControl(button);
    if (!control || bindings[control]?.kind !== "action") continue;
    const set = out.get(control) ?? new Set<string>();
    set.add(button.getAttribute("data-insp-action")!);
    out.set(control, set);
  }
  return out;
}

describe("inspector action buttons × registered handlers", () => {
  it("resolves every handler registration in src/ to an action id", () => {
    expect(handlers.unresolved).toEqual([]);
    expect(handlers.ids.size).toBeGreaterThan(0);
  });

  const kindOf = new Map(CATALOGUE.map(entry => [entry.id, entry.kind]));
  function missingFor(kind: "part" | "screen"): string[] {
    const missing: string[] = [];
    for (const [control, ids] of drawnActions()) {
      if (kindOf.get(control.split("/")[0]!) !== kind) continue;
      for (const id of ids) if (!handlers.ids.has(id)) missing.push(`${control} -> ${id}`);
    }
    return missing.sort();
  }

  it("draws the action bindings' buttons", () => {
    const actionBindings = Object.entries(bindings).filter(([, binding]) => binding.kind === "action").map(([id]) => id);
    expect(actionBindings.length).toBeGreaterThan(0);
    expect(drawnActions().size).toBeGreaterThan(0);
  });

  it("part panels: every drawn action id has a registered handler", () => {
    expect(missingFor("part")).toEqual([]);
  });

  it("screen panels: every drawn action id has a registered handler", () => {
    expect(missingFor("screen")).toEqual([]);
  });
});
