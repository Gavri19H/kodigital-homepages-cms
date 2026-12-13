import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as binder from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems, type ConformanceInput } from "../src/admin/leadgen/inspector/conformance";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl, ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS, type KeyDef } from "../src/public/leadgen/dynamic/keys";

const path = fileURLToPath(new URL(
  "../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url,
));
const hasLiveCopy = existsSync(path);
const skipLiveCopy = !hasLiveCopy && process.env.REQUIRE_LIVE_COPY !== "1";
if (skipLiveCopy) console.warn(`Skipping live-section conformance checks because the section copy is missing at ${path}.`);
const button = "part-button";
const label = button + "/content/label";
const corners = button + "/style/corners";
const extra = button + "/content/not-in-catalogue";
const readOnly: Binding = { kind: "readonly", source: "computed", describe: "Part setting" };

function real(liveSections: readonly unknown[] = []): ConformanceInput {
  return {
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections,
    // contract ENGINE §8 rule 4, L10-25. The Flow validator needs v: 1 and the audience picker needs a saved link.
    liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }],
  };
}

function editSpec(input: ConformanceInput, entry: string, edit: (spec: SpecFile) => SpecFile): ConformanceInput {
  const index = input.specs.findIndex(spec => spec.entries.includes(entry));
  expect(index).toBeGreaterThanOrEqual(0);
  const changed = edit(input.specs[index]!);
  return { ...input, specs: input.specs.map((spec, i) => i === index ? changed : spec) };
}

// A mutation replaces only its target claims, whether they ship pending, bound individually,
// or inside a widget. Keep the rest of an affected widget's coverage present in the fixture.
function withoutClaims(spec: SpecFile, ids: readonly string[]): SpecFile {
  const bindings: Record<string, Binding> = {};
  for (const [id, binding] of Object.entries(spec.bindings)) {
    const covered = binding.kind === "widget" ? [id, ...binding.covers] : [id];
    if (covered.some(control => ids.includes(control))) {
      for (const control of covered) if (!ids.includes(control)) bindings[control] = readOnly;
    } else bindings[id] = binding;
  }
  const pendingReasons = Object.fromEntries(Object.entries(spec.pendingReasons ?? {}).filter(([id]) => !ids.includes(id)));
  return { ...spec, bindings, pending: spec.pending.filter(id => !ids.includes(id)), pendingReasons };
}

function bind(input: ConformanceInput, entry: string, id: string, binding: Binding): ConformanceInput {
  return editSpec(input, entry, spec => {
    const base = withoutClaims(spec, binding.kind === "widget" ? [id, ...binding.covers] : [id]);
    return { ...base, bindings: { ...base.bindings, [id]: binding } };
  });
}

function scalar(path: string, changes: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, forTypes: ["ContinueButton"], ...changes };
}

function expectGreen(input: ConformanceInput): void {
  const problems = checkConformance(input);
  expect(problems, formatProblems(problems)).toEqual([]);
}

