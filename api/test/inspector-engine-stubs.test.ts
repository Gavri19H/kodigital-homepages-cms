import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { collect, isUnchanged, load, touch } from "../src/admin/leadgen/inspector/binder";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import {
  allControlsOf, entryForNode, inspectorBootstrapJson, inspectorClientScript, renderInspectorV2, std,
} from "../src/admin/leadgen/inspector/engine";
import { renderControl, renderTabStrip } from "../src/admin/leadgen/inspector/render";
import type {
  ActionBinding, BinderState, Binding, CatalogueControl, CatalogueEntry, CatalogueOption, ControlId,
  ControlType, EngineAction, ExecLane, InspectorContext, InspectorRenderOptions, InspectorWidgetDef, LegacyUse, LinkBinding, LockRule,
  Owner, ReadOnlyBinding, ScalarBinding, SpecFile, StudioModule, SwapBinding, ValueMapEntry, WidgetBinding, WidgetId,
} from "../src/admin/leadgen/inspector/types";

describe("settings engine contract", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("exports the catalogue types and generated data", () => {
    expectTypeOf<ExecLane>().toEqualTypeOf<
      "1" | "2" | "3" | "4" | "5a" | "5b" | "6a" | "6b" | "7a" | "7b" | "8a" | "8b" | "9a" | "9b" | "10"
    >();
    expectTypeOf<ControlType>().toEqualTypeOf<
      "text" | "area" | "select" | "num" | "chips" | "pics" | "toggle" |
      "color" | "table" | "list" | "btns" | "rule" | "note" | "group"
    >();
    expectTypeOf<ControlId>().toEqualTypeOf<string>();
    expectTypeOf<CatalogueOption>().toEqualTypeOf<{ label: string; caption?: string; isNew: boolean; m?: string; html?: string }>(); // W0 review M5
    expectTypeOf<CatalogueControl["options"]>().toEqualTypeOf<readonly CatalogueOption[] | undefined>();
    expectTypeOf<CatalogueControl["items"]>().toEqualTypeOf<readonly CatalogueControl[] | undefined>();
    expectTypeOf<CatalogueEntry["controls"]>().toEqualTypeOf<readonly CatalogueControl[]>();
    expectTypeOf(catalogue.CATALOGUE).toEqualTypeOf<readonly CatalogueEntry[]>();
    expectTypeOf(catalogue.CATALOGUE_SHA).toBeString();
    expect(Array.isArray(catalogue.CATALOGUE)).toBe(true);
    expect(catalogue.CATALOGUE_SHA).toBeTypeOf("string");
  });

  it("exports the binding variants and spec file shape", () => {
    // contract ENGINE-EXT, L1-X01
    // FULL-FJ (ruling C-22, approved extension of L1-X01): the offer screens' four record owners.
    // FULL-FN (ruling C-27): plus "screen", a screen host's own record (controls that read and write no record).
    expectTypeOf<Owner>().toEqualTypeOf<"part" | "section" | "theme" | "funnel-theme" | "frame" | `quote-area:${string}` | "offer"
      | "lead-offer" | "traffic-split" | "offer-banner" | "product-offer" | "site" | "screen">();
    expectTypeOf<ValueMapEntry>().toEqualTypeOf<{ option: string; stored: unknown; path?: string }>();
    expectTypeOf<LockRule>().toEqualTypeOf<{ fields: readonly string[]; when: "live" }>();
    expectTypeOf<ScalarBinding["owner"]>().toEqualTypeOf<Owner>();
    expectTypeOf<ScalarBinding["valueMap"]>().toEqualTypeOf<readonly ValueMapEntry[] | undefined>();
    expectTypeOf<ScalarBinding["lock"]>().toEqualTypeOf<LockRule | undefined>();
    expectTypeOf<WidgetBinding["covers"]>().toEqualTypeOf<readonly ControlId[]>();
    expectTypeOf<ReadOnlyBinding["source"]>().toEqualTypeOf<"site" | "computed" | "usage" | "check">();
    expectTypeOf<EngineAction>().toEqualTypeOf<string>();
    expectTypeOf<ActionBinding>().toEqualTypeOf<{ kind: "action"; action: EngineAction }>();
    expectTypeOf<LinkBinding>().toEqualTypeOf<{ kind: "link"; to: string }>();
    // contract ENGINE-EXT, L1-X01
    expectTypeOf<Binding>().toEqualTypeOf<ScalarBinding | WidgetBinding | ReadOnlyBinding | ActionBinding | LinkBinding | SwapBinding>();
    expectTypeOf<Binding["kind"]>().toEqualTypeOf<"scalar" | "widget" | "readonly" | "action" | "link" | "swap">();
    expectTypeOf<SpecFile>().toEqualTypeOf<{
      lane: ExecLane; entries: readonly string[]; bindings: Readonly<Record<ControlId, Binding>>; pending: readonly ControlId[];
      pendingReasons?: Readonly<Record<ControlId, string>>;
    }>();
  });

  it("exports the widget, binder and Studio module interfaces", () => {
    expectTypeOf<WidgetId>().toEqualTypeOf<string>();
    // contract ENGINE-EXT, L1-X01
    expectTypeOf<InspectorWidgetDef>().toEqualTypeOf<{
      id: WidgetId; lane: ExecLane; owns: readonly string[];
      source:
        | { kind: "dyn-group"; groupKey: string }
        | { kind: "legacy-dom"; selector: string; populate: string; collect: string; uses?: Readonly<Record<string, LegacyUse>> }
        | { kind: "script"; html(): string; script: string };
    }>();
    expectTypeOf<BinderState>().toEqualTypeOf<{ snapshot: unknown; touched: Set<ControlId>; live: boolean }>();
    expectTypeOf<InspectorContext>().toEqualTypeOf<{
      sectionPublicId: string | null; quoteId: number | null; live: boolean; themeId?: string;
    }>();
    expectTypeOf<StudioModule>().toEqualTypeOf<{
      key: "outline" | "add-part" | "library-box" | "preview" | "play";
      region: "left" | "top" | "canvas";
      html(ctx: InspectorContext): string;
      css: string;
      script: string;
    }>();
  });

  it("exports the engine, binder and renderer function signatures", () => {
    // contract ENGINE-EXT, L1-X03
    expectTypeOf(renderInspectorV2).toEqualTypeOf<(ctx: InspectorContext, options?: InspectorRenderOptions) => string>();
    expectTypeOf(inspectorClientScript).toEqualTypeOf<() => string>();
    expectTypeOf(inspectorBootstrapJson).toEqualTypeOf<() => string>();
    // contract ENGINE-EXT, L1-38 (popup rule address)
    expectTypeOf(entryForNode).toEqualTypeOf<(node: { type: string; props?: Record<string, unknown> }, ctx?: { popupRule?: string }) => string | null>();
    expectTypeOf(std).toEqualTypeOf<(entryId: string) => Readonly<Record<ControlId, Binding>>>();
    expectTypeOf(allControlsOf).toEqualTypeOf<(entries: readonly string[]) => ControlId[]>();
    expectTypeOf(load).toEqualTypeOf<(record: unknown, ctx: { live: boolean }) => BinderState>();
    expectTypeOf(touch).toEqualTypeOf<(state: BinderState, control: ControlId) => void>();
    expectTypeOf(collect).toEqualTypeOf<(
      state: BinderState,
      bindings: Readonly<Record<ControlId, Binding>>,
      readControl: (id: ControlId) => unknown,
      runWidget: (id: WidgetId, scratch: unknown) => void,
    ) => { record: unknown; changed: boolean; paths: string[] }>();
    expectTypeOf(isUnchanged).toEqualTypeOf<(state: BinderState, record: unknown) => boolean>();
    // contract ENGINE-EXT L1-X04
    expectTypeOf(renderControl).toEqualTypeOf<(
      control: CatalogueControl, binding: Binding | undefined, coveredBy?: ControlId,
    ) => string>();
    // contract ENGINE-EXT, L1-X03
    expectTypeOf(renderTabStrip).toEqualTypeOf<(entry: CatalogueEntry, assets?: boolean) => string>();
  });

  it.each([
    { fn: renderInspectorV2, arity: 1 },
    { fn: inspectorClientScript, arity: 0 },
    { fn: inspectorBootstrapJson, arity: 0 },
    { fn: entryForNode, arity: 1 },
    { fn: std, arity: 1 },
    { fn: allControlsOf, arity: 1 },
    { fn: load, arity: 2 },
    { fn: touch, arity: 2 },
    { fn: collect, arity: 4 },
    { fn: isUnchanged, arity: 2 },
    { fn: renderControl, arity: 2 },
    { fn: renderTabStrip, arity: 1 },
  ])("$fn.name has runtime arity $arity", ({ fn, arity }) => {
    expect(fn).toBeTypeOf("function");
    expect(fn).toHaveLength(arity);
  });

  it("collects an untouched live record without reading controls or running widgets", () => {
    const record = { type: "ContinueButton", props: { label: "Continue" } };
    const state = load(record, { live: true });
    const readControl = vi.fn();
    const runWidget = vi.fn();
    expect(state.live).toBe(true);
    expect(state.touched.size).toBe(0);
    expect(collect(state, {}, readControl, runWidget)).toEqual({ record, changed: false, paths: [] });
    expect(isUnchanged(state, record)).toBe(true);
    expect(readControl).not.toHaveBeenCalled();
    expect(runWidget).not.toHaveBeenCalled();
  });

  it("resolves the button's controls from the shipped catalogue", () => {
    expect(allControlsOf([])).toEqual([]);
    if (catalogue.CATALOGUE_SHA === "") {
      expect(catalogue.CATALOGUE).toEqual([]);
      expect(allControlsOf(["part-button"])).toEqual([]);
    } else {
      expect(allControlsOf(["part-button"]).length).toBeGreaterThan(0);
    }
  });

  it("flattens nested groups in order and excludes notes and unselected entries", () => {
    const label = {
      id: "part-button/content/label", t: "text", label: "Label", tab: "Content", groupPath: [], isNew: false,
    } satisfies CatalogueControl;
    const nested = { ...label, id: "part-button/content/advanced/more/value", label: "Value", groupPath: ["Advanced", "More"] };
    const button = {
      id: "part-button", kind: "part", name: "Button", group: "Actions", find: "", what: "",
      readOnly: false, inside: false, tabs: ["Content"],
      controls: [
        label,
        { ...label, id: "advanced", t: "group", label: "Advanced", items: [
          { ...label, id: "note", t: "note" },
          { ...label, id: "more", t: "group", label: "More", items: [nested] },
        ] },
      ],
    } satisfies CatalogueEntry;
    vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue([
      { ...button, id: "other", controls: [{ ...label, id: "other/content/label" }] },
      button,
    ]);
    expect(allControlsOf(["part-button"])).toEqual([label.id, nested.id]);
  });
});
