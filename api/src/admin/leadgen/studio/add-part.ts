import { SAVE_FETCH } from "../save-fetch";
import { embedFn } from "../embed-fn";
import { originalName } from "../../../leadgen/copy-name";
import { COMPONENT_CATALOG } from "../../../public/leadgen/components/registry";
import { ensureDynamicRegistered } from "../../../public/leadgen/dynamic";
import { defaultVisualProps } from "../../../public/leadgen/dynamic/l6/visual-model";
import { dynComponents, type DynLane } from "../../../public/leadgen/dynamic/registry";
import { escapeHtml } from "../../templates/layout";
import { groups as afterAnswerEditors } from "../dynamic/l2/after-answer";
import { dynLibraryTiles } from "../dynamic/slots";
import { CATALOGUE } from "../inspector/catalogue.generated";
import type { InspectorContext, StudioModule } from "../inspector/types";
import { P14_ES5 } from "../inspector/widgets/r6/p14-es5.generated";

interface PartType {
  type: string;
  defaultProps?: Record<string, unknown>;
  childTypes?: string[];
}

interface PartResult {
  entryId: string;
  name: string;
  group: string;
}

const parts = CATALOGUE.filter(entry => entry.kind === "part" && !entry.inside && !entry.readOnly);

export const SHORT_PART_NAMES: Record<string, string> = {
  "Questions on one screen": "Question group",
  "Car make, year, model": "Car",
  "Pop-up inside a section": "Pop-up",
};

export const RECENT_LIMIT = 6;

// Embedded in the Studio script too. Keep the first occurrence of each ID.
function limitedRecent(ids: readonly string[], limit: number): string[] {
  var recent: string[] = [];
  for (var i = 0; i < ids.length && recent.length < limit; i++) {
    var id = ids[i]!;
    if (recent.indexOf(id) === -1) recent.push(id);
  }
  return recent;
}

export function pushRecent(list: readonly string[], entryId: string): string[] {
  return limitedRecent([entryId, ...list], RECENT_LIMIT);
}

// Registration takes place after module initialization. This also lets a
// pending type pick up its tile's real defaults as soon as its pack lands.
function dynamicTile(type: string, lane?: DynLane, fallbackProps?: PartType["defaultProps"]): PartType {
  return {
    type,
    get defaultProps() {
      ensureDynamicRegistered();
      const tile = dynLibraryTiles().find(item => item.defaultType === type && (!lane || item.lane === lane));
      return tile?.defaultProps ?? fallbackProps;
    },
  };
}

// RULING C-16: where the approved design's default differs from today's drawing, a NEWLY ADDED part gets the design's
// value written at creation (Loading steps "Slows at the end", In-page progress "One by one"). The values live on the
// registered library tiles (dynamic/loading-steps, dynamic/inpage-progress), so the Parts tab and the Studio palette
// insert the same part. Parts already saved without the setting keep today's look (absent = today).

const storedParts: Readonly<Record<string, PartType>> = {
  "part-button": { type: "ContinueButton" },
  "part-choice": { type: "ButtonAnswerGroup", defaultProps: { dyn: { choice_look: { look: "list_circles" } } } },
  "part-picture-answers": { type: "ImageCardAnswerGrid" },
  "part-multi-select": { type: "MultiChoiceCardGroup", defaultProps: { dyn: { choice_look: { look: "picture_right" } } } },
  "part-yes-no": { type: "TwoButtonYesNo" },
  "part-dropdown": { type: "DropdownQuestion" },
  "part-number": { type: "NumberInputQuestion" },
  "part-slider": { type: "NumberRangeQuestion" },
  "part-date": { type: "DateQuestion" },
  "part-email": { type: "EmailInputQuestion" },
  "part-phone": { type: "PhoneInputQuestion" },
  "part-name": { type: "NameFieldsGroup" },
  "part-address": { type: "AddressAutocompleteQuestion" },
  "part-zip": { type: "ZIPInputQuestion" },
  "part-free-text": { type: "FreeTextQuestion" },
  "part-amount": { type: "CurrencyInputQuestion" },
  "part-car": { type: "DropdownQuestion", defaultProps: { choice_source: "vehicle", vehicle_asks: "make" } },
  "part-tick-box": { type: "TwoButtonYesNo", defaultProps: { dyn: { tick_box: { must_tick: true } } } },
  "part-question-group": { type: "QuestionGrid", childTypes: ["TwoButtonYesNo", "TwoButtonYesNo"] },
  "part-contact": { type: "Stack", childTypes: ["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"] },
  "part-headline": { type: "QuestionHeadline" },
  "part-subheadline": { type: "Subheadline" },
  "part-text": { type: "TextBlock", defaultProps: { role: "body" } },
  "part-highlight": { type: "BigNumber", defaultProps: { number: null } },
  "part-picture": { type: "ImageBlock" },
  // The inspector uses the group to identify this tile. The CMS picker
  // supplies its required right picture before either insertion or transfer.
  "part-beforeafter": { type: "ImageBlock", defaultProps: { dyn: { compare: {} } } },
  "part-table": dynamicTile("Table"),
  "part-divider": { type: "Spacer", defaultProps: { variant: "line" } },
  "part-iconlist": { type: "TextBlock", defaultProps: { role: "body", text: "", dyn: { icon_list: { items: [], columns_phones: 2 } } } },
  "part-trust": { type: "TrustBar" },
  "part-legal": { type: "LegalNote" },
  "part-card": { type: "CardPanel" },
  "part-group": { type: "Stack" },
  "part-columns": { type: "Columns" },
  "part-grid": { type: "GridContainer" },
  "part-slides": { type: "Stack", defaultProps: { dyn: { show_as: { mode: "slides" } } } },
  "part-foldout": { type: "Stack", defaultProps: { dyn: { show_as: { mode: "collapsible" } } } },
  "part-sticky": { type: "Stack", defaultProps: { dyn: { stick: { to: "bottom" } } } },
  "part-loading-steps": dynamicTile("LoadingSteps"),
  "part-ring-loader": { type: "Visual", defaultProps: defaultVisualProps("ring") },
  "part-line-chart": { type: "Visual", defaultProps: { ...defaultVisualProps("line"), start: null, end: null } },
  "part-bars-chart": { type: "Visual", defaultProps: defaultVisualProps("bars") },
  "part-cycle": { type: "Visual", defaultProps: defaultVisualProps("cycle") },
  "part-scale": { type: "Visual", defaultProps: { ...defaultVisualProps("scale"), start: null } },
  "part-rating": dynamicTile("Rating"),
  "part-reviews": { type: "Reviews", defaultProps: { reviews: [] } },
  "part-timer": dynamicTile("Timer"),
  "part-in-page-progress": dynamicTile("InPageProgress"),
  "part-scratch": { type: "Stack", defaultProps: { dyn: { scratch: { cover: "brand_primary" } } } },
  "part-plan-stages": dynamicTile("PlanStages"),
  "part-story": dynamicTile("Story"),
  "part-plan-cards": { type: "Checkout", defaultProps: { show: { plans: true, summary: false, payment: false, guarantee: false } } },
  "part-checkout": dynamicTile("Checkout"),
  "part-addon-offer": { type: "Checkout", defaultProps: { mode: "one_tap" } },
  "part-get-app": dynamicTile("GetApp"),
};

