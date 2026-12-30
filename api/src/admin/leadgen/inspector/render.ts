import { NUMBER_BOX_ATTRS, PRICE_ABOVE_ZERO, PRICE_BOX_ATTRS } from "../box-limits";
import { partCaptions } from "./part-captions";
import { inspectorLayoutScript, inspectorLayoutStyles } from "./layout";
import { lookPanelStyles } from "../look-panel/style";
import { FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS } from "../../../public/leadgen/designs/theme";
import { FUNNEL_LOOK_HEADING, RESET_CAPTION, USE_CAPTION } from "../../../public/leadgen/dynamic/r6-m02/words";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { followsTemplate } from "../../../public/leadgen/look/write-through";
import { escapeHtml } from "../../templates/layout";
import { CATALOGUE } from "./motion-catalogue";
import { SPEC_FILES } from "./spec";
import { questionAnswersLinks } from "./spec/parts-questions";
import type { Binding, CatalogueControl, CatalogueEntry, CatalogueOption, ControlId, ScalarBinding } from "./types";

// These fragments are authored artwork in the compiled catalogue. Record data,
// option labels and arbitrary HTML passed to renderControl never become markup.
const drawingHtml = new Set<string>();
function collectDrawings(controls: readonly CatalogueControl[]): void {
  for (const control of controls) {
    if (control.t === "pics") {
      for (const option of control.options ?? []) {
        if (option.html) drawingHtml.add(option.html);
      }
    }
    if (control.items) collectDrawings(control.items);
  }
}
for (const entry of CATALOGUE) collectDrawings(entry.controls);

function pictureDrawing(option: CatalogueOption): string {
  let art = "";
  if (option.m) {
    // catalogue/index.html's pics renderer draws these children inside each mini.
    art = option.m.split(/\s+/).filter(name => /^m-[a-z0-9]+$/.test(name)).map(name => {
      let inside = "";
      if (/^m-(row|col|g2|g3|g4|radio|dots|steps|num|seg)$/.test(name)) {
        inside = "<span></span>".repeat(name === "m-g2" || name === "m-g4" ? 4 : 3);
      } else if (name === "m-bl") {
        inside = "link";
      }
      return `<span class="m ${name}">${inside}</span>`;
    }).join("");
  } else if (option.html && drawingHtml.has(option.html)) {
    art = option.html;
  }
  return `<span data-insp-drawing aria-hidden="true">${art}</span>`;
}

// These catalogue rows illustrate choices supplied by a record (answers,
// plans, screens, offers, etc.). Only their fixed choices belong in an empty
// shell. A bound picker supplies its own option labels from the binding.
const fixedChoicesInRecordPickers: ReadonlyMap<string, readonly string[]> = new Map([
  ["part-button/style/width", []],
  ["part-choice/action/only-after-these-answers", []],
  ["part-picture-answers/action/only-after-these-answers", []],
  ["part-multi-select/action/only-after-these-answers", []],
  ["part-yes-no/action/only-after-these-answers", []],
  ["part-dropdown/action/only-after-these-answers", ["Any answer"]],
  ["part-car/action/only-after-these-answers", ["Any make"]],
  ["part-plan-cards/content/picked-first", []],
  ["part-plan-cards/content/most-popular", ["None"]],
  ["part-exit-offer/action/on-screens", []],
  ["fn-popups/where-and-how-often/on-screens", []],
  ["fn-board/name/verticals", []],
  ["fn-add-part/from-the-library/vertical", ["All"]],
  ["fn-ai-pictures/create/how-many", ["One picture", "One for each answer"]],
  ["scr-answer-offer-map/mapping/offers-on-this-section", []],
  ["scr-event-plan/cell/only-on-these-screens", ["Any screen"]],
  ["scr-event-plan/cell/only-for-these-pop-ups", ["Any pop-up"]],
  ["scr-event-plan/cell/parts", ["Any part"]],
  ["scr-lead-offer/what-it-sends/last-test", ["Passed", "Failed", "Not tested"]],
  ["scr-traffic-split/who-goes-where/bucket/total", []],
]);

// Also embedded in the Inspector. A catalogue caption may itself contain " + ".
export function multiChoiceLabels(value: unknown, options: readonly string[]): string[] {
  if (typeof value !== "string" || !value) return [];
  var separator = " + ";
  var remaining = value;
  var labels: string[] = [];
  while (remaining) {
    var boundary = remaining.indexOf(separator);
    var label = boundary < 0 ? remaining : remaining.slice(0, boundary);
    for (var i = 0; i < options.length; i++) {
      var option = options[i]!;
      if (option.length > label.length && (remaining === option || remaining.indexOf(option + separator) === 0)) label = option;
    }
    labels.push(label);
    remaining = remaining.slice(label.length + separator.length);
  }
  return labels;
}

function orderedChoices(drawn: readonly CatalogueOption[], labels: string[]): CatalogueOption[] {
  const remaining = new Set(labels);
  const choices = drawn.filter(option => remaining.has(option.label));
  for (const choice of choices) remaining.delete(choice.label);
  for (const label of remaining) choices.push({ label, isNew: false });
  return choices;
}

/** The extra choice of a frame setting whose own choices include one without a look value: takes the pick back. The same
 *  words are read in binder.ts, engine.ts and screens-theme.ts (test: dyn-look-b1-kept-choice). */
export const FOLLOW_TEMPLATE = "Follow the template";
const followRows: ReadonlySet<string> = new Set(MAP_ROWS.filter(followsTemplate).map(row => row.control));

function choiceOptions(control: CatalogueControl, binding: Binding | undefined): readonly CatalogueOption[] {
  const options = control.options ?? [];
  if (binding?.kind === "swap") {
    return orderedChoices(options, [...binding.options.map(entry => entry.option), ...binding.unavailable ?? []]);
  }
  if (control.id === "part-card/style/corners" && binding?.kind === "scalar") {
    return orderedChoices(options, [binding.absentOption!, ...binding.valueMap!.map(item => item.option)]);
  }
  const fixed = fixedChoicesInRecordPickers.get(control.id);
  if (!fixed) return options;
  if (binding?.kind === "scalar") {
    const picks = binding.valueMap?.map(entry => entry.option) ?? [];
    if (binding.absentOption !== undefined) picks.push(binding.absentOption);
    if (binding.multi) {
      const drawn = options.map(option => option.label);
      return orderedChoices(options, picks.flatMap(pick => multiChoiceLabels(pick, drawn)));
    }
    return Array.from(new Set(picks), label => ({ label, isNew: false }));
  }
  return fixed.map(label => ({ label, isNew: false }));
}

// The remaining captions in these action rows are already record-independent.
const fixedActionCaptions: ReadonlyMap<string, readonly string[]> = new Map([
  ["fn-board/funnel/look", ["Theme ›", "Page frame ›"]],
  ["existing-funnels/when-you-save/save", ["Save changes"]],
  ["fn-ai-pictures/create/btns-9", ["Create pictures"]],
  ["fn-ai-pictures/results/btns-2", ["Use all"]],
  ["scr-event-plan/copy/btns-4", ["Copy these cells"]],
]);

function actionCaptions(control: CatalogueControl): string[] {
  const fixed = fixedActionCaptions.get(control.id);
  return (control.options ?? []).map((option, index) => fixed?.[index] ?? option.label);
}

