// S0 mechanism std() hooks first: leaf modules, evaluated before the engine/spec import cycle starts.
import { bind as stdM01 } from "./spec/std/M01";
import { bind as stdM02 } from "./spec/std/M02";
import { bind as stdM03, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_LABEL } from "./spec/std/M03";
import { bind as stdM04 } from "./spec/std/M04";
import { bind as stdM05 } from "./spec/std/M05";
import { bind as stdM06 } from "./spec/std/M06";
import { bind as stdM07 } from "./spec/std/M07";
import { bind as stdM08 } from "./spec/std/M08";
import { fixedMarkScript, tabMarkScript } from "./fixed-mark";
import { ownColoursScript } from "./own-colours";
import { embedFn } from "../embed-fn";
import { CATALOGUE as generatedCatalogue } from "./motion-catalogue";
import { FUNNEL_RULES } from "./screen-entries";
import { ABSENT_IS_DEFAULT, SHOWN_WITH_NOTHING_STORED } from "./catalogue-defaults";
import { COMPONENT_CATALOG } from "../../../public/leadgen/components/registry";
import { getFunnelDesign } from "../../../public/leadgen/designs/registry";
import { readButtonStyle } from "../../../public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../../../public/leadgen/dynamic";
import { RESET_CAPTION } from "../../../public/leadgen/dynamic/r6-m02/words";
import { ALL_KEYS } from "../../../public/leadgen/dynamic/keys";
import { L3_CONTAINER_TYPES } from "../../../public/leadgen/dynamic/l3/options";
import { dynComponents, dynOptionGroups } from "../../../public/leadgen/dynamic/registry";
import { escapeHtml } from "../../templates/layout";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { dynInspectorGroups } from "../dynamic/slots";
import { isLazyWidget, LAZY_WIDGETS_GLOBAL, inspectorWidgets as registeredWidgets, provideChunkBootstrap, widgetClientTable, widgetServerHtml as renderWidgetHtml } from "./adapter";
import { bindingsForDesign, collect, isUnchanged, load, resolveRowPath, touch } from "./binder";
import { createControlRenderer, multiChoiceLabels, renderControl, renderTabStrip, shownTabs } from "./render";
import { VALUE_ANCHOR_SUFFIX, valueAnchorBindings, valueOwner, valueTextRow } from "./value-fields";
import { SPEC_FILES, TYPE_MAPS } from "./spec";
import { buttonTimingFieldsScript } from "./spec/parts-button";
import { offerFieldsScript } from "./spec/parts-offers";
import { ONLY_WAY_ON, screenControlIds, screensEditorFieldsScript } from "./spec/screens-editor";
import { EXISTING_SAVE_ACTION, EXISTING_WHAT_YOU_SEE } from "./spec/screens-engine";
import { FUNNEL_DEFAULT_TARGETS } from "./spec/screens-theme";
import type {
  Binding, CatalogueControl, ControlId, DesignBinding, EffectiveDesign, InspectorContext, InspectorRenderOptions,
  InspectorWidgetDef, WidgetBinding,
} from "./types";
import { inspectorWidgets, publishFieldsScript } from "./widgets";
import { lookHeldControls } from "../look-panel/model";
import { MAP_ROWS, type MapRow } from "../../../public/leadgen/look/map/index";
import { clearedByNull } from "../../../public/leadgen/look/write-through";
import { exclusivePartners, rowFor, rowRoles } from "../../../public/leadgen/look/project";
import { rowKeys } from "../../../public/leadgen/look/save";
import { SECTION_SLOTS } from "../studio/section-view";
import { timelineSeed, WIDGET_ID as TIMELINE_WIDGET } from "./widgets/timeline";
import { PICTURE_LOOK_NEW_PART } from "./widgets/r6/p01-ids";
import { numberRangeScript } from "./widgets/answers-table";

const EXIT_OFFER_ENTRY = "part-exit-offer";

const PART_TIMING_LINK = '<button type="button" class="studio-timing-link" data-part-timing hidden>Starts with the screen › Timing</button>';
// S0, REQUESTS line 1552: the tick stands in the Show when tab of the part it hides (studio/section-view.ts fills and stores it).
const PART_HIDDEN = '<label class="lg-insp-toggle" data-part-hidden hidden><input type="checkbox" role="switch" aria-label="Hidden on this screen">'
  + `<span class="form-label">Hide here</span></label><p class="form-help" role="alert" data-part-hidden-note hidden>${ONLY_WAY_ON}</p>`;

// CRA-015: rows whose choice for "nothing stored" depends on the theme. They have no seed: a new part stores nothing there.
const DRAWN_BY_DESIGN: Readonly<Record<ControlId, (design: EffectiveDesign) => string>> = {
  "part-yes-no/style/look": design => {
    const layout = readButtonStyle(design)?.layout;
    return layout === "card" || layout === "list" ? "Stacked" : "Side by side";
  },
};

// Add the shared placement action to the full inspector only. Keep the
// catalogue's original control id on parts which already offer it.
const counterColour = "theme-header/header/counter-colour";
const extraRowActions: Record<ControlId, Binding> = {};

const CATALOGUE = generatedCatalogue.map(entry => {
  const addLeave = entry.kind === "part" && !flattenControls(entry.controls).some(c =>
    c.options?.some(option => option.label === "Take out of the row"));
  function extend(c: CatalogueControl): CatalogueControl[] {
    if (c.items) return [{ ...c, items: c.items.flatMap(extend) }];
    if (c.id === "theme-header/header/header-background") return [c, {
      ...c, id: counterColour, label: "Counter colour", drawn: "Theme: Text",
    }];
    if (addLeave && c.label === SIDE_BY_SIDE_LABEL) {
      const id = entry.id + "/style/leave-row";
      extraRowActions[id] = { kind: "action", action: REMOVE_FROM_ROW_ACTION };
      return [c, {
        ...c, id, t: "btns", label: "Row", drawn: undefined,
        options: [{ label: "Take out of the row", isNew: false }],
      }];
    }
    return [c];
  }
  return { ...entry, controls: entry.controls.flatMap(extend) };
});

// Older text shares a read-only catalogue entry. Only the full inspector adds this row.
const olderShowWhen: CatalogueControl = {
  ...CATALOGUE.find(entry => entry.id === "part-text")!.controls.find(row => row.id === "part-text/action/show-when")!,
  id: "part-older/action/show-when",
};

// CR-S8-4 (draw-api §10): a spec binding may be a DesignBinding (a scalar's absentOption { byDesign }). Markup and JSON
// are made only from bindingsForDesign(mergedBindings(), design), which gives every byDesign binding its label.
function mergedBindings(): Record<ControlId, DesignBinding> {
  const bindings = withCatalogueDefaults(Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)));
  for (const [id, fields] of Object.entries(overruledSteps())) {
    const binding = bindings[id];
    if (binding?.kind === "scalar") bindings[id] = { ...binding, overruledBy: fields };
  }
  bindings[counterColour] = { kind: "scalar", owner: "funnel-theme", key: "existing:looks.header_counter.text.colour",
    path: "looks.header_counter.text.colour",
    colour: "theme-role", absentOption: "Theme: Text", pruneEmpty: true };
  Object.assign(bindings, extraRowActions);
  bindings[olderShowWhen.id] = {
    kind: "widget", widget: "rules", config: { use: "show-when" },
    covers: [olderShowWhen.id], owns: ["conditional"], forTypes: ["CategoryLabel", "HelperText", "StepIndicator", "ReassuranceBadge"],
  };
  const drawn: Record<ControlId, DesignBinding> = bindings;
  for (const [id, byDesign] of Object.entries(DRAWN_BY_DESIGN)) {
    const binding = bindings[id];
    if (binding?.kind === "scalar") drawn[id] = { ...binding, seed: undefined, absentOption: { byDesign } };
  }
  return bindings;
}

/** Controls with steps → the paths of the number fields of the same part that draw the same property and win over them.
 *  Only pairs of which one row has no look value: where both have one, the read-back names the step (unmatched_presets). */
export function overruledSteps(rows: readonly MapRow[] = MAP_ROWS): Record<ControlId, string[]> {
  const out: Record<ControlId, string[]> = {};
  const scalars = rows.filter(row => row.role !== "" && row.binding?.kind === "scalar" && row.binding.owner === "part");
  const drawn = (row: MapRow) => row.draws ?? rowRoles(row).flatMap(role => rowKeys(row, role));
  // A Text is drawn in another role per kind, so one shared role is enough.
  const roles = (row: MapRow) => [row.role, ...rowRoles(row), ...Object.values(row.role_by_node ?? {})];
  for (const steps of scalars.filter(row => row.binding.valueMap?.length)) for (const field of scalars) {
    if (field.binding.valueMap?.length || field.entry !== steps.entry || !(steps.draws || field.draws)) continue;
    const keys = drawn(field);
    if (roles(steps).some(role => roles(field).includes(role))
      && drawn(steps).some(key => [key, ...exclusivePartners(key)].some(k => keys.includes(k)))) (out[steps.control] ??= []).push(field.binding.path);
  }
  return out;
}

// X1 (review M7), conductor rules C-29 / C-31: when the key is absent, a row shows what the part really does today.
// Where that IS the catalogue default (control.drawn), the default chip shows pressed, clicking it writes nothing,
// another value writes, and returning to the default removes the key. Candidates (catalogueDefaultCandidates): part
// chip / picture / select rows bound to a part scalar whose catalogue default is one of their mapped options, with
// no absent option of their own, not multi / presence, and the default stored at the binding's own path. Only the
// candidates whose visitor output with the key absent equals the output with the default written apply the rule
// (ABSENT_IS_DEFAULT, kept exact by test/x1-default-equivalence.test.ts); the others show the stored value only, as
// the answer-motion rows do. A new part is still seeded as before (seedNewPart uses the binding without the absent
// option). Theme, funnel and offer records keep their own absent meaning.
const DEFAULT_ROW_TYPES = new Set<CatalogueControl["t"]>(["chips", "pics", "select"]);
export interface CatalogueDefaultCandidate {
  id: ControlId;
  entry: string;
  drawn: string;
  stored: unknown;
  binding: Extract<Binding, { kind: "scalar" }>;
}
export function catalogueDefaultCandidates(
  bindings: Readonly<Record<ControlId, Binding>> = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)),
): CatalogueDefaultCandidate[] {
  const out: CatalogueDefaultCandidate[] = [];
  for (const entry of CATALOGUE) {
    if (entry.kind !== "part") continue;
    for (const control of flattenControls(entry.controls)) {
      const binding = bindings[control.id];
      const drawn = control.drawn;
      if (binding?.kind !== "scalar" || typeof drawn !== "string" || !DEFAULT_ROW_TYPES.has(control.t)) continue;
      if ((binding.owner ?? "part") !== "part" || binding.absentOption !== undefined || binding.multi || binding.presence) continue;
      if (!control.options?.some(option => option.label === drawn)) continue;
      const mapped = binding.valueMap?.find(item => item.option === drawn);
      if (!mapped || mapped.stored === undefined || mapped.path !== undefined) continue;
      out.push({ id: control.id, entry: entry.id, drawn, stored: mapped.stored, binding });
    }
  }
  return out;
}
function withCatalogueDefaults(bindings: Record<ControlId, Binding>): Record<ControlId, Binding> {
  for (const { id, drawn, binding } of catalogueDefaultCandidates(bindings)) {
    if (ABSENT_IS_DEFAULT.has(id)) bindings[id] = { ...binding, absentOption: drawn, pruneEmpty: true };
  }
  for (const [id, shown] of Object.entries(SHOWN_WITH_NOTHING_STORED)) {
    const binding = bindings[id];
    if (binding?.kind !== "scalar") continue;
    // A new part starts as before: a default its own row called unstored was never written for it.
    bindings[id] = { ...binding, absentOption: shown, ...(shown !== undefined && { pruneEmpty: true }),
      ...(binding.absentOption !== undefined && { seed: undefined }) };
  }
  return bindings;
}

function mergedTypeMap(): Record<string, string> {
  return Object.assign(Object.create(null), ...TYPE_MAPS);
}

function flattenControls(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? [control, ...flattenControls(control.items)] : [control]);
}

// Also embedded in the client so a saved node resolves identically on both sides.
function resolveEntry(typeMap: Record<string, string>, node: { type: string; props?: Record<string, unknown> }): string | null {
  if (!node || !node.type) return null;
  var hasOwn = Object.prototype.hasOwnProperty;
  // A seed request supplies just the type. Predicates describe stored nodes.
  if (Object.keys(node).length > 1) {
    var prefix = node.type + "?";
    var bestKey = "";
    var bestRank = 0;
    var bestLength = 0;
    Object.keys(typeMap).forEach(function (key) {
      if (key.indexOf(prefix) !== 0) return;
      // "a=x&b=y" needs every predicate. It ranks as equality only if all are, by the paths' summed length.
      // "!a" needs the path absent (a plain container: Contact's three boxes in a Stack with no layout of its own).
      var terms = key.slice(prefix.length).split("&");
      var rank = terms.every(function (term) { return term.indexOf("=") >= 0; }) ? 2 : 1;
      var length = 0;
      for (var i = 0; i < terms.length; i++) {
        var absent = terms[i]!.charAt(0) === "!";
        var path = absent ? terms[i]!.slice(1) : terms[i]!;
        var equals = path.indexOf("=");
        if (equals === 0 || !path || (absent && equals > 0)) return;
        length += equals < 0 ? path.length : equals;
      }
      if (rank < bestRank || (rank === bestRank && length <= bestLength)) return;
      var matches = terms.every(function (term) {
        var absent = term.charAt(0) === "!";
        if (absent) term = term.slice(1);
        var equals = term.indexOf("=");
        var value = term.slice(0, equals < 0 ? undefined : equals).split(".").reduce<unknown>(function (parent, field) {
          return parent !== null && typeof parent === "object" && hasOwn.call(parent, field)
            ? (parent as Record<string, unknown>)[field] : undefined;
        }, node);
        if (absent) return value === undefined;
        if (value === undefined) return false;
        return equals < 0 ? value !== null && value !== false : String(value) === term.slice(equals + 1);
      });
      if (matches) {
        bestKey = key;
        bestRank = rank;
        bestLength = length;
      }
    });
    if (bestKey) return typeMap[bestKey]!;
  }
  var kind = node.props && node.props.kind;
  if (typeof kind === "string") {
    var variant = node.type + ":" + kind;
    if (hasOwn.call(typeMap, variant)) return typeMap[variant]!;
  }
  return hasOwn.call(typeMap, node.type) ? typeMap[node.type]! : "part-older";
}

// X7 (ruling C-30): mark every text box visitors see, so the shared value decorator (dynamic/l1/studio-vars.ts)
// puts "+ Value" and "Format of a value…" beside it; give a part without a value store a hidden "values" slot.
function markValueBoxes(entryId: string, html: string, bindings: Readonly<Record<ControlId, Binding>>, anchors: Readonly<Record<ControlId, Binding>>): string {
  const marked = html.replace(/ data-insp-control="([^"]+)" data-insp-type="(text|area)"((?: data-insp-covered-by="([^"]+)")?)/g,
    (tag, id: string, _t: string, _c: string, coveredBy: string | undefined) => {
      const owner = valueTextRow(id) ? valueOwner(id, bindings, coveredBy) : null;
      return owner ? tag + ` data-insp-values="${owner}"` : tag;
    });
  const anchor = entryId + VALUE_ANCHOR_SUFFIX;
  if (!anchors[anchor]) return marked;
  const slot = `<div class="lg-insp-control" data-insp-control="${escapeHtml(anchor)}" data-insp-values-anchor hidden>`
    + `<div data-insp-widget-slot="values" data-insp-covers="${escapeHtml(anchor)}"></div></div>`;
  return marked.replace(/<\/section>/, slot + "</section>");
}

// X11 (R13 speed): the panel markup depends only on the catalogue, the spec bindings and the registered widgets and
// inspector groups (never on the record or the request), so the served page builds it once per set of registrations.
// FULL-INT3: the spec files are part of the key too (a page drawn from other bindings never reuses this markup).
// CR-S8-4: so are the labels byDesign gave for the page's design (none while no binding uses byDesign: today's key).
let servedPanelsMemo: {
  key: string; entries: string; spec: Readonly<Record<ControlId, DesignBinding>>;
  specs: readonly unknown[]; widgets: readonly InspectorWidgetDef[]; groups: readonly unknown[]; html: string;
} | undefined;
function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

// CR-S8-4: the bindings bindingsForDesign resolved for one design (it gives each byDesign binding a new object), or
// undefined when no binding uses byDesign (it then returns the same record).
function designResolvedBindings(
  spec: Readonly<Record<ControlId, DesignBinding>>, bindings: Readonly<Record<ControlId, Binding>>,
): Record<ControlId, Binding> | undefined {
  if (bindings === spec) return undefined;
  const resolved: Record<ControlId, Binding> = Object.create(null);
  for (const id of Object.keys(bindings)) if (bindings[id] !== spec[id]) resolved[id] = bindings[id]!;
  return resolved;
}

/** CR-S8-4 (draw-api §10): renderInspectorV2's options may also carry `design`, the effective design of the place being
 *  edited (the Studio passes the design its canvas draws with); absent, the design the canvas draws with no Preview
 *  theme. renderInspectorV2's own type stays as pinned (test/inspector-engine-stubs.test.ts). */
export type InspectorDesignOptions = InspectorRenderOptions & { design?: EffectiveDesign };

export function renderInspectorV2(ctx: InspectorContext, options: InspectorRenderOptions = {}): string {
  const requested = options.entries ?? (ctx as InspectorContext & InspectorRenderOptions).entries;
  const design = (options as InspectorDesignOptions).design ?? getFunnelDesign(null);
  let filled: string;
  let designBindings = "";
  if (options.served) {
    const entries = JSON.stringify(requested ?? null), specs = SPEC_FILES, widgets = registeredWidgets(), groups = dynInspectorGroups();
    const memo = servedPanelsMemo;
    const same = memo !== undefined && memo.entries === entries && sameItems(memo.specs, specs)
      && sameItems(memo.widgets, widgets) && sameItems(memo.groups, groups);
    const spec = same ? memo.spec : mergedBindings();
    const bindings = bindingsForDesign(spec, design);
    const resolved = designResolvedBindings(spec, bindings);
    const key = resolved ? entries + "\n" + JSON.stringify(resolved) : entries;
    if (!same || memo.key !== key) {
      servedPanelsMemo = { key, entries, spec, specs: specs.slice(), widgets: widgets.slice(), groups: groups.slice(), html: renderPanels(requested, bindings) };
    }
    filled = servedPanelsMemo!.html;
    // CR-S8-4: the chunk file's bootstrap JSON carries the default design's labels (one file for every page). The
    // bindings this page's design labels otherwise ride here and replace those (designBindingsFill).
    if (resolved) {
      const chunk = bindingsForDesign(spec, getFunnelDesign(null));
      const own = Object.keys(resolved).filter(id => JSON.stringify(resolved[id]) !== JSON.stringify(chunk[id]));
      if (own.length) {
        designBindings = `<script type="application/json" id="lg-inspector-design">${jsonForScriptTag(Object.fromEntries(own.map(id => [id, resolved[id]])))}</script>`;
      }
    }
  } else filled = renderPanels(requested, bindingsForDesign(mergedBindings(), design));
  // R-i: after the memo, so the cached markup stays the same for every funnel; no stored look = no change.
  const held = lookHeldControls((ctx as InspectorContext & LookHeldContext).storedLookKinds ?? []);
  if (held.size) filled = holdLookControls(filled, held);
  // Keep unvisited part controls out of the DOM. Apply stored-look guards before
  // packing so opening a panel cannot restore a control the guard disabled.
  if (options.served) {
    let first = true;
    const deferred: string[] = [];
    filled = filled.split(/(?=<div data-insp-entry=")/).map(panel => {
      if (!panel.startsWith('<div data-insp-entry="part-')) return panel;
      if (first) { first = false; return panel; }
      const start = panel.indexOf(">") + 1;
      deferred.push(panel.slice(start, -6));
      return panel.slice(0, start - 1) + ` data-insp-deferred="${deferred.length - 1}"></div>`;
    }).join("");
    if (deferred.length) filled = '<script type="application/json" data-insp-panels>'
      + jsonForScriptTag(deferred) + '</script>' + filled;
  }
  const quote = ctx.quoteId === null ? "" : ` data-insp-quote-id="${escapeHtml(ctx.quoteId)}"`;
  const notice = `<div data-insp-live-notice class="alert alert-warning" hidden><button type="button" data-insp-live-text aria-description="Open usage and locks"></button>`
    + `<button type="button" class="btn btn-sm btn-outline" data-insp-edit-copy>Edit a copy</button> `
    + `<button type="button" class="btn btn-sm btn-ghost" data-insp-save-cancel hidden>Cancel</button>`
    + `<fieldset data-insp-copy-picker hidden><legend>Funnel</legend><div data-insp-copy-variants></div></fieldset></div>`
    + `<p data-insp-save-status role="status" hidden></p><div data-insp-part-findings class="alert alert-warning" hidden></div>`;
  const changes = `<section aria-labelledby="lg-insp-changes-title"><h3 id="lg-insp-changes-title">Changes</h3>`
    + `<ul data-insp-changes><li>Everything else <span>unchanged</span></li></ul>`
    + `<output data-insp-save-label>Save 0 changes</output>`
    + `<p data-insp-no-changes>No changes</p></section>`;
  // X11: the served page's bootstrap JSON rides in the cached widget chunk file, which fills this element before the
  // inline script reads it (lazyBootstrapFill).
  return `<div class="lg-insp" data-insp-root data-insp-live="${ctx.live}"${quote}>${notice}${filled}${changes}</div>`
    + `<script type="application/json" id="lg-inspector-bootstrap">${options.served ? "" : bootstrapJsonFor(design)}</script>`
    + designBindings;
}

