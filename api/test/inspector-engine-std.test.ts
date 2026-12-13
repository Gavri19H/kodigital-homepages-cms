import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, type ConformanceProblem } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, std } from "../src/admin/leadgen/inspector/engine";
import { ENTRY_OWNER, SPEC_FILES, TYPE_MAPS } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl, ControlId } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { LEADGEN_GAP_TOKENS, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { L3_CONTAINER_TYPES } from "../src/public/leadgen/dynamic/l3/options";
import { bind as stdM01 } from "../src/admin/leadgen/inspector/spec/std/M01";
import { bind as stdM02 } from "../src/admin/leadgen/inspector/spec/std/M02";
import { bind as stdM03 } from "../src/admin/leadgen/inspector/spec/std/M03";
import { bind as stdM04 } from "../src/admin/leadgen/inspector/spec/std/M04";
import { bind as stdM05 } from "../src/admin/leadgen/inspector/spec/std/M05";
import { bind as stdM06 } from "../src/admin/leadgen/inspector/spec/std/M06";
import { bind as stdM07 } from "../src/admin/leadgen/inspector/spec/std/M07";
import { bind as stdM08 } from "../src/admin/leadgen/inspector/spec/std/M08";

// FULL-INT (hunks M04 H3, M06 #2, P11 #3): since S0, std() also returns the R6 mechanism hooks' bindings
// (spec/std/Mxx.ts), and since M05 H1 a hook that binds a control wins over the standard form. This pin keeps
// asserting the standard forms themselves: a control a hook binds is the hook's (not a form claim), except that a
// form control a hook takes over is still counted as claimed (e.g. M05 pull-up on non-container parts).
const hooks = [stdM01, stdM02, stdM03, stdM04, stdM05, stdM06, stdM07, stdM08];
function hookedIds(entryId: string, controls: readonly CatalogueControl[]): Set<string> {
  return new Set(controls.filter(c => hooks.some(hook => hook(entryId, c))).map(c => c.id));
}

const width = "Width in its row";
const nudge = "Fine-tune position (up to 48 px each way)";
const pullUp = "Pull up over the part above";
const space = "Space above and below (overrides the section gap)";
const motion = ["How it appears", "Starts", "Extra wait before it starts", "Keeps drawing attention", "Pulse period"];
const counts: Record<string, number> = {
  // contract Button "Width in its row", L1-11r
  "Part id": 59, "Raw part data": 59, [width]: 59, [nudge]: 59, [pullUp]: 59, [space]: 59,
  "How it appears": 56, "Starts": 56, "Extra wait before it starts": 56, "Keeps drawing attention": 55, "Pulse period": 1,
  "Show when": 59, "Name in reports": 59,
};

// Only these wave-0 entries may lack a validator sample. A type mapping retires its entry's exception.
const wave0UnmappedEntries = new Set([
  "part-button", "part-choice", "part-picture-answers", "part-multi-select", "part-yes-no",
  "part-dropdown", "part-number", "part-slider", "part-date", "part-email",
  "part-phone", "part-name", "part-address", "part-zip", "part-free-text",
  "part-amount", "part-car", "part-tick-box", "part-question-group", "part-contact",
  "part-headline", "part-subheadline", "part-text", "part-highlight", "part-picture",
  "part-beforeafter", "part-table", "part-divider", "part-iconlist", "part-trust",
  "part-legal", "part-card", "part-group", "part-columns", "part-grid",
  "part-slides", "part-foldout", "part-sticky", "part-loading-steps", "part-ring-loader",
  "part-line-chart", "part-bars-chart", "part-cycle", "part-scale", "part-rating",
  "part-reviews", "part-timer", "part-in-page-progress", "part-answer-toast", "part-scratch",
  "part-popup", "part-plan-stages", "part-story", "part-plan-cards", "part-checkout",
  "part-exit-offer", "part-addon-offer", "part-create-account", "part-get-app",
]);

function fields(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? fields(control.items) : [control]);
}

function options(control: CatalogueControl): string[] {
  return (control.options ?? []).map(option => option.label);
}