function inheritedColour(binding: ScalarBinding): string | undefined {
  if (binding.path.endsWith(".unit_colour")) return "text";
  if (binding.path.endsWith(".discount_save_colour")) return "error";
  // Studio's OVERRIDE_BACKING_ROLE (ui-section-studio.ts:5193).
  if (binding.path === "design_overrides.buttonBackground") return "button_primary_bg";
  if (binding.path === "design_overrides.buttonText") return "button_primary_text";
  const name = binding.absentOption?.replace(/^Theme:\s*/i, "");
  if (name && name !== "Funnel default") {
    // The catalogue's Theme · Colours panel names these three roles more briefly.
    if (name === "Brand") return "brand_primary";
    if (name === "Page") return "page_background";
    if (name === "Cards and pop-ups") return "card_background";
    return FUNNEL_TOKEN_ROLES.find(role => role === name || FUNNEL_TOKEN_ROLE_LABELS[role] === name);
  }
}

function selectOptions(control: CatalogueControl, source: Binding | undefined, covered: boolean): string {
  const binding = source?.kind === "scalar" ? source : undefined;
  if (!binding && source?.kind !== "swap" && !covered) return "";
  const options = new Map<string, { label: string; colour?: string }>();
  if (source?.kind === "swap") {
    for (const { label } of choiceOptions(control, source)) options.set(label, { label });
  } else if (binding?.valueMap) {
    for (const { option, stored } of binding.valueMap) {
      options.set(option, { label: option, colour: typeof stored === "string" ? stored : undefined });
    }
  } else if (control.t === "color") {
    for (const role of FUNNEL_TOKEN_ROLES) options.set(role, { label: FUNNEL_TOKEN_ROLE_LABELS[role], colour: role });
  } else {
    for (const option of control.options ?? []) options.set(option.label, { label: option.label });
  }
  if (binding?.absentOption !== undefined && !options.has(binding.absentOption)) {
    options.set(binding.absentOption, { label: binding.absentOption });
  }
  return Array.from(options, ([value, { label, colour }]) => {
    const swatch = control.t === "color" ? colour ?? (binding && value === binding.absentOption ? inheritedColour(binding) : undefined) : undefined;
    const role = swatch ? ` data-insp-colour="${escapeHtml(swatch)}"` : "";
    return `<option value="${escapeHtml(value)}"${role}${value === binding?.absentOption ? " data-insp-absent selected" : ""}>${escapeHtml(label)}</option>`;
  }).join("");
}

// Catalogue labels include parenthetical author notes. Store keys, option
// values and action captions stay unchanged when shortening the field name.
const shortLabels: Record<string, string> = {
  "Look for the whole funnel": FUNNEL_LOOK_HEADING,
  "Show (today’s status and type filters, as chips)": "Show",
  "Count this screen in the progress (same as this screen being in a progress step)": "Include in progress",
  "Keep on top while scrolling (this screen overrides the funnel’s \"Stays on top\")": "Keep on top",
  "Readability check (every text on its background)": "Readability",
  "Warn me while I pick a colour (same check as the publish check)": "Check colours as I edit",
  "Parts, in order (drag here or in the outline)": "Parts",
  "Answers per row on this section": "Answers per row",
  "Gap between answers on this section": "Gap between answers",
  "Show this section when": "Show when",
  "Wait after the button appears": "Button wait",
  "When to move on": "Move on",
  "When the visual finishes": "Then",
  "Screen timeline (read-only)": "Screen timeline",
  "Show where each setting comes from (theme, template or the part)": "Show setting sources",
  "Button fills while it waits; a tap skips the wait": "Fill until tapped",
  "Build checklist (in the funnel editor’s top bar; reads the publish check)": "Build checklist",
  "Brand name (from site settings; override here)": "Brand name",
  "Screen counter (today’s progress counter, shown in the header)": "Screen counter",
  "Trust strip (logos from Site settings, or this funnel)": "Trust logos",
  "Start fresh (clear saved progress, answers and timers)": "Reset progress, answers & timers",
  "Send a Facebook event on every click of this offer": "Facebook event per click",
  "Value list (opens from \"Open the value list\")": "Value list",
  "This version uses split (set in Funnel settings, read-only here)": "Current split",
  "Advanced: a link of your own (straight away only)": "Immediate redirect link",
  "If the visitor’s answers match (all of these)": "Match all answers",
  "Also show fixed-price offers next to the winner": "Include fixed-price offers",
  "What Allstate receives": "What the partner receives",
};

function renderFieldBody(control: CatalogueControl, binding: Binding | undefined, disabled: string, covered: boolean): string {
  const type = control.t;
  if (binding?.kind === "widget" || type === "table" || type === "list" || type === "rule") {
    const widget = binding?.kind === "widget" ? binding.widget : "";
    let body = "";
    if (type === "rule" && widget === "rules" && control.label === "Show when") {
      body = '<output data-insp-rule-summary>Always</output>';
    } else if ((!binding || binding.kind === "readonly") && type === "table") {
      // The other columns in this table are the section's mapped offer names.
      const columns = control.id === "part-answers-table/action/where-each-answer-goes" ? ["Answer"] : control.cols ?? [];
      const headers = columns.map(col => `<th scope="col">${escapeHtml(col)}</th>`).join("");
      body = binding?.kind === "readonly" && binding.describe === "older-summary"
        ? '<table data-older-types><tbody></tbody></table>'
        : `<table><thead><tr>${headers}</tr></thead><tbody></tbody></table>`;
    } else if ((!binding || binding.kind === "readonly") && type === "list") {
      body = "<ul></ul>";
    }
    return `<div data-insp-widget-slot="${escapeHtml(widget)}" data-insp-covers="${escapeHtml(control.id)}">${body}</div>`;
  }
  if (binding?.kind === "link") return "";

  const label = escapeHtml(control.id.endsWith("/tap-outside-closes-the-pop-up") ? "Tap outside closes" : control.label);
  const input = `data-insp-input aria-label="${label}"${disabled}`;
  const hint = !disabled && control.placeholder !== undefined ? ` placeholder="${escapeHtml(control.placeholder)}"` : "";
  const absent = binding?.kind === "scalar" ? binding.absentOption ?? "" : "";
  switch (type) {
    case "text": {
      const suffix = control.suffix ? ` <span class="form-help">${escapeHtml(control.suffix)}</span>` : "";
      const partId = binding?.kind === "readonly" && !binding.path && (!binding.owner || binding.owner === "part")
        && binding.source === "computed" && binding.describe === "question_id"
        ? " data-insp-record-id" : "";
      return `<input class="form-input" type="text" ${input}${partId} value="${escapeHtml(absent)}"${hint}>${suffix}`;
    }
    case "num": {
      const unit = control.unit ? ` <span class="form-help">${escapeHtml(control.unit)}</span>` : "";
      const value = absent && Number.isFinite(Number(absent)) ? escapeHtml(absent) : "";
      const box = binding?.kind === "scalar" && binding.price === "number"
        ? `${NUMBER_BOX_ATTRS} data-number-min="${binding.number?.min}" data-number-max="${binding.number?.max}" ${input}`
        : binding?.kind === "scalar" && binding.price ? `${PRICE_BOX_ATTRS} ${PRICE_ABOVE_ZERO} ${input}` : `type="number" ${input} step="any"`;
      return `<input class="form-input" ${box} value="${value}"${hint}>${unit}`;
    }
    case "area":
      return `<textarea class="form-input" ${input}${hint}>${escapeHtml(absent)}</textarea>`;
    case "select":
    case "color": {
      const unmapped = binding?.kind === "scalar" && !binding.valueMap
        ? ` data-insp-unmapped-path="${escapeHtml(binding.path)}"` : "";
      const fixed = unmapped && (type === "color" || control.options?.length) ? " data-insp-fixed-options" : "";
      const inherited = type === "color" && binding?.kind === "scalar" ? inheritedColour(binding) : undefined;
      const fallback = inherited ? ` data-insp-inherited-colour="${escapeHtml(inherited)}"` : "";
      const select = `<select class="form-select" ${input}${unmapped}${fixed}${fallback}>${selectOptions(control, binding, covered)}</select>`;
      return type === "color" ? `<div class="lg-insp-colour"><i data-insp-swatch aria-hidden="true"></i>${select}</div>` : select;
    }
    case "toggle": {
      // Match inputValue in engine.ts: an unmapped boolean represents absentOption.
      // Only infer on when the two positions have distinct binding meanings.
      let defaultOn = "";
      if (binding?.kind === "scalar" && !binding.presence && binding.absentOption !== undefined && binding.valueMap) {
        const on = binding.valueMap.find(item => item.stored === true)?.option ?? binding.absentOption;
        const off = binding.valueMap.find(item => item.stored === false)?.option ?? binding.absentOption;
        if (on === binding.absentOption && off !== binding.absentOption) {
          defaultOn = ` checked data-insp-default-on-path="${escapeHtml(binding.path)}"`;
        }
      }
      return `<label class="lg-insp-toggle"><input type="checkbox" role="switch" ${input}${defaultOn}><span class="form-label">${label}</span></label>`;
    }
    case "chips":
    case "pics": {
      const choices = [...choiceOptions(control, binding),
        ...(binding?.kind === "scalar" && followRows.has(control.id) ? [{ label: FOLLOW_TEMPLATE, isNew: true }] : [])];
      const absentLabels = binding?.kind === "scalar" && binding.absentOption !== undefined
        ? (binding.multi ? multiChoiceLabels(binding.absentOption, choices.map(option => option.label)) : [binding.absentOption]) : [];
      const buttons = choices.map(option => {
        const text = escapeHtml(option.label);
        const drawing = type === "pics" ? pictureDrawing(option) : "";
        const pressed = absentLabels.includes(option.label);
        // X3: no hover excuse in the served html; the engine's action() wires the click (engine.ts action).
        const action = binding?.kind === "action" ? ` data-insp-action="${escapeHtml(binding.action)}"` : "";
        const missing = (binding?.kind === "scalar" || binding?.kind === "swap") && binding.unavailable?.includes(option.label)
          ? ' disabled title="Not available yet" data-insp-option-unavailable' : disabled;
        return `<button type="button" data-insp-option="${text}" aria-label="${text}" aria-pressed="${pressed}"${action}${missing}>${drawing}${text}</button>`;
      }).join("");
      const several = binding?.kind === "scalar" && binding.multi ? " data-insp-several" : "";
      return `<div class="studio-segmented lg-insp-${type}" role="group" aria-label="${label}"${several}>${buttons}</div>`;
    }
    case "btns": {
      const funnelLook = binding?.kind === "action" && binding.action === "look-funnel-default";
      const buttons = (funnelLook ? [USE_CAPTION, RESET_CAPTION] : actionCaptions(control)).map(caption => {
        let action = binding?.kind === "action" ? binding.action : caption;
        if (action === "look-save" && caption === "Apply a saved look") action = "look-apply";
        if (action === "look-funnel-default" && caption === RESET_CAPTION) action = "look-funnel-reset";
        return `<button type="button" data-insp-action="${escapeHtml(action)}"${disabled}>${escapeHtml(caption)}</button>`;
      }).join("");
      return `<div class="lg-insp-buttons">${buttons}</div>`;
    }
    case "group":
    case "note":
      return "";
  }
}