/** R-i (CONTRACT §6 rule 2 "Each value is stored once."): the element kinds with a look stored at the funnel's scope
 *  (its own theme_json looks and the looks of the saved theme it uses), given by the page that edits that funnel. */
export interface LookHeldContext { storedLookKinds?: readonly string[] }

// R-i: each old control a stored look holds (lookHeldControls) sits in a hidden wrapper the client never shows (it
// toggles the control's own element), and its entry says once, under its heading, that the Looks panel holds it.
function holdLookControls(html: string, held: ReadonlyMap<string, { label: string }>): string {
  const spans: [number, number][] = [];
  const labels = new Map<string, Set<string>>();
  for (const open of html.matchAll(/<div [^>]*?data-insp-control="([^"]+)"/g)) {
    const kind = held.get(open[1]!);
    const start = open.index!;
    if (!kind || spans.some(([from, to]) => start > from && start < to)) continue;
    const tokens = /<script\b[\s\S]*?<\/script>|<div\b|<\/div>/g;
    tokens.lastIndex = start + 4;
    let depth = 1;
    for (let token = tokens.exec(html); token && depth; token = tokens.exec(html)) {
      if (token[0] === "<div") depth++;
      else if (token[0] === "</div>") depth--;
      if (!depth) spans.push([start, tokens.lastIndex]);
    }
    const entry = open[1]!.split("/")[0]!;
    labels.set(entry, (labels.get(entry) ?? new Set()).add(kind.label));
  }
  let out = "";
  let at = 0;
  for (const [from, to] of spans) {
    out += html.slice(at, from) + `<div data-insp-look-held hidden>${html.slice(from, to)}</div>`;
    at = to;
  }
  out += html.slice(at);
  return out.replace(/(<div data-insp-entry="([^"]+)" hidden(?: data-other-tab)?><div class="builder-group">.*?<\/div>)/g, (head, _h: string, entry: string) => {
    const kinds = labels.get(entry);
    return kinds ? head + `<p class="form-help" data-insp-look-held-note>Some settings here are hidden: the Looks panel holds them `
      + `for this funnel (${escapeHtml([...kinds].join(", "))}).</p>` : head;
  });
}

function renderPanels(requestedEntries: readonly string[] | undefined, specBindings: Readonly<Record<ControlId, Binding>>): string {
  // X7 (ruling C-30): the value anchors join the spec bindings for the widget slots; rows render from the spec.
  const anchors = valueAnchorBindings(specBindings);
  const bindings: Record<ControlId, Binding> = Object.assign(Object.create(null), specBindings, anchors);
  const renderControl = createControlRenderer(specBindings);
  const widgets = new Map(inspectorWidgets().map(def => [escapeHtml(def.id), def]));
  const entries = requestedEntries?.map(id => CATALOGUE.find(entry => entry.id === id)).filter(entry => entry !== undefined)
    ?? CATALOGUE.filter(entry => entry.kind === "part");
  // The panels a part itself opens. A view of a part (Answer toast, Create account) would hide its question.
  const hideable = new Set(Object.values(mergedTypeMap()));
  const studio = requestedEntries?.includes("section-settings");
  const panels = entries.map((entry, index) => {
    const section = entry.id === "section-settings";
    const shown = shownTabs(entry);
    const other = studio && shown.length > 0 && shown[0]!.label !== "Content";
    const tabs = shown.map(({ label, controls }, index) => {
      let fields = controls.map(renderControl).join("");
      // The Studio page fills these with the section's own fields and the timeline (studio/section-view.ts fillSectionView).
      if (section && label === "Content") fields = SECTION_SLOTS.titles + fields.replace('<details class="lg-insp-group"', tag => SECTION_SLOTS.place + tag);
      if (section && label === "Timing") fields += SECTION_SLOTS.timing;
      if (entry.kind === "part" && label === "Animation") fields += PART_TIMING_LINK;
      if (entry.kind === "part" && label === "Show when" && !controls.length) {
        const empty = '<p class="form-help" data-insp-no-rule>This part has no rule to set here.</p>';
        fields = entry.id === "part-older" ? renderControl(olderShowWhen) + empty : empty;
      }
      if (label === "Show when" && hideable.has(entry.id)) fields += PART_HIDDEN;
      return `<section data-insp-tab="${escapeHtml(label)}"${index ? " hidden" : ""}>${fields}</section>`;
    });
    const body = entry.kind === "part" ? markValueBoxes(entry.id, tabs.join(""), specBindings, anchors) : tabs.join("");
    const heading = entry.id === "fn-routing" ? FUNNEL_RULES : entry.name;
    return `<div data-insp-entry="${escapeHtml(entry.id)}" hidden${other ? " data-other-tab" : ""}><div class="builder-group">${section ? "<span aria-hidden=\"true\">▣</span>Section" : escapeHtml(heading)}</div>${renderTabStrip(entry, index === 0)}${body}</div>`;
  }).join("");
  // renderControl also renders nested groups. Fill only its bound slot tags,
  // after rendering, so the widget's own markup never undergoes substitution.
  const widgetServerHtml: (def: InspectorWidgetDef, config?: WidgetBinding["config"]) => string = renderWidgetHtml;
  return panels.replace(/<div data-insp-widget-slot="([^"]+)" data-insp-covers="([^"]+)">/g, (tag, id: string, control: string) => {
    const def = widgets.get(id);
    const binding = bindings[control];
    return def && binding?.kind === "widget" ? tag + widgetServerHtml(def, binding.config) : tag;
  });
}

export function inspectorClientScript(): string {
  return clientScript(undefined);
}

// FULL-FD / FULL-FK: the served Studio page's script. The full-editor widgets come from the chunk file at
// `lazyWidgetsUrl` (loaded by the page just before this script) and run inside this closure (lazyWidgetsLoader);
// inspectorClientScript() keeps every widget inline, as before.
export function inspectorClientScriptLazy(lazyWidgetsUrl: string): string {
  return clientScript(lazyWidgetsUrl);
}

// Z4: the served Studio page runs that script inside this guard. If the inspector cannot start (the widget chunk and
// its synchronous re-read both failed — an older deploy's chunk address answers 404 during a deploy — or anything else
// throws while it starts), the panel area shows one plain message with a Reload button instead of nothing, and the
// rest of the Studio keeps working around an inspector that edits and saves nothing.
export const LOAD_FAILED_TEXT = "The editor could not load. Reload the page.";
export function inspectorClientScriptServed(lazyWidgetsUrl: string): string {
  return `try {${clientScript(lazyWidgetsUrl)}
} catch (lgError) {
  if (typeof console !== 'undefined') console.error('The editor could not load', lgError);
  (function () {
    ${fixedMarkScript}
    var root = document.querySelector('[data-insp-root]');
    if (root) {
      var box = document.createElement('div'), text = document.createElement('p'), reload = document.createElement('button');
      box.className = 'alert alert-error';
      box.setAttribute('role', 'alert');
      box.setAttribute('data-insp-load-failed', '');
      text.textContent = ${jsonForScriptTag(LOAD_FAILED_TEXT)};
      reload.type = 'button';
      reload.className = 'btn btn-sm btn-primary';
      reload.textContent = 'Reload';
      reload.setAttribute('data-insp-reload', '');
      reload.addEventListener('click', function () { window.location.reload(); });
      box.appendChild(text);
      box.appendChild(reload);
      root.textContent = '';
      setFixedMark(root.closest('.studio-cell-inspector'), 'data-no-entry', true);
      setFixedMark(root.closest('[data-builder-studio]'), 'data-live-notice', false);
      root.appendChild(box);
    }
    var none = function () {};
    var api = window.__LG_INSPECTOR__ = { failed: true, canSave: function () { return false; },
      changes: function () { return []; }, collect: function () { return { changed: false }; },
      collectOwners: function () { return []; }, saveOwners: function () { return Promise.resolve({ saved: [], failed: [] }); },
      saving: function () { return Promise.resolve(); } };
    ['widget', 'select', 'populate', 'openView', 'back', 'onInput', 'clearPaths', 'records', 'openPopupRule', 'seedNewPart',
      'on', 'refreshChanges', 'acceptSavedParts', 'action', 'readonly', 'textFields', 'showSources', 'sourceOf', 'overtake'
    ].forEach(function (name) { api[name] = none; });
  }());
}`;
}

