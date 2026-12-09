import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems, type ConformanceInput } from "../src/admin/leadgen/inspector/conformance";
import * as shipped from "../src/admin/leadgen/inspector/spec";
import * as shared from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl, ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import * as schema from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

function real(liveSections: readonly unknown[] = []): ConformanceInput {
  return {
    catalogue: CATALOGUE, specs: shipped.SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections,
    // contract ENGINE §8 rule 4, L10-25 (ab594a71). The Flow validator needs v: 1 and the audience picker needs a saved link.
    liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }],
  };
}

function scalar(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

// Replace only the requested claims, even when a later spec binds one inside a widget.
function copy(entry: string, bindings: Record<string, Binding>, pending: string[] = [],
  reasons: Record<string, string> = {}): ConformanceInput {
  const owner = shipped.SPEC_FILES.find(spec => spec.entries.includes(entry))!;
  const claims = new Set([...Object.keys(bindings), ...pending]);
  for (const binding of Object.values(bindings)) {
    if (binding.kind === "widget") for (const id of binding.covers) claims.add(id);
  }
  const kept = { ...owner.bindings };
  for (const [id, binding] of Object.entries(owner.bindings)) {
    const ids = binding.kind === "widget" ? [id, ...binding.covers] : [id];
    if (!ids.some(control => claims.has(control))) continue;
    delete kept[id];
    for (const control of ids) {
      if (!claims.has(control)) kept[control] = { kind: "readonly", source: "computed", describe: "Part setting" };
    }
  }
  const pendingReasons = { ...owner.pendingReasons };
  for (const id of claims) delete pendingReasons[id];
  const spec: SpecFile = {
    ...owner, bindings: { ...kept, ...bindings }, pending: [...owner.pending.filter(id => !claims.has(id)), ...pending],
    pendingReasons: { ...pendingReasons, ...reasons },
  };
  return { ...real(), specs: shipped.SPEC_FILES.map(file => file === owner ? spec : file) };
}

function green(input: ConformanceInput): void {
  const problems = checkConformance(input);
  expect(problems, formatProblems(problems)).toEqual([]);
}

function probe(id: string, binding: ScalarBinding, typeMap: Record<string, string>): ConformanceInput {
  const entry = CATALOGUE.find(item => id.startsWith(item.id + "/"))!;
  const owner = shipped.SPEC_FILES.find(spec => spec.entries.includes(entry.id))!;
  function keepControl(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(control => {
      if (control.id === id) return [control];
      const items = control.items && keepControl(control.items);
      return items?.length ? [{ ...control, items }] : [];
    });
  }
  vi.spyOn(shipped, "TYPE_MAPS", "get").mockReturnValue([typeMap]);
  return {
    ...real(), catalogue: [{ ...entry, controls: keepControl(entry.controls) }],
    specs: [{ lane: owner.lane, entries: [entry.id], bindings: { [id]: binding }, pending: [] }],
  };
}

const button = "part-button";
const label = button + "/content/label";
const raw = button + "/content/advanced/raw-part-data";
const partId = button + "/content/advanced/part-id";

describe("C9 pending reasons", () => {
  it("accepts bound and widget-covered controls still listed in the shared fallback, but rejects their local reasons", () => {
    const bindings: Record<string, Binding> = {
      [label]: scalar("props.label", { forTypes: ["ContinueButton"] }),
      [raw]: { kind: "widget", widget: "advanced", covers: [raw, partId], owns: ["props", "layout", "conditional"] },
    };
    for (const id of [label, partId]) expect(shared.PENDING_CONTROLS[id]?.trim()).toBeTruthy();
    green(copy(button, bindings));
    const problems = checkConformance(copy(button, bindings, [], { [label]: "Still pending", [partId]: "Still pending" }));
    expect(problems).toHaveLength(2);
    for (const control of [label, partId]) {
      expect(problems).toContainEqual(expect.objectContaining({ check: 1, lane: "3", entry: button, control }));
    }
  });

  it("requires a local reason to belong to its own pending list", () => {
    const foreign = "part-email/content/question-label";
    const unlisted = button + "/content/removed-control";
    const problems = checkConformance(copy(button, {}, [], { [foreign]: "Pending elsewhere", [unlisted]: "Removed" }));
    expect(problems).toHaveLength(2);
    for (const control of [foreign, unlisted]) {
      expect(problems).toContainEqual(expect.objectContaining({ check: 1, lane: "3", control }));
    }
  });

  it("gives a blank local reason precedence over a shared reason and requires one when the fallback is absent", () => {
    const missing = [expect.objectContaining({ check: 1, lane: "3", entry: button, control: label })];
    expect(shared.PENDING_CONTROLS[label]?.trim()).toBeTruthy();
    expect(checkConformance(copy(button, {}, [label], { [label]: "  " }))).toEqual(missing);
    const fallback = { ...shared.PENDING_CONTROLS };
    delete fallback[label];
    vi.spyOn(shared, "PENDING_CONTROLS", "get").mockReturnValue(fallback);
    expect(checkConformance(copy(button, {}, [label]))).toEqual(missing);
    green(copy(button, {}, [label], { [label]: "Awaiting the button-label binding." }));
  });
});

describe("C10 object keys and samples passed to the section validator", () => {
  it("accepts the text field of K5a-20 on the catalogue's valid-answer message", () => {
    const entry = "part-email";
    const id = entry + "/action/message-after-the-answer/message-when-the-answer-is-valid";
    const binding = scalar("props.dyn.after_answer.message_valid.text", { key: "K5a-20", forTypes: ["EmailInputQuestion"] });
    green(probe(id, binding, { EmailInputQuestion: entry }));
  });

  it("accepts a numeric ValueRef child and reports the BigNumber validator's refusal of an unknown child", () => {
    const entry = "part-highlight";
    const id = entry + "/content/the-number";
    const typeMap = { BigNumber: "part-older", "BigNumber?props.look=plain": entry, TextBlock: entry };
    const child = (path: string) => probe(id, scalar(path, { key: "K6b-06", seed: { value: 42 } }), typeMap);
    const validator = vi.spyOn(schema, "validateSectionContent");
    green(child("props.number.num"));
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({
      type: "BigNumber", props: expect.objectContaining({ look: "plain", number: { num: expect.any(Number) } }),
    })] });
    expect(checkConformance(child("props.number.unknown"))).toEqual([expect.objectContaining({
      check: 4, entry, control: id, message: expect.stringContaining("invalid_highlight_number"),
    })]);
  });

  it("validates an explicit type on a secondary view even when its plain type opens another entry", () => {
    const entry = "part-answers-table";
    const validator = vi.spyOn(schema, "validateSectionContent");
    const title = entry + "/content/answer-details-open-a-row/title";
    green(probe(title, scalar("props.label", { forTypes: ["ContinueButton"] }), { ContinueButton: button }));
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({
      type: "ContinueButton", props: expect.objectContaining({ label: expect.any(String) }),
    })] });
  });

  it.each([{ forTypes: undefined }, { forTypes: ["Visual"] }])(
    "validates a bars setting on the real Visual:bars defaults (forTypes=$forTypes)", ({ forTypes }) => {
      const entry = "part-bars-chart";
      const validator = vi.spyOn(schema, "validateSectionContent");
      const id = entry + "/content/show-as-shares-of-100";
      green(probe(id, scalar("props.bars.shares", { forTypes }), { "Visual:bars": entry }));
      const defaults = defaultVisualProps("bars");
      expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({
        type: "Visual", props: expect.objectContaining({
          kind: defaults.kind, fill: defaults.fill, bars: expect.objectContaining({ items: defaults.bars!.items }),
        }),
      })] });
    },
  );

  it("validates a BigNumber label on a sample carrying a numeric ValueRef", () => {
    const entry = "part-highlight";
    const validator = vi.spyOn(schema, "validateSectionContent");
    green(probe(entry + "/content/label", scalar("props.label"), { BigNumber: entry }));
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({
      type: "BigNumber", props: expect.objectContaining({ number: { num: expect.any(Number) } }),
    })] });
  });

  it.each([
    { key: "BigNumber?props.number", num: expect.any(Number) },
    { key: "BigNumber?props.number.num=42", num: 42 },
  ])("keeps a valid numeric ValueRef when applying $key to a BigNumber sample", ({ key, num }) => {
    const entry = "part-highlight";
    const validator = vi.spyOn(schema, "validateSectionContent");
    green(probe(entry + "/content/label", scalar("props.label"), { BigNumber: "part-older", [key]: entry }));
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({
      type: "BigNumber", props: expect.objectContaining({ number: { num } }),
    })] });
  });

  it.each([
    { key: "TextBlock?props.role=legal", entry: "part-legal", control: "/content/text", path: "props.text",
      node: { type: "TextBlock", props: expect.objectContaining({ role: "legal" }) } },
    { key: "TwoButtonYesNo?required", entry: "part-yes-no", control: "/content/yes-label", path: "props.yesLabel",
      node: { type: "TwoButtonYesNo", required: true } },
  ])("passes the stored discriminator for $key to the real validator", ({ key, entry, control, path, node }) => {
    const validator = vi.spyOn(schema, "validateSectionContent");
    green(probe(entry + control, scalar(path), { [key]: entry }));
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining(node)] });
  });
});