export function createControlRenderer(bindings: Readonly<Record<ControlId, Binding>> =
  Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings))) {
  const coveredBy = new Map<ControlId, ControlId>();
  // X1 (review M2, ruling C-15): a covered row that is the same stored field as its widget's own row (config.sameField)
  // is not drawn a second time; the widget's row is the one control.
  const sameField = new Set<ControlId>();
  for (const [id, binding] of Object.entries(bindings)) {
    if (binding.kind !== "widget") continue;
    for (const controlId of binding.covers) {
      if (controlId !== id) coveredBy.set(controlId, id);
    }
    const same = binding.config?.sameField;
    if (Array.isArray(same)) for (const controlId of same) if (controlId !== id && binding.covers.includes(controlId)) sameField.add(controlId);
  }
  return function render(control: CatalogueControl): string {
    // WI-03: the two switches that mark the canvas are drawn by the developer page, in no panel.
    if (/^part-answers-table\/style\/show-.*-editor-only$/.test(control.id)) return "";
    if (control.t !== "group") {
      const binding = bindings[control.id];
      const row = renderControlRow(control, binding, coveredBy.get(control.id), binding?.kind === "link" ? undefined : questionAnswersLinks[control.id]);
      return sameField.has(control.id) ? row.replace(/^<div /, "<div hidden data-insp-same-field ") : row;
    }
    const children = (control.items ?? []).map(render).join("");
    return `<details class="lg-insp-group" data-insp-group="${escapeHtml(control.id)}"${control.open ? " open" : ""}><summary>${escapeHtml(control.label)}</summary>${children}</details>`;
  };
}

export function renderControl(
  control: CatalogueControl, binding: Binding | undefined, coveredBy: ControlId | undefined = undefined,
): string {
  return renderControlRow(control, binding, coveredBy);
}

// M08: a LinkBinding `to` of "follow:<kind>" is a link that follows the funnel being edited. The server draws it with
// a working fallback (the list page of that kind); the inspector client (widgets/r6/m08.ts) points it at the funnel's
// own target once it knows the funnel: its quote_id, or on the Sections list path the funnels that use the section,
// one link per funnel. "auction-rules" = the eligibility and redirect rules of the funnel's selected auction
// (today's Funnel settings link, quotes-tabs/funnel.ts:596); "event-plan" = the funnel's Event plan (Connectors tab).
export const FOLLOW_PREFIX = "follow:";
const FOLLOW_FALLBACKS: Readonly<Record<string, string>> = {
  "auction-rules": "/admin/leadgen/auction",
  "event-plan": "/admin/leadgen/quotes",
};
function followFallback(kind: string): { kind: string; href: string } {
  const href = FOLLOW_FALLBACKS[kind];
  if (href === undefined) throw new Error(`Unknown follow link "${kind}"`);
  return { kind, href };
}

