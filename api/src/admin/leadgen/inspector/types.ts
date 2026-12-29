import type { EffectiveFunnelDesign } from "../../../public/leadgen/designs/theme";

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

// "theme" = the saved theme record (KEYS rule 9, unchanged), except that in a funnel's own editor (the quote editor)
// its edits are that funnel's own values beside theme_id at the same record paths: owner decision D9 (12-17)
// supersedes KEYS rule 9 for this (studio-records.ts registerSavedTheme). "funnel-theme" = the inline theme_json of
// the funnel being edited (existing fields only; KEYS rule 9 still forbids new keys there). Closes the G8b-2 ruling
// request.
// FULL-FJ (ruling C-22): the offer screens edit four different records, so each names its own owner and the Studio
// registers one records() provider per owner (widgets/r6/p17.ts): "lead-offer" = the lead offer row (GET/PATCH
// /offers/:id), "traffic-split" = the split's settings (GET/PATCH /auctions/:id), "offer-banner" = the split's card
// look (GET/PUT /auctions/:id/banner), "product-offer" = the product offer document (GET/PUT /dyn/l8/offers/:id).
// "offer" stays for the controls that act through the old editors' own forms.
// FULL-FN (ruling C-27): "screen" = a screen host's own empty record (screen-host.ts SCREEN_HOST_OWNER), for controls
// that read and write no record (the build checklist, the build path steps, the funnel offer rules' own pages), so they
// work on any page that hosts their screen.
export type OfferOwner = "lead-offer" | "traffic-split" | "offer-banner" | "product-offer";
export type Owner = "part" | "section" | "theme" | "funnel-theme" | "frame" | `quote-area:${string}` | "offer" | OfferOwner | "site"
  | "screen";

export interface ValueMapEntry {
  option: string;
  stored: unknown;
  /** C6: this option is stored at `path` instead of the binding's path. Picking it writes `path` and deletes the
   *  binding's path and every other entry path of the same binding (only paths that hold a value; parents stay). */
  path?: string;
}

export type LockRule = {
  fields: readonly string[];
  when: "live";
};

export interface BindingTarget {
  /** Zero-based list index supplied by the row picker for a $row path. */
  row?: number;
}

/** WC-4: a settings object stored whole around a first write beneath it. A list nests them, outermost first. */
export interface ParentSeed { path: string; value: unknown }