// Spec modules can call std() on import. Resolve their bindings with the production validators.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("inspector catalogue conformance", () => {
  it("checks the shipped catalogue, specs, keys and widgets even without a local live copy", () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    expect(inspectorWidgets().length).toBeGreaterThan(0);
    expectGreen(real());
  });

  it("requires a nonblank reason in the owning spec or shared fallback for every unbound drawn control", () => {
    const drawn = new Set<string>();
    function addDrawings(controls: readonly CatalogueControl[]): void {
      for (const control of controls) {
        if (control.t !== "note" && control.t !== "group") drawn.add(control.id);
        if (control.items) addDrawings(control.items);
      }
    }
    for (const entry of CATALOGUE) addDrawings(entry.controls);
    const withBoundLabel = bind(real(), button, label, scalar("props.label"));
    for (const specs of [SPEC_FILES, withBoundLabel.specs]) {
      const unbound = new Set(drawn);
      for (const spec of specs) {
        for (const [id, binding] of Object.entries(spec.bindings)) {
          unbound.delete(id);
          if (binding.kind === "widget") for (const id of binding.covers) unbound.delete(id);
        }
      }
      // contract ENGINE-EXT C9, L1-X08
      const missing = [...unbound].filter(id => {
        const entry = id.split("/")[0]!;
        const owner = specs.find(spec => spec.entries.includes(entry));
        return !owner?.pending.includes(id) || !(owner.pendingReasons?.[id] ?? PENDING_CONTROLS[id])?.trim();
      });
      expect(missing).toEqual([]);
    }
  });

  it("1 — names the owner and nested control with no claim", () => {
    const id = button + "/content/advanced/part-id";
    const input = editSpec(real(), button, spec => withoutClaims(spec, [id]));
    expect(checkConformance(input)).toEqual([expect.objectContaining({ check: 1, lane: "3", entry: button, control: id })]);
  });

  it("1 — rejects a control both bound and pending, and a repeated pending id", () => {
    const input = editSpec(real(), button, spec => {
      const base = withoutClaims(spec, [label, corners]);
      return { ...base, bindings: { ...base.bindings, [label]: readOnly }, pending: [...base.pending, label, corners, corners] };
    });
    expect(checkConformance(input)).toEqual([label, corners].map(control =>
      expect.objectContaining({ check: 1, lane: "3", entry: button, control })));
  });

  it("2 — reports every unknown binding and pending id", () => {
    const input = bind(real(), button, extra, readOnly);
    const pending = button + "/content/missing-pending";
    const both = editSpec(input, button, spec => ({ ...spec, pending: [...spec.pending, pending] }));
    expect(checkConformance(both)).toEqual([pending, extra].map(control =>
      expect.objectContaining({ check: 2, lane: "3", entry: button, control })));
  });

  it("3 — reports both lanes declaring an entry and an undeclared entry", () => {
    const input = editSpec(real(), "part-headline", spec => ({
      ...spec, entries: [...spec.entries.filter(entry => entry !== "part-headline"), button],
    }));
    const problems = checkConformance(input);
    expect(problems).toEqual(expect.arrayContaining(["3", "4"].map(lane =>
      expect.objectContaining({ check: 3, lane, entry: button, control: null }))));
    expect(problems).toContainEqual(expect.objectContaining({ check: 3, lane: null, entry: "part-headline", control: null }));
  });

  it("3 — rejects a binding moved to another spec even when both files share a lane", () => {
    const removed = editSpec(real(), button, spec => withoutClaims(spec, [label]));
    const moved = bind(removed, "part-choice", label, readOnly);
    expect(checkConformance(moved)).toEqual([expect.objectContaining({ check: 3, lane: "3", entry: button, control: label })]);
  });

  it("4 — reports an unknown key and a path refused by the section validator in the same run", () => {
    const id = button + "/content/small-line-under-the-label";
    const unknown = bind(real(), button, id, scalar("props.dyn.button_look.sub_line", { key: "K9z-99" }));
    const refused = bind(unknown, button, label, scalar("props.required"));
    expect(checkConformance(refused)).toEqual([
      expect.objectContaining({ check: 4, lane: "3", entry: button, control: id, message: expect.stringContaining("K9z-99") }),
      expect.objectContaining({ check: 4, lane: "3", entry: button, control: label, message: expect.stringContaining("invalid_field_prop") }),
    ]);
  });

  it("4 — compares both the stored path and the owner record with the supplied key registry", () => {
    const key: KeyDef = { id: "test-key", path: "props.label", record: "part", type: "string", owner: "5b", status: "new", backs: [label] };
    const input = bind(real(), button, label, scalar(key.path, { key: key.id }));
    expectGreen({ ...input, keys: [...input.keys, key] });
    for (const mismatch of [{ ...key, path: "props.helper" }, { ...key, record: "theme" as const }]) {
      expect(checkConformance({ ...input, keys: [...input.keys, mismatch] })).toEqual([
        expect.objectContaining({ check: 4, lane: "3", entry: button, control: label }),
      ]);
    }
  });

  it("4 — validates an existing question field when the live copy is unavailable", () => {
    const entry = "part-dropdown";
    const setting = scalar("props.label", { forTypes: ["DropdownQuestion"] });
    expectGreen(bind(real(), entry, entry + "/content/question-label", setting));
  });

  it("4 — validates choice_look in the real option group on the type that carries it", () => {
    const entry = "part-choice";
    const id = entry + "/style/on-phones";
    const setting = scalar("props.dyn.choice_look.phone_cols", {
      forTypes: ["ButtonAnswerGroup"], absentOption: "Same as above",
      valueMap: [{ option: "1 per row", stored: 1 }, { option: "2 per row", stored: 2 }],
    });
    expectGreen(bind(real(), entry, id, setting));
    const invalid = { ...setting, valueMap: [setting.valueMap![0]!, { option: "2 per row", stored: 3 }] };
    const expected = { check: 4, lane: "3", entry, control: id };
    expect(checkConformance(bind(real(), entry, id, invalid))).toEqual([
      expect.objectContaining({ ...expected, message: expect.stringContaining("invalid_choice_look") }),
    ]);
    expect(checkConformance(bind(real(), entry, id, { ...setting, forTypes: ["ContinueButton"] }))).toEqual([
      expect.objectContaining({ ...expected, message: expect.stringContaining("ContinueButton") }),
    ]);
  });

  it("5 — checks exact option labels and coverage in both directions, allowing the absent option", () => {
    const setting = scalar("design_overrides.corners", {
      absentOption: "Funnel default", valueMap: [
        { option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" },
      ],
    });
    expectGreen(bind(real(), button, corners, setting));
    const valueMap = setting.valueMap!.map(item => item.option === "Square" ? { ...item, option: "square" } : item);
    const problems = checkConformance(bind(real(), button, corners, { ...setting, valueMap }));
    expect(problems).toEqual(["square", "Square"].map(option =>
      expect.objectContaining({ check: 5, lane: "3", entry: button, control: corners, message: expect.stringContaining(option) })));
  });

  it("6 — counts widget coverage once, detects overlapping coverage and names an unknown widget", () => {
    const widget = { kind: "widget", widget: "advanced", covers: [label, corners], owns: [] } as const;
    const input = bind(real(), button, label, widget);
    expectGreen(input);
    const overlap = editSpec(input, button, spec => ({ ...spec, bindings: { ...spec.bindings, [corners]: readOnly } }));
    expect(checkConformance(overlap)).toEqual([expect.objectContaining({ check: 1, lane: "3", entry: button, control: corners })]);
    expect(checkConformance(bind(real(), button, label, { ...widget, widget: "nope" }))).toEqual([
      expect.objectContaining({ check: 6, lane: "3", entry: button, control: label, message: expect.stringContaining("nope") }),
    ]);
  });

  it("6 — rejects a covered control belonging to another entry in the very same spec", () => {
    const entry = "part-choice";
    const id = entry + "/style/on-phones";
    const other = "part-phone/content/question-label";
    const input = bind(real(), entry, id, { kind: "widget", widget: "advanced", covers: [id, other], owns: [] });
    expect(checkConformance(input)).toEqual([
      expect.objectContaining({ check: 6, lane: "3", entry, control: other, message: expect.stringContaining(id) }),
    ]);
  });

  it("groups simultaneous failures by lane and lists each control id", () => {
    let input = bind(real(), button, extra, readOnly);
    const other = "part-headline/content/not-in-catalogue";
    input = bind(input, "part-headline", other, readOnly);
    input = editSpec(input, button, spec => withoutClaims(spec, [label]));
    const output = formatProblems(checkConformance(input));
    expect(output.match(/^Lane .+$/gm)).toEqual(["Lane 3", "Lane 4"]);
    const [lane3, lane4] = output.split("Lane 4");
    expect(lane3).toContain(label);
    expect(lane3).toContain(extra);
    expect(lane4).toContain(other);
    expect(formatProblems([])).toBe("");
  });

  it("7 — reports unreadable live rows alongside independent binding failures", () => {
    const problems = checkConformance(bind(real([{ id: 81, content_json: "{" }]), button, extra, readOnly));
    expect(problems).toContainEqual(expect.objectContaining({ check: 7, message: expect.stringContaining("Section 81") }));
    expect(problems).toContainEqual(expect.objectContaining({ check: 2, lane: "3", control: extra }));
  });

  it("Y2 checks the exact cleared paths on a Walk offer, picture and group, including optional parents", () => {
    const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(
      new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
    const component = (id: number, type: string) =>
      JSON.parse(rows.find(row => row.id === id)!.content_json).components.find((node: LeadgenComponentNode) => node.type === type);
    const addon = component(102, "Checkout");
    const group = component(113, "Stack");
    const picture = component(94, "ImageBlock");
    const offer = (look: object) => ({ ...addon, props: { ...addon.props, plan_cards_look: look } });
    const input = real([offer({ badge_colour: "own_ffedd5" }), offer({ badge_colour: "own_ffedd5", hide_zero_decimals: true }),
      { ...group, props: { ...group.props, gap_px: 59 } },
      { ...picture, props: { ...picture.props, dyn: { picture: { desktop_height_px: 320 } } } },
    ].map(node => ({ content_json: JSON.stringify({ components: [node] }) })));
    expectGreen(input);

    // A clear must report the empty parent when it goes away and leave a nonempty one intact.
    const collect = binder.collect;
    vi.spyOn(binder, "collect").mockImplementation((...args) => {
      const result = collect(...args);
      const key = "props.plan_cards_look";
      if (!result.paths.includes(key + ".badge_colour")) return result;
      if (result.paths.includes(key)) return { ...result, paths: result.paths.filter(path => path !== key) };
      const node = result.record as LeadgenComponentNode;
      const look = node.props?.plan_cards_look as Record<string, unknown> | undefined;
      if (!look?.badge_colour && look?.hide_zero_decimals) {
        return { ...result, record: { ...node, props: { ...node.props, plan_cards_look: {} } } };
      }
      return result;
    });
    expect(checkConformance(input)).toEqual([
      expect.objectContaining({ check: 7, control: "part-addon-offer/style/badge-colour", message: expect.stringContaining("expected paths") }),
      expect.objectContaining({ check: 7, control: "part-addon-offer/style/badge-colour", message: expect.stringContaining("expected record") }),
    ]);
  });
});