function renderControlRow(
  control: CatalogueControl, binding: Binding | undefined, coveredBy: ControlId | undefined, tableLink?: (typeof questionAnswersLinks)[string],
): string {
  if (control.t === "group") return createControlRenderer()(control);
  if ((binding || coveredBy) && Object.hasOwn(shortLabels, control.label)) {
    control = { ...control, label: shortLabels[control.label]! };
  }
  const id = escapeHtml(control.id);
  const label = escapeHtml(control.id.endsWith("/tap-outside-closes-the-pop-up") ? "Tap outside closes" : control.label);
  if (control.t === "note") return "";

  const pending = !binding && !coveredBy;
  const readOnly = binding?.kind === "readonly";
  const pendingState = tableLink ? " data-insp-pending" : ' data-insp-pending aria-disabled="true"';
  const state = coveredBy ? ` data-insp-covered-by="${escapeHtml(coveredBy)}"` : pending ? pendingState
    : readOnly ? " data-insp-readonly" : "";
  // These widgets bring their own labels, including the price group’s legend.
  const labelled = binding?.kind === "widget" && (control.id.startsWith("scr-offers-list/")
    || binding.widget === "r6-p16" || control.id === "scr-lead-offer/partner/how-it-gets-a-price");
  let caption = labelled ? "" : `<span class="form-label">${label}</span>`;
  let footer = "";
  const link = binding?.kind === "link" ? binding : tableLink;
  if (link) {
    const follow = !tableLink && link.to.startsWith(FOLLOW_PREFIX) ? followFallback(link.to.slice(FOLLOW_PREFIX.length)) : undefined;
    const target = follow
      ? `href="${escapeHtml(follow.href)}" data-insp-follow="${escapeHtml(follow.kind)}"`
      : link.to.startsWith("view:")
      ? `href="#" data-insp-view="${escapeHtml(link.to.slice(5))}"` : `href="${escapeHtml(link.to)}"`;
    if (tableLink) {
      footer = `<a ${target}>${escapeHtml(tableLink.label)}</a>`;
    } else if (control.t === "btns" && (control.label === "" || fixedActionCaptions.has(control.id))) {
      const links = actionCaptions(control).map(text =>
        `<a ${target}>${escapeHtml(text)}${text.endsWith("›") ? "" : " ›"}</a>`).join("");
      caption += `<div class="lg-insp-buttons">${links}</div>`;
    } else {
      caption = `<a ${target}>${caption} ›</a>`;
    }
  } else if (control.t === "toggle" && binding?.kind !== "widget") {
    caption = ""; // The native switch and its label form a single clickable row.
  }
  const body = renderFieldBody(control, binding, pending || readOnly ? " disabled" : "", !!coveredBy);
  const note = pending ? '<span class="form-help" data-insp-pending-note>Not available yet</span>' : "";
  const readout = readOnly && !["text", "area", "select", "color", "table", "list"].includes(control.t)
    ? '<output data-insp-readonly-value></output>' : "";
  const source = pending ? "" : "<span data-lg-source hidden></span>";
  const order = control.id === "section-settings/order-and-timing/parts-in-order-drag-here-or-in-the-outline";
  const row = `<div class="form-group lg-inspector-field lg-insp-control" data-insp-control="${id}" data-insp-type="${escapeHtml(control.t)}"${state}>${order ? "" : caption}${body}${readout}${note}${footer}${source}</div>`;
  return order ? `<details class="lg-insp-group" data-insp-group="section-settings/timing/parts"><summary>${label}</summary>${row}</details>` : row;
}

// The engine populates scalars from its bound record. Read-only decorations run
// after Studio has selected the part and composed its human-labelled sentence
// (ui-section-studio.ts, selectComponent and renderConditionSentences).
const displayScript = `
(function () {
  function mount() {
    var inspector = window.__LG_INSPECTOR__;
    var studio = inspector && inspector.studio;
    var root = document.querySelector('[data-insp-root]');
    if (!root || !studio) return;
    var metaEl = document.getElementById('lg-studio-meta');
    var meta = metaEl ? JSON.parse(metaEl.textContent) : {};
    var palette = meta.canvasRoles || meta.roles || {};
    var frame = document.getElementById('lg-studio-canvas-frame');
    // Later canvas draws can use a different theme. Read the same token
    // values as the canvas without changing the legacy colour converter.
    function canvasPalette() {
      var doc = frame && frame.contentDocument;
      if (!doc || !doc.documentElement || !doc.defaultView) return;
      var css = doc.defaultView.getComputedStyle(doc.documentElement);
      palette = Object.assign({}, meta.canvasRoles || meta.roles);
      Object.keys(palette).forEach(function (key) {
        var value = css.getPropertyValue('--lg-dyn-role-' + key).trim();
        if (value) palette[key] = value;
      });
      root.inspectorPalette = palette;
    }
    if (frame) {
      canvasPalette();
      frame.addEventListener('load', function () { canvasPalette(); each(root, '.lg-insp-colour select', paintSwatch); });
    }
    var appliedRule;

    function each(el, selector, fn) {
      Array.prototype.forEach.call(el.querySelectorAll(selector), fn);
    }
    function recordValue(record, path) {
      return path.split('.').reduce(function (parent, key) {
        return parent && Object.prototype.hasOwnProperty.call(parent, key) ? parent[key] : undefined;
      }, record);
    }
    function paintSwatch(select) {
      // A widget can redraw (and detach) the select before its change event reaches the root.
      if (!select.parentNode) return;
      var swatch = select.parentNode.querySelector('[data-insp-swatch]');
      if (!swatch) return;
      var colour = select.value;
      var inherited = !colour;
      each(select, 'option', function (option) {
        if (option.value === select.value) {
          inherited = option.hasAttribute('data-insp-absent');
          colour = option.getAttribute('data-insp-colour') || option.getAttribute('title') || colour;
        }
      });
      var backing = select.getAttribute('data-insp-inherited-colour');
      if (inherited && backing) {
        colour = backing;
        var selected = select.options[select.selectedIndex];
        if (selected && selected.textContent === 'Theme' && select.closest('[data-builder-studio]')) {
          var names = ${JSON.stringify(FUNNEL_TOKEN_ROLE_LABELS)};
          if (names[backing]) selected.textContent = names[backing];
        }
      }
      var section = studio.state && studio.state();
      var overrides = section && section.design_overrides && section.design_overrides.palette;
      if (overrides && Object.hasOwn(overrides, colour)) colour = overrides[colour];
      var roleColour = Object.prototype.hasOwnProperty.call(palette, colour) ? palette[colour] : '';
      var literal = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(colour) ? colour : '';
      swatch.style.backgroundColor = roleColour || literal || (/^own_[a-f0-9]{6}$/i.test(colour) ? '#' + colour.slice(4) : '');
    }
    function populateUnmapped(select, record) {
      var value = recordValue(record, select.getAttribute('data-insp-unmapped-path'));
      var previous = select.querySelector('[data-insp-record-option]');
      if (previous) select.removeChild(previous);
      if (value === null || value === undefined) {
        var absent = select.querySelector('[data-insp-absent]');
        select.value = absent ? absent.value : '';
        return;
      }
      var stored = typeof value === 'string' ? value : JSON.stringify(value);
      if (/^own_[a-f0-9]{6}$/i.test(stored)) { inspector.setColour(select, stored); return; }
      var known = Array.prototype.some.call(select.querySelectorAll('option'), function (option) { return option.value === stored; });
      if (!known) {
        var option = document.createElement('option');
        option.setAttribute('data-insp-record-option', '');
        option.value = stored;
        var fixed = select.hasAttribute('data-insp-fixed-options');
        option.textContent = fixed ? 'Custom (kept)' : stored;
        if (fixed) {
          option.setAttribute('data-insp-custom-kept', '');
          option.setAttribute('title', stored);
          option.setAttribute('disabled', '');
          option.setAttribute('selected', '');
        }
        select.appendChild(option);
      }
      select.value = stored;
    }
    // Raw Apply can change the condition before the Studio's rule controls are
    // repopulated. Use their field/operator vocabulary and the source question's
    // own answers (ui-section-studio.ts:6464, 6610, 13161) for that draft.
    function appliedRuleSentence(cond) {
      var when = document.querySelector('[data-inspector-cond="when"]');
      var ops = document.querySelector('[data-inspector-cond="op"]');
      var content = studio.state().content;
      function optionLabel(select, value) {
        var option = select && Array.prototype.find.call(select.querySelectorAll('option'), function (o) { return o.value === value; });
        return option && option.textContent;
      }
      function findSource(nodes, name) {
        for (var i = 0; i < nodes.length; i++) {
          var node = nodes[i];
          if (node.internal_field === name) return node;
          var child = node.children && findSource(node.children, name);
          if (child) return child;
        }
      }
      function clause(leaf) {
        if (!leaf || !leaf.when) return '';
        var node = findSource(content.components, leaf.when) || {};
        var props = node.props || {};
        var dynamic = (meta.dyn_rule_fields || []).find(function (field) { return field.internal_field === leaf.when; });
        var field = (dynamic && dynamic.label) || optionLabel(when, leaf.when) || props.label || leaf.when;
        var op = leaf.op || 'eq';
        var operator = optionLabel(ops, op) || op;
        var choices = dynamic ? dynamic.choices : node.choices;
        if (dynamic && dynamic.stored_choices && dynamic.stored_choices.length) choices = dynamic.stored_choices;
        var nodeType = node.answer_type || (meta.types && meta.types[node.type] || {}).produces;
        function valueLabel(value) {
          if (!dynamic && nodeType === 'boolean') {
            if (value === true) return props.yesLabel || 'Yes';
            if (value === false) return props.noLabel || 'No';
          }
          var choice = (choices || []).find(function (item) {
            return String('stored' in item ? item.stored : item.value) === String(value);
          });
          return (choice && choice.label) || String(value);
        }
        if (op === 'range') return field + ' is ' + operator + ' ' + leaf.from + ' and ' + leaf.to;
        if (op === 'in' || op === 'not_in') {
          var values = Array.isArray(leaf.values) ? leaf.values : [];
          return field + ' is ' + operator + ': ' + values.map(valueLabel).join(', ');
        }
        return field + ' ' + (op === 'eq' || op === 'neq' ? '' : 'is ') + operator + ' ' + valueLabel(leaf.value);
      }
      var clauses = (Array.isArray(cond.conditions) ? cond.conditions : [cond]).map(clause).filter(Boolean);
      var selected = studio.selected();
      var subject = selected && /Button/.test(selected.type) ? 'button' :
        selected && selected.type === 'TextBlock' ? 'text' :
        selected && /Group/.test(selected.type) ? 'group' : 'question';
      return clauses.length ? 'Show this ' + subject + ' when ' + clauses.join(cond.match === 'any' ? ' OR ' : ' AND ') : 'Always';
    }
    function refresh(selection) {
      var record = studio.selected();
      if (appliedRule && appliedRule.owner !== record) appliedRule = null;
      if (selection && appliedRule) appliedRule.pending = false;
      if (!record) return;
      each(root, '[data-insp-entry]', function (panel) {
        if (panel.hidden) return;
        each(panel, '[data-insp-record-id]', function (input) {
          if (input.inspectorUsesStudioId !== false) input.value = record.question_id || '';
        });
        each(panel, '[data-insp-rule-summary]', function (output) {
          var cond = appliedRule && appliedRule.pending ? appliedRule.conditional : record.conditional;
          var hasRule = cond && (cond.when || (cond.conditions && cond.conditions.length));
          if (!hasRule) output.textContent = 'Always';
          else if (appliedRule) output.textContent = appliedRuleSentence(cond);
          else {
            var sentence = document.querySelector('[data-cond-sentence]');
            output.textContent = sentence ? sentence.textContent : '';
          }
        });
        if (selection) {
          each(panel, '[data-insp-unmapped-path]', function (select) { populateUnmapped(select, record); });
          each(panel, '[data-insp-default-on-path]', function (input) {
            var stored = recordValue(record, input.getAttribute('data-insp-default-on-path'));
            input.checked = stored === undefined || stored === true;
          });
        }
        each(panel, '.lg-insp-colour select', paintSwatch);
      });
    }
    root.addEventListener('click', function (event) {
      var apply = event.target.closest('[data-raw-apply]');
      if (!apply || !apply.hidden) return;
      // advanced.ts publishes the accepted binder scratch in View after Apply.
      // A rejected edit leaves the editor open and the preview hidden.
      var slot = apply.closest('[data-insp-widget-slot="advanced"]');
      var preview = slot && slot.querySelector('[data-raw-preview]');
      if (!preview || preview.hidden || !preview.textContent) return;
      var record = studio.selected();
      var draft = JSON.parse(preview.textContent);
      if (!record || draft.question_id !== record.question_id) return;
      if (!appliedRule && JSON.stringify(draft.conditional) === JSON.stringify(record.conditional)) return;
      appliedRule = { owner: record, pending: true, conditional: draft.conditional };
      refresh(false);
    });
    root.addEventListener('change', function (event) {
      var select = event.target;
      if (select.tagName !== 'SELECT') return;
      var kept = select.querySelector('[data-insp-record-option]');
      if (kept && kept.value !== select.value) select.removeChild(kept);
      paintSwatch(select);
    });
    studio.on('select', function () { refresh(true); });
    studio.on('change', function () { refresh(false); });
    // Studio paints section swatches after its change notification. A native
    // palette change bubbles here once its own select listener has finished.
    document.addEventListener('change', function (event) {
      if (event.target.hasAttribute('data-section-role')) refresh(false);
    });
    refresh(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
}());`;