function clientScript(lazyWidgetsUrl: string | undefined): string {
  const bindings = mergedBindings();
  const themePathsByEntry = Object.fromEntries(Object.entries(FUNNEL_DEFAULT_TARGETS).map(([entry, targets]) =>
    [entry, targets.map(target => target.from)]));
  const sourceSwitchId = "existing-funnels/when-it-opens/show-where-each-setting-comes-from-theme-template-or-the-par";
  const sourceSwitch = CATALOGUE.find(entry => entry.id === "existing-funnels")?.controls.find(c => c.id === sourceSwitchId);
  const sourceSection = sourceSwitch && renderControl({ ...sourceSwitch, label: "Show setting sources" }, undefined);
  const whatYouSeeControl = CATALOGUE.find(entry => entry.id === "existing-funnels")?.controls
    .find(c => bindings[c.id]?.kind === "readonly" && (bindings[c.id] as { describe?: string }).describe === EXISTING_WHAT_YOU_SEE);
  const whatYouSeeDrawn = whatYouSeeControl?.drawn as { items?: unknown[] } | undefined;
  const whatYouSee = (whatYouSeeDrawn?.items ?? []).map(item => Array.isArray(item) ? item.map(String) : [String(item)]);
  // C-31: a new part starts with its catalogue Animation defaults where they differ from today's absent behaviour.
  const motionSeeds: Record<string, Record<string, unknown>> = Object.create(null);
  for (const [id, binding] of Object.entries(bindings)) {
    if (binding.kind !== "widget" || binding.widget !== TIMELINE_WIDGET) continue;
    const entryId = id.slice(0, id.indexOf("/"));
    const entry = CATALOGUE.find(item => item.id === entryId);
    const controls = entry ? flattenControls(entry.controls).filter(control => binding.covers.includes(control.id)) : [];
    const seed = timelineSeed(controls);
    if (seed) motionSeeds[entryId] = seed;
  }
  // CR-S8-4: written only while a spec binding takes its absent label from the design, on the served page.
  const designBindingsFill = lazyWidgetsUrl && bindingsForDesign(bindings, getFunnelDesign(null)) !== bindings ? `
  // CR-S8-4: this page's design labels (renderInspectorV2's #lg-inspector-design) replace the chunk file's bindings.
  var lgDesign = document.getElementById('lg-inspector-design');
  if (lgDesign && lgDesign.textContent) {
    var lgDesigned = JSON.parse(lgDesign.textContent);
    Object.keys(lgDesigned).forEach(function (id) { data.bindings[id] = lgDesigned[id]; });
  }` : "";
  const drawn: Record<string, unknown> = Object.create(null);
  for (const entry of CATALOGUE) {
    for (const control of flattenControls(entry.controls)) {
      const binding = bindings[control.id];
      if (binding?.kind !== "scalar" || binding.seed !== "drawn") continue;
      const value = control.drawn;
      drawn[control.id] = binding.multi && Array.isArray(value)
        ? (control.options ?? []).filter(option => value.includes(option.label)).map(option => option.label).join(" + ")
        : value;
    }
  }
  return `
(function () {
  var root = document.querySelector('[data-insp-root]');
  var boot = document.getElementById('lg-inspector-bootstrap');
  if (!root || !boot) return;${lazyBootstrapFill(lazyWidgetsUrl)}
  ${tabMarkScript}
  var studioColumn = root.closest('[data-builder-studio] .studio-cell-inspector');
  function setEntryVisible(entry, on) {
    entry.hidden = !on;
    setFixedMark(studioColumn, 'data-no-entry', !on);
  }
  var data = JSON.parse(boot.textContent);${designBindingsFill}
  // FULL-V2 (ruling C-30): the new editor's value picker is "Insert a value". The picker (dynamic/var-picker.ts) is
  // shared with the classic editor, whose bytes stay as they are, so its words change here, just before it opens.
  (function valuePickerTitle() {
    function retitle() {
      var picker = document.getElementById('lg-dyn-var-picker');
      if (!picker) return;
      picker.setAttribute('aria-label', 'Insert a value');
      var title = picker.querySelector('h2');
      if (title && title.textContent !== 'Insert a value') title.textContent = 'Insert a value';
    }
    retitle();
    document.addEventListener('click', function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('[data-dyn-var-target]')) retitle();
    }, true);
  })();
  var themePathsByEntry = ${jsonForScriptTag(themePathsByEntry)};
  var drawnSeeds = ${jsonForScriptTag(drawn)};
  var motionSeeds = ${jsonForScriptTag(motionSeeds)};
  var lookSeeds = ${jsonForScriptTag({ "part-picture-answers": { answer_style: PICTURE_LOOK_NEW_PART } })};
  var resolveEntry = ${embedFn(resolveEntry)};
  var multiChoiceLabels = ${embedFn(multiChoiceLabels)};
  var load = ${embedFn(load)};
  var touch = ${embedFn(touch)};
  var isUnchanged = ${embedFn(isUnchanged)};
  var resolveRowPath = ${embedFn(resolveRowPath)};
  var binderCollect = ${embedFn(collect)};
  var live = root.getAttribute('data-insp-live') === 'true';
  var quote = root.getAttribute('data-insp-quote-id');
  var widgets = Object.create(null);
  var actions = Object.create(null);
  var readOnlyProviders = Object.create(null);
  var partRowDraws = Object.create(null);
  var entries = Object.create(null);
  var activeRecord, activeRow, panel, state, lastCollected;
  var views = [], backButton;
  var primary, primaryOwner = 'part';
  var providers = Object.create(null);
  var popupOwner = 'quote-area:popups';
  var search = window.location && window.location.search;
  var requestedRule = search && typeof URLSearchParams !== 'undefined' && new URLSearchParams(search).get('popup_rule');
  var initialPopupRule = requestedRule && /^[A-Za-z0-9_-]{1,64}$/.test(requestedRule) ? requestedRule : null;
  var popupRuleNotice, popupLookup;
  var sessions = Object.create(null);
  var inputSessions = Object.create(null);
  var saveQueue = Promise.resolve();
  // The selection binder can rebase after collect or a row switch. The save
  // list compares its written paths with the first load of each logical record.
  var opened = new Map();
  var historyWrites = new Map();
  var studioContent;
  var listeners = [];
  var populateListeners = [];
  var labels = Object.create(null);
  Object.keys(data.entries || {}).forEach(function (entryId) {
    data.entries[entryId].controls.forEach(function (control) { labels[control.id] = control.label; });
  });
  var changeList = root.querySelector('[data-insp-changes]');
  var saveLabel = root.querySelector('[data-insp-save-label]');
  var noChanges = root.querySelector('[data-insp-no-changes]');
  var published = '[]';
  var fields = Object.create(null);
  var coveredFields = Object.create(null);
  var populating = false;
  var sourceSwitch, sources = Object.create(null);
  var sourceKey = 'lg-inspector-show-sources';
  var sourcesOn = false;
  try { sourcesOn = window.localStorage.getItem(sourceKey) === '1'; } catch (_) {}
  var sourceLabels = { part: 'This part', section: 'This screen', theme: 'Theme', 'saved-theme': 'Saved theme',
    'funnel-theme': "This funnel's theme", template: 'Template', funnel: 'Funnel', kept: 'Kept (old value)' };

  function sourceOf(id) {
    var source = sources[id];
    return source === 'saved-theme' || source === 'funnel-theme' ? 'theme' : source || null;
  }
  function paintSource(id) {
    var slot = fields[id].querySelector('[data-lg-source]');
    if (!slot) return;
    var label = sourcesOn && sourceLabels[sources[id]];
    slot.textContent = label || '';
    slot.hidden = !label;
  }
  function clearSource(id) {
    if (sources[id]) {
      delete sources[id];
      paintSource(id);
    }
  }
  function showSources(on) {
    sourcesOn = !!on;
    if (sourceSwitch) sourceSwitch.checked = sourcesOn;
    try { window.localStorage.setItem(sourceKey, sourcesOn ? '1' : '0'); } catch (_) {}
    Object.keys(sources).forEach(paintSource);
  }
  // The way to the developer page: in the part's own Advanced, and with no such part in a fold of its own at the end.
  var developerLink;
  function mountDeveloperLink() {
    var editor = document.querySelector('#lg-section-editor[data-section-public-id]');
    if (!editor) return; // the quote editor, or a section never saved
    var section = editor.getAttribute('data-section-public-id');
    developerLink = document.createElement('a');
    developerLink.setAttribute('data-developer-link', '');
    developerLink.setAttribute('href', '/admin/leadgen/developer?section=' + encodeURIComponent(section));
    developerLink.textContent = 'Developer tools ›';
    var fold = document.createElement('details');
    fold.setAttribute('data-insp-developer', '');
    fold.appendChild(document.createElement('summary')).textContent = 'Advanced';
    fold.appendChild(developerLink);
    root.appendChild(fold);
  }
  // Screen hosts without a Usage & locks tab put the preference in the
  // active card. Keep the same switch and storage listener across tab changes.
  function placeSourceSwitch() {
    var advanced = developerLink && panel && !panel.querySelector('[data-developer-link]') && panel.querySelector('[data-insp-control*="/advanced/"]');
    if (advanced) {
      advanced.parentNode.appendChild(developerLink.cloneNode(true));
      setFixedMark(panel, 'data-entry-developer', true);
    }
    var section = root.querySelector('[data-insp-sources]');
    if (!section || !panel) return;
    var destination = root.querySelector('[data-insp-entry="fn-board"]:not([hidden]) [data-insp-tab="Settings"]:not([hidden])')
      || (root.closest('[data-insp-native]') ? panel : root);
    if (section.parentNode !== destination) destination.appendChild(section);
  }
  function mountSourceSwitch() {
    var row = root.querySelector('[data-insp-control="${sourceSwitchId}"]');
    // A developer tool (WI-03): only the developer page has the switch.
    if (!document.documentElement.hasAttribute('data-developer')) {
      if (row) row.parentNode.removeChild(row);
      mountDeveloperLink();
      return;
    }
    // The section Studio requests part panels only. Put the same catalogue
    // control beside its shared save summary when its own tab is absent.
    if (!row && changeList && labels['${sourceSwitchId}']) {
      var section = document.createElement('section');
      section.setAttribute('data-insp-sources', '');
      section.innerHTML = ${jsonForScriptTag(sourceSection ?? "")};
      root.appendChild(section);
      root.appendChild(changeList.closest('section'));
      row = section.querySelector('[data-insp-control]');
    }
    if (!row) return;
    var pending = row.querySelector('[data-insp-pending-note]');
    if (pending) row.removeChild(pending);
    row.removeAttribute('data-insp-pending');
    row.removeAttribute('aria-disabled');
    sourceSwitch = row.querySelector('[data-insp-input]');
    sourceSwitch.removeAttribute('disabled');
    sourceSwitch.checked = sourcesOn;
    sourceSwitch.addEventListener('change', function () { showSources(sourceSwitch.checked); });
  }

  function each(el, selector, fn) {
    Array.prototype.forEach.call(el.querySelectorAll(selector), fn);
  }
  function cloneRecord(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function own(record, key) {
    return record != null && Object.prototype.hasOwnProperty.call(record, key);
  }
  function fieldKeys(path) {
    var keys = path.split('.');
    return keys[0] === 'looks' ? [keys[0], keys[1], keys.slice(2).join('.')] : keys;
  }
  function readPath(record, path) {
    path = resolveRowPath(record, path, activeRow);
    if (path === undefined) return undefined;
    return fieldKeys(path).reduce(function (parent, key) {
      return own(parent, key) ? parent[key] : undefined;
    }, record);
  }
  function put(record, key, value, original) {
    var restoring = !own(record, key) && own(original, key) && !Array.isArray(record);
    Object.defineProperty(record, key, { value: value, writable: true, configurable: true, enumerable: true });
    if (!restoring) return;
    // Reinsert a cleared key at its loaded position, including after a panel
    // switch. Keep each sibling's value, identity and position relative to its peers.
    var keys = Object.keys(original);
    var position = keys.indexOf(key);
    var following = false;
    Object.keys(record).forEach(function (sibling) {
      if (sibling === key) return;
      var at = keys.indexOf(sibling);
      if (at > position || at === -1) following = true;
      if (following) {
        var descriptor = Object.getOwnPropertyDescriptor(record, sibling);
        delete record[sibling];
        Object.defineProperty(record, sibling, descriptor);
      }
    });
  }
  function writePath(record, path, value, original, initialPath) {
    path = resolveRowPath(record, path, activeRow);
    if (path === undefined) return;
    var keys = fieldKeys(path);
    var initial = initialPath ? fieldKeys(initialPath) : keys;
    for (var i = 0; i < keys.length - 1; i++) {
      var key = keys[i];
      if (!own(record, key) || !record[key] || typeof record[key] !== 'object') {
        if (value === undefined) return;
        put(record, key, {}, original);
      }
      original = own(original, initial[i]) ? original[initial[i]] : undefined;
      record = record[key];
    }
    var last = keys[keys.length - 1];
    if (value === undefined) delete record[last];
    else put(record, last, cloneRecord(value), original);
  }
  function replaceFields(record, source) {
    Object.keys(record).forEach(function (key) { delete record[key]; });
    Object.keys(source).forEach(function (key) { put(record, key, source[key]); });
  }
  function widget(id, impl) {
    widgets[id] = impl;
  }
  function widgetContext(id) {
    var ctx = { owner: data.bindings[id].owner || 'part', quoteId: quote === null ? null : Number(quote), live: live,
      controlId: id, config: data.bindings[id].config };
    // A standalone widget (e.g. the lock) reads the field path its binding names.
    var fieldPath = data.bindings[id].path || (data.bindings[id].config && data.bindings[id].config.path);
    if (typeof fieldPath === 'string' && fieldPath) ctx.path = fieldPath;
    // DOM references belong to this panel only. Keep them out of serialized widget metadata.
    Object.defineProperty(ctx, 'covered', { value: coveredFields[id] || Object.create(null) });
    var session = inputSessions[id];
    var binding = session && session.bindings[id];
    var row = binding ? binding.row : activeRow;
    if (row !== undefined) ctx.row = row;
    return ctx;
  }
  function populateWidget(id, field, binding, record) {
    var slot = field.querySelector('[data-insp-widget-slot]');
    var impl = widgets[binding.widget];
    if (slot && !impl && lazyWidgetIds.indexOf(binding.widget) !== -1) loadLazyWidgets();
    if (!slot || !impl) return;
    var ctx = widgetContext(id);
    if (slot.inspectorMounted !== impl) {
      if (impl.mount) impl.mount(slot, ctx);
      slot.inspectorMounted = impl;
    }
    if (impl.populate) impl.populate(record, slot, ctx);
  }
  function acceptsType(binding, type) {
    return !binding.forTypes || binding.forTypes.indexOf(type) !== -1;
  }
  function buttonLabels(buttons) {
    return Array.prototype.map.call(buttons, function (button) { return button.getAttribute('data-insp-option'); });
  }
  function press(field, value, multi) {
    var buttons = field.querySelectorAll('[data-insp-option]');
    var labels = multi ? multiChoiceLabels(value, buttonLabels(buttons)) : [value];
    Array.prototype.forEach.call(buttons, function (button) {
      button.setAttribute('aria-pressed', String(labels.indexOf(button.getAttribute('data-insp-option')) !== -1));
    });
  }
  function restorePlainField(field) {
    if (field.inspectorPlainHtml !== undefined) {
      field.innerHTML = field.inspectorPlainHtml;
      delete field.inspectorPlainHtml;
    }
  }
  function showCustom(id, field, record, value) {
    var impl = widgets['custom-kept'];
    if (impl && impl.populate) impl.populate(record, field, { controlId: id, value: value });
  }
  function scalarLockPaths(session, binding) {
    var base = resolveRowPath(session.owner.record, binding.path, activeRow);
    if (base === undefined) return [];
    var alternatives = (binding.valueMap || []).filter(function (item) {
      return item.path !== undefined && item.path !== binding.path;
    });
    if (!alternatives.length) return [base];
    var keys = binding.lock.fields;
    var paths = [];
    function add(template, path) {
      if (path === undefined || paths.indexOf(path) !== -1) return;
      if (keys.indexOf(template) !== -1 || keys.indexOf(path) !== -1 || keys.indexOf(path.slice(path.lastIndexOf('.') + 1)) !== -1) {
        paths.push(path);
      }
    }
    add(binding.path, base);
    alternatives.forEach(function (item) { add(item.path, resolveRowPath(session.owner.record, item.path, activeRow)); });
    return paths;
  }
  function scalarValue(binding, record, path) {
    var stored = readPath(record, path);
    // FULL-U1 (sweep SB-3): a number column stored as null (a row's "none", e.g. the split's Fill from offer) shows
    // its absent choice, as an absent key does, so picking that choice is no change.
    var value = stored === undefined || (stored === null && binding.number && binding.absentOption !== undefined && !binding.valueMap)
      ? binding.absentOption : stored;
    var custom = false;
    if (binding.valueMap && !binding.presence && !(binding.colour === 'theme-role' && ownHex(stored))) {
      var base = stored;
      var match = binding.valueMap.find(function (item) {
        // A clear-only entry (C6 path, nothing stored) names a path its pick removes; it never reads as a value.
        if (item.stored === undefined) return false;
        var candidate = item.path === undefined ? base : readPath(record, item.path);
        if (candidate === undefined) return false;
        if (stored === undefined) stored = candidate;
        return JSON.stringify(item.stored) === JSON.stringify(candidate);
      });
      if (match) {
        stored = match.stored;
        value = match.option;
      } else if (stored === null && binding.owner === 'frame') {
        value = 'Follow the template';
      } else if (stored !== undefined) {
        value = undefined;
        custom = true;
      }
    } else if (typeof stored === 'number' && binding.number && binding.number.scale) {
      value = stored / binding.number.scale;
    }
    var older = binding.olderColour && readPath(record, binding.olderColour);
    if (older && String(older).charAt(0) !== '#') { stored = value = older; custom = false; }
    if (stored === undefined && binding.older) binding.older.forEach(function (item) {
      if (stored === undefined && readPath(record, item.path) === item.stored) { stored = item.stored; value = item.option; }
    });
    if (stored === undefined && binding.absentFrom) {
      var drawnValue = readPath(record, binding.absentFrom.path);
      if (drawnValue === undefined) drawnValue = binding.absentFrom.missing;
      var drawnItem = (binding.valueMap || []).find(function (item) { return item.stored === drawnValue; });
      value = drawnItem && drawnItem.option;
    }
    // WC-3: a superseded sibling (an off-theme hex) reads as Custom (kept) until the author picks.
    // INT-M18 union: only WC-3's array form names superseded siblings (WC-4's per-option record is a write rule).
    if (stored === undefined && !binding.number && Array.isArray(binding.clears)) binding.clears.forEach(function (clear) {
      var kept = readPath(record, clear);
      if (kept !== undefined && !custom) { stored = kept; value = undefined; custom = true; }
    });
    return { stored: stored, value: value, custom: custom };
  }
  function listedOption(select, value) {
    return Array.prototype.some.call(select.querySelectorAll('option'), function (option) {
      return !option.hasAttribute('data-insp-record-option') && option.value === value;
    });
  }
  // W28: the part holds a look value that none of this control's options means (the read-back lists the control in
  // unmatched_presets). Then no option is marked, and picking the default takes the stored value out of the look.
  function unmatchedPreset(record, id) {
    return !!record && Array.isArray(record.unmatched_presets) && record.unmatched_presets.indexOf(id) !== -1;
  }
  function dropUnmatchedLook(record, id, keep) {
    if (!unmatchedPreset(record, id)) return;
    var kept = false;
    var roles = data.presetLooks[id + '@' + ((record.props || {}).role || 'heading')] || data.presetLooks[id] || {};
    Object.keys(roles).forEach(function (role) {
      if (!own(record, 'look') || !own(record.look, role)) return;
      roles[role].forEach(function (key) {
        if (keep?.role === role && keep.keys.includes(key) && own(record.look[role], key)) kept = true;
        else delete record.look[role][key];
      });
      if (!Object.keys(record.look[role]).length) delete record.look[role];
      if (!Object.keys(record.look).length) delete record.look;
    });
    if (kept) return;
    record.unmatched_presets = record.unmatched_presets.filter(function (other) { return other !== id; });
    if (!record.unmatched_presets.length) delete record.unmatched_presets;
  }
  function scalarSource(id, binding, reading, input) {
    var owner = binding.owner || 'part';
    if (owner === 'offer' || owner === 'site') return null;
    var stored = reading.stored;
    if (reading.unmatched) return owner;
    // Fixed selects can acquire their "Custom (kept)" option later, when the
    // Studio display script decorates the selected part.
    if (reading.custom || (stored != null && input && input.hasAttribute('data-insp-fixed-options') &&
        !listedOption(input, typeof stored === 'string' ? stored : JSON.stringify(stored)))) return 'kept';
    if (owner === 'theme') return stored === undefined ? 'theme' : 'saved-theme';
    if (owner === 'funnel-theme') return stored === undefined ? 'theme' : owner;
    if (owner === 'frame') return 'template';
    if (owner.indexOf('quote-area:') === 0) return 'funnel';
    if (stored !== undefined) return owner;
    // A catalogue-default row (X1 rule, pruneEmpty) shows its default pressed but still inherits it: its source is
    // the one the row had before the rule gave it an absent option (fbc-1-17).
    var absentOption = binding.pruneEmpty ? undefined : binding.absentOption;
    switch (absentOption) {
      case 'Section gap': case 'With the section timing': return 'section';
      case 'Template': case 'The page frame': return 'template';
      case 'Funnel default': case 'Funnel setting': return 'funnel';
      case 'Theme': case 'Role colour (theme)': return 'theme';
    }
    var themePaths = themePathsByEntry[id.split('/')[0]] || [];
    if (owner === 'section' || themePaths.indexOf(binding.path) !== -1 ||
        (input && input.hasAttribute('data-insp-inherited-colour')) ||
        (absentOption || '').indexOf('Theme:') === 0) return 'theme';
    // These unset visual overrides inherit the design. An optional part value such as helper copy has no provider.
    if (absentOption !== undefined && absentOption !== 'Auto') return null;
    return binding.path.indexOf('design_overrides.') === 0 || binding.path.indexOf('props.choice_text.') === 0 ||
      binding.path === 'layout.width' || binding.path === 'layout.align' ? 'theme' : null;
  }
  function updateScalarSource(id, binding, reading, input) {
    var source = scalarSource(id, binding, reading, input);
    if (source) {
      sources[id] = source;
      paintSource(id);
    } else clearSource(id);
  }
  ${ownColoursScript}
  function populateScalar(id, field, binding, record, path, session) {
    restorePlainField(field);
    if (path === 'dyn.toast.style' || path === 'dyn.toast.corner') {
      var previous = field.querySelector('[data-toast-source]');
      if (previous) previous.remove();
      var local = activeRecord && readPath(activeRecord, path === 'dyn.toast.style' ? 'props.dyn.answer_toast.look' : 'props.dyn.answer_toast.corners');
      var option = (binding.valueMap || []).find(function (item) { return item.stored === local; });
      if (local && option) {
        var source = document.createElement('small');
        source.className = 'form-help';
        source.setAttribute('data-toast-source', '');
        source.textContent = 'This question uses ' + option.option + '.';
        field.appendChild(source);
      }
    }
    var reading = scalarValue(binding, record, path);
    var stored = reading.stored, value = reading.value, custom = reading.custom;
    if (binding.key === 'K5b-44' && stored === undefined) value = 'Dimmed';
    if (id === 'part-defaults/buttons/height' && stored === undefined) {
      var size = readPath(record, 'controls.button_size');
      value = size === 's' ? 'Small' : size === 'l' ? 'Large' : 'Medium';
    }
    if ((stored === undefined && unmatchedPreset(record, id)) || (binding.overruledBy || []).some(function (field) { return readPath(record, field) != null; })) {
      value = undefined;
      reading.unmatched = true;
    }
    // After a press and another part in between: the number tells which name is on.
    var pair = (data.pairs || []).find(function (one) { return one.name === id; });
    var number = pair && pairStored(pair, record) ? readPath(record, data.bindings[pair.exact].path) : undefined;
    if (number !== undefined) value = pairName(pair, number);
    var lockPath = live && binding.lock && scalarLockPaths(session, binding).find(function (key) {
      return !session.state.touched.has('unlock:' + key);
    });
    if (custom || lockPath) field.inspectorPlainHtml = field.innerHTML;
    var input = field.querySelector('[data-insp-input]');
    if (input && path !== binding.path) {
      if (input.hasAttribute('data-insp-unmapped-path')) input.setAttribute('data-insp-unmapped-path', path);
      if (input.hasAttribute('data-insp-default-on-path')) input.setAttribute('data-insp-default-on-path', path);
    }
    var type = field.getAttribute('data-insp-type');
    // The Studio display script reads one path on the selected part. Other
    // records and toggles with alternate storage paths use the binder's value.
    var mappedDefault = input && input.hasAttribute('data-insp-default-on-path') &&
      binding.valueMap.some(function (item) { return item.path !== undefined; });
    if (input && (session !== primary || session.owner.name !== 'part' || field.inspectorOwnDisplay || mappedDefault || binding.olderColour)) {
      if (input.hasAttribute('data-insp-default-on-path')) {
        field.inspectorDefaultOn = true;
        input.removeAttribute('data-insp-default-on-path');
      }
      if (input.tagName === 'SELECT' && !binding.valueMap) {
        field.inspectorOwnDisplay = true;
        input.removeAttribute('data-insp-unmapped-path');
        var previous = input.querySelector('[data-insp-record-option]');
        if (previous) input.removeChild(previous);
        if (stored != null) {
          value = typeof stored === 'string' ? stored : JSON.stringify(stored);
          if (path === 'dyn.visuals.track' && /^#[0-9a-f]{6}$/i.test(value)) {
            setColour(input, value);
          } else if (!listedOption(input, value)) {
            var option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            option.setAttribute('data-insp-record-option', '');
            if (input.hasAttribute('data-insp-fixed-options')) {
              option.textContent = 'Custom (kept)';
              option.setAttribute('data-insp-custom-kept', '');
              option.setAttribute('title', value);
              option.setAttribute('disabled', '');
            }
            input.appendChild(option);
          }
        }
      }
    }
    // Returning to Visits after turning Remember off must not clear the
    // still-mounted box. A newly enabled group starts with the binding default.
    if (id === daysId && input && !record.remember) {
      value = input.value || data.bindings[rememberId].presence.on.days;
    }
    if (type === 'chips' || type === 'pics') press(field, value, binding.multi);
    else if (input && type === 'toggle') {
      input.checked = binding.presence ? stored !== undefined
        : stored === true || (stored === undefined && field.inspectorDefaultOn === true);
    } else if (input && type === 'color' && ownHex(value)) setColour(input, value);
    else if (input) input.value = value == null ? '' : String(value);
    // Email, phone and name answers are always hashed in reports, including
    // older records with pii:false. Do not offer a switch the visitor service
    // cannot honour. Free text and address locality fields remain optional.
    if (input && path === 'props.pii' && ['EmailInputQuestion', 'PhoneInputQuestion', 'NameFieldsGroup'].includes(record.type)) {
      input.checked = true;
      input.disabled = true;
      input.title = 'Always hashed in reports';
      if (!field.querySelector('[data-always-hashed]')) {
        var note = document.createElement('small');
        note.setAttribute('data-always-hashed', '');
        note.textContent = input.title;
        field.appendChild(note);
      }
    }
    if (custom) showCustom(id, field, record, stored);
    if (lockPath) {
      each(field, '[data-insp-input], [data-insp-option]', function (el) { el.setAttribute('disabled', ''); });
      if (widgets.lock && widgets.lock.populate) {
        widgets.lock.populate(record, field, { controlId: id, path: lockPath, fields: binding.lock.fields });
      }
    }
    updateScalarSource(id, binding, reading, input);
  }
  function matchingSwap(binding, record) {
    var looks = binding.options.some(function (item) { return item.look !== undefined; });
    var dyn = record.props && record.props.dyn;
    var look = dyn && dyn.choice_look ? dyn.choice_look.look : undefined;
    // R5-REV-B: a per-row option ("2 per row") names a stored column count; it wins over the plain option.
    var columns = record.design_overrides ? record.design_overrides.columns : undefined;
    function fits(item) {
      return item.type === record.type && (item.format === undefined || (record.props && record.props.format === item.format)) &&
        (!looks || item.look === look);
    }
    return binding.options.find(function (item) { return item.columns !== undefined && item.columns === columns && fits(item); }) ||
      binding.options.find(function (item) { return item.columns === undefined && fits(item); });
  }
  function populateSwap(id, field, binding, record) {
    restorePlainField(field);
    var match = matchingSwap(binding, record);
    var select = field.querySelector('select[data-insp-input]');
    if (select) select.value = match ? match.option : '';
    else press(field, match && match.option);
    if (!match) {
      field.inspectorPlainHtml = field.innerHTML;
      var format = record.props && record.props.format;
      showCustom(id, field, record, format === undefined ? record.type : format);
    }
  }
  function pickSwap(id, label) {
    if (populating) return;
    if (lastCollected && typeof selectedNode === 'function') acceptCollected(selectedNode());
    var session = sessions.part;
    if (!session) return;
    var binding = data.bindings[id];
    var target = binding.options.find(function (item) { return item.option === label; });
    var current = shownRecord(session);
    var studio = window.__LG_INSPECTOR__.studio;
    // The Studio hook applies setAcceptFormat and reselects the part. Calling it
    // again for the current choice would clear the part's validation limits.
    if (target && target !== matchingSwap(binding, current) && studio && typeof studio.swapType === 'function' &&
        studio.swapType(session.owner.record, target) !== false) return;
    populateSwap(id, fields[id], binding, current);
  }
  function inputValue(type, value, binding) {
    if (value === undefined) return undefined;
    if (type === 'toggle' && binding && binding.valueMap && !binding.presence) {
      var match = binding.valueMap.find(function (item) { return item.stored === value; });
      return match ? match.option : binding.absentOption;
    }
    // An emptied number box removes the saved number (binder.ts), whatever the field shows when it holds none.
    if (type === 'num' && value === '' && binding && binding.number && !binding.valueMap) return '';
    if (type === 'num') return value === '' || !isFinite(Number(value)) ? undefined : Number(value);
    return value;
  }
  function unfinished(input) {
    return !!input && !!input.validity && input.validity.badInput;
  }
  function readControl(id) {
    var field = fields[id];
    if (!field) return undefined;
    var type = field.getAttribute('data-insp-type');
    if (type === 'chips' || type === 'pics') {
      var pressed = buttonLabels(field.querySelectorAll('[data-insp-option][aria-pressed="true"]'));
      return data.bindings[id] && data.bindings[id].multi ? pressed.join(' + ') : pressed[0];
    }
    var input = field.querySelector('[data-insp-input]');
    if (id === '${screenControlIds.name}' && input) return input.value.trim();
    // "-" or "1e" is no number yet: it changes nothing. Its value reads like an emptied box.
    if (type === 'num' && unfinished(input)) return undefined;
    return input && inputValue(type, type === 'toggle' ? input.checked : input.value, data.bindings[id]);
  }
  // Reassurance and Secure badge draw their role's badge by default. Only those roles need
  // a third Background choice and a stored None. Keep the displayed default in sync on role changes.
  function syncTextBackground() {
    var prefix = inputSessions['part-trust/style/background'] ? 'part-trust/' : 'part-text/';
    var id = prefix + 'style/background', session = inputSessions[id];
    if (!session) return;
    var field = fields[id], binding = session.bindings[id];
    var role = readControl(prefix + 'content/role');
    var badge = role === 'Reassurance' || role === 'Secure badge';
    var absent = badge ? 'Role' : 'None';
    var picked = readControl(id);
    var option = field.querySelector('[data-insp-option="Role"]') || field.inspectorBadgeOption;
    if (!option) return;
    if (!badge && option.parentNode) {
      field.inspectorBadgeOption = option;
      option.parentNode.removeChild(option);
    } else if (badge && !option.parentNode) field.querySelector('.lg-insp-chips').appendChild(option);
    if (binding.absentOption !== absent) session.bindings[id] = Object.assign({}, binding, { absentOption: absent });
    if (!field.querySelector('[data-insp-custom-kept]') && !(picked === undefined && unmatchedPreset(session.owner.record, id))) {
      press(field, picked === undefined || picked === binding.absentOption ? absent : picked);
    }
  }
  // Alone, a part with no stored alignment stands as the default says. In a row it fills its cell, which is none of the choices.
  function showAlignmentInRow(inRow) {
    Object.keys(inputSessions).forEach(function (id) {
      var session = inputSessions[id], binding = session.bindings[id], alone = data.bindings[id];
      if (!alone || alone.path !== 'layout.align' || !alone.pruneEmpty) return;
      var absent = inRow ? 'Stretch' : alone.absentOption;
      var field = fields[id];
      var stretch = field.querySelector('[data-insp-stretch]');
      if (inRow && !stretch) {
        var first = field.querySelector('[data-insp-option]');
        if (first) {
          stretch = first.cloneNode(false);
          stretch.setAttribute('data-insp-option', 'Stretch');
          stretch.setAttribute('data-insp-stretch', '');
          stretch.textContent = 'Stretch';
          first.parentNode.appendChild(stretch);
        }
      } else if (!inRow && stretch) stretch.remove();
      if (!binding || binding.absentOption === absent) return;
      var reading = scalarValue(binding, shownRecord(session), binding.path);
      session.bindings[id] = Object.assign({}, binding, { absentOption: absent });
      session.draft = null;
      if (reading.stored === undefined && !fields[id].querySelector('[data-insp-custom-kept]') && !unmatchedPreset(session.owner.record, id)) press(fields[id], absent);
    });
  }
  // One of a chart's three bar times brings the others' defaults into play: the bars grow one after another, 0.8 s each and 0.15 s
  // apart (r6-p10/client/bars.ts barTiming). With none of them stored the page uses none. Shown, not stored.
  function syncBarTiming() {
    var prefix = 'part-bars-chart/animation/', session = inputSessions[prefix + 'bars-grow'];
    if (!session) return;
    var chart = readPath(shownRecord(session), session.bindings[prefix + 'bars-grow'].path.replace(/\\.bar_grow$/, '')) || {};
    var used = chart.bar_grow !== undefined || chart.bar_seconds !== undefined || chart.bar_gap !== undefined;
    function show(name, key, applies, draw) {
      var id = prefix + name;
      if (fields[id] && !session.state.touched.has(id) && chart[key] === undefined) draw(fields[id], applies);
    }
    show('bars-grow', 'bar_grow', used, function (field, on) { press(field, on ? 'One after another' : undefined); });
    function number(field, on) {
      var input = field.querySelector('[data-insp-input]');
      if (input) input.value = on ? data.bindings[field.getAttribute('data-insp-control')].absentOption : '';
    }
    show('each-bar-takes', 'bar_seconds', used, number);
    show('gap-between-bars', 'bar_gap', used && chart.bar_grow !== 'together', number);
  }
  var rememberId = 'fn-visits/progress/remember-progress';
  var daysId = 'fn-visits/progress/keep-progress-for';
  function updateVisibility() {
    // Also runs after a delayed owner read, once availability has been restored.
    if (fields[daysId] && !fields[daysId].flowInput) {
      var days = fields[daysId].querySelector('[data-insp-input]');
      if (days) days.disabled = !inputSessions[daysId] || !readControl(rememberId);
    }
    syncTextBackground();
    syncBarTiming();
    Object.keys(inputSessions).forEach(function (id) {
      var binding = inputSessions[id].bindings[id];
      var condition = binding && binding.showIf;
      if (condition) fields[id].hidden = condition.equals.indexOf(readControl(condition.control)) === -1;
    });
  }
  function ownedPath(session, path) {
    if (path.indexOf('$row') === -1) return path;
    if (session !== primary) return resolveRowPath(session.owner.record, path, activeRow);
    var owners = [];
    var bound = resolveRowPath(session.owner.record, path, function (list) {
      owners.push({ list: list, item: list[activeRow] });
      return activeRow;
    });
    if (bound !== undefined && owners.length) session.rowPaths[bound] = { template: path, owners: owners, row: activeRow };
    return bound;
  }
  // Replay pending fields against the same list item if the canvas moved it.
  function pathForRecord(record, path, bound) {
    if (!bound) return path;
    var depth = 0;
    return resolveRowPath(record, bound.template, function (list) {
      var owner = bound.owners[depth++];
      if (list[bound.row] === owner.item) return bound.row;
      var index = list.indexOf(owner.item);
      if (index !== -1) return index;
      if (list === record.rules && owner.item && owner.item.id) {
        return list.findIndex(function (rule) { return rule && rule.id === owner.item.id && rule.popup === owner.item.popup; });
      }
      if (list === owner.list) return -1;
      // Studio can rebuild the choice objects. Use its saved index/value rule
      // (ui-section-studio.ts:5038–5056) only when the list has been rebuilt.
      if (list === record.choices && typeof choiceIndexOf === 'function' && owner.item &&
          !list.some(function (item) { return owner.list.indexOf(item) !== -1; })) {
        return choiceIndexOf(record, { index: bound.row, value: owner.item.value });
      }
      return -1;
    });
  }
  function currentPath(session, path) {
    return pathForRecord(session.owner.record, path, session.rowPaths[path]);
  }
  function bindField(id, session) {
    var binding = data.bindings[id];
    if (binding.kind === 'widget') {
      if (binding.forTypes && session.owner.name === 'part' && !acceptsType(binding, session.owner.record.type)) return;
      var owns = binding.owns.filter(function (path) { return ownedPath(session, path) !== undefined; });
      // The callback key identifies the slot even when two slots use one widget.
      if (owns.length || !binding.owns.length) {
        session.bindings[id] = { kind: 'widget', widget: id, covers: [id].concat(binding.covers), owns: owns, row: activeRow };
        session.bindings[id].covers.forEach(function (control) { inputSessions[control] = session; });
      }
    } else if (binding.kind === 'scalar') {
      var type = session.owner.name === 'part' ? session.owner.record.type : activeRecord.type;
      var typed = binding.typePaths && own(binding.typePaths, type);
      if (!typed && !acceptsType(binding, type)) return;
      if (typed) binding = Object.assign({}, binding, { path: binding.typePaths[type], forTypes: [type] });
      var path = ownedPath(session, binding.path);
      if (path !== undefined) {
        var usesRow = path !== binding.path;
        if (binding.valueMap) binding.valueMap.forEach(function (item) {
          if (item.path !== undefined && ownedPath(session, item.path) !== item.path) usesRow = true;
        });
        session.bindings[id] = usesRow ? Object.assign({}, binding, { row: activeRow }) : binding;
        inputSessions[id] = session;
      }
      return path;
    }
  }
  function recordOwner(binding) {
    if (!binding) return;
    if (binding.kind === 'swap') return 'part';
    if (binding.kind === 'readonly' && !binding.path) return binding.owner || primaryOwner;
    if (binding.kind === 'scalar' || binding.kind === 'widget' || binding.kind === 'readonly') return binding.owner || 'part';
  }
  function startSession(owner) {
    var binder = load(owner.record, { live: live });
    if (!owner.snapshot) owner.snapshot = binder.snapshot;
    return { owner: owner, state: binder, bindings: Object.create(null), rowPaths: Object.create(null),
      selectionWrites: owner.paths, paired: Object.create(null), draft: null };
  }
  function availability(field, reason) {
    if (!reason && !field.hasAttribute('data-insp-unavailable')) return;
    var note = field.querySelector('[data-insp-unavailable-reason]');
    var slot = field.querySelector('[data-insp-widget-slot]');
    if (reason) {
      field.setAttribute('data-insp-unavailable', reason);
      field.setAttribute('aria-disabled', 'true');
      if (slot && !slot.hasAttribute('inert')) {
        slot.setAttribute('inert', '');
        slot.inspectorOwnerInert = true;
      }
      each(field, 'input, select, textarea, button', function (el) {
        if (el.disabled || el.hasAttribute('disabled')) return;
        el.setAttribute('data-insp-owner-disabled', '');
        el.setAttribute('disabled', '');
      });
      if (!note) {
        note = document.createElement('span');
        note.className = 'form-help';
        note.setAttribute('data-insp-unavailable-reason', '');
        field.appendChild(note);
      }
      note.textContent = reason;
    } else if (note) {
      field.removeAttribute('data-insp-unavailable');
      field.removeAttribute('aria-disabled');
      if (slot && slot.inspectorOwnerInert) {
        slot.removeAttribute('inert');
        delete slot.inspectorOwnerInert;
      }
      field.removeChild(note);
      each(field, '[data-insp-owner-disabled]', function (el) {
        el.removeAttribute('disabled');
        el.removeAttribute('data-insp-owner-disabled');
      });
    }
  }
  function controlContext(id, owner) {
    return { controlId: id, owner: owner, row: activeRow, studio: window.__LG_INSPECTOR__.studio };
  }
  function populateReadOnly(id, field, binding, record) {
    var provider = readOnlyProviders[binding.describe];
    var value, rows;
    if (record) {
      if (binding.path) value = readPath(record, binding.path);
      else if (provider) {
        value = provider(record, controlContext(id, recordOwner(binding)));
        if (value && Array.isArray(value.rows)) rows = value.rows;
      } else if (binding.source === 'computed' && binding.describe === 'question_id') value = record.question_id;
    }
    var text = rows || value === undefined ? '' : Array.isArray(value) ? String(value.length)
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
    var type = field.getAttribute('data-insp-type');
    var body = type === 'table' ? field.querySelector('tbody') : type === 'list' && field.querySelector('ul');
    if (body) {
      body.textContent = '';
      (rows || (text ? [[text]] : [])).forEach(function (cells) {
        var row = document.createElement(body.tagName === 'UL' ? 'li' : 'tr');
        if (body.tagName === 'UL') row.textContent = cells.join(' · ');
        else cells.forEach(function (cell) {
          var td = document.createElement('td');
          td.textContent = cell;
          row.appendChild(td);
        });
        body.appendChild(row);
      });
      return;
    }
    var input = field.querySelector('[data-insp-input]');
    if (input) {
      if (input.hasAttribute('data-insp-record-id')) input.inspectorUsesStudioId = !!record && !provider && primaryOwner === 'part';
      if (input.tagName === 'SELECT') {
        input.textContent = '';
        if (text) {
          var option = document.createElement('option');
          option.textContent = text;
          input.appendChild(option);
        }
      }
      if (type === 'toggle') input.checked = value === true;
      else input.value = text;
    }
    if (type === 'chips' || type === 'pics') press(field, text);
    var output = field.querySelector('[data-insp-readonly-value]');
    if (output) {
      var displayed = (type === 'num' && input.value === text) || field.querySelector('[data-insp-option][aria-pressed="true"]');
      output.textContent = displayed ? '' : text;
    }
  }
  function readonly(describe, fn) {
    readOnlyProviders[describe] = fn;
    Object.keys(fields).forEach(function (id) {
      var binding = data.bindings[id];
      if (!binding || binding.kind !== 'readonly' || binding.path || binding.describe !== describe) return;
      var session = sessions[recordOwner(binding)];
      if (session) populateReadOnly(id, fields[id], binding, shownRecord(session));
    });
  }
  ${buttonTimingFieldsScript}
  ${screensEditorFieldsScript}
  // Rows a widget draws from the picked part itself, unsaved picks too. They never wait for another owner's record.
  function partRows(describe, draw) {
    partRowDraws[describe] = draw;
    showPartRows();
  }
  function showPartRows() {
    Object.keys(fields).forEach(drawPartRows);
  }
  function drawPartRows(id) {
    var binding = data.bindings[id];
    var draw = primary && binding && binding.kind === 'readonly' && partRowDraws[binding.describe];
    if (!draw) return false;
    var record;
    // Another row still being filled in can't be read yet: what is drawn stays until it can.
    try { record = draftRecord(primary); } catch (error) {
      if (error && error.name === 'InspectorSaveError') return true;
      throw error;
    }
    draw(fields[id], record);
    return true;
  }
  // Beside a setting that this part itself stores: the dot and Reset, as beside the look's settings.

  // What stands only with another setting goes with it: a gap without One by one is refused at save.
  // The text colour of a card needs its Solid strength in the same way.
  var standsWith = { 'props.dyn.limit.reveal': ['props.dyn.limit.gap_s'],
    'props.dyn.card_colour.strength': ['props.dyn.card_colour.text'] };
  // Rows that the Card colour widget draws, each with its own value.
  var cardColourRows = { strength: 'props.dyn.card_colour.strength', 'text-colour-on-the-card': 'props.dyn.card_colour.text' };
  function coveringId(id) { return fields[id] && fields[id].getAttribute('data-insp-covered-by') || id; }
  function samePlace(one, other) {
    return one === other || one.indexOf(other + '.') === 0 || other.indexOf(one + '.') === 0;
  }
  function markedPaths(id, session) {
    var place = id.split('/');
    var covering = coveringId(id);
    var binding = session && session === primary && primaryOwner === 'part' && session.bindings[covering];
    if (binding && covering !== id) {
      return covering === place[0] + '/style/card-colour' && cardColourRows[place[2]] ? [cardColourRows[place[2]]] : [];
    }
    if (!binding || !place[0].startsWith('part-') || !panel.closest('[data-builder-studio]') || ['style', 'animation'].indexOf(place[1]) === -1 ||
        (binding.owner || 'part') !== 'part') return [];
    // These share the limit group with other rows; only the reveal is theirs.
    if (['tiles-appear', 'columns-appear', 'parts-inside-appear'].indexOf(place[2]) !== -1) return ['props.dyn.limit.reveal'];
    // The row above owns the reveal inside the same group, so the gap would pass for a shared one.
    if (place[2] === 'gap-between-them') return ['props.dyn.limit.gap_s'];
    // Its strength and its text colour stand in the same group and go with it.
    if (place[2] === 'card-colour') return ['props.dyn.card_colour'];
    // The exact gap of a Group rules over the named one: one setting, so one Reset takes both.
    if (id === 'part-group/style/space-between-parts') return ['props.gap', 'props.gap_px'];
    // Older grids may still carry the former tablet setting. Only an explicit Reset removes it.
    if (id === 'part-grid/style/columns-on-tablets') return [binding.path, 'props.columnsTablet'];
    if (binding.kind === 'scalar') {
      return [binding.path].concat((binding.valueMap || []).map(function (option) { return option.path; }))
        .filter(function (path, at, all) { return path && all.indexOf(path) === at; });
    }
    if (binding.kind !== 'widget' || !binding.owns || !binding.owns.length) return [];
    var shared = Object.keys(session.bindings).some(function (control) {
      var other = session.bindings[control];
      return other !== binding && (other.kind === 'scalar' && other.path ? [other.path] : other.owns || []).some(function (path) {
        return binding.owns.some(function (mine) { return samePlace(path, mine); });
      });
    });
    return shared ? [] : binding.owns.slice();
  }
  function markStored(id, session, shown) {
    var field = fields[id];
    if (!field) return;
    var paths = markedPaths(id, session);
    var dot = field.querySelector(':scope > [data-here-dot]');
    var reset = field.querySelector(':scope > [data-look-reset]');
    var name = field.querySelector(':scope > .form-label') ||
      (field.getAttribute('data-insp-type') === 'toggle' ? field.querySelector(':scope > label') : null);
    // A name whose exact number is stored shows that number's name, so its Reset takes the number too.
    var pair = paths.length && (data.pairs || []).find(function (one) { return one.name === id; });
    if (pair && pairStored(pair, shown)) paths.push(data.bindings[pair.exact].path);
    var on = paths.some(function (path) { return readPath(shown, path) !== undefined; }) &&
      !field.closest('[data-look-key]') && !field.querySelector('[data-look-key]') &&
      Array.prototype.some.call(field.querySelectorAll('input, select, textarea, button'), function (el) {
        return el !== reset && !el.disabled;
      });
    if (!on) {
      if (dot) dot.remove();
      if (reset) reset.remove();
      if (name && name.hasAttribute('data-here-name')) {
        if (name.getAttribute('data-here-name') === 'title') name.removeAttribute('title');
        name.removeAttribute('data-here-name');
      }
      field.removeAttribute('data-here-set');
      return;
    }
    field.setAttribute('data-here-set', '');
    if (name && !name.hasAttribute('data-here-name')) {
      name.setAttribute('data-here-name', name.title ? '' : 'title');
      if (!name.title) name.title = name.textContent.trim();
    }
    if (!dot) {
      dot = document.createElement('span');
      dot.setAttribute('data-here-dot', '');
      dot.title = 'Different here';
      dot.textContent = '●';
      field.appendChild(dot);
    }
    // The button stays the same one while a value is typed, so a press that also ends the typing still counts.
    if (!reset) {
      reset = document.createElement('button');
      reset.type = 'button';
      reset.setAttribute('data-look-reset', '');
      reset.textContent = 'Reset';
      field.appendChild(reset);
    }
    if (name) reset.setAttribute('aria-label', 'Reset ' + name.textContent.trim());
    reset.onclick = function (event) {
      event.preventDefault();
      event.stopPropagation();
      var all = paths.slice();
      paths.forEach(function (path) { all = all.concat(standsWith[path] || []); });
      var clear = function () { clearPaths(all, undefined, coveringId(id)); };
      if (field.writeAnswerHeight) field.writeAnswerHeight(clear);
      else clear();
      // This press goes no further, so tell the rows that stand only with another one: without One by one there is no gap.
      if (panel) panel.dispatchEvent(new Event('input', { bubbles: true }));
      var own = Array.prototype.filter.call(field.querySelectorAll('button, select, textarea, input:not([type=hidden])'), function (el) {
        return !el.disabled && !el.hasAttribute('data-look-reset') && el.getClientRects().length;
      });
      var next = own.find(function (el) {
        return el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true';
      }) || own[0];
      if (next) next.focus({ preventScroll: true });
    };
  }
  function markStoredRows(session) {
    if (session !== primary || sessions[session.owner.name] !== session) return;
    var ids = Object.keys(session.bindings);
    ids.slice().forEach(function (id) { ids = ids.concat(Object.keys(coveredFields[id] || {})); });
    ids = ids.filter(function (id) { return fields[id] && markedPaths(id, session).length; });
    if (!ids.length) return;
    var shown = shownRecord(session);
    ids.forEach(function (id) { markStored(id, session, shown); });
  }
  function showField(id, session, shown) {
    if (drawPartRows(id)) return;
    var field = fields[id];
    var binding = data.bindings[id];
    var reason;
    if (!session) {
      var owner = providers[recordOwner(binding)];
      reason = owner && owner.loading ? 'Loading…' : (owner && owner.provider.why) || 'Not available on this page.';
      field.hidden = false;
    }
    availability(field, reason);
    // In the full quote editor these inputs belong to the mounted Flow form.
    // A late provider read must neither replace its draft nor unlock a save.
    if (field.flowInput) {
      field.flowInput();
      return;
    }
    if (coveredFields[id]) Object.keys(coveredFields[id]).forEach(function (control) {
      availability(coveredFields[id][control], reason);
    });
    if (!session) {
      clearSource(id);
      [id].concat(Object.keys(coveredFields[id] || {})).forEach(function (row) { markStored(row, null); });
      if (binding.kind === 'readonly') populateReadOnly(id, field, binding, null);
      return;
    }
    if (!prepareButtonTimingField(binding, field, shown)) {
      field.hidden = true;
      clearSource(id);
      return;
    }
    var path = bindField(id, session);
    if (binding.kind === 'widget') {
      if (binding.forTypes) {
        // A row for other part types stays hidden and unbound, so it is never collected.
        field.hidden = !own(session.bindings, id);
        if (id === '${olderShowWhen.id}') {
          var empty = root.querySelector('[data-insp-entry="part-older"] [data-insp-no-rule]');
          if (empty) empty.hidden = !field.hidden;
        }
        if (field.hidden) return clearSource(id);
      }
      populateWidget(id, field, binding, displayScreenTiming(id, shown));
      placeScreenTimingRows(id, field, shown);
    } else if (binding.kind === 'scalar') {
      prepareScreenField(id, field, shown);
      if (path && id === 'part-date/content/default-date-from-today') {
        var weeks = binding.path, months = 'props.dyn.date_look.default_months';
        var unit = field.querySelector('[data-date-unit]');
        if (!unit) {
          unit = document.createElement('select');
          unit.className = 'form-input';
          unit.setAttribute('data-date-unit', '');
          unit.setAttribute('aria-label', 'Default date unit');
          [weeks, months].forEach(function (key) {
            var option = document.createElement('option');
            option.textContent = key === weeks ? 'Weeks' : 'Months';
            option.value = key;
            unit.appendChild(option);
          });
          var hint = field.querySelector('.form-help');
          if (hint) hint.hidden = true;
          field.appendChild(unit);
        }
        unit.value = readPath(shown, months) !== undefined ? months : weeks;
        function bindDateUnit() {
          path = unit.value;
          session.bindings[id] = Object.assign({}, binding, {
            path: path, overruledBy: [path === weeks ? months : weeks]
          });
        }
        bindDateUnit();
        unit.oninput = unit.onchange = bindDateUnit;
      }
      field.hidden = path === undefined;
      if (!field.hidden) populateScalar(id, field, binding, shown, path, session);
      else clearSource(id);
    } else if (binding.kind === 'swap') {
      populateSwap(id, field, binding, shown);
    } else if (binding.kind === 'readonly') {
      populateReadOnly(id, field, binding, shown);
    }
    [id].concat(Object.keys(coveredFields[id] || {})).forEach(function (row) { markStored(row, session, shown); });
  }
  // A provider may resolve after a new selection. Bind only its fields in the
  // panel that is visible now, leaving every other input and widget in place.
  function showOwner(name, session) {
    if (name === primaryOwner || !own(sessions, name)) return;
    sessions[name] = session;
    Object.keys(inputSessions).forEach(function (id) {
      if (inputSessions[id].owner.name === name) delete inputSessions[id];
    });
    var wasPopulating = populating;
    populating = true;
    try {
      Object.keys(fields).forEach(function (id) {
        if (recordOwner(data.bindings[id]) === name) showField(id, session, session && session.owner.record);
      });
      updateVisibility();
      mountColours();
    } finally { populating = wasPopulating; }
  }
  function providerSession(name) {
    var owner = providers[name];
    if (!owner || owner.loading) return null;
    if (!owner.record) {
      var value;
      try { value = owner.provider.read(); } catch (_) { return null; }
      if (value && typeof value.then === 'function') {
        var loaded = function (record) {
          if (providers[name] !== owner) return;
          owner.loading = false;
          owner.record = record && cloneRecord(record);
          showOwner(name, owner.record && startSession(owner));
        };
        owner.loading = Promise.resolve(value).then(loaded, function () { loaded(null); });
        return null;
      }
      if (!value) return null;
      owner.record = cloneRecord(value);
    }
    return startSession(owner);
  }
  // A pop-up rule's setting goes with its rule, found by id: the list may have changed. Undefined: the rule is gone.
  function rulePath(path, from, to) {
    var keys = path.split('.'), was = from.rules[keys[1]];
    keys[1] = to.rules.findIndex(function (rule) { return rule.id === was.id && rule.popup === was.popup; });
    return keys[1] === -1 ? undefined : keys.join('.');
  }
  // Answers true when a change waiting here was dropped with its pop-up rule.
  function records(name, provider, saved) {
    var prior = providers[name];
    var session = sessions[name];
    var dropped = false;
    // Re-registering a page provider must retain edits already made through it.
    if (session && session !== primary) flushSession(session);
    // A second panel may have just saved the same record. Show its changes
    // alongside local edits (e.g. Templates' card and Page frame's width).
    if (saved && prior && prior.paths.size && !prior.saving && name !== primaryOwner) {
      var draft = cloneRecord(saved), moved = new Map();
      changedPaths(prior, prior.record, prior.record, prior.paths).forEach(function (write, path) {
        var to = name === popupOwner ? rulePath(path, prior.record, saved) : path;
        if (to === undefined) { dropped = true; return; }
        moved.set(to, { control: write.control, path: to });
        writePath(draft, to, readPath(prior.record, path), saved);
      });
      if (name === popupOwner) prior.paths = moved;
      prior.snapshot = cloneRecord(saved);
      prior.record = draft;
    }
    if (prior && (prior.paths.size || prior.saving || (primary && primary.owner === prior))) prior.provider = provider;
    else providers[name] = { name: name, provider: provider, record: null, paths: new Map() };
    if (name !== primaryOwner && own(sessions, name)) showOwner(name, providerSession(name));
    if (name === popupOwner && initialPopupRule) {
      var ruleId = initialPopupRule;
      initialPopupRule = null;
      window.__LG_INSPECTOR__.openPopupRule(ruleId);
    }
    return dropped;
  }
  function popupRuleNotFound() {
    populate(null, null);
    if (!popupRuleNotice) {
      popupRuleNotice = document.createElement('p');
      popupRuleNotice.setAttribute('role', 'status');
      popupRuleNotice.textContent = 'This pop-up rule was not found. Open Funnel tools › Pop-ups.';
      root.appendChild(popupRuleNotice);
    }
    popupRuleNotice.hidden = false;
    return false;
  }
  // An exit offer is a pop-up whose claim button applies a price list (catalogue: "with a personal headline and a
  // better price"; "Claim applies a price list and closes"). Any other pop-up opens in the Pop-up view (ruling C-17b).
  function offerPopup(section) {
    var found = false;
    (function walk(nodes) {
      (Array.isArray(nodes) ? nodes : []).forEach(function (node) {
        if (found || !node || typeof node !== 'object') return;
        var act = node.props && node.props.dyn && node.props.dyn.button_action;
        if (node.type === 'ContinueButton' && act && act.do === 'price_list') found = true;
        else walk(node.children);
      });
    }(section && section.content && section.content.components));
    return found;
  }
  function openPlainPopup(section) {
    if (!section || section.display_mode !== 'popup' || offerPopup(section) || !entries['part-popup']) return false;
    var sectionOwner = providers.section;
    var sectionRecord = sectionOwner && sectionOwner.provider.read();
    if (!sectionRecord || typeof sectionRecord.then === 'function') return false;
    populate('part-popup', sectionRecord, { owner: 'section' });
    return true;
  }
  // ruleId null (the outline's "Exit offer" row): the first rule of the funnel's pop-up rules that opens this section.
  function openPopupRule(ruleId) {
    var owner = providers[popupOwner];
    if (owner && !owner.record) providerSession(popupOwner);
    var lookup = Promise.resolve(owner && owner.loading).then(function () {
      if (popupLookup !== lookup) return false;
      popupLookup = null;
      // The Studio installs its state API and first selection after registering its providers.
      var inspector = window.__LG_INSPECTOR__;
      var studio = inspector.studio;
      var section = studio && studio.state && studio.state();
      if (openPlainPopup(section)) return true;
      var record = owner && owner === providers[popupOwner] && owner.record;
      if (!section || !section.public_id || !record || !Array.isArray(record.rules)) return popupRuleNotFound();
      var row = record.rules.findIndex(function (rule) {
        return rule && (ruleId ? rule.id === ruleId : true) && rule.popup === section.public_id;
      });
      if (row < 0 || !entries['${EXIT_OFFER_ENTRY}']) return popupRuleNotFound();
      inspector.populate('${EXIT_OFFER_ENTRY}', record, { owner: popupOwner, row: row });
      return true;
    });
    popupLookup = lookup;
    return lookup;
  }
  function flushSession(session) {
    if (session && session.state.touched.size) applyEdits(session, session.owner.record, session.draft || edits(session));
  }
  function populate(entryId, record, target, selecting, navigation) {
    var next = entries[entryId];
    if (next && next.hasAttribute('data-insp-deferred')) {
      var source = root.querySelector('[data-insp-panels]');
      if (!source.panels) source.panels = JSON.parse(source.textContent);
      var index = next.getAttribute('data-insp-deferred');
      next.innerHTML = source.panels[index];
      source.panels[index] = null;
      next.removeAttribute('data-insp-deferred');
    }
    var row = target && target.row;
    var name = (target && target.owner) || 'part';
    // A view opened for a registered record owner (the Studio's section settings) edits that
    // provider's record, so collectOwners and the owner save see its edits (INT-M19 gate fix).
    var provided = name !== 'part' && record && own(providers, name) ? providers[name] : null;
    if (provided && provided.record && provided.record !== record &&
        (provided.record.public_id || provided.record.id) === (record.public_id || record.id)) record = provided.record;
    var studio = window.__LG_INSPECTOR__.studio;
    var section = studio && studio.state && studio.state();
    var content = section && section.content;
    // Studio Undo and Redo replace the content tree before selecting again
    // (ui-section-studio.ts restoreSnapshot / refreshAfterHistory).
    var restored = typeof lastSnapshot === 'string' && studioContent && content !== studioContent;
    studioContent = content;
    if (restored && historyWrites.has(lastSnapshot)) {
      var savedWrites = historyWrites.get(lastSnapshot);
      opened.forEach(function (visited) { visited.paths = savedWrites.get(visited) || new Map(); });
    }
    if (!target && typeof selectedChoiceObject === 'function') {
      var choice = selectedChoiceObject(record);
      row = choice ? record.choices.indexOf(choice) : undefined;
    }
    if (entryId === 'part-answers-table' && row == null && record && record.choices && record.choices.length &&
        next && next.closest('[data-builder-studio]')) {
      row = 0;
      selectedChoiceIndex = row;
      selectedChoiceValue = String(record.choices[row].value);
    }
    // Row navigation only changes the bindings of the detail pane. Keep the
    // table mounted, including the focused input and its selection.
    var sameTable = target && target.answerDetails && next === panel && record === activeRecord && !restored;
    var switching = selecting || name !== primaryOwner || record !== activeRecord || panel !== next || row !== activeRow;
    if (state && switching && !restored) {
      // Flush while the fields and widget context still belong to the outgoing record.
      var focused = document.activeElement;
      if (!sameTable && (record !== activeRecord || row !== activeRow || panel !== next) && focused && panel && panel.contains(focused)) focused.blur();
      if (state.touched.size) {
        primary.previewError = null;
        applyEdits(primary, activeRecord, edits(primary));
        if (navigation || views.length) primary.owner.pendingViewEdits = primary.owner.paths.size > 0;
      }
    }
    Object.keys(sessions).forEach(function (key) {
      if (key !== primaryOwner) flushSession(sessions[key]);
    });
    // Update the return path only after the outgoing fields have collected successfully.
    if (navigation === 'open') {
      views.push({ entry: panel && panel.getAttribute('data-insp-entry'), owner: primary && primary.owner,
        target: { owner: primaryOwner, row: activeRow } });
    } else if (navigation === 'back') views.pop();
    else if (selecting || panel !== next || record !== activeRecord || name !== primaryOwner) views.length = 0;
    if (panel && panel !== next) setEntryVisible(panel, false);
    if (popupRuleNotice) popupRuleNotice.hidden = true;
    if (switching || !state) {
      lastCollected = null;
      primary = null;
      if (record) {
        var identity = name === 'part' ? record.question_id : (record.public_id || record.id);
        var key = identity == null ? record : name + ':' + identity;
        var owner = provided && provided.record === record ? provided : opened.get(key);
        if (!owner) {
          owner = { name: name, paths: new Map() };
          opened.set(key, owner);
        } else if (record !== owner.record) {
          restored = true;
        }
        owner.record = record;
        owner.entry = data.entries && data.entries[entryId];
        primary = startSession(owner);
      }
      state = primary && primary.state;
    }
    var shown = primary ? draftRecord(primary) : record;
    activeRecord = record;
    activeRow = row;
    primaryOwner = name;
    panel = next;
    var headlineId = 'part-headline/content/headline';
    if (name === 'part' && record && record.type === 'QuestionHeadline' && next && next.closest('[data-builder-studio]')) {
      var ownText = record.bind !== 'section_headline';
      data.bindings[headlineId] = Object.assign({}, data.bindings[headlineId], ownText
        ? { owner: 'part', path: 'props.text', key: 'existing:props.text' }
        : { owner: 'section', path: 'headline_text', key: 'existing:headline_text' });
    }
    if (views.length && panel) {
      if (!backButton) {
        backButton = document.createElement('button');
        backButton.setAttribute('type', 'button');
        backButton.setAttribute('data-insp-back', '');
        backButton.textContent = '‹ Back';
      }
      if (backButton.parentNode !== panel) panel.insertBefore(backButton, panel.firstChild);
    } else if (backButton && backButton.parentNode) backButton.parentNode.removeChild(backButton);
    Object.keys(sources).forEach(clearSource);
    fields = Object.create(null);
    coveredFields = Object.create(null);
    inputSessions = Object.create(null);
    sessions = Object.create(null);
    if (!record || !panel) {
      if (panel) setEntryVisible(panel, false);
      finishPopulate(restored);
      return;
    }
    sessions[name] = primary;
    primary.bindings = Object.create(null);
    primary.rowPaths = Object.create(null);
    setEntryVisible(panel, true);
    var wasPopulating = populating;
    populating = true;
    try {
      each(panel, '[data-insp-control]', function (field) {
        var id = field.getAttribute('data-insp-control');
        if (id === '${sourceSwitchId}' && field.closest('[data-insp-sources]')) return;
        fields[id] = field;
        var covering = field.getAttribute('data-insp-covered-by');
        if (covering) {
          if (!coveredFields[covering]) coveredFields[covering] = Object.create(null);
          coveredFields[covering][id] = field;
        }
      });
      // Mount only after every covered field is available, in any catalogue order.
      Object.keys(fields).forEach(function (id) {
        var fieldOwner = recordOwner(data.bindings[id]);
        if (!fieldOwner) return;
        if (!own(sessions, fieldOwner)) sessions[fieldOwner] = providerSession(fieldOwner);
        var session = sessions[fieldOwner];
        if (id === 'part-picture-answers/style/label-style' && panel.closest('[data-builder-studio]')) {
          fields[id].hidden = !session || !session.owner.record;
        }
        if (sameTable && fields[id].querySelector('[data-inspector-choices]')) {
          if (session) bindField(id, session);
          var slot = fields[id].querySelector('[data-insp-widget-slot]');
          if (slot && slot.inspectorSyncLegacyRows) {
            slot.inspectorLegacySession = session;
            slot.inspectorSyncLegacyRows();
          }
          return;
        }
        showField(id, session, session === primary ? shown : session && session.owner.record);
      });
      updateVisibility();
      placeSourceSwitch();
    } finally { populating = wasPopulating; }
    finishPopulate(restored);
  }
  function openView(entryId, record, target) {
    if (record && entries[entryId]) populate(entryId, record, target, false, 'open');
  }
  function back() {
    var host = views[views.length - 1];
    if (host) populate(host.entry, host.owner && host.owner.record, host.target, false, 'back');
  }
  // collectSection can install the returned object in the component tree.
  // Rebase only when the caller actually uses it. A read-only collect must
  // still allow a subsequent selection change to commit to the original.
  function acceptCollected(record) {
    if (!lastCollected || lastCollected.record !== record) return;
    if (opened.get(activeRecord) === primary.owner) {
      opened.delete(activeRecord);
      opened.set(record, primary.owner);
    }
    state = primary.state = load(record, { live: live });
    state.touched = lastCollected.touched;
    activeRecord = record;
    primary.owner.record = record;
    primary.selectionWrites = primary.owner.paths;
    primary.draft = null;
    primary.owner.pendingViewEdits = false;
    if (Object.keys(primary.rowPaths).length) {
      activeRow = lastCollected.row;
      primary.rowPaths = Object.create(null);
      primary.bindings = Object.create(null);
      Object.keys(fields).forEach(function (id) {
        if (recordOwner(data.bindings[id]) === primaryOwner) bindField(id, primary);
      });
    }
    lastCollected = null;
  }
  // A named choice and an exact number or colour that are one stored value (Size and Exact size): the one given last wins. Stored
  // as a look both show it, and the save would take a number typed back to the opened one for no change and the name for
  // the change. So the number alone carries the value there, and the name goes back as it was opened.
  function pairStored(pair, record) {
    var look = record && record.look && record.look[pair.role];
    return !!look && look[pair.key] != null;
  }
  function pairName(pair, value) {
    return Object.keys(pair.px).find(function (option) { return String(pair.px[option]) === String(value); });
  }
  function syncPair(id, session) {
    var pair = (data.pairs || []).find(function (one) { return one.name === id || one.exact === id; });
    if (!pair || inputSessions[pair.name] !== session || inputSessions[pair.exact] !== session) return;
    session.state.lookPicks?.delete(id === pair.name ? pair.exact : pair.name);
    var box = fields[pair.exact].querySelector('[data-insp-input]');
    var binding = session.bindings[pair.name], opened = session.owner.snapshot;
    // A colour list has its own word for no colour ("Theme"); a number box takes it as empty.
    var none = (session.bindings[pair.exact] || {}).absentOption || '';
    var stored = pairStored(pair, opened), number = id === pair.name ? pair.px[readControl(id)] : box.value === none ? '' : box.value;
    delete session.paired[pair.name];
    // Without a number to carry the value the name marked counts again.
    if (id === pair.exact && unfinished(box)) return;
    if (id === pair.name) {
      box.value = stored && number !== undefined ? String(number) : none;
      touch(session.state, pair.exact);
    }
    if (number === undefined || number === '') {
      if (id === pair.exact && stored) press(fields[pair.name], binding.absentOption);
      else if (id === pair.exact) return;
    } else {
      if (id === pair.name && !stored) return;
      session.paired[pair.name] = scalarValue(binding, opened, binding.path).value || binding.absentOption;
      if (stored) press(fields[pair.name], pairName(pair, number));
    }
    touch(session.state, pair.name);
  }
  function onInput(id) {
    if (!state || populating) return;
    if (fields[id]) id = fields[id].getAttribute('data-insp-covered-by') || id;
    if (lastCollected && typeof selectedNode === 'function') acceptCollected(selectedNode());
    var session = inputSessions[id];
    var refreshLocks = [];
    if (id.indexOf('unlock:') === 0) {
      var path = id.slice(7);
      var focused = document.activeElement && document.activeElement.closest('[data-insp-control]');
      var matches = new Set();
      Object.keys(inputSessions).forEach(function (control) {
        var scope = inputSessions[control];
        var binding = scope.bindings[control];
        if (!binding || !binding.lock) return;
        var locked = scalarLockPaths(scope, binding);
        if (locked.indexOf(path) === -1) return;
        matches.add(scope);
        if (fields[control] === focused) session = scope;
        if (locked.some(function (other) { return other !== path && !scope.state.touched.has('unlock:' + other); })) {
          refreshLocks.push(control);
        }
      });
      if (!session && matches.size === 1) matches.forEach(function (scope) { session = scope; });
    }
    if (!session) return;
    if (!allowScreenHide(id, session.owner.record)) return;
    session.state.lookPicks?.delete(id);
    touch(session.state, id);
    if (id === rememberId && readControl(id) && !session.owner.record.remember) touch(session.state, daysId);
    if (session === primary && lastCollected) lastCollected.touched.add(id);
    syncPair(id, session);
    var slot = fields[id] && fields[id].querySelector('[data-insp-widget-slot]');
    if (slot && slot.inspectorRememberEdit && session === primary) slot.inspectorRememberEdit();
    session.draft = null;
    session.previewError = null;
    refreshLocks.forEach(function (control) {
      if (inputSessions[control] === session) showField(control, session, shownRecord(session));
    });
    updateVisibility();
    if (session === primary) Promise.resolve().then(showPartRows);
    // Paint a widget preview after its event handlers finish. A synchronous
    // subscriber or Save can request the same draft during the event.
    if (slot && !listeners.length && (!slot.inspectorRememberEdit || session === primary)) {
      Promise.resolve().then(function () {
        if (sessions[session.owner.name] !== session) return;
        afterTouch(session);
        repaintSharedRows(id, session);
        markStoredRows(session);
      });
    } else {
      afterTouch(session);
      repaintSharedRows(id, session);
      refreshHiddenPart(id, session);
      var binding = session.bindings[id];
      if (binding && binding.kind === 'scalar' && session.draft && inputSessions[id] === session) {
        updateScalarSource(id, binding, scalarValue(binding, session.draft.record, binding.path),
          fields[id].querySelector('[data-insp-input]'));
      }
      markStoredRows(session);
    }
  }
  // Brief step 26 (C-15): two catalogue rows that edit the same stored field draw it in two widgets (an Exit offer's
  // "Only when" in the Opens when widget and "Show when" in the pop-up rule widget: rules.$row.show_when). After an
  // edit in one, the other redraws from the draft, so both always show the value Save writes.
  var SHARED_ROW_PATHS = ['rules.$row.show_when'];
  // A row with nothing stored that shows another setting's value (absentFrom) is drawn again when that value changes.
  function repaintAbsentRows(paths, session) {
    var rows = Object.keys(session.bindings).filter(function (other) {
      var from = session.bindings[other].absentFrom;
      return from && fields[other] && paths.some(function (path) {
        return path && (path === from.path || from.path.indexOf(path + '.') === 0 || path.indexOf(from.path + '.') === 0);
      });
    });
    if (!rows.length) return;
    var shown;
    // As below: another row still being filled in can't be drawn yet, and Save names it.
    try { shown = draftRecord(session); } catch (error) {
      if (error && error.name === 'InspectorSaveError') return;
      throw error;
    }
    rows.forEach(function (other) {
      if (readPath(shown, session.bindings[other].path) === undefined) showField(other, session, shown);
    });
  }
  function repaintSharedRows(id, session) {
    var changed = session.bindings[id];
    if (changed) repaintAbsentRows([changed.path].concat(changed.owns || [], (changed.valueMap || []).map(function (option) { return option.path; })), session);
    var moveOn = '${screenControlIds.whenToMove}';
    if (id.endsWith('/can-be-tapped') || id === moveOn) {
      var section = shownRecord(session);
      Object.keys(fields).forEach(function (other) {
        var gate = data.bindings[other];
        if (other === id || !gate || gate.owner !== 'section') return;
        if (other !== moveOn && gate.key !== 'K5b-43' && gate.key !== 'K5b-44' && !other.endsWith('/can-be-tapped')) return;
        // A mode switch replaces the whole object. Do not replay a stale picker on a different mode.
        session.state.touched.delete(other);
        delete session.bindings[other];
        delete inputSessions[other];
        showField(other, session, section);
      });
    }
    // The catalogue bindings (row templates such as rules.$row.*), not the session's row-resolved copies.
    var binding = data.bindings[id];
    if (binding && binding.kind === 'scalar') {
      if (recordOwner(binding) !== 'part') return;
      // One stored value under two rows of a part (a Highlight's Width and Width in its row): the last edit counts.
      var twins = Object.keys(fields).filter(function (other) {
        var same = data.bindings[other];
        return other !== id && other.split('/')[0] === id.split('/')[0] && same && same.kind === 'scalar'
          && same.path === binding.path && recordOwner(same) === recordOwner(binding);
      });
      twins.forEach(function (other) {
        session.state.touched.delete(other);
        if (session === primary && lastCollected) lastCollected.touched.delete(other);
      });
      if (twins.length) {
        var edited;
        // As below: another row still being filled in can't be drawn yet, and Save names it.
        try { edited = draftRecord(session); } catch (error) {
          if (error && error.name === 'InspectorSaveError') return;
          throw error;
        }
        // Only now: without its binding a row takes no pick until it is shown again.
        twins.forEach(function (other) {
          delete session.bindings[other];
          delete inputSessions[other];
          showField(other, session, edited);
        });
      }
      return;
    }
    if (!binding || binding.kind !== 'widget' || !binding.owns) return;
    var shared = binding.owns.filter(function (path) { return SHARED_ROW_PATHS.indexOf(path) !== -1; });
    if (!shared.length) return;
    var draft = null;
    Object.keys(inputSessions).forEach(function (other) {
      var twin = data.bindings[other];
      if (other === id || inputSessions[other] !== session || !fields[other] || !twin || twin.kind !== 'widget' || !twin.owns) return;
      if (!twin.owns.some(function (path) { return shared.indexOf(path) !== -1; })) return;
      if (!draft) {
        // A row still being filled in (e.g. "A timer ends" before its timer is chosen) cannot be drawn yet; its
        // twin keeps what it shows and the incomplete row is reported at Save, never as a stray error.
        try { draft = draftRecord(session); } catch (error) {
          if (error && error.name === 'InspectorSaveError') return;
          throw error;
        }
      }
      // The twin keeps its own other edits: its slot is told this is a redraw of the same row (inspectorRepaint).
      var twinSlot = fields[other].querySelector('[data-insp-widget-slot]');
      if (twinSlot) twinSlot.inspectorRepaint = shared;
      try { showField(other, session, draft); } finally { if (twinSlot) twinSlot.inspectorRepaint = null; }
    });
  }
  // Clearing the last scalar leaves no look. Clean up after applying just the
  // edited leaves, so a sibling from the canvas still wins.
  function removeEmptyAnswerLook(record, paths) {
    // Auto removes the last layout key on a Continue button. Keep any sibling placement.
    if (paths.indexOf('layout.width') !== -1 && record.layout && !Object.keys(record.layout).length) delete record.layout;
    // Only the icon colour: other controls keep an emptied design_overrides.
    if (paths.indexOf('design_overrides.iconColor') !== -1 && record.design_overrides && !Object.keys(record.design_overrides).length) delete record.design_overrides;
    ['choice_look', 'date_look', 'field_appearance', 'multi_style', 'picture'].forEach(function (key) {
      var group = 'props.dyn.' + key;
      if (!paths.some(function (path) { return path.indexOf(group + '.') === 0; })) return;
      var layout = readPath(record, group);
      if (layout && typeof layout === 'object' && !Array.isArray(layout) && !Object.keys(layout).length) {
        delete record.props.dyn[key];
        if (!Object.keys(record.props.dyn).length) delete record.props.dyn;
      }
    });
    // FULL-INT2: a widget owning the whole group (P01's Question label / looks) removed choice_look; a dyn object that
    // edit left empty goes too, never saved as {}.
    if (paths.indexOf('props.dyn.choice_look') !== -1 && readPath(record, 'props.dyn.choice_look') === undefined) {
      var emptied = readPath(record, 'props.dyn');
      if (emptied && typeof emptied === 'object' && !Array.isArray(emptied) && !Object.keys(emptied).length) delete record.props.dyn;
    }
    // R5-REV-B: the same for the trust look. Badges look Pills -> Side by side clears trust_look.badges_look;
    // an emptied trust_look (and a dyn left empty by it) is removed, never saved as {}.
    if (!paths.some(function (path) { return path.indexOf('props.dyn.trust_look.') === 0; })) return;
    var trustLook = readPath(record, 'props.dyn.trust_look');
    if (!trustLook || typeof trustLook !== 'object' || Array.isArray(trustLook) || Object.keys(trustLook).length) return;
    delete record.props.dyn.trust_look;
    if (!Object.keys(record.props.dyn).length) delete record.props.dyn;
  }
  // A Text's exact size belongs to the part. Move only its size keys when Kind changes.
  function moveTextSize(record, before, after) {
    if (record.type !== 'TextBlock' || !record.look || before === after) return;
    var roles = data.textRoles;
    var from = roles.kinds[before || 'heading'] || roles.role;
    var to = roles.kinds[after || 'heading'] || roles.role;
    if (from === to || !record.look[from]) return;
    if (own(record.look[to], 'text.size') || own(record.look[to], 'text.size@phone') || own(record.look[to], 'text.size@desktop')) return;
    ['text.size', 'text.size@phone', 'text.size@desktop'].forEach(function (key) {
      if (!own(record.look[from], key)) return;
      if (!record.look[to]) record.look[to] = {};
      record.look[to][key] = record.look[from][key];
      delete record.look[from][key];
    });
    if (!Object.keys(record.look[from]).length) delete record.look[from];
  }
  function edits(session, refused) {
    var owner = session.owner;
    var writes = new Map(session.selectionWrites);
    var bindings = session.clears ? Object.assign(Object.create(null), session.bindings, session.clears) : session.bindings;
    if (session.swatches) {
      bindings = Object.assign(Object.create(null), bindings);
      bindings[swatchPath] = { kind: 'widget', widget: swatchPath, covers: [swatchPath], owns: [swatchPath] };
    }
    var result = binderCollect(session.state, bindings, function (id) {
      // A previously edited child must not recreate a switched-off group.
      if (id === daysId && !readControl(rememberId)) return undefined;
      return own(session.paired, id) ? session.paired[id] : readControl(id);
    }, function (id, scratch) {
      if (id === swatchPath) { writePath(scratch, swatchPath, session.swatches); return; }
      if (session.clears && session.clears[id]) {
        session.clears[id].owns.forEach(function (path) { writePath(scratch, path, undefined); });
        return;
      }
      var impl = widgets[data.bindings[id].widget];
      var slot = fields[id].querySelector('[data-insp-widget-slot]');
      if (slot && impl && impl.collect) {
        if (refused && refused.has(id)) return;
        try {
          if (id === '${screenControlIds.whenToMove}') collectScreenTiming(slot, scratch, function () { impl.collect(scratch, slot, widgetContext(id)); });
          else impl.collect(scratch, slot, widgetContext(id));
        } catch (error) {
          if (refused && error && error.name === 'InspectorSaveError') refused.add(id);
          throw error;
        }
      }
    }, function (control, path, before, after) {
      if (control === swatchPath) control = 'Theme colours';
      if (session.clears && session.clears[control]) control = '${RESET_CAPTION}';
      var bound = session.rowPaths[path];
      var initial = pathForRecord(owner.snapshot, path, bound);
      if (initial === undefined) initial = path;
      // A widget can explicitly replace a whole object after an earlier edit
      // to one of its fields. Attribute the replaced fields to that write.
      session.selectionWrites.forEach(function (prior, key) {
        var child = pathForRecord(owner.record, prior.path, prior.bound);
        if (child && child.indexOf(path + '.') === 0) {
          var suffix = child.slice(path.length + 1);
          if (JSON.stringify(readPath(before, suffix)) !== JSON.stringify(readPath(after, suffix))) writes.delete(key);
        }
      });
      if (JSON.stringify(readPath(owner.snapshot, initial)) === JSON.stringify(after)) writes.delete(initial);
      else writes.set(initial, { control: control, path: path, bound: bound });
    }, owner.snapshot);
    if (result.paths.includes('props.role')) moveTextSize(result.record, (session.state.snapshot.props || {}).role, (result.record.props || {}).role);
    removeEmptyAnswerLook(result.record, result.paths);
    session.state.touched.forEach(function (id) {
      var binding = bindings[id];
      if (!binding || binding.kind !== 'scalar' || !unmatchedPreset(result.record, id) || readControl(id) !== binding.absentOption) return;
      dropUnmatchedLook(result.record, id);
      result.dropped = (result.dropped || []).concat(id);
      result.changed = true;
      writes.set('look', { control: id, path: 'look' });
    });
    // Without the refused rows this is only for drawing: the changes and the draft stay what Save reads.
    if (refused && refused.size) return result;
    owner.paths = writes;
    session.draft = result;
    return result;
  }
  function applyEdits(session, record, result) {
    var owner = session.owner;
    if (result.paths.includes('props.role')) moveTextSize(record, (record.props || {}).role, (result.record.props || {}).role);
    result.paths.forEach(function (path) {
      var destination = currentPath(session, path);
      if (destination === undefined) return;
      var value = readPath(result.record, path);
      if (value === undefined && readPath(record, destination) === undefined) return;
      var initial = pathForRecord(owner.snapshot, path, session.rowPaths[path]) || path;
      writePath(record, destination, value, owner.snapshot, initial);
      // Carry a binder clear through selection changes and concurrent canvas edits.
      // A sibling added on the canvas still owns its parent.
      while (value === undefined && path.lastIndexOf('.') !== -1) {
        path = path.slice(0, path.lastIndexOf('.'));
        destination = destination.slice(0, destination.lastIndexOf('.'));
        initial = initial.slice(0, initial.lastIndexOf('.'));
        var parent = readPath(record, destination);
        if (!parent || typeof parent !== 'object' || Array.isArray(parent) || Object.keys(parent).length ||
            readPath(owner.snapshot, initial) !== undefined || readPath(result.record, path) !== undefined) break;
        writePath(record, destination, undefined);
      }
    });
    removeEmptyAnswerLook(record, result.paths);
    (result.dropped || []).forEach(function (id) { dropUnmatchedLook(record, id, session.state.lookPicks?.get(id)?.keep); });
  }
  function projectEdits(session, record, result) {
    // The canvas may have edited siblings or children since this selection.
    // Preserve those edits when the Studio takes the returned record.
    var moved = result.paths.some(function (path) { return currentPath(session, path) !== path; });
    if (moved || (result.changed && session.state.snapshot !== session.owner.snapshot) || !isUnchanged(session.state, record)) {
      var current = cloneRecord(record);
      applyEdits(session, current, result);
      return { record: current, changed: moved ? JSON.stringify(current) !== JSON.stringify(record) : result.changed };
    }
    return { record: result.record, changed: result.changed };
  }
  function draftRecord(session) {
    var record = session.owner.record;
    if (!session.state.touched.size) return record;
    return projectEdits(session, record, session.draft || edits(session)).record;
  }
  // The draft for drawing the other rows: a row still being filled in counts as stored. Its box keeps the half value
  // and its message, and Save (draftRecord) still refuses it by name.
  function shownRecord(session) {
    var record = session.owner.record, refused = new Set();
    if (!session.state.touched.size) return record;
    for (;;) {
      var known = refused.size;
      try { return projectEdits(session, record, session.draft || edits(session, refused)).record; } catch (error) {
        if (refused.size === known) throw error;
      }
    }
  }
  function partName(visited, record) {
    if (!record.type) return null;
    var nameBinding = data.bindings['fn-outline/part/name-in-the-outline'];
    var name = nameBinding && nameBinding.kind === 'scalar' && readPath(record, nameBinding.path);
    return name || (visited.entry && visited.entry.name) ||
      (typeof typeLabel === 'function' ? typeLabel(record.type) : record.type);
  }
  function changedPaths(owner, record, effective, writes) {
    var baseline = owner.saving || owner;
    if (owner.saving) {
      var combined = new Map(baseline.paths);
      writes.forEach(function (write, key) { combined.set(key, write); });
      writes = combined;
    }
    var changed = new Map();
    writes.forEach(function (write, initial) {
      var path = pathForRecord(record, write.path, write.bound);
      if (path !== undefined && JSON.stringify(readPath(effective, path)) !== JSON.stringify(readPath(baseline.snapshot, initial))) {
        changed.set(path, write);
      }
    });
    return changed;
  }
  function providerDraft(owner) {
    var session = sessions[owner.name];
    return session && session.owner === owner ? draftRecord(session) : owner.record;
  }
  function changes() {
    var list = [];
    function add(owner, record, effective) {
      var part = owner.name === 'part' ? partName(owner, effective) : null;
      changedPaths(owner, record, effective, owner.paths).forEach(function (write, path) {
        list.push({ control: write.control, path: path, label: own(labels, write.control) ? labels[write.control] : write.control,
          part: part });
      });
    }
    // A change listener can be the first reader of the selected part. Keep a
    // failed draft for Save instead of retrying it while painting the summary.
    if (primary && primary.previewError) return [];
    var current;
    try {
      current = primary && draftRecord(primary);
      opened.forEach(function (visited) {
        if (!visited.paths.size) return;
        var record = visited.record;
        // History restores every part, including parts whose panels are closed.
        if (visited.name === 'part' && record.question_id && typeof findRef === 'function') {
          var ref = findRef(record.question_id);
          if (!ref) return;
          record = ref.node;
        }
        add(visited, record, record === activeRecord ? current : record);
      });
      Object.keys(providers).forEach(function (name) {
        var owner = providers[name];
        if (owner.record && (name !== primaryOwner || (primary && primary.owner === owner))) add(owner, owner.record, providerDraft(owner));
      });
    } catch (error) {
      if (error && error.name === 'InspectorSaveError') {
        if (primary && primaryOwner === 'part' && current === undefined) primary.previewError = error;
        return [];
      }
      throw error;
    }
    // Keep Save available while the number is still in the box, before it belongs to the tree.
    var pending = panel && panel.querySelector('[data-account-pending]');
    if (pending) list.push({ control: pending.closest('[data-insp-control]').getAttribute('data-insp-control'),
      path: 'content_json', label: pending.getAttribute('aria-label'), part: null });
    var studio = window.__LG_INSPECTOR__.studio;
    return studio && studio.formChanges ? list.concat(studio.formChanges(list)) : list;
  }
  function collectOwner(owner) {
    var record = providerDraft(owner);
    var paths = Array.from(changedPaths(owner, owner.record, record, owner.paths).keys()).sort();
    if (paths.length) return { owner: owner.name, record: cloneRecord(record), changed: true, paths: paths };
  }
  function collectOwners() {
    var changed = [];
    Object.keys(providers).forEach(function (name) {
      var owner = providers[name];
      if (owner.record && (name !== primaryOwner || (primary && primary.owner === owner))) {
        // FULL-U3 (SB-7): a half-filled edit (Back to a chosen screen before the screen is picked, a new condition
        // before its field) is shown on its field (adapter.ts saveError) and reported by Save (saveOwner); a reader
        // asking what changed (the Studio's Save state, the canvas draft) skips it instead of throwing out of the page.
        var result;
        try { result = collectOwner(owner); } catch (error) {
          if (error && error.name === 'InspectorSaveError') return;
          throw error;
        }
        if (result) changed.push(result);
      }
    });
    return changed;
  }
  // A field of this owner was changed outside the panels (the page's own input). That is the later edit: the one still
  // waiting here goes, and the panels show the new value from now on.
  function overtake(name, path, value) {
    var owner = providers[name], session = sessions[name];
    if (!owner || !owner.record) return;
    [owner, owner.saving].forEach(function (held) {
      if (held) { held.paths.delete(path); writePath(held.snapshot, path, value); }
    });
    writePath(owner.record, path, value);
    if (!session || session.owner !== owner) return;
    session.selectionWrites.delete(path);
    session.draft = null;
    writePath(session.state.snapshot, path, value);
    Object.keys(session.bindings).forEach(function (id) {
      if (session.bindings[id].path !== path) return;
      session.state.touched.delete(id);
      showField(id, session, owner.record);
    });
  }
  function saveRank(name) {
    if (name === 'section') return 0;
    if (name.indexOf('quote-area:') === 0) return 1;
    if (name === 'frame') return 2;
    if (name === 'funnel-theme') return 3;
    if (name === 'theme') return 4;
    return 5;
  }
  function rebaseProvider(owner, touched) {
    var session = sessions[owner.name];
    if (!session || session.owner !== owner) return;
    session.state = load(owner.record, { live: live });
    if (touched) session.state.touched = touched;
    session.selectionWrites = owner.paths;
    session.draft = null;
    if (session === primary) {
      activeRecord = owner.record;
      state = session.state;
      session.rowPaths = Object.create(null);
      Object.keys(fields).forEach(function (id) { if (recordOwner(data.bindings[id]) === primaryOwner) bindField(id, session); });
    }
  }
  function inUse(owner) { return !!owner.record && (owner.name !== primaryOwner || (!!primary && primary.owner === owner)); }
  function sameAt(left, path, right, at) { return JSON.stringify(readPath(left, path)) === JSON.stringify(readPath(right, at)); }
  // What stands there at a press on Save: every record's changed settings with their values, or why it can't be read.
  // While an earlier press is on its way or waits for its turn, a value is a change when it differs from what was stored
  // before that press or will be by it: a value put back since is stored again.
  var waiting = []; // {name, note} of every press whose turn is not over
  // Per record the last press that had its turn: a note goes once, and an older one never over a later one's.
  var presses = 0, taken = Object.create(null);
  function notePress() {
    var press = Object.create(null), number = ++presses;
    Object.keys(providers).forEach(function (name) {
      var owner = providers[name];
      if (!inUse(owner)) return;
      var note = press[name] = { owner: owner, writes: new Map(), number: number };
      try { note.record = cloneRecord(providerDraft(owner)); } catch (error) { note.error = error; return; }
      var writes = new Map(owner.saving ? owner.saving.paths : []);
      var earlier = waiting.filter(function (item) { return item.name === name; }).map(function (item) { return item.note; });
      earlier.forEach(function (before) { before.writes.forEach(function (item, initial) { writes.set(initial, item.write); }); });
      owner.paths.forEach(function (write, initial) { writes.set(initial, write); });
      writes.forEach(function (write, initial) {
        var path = pathForRecord(owner.record, write.path, write.bound);
        if (path === undefined || (sameAt(owner.snapshot, initial, note.record, path) &&
            (!owner.saving || sameAt(owner.saving.snapshot, initial, note.record, path)) &&
            earlier.every(function (before) {
              var item = before.writes.get(initial);
              return !item || sameAt(before.record, item.path, note.record, path);
            }))) return;
        note.writes.set(initial, { path: path, write: write });
      });
    });
    return press;
  }
  // The records with a field that can't be read now (a half-filled choice): unsaved, though it is in no list of changes.
  function unread() {
    var list = [];
    function check(name, session) {
      try { if (session) draftRecord(session); } catch (error) { list.push({ owner: name, message: String(error && error.message || error), unread: true }); }
    }
    Object.keys(providers).forEach(function (name) {
      if (inUse(providers[name]) && sessions[name] && sessions[name].owner === providers[name]) check(name, sessions[name]);
    });
    if (primary && !own(providers, primary.owner.name)) check(primary.owner.name, primary);
    return list;
  }
  function saveOwner(name, note, report) {
    var owner = providers[name];
    if (!note) return;
    if (note.error) throw note.error;
    if (!note.writes.size) return;
    if (!owner.record) {
      // Registered again since the press: what was noted goes on top of what the server has now.
      providerSession(name);
      if (owner.loading) return owner.loading.then(function () {
        if (!owner.record) throw new Error(owner.provider.why || 'Its settings could not be read.');
        return saveOwner(name, note, report);
      });
    }
    if (!inUse(owner)) return;
    // Registered again as another record (another theme was assigned): the note is not for this one.
    if (owner !== note.owner && ['id', 'public_id', 'theme_id'].some(function (key) { return !sameAt(owner.record, key, note.record, key); })) return;
    var sent = cloneRecord(owner.snapshot), paths = [], writes = new Map(owner.paths);
    note.writes.forEach(function (item, initial) {
      var path = item.path;
      var rule = name === popupOwner && path.split('.').length > 1; // not the whole list
      if (rule) initial = path = rulePath(path, note.record, owner.snapshot);
      if (path === undefined || sameAt(owner.snapshot, initial, note.record, item.path)) return;
      writePath(sent, path, readPath(note.record, item.path), owner.snapshot, initial);
      paths.push(path);
      if (!writes.has(initial)) writes.set(initial, rule ? { control: item.write.control, path: path } : item.write);
    });
    if (!paths.length) return;
    paths.sort();
    var change;
    try { change = collectOwner(owner); } catch (_) { /* Half filled since the press: the note goes, the field stays unsaved. */ }
    var typed = !change || JSON.stringify(change.paths) !== JSON.stringify(paths) ||
      paths.some(function (path) { return !sameAt(change.record, path, sent, path); });
    if (typed) {
      // Changed since the press: the fields and the record stay as they stand, compared from now on with what is sent.
      var open = sessions[name] && sessions[name].owner === owner ? sessions[name] : null;
      owner.saving = { snapshot: owner.snapshot, paths: writes };
      owner.snapshot = cloneRecord(sent);
      owner.paths = writes;
      if (open) { open.selectionWrites = writes; open.draft = null; }
      return writeOwner(owner, { record: sent, paths: paths }, report);
    }
    // New edits (including a revert) are relative to the submitted record.
    // Keep the old baseline until the provider acknowledges this write.
    owner.saving = { snapshot: owner.snapshot, paths: owner.paths };
    owner.snapshot = cloneRecord(change.record);
    owner.record = cloneRecord(change.record);
    owner.paths = new Map();
    rebaseProvider(owner);
    return writeOwner(owner, change, report);
  }
  function writeOwner(owner, change, report) {
    return Promise.resolve().then(function () {
      var record = change.record;
      // A page-frame setting stored as a look: a missing field is no reset to the server, null is (write-through.ts takeCleared).
      if (owner.name === 'frame') change.paths.forEach(function (path) {
        if (data.frameLooks.indexOf(path) === -1 || readPath(record, path) !== undefined) return;
        if (record === change.record) record = cloneRecord(record);
        writePath(record, path, null);
      });
      return owner.provider.write(record, change.paths);
    }).then(function () {
      owner.saving = null;
      report.saved.push(owner.name);
      var session = sessions[owner.name];
      if (session && session.owner === owner && !session.state.touched.size) showOwner(owner.name, startSession(owner));
    }, function (error) {
      var session = sessions[owner.name];
      if (session && session.owner !== owner) session = null;
      // What a half-stored write did store is the new baseline: a value put back since is a change again.
      if (error && error.stored) {
        var stored = cloneRecord(owner.saving.snapshot);
        error.stored.paths.forEach(function (path) { writePath(stored, path, readPath(error.stored.record, path), owner.saving.snapshot); });
        owner.saving.snapshot = stored;
      }
      // Fold writes made on intervening panels back into the loaded record.
      // The active panel keeps its inputs and retries them with this baseline.
      var pending = changedPaths(owner, owner.record, owner.record, session ? session.selectionWrites : owner.paths);
      var restored = cloneRecord(owner.saving.snapshot);
      pending.forEach(function (_, path) { writePath(restored, path, readPath(owner.record, path), owner.saving.snapshot); });
      owner.snapshot = owner.saving.snapshot;
      owner.saving = null;
      owner.record = restored;
      owner.paths = pending;
      rebaseProvider(owner, session && session.state.touched);
      throw error;
    });
  }
  function saveOwners(options) {
    var except = (options && options.except) || [];
    var press = (options && options.press) || notePress();
    var report = { saved: [], failed: [] };
    var turns = Object.keys(press).filter(function (name) { return except.indexOf(name) === -1; })
      .map(function (name) { return { name: name, note: press[name] }; });
    waiting = waiting.concat(turns);
    saveQueue = saveQueue.then(function () {
      var next = Promise.resolve();
      Object.keys(providers).sort(function (a, b) { return saveRank(a) - saveRank(b); }).forEach(function (name) {
        if (except.indexOf(name) !== -1) return;
        next = next.then(function () {
          var note = press[name];
          if (!note || note.number <= (taken[name] || 0)) return;
          if (!note.error) taken[name] = note.number;
          return saveOwner(name, note, report);
        }).catch(function (error) {
          if (error && error.unconfirmed) report.unconfirmed = true;
          report.failed.push({ owner: name, message: String(error && error.message || error), status: error && error.status });
        }).then(function () { waiting = waiting.filter(function (item) { return item.name !== name || turns.indexOf(item) === -1; }); });
      });
      return next.then(function () {
        unread().forEach(function (item) {
          if (!own(providers, item.owner) || except.indexOf(item.owner) !== -1) return;
          if (!report.failed.some(function (failure) { return failure.owner === item.owner; })) report.failed.push(item);
        });
      });
    });
    return saveQueue.then(function () { publishChanges(); return report; });
  }
  // The one queue of the page: a save with a record of its own (the look panel, custom styling) waits for the one before it,
  // so that it is built from what that one stored.
  function enqueue(save) {
    var run = saveQueue.then(save);
    saveQueue = run.catch(function () {});
    return run;
  }
  function incompleteNumber() {
    return Array.prototype.find.call(document.querySelectorAll('[data-insp-entry] input[type=number]:enabled'), unfinished);
  }
  function canSave() { return !!incompleteNumber() || changes().length > 0; }
  window.addEventListener('beforeunload', function (event) {
    if (incompleteNumber()) { event.preventDefault(); event.returnValue = ''; }
  });
  // A successful PATCH can stay on this page with validation findings. Advance
  // only the submitted parts. Inputs changed during the request are still drafts.
  // The accepted tree includes edits made during Save. Follow a replaced tree without
  // selecting again (which would discard the return path and rebuild the open inputs).
  function acceptSavedParts(components, taken) {
    acceptCollected(typeof selectedNode === 'function' && selectedNode());
    if (taken) studioContent = taken;
    if (taken && primary && primary.owner.name === 'part') {
      var ref = activeRecord.question_id && findRef(activeRecord.question_id);
      if (ref) activeRecord = primary.owner.record = ref.node;
      state = primary.state = load(activeRecord, { live: live });
      primary.selectionWrites = primary.owner.paths;
      primary.draft = null;
    }
    function visit(nodes) {
      nodes.forEach(function (node) {
        var owner = opened.get('part:' + node.question_id);
        if (owner) {
          var selected = primary && primary.owner === owner;
          var current = selected ? draftRecord(primary) : owner.record;
          owner.snapshot = node;
          if (JSON.stringify(current) === JSON.stringify(node)) {
            owner.paths = new Map();
            if (selected) primary.selectionWrites = owner.paths;
          }
          if (selected) primary.draft = null;
        }
        if (node.children) visit(node.children);
      });
    }
    visit(components);
    publishChanges(true);
  }
  function on(event, fn) {
    if (event === 'changes') listeners.push(fn);
    if (event === 'populate') populateListeners.push(fn);
  }
  function finishPopulate(restored) {
    publishChanges(restored);
    var wasPopulating = populating;
    populating = true;
    try { populateListeners.forEach(function (fn) { fn(); }); mountColours(); }
    finally { populating = wasPopulating; }
  }
  function textFields() {
    if (!panel || !activeRecord) return [];
    return Array.prototype.filter.call(panel.querySelectorAll('input[data-insp-input], textarea[data-insp-input]'), function (input) {
      if (input.tagName === 'INPUT' && (input.getAttribute('type') || 'text') !== 'text') return false;
      if (input.disabled || input.closest('[disabled], [readonly], [hidden], [inert]')) return false;
      for (var el = input.parentNode; el && el !== panel; el = el.parentNode) {
        if (el.tagName === 'DETAILS' && !el.hasAttribute('open')) return false;
      }
      return !input.getClientRects || input.getClientRects().length > 0;
    });
  }
  function action(name, handler) {
    actions[name] = handler;
    each(root, '[data-insp-action]', function (button) {
      if (button.getAttribute('data-insp-action') !== name) return;
      var field = button.closest('[data-insp-control]');
      var binding = field && data.bindings[field.getAttribute('data-insp-control')];
      if (!binding || binding.kind !== 'action') return;
      // X3: an action row never carries an excuse title (render.ts serves none).
      if (handler) button.removeAttribute('title');
    });
  }
  function appendChange(label, status) {
    var row = document.createElement('li');
    row.appendChild(document.createTextNode(label + ' '));
    var value = document.createElement('span');
    value.textContent = status;
    row.appendChild(value);
    changeList.appendChild(row);
  }
  function publishChanges(force) {
    var list = changes();
    var json = JSON.stringify(list);
    if (published !== json) {
      published = json;
      if (changeList) {
        changeList.textContent = '';
        list.forEach(function (change) {
          appendChange(change.label + (change.part ? ', ' + change.part : ''), 'changed');
        });
        appendChange('Everything else', 'unchanged');
        saveLabel.textContent = 'Save ' + list.length + (list.length === 1 ? ' change' : ' changes');
        noChanges.hidden = list.length > 0;
      }
    } else if (!force) return;
    listeners.forEach(function (fn) { fn(list); });
  }
  function afterTouch(session) {
    publishChanges(true);
    if (session === primary && primary.draft && typeof historyPush === 'function') draftInPlace(historyPush);
  }
  /** Takes a snapshot of the Studio's tree with the open part as it stands in the panel, also what is not collected yet. */
  function draftInPlace(snapshot, always, readOnly) {
    var ref = primary && primaryOwner === 'part' && activeRecord.question_id && typeof findRef === 'function' ? findRef(activeRecord.question_id) : null;
    if (!ref || ref.node !== activeRecord) { if (always) snapshot(); return; }
    // Studio snapshots its tree in historyPush (ui-section-studio.ts:4915).
    // Include this draft in that Undo step while retaining the canvas object
    // and its children until the ordinary select/collect commits the edit.
    // A display refresh can use the current draft without collecting widgets or recording history.
    if (readOnly && !primary.draft) { snapshot(); return; }
    if (primary.state.touched.size) ref.list[ref.index] = projectEdits(primary, activeRecord, primary.draft || edits(primary)).record;
    try { snapshot(); } finally { ref.list[ref.index] = activeRecord; }
    if (readOnly) return;
    // Keep attribution alongside the Studio's bounded history. Different
    // controls can write the same stored path in different Undo steps.
    var saved = new Map();
    opened.forEach(function (visited) { if (visited.paths.size) saved.set(visited, visited.paths); });
    historyWrites.set(lastSnapshot, saved);
    var retained = new Set(undoStack.concat(redoStack, lastSnapshot));
    historyWrites.forEach(function (_, key) { if (!retained.has(key)) historyWrites.delete(key); });
  }
  // FULL-U1: keeps — paths the clear never removes as an emptied parent (what makes the part its kind).
  function clearPaths(paths, keeps, redraw) {
    if (!primary || primaryOwner !== 'part' || !paths.length) return;
    if (lastCollected && typeof selectedNode === 'function') acceptCollected(selectedNode());
    var current = shownRecord(primary);
    if (!paths.some(function (path) { return readPath(current, path) !== undefined; })) return;

    // A reset is one ordered scratch edit. A later scalar or raw edit can set
    // the same path again, and the binder preserves loaded parents and siblings.
    var id = 'clear:' + JSON.stringify(paths);
    if (!primary.clears) primary.clears = Object.create(null);
    primary.clears[id] = { kind: 'widget', widget: id, covers: [id], owns: paths.slice() };
    if (keeps && keeps.length) primary.clears[id].keeps = keeps.slice();
    touch(state, id);
    if (lastCollected) lastCollected.touched.add(id);
    primary.draft = null;
    var shown = shownRecord(primary);
    function cleared(path) {
      return path && paths.some(function (parent) { return path === parent || path.indexOf(parent + '.') === 0; });
    }
    Object.keys(primary.bindings).forEach(function (control) {
      var binding = primary.bindings[control];
      // A widget reads its value when it is drawn. One that holds nothing but what was taken away is drawn again; one that
      // holds more keeps what is typed in it.
      if (control === redraw || binding.kind === 'scalar' && (cleared(binding.path) ||
          (binding.valueMap || []).some(function (option) { return cleared(option.path); })) ||
          binding.kind === 'widget' && binding.owns && binding.owns.length && binding.owns.every(cleared)) {
        showField(control, primary, shown);
        var pick = fields[control] && fields[control].querySelector('select[data-insp-input]');
        if (pick && pick.inspectorColours) pick.inspectorColours.sync();
      }
    });
    repaintAbsentRows(paths, primary);
    updateVisibility();
    var clearedStoredValue = paths.some(function (path) {
      return readPath(current, path) !== undefined && primary.owner.paths.has(path);
    });
    afterTouch(primary);
    markStoredRows(primary);
    if (clearedStoredValue && typeof markDirty === 'function') markDirty();
    else if (typeof emitStudioEvent === 'function') emitStudioEvent('change');
  }
  function collectRecord(record) {
    acceptCollected(record);
    if (!state || record !== activeRecord) return { record: record, changed: false };
    var result = projectEdits(primary, record, edits(primary));
    // Report edits flushed during navigation even if the current row has no touched controls.
    if (primary.owner.pendingViewEdits && !result.changed) {
      result.changed = changedPaths(primary.owner, record, result.record, primary.owner.paths).size > 0;
    }
    if (result.changed) {
      var touched = new Set();
      state.touched.forEach(function (id) {
        if (id.indexOf('unlock:') !== 0) return;
        var path = currentPath(primary, id.slice('unlock:'.length));
        if (path !== undefined) touched.add('unlock:' + path);
      });
      var row = activeRow;
      var fieldPath = Object.keys(primary.rowPaths)[0];
      if (fieldPath !== undefined) {
        var destination = currentPath(primary, fieldPath);
        var segment = primary.rowPaths[fieldPath].template.split('.').indexOf('$row');
        row = destination === undefined ? undefined : Number(destination.split('.')[segment]);
      }
      lastCollected = { record: result.record, touched: touched, row: row };
    }
    return { record: result.record, changed: result.changed };
  }
  // The edits waiting in the open panel go into this part, and the panel reads it again; its view stays open.
  function reread(record) {
    acceptCollected(record); // the copy a Save that then failed had already put in the part's place
    if (!state || !panel || primaryOwner !== 'part' || record !== activeRecord) return;
    var entryId = panel.getAttribute('data-insp-entry');
    populate(entryId, record, { owner: 'part', row: -1 });
    populate(entryId, record);
  }
  function select(node) {
    populate(resolveEntry(data.typeMap, node), node, undefined, true);
    // The page has one look-groups block (its own Save, looks-copy/studio.ts). It lives on the picked part's Style tab.
    var style = panel && panel.querySelector('[data-insp-tab="Style"]');
    var looks = document.querySelector('[data-studio-module="different-here"]');
    // Only when it is not there yet: put in again, the field being typed in would lose its place.
    if (style && looks && looks.parentNode !== style) style.appendChild(looks);
  }
  function seedNewPart(type) {
    var entry = data.entries[resolveEntry(data.typeMap, { type: type })];
    var record = {};
    if (!entry) return record;
    var fromDrawing = Object.create(null);
    var values = Object.create(null);
    entry.controls.forEach(function (control) {
      var id = control.id;
      var binding = data.bindings[id];
      if (!binding || binding.kind !== 'scalar' || !binding.seed || binding.owner !== 'part' ||
          binding.path.indexOf('props.') !== 0 || binding.path.split('.').indexOf('$row') !== -1 || !acceptsType(binding, type)) return;
      if (binding.seed === 'drawn') {
        // X1: a catalogue-default row (pruneEmpty) seeds its drawn value as before, not as its absent option.
        fromDrawing[id] = binding.pruneEmpty ? Object.assign({}, binding, { absentOption: undefined, pruneEmpty: undefined }) : binding;
        values[id] = inputValue(control.t, drawnSeeds[id], binding);
      } else writePath(record, binding.path, binding.seed.value);
    });
    var fresh = load(record, { live: false });
    Object.keys(fromDrawing).forEach(function (id) { touch(fresh, id); });
    var props = binderCollect(fresh, fromDrawing, function (id) { return values[id]; }).record.props || {};
    // C-31: the new part's catalogue Animation defaults (a part type the motion group accepts: forTypes "*").
    var motion = motionSeeds[resolveEntry(data.typeMap, { type: type })];
    if (motion) {
      if (!props.dyn || typeof props.dyn !== 'object') props.dyn = {};
      // A motion key the part's own seeds already wrote (e.g. Question group's hidden_question_appears) is kept.
      props.dyn.motion = Object.assign(cloneRecord(motion), props.dyn.motion);
    }
    // X9 (C-33 / C-31): a new picture-answers part gets the catalogue default Look written (absent draws the plain tile).
    var looks = lookSeeds[resolveEntry(data.typeMap, { type: type })];
    if (looks) {
      if (!props.dyn || typeof props.dyn !== 'object') props.dyn = {};
      Object.keys(looks).forEach(function (key) { props.dyn[key] = Object.assign({}, looks[key], props.dyn[key]); });
    }
    return props;
  }

  each(root, '[data-insp-entry]', function (el) { entries[el.getAttribute('data-insp-entry')] = el; });
  mountSourceSwitch();
  function edited(event) {
    if (event.target === sourceSwitch) return;
    var field = event.target.closest('[data-insp-control]');
    if (!field || field.flowInput || field.closest('[data-insp-entry]') !== panel || event.target.disabled || event.target.closest('[disabled]')) return;
    var id = field.getAttribute('data-insp-control');
    if (data.bindings[id] && data.bindings[id].kind === 'swap' && !field.hasAttribute('data-insp-covered-by')) {
      if (event.type === 'change' && event.target.tagName === 'SELECT') pickSwap(id, event.target.value);
      return;
    }
    if (field.writeAnswerHeight) {
      // Wait for the committed number. Even a valid prefix can become "1e".
      if (event.type !== 'change' || unfinished(event.target)) return;
      var value = event.target.value, range = data.bindings[id].number;
      if (value === '' && !numberWas) return;
      if (value !== '' && (!Number.isInteger(Number(value)) || Number(value) < range.min || Number(value) > range.max)) {
        event.target.value = numberWas;
        return;
      }
      numberWas = value;
      field.writeAnswerHeight(function () { onInput(id); });
      return;
    }
    onInput(id);
  }
  // A number box left half typed ("1e", "-") goes back to the value it had when the person came into it,
  // before anything reads it. A box emptied on purpose stays empty.
  var numberBox, numberWas, numberSession, numberMarks;
  root.addEventListener('focusin', function (event) {
    if (event.target.type !== 'number' || event.target.hasAttribute('data-account-input')) return;
    numberBox = event.target;
    numberWas = numberBox.value;
    var field = numberBox.closest('[data-insp-control]'), id = field && (field.getAttribute('data-insp-covered-by') || field.getAttribute('data-insp-control'));
    numberSession = inputSessions[id];
    numberMarks = numberSession && { touched: new Set(numberSession.state.touched), paired: Object.assign({}, numberSession.paired) };
  });
  function finishNumber(event) {
    if (event.target !== numberBox || !unfinished(numberBox)) return;
    if (event.type === 'change') event.stopPropagation();
    numberBox.value = numberWas;
    // No draft was written for an unfinished answer height.
    if (numberBox.closest('[data-insp-control]')?.writeAnswerHeight) return;
    numberBox.dispatchEvent(new Event('input', { bubbles: true }));
    // The box is as it was, so nothing in it counts as edited by this visit.
    if (!numberMarks || !numberSession.state) return;
    var touched = numberSession.state.touched;
    touched.forEach(function (id) { if (!numberMarks.touched.has(id)) { touched.delete(id); if (numberSession === primary && lastCollected) lastCollected.touched.delete(id); } });
    numberSession.paired = numberMarks.paired;
    numberSession.draft = null;
    afterTouch(numberSession);
  }
  root.addEventListener('change', finishNumber, true);
  root.addEventListener('blur', finishNumber, true); // before the box's own blur: the look panel ends its typing there
  root.addEventListener('input', edited);
  root.addEventListener('change', edited);
  var studioSave = document.getElementById('lg-section-save');
  if (studioSave) studioSave.addEventListener('click', function (event) {
    if (window.__LG_INSPECTOR__.studio && window.__LG_INSPECTOR__.studio.formChanges) return;
    // The Studio would otherwise submit a section PATCH even for an untouched rule.
    var rulePanel = primaryOwner === popupOwner && panel === entries['${EXIT_OFFER_ENTRY}'];
    if (!popupLookup && !rulePanel && !(popupRuleNotice && !popupRuleNotice.hidden)) return;
    if ((typeof dirty !== 'undefined' && dirty) || canSave()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  root.addEventListener('click', function (event) {
    if (!activeRecord || !panel || event.target.closest('[data-insp-entry]') !== panel || populating) return;
    if (event.target.closest('[data-insp-back]')) { back(); return; }
    var link = event.target.closest('[data-insp-view]');
    if (link) {
      event.preventDefault();
      openView(link.getAttribute('data-insp-view'), activeRecord, { owner: primaryOwner, row: activeRow });
      return;
    }
    var tab = event.target.closest('[data-insp-tab-btn]');
    if (tab) {
      setOtherTab(panel, tab);
      placeSourceSwitch();
      return;
    }
    var field = event.target.closest('[data-insp-control]');
    if (!field || event.target.disabled || event.target.closest('[disabled]')) return;
    var button = event.target.closest('[data-insp-option]');
    var covering = field.getAttribute('data-insp-covered-by');
    if (covering) {
      if (!inputSessions[covering]) return;
      if (button) press(field, button.getAttribute('data-insp-option'));
      onInput(covering);
      return;
    }
    var id = field.getAttribute('data-insp-control');
    if (button && data.bindings[id] && data.bindings[id].kind === 'swap') {
      pickSwap(id, button.getAttribute('data-insp-option'));
      return;
    }
    var actionButton = event.target.closest('[data-insp-action]');
    if (actionButton && data.bindings[id] && data.bindings[id].kind === 'action') {
      var handler = actions[actionButton.getAttribute('data-insp-action')];
      if (handler) {
        var ctx = controlContext(id, primaryOwner);
        ctx.record = activeRecord;
        ctx.caption = actionButton.getAttribute('data-studio-caption') || actionButton.textContent;
        handler(ctx);
      }
      return;
    }
    var session = inputSessions[id];
    if (!button || !session || !session.bindings[id] || session.bindings[id].kind !== 'scalar') return;
    if (session.bindings[id].multi) button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    else press(field, button.getAttribute('data-insp-option'));
    onInput(id);
  });
  window.__LG_INSPECTOR__ = { widget: widget, setColour: setColour, colourTools: colourTools,
    // Read only. A bad stored offset stays untouched until an arrow or Reset is pressed.
    positionOf: function (move, step, optionalAxes) {
      function valid(n) {
        return (optionalAxes && n === undefined) || (Number.isInteger(n) && Math.abs(n) <= 48 && n % step === 0);
      }
      if (move === undefined) return { x: 0, y: 0 };
      if (!move || typeof move !== 'object' || Array.isArray(move) || !valid(move.x) || !valid(move.y) ||
          Object.keys(move).some(function (key) { return key !== 'x' && key !== 'y'; })) {
        return { x: 0, y: 0, custom: true };
      }
      return { x: move.x || 0, y: move.y || 0 };
    },
    positionText: function (move, phones) {
      if (move.custom) return 'Custom (kept)';
      return move.x || move.y ? move.x + 'px across, ' + move.y + 'px down · ' +
        (phones ? 'Phones too' : 'Desktop only') : 'Not moved.';
    },
    inNestedView: function () { return views.length > 0; },
    // The plan maps both the named and exact originals to the same role and width-specific key.
    // Mark only touches older than this pick. Editing an original again cancels its mark.
    lookPicked: function (qid, role, key, controls) {
      if (primaryOwner !== 'part' || activeRecord?.question_id !== qid || !state.touched.size) return;
      var picks = state.lookPicks ||= new Map();
      for (var field of controls) {
        if (field.compound || !field.keys.includes(key) || !state.touched.has(field.id)) continue;
        if (picks.get(field.id)?.role !== role) picks.set(field.id, { role: role, keys: new Set(), count: field.keys.length });
        picks.get(field.id).keys.add(key);
      }
    },
    lookAccepted: function (qid, role, edits, pending) {
      if (primaryOwner !== 'part' || activeRecord?.question_id !== qid || views.length) return;
      state.lookPicks?.forEach(function (pick, id) {
        if (pick.role !== role) return;
        var accepted = Array.from(pick.keys).filter(function (key) { return own(edits, key) && !own(pending, key); });
        if (accepted.length === pick.count) state.touched.delete(id);
        // A preset such as card Border also clears style. Keep replaying the other keys.
        else if (accepted.length) pick.keep = { role: role, keys: accepted };
      });
    },
    draftInPlace: draftInPlace, select: select, reread: reread, populate: populate, openView: openView, back: back, onInput: onInput,
    collect: collectRecord, clearPaths: clearPaths, records: records, openPopupRule: openPopupRule,
    collectOwners: collectOwners, saveOwners: saveOwners, notePress: notePress, unread: unread, saving: function () { return saveQueue; }, enqueue: enqueue, overtake: overtake,
    seedNewPart: seedNewPart, changes: changes, canSave: canSave, on: on,
    refreshChanges: publishChanges, acceptSavedParts: acceptSavedParts,
    action: action, readonly: readonly, partRows: partRows, textFields: textFields, showSources: showSources, sourceOf: sourceOf, onlyWayOn: onlyWayOn,
    showAlignmentInRow: showAlignmentInRow };
  // existing-funnels › When you save: Save runs the page's own guarded save (the Studio's
  // Save button, so before-save and its save body apply unchanged); Undo is the Studio's undo.
  action('${EXISTING_SAVE_ACTION}', function (ctx) {
    var inspector = window.__LG_INSPECTOR__;
    var studio = ctx.studio || inspector.studio;
    if (ctx.caption === 'Undo') {
      if (studio && typeof studio.undo === 'function') studio.undo();
      return;
    }
    var studioSave = document.getElementById('lg-section-save');
    if (studioSave) studioSave.click();
    else if (typeof inspector.hostSave === 'function') inspector.hostSave();
  });
  // The child questions have separate answer keys and requirements.
  readonly('Each question has its own — set it in Questions in this group', function (record, ctx) {
    var questions = record.children || [];
    if (!questions.length) return 'Add a question in Questions in this group.';
    var required = ctx.controlId.endsWith('/must-be-answered');
    return questions.map(function (question, index) {
      var props = question.props || {};
      var label = props.label || question.question_id;
      if (inspector.studio) {
        var entry = data.entries[resolveEntry(data.typeMap, question)];
        label = props.label || props.dyn && props.dyn.name || props.title || entry && entry.name || 'Question ' + (index + 1);
      }
      var conditional = (question.props && question.props.requiredWhen) || (record.props && record.props.requiredWhen);
      var status = conditional ? 'Conditional' : question.required ? 'Required' : 'Optional';
      return label + ': ' + (required ? status : question.internal_field || 'No saved answer');
    }).join(' · ');
  });
  var whatYouSeeRows = ${jsonForScriptTag(whatYouSee)};
  readonly('${EXISTING_WHAT_YOU_SEE}', function () { return { rows: whatYouSeeRows }; });
  ${publishFieldsScript}
  ${widgetClientTable(!!lazyWidgetsUrl)}
  ${lazyWidgetsLoader(lazyWidgetsUrl)}
  ${numberRangeScript}
  ${offerFieldsScript()}
  if (initialPopupRule) Promise.resolve().then(function () {
    if (initialPopupRule) popupRuleNotFound();
  });
}());`;
}