function claimedIds(bindings: Readonly<Record<ControlId, Binding>>): string[] {
  return Object.entries(bindings).flatMap(([id, binding]) => binding.kind === "widget" ? [...binding.covers] : [id]);
}

const parts = CATALOGUE.filter(entry => entry.kind === "part" && !entry.readOnly && !entry.inside);
// Choice draws the shared controls. Only Button offers a custom Pulse period.
const choice = parts.find(entry => entry.id === "part-choice")!;
const button = parts.find(entry => entry.id === "part-button")!;
const period = fields(button.controls).find(control => control.id === "part-button/animation/pulse-period")!;
const sharedForms = new Map([...fields(choice.controls), period]
  .filter(control => Object.hasOwn(counts, control.label)).map(control => [control.label, control]));

function matchesSharedForm(control: CatalogueControl): boolean {
  const form = sharedForms.get(control.label);
  if (control.id === "part-create-account/animation/how-it-appears") {
    return control.t === "chips" && JSON.stringify(options(control)) === JSON.stringify(options(form!).filter(label => label !== "Fade down"));
  }
  return form?.t === control.t && JSON.stringify(options(form)) === JSON.stringify(options(control));
}

// The standard Vitest setup disables dynamic lanes for filenames outside dyn-*.test.ts.
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

