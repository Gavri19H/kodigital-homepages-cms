export type ExecLane =
  | "1" | "2" | "3" | "4" | "5a" | "5b" | "6a" | "6b"
  | "7a" | "7b" | "8a" | "8b" | "9a" | "9b" | "10";

export type ControlType =
  | "text" | "area" | "select" | "num" | "chips" | "pics" | "toggle"
  | "color" | "table" | "list" | "btns" | "rule" | "note" | "group";

export type ControlId = string;

export interface CatalogueOption {
  label: string;
  isNew: boolean;
  m?: string;
  html?: string;
}

export interface CatalogueControl {
  id: ControlId;
  t: ControlType;
  label: string;
  tab: string;
  groupPath: readonly string[];
  options?: readonly CatalogueOption[];
  /** The catalogue value used to seed a new part. */
  drawn?: unknown;
  swatch?: string;
  open?: boolean;
  cols?: readonly string[];
  unit?: string;
  suffix?: string;
  placeholder?: string;
  isNew: boolean;
  items?: readonly CatalogueControl[];
}

export interface CatalogueEntry {
  id: string;
  kind: "part" | "screen";
  name: string;
  group: string;
  find: string;
  what: string;
  readOnly: boolean;
  inside: boolean;
  tabs: readonly string[];
  controls: readonly CatalogueControl[];
}

export type Owner = "part" | "section" | "theme" | "frame" | `quote-area:${string}` | "offer" | "site";

export interface ValueMapEntry {
  option: string;
  stored: unknown;
}

export type LockRule = {
  fields: readonly string[];
  when: "live";
};

export interface BindingTarget {
  /** Zero-based list index supplied by the row picker for a $row path. */
  row?: number;
}

export interface ScalarBinding extends BindingTarget {
  kind: "scalar";
  owner: Owner;
  path: string;
  key: string;
  valueMap?: readonly ValueMapEntry[];
  /** The option represented by an absent path in the stored record. */
  absentOption?: string;
  number?: { min?: number; max?: number; step?: number; scale?: number };
  colour?: "theme-role" | "theme-role-or-off-theme";
  forTypes?: readonly string[];
  showIf?: { control: ControlId; equals: readonly string[] };
  lock?: LockRule;
  seed?: "drawn" | { value: unknown };
}

export type WidgetId = string;

export interface WidgetBinding extends BindingTarget {
  kind: "widget";
  widget: WidgetId;
  covers: readonly ControlId[];
  owns: readonly string[];
  config?: Readonly<Record<string, unknown>>;
}

export interface ReadOnlyBinding {
  kind: "readonly";
  source: "site" | "computed" | "usage" | "check";
  describe: string;
  href?: string;
}

export type EngineAction =
  | "raw-view" | "raw-edit" | "look-apply" | "look-save" | "look-funnel-default" | "look-funnel-reset"
  | "nudge" | "replay-motion" | "unlock" | "open-check" | string;

export interface ActionBinding {
  kind: "action";
  action: EngineAction;
}

export interface LinkBinding {
  kind: "link";
  to: string;
}

export type Binding = ScalarBinding | WidgetBinding | ReadOnlyBinding | ActionBinding | LinkBinding;

export interface SpecFile {
  lane: ExecLane;
  entries: readonly string[];
  bindings: Readonly<Record<ControlId, Binding>>;
  pending: readonly ControlId[];
}

export interface InspectorWidgetDef {
  id: WidgetId;
  lane: ExecLane;
  /** Stored paths this widget may change, relative to its owner. */
  owns: readonly string[];
  source:
    | { kind: "dyn-group"; groupKey: string }
    | { kind: "legacy-dom"; selector: string; populate: string; collect: string }
    | { kind: "script"; html(): string; script: string };
}

export interface BinderState {
  snapshot: unknown;
  touched: Set<ControlId>;
  live: boolean;
}

export interface InspectorContext {
  sectionPublicId: string | null;
  quoteId: number | null;
  live: boolean;
  themeId?: string;
}

export interface StudioModule {
  key: "outline" | "add-part" | "library-box" | "preview" | "play";
  region: "left" | "top" | "canvas";
  html(ctx: InspectorContext): string;
  css: string;
  script: string;
}