// FULL-FD / FULL-FK (ruling C-25): the full-editor widgets of the served Studio page. The page loads the chunk file
// (GET /inspector-widgets.<hash>.js, adapter.ts lazyWidgetChunkFile) with a <script src> just before this script; it
// stores the chunk's code in window.__LG_INSPECTOR_WIDGETS__, which runs here, inside this closure, at the place the
// inline widgets run — so every widget is registered before any panel renders. Only if that file did not load (a
// failed request) does the page fetch the same URL and draw the open panel again once it has run.
// Without a URL it declares an empty list, so the inline page behaves exactly as before.
function lazyWidgetsLoader(url: string | undefined): string {
  if (!url) return `function loadLazyWidgets() {}
  var lazyWidgetIds = [];`;
  return `var lazyWidgetIds = data.lazyWidgetIds;
  var lazyWidgetsLoad = null;
  function runLazyWidgets(lgLazyWidgetCode) {
    // Direct eval: the chunk's widgets register in this closure, exactly as the inline ones do.
    eval(lgLazyWidgetCode);
    lazyWidgetIds = [];
  }
  function loadLazyWidgets() {
    if (lazyWidgetsLoad || !lazyWidgetIds.length || typeof fetch !== 'function') return lazyWidgetsLoad;
    lazyWidgetsLoad = fetch(lgUrl, { credentials: 'same-origin' }).then(function (reply) {
      if (!reply.ok) throw new Error('HTTP ' + reply.status);
      return reply.text();
    }).then(function (file) {
      var holder = {};
      new Function('window', file)(holder);
      runLazyWidgets(holder.${LAZY_WIDGETS_GLOBAL});
      if (panel && activeRecord) populate(panel.getAttribute('data-insp-entry'), activeRecord, { owner: primaryOwner, row: activeRow });
    });
    lazyWidgetsLoad.catch(function (error) {
      lazyWidgetsLoad = null;
      console.error('Inspector widgets could not be loaded', error);
    });
    return lazyWidgetsLoad;
  }
  var lazyWidgetCode = window.${LAZY_WIDGETS_GLOBAL};
  if (typeof lazyWidgetCode === 'string') {
    try { delete window.${LAZY_WIDGETS_GLOBAL}; } catch (e) { window.${LAZY_WIDGETS_GLOBAL} = undefined; }
    runLazyWidgets(lazyWidgetCode);
  } else loadLazyWidgets();
  lazyWidgetCode = null;`;
}