export const ADD_PART_TYPES: Readonly<Record<string, PartType>> = Object.fromEntries(
  parts.filter(entry => Object.hasOwn(storedParts, entry.id)).map(entry => [entry.id, storedParts[entry.id]!]),
);

// These catalogue entries edit a question, a pop-up rule or an account
// connection. They have search results, but no standalone component to store.
const settingPlaces: Readonly<Record<string, string>> = {
  "part-answer-toast": "Select a Choice, Picture answers, Yes / No or Multi-select question first.",
  "part-popup": "A pop-up is a section of its own. Set this section's Show as to Pop-up, save, then choose when it opens in Funnel tools › Pop-ups.",
  "part-exit-offer": "Open Funnel tools › Pop-ups to add an exit offer.",
  "part-create-account": "Set up the registration fields in the section and the app account in Funnel connections.",
};
// FIX-Z3 (review M6): "Create account" adds the registration form (the fields P14 registrationParts reads: name, email,
// password, its confirmation, the terms tick box and the Continue button) as one group, keeping a name, email or
// Continue the section already has, then opens the part. A section that already holds the form opens it.
export const CREATE_ACCOUNT_ADDED = "Create account added. Its app account is set in Funnel connections (Content › After › Saves to).";

// The question types whose own after_answer editor draws the Answer toast view (the same list toastViewOf uses).
const toastTarget = afterAnswerEditors.find(group => group.key === "after_answer")?.target;
export const ANSWER_TOAST_TYPES: readonly string[] =
  toastTarget?.kind === "component" && toastTarget.forTypes !== "*" ? toastTarget.forTypes : [];
export const ANSWER_TOAST_BLOCKED = "Already moves on. Change “After an answer” first, in Content.";

// Embedded in the Studio script too. "+ Answer toast" on the selected question: null = it cannot take one,
// "open" = it already has one, otherwise the after_answer to store. The catalogue draws Then "Move on after a
// delay" and Move on after "1.2 s"; a multi-select waits for Continue, so it stays. Each answer starts with its
// own label as its message; an existing move-on delay and icon are kept.
export function answerToastFor(node: any, types: readonly string[]): { after_answer: Record<string, unknown> } | "open" | null {
  function bag(value: unknown): boolean { return !!value && typeof value === "object" && !Array.isArray(value); }
  if (!node || types.indexOf(node.type) === -1) return null;
  if (node.props !== undefined && !bag(node.props)) return null;
  var props = node.props || {};
  if (props.dyn !== undefined && !bag(props.dyn)) return null;
  var current = props.dyn ? props.dyn.after_answer : undefined;
  if (current !== undefined && !bag(current)) return null;
  if (current && (current.then === "message_move" || current.then === "message_stay")) return "open";
  if (current && current.then !== undefined && current.then !== "move_after") return null;
  var answers = node.type === "TwoButtonYesNo"
    ? [{ value: "true", label: props.yesLabel || "Yes" }, { value: "false", label: props.noLabel || "No" }]
    : Array.isArray(node.choices) ? node.choices : [];
  var messages: Record<string, { text: string }> = {};
  var count = 0;
  answers.forEach(function (answer: { value?: unknown; label?: unknown }) {
    var text = answer && typeof answer.label === "string" ? answer.label.trim() : "";
    if (!text || text.indexOf("{{") !== -1) return;
    messages[String(answer.value)] = { text: text };
    count++;
  });
  if (!count) return null;
  var after: Record<string, unknown> = {};
  Object.keys(current || {}).forEach(function (key) { after[key] = current[key]; });
  after.then = node.type === "MultiChoiceCardGroup" ? "message_stay" : "message_move";
  if (after.then === "message_move" && after.delay_ms === undefined) after.delay_ms = 1200;
  after.messages = messages;
  return { after_answer: after };
}

// Other names used by fn-add-part and the Studio tiles. Ordinary synonyms
// come straight from each catalogue entry's find field.
const otherNames: Readonly<Record<string, readonly string[]>> = {
  "part-button": ["Continue button"],
  "part-choice": ["Buttons", "Cards"],
  "part-multi-select": ["Multiselect"],
  "part-slider": ["Slider scale"],
  "part-question-group": ["Questions on one screen starter"],
  "part-address": ["Address zip location"],
  "part-text": ["Text legal note reassurance disclosure"],
  "part-picture": ["Image / Logo"],
  "part-beforeafter": ["Compare pictures", "Beforeafter"],
  "part-divider": ["Spacer gap", "Divider"],
  "part-legal": ["Legal", "Legal text", "Disclosure", "Legal line"],
  "part-foldout": ["Foldout", "Fold-out FAQ"],
  // The names these parts had before the prototype's plain ones.
  "part-headline": ["Headline"],
  "part-subheadline": ["Subheadline"],
  "part-picture-answers": ["Picture answers"],
  "part-rating": ["Rating"],
  "part-sticky": ["Sticky area"],
  "part-iconlist": ["Benefits list"],
  "part-trust": ["Logo strip"],
  "part-highlight": ["Big stat"],
  "part-line-chart": ["Chart", "Charts", "Visual"],
  "part-bars-chart": ["Chart", "Charts", "Bars chart"],
  "part-checkout": ["Paywall"],
};

function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[\s/(),_\-\u2010-\u2015]+/g, " ").trim();
}

interface SearchRow {
  entryId: string;
  name: string;
  aliases: string[];
  words: string;
}