// Catalogue index.html, approved admin chrome and picture choices. Scope the
// stylesheet to the V2 root and let native checked/pressed/selected state drive it.
const inspectorStyles = `
[data-insp-root] {
  --insp-line: #E4E8EF;
  --insp-muted: #6B7486;
  --insp-faint: #8A93A3;
  --insp-navy: #1B3A5C;
  --insp-tint: #EAF0F6;
  --insp-font: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
[data-insp-root] .studio-tabs { display: flex; gap: 3px; border-bottom: 1px solid var(--insp-line); padding-bottom: 6px; margin-bottom: 8px; flex-wrap: nowrap; overflow-x: auto; }
[data-insp-root] [data-insp-tab-btn] { font: 600 11px var(--insp-font); padding: 4px 6px; border-radius: 999px; white-space: nowrap; flex: none; color: var(--insp-faint); background: none; border: 0; cursor: pointer; }
[data-insp-root] [data-insp-tab-btn][aria-selected="true"] { background: var(--insp-tint); color: var(--insp-navy); }
[data-insp-root] :is([data-insp-tab-btn], [data-insp-option], [role="switch"], [data-insp-action]):focus-visible { outline: 2px solid var(--insp-navy); outline-offset: 1px; }
[data-insp-root] .studio-segmented:is(.lg-insp-chips, .lg-insp-pics) { width: 100%; padding: 0; margin: 0; background: none; border-radius: 0; }
[data-insp-root] .lg-insp-chips { display: flex; flex-wrap: wrap; gap: 4px; }
[data-insp-root] .lg-insp-chips button { flex: none; border: 1px solid var(--insp-line); border-radius: 999px; padding: 2px 8px; font: 400 11px var(--insp-font); color: var(--insp-muted); background: #fff; }
[data-insp-root] .lg-insp-chips button[aria-pressed="true"] { background: var(--insp-navy); border-color: var(--insp-navy); color: #fff; opacity: 1; }
[data-insp-root] .lg-insp-pics { display: grid; grid-template-columns: repeat(auto-fill, minmax(70px, 1fr)); gap: 5px; }
[data-insp-root] .lg-insp-pics button { flex: none; border: 1px solid var(--insp-line); border-radius: 8px; padding: 6px 4px 4px; text-align: center; font: 400 10px var(--insp-font); color: var(--insp-muted); background: #fff; }
[data-insp-root] .lg-insp-pics button[aria-pressed="true"] { border: 2px solid var(--insp-navy); color: var(--insp-navy); font-weight: 600; padding: 5px 3px 3px; opacity: 1; }
[data-insp-root] [data-insp-drawing] { height: 30px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 3px; margin-bottom: 3px; }
[data-insp-root] [data-insp-drawing] * { box-sizing: border-box; }
[data-insp-root] [data-insp-drawing] [style*="display:flex"] { flex-wrap: nowrap; row-gap: normal; }
[data-insp-root] .lg-insp-toggle { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
[data-insp-root] .lg-insp-toggle .form-label { margin: 0; font: 400 11.5px var(--insp-font); }
[data-insp-root] .lg-insp-toggle input { appearance: none; box-sizing: border-box; width: 26px; height: 15px; padding: 0; margin: 0; border: 0; border-radius: 999px; background: #cfd6e1; position: relative; flex: none; }
[data-insp-root] .lg-insp-toggle input::after { content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: #fff; }
[data-insp-root] .lg-insp-toggle input:checked { background: var(--insp-navy); }
[data-insp-root] .lg-insp-toggle input:checked::after { left: 13px; }
[data-insp-root] [data-insp-row-elsewhere] { display: none !important; }
[data-insp-root] [data-insp-own] { font-size: 11.5px; margin-top: 4px; }
[data-insp-root] select[hidden] + [data-insp-own] { display: none; }
[data-insp-root] [data-insp-own] summary { cursor: pointer; color: var(--insp-navy); }
[data-insp-root] [data-insp-own] input { vertical-align: middle; margin: 4px 4px 0 0; padding: 2px 4px; border: 1px solid var(--insp-line); border-radius: 5px; height: 26px; width: 32px; }
[data-insp-root] [data-insp-own] [data-insp-hex] { width: 8ch; font: 12px monospace; }
[data-insp-root] [data-insp-own] button { font: inherit; cursor: pointer; border: 1px solid var(--insp-line); border-radius: 5px; padding: 4px; background: white; }
[data-insp-root] [data-insp-saved-colours] button { width: 22px; height: 22px; margin: 4px 4px 0 0; }
[data-insp-root] .lg-insp-colour { display: flex; align-items: center; gap: 8px; border: 1px solid #E1E6EE; border-radius: 7px; padding: 4px 8px; font-size: 11.5px; }
[data-insp-root] .lg-insp-colour .form-select { flex: 1; min-width: 0; padding: 0; border: 0; background-color: transparent; font: inherit; color: inherit; }
[data-insp-root] [data-insp-swatch] { width: 16px; height: 16px; border-radius: 4px; border: 1px solid #d7dde6; flex: none; }
[data-insp-root] .lg-insp-buttons { display: flex; flex-wrap: wrap; gap: 5px; }
[data-insp-root] .lg-insp-buttons > :is(button, a),
[data-insp-root] [data-insp-widget-slot="advanced"] > :is([data-raw-view], [data-raw-edit]) { display: inline-block; background: #fff; color: var(--insp-navy); border: 1px solid var(--insp-line); border-radius: 7px; padding: 5px 12px; font: 600 11.5px var(--insp-font); }
[data-insp-root] .lg-insp-buttons > :first-child,
[data-insp-root] [data-insp-widget-slot="advanced"] > [data-raw-view] { background: var(--insp-navy); color: #fff; border-color: var(--insp-navy); }
[data-insp-root] [data-insp-lock] > button:disabled,
[data-insp-root] .lg-insp-buttons > button:disabled { background: var(--insp-line); color: var(--insp-muted); border-color: var(--insp-line); cursor: not-allowed; }
[data-insp-root] [data-insp-lock] > button:disabled[aria-describedby] + .form-help { display: block; }
[data-insp-root] .lg-insp-group { margin-top: 8px; border-top: 1px dashed var(--insp-line); padding-top: 6px; }
[data-insp-root] .lg-insp-group > summary { cursor: pointer; font: 600 11px var(--insp-font); color: var(--insp-navy); }
[data-insp-root] [data-insp-rule-summary] { display: block; min-height: 28px; padding: 5px 8px; border: 1px solid #E1E6EE; border-radius: 7px; font: 400 11.5px var(--insp-font); }
[data-insp-root] [data-insp-pending-note] { display: block; margin-top: 4px; color: var(--insp-muted); }
[data-insp-drawing] .m{display:block}
[data-insp-drawing] .m-bf{width:80%;height:12px;border-radius:4px;background:#A00101}
[data-insp-drawing] .m-bo{width:80%;height:12px;border-radius:4px;border:1.5px solid #A00101}
[data-insp-drawing] .m-bs{width:80%;height:12px;border-radius:4px;background:#f3d4d4}
[data-insp-drawing] .m-bl{font-size:9px;color:#A00101;text-decoration:underline}
[data-insp-theme-button] [data-insp-drawing] .m-bf{background:var(--insp-theme-button)}
[data-insp-theme-button] [data-insp-drawing] .m-bo{border-color:var(--insp-theme-button)}
[data-insp-theme-button] [data-insp-drawing] .m-bs{background:color-mix(in srgb,var(--insp-theme-button) 18%,#fff)}
[data-insp-theme-button] [data-insp-drawing] .m-bl{color:var(--insp-theme-button)}
[data-insp-drawing] .m-row{display:flex;gap:3px;width:84%}
[data-insp-drawing] .m-row span{flex:1;height:10px;border-radius:2px;background:#cfd6e1}
[data-insp-drawing] .m-col{display:flex;flex-direction:column;gap:2px;width:80%}
[data-insp-drawing] .m-col span{height:6px;border-radius:2px;background:#cfd6e1}
[data-insp-drawing] .m-g2{display:grid;grid-template-columns:1fr 1fr;gap:2px;width:70%}
[data-insp-drawing] .m-g2 span{height:10px;border-radius:2px;background:#cfd6e1}
[data-insp-drawing] .m-g3{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;width:80%}
[data-insp-drawing] .m-g3 span{height:10px;border-radius:2px;background:#cfd6e1}
[data-insp-drawing] .m-g4{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;width:84%}
[data-insp-drawing] .m-g4 span{height:10px;border-radius:2px;background:#cfd6e1}
[data-insp-drawing] .m-tile{width:28px;height:28px;border-radius:4px;background:linear-gradient(#cfd6e1 70%,#A00101 70%)}
[data-insp-theme-button] [data-insp-drawing] .m-tile{background:linear-gradient(#cfd6e1 70%,var(--insp-theme-button) 70%)}
[data-insp-drawing] .m-icon{width:28px;height:18px;border:1px solid #cfd6e1;border-radius:4px;display:flex;align-items:center;gap:3px;padding:0 3px}
[data-insp-drawing] .m-icon::before{content:"";width:6px;height:6px;border-radius:50%;background:#8A93A3}
[data-insp-drawing] .m-radio{display:flex;flex-direction:column;gap:2px;width:80%}
[data-insp-drawing] .m-radio span{height:8px;border:1px solid #cfd6e1;border-radius:3px;position:relative}
[data-insp-drawing] .m-radio span::before{content:"";position:absolute;left:2px;top:1px;width:4px;height:4px;border-radius:50%;border:1px solid #8A93A3}
[data-insp-drawing] .m-bar{width:80%;height:4px;border-radius:2px;background:#cfd6e1;position:relative}
[data-insp-drawing] .m-bar::after{content:"";position:absolute;inset:0 45% 0 0;background:#22B04B;border-radius:2px}
[data-insp-drawing] .m-ring{width:20px;height:20px;border-radius:50%;border:3px solid #cfd6e1;border-top-color:#22B04B}
[data-insp-drawing] .m-dots{display:flex;gap:3px}
[data-insp-drawing] .m-dots span{width:5px;height:5px;border-radius:50%;background:#cfd6e1}
[data-insp-drawing] .m-dots span:first-child{background:#22B04B}
[data-insp-drawing] .m-steps{display:flex;gap:2px;width:84%}
[data-insp-drawing] .m-steps span{flex:1;height:3px;background:#cfd6e1}
[data-insp-drawing] .m-steps span:first-child{background:#1B3A5C}
[data-insp-drawing] .m-num{display:flex;gap:3px}
[data-insp-drawing] .m-num span{width:9px;height:9px;border-radius:50%;border:1px solid #8A93A3;font-size:6px}
[data-insp-drawing] .m-card{width:78%;height:18px;border-radius:4px;background:#e9edf3}
[data-insp-drawing] .m-cardo{width:78%;height:18px;border-radius:4px;border:1px solid #cfd6e1}
[data-insp-drawing] .m-sheet{width:60%;height:26px;border:1px solid #cfd6e1;border-radius:3px;position:relative}
[data-insp-drawing] .m-sheet::after{content:"";position:absolute;left:0;right:0;bottom:0;height:11px;background:#cfd6e1;border-radius:3px 3px 0 0}
[data-insp-drawing] .m-pop{width:60%;height:26px;background:#8A93A3;border-radius:3px;display:grid;place-items:center}
[data-insp-drawing] .m-pop::after{content:"";width:60%;height:12px;background:#fff;border-radius:2px}
[data-insp-drawing] .m-full{width:60%;height:26px;background:#cfd6e1;border-radius:3px}
[data-insp-drawing] .m-dd{width:80%;height:12px;border:1px solid #cfd6e1;border-radius:3px;position:relative}
[data-insp-drawing] .m-dd::after{content:"▾";position:absolute;right:2px;top:-2px;font-size:8px;color:#8A93A3}
[data-insp-drawing] .m-sl{width:80%;height:3px;background:#cfd6e1;position:relative}
[data-insp-drawing] .m-sl::after{content:"";position:absolute;left:45%;top:-4px;width:10px;height:10px;border-radius:50%;background:#1B3A5C}
[data-insp-drawing] .m-seg{display:flex;width:80%;border:1px solid #cfd6e1;border-radius:3px;overflow:hidden}
[data-insp-drawing] .m-seg span{flex:1;height:10px}
[data-insp-drawing] .m-seg span:first-child{background:#1B3A5C}
`;