// X11 (R13 speed): the served page's #lg-inspector-bootstrap is empty; the widget chunk file (run just before this
// script) fills it with the same JSON text (adapter.ts chunkBuild). Only if that file did not run (a failed request)
// is the same file read once, synchronously, and run as the page would have; its widgets then run from it too
// (lazyWidgetsLoader), so nothing is fetched twice.
function lazyBootstrapFill(url: string | undefined): string {
  return url ? `
  var lgUrl = ${jsonForScriptTag(url)}, lgX;
  if (!boot.textContent) lgX = new XMLHttpRequest(), lgX.open('GET', lgUrl, false), lgX.send(), new Function(lgX.responseText)();` : "";
}

// One bootstrap per set of registered widgets for the chunk file (the catalogue, spec bindings and type maps are static).
let servedBootstrapMemo: { widgets: readonly InspectorWidgetDef[]; json: string } | undefined;
function servedBootstrapJson(): string {
  const widgets = registeredWidgets();
  if (!servedBootstrapMemo || !sameItems(servedBootstrapMemo.widgets, widgets)) {
    servedBootstrapMemo = { widgets: widgets.slice(), json: inspectorBootstrapJson() };
  }
  return servedBootstrapMemo.json;
}
provideChunkBootstrap(servedBootstrapJson);