export interface ScalarBinding extends BindingTarget {
  kind: "scalar";
  owner: Owner;
  path: string;
  key: string;
  valueMap?: readonly ValueMapEntry[];
  /** The option represented by an absent path in the stored record. */
  absentOption?: string;
  storeDefault?: boolean;
  /** What a row marks while its path holds nothing and the page draws another setting's value: the option whose stored
   *  value is the one at `path` (`missing` when that is absent too), else none. Any pick is stored, also this one. */
  absentFrom?: { path: string; missing: unknown };
  /** Clearing inherited text is an explicit override when the displayed default is nonempty. */
  storeEmpty?: true;
  number?: { min?: number; max?: number; step?: number; scale?: number };
  /** An amount above 0: drawn as a price box (box-limits.ts), not as a number box. */
  price?: true | "number";
  colour?: "theme-role" | "theme-role-or-off-theme";
  forTypes?: readonly string[];
  /** WC-4: these part types store the same value at another path (a legal TextBlock's props.text beside LegalNote's
   *  props.html). The control reads and writes that path on them; they count as accepted types. */
  typePaths?: Readonly<Record<string, string>>;
  showIf?: { control: ControlId; equals: readonly string[] };
  lock?: LockRule;
  seed?: "drawn" | { value: unknown };
  /** C6: chips/pics only. Several options may be pressed; the control value is the pressed labels in catalogue
   *  order joined with " + " ("Hours + Minutes + Seconds"); valueMap options use that joined form; nothing pressed
   *  reads as "" (map it with absentOption ""). */
  multi?: true;
  /** C6: toggle only. On = the path holds any value. Switching on writes `on` (only when absent); off deletes it. */
  presence?: { on: unknown };
  /** WC-3: sibling paths superseded by this control (e.g. the same colour axis's off-theme hex). A touched edit
   *  removes them; while the binding path is absent and one holds a value, the control shows Custom (kept).
   *  WC-4: or a per-option record — picking one of these options (catalogue label, or absentOption) also deletes the
   *  listed paths that hold a value, e.g. a gap the validator accepts only with One by one (l6/visual-model.ts:487–494).
   *  INT-M18 union: the array form is WC-3's, the record form is WC-4's; readers branch on Array.isArray. */
  clears?: readonly string[] | Readonly<Record<string, readonly string[]>>;
  /** Older places of the same choice, read while `path` holds nothing; any pick removes them. Not in valueMap, because the
   *  look map copies that list and would then draw the old place as a look value. */
  older?: readonly { path: string; option: string; stored: unknown }[];
  /** The older place of a colour. The visitor's page draws a theme role or own colour kept there over `path`, so the
   *  control shows it first. An old hex there is drawn nowhere, so it is not shown. Any pick removes either. */
  olderColour?: string;
  /** Set by the engine (overruledSteps) on a control with steps: the number fields that win over it. While one holds a
   *  value no step is marked; the stored step stays, so it is marked again when the field is emptied. Picking a step
   *  empties them. */
  overruledBy?: readonly string[];
  /** WC-3: catalogue options with no storage yet. Drawn disabled ("Not available yet"); need no stored mapping. */
  unavailable?: readonly string[];
  /** WC-4: an optional settings object the validator requires whole. A write under an absent `path` first stores
   *  `value` there (l6/visual-model.ts:437–447: an older Visual can omit props.scale). */
  parent?: ParentSeed | readonly ParentSeed[];
  /** X1 (M7): set by the engine on a catalogue-default row. Removing the value (picking the default) also removes the
   *  props.dyn objects that removal leaves empty (an empty dyn group is never saved). */
  pruneEmpty?: true;
}

export type WidgetId = string;

export interface WidgetBinding extends BindingTarget {
  kind: "widget";
  widget: WidgetId;
  covers: readonly ControlId[];
  owns: readonly string[];
  /** FULL-U1: paths a removal never prunes as an emptied parent (the funnel-look reset, engine clearPaths). */
  keeps?: readonly string[];
  config?: Readonly<Record<string, unknown>> & {
    /** For legacy-dom, map each covered sibling id to a Studio control or editor subtree inside this use's roots.
     *  A segmented group exposes its choices in catalogue order. The binding's own row hosts the original roots. */
    readonly rows?: Readonly<Record<ControlId, string>>;
  };
  /** C1: the record the widget reads and writes; absent = "part". */
  owner?: Owner;
  /** WC-4: part types this widget edits (part owner only). Another type hides the row and never runs the widget. */
  forTypes?: readonly string[];
}

export interface ReadOnlyBinding {
  kind: "readonly";
  source: "site" | "computed" | "usage" | "check";
  describe: string;
  href?: string;
  /** C5: show the stored value at `path` of the `owner` record (default "part") instead of a provider. */
  path?: string;
  owner?: Owner;
}

export type EngineAction =
  | "raw-view" | "raw-edit" | "look-apply" | "look-save" | "look-funnel-default" | "look-funnel-reset"
  | "nudge" | "replay-motion" | "unlock" | "open-check" | string;

export interface ActionBinding {
  kind: "action";
  action: EngineAction;
}

/** C2: `to` is a URL, or "view:<entryId>" which opens that catalogue entry as a view of the current record. */
export interface LinkBinding { kind: "link"; to: string }

/** C6: a chips/select control whose pick changes the part type through the Studio's own swap rule
 *  (studio.swapType → setAcceptFormat) and reopens the panel. It owns no binder path. */