function searchRows(): SearchRow[] {
  ensureDynamicRegistered();
  const tiles = dynLibraryTiles();
  return parts.map(entry => {
    const seed = ADD_PART_TYPES[entry.id];
    // A shared type's other views have their own names (e.g. Bar chart).
    const aliases = [...(otherNames[entry.id] ?? [])];
    const tile = tiles.find(item => item.defaultType === seed?.type &&
      (entry.id === "part-line-chart" || entry.id === "part-checkout" ||
        [entry.name, ...aliases].some(name => normalizeSearch(name).startsWith(normalizeSearch(item.label)))));
    if (tile) aliases.push(tile.label, tile.dataName);
    return {
      entryId: entry.id, name: normalizeSearch(entry.name), aliases: aliases.map(normalizeSearch),
      words: normalizeSearch([entry.name, ...aliases, entry.find].join(" ")),
    };
  });
}

// Embedded in the Studio island too. Each bucket preserves catalogue order.
function rankedIds(rows: SearchRow[], query: string): string[] {
  var buckets: string[][] = [[], [], [], [], []];
  var terms = query.split(" ");
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i]!;
    var rank: number;
    if (!query || row.name === query) rank = 0;
    else if (row.aliases.indexOf(query) !== -1) rank = 1;
    else if (row.name.indexOf(query) === 0) rank = 2;
    else if (row.name.indexOf(query) !== -1) rank = 3;
    else if (terms.every(function (term) { return row.words.indexOf(term) !== -1; })) rank = 4;
    else continue;
    buckets[rank]!.push(row.entryId);
  }
  return buckets[0]!.concat(buckets[1]!, buckets[2]!, buckets[3]!, buckets[4]!);
}

const resultsById = new Map(parts.map(entry => [entry.id, { entryId: entry.id, name: entry.name, group: entry.group }]));

export function searchParts(query: string): PartResult[] {
  return rankedIds(searchRows(), normalizeSearch(query)).map(id => ({ ...resultsById.get(id)! }));
}

function groupLabel(group: string): string {
  return group.replace(/^Parts · /, "");
}

const placements = {
  after: "After the selected part",
  before: "Before the selected part",
  inside: "Inside the selected group",
  end: "At the end of the section",
} as const;

function renderParts(ctx: InspectorContext): string {
  ensureDynamicRegistered();
  const groups = new Map<string, string[]>();
  // Name the insert action explicitly, including the older search terms.
  const addNames: Record<string, string> = {
    "part-free-text": "Short text", "part-choice": "Buttons", "part-button": "Continue",
    "part-picture": "Image / Logo", "part-line-chart": "Visual · Line chart",
  };
  const index = searchRows();
  const divider = index.find(row => row.entryId === "part-divider")!;
  index.push({ entryId: "part-spacer", name: "spacer", aliases: ["spacer gap"], words: "spacer gap space" });
  divider.name = "line";
  divider.aliases = ["divider"];
  divider.words = "line divider separator hr";
  const registered = new Set([...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(def => def.type)]);
  for (const entry of parts) {
    const seed = ADD_PART_TYPES[entry.id];
    const available = seed && registered.has(seed.type);
    const action = available ? `draggable="true" data-part-seed="${escapeHtml(JSON.stringify(seed))}"`
      : `aria-disabled="true" data-part-hint="${escapeHtml(settingPlaces[entry.id] ?? `${entry.name} is unavailable in this editor.`)}"`;
    const id = escapeHtml(entry.id);
    const label = entry.id === "part-divider" ? "Line" : SHORT_PART_NAMES[entry.name] ?? entry.name;
    const name = escapeHtml(label);
    const popup = entry.id === "part-exit-offer";
    const button = popup && ctx.quoteId
      ? `<a data-part-id="${id}" draggable="false" href="/admin/leadgen/quotes/${escapeHtml(ctx.quoteId)}/edit#tab=dyn-popups" target="_blank" rel="noopener">${name}</a>`
      : entry.id === "part-popup"
        ? `<button type="button" data-part-id="${id}" data-part-popup data-part-hint="${escapeHtml(settingPlaces[entry.id]!)}">${name}</button>`
        : entry.id === "part-create-account"
        ? `<button type="button" data-part-id="${id}" data-part-account data-part-hint="${escapeHtml(CREATE_ACCOUNT_ADDED)}">${name}</button>`
        : entry.id === "part-answer-toast"
        ? `<button type="button" data-part-id="${id}" data-part-toast aria-disabled="true" data-part-hint="${escapeHtml(settingPlaces[entry.id]!)}">${name}</button>`
        : `<button type="button" data-part-id="${id}" ${action} title="Add ${escapeHtml(addNames[entry.id] ?? label)}">${name}</button>`;
    const group = entry.id === "part-divider" ? "Parts · Layout" : entry.group;
    if (!groups.has(group)) groups.set(group, []);
    const tiles = groups.get(group)!;
    if (entry.id === "part-divider") {
      tiles.push(`<button type="button" data-part-id="part-spacer" draggable="true" data-part-seed='{"type":"Spacer"}' title="Add Spacer">Spacer</button>`);
    }
    tiles.push(button);
    if (entry.id === "part-picture-answers") {
      tiles.push(`<button type="button" data-part-id="part-icon-cards" draggable="true" data-part-seed='{"type":"IconCardAnswerGrid"}' title="Add Cards">Icon cards</button>`);
    }
  }
  const sections = Array.from(groups, ([group, buttons]) =>
    `<details open data-part-group="${escapeHtml(group)}"><summary>${escapeHtml(groupLabel(group))}</summary><div class="studio-part-tiles">${buttons.join("")}</div></details>`);
  const chips = Object.entries(placements).map(([where, label]) =>
    `<button type="button" class="studio-chip" data-part-where="${where}" title="+ ${label}" aria-pressed="${where === "after"}"${where === "inside" ? " hidden" : ""}>${label}</button>`);
  return `<section class="studio-parts" aria-label="Component library · + Add part">
    <div role="tablist" aria-label="+ Add part" class="studio-add-tabs">
      <button type="button" role="tab" id="lg-add-parts-tab" aria-controls="lg-add-parts-panel" aria-selected="true">Parts</button>
      <button type="button" role="tab" id="lg-add-recent-tab" aria-controls="lg-add-recent-panel" aria-selected="false" tabindex="-1">Recent</button>
      <button type="button" role="tab" id="lg-add-library-tab" aria-controls="lg-add-library-panel" aria-selected="false" tabindex="-1">Library</button>
    </div>
    <div data-card-usage-error role="alert" hidden></div>
    <div role="tabpanel" id="lg-add-parts-panel" aria-labelledby="lg-add-parts-tab">
    <input class="form-input" type="search" aria-label="Search parts" placeholder="Search components…" data-part-search>
    <small data-part-count role="status">${index.length} parts</small>
    <fieldset class="studio-part-placement" hidden><legend>New part lands</legend>${chips.join("")}</fieldset>
    <div data-part-location></div>
    <div data-part-results role="region" aria-label="Search results" hidden></div>
    <div data-part-groups>
      <details open data-part-recent-group hidden><summary>Recent</summary><div class="studio-part-tiles" data-part-recent-list></div></details>
      ${sections.join("")}
      <a href="/admin/leadgen/quotes" data-studio-callout-open>Page frame ›</a>
    </div>
    </div>
    <div role="tabpanel" id="lg-add-recent-panel" aria-labelledby="lg-add-recent-tab" hidden>
      <h3>Recent parts</h3>

      <div class="studio-part-tiles" data-part-recent-list></div>
      <p data-part-recent-empty>No recent parts</p>
    </div>
    <div role="tabpanel" id="lg-add-library-panel" aria-labelledby="lg-add-library-tab" hidden></div>
    <dialog class="studio-confirm" data-part-card-confirm aria-labelledby="lg-add-card-notice">
      <p id="lg-add-card-notice"></p>
      <button type="button" class="btn btn-outline" data-part-card-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-part-card-accept>Add card</button>
    </dialog>
    <script type="application/json" data-part-index>${JSON.stringify(index).replace(/</g, "\\u003c")}</script>
  </section>`;
}