const sections = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const skipLiveCopy = !existsSync(sections) && process.env.REQUIRE_LIVE_COPY !== "1";

it.skipIf(skipLiveCopy)("checks all shipped inputs and preserves the loaded props of section 4 components[2] on clear", () => {
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(sections, "utf8"));
  green(real(rows));
  const row = rows.find(section => section.id === 4)!;
  const node = (JSON.parse(row.content_json) as schema.LeadgenSectionContent).components[2]!;
  expect(node).toMatchObject({ type: "TwoButtonYesNo", props: { selected_marker: "wash" } });
  const original = JSON.stringify(node);
  const id = "part-yes-no/style/picked-answer-looks";
  const path = "props.selected_marker";
  const rawData = "part-yes-no/content/advanced/raw-part-data";
  const bindings: Record<string, Binding> = {
    [id]: scalar(path, { absentOption: "Outline", valueMap: [
      { option: "Filled", stored: "wash" }, { option: "Tick mark", stored: "mark" },
    ] }),
    [rawData]: { kind: "widget", widget: "advanced", covers: [rawData], owns: ["props", "layout", "conditional"] },
  };
  const state = load(node, { live: true });
  const unexpected = () => { throw new Error("Untouched control was read"); };
  const untouched = collect(state, bindings, unexpected, unexpected);
  expect(untouched).toMatchObject({ changed: false, paths: [] });
  expect(JSON.stringify(untouched.record)).toBe(original);
  touch(state, id);
  expect(collect(state, bindings, () => "Outline", unexpected)).toEqual({
    changed: true, paths: [path], record: { ...node, props: {} },
  });
  expect(JSON.stringify(node)).toBe(original);
});