export interface SwapBinding {
  kind: "swap";
  /** WC-3: `look` = the K5a-13 props.dyn.choice_look.look the option names (absent = no look); the Studio hook applies it.
   *  R5-REV-B: `columns` = the design_overrides.columns ("Answers per row") the option names. */
  options: readonly { option: string; type: string; format?: string; look?: string; columns?: number }[];
  /** WC-3: catalogue options with no storage yet, drawn disabled ("Not available yet"). */
  unavailable?: readonly string[];
}

export type Binding = ScalarBinding | WidgetBinding | ReadOnlyBinding | ActionBinding | LinkBinding | SwapBinding;

/** CR-S8-4 (draw-api §10): the effective design of the place being edited: EffectiveTokens.design, the theme's design
 *  with the funnel's own overrides, as the Studio canvas draws it (CanvasTheme.design). */
export type EffectiveDesign = EffectiveFunnelDesign;
/** CR-S8-4: an absent option whose label depends on that design (e.g. "Stacked" where the theme draws the part stacked). */
export interface AbsentByDesign { byDesign: (design: EffectiveDesign) => string }
/** CR-S8-4: a binding as a spec may write it: a scalar binding's absentOption may also be AbsentByDesign.
 *  binder.ts bindingsForDesign turns it into a Binding (a string absentOption, which every reader keeps reading). */
export type DesignBinding = Exclude<Binding, ScalarBinding>
  | (Omit<ScalarBinding, "absentOption"> & { absentOption?: string | AbsentByDesign });

export interface SpecFile {
  lane: ExecLane;
  entries: readonly string[];
  bindings: Readonly<Record<ControlId, Binding>>;
  pending: readonly ControlId[];
  /** C9: the reason for each pending id of THIS file. Wins over spec/pending.ts. A reason for a bound id is a problem. */
  pendingReasons?: Readonly<Record<ControlId, string>>;
}

/** C7: one argument of a legacy island call, positional. */
export type LegacyArg =
  | "record"   // populate: the record; collect: the selected node holding the scratch (today's convention)
  | "slot"     // the widget slot element
  | "changed"  // the element of the last input/change/click inside the slot since populate, or null
  | { config: string }   // binding.config[name]
  | { value: unknown };  // a JSON constant

/** C7: one use of a legacy-dom widget, chosen by binding.config.use. */
export interface LegacyUse {
  roots: readonly string[];        // every match of every selector is moved into the slot, in document order
  populate: string;                // Studio island function name ("" = none)
  collect: string;                 // Studio island function name ("" = none; required unless direct)
  fill?: readonly LegacyArg[];     // default ["record"]
  save?: readonly LegacyArg[];     // default []
  /** The Studio editor writes the selected node itself on click/input (e.g. setVehicleAsks). Any click or input inside
   *  the slot is an edit; collect reads `owns` from the live selected node. */
  direct?: true;
}

export interface InspectorWidgetDef {
  id: WidgetId;
  lane: ExecLane;
  /** Stored paths this widget may change, relative to its owner. */
  owns: readonly string[];
  source:
    | { kind: "dyn-group"; groupKey: string }      // "$config" = take binding.config.groupKey per use (C8)
    | { kind: "legacy-dom"; selector: string; populate: string; collect: string;
        uses?: Readonly<Record<string, LegacyUse>> } // C7; top-level fields = the use when config.use is absent
    | { kind: "script"; html(): string; script: string };
}

/** C2: renderInspectorV2(ctx, options). Absent entries = every part entry (today's output, byte-identical). */
export interface InspectorRenderOptions {
  entries?: readonly string[];
  /** X11 (R13 speed): the served Studio page only — #lg-inspector-bootstrap is filled from the cached widget chunk file
   *  (adapter.ts lazyWidgetChunkFile) and the record-independent panel markup is built once per isolate. */
  served?: boolean;
}

/** Type map key grammar (C3), documented here; TYPE_MAPS stay Record<string, string>:
 *  "Type" | "Type:kind" (props.kind) | "Type?a.b" (path holds a value that is not null/false) | "Type?a.b=v" (String(value) === v). */
export type TypeMapKey = string;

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