describe.skipIf(skipLiveCopy)("inspector conformance on the live section copy", () => {
  type Row = { id: number; content_json: string };
  let rows: Row[];
  beforeAll(() => {
    if (!hasLiveCopy) throw new Error(`REQUIRE_LIVE_COPY=1 requires the live section copy for conformance checks at ${path}.`);
    rows = JSON.parse(readFileSync(path, "utf8"));
  });

  it("returns zero problems for checks 1–7 on the real inputs and every copied section", () => {
    expect(rows.length).toBeGreaterThan(0);
    expectGreen(real(rows));
  });

  it("4 — keeps sibling questions in scope when validating a conditional dropdown", () => {
    const example = rows.map(row => {
      const content: { components: LeadgenComponentNode[] } = JSON.parse(row.content_json);
      return { row, content, dropdowns: content.components.filter(node => node.type === "DropdownQuestion") };
    }).find(({ dropdowns }) => dropdowns.length && dropdowns.every(node => node.conditional));
    expect(example).toBeDefined();
    const { row, content, dropdowns } = example!;
    expect(validateSectionContent(content).errors).toEqual([]);
    for (const dropdown of dropdowns) {
      expect(validateSectionContent({ components: [dropdown] }).errors).toContainEqual(
        expect.objectContaining({ code: "conditional_unknown_field" }));
    }
    const setting = scalar("props.label", { forTypes: ["DropdownQuestion"] });
    expectGreen(bind(real([row]), "part-dropdown", "part-dropdown/content/question-label", setting));
  });

  const entry = "part-phone";
  const id = entry + "/content/typing-pattern";
  const setting = scalar("props.phone_format", {
    forTypes: ["PhoneInputQuestion"], absentOption: "US (555) 123-4567",
    valueMap: [
      { option: "7 digits 123-4567", stored: { mask: { pattern: "3-4" } } },
      { option: "International", stored: "e164_intl" }, { option: "Israel", stored: "il" },
      { option: "Custom", stored: { mask: { pattern: "2 2 3" } } },
    ],
  });

  function nestedPhone(): ConformanceInput {
    for (const row of rows) {
      const { components }: { components: LeadgenComponentNode[] } = JSON.parse(row.content_json);
      const child = components.flatMap(node => node.children ?? []).find(node => {
        const stored = node.props?.phone_format;
        return node.type === "PhoneInputQuestion" && stored !== undefined &&
          !setting.valueMap!.some(item => JSON.stringify(item.stored) === JSON.stringify(stored));
      });
      if (!child) continue;
      // W0 has no phone mapping yet. Supply only this mutation's entry; keep the binder and row real.
      const resolve = engine.entryForNode;
      if (resolve(child) !== entry) vi.spyOn(engine, "entryForNode")
        .mockImplementation(node => node.type === child.type ? entry : resolve(node));
      return bind(real([row]), entry, id, setting);
    }
    throw new Error("Expected a nested live phone whose saved mask is outside the catalogue value map.");
  }

  it("7 — round-trips an unmatched stored mask, changes exactly its path, and removes it on the absent option", () => {
    const input = nestedPhone();
    const calls = vi.spyOn(binder, "collect");
    expectGreen(input);
    const results = calls.mock.results.map(result => result.value as ReturnType<typeof binder.collect>);
    expect(results.some(result => !result.changed && result.paths.length === 0)).toBe(true);
    const edits = results.filter(result => result.changed && result.paths.length === 1 && result.paths[0] === setting.path);
    expect(edits.some(result => (result.record as LeadgenComponentNode).props?.phone_format !== undefined)).toBe(true);
    expect(edits.some(result => !Object.hasOwn((result.record as LeadgenComponentNode).props!, "phone_format"))).toBe(true);
  });

  it.each(["untouched", "wrong sibling", "failed removal"] as const)(
    "7 — identifies the nested control when collect corrupts the %s result despite plausible change metadata", mode => {
      const input = nestedPhone();
      const collect = binder.collect;
      vi.spyOn(binder, "collect").mockImplementation((...args) => {
        const result = collect(...args);
        const node = result.record as LeadgenComponentNode;
        const valuePresent = Object.hasOwn(node.props!, "phone_format");
        if ((mode === "untouched" && !result.changed) || (mode === "failed removal" && result.changed && !valuePresent)) {
          return { ...result, record: { ...node, props: { ...node.props, phone_format: "nanp" } } };
        }
        if (mode === "wrong sibling" && result.changed && valuePresent) {
          return { ...result, record: { ...node, question_key: "unrelated change" } };
        }
        return result;
      });
      const problems = checkConformance(input);
      expect(problems).toContainEqual(expect.objectContaining({
        check: 7, lane: "3", entry, control: id, message: expect.stringContaining(".children["),
      }));
      expect(problems.every(problem => problem.check === 7)).toBe(true);
    },
  );
});