// CR-S8-4: with the design the Studio canvas draws with no Preview theme (the chunk file's JSON, one for every page).
export function inspectorBootstrapJson(): string {
  return bootstrapJsonFor(getFunnelDesign(null));
}

/** W28: the look keys each of a part's preset controls draws, per role, with the rivals that would win over them (dropUnmatchedLook
 *  in the client: picking the default takes both out). A kind of text with an element of its own (role_by_node) has its own
 *  entry, "<control>@<kind>". */
function presetLooks(): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const row of MAP_ROWS) {
    if (row.kind !== "look" || row.look_kind !== "preset" || row.binding?.kind !== "scalar" || row.binding.owner !== "part") continue;
    const keysOf = (at: typeof row) => Object.fromEntries(rowRoles(at).map(role => [role, rowKeys(at, role).flatMap(key => [key, ...exclusivePartners(key)])]));
    out[row.control] = { ...out[row.control], ...keysOf(row) };
    for (const kind of Object.keys(row.role_by_node ?? {})) out[`${row.control}@${kind}`] = keysOf(rowFor(row, { type: "TextBlock", props: { role: kind } }));
  }
  return out;
}

/** The named choices of a part whose options are one number or one colour each, with the exact field beside them: one stored value. */
function pairs(): { name: string; exact: string; role: string; key: string; px: Record<string, number | string> }[] {
  const part = MAP_ROWS.filter(row => row.kind === "look" && row.binding?.owner === "part" && row.binding.kind === "scalar" && row.look.length === 1);
  return part.filter(row => row.look_kind === "value" && row.factor === undefined).flatMap(exact => part.flatMap(name => {
    const key = name.look[0]!, px: Record<string, number | string> = {};
    if (name.look_kind !== "preset" || name.entry !== exact.entry || name.role !== exact.role || key !== exact.look[0]) return [];
    for (const { option, stored } of name.binding.valueMap) {
      const value = name.options[String(stored)]?.[key];
      if (typeof value !== "number" && !(typeof value === "string" && /colour$/.test(key))) return [];
      px[option] = value;
    }
    return [{ name: name.control, exact: exact.control, role: name.role, key, px }];
  }));
}