// WI-10a: the Section view's tabs as the approved prototype draws them (#v-studio). The catalogue keeps its own tab and
// control ids, so every binding stays.
const SECTION_LOOK = "section-settings/content/screen-look";
const lastPart = (control: CatalogueControl) => control.id.slice(control.id.lastIndexOf("/") + 1);
// WI-10b: every part has Content, Style, Animation and Show when. The catalogue keeps its "Action" rows and their ids; here
// a row the prototype draws (studio-prototype.html, var I) stands open where it draws it, each rule goes to Show when, and
// every other row is in Content's one closed group "After" (Studio's openTab opens it by the word "action").
const SHOW_RULES = ["show-when", "show-this-group-when", "must-be-answered-only-when", "show-a-tile-only-when", "show-a-review-only-when", "only-when", "hide-when"];
const ANSWER_ROWS = ["when-picked-set", "after-an-answer", "after-the-answer", "message-after-an-answer", "message-after-the-answer", "wait-before-moving-on"];
const DRAWN_ROWS = ["show-at-most", "continue-goes-through-the-slides-first", "first-item-starts-open", "only-one-open-at-a-time"];
// WI-37 (S0, REQUESTS lines 2099 and 2132): what the prototype draws in Content for the parts it has a panel for, in its order.
// Everything else of such a part stands in the group "After". A part without a panel in the prototype keeps its own rows.
const TEXT_ROWS = ["headline", "subheadline", "text", "values-from-answers", "role", "highlight-words", "linked-words", "shorten-long-text"];
const DRAWN_CONTENT: Readonly<Record<string, readonly string[]>> = {
  "part-text": TEXT_ROWS, "part-headline": TEXT_ROWS, "part-subheadline": TEXT_ROWS,
  "part-picture-answers": ["save-the-answer-as", "answers", "after-an-answer", "message-per-answer", "wait-before-moving-on"],
  "part-bars-chart": ["bars-1-to-8", "value-shown"],
  "part-slides": ["slides", "continue-goes-through-the-slides-first"],
  "part-card": ["parts-inside", "show-at-most"],
  "part-rating": ["stars", "score", "avatar-shows", "value"],
  "part-sticky": ["parts-inside"],
  "part-button": ["label", "on-tap", "settings-for-the-chosen-action"],
  "part-line-chart": ["starts-at", "ends-at", "runs-across", "to-date", "labels-on-the-points"],
  "part-picture": ["show", "picture"],
  "part-foldout": ["items", "first-item-starts-open", "only-one-open-at-a-time"],
  "part-checkout": ["offer-from", "warnings-on-this-part", "show"],
  "part-plan-cards": ["offer-from", "plans-shown", "warnings-on-this-part", "picked-first", "price-shown", "discount-while-a-timer-runs"],
  "part-in-page-progress": ["step-names-for-this-part"],
  "part-addon-offer": ["offer-from", "visitor-picks"],
};
// "After" of these parts holds only their Action rows; what Content does not draw stands before it, and part-panel.ts folds it into More.
const AFTER_IS_ACTION: readonly string[] = [
  "part-checkout", "part-addon-offer", "part-button", "part-picture-answers", "part-headline",
  "part-subheadline", "part-text", "part-picture", "part-card", "part-slides", "part-foldout",
  "part-sticky", "part-line-chart", "part-bars-chart", "part-rating", "part-plan-cards",
];
// Action rows of those parts that say how the part itself works: they stand in More, not in After.
const SETTING_ACTIONS: readonly string[] = [
  "how-it-charges-from-the-offer", "can-be-tapped", "which-part", "until-then", "wait-after-the-button-appears",
  "only-after-these-answers", "show-at-least", "redraws-at-once-when-an-answer-on-this-screen-changes",
];
const PRICE_SHOWN = "part-plan-cards/style/price-shown";
const PAUSE_ROWS = ["while-a-pop-up-is-open", "pause-while-any-pop-up-is-open"];
const DRAWN_LABELS: Record<string, string> = { "part-button/action/on-tap": "Action", "part-scratch/action/when-revealed": "After reveal", "save-the-answer-as": "Saves to", "must-be-answered-only-when": "Required when",
  "part-yes-no/style/alignment": "Part alignment", "part-date/content/default-date-from-today": "Default date",
  "part-plan-cards/action/discount-while-a-timer-runs": "Timed sale price", "part-plan-cards/style/layout": "Plans look",
  "part-in-page-progress/content/steps": "Funnel steps",
  "part-answer-toast/style/look": "Local look", "part-answer-toast/style/corners": "Local corners",
  "message-look": "Default look",
  "part-in-page-progress/content/step-names-for-this-part": "Steps",
  "how-it-appears": "Entrance", "keeps-drawing-attention": "Loop", "when-it-turns-on": "When enabled",
  "width-in-its-row": "Row width", "side-by-side-with-the-next-part": "Beside next part",
  "fine-tune-position-up-to-48-px-each-way": "Adjust position", "pull-up-over-the-part-above": "Overlap above",
  "space-above-and-below-overrides-the-section-gap": "Vertical space", "settings-for-the-chosen-action": "Action settings",
  "small-line-under-the-label": "Under label", "side-inset-when-pinned": "Pinned side inset",
  "bottom-inset-when-pinned": "Pinned bottom inset", "white-fade-behind-the-button": "White fade",
  "wait-after-the-button-appears": "Button wait", "count-up-when-shown": "Count up",
  role: "Kind", "shorten-long-text": "More / Less", "values-from-answers": "+ Variable", "parts-inside": "Inside", "show-at-most": "Show up to" };
