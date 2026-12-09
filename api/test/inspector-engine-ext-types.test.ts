import { expect, expectTypeOf, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import type * as Inspector from "../src/admin/leadgen/inspector/types";

it("accepts the extension shapes and collects no edits from untouched bindings", () => {
  const answerMap = {
    kind: "widget", owner: "section", widget: "answers-table",
    covers: ["scr-answer-offer-map/mapping/where-this-answer-goes"], owns: ["answer_maps"],
  } satisfies Inspector.WidgetBinding;
  const ruler = { option: "Ruler", stored: "ruler", path: "props.dyn.slider_look.look" } satisfies Inspector.ValueMapEntry;
  const swap = {
    kind: "swap", options: [{ option: "Phone", type: "PhoneInputQuestion", format: "phone" }],
  } satisfies Inspector.SwapBinding;
  const pending = "part-phone/content/if-the-answer-is-wrong-say";
  const placeholder = "part-phone/content/placeholder";
  const icon = "part-phone/content/icon-in-the-box";
  const spec = {
    lane: "1", entries: ["scr-answer-offer-map", "part-timer", "part-bars-chart", "part-slider", "part-phone"],
    bindings: {
      "scr-answer-offer-map/mapping/where-this-answer-goes": answerMap,
      "part-timer/content/show": {
        kind: "scalar", owner: "part", key: "existing:props.format", path: "props.format", multi: true,
        valueMap: [{ option: "Hours + Minutes + Seconds", stored: "hmmss" }],
      },
      "part-bars-chart/animation/numbers-count-up-with-the-bars": {
        kind: "scalar", owner: "part", key: "K7a-19", path: "props.dyn.count_up", presence: { on: {} },
      },
      "part-slider/style/look": {
        kind: "scalar", owner: "part", key: "existing:props.slider_type", path: "props.slider_type", valueMap: [ruler],
      },
      "part-phone/content/kind-of-answer": swap,
      [placeholder]: {
        kind: "scalar", owner: "part", key: "existing:props.placeholder", path: "props.placeholder", absentOption: "",
      },
      [icon]: {
        kind: "scalar", owner: "part", key: "existing:props.icon", path: "props.icon", absentOption: "",
      },
    },
    pending: [pending], pendingReasons: { [pending]: "Phone format editor" },
  } satisfies Inspector.SpecFile;
  expectTypeOf<Extract<Inspector.Binding, { kind: "swap" }>>().toEqualTypeOf<Inspector.SwapBinding>();
  expectTypeOf<Inspector.ScalarBinding["multi"]>().toEqualTypeOf<true | undefined>();
  expectTypeOf<Inspector.WidgetBinding["owner"]>().toEqualTypeOf<Inspector.Owner | undefined>();

  const inlineTheme = {
    kind: "readonly", source: "computed", describe: "Button look", owner: "funnel-theme", path: "button_defaults.look",
  } satisfies Inspector.ReadOnlyBinding;
  const link = { kind: "link", to: "view:scr-answer-offer-map" } satisfies Inspector.LinkBinding;
  expectTypeOf(inlineTheme).toExtend<Inspector.Binding>();
  expectTypeOf(link).toExtend<Inspector.Binding>();
  expectTypeOf({ entries: spec.entries }).toExtend<Inspector.InspectorRenderOptions>();
  expectTypeOf("Visual?props.kind=ring" as const).toExtend<Inspector.TypeMapKey>();

  const phoneFormat = {
    roots: ["[data-phone-mask-pattern]", "[data-phone-mask-message]"],
    populate: "populatePhoneFormatControls", collect: "collectPhoneFormat",
    fill: ["record", "slot", { value: true }], save: ["changed", { config: "key" }],
  } satisfies Inspector.LegacyUse;
  const legacy = {
    id: "phone", lane: "3", owns: ["props.phone_format"],
    source: {
      kind: "legacy-dom", selector: "[data-content-phoneformat-block]",
      populate: phoneFormat.populate, collect: phoneFormat.collect, uses: { format: phoneFormat },
    },
  } satisfies Inspector.InspectorWidgetDef;
  const group = {
    id: "dyn-group", lane: "1", owns: [], source: { kind: "dyn-group", groupKey: "$config" },
  } satisfies Inspector.InspectorWidgetDef;
  expectTypeOf(legacy.source.uses.format.save).toExtend<readonly Inspector.LegacyArg[]>();
  expectTypeOf<Inspector.LegacyUse["direct"]>().toEqualTypeOf<true | undefined>();
  expectTypeOf(group.source.kind).toEqualTypeOf<"dyn-group">();

  // W0/live-copy/sections.json, section 21, content_json.components[5].
  const phone = {
    internal_field: "field_mrun7kvo_l2s0", required: false, answer_type: "string", type: "PhoneInputQuestion",
    question_id: "q_mrun7kvo_l2s0", props: { placeholder: "Phone Number", icon: "phone" },
  };
  const original = JSON.stringify(phone);
  const readControl = vi.fn();
  const runWidget = vi.fn();
  const state = load(phone, { live: true });
  const result = collect(state, spec.bindings, readControl, runWidget);
  expect(result).toEqual({ record: phone, changed: false, paths: [] });
  expect(JSON.stringify(result.record)).toBe(original);
  expect(readControl).not.toHaveBeenCalled();
  touch(state, placeholder);
  touch(state, icon);
  readControl.mockReturnValue("");
  expect(collect(state, spec.bindings, readControl, runWidget)).toEqual({
    record: { ...phone, props: {} }, changed: true, paths: ["props.icon", "props.placeholder"],
  });
  expect(JSON.stringify(phone)).toBe(original);
  expect(runWidget).not.toHaveBeenCalled();
});