describe("shared inspector bindings", () => {
  it("returns no shared bindings for unknown entries, screens, read-only parts or inside entries", () => {
    expect(std("unknown-entry")).toEqual({});
    for (const entry of CATALOGUE.filter(entry => entry.kind === "screen" || entry.readOnly || entry.inside)) {
      expect(std(entry.id), entry.id).toEqual({});
    }
  });

  it("claims exactly the standard forms in every eligible entry, using that entry's own control IDs", () => {
    const node = { type: "TextBlock", question_id: "spacing", props: { text: "Body" } };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const spacingKey = ALL_KEYS.find(key => key.id === "K6a-01");
    const spacingSupported = spacingKey?.record === "part" && spacingKey.path === "props.dyn.spacing.space_above_below"
      && ["none", ...LEADGEN_GAP_TOKENS].every(stored => {
        const props = { ...node.props, dyn: { spacing: { space_above_below: stored } } };
        return validateSectionContent({ components: [{ ...node, props }] }).ok;
      });
    const actualCounts: Record<string, number> = { [space]: 0 };
    let drawnSpacing = 0;
    expect(sharedForms.size).toBe(Object.keys(counts).length);
    for (const entry of parts) {
      const controls = fields(entry.controls);
      // contract Button "Width in its row", L1-11r
      const expected = controls.filter(c => matchesSharedForm(c) && (spacingSupported || c.label !== space));
      const bindings = std(entry.id);
      const hooked = hookedIds(entry.id, controls);
      const expectedIds = new Set(expected.map(c => c.id));
      const claimed = claimedIds(bindings).filter(id => !hooked.has(id) || expectedIds.has(id));
      for (const control of controls.filter(c => matchesSharedForm(c) && c.label === space)) {
        drawnSpacing++;
        if (!spacingSupported) {
          expect(PENDING_CONTROLS[control.id], control.id).toBe("validator does not accept dyn.spacing yet (K6a-01)");
        }
      }
      // Comparing arrays also detects a control claimed by two bindings.
      expect(claimed.sort(), entry.id).toEqual(expected.map(c => c.id).sort());
      for (const [id, binding] of Object.entries(bindings)) {
        if (hooked.has(id) && !expectedIds.has(id)) continue;
        expect(claimed, id).toContain(id);
        if (binding.kind === "widget") expect(binding.covers, id).toContain(id);
      }
      for (const control of expected) actualCounts[control.label] = (actualCounts[control.label] ?? 0) + 1;

      const timelines = Object.values(bindings).filter(binding => binding.kind === "widget" && binding.widget === "timeline");
      const covers = expected.filter(c => motion.includes(c.label)).map(c => c.id);
      expect(timelines, entry.id).toEqual(covers.length ? [
        { kind: "widget", widget: "timeline", covers, owns: ["props.dyn.motion"] },
      ] : []);
    }
    expect(drawnSpacing).toBe(59);
    expect(actualCounts).toEqual({ ...counts, [space]: spacingSupported ? 59 : 0 });
  });

  it("uses the node fields, actions and widget ownership from the Studio", () => {
    const bindings = std(choice.id);
    const binding = (label: string) => bindings[sharedForms.get(label)!.id];
    expect(binding("Part id")).toEqual({ kind: "readonly", source: "computed", describe: "question_id" });
    expect(binding("Raw part data")).toEqual({
      kind: "widget", widget: "advanced", covers: [sharedForms.get("Raw part data")!.id], owns: ["props", "layout", "conditional"],
    });
    expect(binding(nudge)).toEqual({ kind: "action", action: "nudge" });
    expect(binding("Show when")).toEqual({
      kind: "widget", widget: "rules", covers: [sharedForms.get("Show when")!.id], owns: ["conditional"],
      config: { use: "show-when" }, // contract ENGINE-EXT C7, L3-08
    });
    expect(binding("Name in reports")).toMatchObject({
      kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key", lock: { fields: ["question_key"], when: "live" },
    });
  });

  it("maps every drawn placement option in order and leaves the inherited choice absent", () => {
    for (const entry of parts) {
      const bindings = std(entry.id);
      const hooked = hookedIds(entry.id, fields(entry.controls));
      for (const control of fields(entry.controls)) {
        const binding = bindings[control.id];
        if (binding?.kind !== "scalar" || !control.options) continue;
        if (hooked.has(control.id)) continue; // a mechanism hook's own binding (spec/std/Mxx.ts), tested by its slice
        const stored = binding.valueMap!.map(item => item.stored);
        expect(binding.valueMap!.map(item => item.option), control.id)
          .toEqual(options(control).filter(option => option !== binding.absentOption));
        expect(binding.owner).toBe("part");
        switch (control.label) {
          case width:
            expect(binding).toMatchObject({ path: "layout.width", key: "existing:layout.width", absentOption: "Auto" });
            expect(stored).toEqual(["s", "m", "l", "full"]);
            break;
          case pullUp:
            expect(binding).toMatchObject({ path: "props.dyn.pull_up.step", key: "existing:props.dyn.pull_up.step",
              absentOption: "None", forTypes: L3_CONTAINER_TYPES });
            expect(stored).toEqual(["sm", "md", "lg"]);
            break;
          case space:
            expect(binding).toMatchObject({ path: "props.dyn.spacing.space_above_below", key: "K6a-01", absentOption: "Section gap" });
            expect(stored).toEqual(["none", ...LEADGEN_GAP_TOKENS]);
            break;
          default:
            throw new Error("Unexpected shared scalar with options at " + control.id);
        }
      }
    }
  });

  // contract Button "Width in its row", L1-11r
  it("round-trips ContinueButton row widths through the shared binding and section validator", () => {
    const button = parts.find(entry => entry.id === "part-button")!;
    const rowWidth = fields(button.controls).find(control => control.label === width)!;
    const bindings = std(button.id);
    const component = { type: "ContinueButton", question_id: "continue", props: { label: "Next" } };
    const state = load(component, { live: false });
    touch(state, rowWidth.id);
    const unexpectedRead = () => { throw new Error("Unexpected read of an untouched control"); };
    const automatic = collect(state, bindings, () => "Auto", unexpectedRead);
    expect(automatic).toEqual({ record: component, changed: false, paths: [] });
    expect(validateSectionContent({ components: [automatic.record] }).errors).toEqual([]);

    for (const [option, stored] of Object.entries({ Small: "s", Medium: "m", Large: "l", Full: "full" })) {
      const saved = collect(state, bindings, () => option, unexpectedRead);
      expect(saved).toEqual({
        record: { ...component, layout: { width: stored } }, changed: true, paths: ["layout.width"],
      });
      expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
      const reopened = load(saved.record, { live: false });
      expect(collect(reopened, bindings, unexpectedRead, unexpectedRead))
        .toEqual({ record: saved.record, changed: false, paths: [] });
    }
  });

  it("keeps a live report name locked and clears an editable name by removing the field", () => {
    const id = sharedForms.get("Name in reports")!.id;
    const bindings = std(choice.id);
    const record = { question_id: "choice", question_key: "previous_name" };
    for (const live of [true, false]) {
      const state = load(record, { live });
      touch(state, id);
      const result = collect(state, bindings, () => "", () => { throw new Error("Unexpected widget edit"); });
      expect(result).toEqual(live ? { record, changed: false, paths: [] }
        : { record: { question_id: "choice" }, changed: true, paths: ["question_key"] });
    }
  });

  it("reports exactly the unmapped component samples in the real conformance checks", () => {
    const specs = SPEC_FILES.map(spec => {
      if (!spec.entries.some(id => parts.some(entry => entry.id === id))) return spec;
      // L4-04 replaced the pinned state (L1-INT2-1)
      // P11 #3: std() ids a spec widget already covers (the answer toast's own settings) stay with that widget.
      const covered = new Set(Object.values(spec.bindings).flatMap(b => b.kind === "widget" ? b.covers : []));
      const shared = Object.fromEntries(Object.entries(Object.assign({}, ...spec.entries.map(std)) as Record<ControlId, Binding>)
        .filter(([id]) => !covered.has(id))) as Record<ControlId, Binding>;
      const sharedIds = new Set(claimedIds(shared));
      const laneBindings = Object.entries(spec.bindings).filter(([id]) => !sharedIds.has(id));
      const bindings = { ...Object.fromEntries(laneBindings), ...shared };
      const claimed = new Set([...Object.keys(bindings), ...claimedIds(bindings)]);
      // contract C9, L3-17 (L1-INT3-1)
      const pendingReasons = { ...spec.pendingReasons };
      for (const id of sharedIds) delete pendingReasons[id];
      return { ...spec, bindings, pending: allControlsOf(spec.entries).filter(id => !claimed.has(id)), pendingReasons };
    });
    const problems = checkConformance({ catalogue: CATALOGUE, specs, widgets: inspectorWidgets(), keys: ALL_KEYS, liveSections: [],
      // contract ENGINE §8 rule 4, L10-25 (ab594a71). The Flow validator needs v: 1 and the audience picker needs a saved link.
      liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }] });
    const mappedEntries = new Set(TYPE_MAPS.flatMap(map => Object.values(map)));
    const specCovered = new Set(SPEC_FILES.flatMap(spec => Object.values(spec.bindings).flatMap(b => b.kind === "widget" ? b.covers : [])));
    const expected: ConformanceProblem[] = [];
    for (const entry of parts) {
      const noSample = wave0UnmappedEntries.has(entry.id) && !mappedEntries.has(entry.id);
      if (entry.id === "part-answer-toast") continue; // R6-P11: covered by the toast widget, not std()
      for (const control of fields(entry.controls).filter(matchesSharedForm)) {
        // FULL-INT: a control the entry's own spec widget covers is not a std() claim (e.g. P14's Create account
        // section settings for Name in reports / Width in its row), so it reports no missing sample.
        if (specCovered.has(control.id)) continue;
        let message: string;
        if (noSample && control.label === "Name in reports") {
          message = `No component type to validate question_key for ${entry.id}.`;
        } else if (noSample && control.label === width) {
          // contract Button "Width in its row", L1-11r
          message = `No component type to validate layout.width for ${entry.id}.`;
        } else {
          // FULL-INT (P12 hunk 2a): the Timer conformance sample carries a picked timer_id, so the Timer's Name in
          // reports and Width in its row validate (the former L1-G4-11 'Validator refused' rows are gone).
          continue;
        }
        expected.push({ check: 4, lane: ENTRY_OWNER[entry.id]!, entry: entry.id, control: control.id, message });
      }
    }
    const byControl = (a: ConformanceProblem, b: ConformanceProblem) => (a.control ?? "").localeCompare(b.control ?? "");
    expect(problems.sort(byControl)).toEqual(expected.sort(byControl));
  });
});