// CR-S8-4: resolved for one design, so the JSON (which drops functions) carries each byDesign label as a string.
function bootstrapJsonFor(design: EffectiveDesign): string {
  const specBindings = bindingsForDesign(mergedBindings(), design);
  const anchors = valueAnchorBindings(specBindings);
  const text = MAP_ROWS.find(row => row.entry === "part-text" && row.role_by_node)!;
  const entries = Object.fromEntries(CATALOGUE.map(entry => [entry.id, {
    name: entry.name,
    tabs: entry.tabs,
    controls: flattenControls(entry.controls)
      .concat(entry.id === "part-older" ? [olderShowWhen] : [])
      .map(({ id, t, label, options }) => ({ id, t, label, options: options ?? [] }))
      // The hidden value store is named like the catalogue's own row in "Changes".
      .concat(anchors[entry.id + VALUE_ANCHOR_SUFFIX] ? [{ id: entry.id + VALUE_ANCHOR_SUFFIX, t: "group", label: "Values from answers", options: [] }] : []),
  }]));
  const widgets = inspectorWidgets().map(({ id, owns, source }) => ({
    id, owns, kind: source.kind,
    ...(source.kind === "legacy-dom" && { selector: source.selector }),
    ...(source.kind === "dyn-group" && { groupKey: source.groupKey }),
  }));
  return jsonForScriptTag({ entries, bindings: Object.assign(Object.create(null), specBindings, anchors), typeMap: mergedTypeMap(), widgets,
    lazyWidgetIds: registeredWidgets().filter(isLazyWidget).map(def => def.id),
    textRoles: { role: text.role, kinds: text.role_by_node },
    presetLooks: presetLooks(), pairs: pairs(), frameLooks: MAP_ROWS.flatMap(row => clearedByNull(row) ?? []) });
}