const inDrawnWords = (control: CatalogueControl): CatalogueControl => ({ ...control, ...(control.items && { items: control.items.map(inDrawnWords) }),
  label: control.id.endsWith("/message-after-an-answer/corners") ? "Default corners" :
    DRAWN_LABELS[control.id] ?? DRAWN_LABELS[lastPart(control)] ?? partCaptions[control.label] ?? control.label });
function partTabs(entry: CatalogueEntry, stored: (tab: string) => readonly CatalogueControl[]) {
  const of = (tab: string) => stored(tab).map(inDrawnWords);
  const content = of("Content");
  const rows = of("Action").flatMap(control => lastPart(control) === "limits-and-reveal" ? control.items ?? [] : [control]);
  const take = (keys: readonly string[]) => keys.flatMap(key => rows.filter(row => lastPart(row) === key));
  const first = take(["save-the-answer-as"]), rules = take(SHOW_RULES), pause = take(PAUSE_ROWS);
  const open = [...(entry.id === "part-button" ? take(["on-tap", "settings-for-the-chosen-action"]) : []),
    ...(entry.id === "part-scratch" ? take(["when-revealed", "price-list", "pop-up"]) : []), ...take(ANSWER_ROWS), ...take(DRAWN_ROWS)];
  const placed = new Set([...first, ...rules, ...pause, ...open]), after = rows.filter(row => !placed.has(row) && row.t !== "note");
  // The open rows follow the answers; a part without answers has them before its first closed group.
  const answers = content.findIndex(control => lastPart(control) === "answers"), group = content.findIndex(control => control.t === "group");
  const at = answers >= 0 ? answers + 1 : group >= 0 ? group : content.length;
  let items: CatalogueControl[] = [...first, ...content.slice(0, at), ...open, ...content.slice(at)];
  const drawn = DRAWN_CONTENT[entry.id];
  if (drawn) {
    const all = [...items, ...after, ...of("Style").filter(control => control.id === PRICE_SHOWN)].flatMap(control => {
      const message = lastPart(control) === "message-after-an-answer" && control.items?.find(item => lastPart(item) === "message-per-answer");
      return message ? [message, { ...control, items: control.items!.filter(item => item !== message) }] : [control];
    });
    items = drawn.flatMap(key => all.filter(control => lastPart(control) === key));
    const rest = all.filter(control => !items.includes(control));
    const more = AFTER_IS_ACTION.includes(entry.id) ? rest.filter(control => (!after.includes(control) || SETTING_ACTIONS.includes(lastPart(control))) && control.t !== "note") : [];
    items.push(...more);
    after.splice(0, after.length, ...rest.filter(control => !more.includes(control)));
  }
  // One closed group at the end: "Advanced" stands in it, last.
  const advanced = [...items, ...after].filter(control => lastPart(control) === "advanced");
  items = items.filter(control => !advanced.includes(control));
  after.splice(0, after.length, ...after.filter(control => !advanced.includes(control)), ...advanced);
  if (after.length) items.push({ id: `${entry.id}/content/after`, t: "group", label: "After", tab: "Content", groupPath: [], isNew: false, items: after });
  return [
    { label: "Content", controls: items },
    { label: "Style", controls: of("Style").filter(control => control.id !== PRICE_SHOWN) },
    { label: "Animation", controls: [...pause, ...of("Animation")] },
    { label: "Show when", controls: rules },
  ];
}
export function shownTabs(entry: CatalogueEntry): readonly { label: string; controls: readonly CatalogueControl[] }[] {
  // The Connections list owns its picker in both the funnel editor and the Studio side panel.
  const of = (tab: string) => entry.controls.filter(control =>
    control.tab === tab && control.id !== "scr-connections/web-address/add-a-connection");
  const speeds = ["backdrop-fade", "sheet-slides-up", "sheet-slides-down"];
  const isSpeed = (c: CatalogueControl) => speeds.includes(lastPart(c));
  if (entry.id === "part-defaults") {
    return entry.tabs.map(label => ({ label, controls: of(label).map(control =>
      control.id === "part-defaults/buttons/hover-and-pressed-colour" ? { ...control, label: "Hover and press" } : control) }));
  }
  if (entry.id === "theme-popups") {
    const open = ["shape", "corners", "shadow", "backdrop-darkness", "panel-colour", "close-button"];
    return entry.tabs.map(label => {
      const rows = of(label);
      const common = rows.filter(c => open.includes(lastPart(c))).map(c =>
        lastPart(c) === "shape" ? { ...c, t: "select" as const } : c);
      if (!common.length) return { label, controls: rows };
      const other = rows.filter(c => !open.includes(lastPart(c)));
      const more: CatalogueControl = { id: "theme-popups/pop-up-frame/more", label: "More", t: "group", tab: label, groupPath: [], isNew: false,
        items: [...other.filter(c => !isSpeed(c)), ...other.filter(isSpeed)] };
      return { label, controls: [...common, more] };
    });
  }
  if (entry.kind === "part") return partTabs(entry, of);
  if (entry.id === "scr-funnel-offer-rules") return [{ label: "Rules", controls: of("Rules") }];
  // Launch: each site's row holds its own settings, so there is no "Per site".
  if (entry.id === "fn-publish") {
    return entry.tabs.filter(tab => tab !== "Per site").map(tab => ({ label: tab,
      controls: of(tab).filter(control => !["address", "visitors-open"].includes(lastPart(control))) }));
  }
  if (entry.id !== "section-settings") return entry.tabs.map(tab => ({ label: tab, controls: of(tab) }));
  const timing = of("Order and timing"), key = lastPart;
  const moveOn = ["when-to-move-on", "move-on-after", "button-fills-while-it-waits-a-tap-skips-the-wait", "when-the-visual-finishes"];
  const rank = (control: CatalogueControl) => key(control) === "screen-timeline-read-only" ? 2 : moveOn.includes(key(control)) ? 0 : 1;
  const place = (control: CatalogueControl) => key(control) === "vertical-position";
  // "Show as" and its pop-up rows stand open; the rest of the screen's look is one closed group.
  const screen = CATALOGUE.find(item => item.id === "screen-settings")?.controls.filter(control => control.tab === "Look") ?? [];
  const popup = screen.findIndex(control => key(control) === "show-as");
  return [
    { label: "Content", controls: [...screen.slice(popup).filter(c => !isSpeed(c)),
      { id: SECTION_LOOK, t: "group", label: "Screen look", tab: "Content", groupPath: [], isNew: false, items: [...screen.slice(0, popup), ...timing.filter(place), ...screen.slice(popup).filter(isSpeed)] },
      { id: "section-settings/content/colours", t: "group", label: "Colours", tab: "Content", groupPath: [], isNew: false, items: of("Colours") }] },
    { label: "Timing", controls: timing.filter(control => !place(control)).sort((a, b) => rank(a) - rank(b)) },
    { label: "Show when", controls: of("Show when") },
  ];
}

export function renderTabStrip(entry: CatalogueEntry, assets = entry.id === CATALOGUE.find(item => item.kind === "part")?.id): string {
  const shared = assets
    ? `<style data-insp-styles>${inspectorStyles}${inspectorLayoutStyles}${lookPanelStyles}</style><script data-insp-display>${displayScript}${inspectorLayoutScript}</script>` : "";
  const tabs = shownTabs(entry);
  if (tabs.length < 2) return shared;
  const buttons = tabs.map((tab, index) => {
    const label = escapeHtml(tab.label);
    return `<button type="button" class="studio-tab" role="tab" data-insp-tab-btn="${label}" aria-selected="${index === 0}">${label}</button>`;
  }).join("");
  if (entry.id === "part-defaults") {
    return shared + `<select class="form-select" data-defaults-list aria-label="Settings">${tabs.map(tab => `<option>${escapeHtml(tab.label)}</option>`).join("")}</select><div hidden>${buttons}</div>`;
  }
  return shared + `<div class="studio-tabs" role="tablist">${buttons}</div>`;
}
