// W3 item 1: "Question label on the page = Hide" was "Not available yet" on Choice, Picture answers, Multi-select and
// Car (walk-fit 01 Age group, 03 Body type; B/R4/B4-wf2 gaps.md). The row now edits props.dyn.choice_look.label, the
// field the On phones layout editor already saves and the visitor already draws. Real stored shapes: walk-fit parts read
// from the public page config (fixtures/w3-walkfit-parts.json; node.dyn is the stored props.dyn).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { choiceLookCss } from "../src/public/leadgen/dynamic/l2/shared/choice-look-css";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();
type Live = { node: Record<string, unknown> & { dyn?: Record<string, unknown>; props: Record<string, unknown> } };
const parts = (JSON.parse(readFileSync(new URL("./fixtures/w3-walkfit-parts.json", import.meta.url), "utf8")) as {
  parts: Record<string, Live>;
}).parts;

// The stored node: the public projection moves props.dyn to node.dyn and adds client_validation.
function stored(name: string, type?: string, look?: Record<string, unknown> | null): LeadgenComponentNode {
  const { dyn, client_validation: _v, ...node } = structuredClone(parts[name]!.node);
  const props: Record<string, unknown> = { ...node.props };
  const nextDyn: Record<string, unknown> = { ...(dyn ?? {}) };
  if (look === null) delete nextDyn.choice_look;
  else if (look) nextDyn.choice_look = look;
  if (Object.keys(nextDyn).length) props.dyn = nextDyn;
  return { ...node, ...(type && { type }), props } as unknown as LeadgenComponentNode;
}

const cases = [
  { entry: "part-picture-answers", name: "age", type: undefined },          // walk-fit 01 Age group
  { entry: "part-picture-answers", name: "body_type", type: undefined },    // walk-fit 03 Body type
  { entry: "part-multi-select", name: "target_zones", type: undefined },    // walk-fit 09
  { entry: "part-choice", name: "activity", type: undefined },              // walk-fit 12
] as const;

function open(entry: string, node: LeadgenComponentNode) {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    select(node: LeadgenComponentNode): void; collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  };
  inspector.select(node);
  const field = document.querySelector(`[data-insp-control="${entry}/style/question-label-on-the-page"]`)!;
  const pick = (option: string) => field.querySelectorAll("[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === option)!.click();
  const pressed = () => field.querySelectorAll('[aria-pressed="true"]').map(button => button.getAttribute("data-insp-option"));
  return { inspector, field, pick, pressed };
}

it.each(["part-choice", "part-picture-answers", "part-multi-select", "part-car"])("%s: the label row is bound, not pending", entry => {
  const html = engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] });
  const row = miniDocument(html).querySelector(`[data-insp-control="${entry}/style/question-label-on-the-page"]`)!;
  expect(row).not.toBeNull();
  expect(row.querySelector("[data-insp-pending-note]")).toBeNull();
  // FULL-INT: on Car the row is P04's car-label editor (r6-p04 widget, one binding per row), not W3's chip scalar.
  // FULL-INT2: on Choice and Picture answers it is P01's r6-p01 widget, which draws the same two chips when it mounts
  // (the behaviour cases below drive them).
  if (entry !== "part-car" && entry !== "part-choice" && entry !== "part-picture-answers") {
    expect(row.querySelectorAll("[data-insp-option]").map(b => b.getAttribute("data-insp-option"))).toEqual(["Show above the answers", "Hide"]);
  }
});

it.each(cases)("$entry ($name): untouched = no write; Hide writes only the label; Show removes it", ({ entry, name, type }) => {
  // Untouched and re-picking the shown value write nothing.
  for (const look of [null, { label: "hidden", phone_cols: 2 }] as const) {
    const node = stored(name, type, look);
    const before = JSON.stringify(node);
    const { inspector, pick, pressed } = open(entry, node);
    expect(pressed()).toEqual([look ? "Hide" : "Show above the answers"]);
    expect(inspector.collect(node).changed).toBe(false);
    pick(look ? "Hide" : "Show above the answers");
    const again = inspector.collect(node);
    expect(again.changed).toBe(false);
    expect(JSON.stringify(again.record)).toBe(before);
  }
  // Hide on a part with no layout group adds { label: "hidden" } only.
  const plain = stored(name, type, null);
  const hide = open(entry, plain);
  hide.pick("Hide");
  const hidden = hide.inspector.collect(plain);
  expect(hidden.changed).toBe(true);
  expect(hidden.record).toEqual(stored(name, type, { label: "hidden" }));
  expect(validateSectionContent({ components: [hidden.record] }).errors).toEqual([]);
  // Show keeps the sibling settings, and removes the whole group when the label was its last field.
  for (const [look, after] of [[{ label: "hidden", phone_cols: 2 }, { phone_cols: 2 }], [{ label: "hidden" }, null]] as const) {
    const node = stored(name, type, look);
    const show = open(entry, node);
    show.pick("Show above the answers");
    const shown = show.inspector.collect(node);
    expect(shown.changed).toBe(true);
    expect(JSON.stringify(shown.record)).toBe(JSON.stringify(stored(name, type, after)));
    expect(validateSectionContent({ components: [shown.record] }).errors).toEqual([]);
  }
});

it("draws: every answer part with label hidden carries the marker the hide rule targets", () => {
  const design = getFunnelDesign("default");
  const css = choiceLookCss();
  for (const name of ["age", "body_type", "target_zones", "activity", "height"]) {
    const node = stored(name, undefined, { label: "hidden" });
    // The walk-fit Multi-select has no saved label; give it Walk 11's caption so there is one to hide.
    if (!node.props!.label) node.props!.label = "Target zones";
    const html = renderComponent(node as never, design);
    expect(html, name).toMatch(/<span class="lg-label">[^<]+<\/span>(?:<style>[^<]*<\/style>|<[^>]*data-l2-label="hidden")/);
    expect(html, name).toContain('data-l2-label="hidden"');
  }
  expect(css).toContain(".lg-label:has(+style+[data-l2-label=hidden])");
});