export function entryForNode(
  node: { type: string; props?: Record<string, unknown> },
  ctx: { popupRule?: string } = {},
): string | null {
  return ctx.popupRule ? EXIT_OFFER_ENTRY : resolveEntry(mergedTypeMap(), node);
}

interface StdForm {
  t: CatalogueControl["t"];
  options?: readonly string[];
  binding: Exclude<Binding, WidgetBinding> | Omit<WidgetBinding, "covers">;
}

function stdChips(path: string, key: string, absentOption: string, choices: Readonly<Record<string, string>>,
  forTypes?: readonly string[]): StdForm {
  const valueMap = Object.entries(choices).map(([option, stored]) => ({ option, stored }));
  return {
    t: "chips",
    options: [absentOption, ...Object.keys(choices)],
    binding: { kind: "scalar", owner: "part", path, key, valueMap, absentOption, ...(forTypes && { forTypes }) },
  };
}

function withClears(form: StdForm, clears: Readonly<Record<string, readonly string[]>>): StdForm {
  return form.binding.kind === "scalar" ? { ...form, binding: { ...form.binding, clears } } : form;
}

export function std(entryId: string): Readonly<Record<ControlId, Binding>> {
  // Like allControlsOf, this runs while specs load, before the full inspector
  // catalogue exists. mergedBindings adds the full inspector's extra controls.
  const entry = generatedCatalogue.find(item => item.id === entryId);
  if (!entry || entry.kind !== "part" || entry.readOnly || entry.inside) return {};

  // Specs spread std() during the engine/spec import cycle. Build the forms at call time.
  const timeline = { kind: "widget", widget: "timeline", owns: ["props.dyn.motion"] } as const;
  const forms: Readonly<Record<string, StdForm>> = {
    "Part id": { t: "text", binding: { kind: "readonly", source: "computed", describe: "question_id" } },
    "Raw part data": {
      t: "btns", options: ["View", "Edit raw data…"],
      binding: { kind: "widget", widget: "advanced", owns: ["props", "layout", "conditional"] },
    },
    // content-schema.ts:2473–2485 and ui-section-studio.ts:12091–12098.
    "Width in its row": stdChips("layout.width", "existing:layout.width", "Auto", {
      Small: "s", Medium: "m", Large: "l", Full: "full",
    }),
    "Fine-tune position (up to 48 px each way)": {
      t: "btns", options: ["← 4 px", "→ 4 px", "↑ 4 px", "↓ 4 px", "Reset"],
      binding: { kind: "action", action: "nudge" },
    },
    // dynamic/l3/options.ts:457–462 limits this option to containers. None removes the whole group: the l3 validator
    // refuses an empty pull_up ("Choose a spacing step"), so clearing only .step would leave a section Save refuses.
    "Pull up over the part above": withClears(stdChips("props.dyn.pull_up.step", "existing:props.dyn.pull_up.step", "None", {
      Small: "sm", Medium: "md", Large: "lg",
    }, L3_CONTAINER_TYPES), { None: ["props.dyn.pull_up"] }),
    "Space above and below (overrides the section gap)": stdChips("props.dyn.spacing.space_above_below",
      "K6a-01", "Section gap", { None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" }),
    "How it appears": { t: "chips", options: ["Funnel default", "None", "Fade up",
      ...(entryId === "part-create-account" ? [] : ["Fade down"]), "Slide in", "Pop"], binding: timeline },
    "Starts": {
      t: "chips", options: ["With the section timing", "When the part above finishes", "When scrolled into view"],
      binding: timeline,
    },
    "Extra wait before it starts": { t: "num", binding: timeline },
    "Pulse period": { t: "num", binding: timeline },
    "Keeps drawing attention": { t: "chips", options: ["No", "Pulse", "Shine", "Float"], binding: timeline },
    "Show when": { t: "rule", binding: { kind: "widget", widget: "rules", owns: ["conditional"], config: { use: "show-when" } } }, // contract ENGINE-EXT C7, L3-08
    "Name in reports": {
      t: "text",
      // Studio clears a blank Analytics label (ui-section-studio.ts:10378–10380, 10423).
      binding: { kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
        absentOption: "", lock: { fields: ["question_key"], when: "live" } },
    },
  };

  const bindings: Record<ControlId, Binding> = {};
  const motionIds: ControlId[] = [];
  for (const control of flattenControls(entry.controls)) {
    // S0 mechanism hooks (spec/std/<Mxx>.ts) first: a hook that binds a control wins over the standard form (R6 M05:
    // the containers-only "Pull up over the part above" form on GetApp, InPageProgress, PlanStages, Rating, Story, Timer).
    let hooked: Binding | undefined;
    for (const hook of [stdM01, stdM02, stdM03, stdM04, stdM05, stdM06, stdM07, stdM08]) {
      hooked = hook(entryId, control);
      if (hooked) break;
    }
    if (hooked) { bindings[control.id] = hooked; continue; }
    bindStdForm(control);
  }
  if (motionIds.length) bindings[motionIds[0]!] = { ...timeline, covers: motionIds };
  return bindings;

  function bindStdForm(control: CatalogueControl): boolean {
    const form = forms[control.label];
    if (!form || form.t !== control.t) return false;
    const options = form.options ?? [];
    const drawnOptions = control.options ?? [];
    if (options.length !== drawnOptions.length || !options.every((label, i) => label === drawnOptions[i]!.label)) return false;
    const binding = form.binding;
    if (binding.kind === "scalar" && !binding.key.startsWith("existing:") &&
        !ALL_KEYS.some(key => key.id === binding.key && key.record === binding.owner && key.path === binding.path)) return false;
    if (binding.kind === "scalar" && binding.path.startsWith("props.dyn.")) {
      // The section save path checks the group's forTypes and calls validate(value, node).
      // A shared binding must accept every offered value on every type it covers.
      ensureDynamicRegistered();
      const [, , groupKey, ...fields] = binding.path.split(".");
      const group = dynOptionGroups().find(def => def.key === groupKey);
      if (!group || !binding.valueMap?.length) return false;
      const types = [...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(def => def.type)];
      const values = binding.valueMap.map(({ stored }) =>
        fields.reduceRight<unknown>((value, field) => ({ [field]: value }), stored));
      const intendedTypes = binding.forTypes ?? types;
      const accepted = intendedTypes.every(type => types.includes(type) &&
        (group.forTypes === "*" || group.forTypes.includes(type)) &&
        values.every(value => group.validate(value, { type, props: { dyn: { [group.key]: value } } }).length === 0));
      if (!intendedTypes.length || !accepted) return false;
    }
    if (binding === timeline) motionIds.push(control.id);
    else bindings[control.id] = binding.kind === "widget" ? { ...binding, covers: [control.id] } : binding;
    return true;
  }
}

// Specs call this during the import cycle, before esbuild initializes its name helper.
export function allControlsOf(entries: readonly string[]): ControlId[] {
  const ids: ControlId[] = [];
  for (const entry of generatedCatalogue) {
    if (!entries.includes(entry.id)) continue;
    for (const control of flattenControls(entry.controls)) {
      if (control.t !== "group" && control.t !== "note") ids.push(control.id);
    }
  }
  return ids;
}