export const module: StudioModule = {
  key: "add-part",
  region: "left",
  html: renderParts,
  css: `.studio-add-tabs{display:flex;gap:2px;margin-bottom:8px}
    .studio-add-tabs button{flex:1;min-width:0;font:inherit;cursor:pointer;padding:6px;border:1px solid var(--c-border);border-radius:5px;background:var(--c-surface)}
    .studio-add-tabs [aria-selected="true"]{border-color:var(--c-primary);font-weight:600}
    .studio-parts details{margin-block:10px}.studio-parts summary{cursor:pointer;font-weight:600}
    .studio-part-placement{display:none}
    .studio-parts [data-part-drop-ready]{outline:2px dashed var(--c-primary);outline-offset:2px}
    .studio-part-tiles,.studio-parts [data-part-results]:not([hidden]){display:grid;gap:4px;margin-top:4px}
    .studio-part-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
    .studio-parts [data-part-id]{font:inherit;text-align:start;cursor:pointer;padding:6px 8px;color:inherit;background:var(--c-bg,#fff);border:1px solid var(--c-border,#ccc);border-radius:5px}
    .studio-parts [data-part-id]:focus-visible,.studio-parts:has([data-part-search]:focus) [data-part-results] [data-part-id]:first-child{outline:2px solid var(--c-primary)}
    .studio-parts [data-part-id] small{display:block}.studio-parts [aria-disabled="true"]{opacity:.7}`,
  script: `window.__LG_INSPECTOR__.module('add-part', { mount: function (root, studio) {
    var normalize = ${embedFn(normalizeSearch)};
    var rank = ${embedFn(rankedIds)};
    var rows = JSON.parse(root.querySelector('[data-part-index]').textContent);
    var search = root.querySelector('[data-part-search]');
    var results = root.querySelector('[data-part-results]');
    var groups = root.querySelector('[data-part-groups]');
    var count = root.querySelector('[data-part-count]');
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (item) {
          var active = item === tab;
          item.setAttribute('aria-selected', String(active));
          item.setAttribute('tabindex', active ? '0' : '-1');
          document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
        });
      });
      tab.addEventListener('keydown', function (event) {
        var next;
        if (event.key === 'ArrowLeft') next = tabs[(index + tabs.length - 1) % tabs.length];
        else if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
        else if (event.key === 'Home') next = tabs[0];
        else if (event.key === 'End') next = tabs[tabs.length - 1];
        else return;
        event.preventDefault();
        event.stopPropagation();
        next.focus();
        next.click();
      });
    });
    var placementHint = root.querySelector('[data-part-location]');
    var chips = Array.prototype.slice.call(root.querySelectorAll('[data-part-where]'));
    var meta = document.getElementById('lg-studio-meta');
    var types = meta ? JSON.parse(meta.textContent || '{}').types || {} : {};
    // Explicit insertion commands apply to this selection only.
    var preferred = 'after';

    function groupType(selected) {
      return selected && types[selected.type] || {};
    }
    function placementFor(type) {
      return preferred === 'inside' && !type.container && !type.question_group ? 'after' : preferred;
    }
    var accountTile = root.querySelector('[data-part-account]');
    var accountActive = false;
    if (accountTile && placementHint) {
      ['pointerenter', 'pointerleave', 'focus', 'blur'].forEach(function (event) {
        accountTile.addEventListener(event, function () {
          accountActive = accountTile.matches(':hover, :focus-visible');
          refreshPlacement();
        });
      });
    }
    function defaultTarget() {
      var state = studio.state && studio.state();
      return state && state.content && (state.content.components || []).find(function (part) {
        var action = part.props && part.props.dyn && part.props.dyn.button_action;
        return part.type === 'ContinueButton' && (!action || action.do === 'continue');
      });
    }
    function refreshPlacement() {
      var selected = studio.selected();
      var type = groupType(selected);
      var where = placementFor(type);
      if (placementHint) placementHint.textContent = !accountActive && !selected && defaultTarget() ? 'Adds before Continue'
        : accountActive || !selected || where === 'end' ? 'Adds at the end'
        : 'Adds ' + where + ' ' + (window.__studio && window.__studio.partName ? window.__studio.partName(selected) : type.label);
      chips.forEach(function (chip) {
        var value = chip.getAttribute('data-part-where');
        chip.hidden = value === 'inside' && !type.container && !type.question_group;
        chip.setAttribute('aria-pressed', String(value === where));
      });
    }
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        if (chip.hidden) return;
        preferred = chip.getAttribute('data-part-where');
        refreshPlacement();
      });
    });
    if (studio.on) {
      studio.on('select', function () { preferred = 'after'; refreshPlacement(); });
      studio.on('change', refreshPlacement);
    }
    // Picking a choice on the canvas only updates data-scope, without emitting 'select'.
    var choiceScope = document.querySelector('[data-builder-scope]');
    if (choiceScope && typeof MutationObserver !== 'undefined') {
      new MutationObserver(refreshPlacement).observe(choiceScope, { attributeFilter: ['data-scope'] });
    }
    refreshPlacement();
    var answerToastFor = ${embedFn(answerToastFor)};
    var toastTypes = ${JSON.stringify(ANSWER_TOAST_TYPES)};
    function refreshToast() {
      var ok = !!answerToastFor(studio.selected(), toastTypes);
      Array.prototype.forEach.call(root.querySelectorAll('[data-part-toast]'), function (tile) {
        tile.setAttribute('aria-disabled', String(!ok));
      });
    }
    if (studio.on) {
      studio.on('select', refreshToast);
      studio.on('change', refreshToast);
    }
    refreshToast();
    function addToast(button) {
      var node = studio.selected();
      var seed = answerToastFor(node, toastTypes);
      if (!seed) {
        var after = node && node.props && node.props.dyn && node.props.dyn.after_answer;
        if (after && after.then && after.then !== 'move_after' && toastTypes.indexOf(node.type) !== -1) {
          refuse(${JSON.stringify(ANSWER_TOAST_BLOCKED)});
        } else refuse('Pick a question with answers.', button.getAttribute('data-part-hint'));
        return;
      }
      if (seed !== 'open') {
        if (!node.props) node.props = {};
        if (!node.props.dyn) node.props.dyn = {};
        node.props.dyn.after_answer = seed.after_answer;
        studio.afterModelChange();
      }
      studio.select(node.question_id);
      var inspector = window.__LG_INSPECTOR__;
      if (inspector.openView) inspector.openView('part-answer-toast', node, {});
    }
    var accountForm = ${P14_ES5.registrationParts};
    var originalName = ${embedFn(originalName)};
    function insertRefusal(type, target) {
      return studio.insertRefusal ? studio.insertRefusal(type, target) : 'Pick Section and try again.';
    }
    function addAccount(button) {
      var components = studio.state().content.components;
      var form = accountForm(components);
      if (!form) {
        var has = { NameFieldsGroup: false, EmailInputQuestion: false, ContinueButton: false };
        (function walk(nodes) {
          (nodes || []).forEach(function (node) {
            if (!node) return;
            if (node.type === 'NameFieldsGroup' || (node.type === 'FreeTextQuestion' && /^(?:full_?name|first_?name|name)$/i.test(originalName(node.internal_field || '')))) has.NameFieldsGroup = true;
            if (node.type === 'EmailInputQuestion') has.EmailInputQuestion = true;
            var act = node.props && node.props.dyn && node.props.dyn.button_action;
            if (node.type === 'ContinueButton' && (!act || act.do === 'continue')) has.ContinueButton = true;
            walk(node.children);
          });
        }(components));
        var fields = [];
        if (!has.NameFieldsGroup) fields.push(['FreeTextQuestion', 'fullName', { label: 'Full name', placeholder: 'Full name' }]);
        if (!has.EmailInputQuestion) fields.push(['EmailInputQuestion', 'email', { label: 'Email', placeholder: 'Email' }]);
        fields.push(['FreeTextQuestion', 'password', { label: 'Password', placeholder: 'Password',
          dyn: { secret: true, hidden_typing: { min_length: 8, short_text: 'At least 8 characters required.' } } }]);
        fields.push(['FreeTextQuestion', 'confirmPassword', { label: 'Confirm password', placeholder: 'Confirm password',
          dyn: { secret: true, hidden_typing: { min_length: 8, short_text: 'At least 8 characters required.', mismatch_text: 'The passwords don\u2019t match.' } } }]);
        fields.push(['TwoButtonYesNo', 'termsAccepted', { label: 'Terms agreement',
          yesLabel: 'I understand and agree to the Terms & conditions and Privacy Policy', dyn: { tick_box: { must_tick: true } } }]);
        if (!has.ContinueButton) fields.push(['ContinueButton', null, { label: 'Create my account' }]);
        var target = { where: 'end' };
        var group = studio.insert('Stack', target, fields.map(function (field) { return field[0]; }), {});
        if (!group || !group.children) return insertRefusal('Stack', target);
        var password = null;
        group.children.forEach(function (child, i) {
          var field = fields[i];
          if (field[1]) child.internal_field = field[1];
          child.props = Object.assign({}, child.props || {}, field[2]);
          if (field[1] === 'password') password = child;
          if (field[1] === 'confirmPassword' && password) child.props.dyn.hidden_typing.must_match = 'q_' + password.question_id;
        });
        studio.afterModelChange();
        form = accountForm(studio.state().content.components);
      }
      if (!form) return 'Check the account fields in Layers.';
      studio.select(null);
      if (window.__LG_INSPECTOR__.openView) window.__LG_INSPECTOR__.openView('part-create-account', form.submit || form.password, {});
      count.textContent = button.getAttribute('data-part-hint');
    }
    var buttons = Object.create(null);
    Array.prototype.forEach.call(groups.querySelectorAll('[data-part-id]'), function (button) {
      buttons[button.getAttribute('data-part-id')] = button;
    });
    var recentKey = 'lg-studio-recent-parts';
    var limitRecent = ${embedFn(limitedRecent)};
    var recent = [];
    var recentStorage;
    try { recentStorage = window.localStorage; } catch (e) {}
    function readRecent() {
      if (!recentStorage) return;
      try {
        var ids = JSON.parse(recentStorage.getItem(recentKey) || '[]');
        if (Array.isArray(ids)) recent = limitRecent(ids.filter(function (id) {
          return typeof id === 'string' && buttons[id] && buttons[id].hasAttribute('data-part-seed');
        }), ${RECENT_LIMIT});
      } catch (e) {}
    }
    var recentLists = root.querySelectorAll('[data-part-recent-list]');
    function drawRecent() {
      root.querySelector('[data-part-recent-group]').hidden = !recent.length;
      root.querySelector('[data-part-recent-empty]').hidden = !!recent.length;
      Array.prototype.forEach.call(recentLists, function (list) {
        var focused = document.activeElement;
        var focusId = focused && focused.parentNode === list && focused.getAttribute('data-part-id');
        list.textContent = '';
        recent.forEach(function (id) {
          var tile = buttons[id].cloneNode(true);
          list.appendChild(tile);
          if (id === focusId) tile.focus();
        });
      });
    }
    function remember(id) {
      readRecent();
      recent = limitRecent([id].concat(recent), ${RECENT_LIMIT});
      if (recentStorage) {
        try { recentStorage.setItem(recentKey, JSON.stringify(recent)); } catch (e) { recentStorage = null; }
      }
      drawRecent();
    }
    readRecent();
    drawRecent();
    if (window.addEventListener) window.addEventListener('storage', function (event) {
      if (event.key === recentKey || event.key === null) { readRecent(); drawRecent(); }
    });
    function filter() {
      var query = normalize(search.value);
      results.textContent = '';
      results.hidden = !query;
      groups.hidden = !!query;
      if (!query) { count.textContent = rows.length + ' parts'; return; }
      var ids = rank(rows, query);
      count.textContent = ids.length ? ids.length + ' found' : 'No parts found';
      ids.forEach(function (id) {
        var tile = buttons[id].cloneNode(true);
        var label = document.createElement('small');
        label.textContent = buttons[id].closest('details').querySelector('summary').textContent;
        tile.appendChild(label);
        results.appendChild(tile);
      });
    }
    search.addEventListener('input', filter);
    function specFor(button) {
      var seed = JSON.parse(button.getAttribute('data-part-seed'));
      var id = button.getAttribute('data-part-id');
      var query = button.closest('[data-part-results]') ? normalize(search.value) : '';
      var selected = studio.selected();
      var type = groupType(selected);
      var where = placementFor(type);
      // Cards is an alternate insertion of Choice.
      if (id === 'part-choice' && query === 'cards') seed = { type: 'IconCardAnswerGrid' };
      // addComponentAt merges props one level deep. Keep the inspector's other
      // new-part option groups when the tile supplies a particular presentation.
      if (seed.defaultProps && seed.defaultProps.dyn && window.__LG_INSPECTOR__.seedNewPart) {
        var defaults = window.__LG_INSPECTOR__.seedNewPart(seed.type);
        seed.defaultProps.dyn = Object.assign({}, defaults.dyn, seed.defaultProps.dyn);
      }
      var target = selected || defaultTarget();
      seed.where = selected ? where : target ? 'before' : 'end';
      if (seed.where !== 'end') seed.ref = target.question_id;
      // The legacy starter appends to a selected question group, irrespective of a pointer hint.
      if (id === 'part-question-group' && (!selected || (where === 'inside' && type.question_group))) {
        seed.starter = 'questions_one_screen';
      }
      return seed;
    }
    function insertSpec(spec, id) {
      if (spec.starter) {
        var starter = document.querySelector('[data-studio-library] [data-add-starter="questions_one_screen"]');
        var selected = studio.selected();
        if (starter && (selected ? selected.question_id === spec.ref : !spec.ref)) {
          if (starter.getAttribute('data-bind-disabled') !== 'true') { starter.click(); remember(id); } else refuse('Edit the existing title in Layers.');
          return;
        }
      }
      var target = { where: spec.where };
      if (spec.ref) target.ref = spec.ref;
      var node = studio.insert(spec.type, target, spec.childTypes, spec.defaultProps);
      if (node) {
        studio.select(node.question_id);
        if (studio.showAddedPart) studio.showAddedPart(node.question_id);
        remember(id);
      }
      if (!node) { refuse(insertRefusal(spec.type, target)); return; }
      if (node.type === 'CardPanel') {
        count.textContent = 'Card added';
        if (palette) palette.open = false;
      }
    }
    function pickRightPicture(use) {
      var picture = document.createElement('input');
      count.textContent = 'Choose the right picture for Before / after.';
      studio.openMediaPicker({ input: picture, onpick: function () { use(picture.value); } });
    }
    var cardUsage;
    var cardError = root.querySelector('[data-card-usage-error]');
    function refuse(message, hint) {
      // Standalone library callers still use the search status for guidance.
      if (!palette) count.textContent = hint || message;
      var notice = cardError || count;
      notice.textContent = message;
      if (cardError && cardError.toggleAttribute) cardError.toggleAttribute('data-long-notice', message.length > 32);
      notice.hidden = false;
      if (notice.scrollIntoView) notice.scrollIntoView({ block: 'nearest' });
    }
    function currentSection() {
      var section = studio.state && studio.state();
      return section && section.public_id;
    }
    // A standalone palette has no editor save guard.
    function standaloneUsage(section, fetch) {
      ${SAVE_FETCH}
      return saveFetch('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage', {
        credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }
      }).then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      });
    }
    function readCardUsage() {
      var section = currentSection();
      if (!section) return null;
      if (cardUsage && cardUsage.section === section) return cardUsage;
      var check = cardUsage = { section: section, count: null, fromPalette: palette && palette.open };
      var usage = studio.readUsage ? studio.readUsage(true) : standaloneUsage(section, window.fetch || fetch);
      check.ready = usage.then(function (reply) {
        if (!Number.isSafeInteger(reply.live_funnels) || reply.live_funnels < 0) throw new Error();
        check.count = reply.live_funnels;
      }).catch(function () {
        if (cardUsage !== check) return;
        cardUsage = null;
        if (section !== currentSection()) return;
        if (check.fromPalette && !palette.open) return;
        if (palette && !check.fromPalette) palette.open = true;
        refuse('Live check failed. Try again.');
      });
      return check;
    }
    var dialog = root.querySelector('[data-part-card-confirm]');
    // Both Add part and Group as can request confirmation with the palette closed.
    var palette = dialog && dialog.closest('[data-part-palette]');
    if (palette) {
      palette.parentNode.appendChild(dialog);
      // A close and reopen can coalesce into a single toggle event.
      function leaveAdd() {
        if (cardUsage && cardUsage.fromPalette) cardUsage = null;
        if (pressedCard && pressedCard.check.fromPalette) pressedCard = null;
        if (cardError) cardError.hidden = true;
      }
      if (window.MutationObserver) new window.MutationObserver(function (records) {
        if (records.some(function (record, i) {
          var next = records[i + 1];
          return record.oldValue !== null && (next ? next.oldValue === null : !palette.open);
        })) leaveAdd();
      }).observe(palette, { attributes: true, attributeFilter: ['open'], attributeOldValue: true });
      palette.addEventListener('toggle', function () {
        refreshPlacement();
        if (!palette.open) leaveAdd();
      });
    }
    // Set the initial folds only once, when the rail can actually be measured.
    var rail = palette && palette.parentNode;
    if (rail && window.ResizeObserver) {
      var initialFolds = new window.ResizeObserver(function () {
        if (!palette.open || !groups.offsetHeight) return;
        initialFolds.disconnect();
        var narrow = window.matchMedia && window.matchMedia('(max-width:900px)');
        var stacked = narrow && narrow.matches;
        var available = Math.min(rail.clientHeight, Math.ceil(window.innerHeight - rail.getBoundingClientRect().top - rail.clientTop));
        // Fold from the end so even collapsed headings and the link have room.
        var sections = groups.querySelectorAll('[data-part-group]');
        var focusedTile = stacked && groups.querySelector('[data-part-group] [data-part-id]:focus');
        for (var i = sections.length - 1; i >= 0; i--) {
          if (stacked) sections[i].open = sections[i].getAttribute('data-part-group') === 'Parts · Questions';
          else if (rail.scrollHeight > available) sections[i].open = false;
          else break;
        }
        // “Add a part inside” can focus a tile before this first measurement.
        if (focusedTile && !focusedTile.closest('[data-part-group]').open) {
          var firstOpen = groups.querySelector('[data-part-group][open] [data-part-id]');
          if (firstOpen) firstOpen.focus();
        }
      });
      initialFolds.observe(groups);
    }
    var pendingCard;
    function finishCard(accept) {
      var pending = pendingCard;
      pendingCard = null;
      dialog.close();
      if (accept && pending && pending.section === currentSection()) pending.add();
    }
    if (dialog) {
      dialog.querySelector('[data-part-card-accept]').addEventListener('click', function () { finishCard(true); });
      dialog.querySelector('[data-part-card-cancel]').addEventListener('click', function () { finishCard(false); });
      dialog.addEventListener('cancel', function () { pendingCard = null; });
    }
    function approveCard(check, add, drag) {
      if (cardUsage !== check || (check.fromPalette && !palette.open)) return;
      cardUsage = null;
      if (check.section !== currentSection() || check.count === null || pendingCard) return;
      if (check.count === 0) { add(); return; }
      var message = 'Live in ' + check.count +
        (check.count === 1 ? ' funnel.' : ' funnels.') + ' Visitors see it once you save.';
      if (!dialog || typeof dialog.showModal !== 'function') {
        if (window.confirm(message)) add();
        return;
      }
      pendingCard = { section: check.section, add: add };
      dialog.querySelector('#lg-add-card-notice').textContent = message;
      dialog.querySelector('[data-part-card-accept]').textContent = drag ? 'Allow drag' : 'Add card';
      dialog.showModal();
    }
    var pressedCard;
    function addCard(add, button) {
      var press = pressedCard;
      pressedCard = null;
      if (button && press && press.button === button && press.check.section === currentSection()) {
        if (press.check !== cardUsage) return;
      } else if (cardUsage && !cardUsage.adding && cardUsage.count !== null) cardUsage = null;
      if (cardError) cardError.hidden = true;
      var check = readCardUsage();
      if (!check) { add(); return; }
      if (check.adding) return;
      check.adding = true;
      check.ready.then(function () { approveCard(check, add, false); });
    }
    function allowCardDrag(event) {
      var press = pressedCard;
      pressedCard = null;
      var check = press ? press.check : readCardUsage();
      if (!check) return true;
      if (check.allowed) { cardUsage = null; return true; }
      function permitDrag() {
        if (cardError) cardError.hidden = true;
        check.allowed = check.retryDrag = true;
        cardUsage = check;
        count.textContent = 'Drag the card to place it.';
      }
      if (check.count !== null) {
        approveCard(check, permitDrag, true);
        if (check.allowed) { cardUsage = null; return true; }
      } else {
        // The canvas can read only what was put on the native transfer during
        // dragstart. A cold or slow lookup must finish before releasing a Card.
        check.retryDrag = true;
        check.ready.then(function () {
          if (cardUsage !== check || check.count === null) return;
          if (dialog && typeof dialog.showModal === 'function') approveCard(check, permitDrag, true);
          else count.textContent = 'Drag the card to place it.';
        });
      }
      event.preventDefault();
      return false;
    }
    function warmCardDrag(event) {
      var button = event.target.closest('[data-part-id="part-card"],[data-add-component="CardPanel"]');
      if (!button || (pressedCard && pressedCard.event === event)) return;
      if (cardUsage && !cardUsage.adding && !cardUsage.retryDrag) cardUsage = null;
      var check = readCardUsage();
      pressedCard = check && { button: button, check: check, event: event };
    }
    root.addEventListener('pointerdown', warmCardDrag);
    // The original palette and grouping buttons are also mounted in V2. Let
    // their own handlers perform the insertion, with their original placement.
    Array.prototype.forEach.call(document.querySelectorAll('[data-add-component="CardPanel"],[data-outline-wrap="CardPanel"],[data-studio-act="group-cardpanel"]'), function (button) {
      var approved = false;
      function ask(event) {
        if (approved || !currentSection()) return;
        event.preventDefault();
        event.stopPropagation();
        addCard(function () {
          approved = true;
          try { button.click(); } finally { approved = false; }
        }, button);
      }
      button.addEventListener('click', ask);
      if (button.hasAttribute('data-add-component')) {
        button.addEventListener('pointerdown', warmCardDrag);
        button.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') ask(event); });
        button.addEventListener('dragstart', function (event) { if (!allowCardDrag(event)) event.stopPropagation(); });
      }
    });
    var dragPicture = '';
    root.addEventListener('click', function (event) {
      var button = event.target.closest('[data-part-id]');
      if (!button) return;
      if (cardError && button.getAttribute('data-part-id') !== 'part-card') cardError.hidden = true;
      if (button.hasAttribute('href')) return;
      if (button.hasAttribute('data-part-toast')) { addToast(button); return; }
      if (button.hasAttribute('data-part-account')) {
        var error = addAccount(button);
        if (error) refuse(error);
        return;
      }
      if (button.hasAttribute('data-part-popup')) {
        // The same view as the outline's pop-up row: the open section is the pop-up (display_mode popup).
        var section = typeof sectionProvider !== 'undefined' && sectionProvider.read();
        if (section && section.display_mode === 'popup') window.__LG_INSPECTOR__.openView('part-popup', section, { owner: 'section' });
        else if (window.__studio && window.__studio.openSection) {
          window.__studio.openSection('Content');
          var show = document.querySelector('[data-insp-entry="section-settings"] [aria-label="Show as"]');
          if (show) {
            var first = show.querySelector('button,input,select');
            if (first) first.focus();
            show.scrollIntoView({ block: 'nearest' });
          }
        } else refuse('Set Show as to A pop-up first.', button.getAttribute('data-part-hint'));
        return;
      }
      if (!button.hasAttribute('data-part-seed')) {
        refuse(button.getAttribute('data-part-id') === 'part-exit-offer'
          ? 'Add it in the funnel: Logic, Pop-ups.' : 'Part missing. Reload the editor.');
        return;
      }
      var spec = specFor(button);
      var id = button.getAttribute('data-part-id');
      if (spec.type === 'CardPanel') { addCard(function () { insertSpec(spec, id); }, button); return; }
      if (id === 'part-beforeafter') {
        if (!dragPicture) {
          pickRightPicture(function (key) { spec.defaultProps.dyn.compare = { right: key }; insertSpec(spec, id); });
          return;
        }
        spec.defaultProps.dyn.compare = { right: dragPicture };
        dragPicture = '';
      }
      insertSpec(spec, id);
    });
    var dragged = null;
    var dropChip = null;
    var dropHint = null;
    function clearHint() {
      if (!dropHint) return;
      if (dropHint.outline) dropHint.el.removeAttribute('data-outline-drop');
      else dropHint.el.classList.remove(dropHint.mark);
      dropHint = null;
    }
    function finishDrag() {
      clearHint();
      if (dropChip) dropChip.removeAttribute('data-part-drop-ready');
      if (placementHint) placementHint.removeAttribute('data-part-drop-ready');
      dragged = null;
      dropChip = null;
    }
    function partCount(nodes) {
      return nodes.reduce(function (count, node) { return count + 1 + partCount(node.children || []); }, 0);
    }
    function commitDrop() {
      var part = dragged;
      finishDrag();
      function add() {
        if (part.section === currentSection()) insertSpec(part.spec, part.id);
      }
      if (part.confirm) addCard(add, part.button);
      else add();
    }
    function findPart(nodes, id) {
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node.question_id === id) return node;
        var child = node.children && findPart(node.children, id);
        if (child) return child;
      }
    }
    // Transfers between the palette and an iframe can have an empty text/plain
    // payload. Only handle a drag started by this palette, once per document.
    var bound = new WeakSet();
    function bindDrop(surface, outline, preview) {
      if (!surface || bound.has(surface)) return;
      bound.add(surface);
      function onDrag(event) {
        if (!dragged) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        clearHint();
        var screen = preview && document.querySelector('[data-preview-screen]');
        if (screen && screen.value && screen.value !== currentSection()) return;
        var attr = outline ? 'data-outline-qid' : 'data-question-id';
        var el = event.target.closest && event.target.closest('[' + attr + ']');
        var ref = el && el.getAttribute(attr);
        var where = 'end';
        if (el) {
          var node = findPart(studio.state().content.components, ref);
          if (!node) return;
          var type = groupType(node);
          var box = el.getBoundingClientRect();
          var y = (event.clientY - box.top) / box.height;
          where = (type.container || type.question_group) && y > 0.25 && y < 0.75 ? 'inside' : y < 0.5 ? 'before' : 'after';
        }
        if (event.type === 'drop') {
          dragged.spec.where = where;
          dragged.spec.ref = ref;
          delete dragged.spec.starter;
          commitDrop();
        } else if (el) {
          var mark = 'studio-drop-' + (where === 'inside' ? 'into' : where);
          dropHint = { el: el, outline: outline, mark: mark };
          if (outline) el.setAttribute('data-outline-drop', where);
          else el.classList.add(mark);
        }
      }
      surface.addEventListener('dragover', onDrag, true);
      surface.addEventListener('drop', onDrag, true);
      surface.addEventListener('dragleave', clearHint);
    }
    function bindSurfaces() {
      bindDrop(document.querySelector('[data-outline-parts]'), true, false);
      bindDrop(document.querySelector('[data-studio-canvas]'), false, false);
      bindDrop(document.querySelector('.studio-preview-surface'), false, true);
      Array.prototype.forEach.call(document.querySelectorAll('#lg-studio-canvas-frame,.studio-preview-canvas'), function (frame) {
        var preview = frame.classList.contains('studio-preview-canvas');
        function bindFrame() { bindDrop(frame.contentDocument, false, preview); }
        if (!bound.has(frame)) {
          bound.add(frame);
          frame.addEventListener('load', bindFrame);
        }
        bindFrame();
      });
    }
    bindSurfaces();
    // An older canvas drop target can still consume an ordinary tile's native transfer.
    if (studio.on) studio.on('change', function () {
      if (dragged && partCount(studio.state().content.components) > dragged.count) {
        remember(dragged.id);
        finishDrag();
      }
    });
    root.addEventListener('dragstart', function (event) {
      var button = event.target.closest('[data-part-seed]');
      if (!button || !event.dataTransfer) return;
      var spec = specFor(button);
      var confirm = spec.type === 'CardPanel' && dialog && typeof dialog.showModal === 'function';
      if (spec.type === 'CardPanel' && !confirm && !allowCardDrag(event)) return;
      bindSurfaces();
      if (button.getAttribute('data-part-id') === 'part-beforeafter') {
        // A native transfer is writable only during dragstart. Get the required
        // media key before handing the comparison to the canvas.
        if (!dragPicture) {
          event.preventDefault();
          pickRightPicture(function (key) {
            dragPicture = key;
            count.textContent = 'Drag Before / after to place it.';
          });
          return;
        }
        spec.defaultProps.dyn.compare = { right: dragPicture };
        dragPicture = '';
      }
      dragged = { button: button, spec: spec, section: currentSection(), confirm: confirm, id: button.getAttribute('data-part-id'), count: partCount(studio.state().content.components) };
      event.dataTransfer.effectAllowed = 'copy';
      if (confirm) event.dataTransfer.setData('application/x-lg-part', 'card');
      else event.dataTransfer.setData('text/plain', 'add:' + JSON.stringify(spec));
      dropChip = root.querySelector('[data-part-where][aria-pressed="true"]');
      if (dropChip) dropChip.setAttribute('data-part-drop-ready', '');
      if (placementHint) placementHint.setAttribute('data-part-drop-ready', '');
    });
    root.addEventListener('dragend', finishDrag);
    root.addEventListener('dragover', function (event) {
      if (dragged && event.target.closest('[data-part-drop-ready]')) event.preventDefault();
    });
    root.addEventListener('drop', function (event) {
      if (!dragged || !event.target.closest('[data-part-drop-ready]')) return;
      event.preventDefault();
      commitDrop();
    });
    root.addEventListener('keydown', function (event) {
      var fromSearch = event.target === search;
      if (event.isComposing || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter')) return;
      var recentPanel = event.target.closest('#lg-add-recent-panel');
      var options = recentPanel ? recentPanel.querySelectorAll('[data-part-id]') :
        results.hidden ? groups.querySelectorAll('details[open] [data-part-id]') : results.querySelectorAll('[data-part-id]');
      var from = Array.prototype.indexOf.call(options, event.target);
      if (!fromSearch && from < 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (!options.length) return;
      if (event.key === 'Enter') { options[fromSearch ? 0 : from].click(); return; }
      if (event.key === 'ArrowUp' && from <= 0) { (recentPanel ? options[0] : search).focus(); return; }
      options[Math.min(options.length - 1, from + (event.key === 'ArrowDown' ? 1 : -1))].focus();
    });
  }});`,
};
