import { VALUE_NAME_SCRIPT } from "../dynamic/value-names";
import { OUTLINE_NAME_MAX_LENGTH } from "../../../public/leadgen/dynamic/keys/2";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { tapLabels } from "../dynamic/l4/button-inspector";
import { CATALOGUE } from "../inspector/catalogue.generated";
import { P14_ES5 } from "../inspector/widgets/r6/p14-es5.generated";
import { TYPE_MAPS } from "../inspector/spec";
import { outlineSettingsScript } from "../inspector/spec/screens-editor";
import { CHECKS_LOST, checkListScript } from "../dynamic/check/panel";
import { SAVE_FETCH } from "../save-fetch";
import type { StudioModule } from "../inspector/types";
import { ANSWER_TOAST_TYPES, SHORT_PART_NAMES } from "./add-part";
import { messagesCss, messagesScript } from "./messages";
import { STUDIO_CHIP_LAYOUT, STUDIO_COLOR } from "../studio-tokens";

// The approved prototype's plain part names stand in the catalogue. Plan cards keeps its own name there, because Add part
// offers it beside Checkout; in Layers both are the prototype's one Checkout.
const PLAIN_NAMES: Record<string, string> = { ...SHORT_PART_NAMES, "Plan cards": "Checkout" };

// Project the inspector's type map into the labels needed by the rail, with the
// rules of resolveEntry (inspector/engine.ts): equality before presence, then the
// longest matching paths, then Type:kind and the plain type. "a=x&!b" needs every
// term. A null name denotes a read-only entry.
type NameRule = { terms: { path: string; equals?: string; absent?: true }[]; name: string | null };
function catalogueNames() {
  const entries = new Map(CATALOGUE.map(entry => [entry.id, entry]));
  const typeMap: Record<string, string> = Object.assign(Object.create(null), ...TYPE_MAPS);
  const names: Record<string, string | null> = Object.create(null);
  const predicates: Record<string, NameRule[]> = Object.create(null);
  for (const [key, id] of Object.entries(typeMap)) {
    const entry = entries.get(id);
    const name = entry && !entry.readOnly ? entry.name : null;
    const [type, condition] = key.split("?");
    if (condition && type) {
      const terms = condition.split("&").map(term => {
        if (term.startsWith("!")) return { path: term.slice(1), absent: true as const };
        const at = term.indexOf("=");
        return at < 0 ? { path: term } : { path: term.slice(0, at), equals: term.slice(at + 1) };
      });
      (predicates[type] ??= []).push({ terms, name });
    } else {
      names[key] = name;
    }
  }
  const equal = (rule: NameRule) => Number(rule.terms.every(term => term.equals !== undefined));
  const length = (rule: NameRule) => rule.terms.reduce((sum, term) => sum + term.path.length, 0);
  for (const rules of Object.values(predicates)) rules.sort((a, b) => equal(b) - equal(a) || length(b) - length(a));
  return { entries, names, predicates };
}
function outlineNames() {
  const { entries, names, predicates } = catalogueNames();
  // Z2: the Answer toast row shows only under a question that has a message after an answer (the same rule as the
  // view itself, spec/motion/part-answer-toast.ts toastViewOf); "+ Answer toast" adds the message first.
  // FIX-Z3 (review M6): the parts whose panel links "Full answers table ›" (spec/parts-questions.ts questionAnswersLinks)
  // show the Answers table (catalogue: inside those parts, never a part of its own) as a row under them.
  const answersTableParts = ["part-choice", "part-picture-answers", "part-multi-select", "part-dropdown"]
    .map(id => entries.get(id)!.name);
  return jsonForScriptTag({ names, predicates, plain: PLAIN_NAMES, older: entries.get("part-older")!.name, toastTypes: ANSWER_TOAST_TYPES, answersTableParts });
}

/** The editor page's plain name of each stored type (canvas tags, messages). The classic page keeps its own names. */
export function plainTypeLabels(): Record<string, string> {
  return Object.fromEntries(Object.entries(catalogueNames().names).flatMap(([type, name]) =>
    name && !type.includes(":") ? [[type, PLAIN_NAMES[name] ?? name]] : []));
}

export const module: StudioModule = {
  key: "outline",
  region: "left",
  html: ctx => `<section class="studio-outline" aria-label="Layers"${ctx.quoteId ? ` data-outline-quote="${Number(ctx.quoteId)}"` : ""}>
    <div data-outline-identity hidden></div>
    <p data-outline-general hidden></p>
    <div class="studio-outline-tools" role="group" aria-label="Part" hidden>
      <details class="builder-menu"><summary aria-label="Part actions" title="Part actions">⋯</summary><div class="builder-pop">
      <button type="button" data-outline-act="duplicate">Duplicate</button>
      <button type="button" data-outline-wrap="Stack">Group</button>
      <button type="button" data-outline-act="ungroup">Ungroup</button>
      <button type="button" data-outline-act="delete">Delete</button>
      <button type="button" data-outline-act="select-all" hidden>Select all cards</button>
      <details data-outline-group><summary>Group as</summary>
        <button type="button" data-outline-wrap="CardPanel">Card</button>
        <button type="button" data-outline-wrap="GridContainer">Grid</button>
        <button type="button" data-outline-wrap="Columns">Columns</button>
      </details>
      <label><span>Move into</span><select data-outline-move-into aria-label="Move into"><option value="">Move into</option></select></label>
      <button type="button" data-outline-act="move-out">Move out</button></div></details>
    </div>
    <header data-outline-funnel hidden><button type="button" class="btn btn-sm btn-outline" data-outline-settings>Screen settings</button></header>
    <div class="studio-outline-tools" data-outline-screen-tools role="group" aria-label="Screen" hidden>
      <label>Screen name <input class="form-input" type="text" data-outline-screen-name></label>
      <button type="button" data-outline-screen-act="duplicate">Duplicate screen</button>
      <button type="button" data-outline-screen-act="up">Move up</button>
      <button type="button" data-outline-screen-act="down">Move down</button>
      <button type="button" data-outline-screen-act="delete">Delete screen</button>
    </div>
    <p data-outline-load-error role="alert" hidden>Could not load the funnel outline.</p>
    <p data-outline-order-error role="alert" hidden></p>
    <p data-outline-fold-note role="alert" hidden></p>
    <ul data-outline-parts aria-label="Layers"></ul>
    <p class="studio-outline-hint">Drag to reorder</p>
    <script type="application/json" data-outline-names>${outlineNames()}</script>
  </section>`,
  css: messagesCss + `#lg-section-editor .lg-editor-pubid{position:static;inset:auto;z-index:auto;display:block;width:fit-content;margin-bottom:${STUDIO_CHIP_LAYOUT.rowGap}px}
    .studio-chip-fit{box-sizing:border-box;min-width:0;max-width:100%;min-height:${STUDIO_CHIP_LAYOUT.minHeight}px;white-space:normal;overflow-wrap:anywhere}
    .studio-outline{padding-block-end:${STUDIO_CHIP_LAYOUT.safeInset}px}
    .studio-outline header{display:flex;align-items:center;justify-content:space-between;gap:${STUDIO_CHIP_LAYOUT.rowGap}px;flex-wrap:wrap}
    [data-builder-studio] aside.studio-cell-library{padding:8px 8px 12px}
    [data-builder-studio] .studio-cell-library .studio-rail-tabs{display:flex;gap:4px;margin-bottom:8px}
    [data-builder-studio] .studio-cell-library .studio-rail-tabs button{flex:1;min-height:0;padding:3px 8px;border:0;border-radius:6px;background:none;color:var(--a-faint);font:600 11px/17px var(--a-font);text-align:center;cursor:pointer}
    [data-builder-studio] .studio-cell-library .studio-rail-tabs button[aria-selected=true]{background:var(--a-tint);color:var(--a-navy)}
    [data-builder-studio] .studio-cell-library [data-part-palette]>summary{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline ul{list-style:none;margin:0;padding:0;min-width:0}[data-builder-studio] .studio-cell-library .studio-outline ul[hidden]{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-parts]{max-height:none;overflow:visible}
    .studio-outline li>ul{padding-inline-start:13px;border-inline-start:0}
    [data-builder-studio] .studio-cell-library .studio-outline li>ul{padding-inline-start:0;border:0}
    [data-builder-studio] .studio-cell-library .studio-outline button{max-width:100%;text-align:start;font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-row][hidden]{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-name-editor]{flex:1 0 100%;font-size:12px}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-name-editor] input{display:block;width:100%;min-width:0;box-sizing:border-box}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen]>small{display:block;color:${STUDIO_COLOR.mutedLabel}}
    .studio-outline li{position:relative}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line{display:flex;flex-wrap:nowrap;align-items:center;gap:0 5px;min-height:23px;padding:3px 5px;border-radius:6px;font:400 11.5px/17px var(--a-font)}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line:has(>[data-outline-name-editor]){flex-wrap:wrap}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-toggle]{margin-inline-start:min(30%,calc(13px*var(--row-depth,0)));flex:none;width:10px;font-size:9px;text-align:center;color:var(--a-faint);cursor:pointer;user-select:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-handle]{position:static;flex:none;width:15px;font:400 11px/17px var(--a-font);text-align:center;color:var(--a-muted);user-select:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-handle][draggable="true"]{cursor:grab}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-path] [data-outline-handle][draggable="true"]{touch-action:none}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line>[data-outline-row]{flex:1 1 0;min-width:0;min-height:17px;max-width:100%;margin:0;padding:0;border-radius:0;font:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;text-decoration:none;box-shadow:none}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-name{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-name>b,[data-builder-studio] .studio-cell-library .studio-outline [data-outline-row="screen"]{font-weight:600}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-words],[data-builder-studio] .studio-cell-library .studio-outline [data-outline-count]{color:var(--a-faint)}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-count]{flex:none;white-space:nowrap}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line>[data-outline-row]:has([data-outline-words],[data-outline-number]){display:flex;justify-content:start;gap:2px}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-row] :is(b,[data-outline-words]){overflow:hidden;text-overflow:ellipsis}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-number]{flex:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-badge]{flex:none;order:2;font:600 10.5px/13px var(--a-font);white-space:nowrap;padding:2px 8px;border-radius:999px;color:#5B3FD6;background:#EFEAFF}
    [data-builder-studio] .studio-cell-library .studio-outline-hint{margin:8px 4px 0;font-size:10.5px;color:var(--a-faint)}
    .studio-outline [data-outline-drop]::after{content:"";position:absolute;z-index:1;pointer-events:none;inset-inline:0;height:2px;bottom:0;background:#5B3FD6}
    .studio-outline [data-outline-drop="before"]::after{top:0;bottom:auto}
    .studio-outline [data-outline-drop="inside"]::after{inset-inline-start:13px}
    [data-builder-studio] .studio-outline [data-outline-drop="inside"]::after{inset-inline-start:min(30%,calc(13px*(var(--row-depth,0) + 1)))}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-kept]{color:${STUDIO_COLOR.mutedLabel}}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line:hover{background:var(--a-tint)}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line:is([data-outline-selected],:has(>[data-outline-selected])){background:var(--a-navy);color:#fff}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line>[data-outline-row]:hover{background:none;color:inherit}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line:is([data-outline-selected],:has(>[data-outline-selected]))>:is([data-outline-handle],[data-outline-count],[data-outline-row]>[data-outline-words]),[data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line:is([data-outline-selected],:has(>[data-outline-selected])) [data-outline-words]{color:#cfe0f2}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-words]{flex:0 1 auto;min-width:min(4ch,55%);margin-inline-start:2px}
    @media(max-width:900px){[data-builder-studio] aside.studio-cell-library:has([data-part-palette][open]){max-height:none;overflow:visible}
      [data-builder-studio] .studio-cell-library .studio-outline [data-outline-parts]{max-height:var(--outline-limit,299px);overflow:auto}}
    [data-builder-studio] .studio-cell-library .studio-outline-tools[hidden]{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line>.studio-outline-tools{flex:0 0 24px;order:4}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-line>.studio-outline-tools>.builder-menu>summary{list-style:none;padding:0 4px;font:600 11.5px/17px var(--a-font);width:24px;min-width:24px;color:inherit;background:none;border:0;cursor:pointer}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools .builder-pop{position:fixed;inset:auto;width:180px;max-height:80vh;overflow:auto;font-size:12.5px;line-height:1.4;color:var(--a-navy)}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools :is(button,select){max-width:100%;cursor:pointer}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools [data-outline-move-into]{padding:6px 8px;border-radius:7px;font:400 11.5px/1.45 var(--a-font);color:var(--a-navy)}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools :is(button,select):disabled{color:${STUDIO_COLOR.mutedLabel};cursor:default}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools .builder-pop button{display:block;width:100%}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools .builder-pop>button[hidden],[data-builder-studio] .studio-cell-library .studio-outline [data-outline-group][hidden]{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-group]>summary{display:list-item;list-style:disclosure-closed inside;width:100%;cursor:pointer}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-group][open]>summary{list-style-type:disclosure-open}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-group]>summary::marker{font-size:9px}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools]{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-block:6px}[data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools][hidden]{display:none}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools] :is(label,button):not([data-outline-screen-act=up],[data-outline-screen-act=down]){grid-column:1/-1}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools] :is(button,input){box-sizing:border-box;width:100%;min-width:0;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/1.4 var(--a-font);padding:6px 8px;background:white;color:var(--a-ink)}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools] button{font-weight:600;padding:5px 12px;color:var(--a-navy)}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools] [data-outline-screen-act=delete]{color:#C0392B}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-screen-tools] button:enabled:hover{background:var(--a-tint)}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools label{display:grid;gap:3px;min-width:0;font:600 10.5px/1.4 var(--a-font);margin:9px 0 0}
    [data-builder-studio] .studio-cell-library .studio-outline .studio-outline-tools label select{width:100%;margin:0}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-issue]{order:3;flex:none;width:17px;height:17px;min-height:17px;overflow:hidden;white-space:nowrap;padding:0;text-align:center;font:0/0 var(--a-font);border-radius:999px;color:#8A5A00;background:#FBF1DC}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-issue]::before{content:"!";font:700 11.5px/17px var(--a-font)}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-issue][data-block]{color:#C0392B;background:white}
    [data-builder-studio] .studio-cell-library .studio-outline [data-outline-general]{color:#C0392B;font:600 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}`,
  script: messagesScript + String.raw`window.__LG_INSPECTOR__.module('outline', { mount: function (root, studio) {
    var inspector = window.__LG_INSPECTOR__;
    var accountForm = ${P14_ES5.registrationParts};
    var topChip = document.querySelector('[data-studio-validation-chip]');
    if (topChip) topChip.classList.add('studio-chip-fit');
    var sectionChip = document.querySelector('.lg-editor-pubid');
    if (sectionChip) {
      sectionChip.classList.add('studio-chip-fit');
      sectionChip.setAttribute('title', sectionChip.textContent);
      root.querySelector('[data-outline-identity]').appendChild(sectionChip);
    }
    var general = root.querySelector('[data-outline-general]');
    var parts = root.querySelector('[data-outline-parts]');
    // Marks and inline editors can add lines. Measure from the start of
    // the list even when the operator is scrolled to a later part.
    function fitOutlineRows() {
      if (window.innerWidth > 900 || !parts.clientWidth) return;
      var rows = parts.querySelectorAll('.studio-outline-line');
      var limit = 299, height = 0;
      for (var i = 0; i < rows.length; i++) {
        var next = rows[i].getBoundingClientRect().height;
        if (height + next > limit) break;
        height += next;
      }
      var cap = i < rows.length && height > 0 ? height : limit;
      parts.style.setProperty('--outline-limit', cap + 'px');
    }
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(fitOutlineRows).observe(parts, {
        subtree: true, childList: true, attributeFilter: ['hidden']
      });
    }
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitOutlineRows).observe(parts);
    if (window.addEventListener) window.addEventListener('resize', fitOutlineRows);
    var breadcrumb = document.querySelector('[data-studio-breadcrumb]');
    var meta = document.getElementById('lg-studio-meta');
    var studioMeta = meta ? JSON.parse(meta.textContent || '{}') : {};
    var types = studioMeta.types || {};
    var catalogue = JSON.parse(root.querySelector('[data-outline-names]').textContent);
    var tools = root.querySelector('.studio-outline-tools');
    var partMenu = tools.querySelector('details');
    var groupMenu = tools.querySelector('[data-outline-group]');
    var moveInto = tools.querySelector('[data-outline-move-into]');
    var sectionName = document.getElementById('lg-section-name');
    var editor = document.getElementById('lg-section-editor');
    var quoteId = window.location && window.location.search && new URLSearchParams(window.location.search).get('quote_id');
    quoteId = quoteId || (editor && editor.getAttribute('data-lg-quote-id')) || parts.closest('.studio-outline').getAttribute('data-outline-quote');
    var structure = null;
    var drag = null, hint = null;
    var screenContext = null, selectedPageId = null, screenWrite = null, sectionSelected = true, looseRow = false;
    // Layers shows the open section only. The funnel's screens stay reachable from the bar's ⋯ until Quote › Screens
    // holds their actions (PLAN-P07 WI-19, merge M4); a page without the bar has no ⋯ and shows them at once.
    var topbar = document.querySelector('[data-studio-topbar]');
    var showScreens = !topbar;
    // Parts chosen together (Shift-click), the row that holds the ⋯, open rows, and each folded wrapper by its child.
    var chosen = [], menuRow = null, openRows = Object.create(null), ownerIds = Object.create(null);
    var screenTools = root.querySelector('[data-outline-screen-tools]');
    var screenName = screenTools.querySelector('[data-outline-screen-name]');
    ${outlineSettingsScript}
    var retryCopy = null;
    var screenHistory = Object.create(null);
    var orderError = root.querySelector('[data-outline-order-error]');
    var rowsById, rowsByPath, namesById;
    var checked = [];
    var saveOnly = [];
    var pendingSave = null;
    var idleText, timer, revision = 0, LOST = '${CHECKS_LOST}';
    // The top bar's Checks chip is the only one (PLAN-P07 WI-01, WI-05).
    // It counts this screen's blocks in the list of the menu (dynamic/check/panel.ts), and both take that list from here: what blocks
    // saving and the Studio's own hints (rows), then the publish findings, which the menu reads and hands over (found).
    ${checkListScript}
    ${SAVE_FETCH}
    // before: the refusals an edit took off the list. They come back when the check after it doesn't answer.
    var before = [];
    var checks = { rows: [], found: [], timing: [], wait: document.querySelector('[data-studio-check-panel]') ? 'Checking…' : '',
      all: function () {
        var checkouts = [];
        (function walk(nodes) {
          (nodes || []).forEach(function (node) {
            if (node.type === 'Checkout') checkouts.push(node.question_id);
            walk(node.children);
          });
        }((studio.state().content || {}).components));
        return checkList(checks.rows.filter(function (row) { return row.level === 'block'; }).concat(checks.timing),
          checks.rows.filter(function (row) { return row.level !== 'block'; }), checks.found, studio.state().public_id, checkouts);
      },
      // What is still open: '' once both checks have answered.
      state: function () { return idleText === LOST || checks.wait === LOST ? LOST : idleText === 'No issues' ? checks.wait : idleText; },
      again: function () {
        var id = studio.state().public_id;
        if (!id) return;
        clearTimeout(timer);
        idleText = 'Checking…';
        check(id, ++revision);
      }, show: syncTopChip };
    (window.__studio = window.__studio || {}).checks = checks;

    function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
    function entryName(node) {
      var rules = own(catalogue.predicates, node.type) ? catalogue.predicates[node.type] : [];
      for (var i = 0; i < rules.length; i++) {
        var matches = rules[i].terms.every(function (term) {
          var value = term.path.split('.').reduce(function (parent, key) {
            return parent && typeof parent === 'object' && own(parent, key) ? parent[key] : undefined;
          }, node);
          if (term.absent || value === undefined) return !!term.absent && value === undefined;
          return own(term, 'equals') ? String(value) === term.equals : value !== null && value !== false;
        });
        if (matches) return rules[i].name;
      }
      var kind = node.props && node.props.kind;
      var variant = node.type + ':' + kind;
      if (typeof kind === 'string' && own(catalogue.names, variant)) return catalogue.names[variant];
      return own(catalogue.names, node.type) ? catalogue.names[node.type] : null;
    }
    function outlineName(node) {
      var name = node.props && node.props.dyn && node.props.dyn.name;
      return typeof name === 'string' ? name.trim() : '';
    }
    function dynOf(node) { return (node.props && node.props.dyn) || {}; }
    // The plain name of a row, as the approved prototype says it.
    function plainName(node, entry) {
      var props = node.props || {}, dyn = dynOf(node);
      if (!entry) return (inspector.olderPartNames || {})[node.type] || (types[node.type] || {}).label || catalogue.older;
      if (node.type === 'TextBlock' && entry === 'Text') {
        return props.role === 'helper' ? 'Small text' : props.role === 'category_label' ? 'Label' : 'Text';
      }
      if (props.kind === 'bars' && props.fill && props.fill.mode === 'time') return 'Progress bar';
      if (node.type === 'Spacer' && props.variant === 'line') return 'Line';
      var name = own(catalogue.plain, entry) ? catalogue.plain[entry] : entry;
      if (name === 'Group' || name === 'Card' || name === 'Columns' || name === 'Grid') {
        if (dyn.over_picture) return 'Text over picture';
        if (dyn.limit && dyn.limit.ranked) return 'Ranked list';
      }
      return name;
    }
    // The panel's title says the same name as the row.
    window.__studio.partTitle = function (node) {
      node = asTyped(node);
      var name = plainName(node, entryName(node)), words = wordsText(rowWords(node, name)).replace(valueToken, 'Value');
      return (words ? name + ' · ' + words : name) + alikeNumber(node);
    };
    // Two parts with the same name and words (two visuals without text) are told apart by a number, from the second on.
    var alikeSeen = Object.create(null), numbersById = Object.create(null), keysById = Object.create(null);
    function alikeKey(name, words) { return name + '\n' + wordsText(words).replace(valueToken, 'Value'); }
    function countAlike(node, name, words) {
      var key = alikeKey(name, words);
      if (node.question_id) keysById[node.question_id] = key;
      alikeSeen[key] = (alikeSeen[key] || 0) + 1;
      if (node.question_id) numbersById[node.question_id] = alikeSeen[key];
      return alikeSeen[key];
    }
    function alikeSuffix(number) { return number > 1 ? ' · no. ' + number : ''; }
    function alikeNumber(node) {
      return alikeSuffix(own(numbersById, node.question_id) ? numbersById[node.question_id] : 1);
    }
    // A value that waits in the panel for Save stands in its part's row too, as on the canvas. The list is drawn anew
    // only when that part's words change. draftInPlace can mark the page as changed (a half-filled edit): that starts no second reading.
    var typed = null, readingTyped = false;
    function asTyped(node) {
      if (typed && (studio.selected() || {}).question_id !== typed.question_id) typed = null; // no longer in the panel
      return typed && node && typed.question_id === node.question_id ? typed : node;
    }
    function readTyped() {
      if (root.querySelector('[data-outline-name-editor]')) return;
      var now = null;
      readingTyped = true;
      try { inspector.draftInPlace(function () { now = studio.selected(); }); }
      catch (error) {
        if (!error || error.name !== 'InspectorSaveError') throw error;
        return; // half filled: the row stays
      } finally { readingTyped = false; }
      typed = now;
      if (!now || !own(keysById, now.question_id)) return;
      var name = plainName(now, entryName(now));
      if (keysById[now.question_id] !== alikeKey(name, rowWords(now, name))) refreshParts(studio.state());
    }
    if (inspector.on && inspector.draftInPlace) inspector.on('changes', function () { if (!readingTyped) Promise.resolve().then(readTyped); });
    window.__studio.partName = function (node, canvas) {
      if (canvas && node.type === 'ContinueButton') return buttonCaption(node) || 'Continue';
      return plainName(node, entryName(node));
    };
    function boundText(bind) {
      if (studio.titleText) return studio.titleText(bind === 'section_subheadline' ? 'subheadline_text' : 'headline_text');
      var input = document.getElementById(bind === 'section_subheadline' ? 'lg-section-subheadline' : 'lg-section-headline');
      return input ? input.value : studio.state()[bind === 'section_subheadline' ? 'subheadline_text' : 'headline_text'];
    }
    function ownText(node) {
      var props = node.props || {};
      var text = node.bind ? boundText(node.bind) : typeof props.label === 'string' && props.label.trim() ? props.label : props.text;
      return typeof text === 'string' && text.trim() ? [{ text: text, node: node }] : [];
    }
    // A container's words: its first short text ("Ada B." and not the whole review), else its first text.
    function innerText(node, questions) {
      var found = [];
      (function walk(list) {
        (Array.isArray(list) ? list : []).forEach(function (child) {
          if (!child) return;
          if (questions || child.props && child.props.text) found = found.concat(ownText(child));
          walk(child.children);
        });
      }(node.children));
      return found.filter(function (part) { return part.text.length <= 40; }).slice(0, 1).concat(found).slice(0, 1);
    }
    // The grey words after the name: the operator's own name, a short fact, or the first words. Each piece keeps
    // its node: a value's name is found through it.
    var buttonActs = ${jsonForScriptTag(tapLabels)};
    function buttonCaption(node) {
      var action = dynOf(node).button_action, act = action && action.do;
      return act && act !== 'continue' && own(buttonActs, act) ? buttonActs[act] : '';
    }
    function rowWords(node, name) {
      var props = node.props || {}, dyn = dynOf(node), kids = Array.isArray(node.children) ? node.children.length : 0;
      function fact(text) { return [{ text: String(text), node: node }]; }
      if (outlineName(node)) return fact(outlineName(node));
      // A button is told apart by what it says and, unless that is the next screen, by what it does.
      if (node.type === 'ContinueButton') {
        var says = (ownText(node)[0] || {}).text || 'Continue', caption = buttonCaption(node);
        return fact(caption ? says + ' · ' + caption : says);
      }
      if (name === 'Stars') return props.stars ? fact(props.stars) : [];
      if (name === 'Slides' && dyn.show_as && dyn.show_as.autoplay_s) return fact(kids + ' · every ' + dyn.show_as.autoplay_s + ' s');
      if (name === 'Sticky bar') return fact((dyn.stick && dyn.stick.to) || '');
      if (name === 'Checkout') return fact(props.show && props.show.plans === false ? 'payment' : 'plans');
      if (props.fill && props.fill.mode === 'time' && props.fill.seconds) return fact((name === 'Progress bar' ? '' : 'draw ') + props.fill.seconds + ' s');
      if (name === 'Columns') {
        return (node.children || []).reduce(function (all, child) {
          var words = child ? ownText(child) : [];
          return all.concat(words.length || !child ? words : innerText(child, true));
        }, []).slice(0, 3);
      }
      var words = ownText(node);
      if (!words.length && kids) words = innerText(node, name !== 'Slides');
      if (name === 'Grid' && words.length) words = [{ text: words[0].text + ' · ' + kids, node: words[0].node }];
      return words;
    }
    function wordsText(words) { return words.map(function (part) { return part.text; }).join(' / '); }
    // F5: a group with one part inside whose only job is Show when or an animation has no row of its own.
    function foldsInto(node) {
      if (node.type !== 'Stack' || !Array.isArray(node.children) || node.children.length !== 1 || !node.children[0] || !node.children[0].question_id ||
          !node.question_id || node.design_overrides || (node.conditional && node.children[0].conditional)) return false;
      var props = node.props || {}, dyn = dynOf(node);
      return Object.keys(props).every(function (key) { return key === 'dyn'; }) &&
        Object.keys(dyn).every(function (key) { return key === 'motion'; }) && !!(node.conditional || dyn.motion);
    }
    // FULL-W2 (ruling C-30): a part's words show each value from answers as a chip with the value's name, never as
    // code ({{v:s1}}). The names are the funnel's (the "+ Value" picker's list), then the section's own funnels
    // (ruling C-9); "Value" stands in until they load or when a name cannot be found.
    var valueToken = /\{\{v:([a-z0-9_]{1,32})\}\}/g;
    // The names are read once per funnel + section, and only when a drawn row holds a value; a later read happens
    // only for a value whose name the last read did not have (a value added since).
    ${VALUE_NAME_SCRIPT}
    var valueNames = null, valueNamesFor = null, valueNamesAsked = null, valueNamesLoading = false, valueRows = [];
    function valueName(span) {
      var ref = span && typeof span === 'object' && typeof span.var === 'string' ? span.var : '';
      return ref && valueNames && own(valueNames, ref) ? valueNames[ref] : 'Value';
    }
    function paintWords(label, words) {
      var box = label.querySelector('[data-outline-words]');
      box.textContent = '';
      words.forEach(function (part, index) {
        var spans = spansOf(part.node), text = part.text, end = 0;
        if (index) box.appendChild(document.createTextNode(' / '));
        text.replace(valueToken, function (token, id, start) {
          if (start > end) box.appendChild(document.createTextNode(text.slice(end, start)));
          var chip = document.createElement('span');
          chip.setAttribute('data-outline-value', id);
          chip.textContent = '{' + valueName(own(spans, id) ? spans[id] : null) + '}';
          box.appendChild(chip);
          end = start + token.length;
          return token;
        });
        if (end < text.length) box.appendChild(document.createTextNode(text.slice(end)));
      });
      label.setAttribute('title', box.textContent || label.textContent);
    }
    function spansOf(node) {
      if (node === typed && node.type === 'TextBlock') {
        var field = document.querySelector('[data-insp-entry="part-text"] [data-dyn-spans]');
        if (field && field.value === node.props.text) {
          try { return JSON.parse(field.getAttribute('data-dyn-spans')) || {}; } catch (_) {}
        }
      }
      var section = node.bind && studio.state();
      var vars = section ? section.dyn && section.dyn.vars_section : dynOf(node).vars;
      return vars && vars.spans && typeof vars.spans === 'object' ? vars.spans : {};
    }
    function valueRefs() {
      var refs = [];
      valueRows.reduce(function (all, row) { return all.concat(row.words); }, []).forEach(function (row) {
        var spans = spansOf(row.node);
        row.text.replace(valueToken, function (token, id) {
          var span = own(spans, id) ? spans[id] : null;
          var ref = span && typeof span === 'object' && typeof span.var === 'string' ? span.var : '';
          if (ref && refs.indexOf(ref) === -1) refs.push(ref);
          return token;
        });
      });
      return refs;
    }
    function loadValueNames(sectionId) {
      var refs = valueRefs();
      if (!refs.length) return;
      var key = (quoteId || '') + '|' + (sectionId || '');
      if (valueNamesFor !== key) {
        valueNamesFor = key;
        valueNames = null;
        valueNamesAsked = Object.create(null);
        valueNamesLoading = false;
      }
      if (valueNamesLoading) return;
      var missing = refs.filter(function (ref) { return !(valueNames && own(valueNames, ref)) && !valueNamesAsked[ref]; });
      if (!missing.length) return;
      refs.forEach(function (ref) { valueNamesAsked[ref] = true; });
      valueNamesLoading = true;
      var urls = [];
      if (quoteId) urls.push('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quoteId));
      if (sectionId) urls.push('/api/admin/leadgen/dyn/variables?section_id=' + encodeURIComponent(sectionId));
      Promise.all(urls.map(function (url) {
        return fetch(url, { credentials: 'same-origin' }).then(function (response) {
          return response.ok ? response.json() : null;
        }).catch(function () { return null; });
      })).then(function (lists) {
        if (valueNamesFor !== key) return;
        valueNamesLoading = false;
        var names = Object.create(null);
        lists.forEach(function (data) {
          (data && Array.isArray(data.groups) ? data.groups : []).forEach(function (group) {
            (Array.isArray(group.items) ? group.items : []).forEach(function (item) {
              if (item && typeof item.id === 'string' && typeof item.label === 'string' && !own(names, item.id)) names[item.id] = nameOf(item);
            });
          });
        });
        valueNames = names;
        valueRows.forEach(function (row) { paintWords(row.label, row.words); });
        paintPartTitle();
        // A value added while this read was in flight is read next.
        loadValueNames(sectionId);
      });
    }
    function rowLabel(text, interactive) {
      var el = document.createElement(interactive ? 'button' : 'span');
      if (interactive) el.type = 'button';
      el.className = 'studio-chip-fit';
      el.textContent = text;
      el.setAttribute('title', text);
      return el;
    }
    // The part's icon is also its drag handle; a mouse can drag the whole row.
    var icons = { Title: 'T', Subtitle: 'T', 'Progress bar': '▭', Slides: '⧉', Card: '▢', Stars: '★', Text: '¶', 'Small text': '·', 'Fine print': '§',
      Label: 'ᴀ', 'Sticky bar': '⇡', Columns: '▥', Button: '→', 'Line chart': '⟋', 'Bar chart': '▥', Checkout: '$', 'Fold-out list': '≡', Grid: '▦', Group: '▭', Picture: '▧' };
    function typeMark(kind, node, label, name) {
      if (kind === 'screen') return '▤';
      if (kind === 'section') return '▣';
      if (kind === 'view') return label.getAttribute('data-outline-view') === 'part-answers-table' ? '▦' : '◌';
      if (node.props && node.props.role === 'heading') return 'T';
      if (own(icons, name)) return icons[name];
      return Array.isArray(node.choices) || /Answer|Choice|Dropdown/.test(node.type) ? '▦' : node.children ? '▭' : '◇';
    }
    // One line of Layers: arrow, icon, the row itself, then the answer count and the badge.
    function drawLine(item, label, kind, movable, node, name) {
      var line = document.createElement('div');
      line.className = 'studio-outline-line';
      function mark(attribute, text) {
        var el = document.createElement('span');
        el.setAttribute(attribute, '');
        el.textContent = text;
        line.appendChild(el);
        return el;
      }
      mark('data-outline-toggle', '').setAttribute('aria-hidden', 'true');
      var grip = mark('data-outline-handle', typeMark(kind, node, label, name));
      grip.setAttribute('aria-hidden', 'true');
      grip.setAttribute('draggable', movable ? 'true' : 'false');
      if (movable) grip.setAttribute('title', 'Drag to move' + (kind === 'part' ? ' or press Alt + ↑ / ↓' : ''));
      label.setAttribute('data-outline-row', kind);
      if (label.tagName === 'SPAN') label.setAttribute('tabindex', '0');
      line.appendChild(label);
      if (node && Array.isArray(node.choices)) mark('data-outline-count', '· ' + node.choices.length);
      item.appendChild(line);
      return { line: line, mark: mark };
    }
    function childList(item) {
      return Array.prototype.filter.call(item.children, function (child) { return child.tagName === 'UL'; })[0];
    }
    function rowId(item) {
      var line = item.children[0];
      return line.getAttribute('data-outline-qid') || item.getAttribute('data-outline-path') || 'section';
    }
    function openRow(item, open) {
      var list = childList(item);
      if (!list) return;
      openRows[rowId(item)] = open;
      list.hidden = !open;
      item.querySelector('[data-outline-toggle]').textContent = open ? '▾' : '▸';
      item.querySelector('[data-outline-row]').setAttribute('aria-expanded', String(open));
    }
    // What stands open at first: groups, cards and slides, with the first slide only. The rest opens with its arrow.
    function startsOpen(node, name, index, inSlides) {
      if (node.conditional || name === 'Sticky bar' || name === 'Fold-out list' || name === 'Columns' || name === 'Grid') return false;
      return !inSlides || !index;
    }
    function offerPopup(content) {
      var found = false;
      (function walk(nodes) {
        (Array.isArray(nodes) ? nodes : []).forEach(function (node) {
          if (found || !node || typeof node !== 'object') return;
          var act = node.props && node.props.dyn && node.props.dyn.button_action;
          if (node.type === 'ContinueButton' && act && act.do === 'price_list') found = true;
          else walk(node.children);
        });
      }(content && content.components));
      return found;
    }
    // The Answer toast styles a message after an answer: Then shows a message and at least one message is set.
    function hasAnswerMessage(node) {
      var after = node.props && node.props.dyn && node.props.dyn.after_answer;
      if (!after || typeof after !== 'object' || (after.then !== 'message_move' && after.then !== 'message_stay')) return false;
      var messages = after.messages;
      return !!messages && typeof messages === 'object' && !Array.isArray(messages) && Object.keys(messages).length > 0;
    }
    function viewRow(text, entryId, questionId) {
      var item = document.createElement('li');
      var button = rowLabel(text, true);
      button.classList.add('studio-outline-name');
      button.setAttribute('data-outline-view', entryId);
      if (questionId) button.setAttribute('data-outline-for', questionId);
      button.innerHTML = '<b></b>';
      button.querySelector('b').textContent = text;
      drawLine(item, button, 'view', false);
      return item;
    }
    function drawParts(nodes, list, base, inSlides) {
      if (!Array.isArray(nodes)) return;
      nodes.forEach(function (outer, index) {
        if (!outer) return;
        var path = base + '[' + index + ']';
        var item = document.createElement('li');
        item.setAttribute('data-outline-path', path);
        var folded = foldsInto(outer), node = folded ? outer.children[0] : outer, inner = folded ? path + '.children[0]' : path;
        if (folded) item.setAttribute('data-outline-inner', inner);
        var now = asTyped(node), entry = entryName(now), name = plainName(now, entry), words = rowWords(now, name);
        var label = rowLabel(name, true);
        label.classList.add('studio-outline-name');
        label.textContent = '';
        var title = document.createElement('b');
        title.textContent = name;
        label.appendChild(title);
        if (wordsText(words)) {
          label.appendChild(document.createTextNode(' '));
          var box = document.createElement('span');
          box.setAttribute('data-outline-words', '');
          label.appendChild(box);
          paintWords(label, words);
          if (words.some(function (part) { return part.text.search(valueToken) !== -1; })) valueRows.push({ label: label, words: words });
        }
        var number = countAlike(node, name, words);
        if (number > 1) {
          var mark = document.createElement('span');
          mark.setAttribute('data-outline-number', '');
          mark.textContent = alikeSuffix(number);
          label.appendChild(mark);
        }
        label.setAttribute('aria-keyshortcuts', entry && node.question_id ? 'Enter Alt+ArrowUp Alt+ArrowDown' : 'Enter');
        var drawn = drawLine(item, label, 'part', entry && node.question_id, node, name), row = drawn.line;
        var badge = outer.conditional || node.conditional ? 'when' : dynOf(node).count_up ? 'count up' : '';
        if (badge) drawn.mark('data-outline-badge', badge);
        if (!entry) {
          row.setAttribute('data-outline-kept', '');
          label.setAttribute('aria-label', label.textContent + ' (kept, read-only settings)');
        }
        [path].concat(folded ? inner : []).forEach(function (at) { (rowsByPath[at] || (rowsByPath[at] = [])).push(row); });
        if (node.question_id) {
          row.setAttribute('data-outline-qid', node.question_id);
          (rowsById[node.question_id] || (rowsById[node.question_id] = [])).push(row);
          namesById[node.question_id] = outlineName(node);
        }
        if (folded) {
          (rowsById[outer.question_id] || (rowsById[outer.question_id] = [])).push(row);
          ownerIds[node.question_id] = outer.question_id;
        }
        list.appendChild(item);
        var hasToast = catalogue.toastTypes.indexOf(node.type) !== -1 && hasAnswerMessage(node);
        var hasAnswers = !!entry && !!node.question_id && catalogue.answersTableParts.indexOf(entry) !== -1;
        if (hasToast || hasAnswers || (Array.isArray(node.children) && node.children.length)) {
          var children = document.createElement('ul');
          if (hasAnswers) children.appendChild(viewRow('Answers table', 'part-answers-table', node.question_id));
          if (hasToast) children.appendChild(viewRow('Answer toast', 'part-answer-toast', node.question_id));
          drawParts(node.children, children, inner + '.children', name === 'Slides');
          item.appendChild(children);
          var id = rowId(item);
          openRow(item, own(openRows, id) ? openRows[id] : startsOpen(node, name, index, inSlides));
        }
      });
    }
    // Rows drawn anew under a pressed mouse or finger lose the click. While a row is held a redraw waits; it runs once,
    // with the newest state, when the press is over.
    var held = null, waiting = null, ending = 0;
    function letGo() {
      if (ending && typeof clearTimeout === 'function') clearTimeout(ending);
      ending = 0;
      held = null;
      // An open name box stays; its close() draws what waits.
      if (!waiting || root.querySelector('[data-outline-name-editor]')) return;
      refreshParts(studio.state(), waiting.movedScreen);
      renderIssues();
    }
    function letGoSoon(ms) {
      if (ending && typeof clearTimeout === 'function') clearTimeout(ending);
      if (typeof setTimeout === 'function') ending = setTimeout(letGo, ms);
      else letGo();
    }
    parts.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary) return;
      if (event.button !== 0 || !outlineRow(event.target) || event.target.closest('.studio-outline-tools, [data-outline-name-editor]')) return;
      if (ending && typeof clearTimeout === 'function') clearTimeout(ending);
      ending = 0;
      held = { pointer: event.pointerId };
      window.addEventListener('blur', letGo, { once: true });
    }, true);
    // The mouse's click comes with its pointerup, a finger's a moment later.
    document.addEventListener('pointerup', function (event) {
      if (!held || held.pointer !== event.pointerId) return;
      var dropped = !!drag;
      if (dropped) held = null; // the drop draws at once
      letGoSoon(dropped || event.pointerType === 'mouse' ? 0 : 400);
    }, true);
    // What the click itself changes is drawn at once, as ever; what still waits comes after it (and after a double click).
    parts.addEventListener('click', function () {
      held = null;
      if (waiting) letGoSoon(0);
    }, true);
    document.addEventListener('pointercancel', function (event) { if (held && held.pointer === event.pointerId) letGo(); });
    document.addEventListener('pointermove', function (event) { if (held && held.pointer === event.pointerId && !ending && !event.buttons) letGo(); });
    parts.addEventListener('pointerleave', function (event) { if (held && !drag && event.pointerType === 'mouse') letGo(); });
    // A key can move or delete parts: it works on today's rows.
    document.addEventListener('keydown', function (event) {
      if (held && ['Shift', 'Control', 'Alt', 'Meta'].indexOf(event.key) < 0) letGo();
    }, true);
    function refreshParts(state, movedScreen) {
      if (readingTyped) return; // reading a half-filled value reports a change, but the page is the same
      if (held) { waiting = { movedScreen: movedScreen || (waiting && waiting.movedScreen) }; return; }
      waiting = null;
      var focus = rememberFocus(movedScreen);
      clearDrag();
      rowsById = Object.create(null);
      rowsByPath = Object.create(null);
      namesById = Object.create(null);
      ownerIds = Object.create(null);
      alikeSeen = Object.create(null);
      numbersById = Object.create(null);
      keysById = Object.create(null);
      valueRows = [];
      parts.textContent = '';
      var foundCurrent = false;
      var currentName = (sectionName && sectionName.value) || state.section_name;
      function section(list, id, name, current) {
        var item = document.createElement('li');
        item.setAttribute('data-outline-section', id || '');
        list.appendChild(item);
        if (current) {
          foundCurrent = true;
          var heading = rowLabel(currentName || name || 'New section', true);
          heading.classList.add('studio-outline-name');
          heading.innerHTML = '<b>Section</b> <span data-outline-words></span>';
          heading.querySelector('[data-outline-words]').textContent = currentName || name || 'New section';
          heading.setAttribute('data-outline-current-section', '');
          heading.setAttribute('aria-current', 'page');
          drawLine(item, heading, 'section', false);
          var children = document.createElement('ul');
          item.appendChild(children);
          if (state.display_mode === 'popup') children.appendChild(viewRow('Pop-up', 'part-popup'));
          // C-17b: a pop-up whose claim button applies a price list is also an Exit offer (its rule row, opened from
          // the funnel in view or, on the Sections list, from a funnel that uses this pop-up).
          if (state.display_mode === 'popup' && offerPopup(state.content)) children.appendChild(viewRow('Exit offer', 'part-exit-offer'));
          // FIX-Z3 (review M6): a section whose parts make the registration form (P14 registrationParts: password, its
          // confirmation, email, name, terms, Continue) shows its Create account part as a row of its own.
          if (accountForm(state.content.components)) children.appendChild(viewRow('Create account', 'part-create-account'));
          drawParts(state.content.components, children, 'components');
          if (children.children.length) openRow(item, openRows.section !== false);
        } else {
          var link = document.createElement('a');
          link.textContent = name || 'Section';
          link.setAttribute('title', link.textContent);
          link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(id) + '/edit?quote_id=' + encodeURIComponent(quoteId));
          drawLine(item, link, 'section', false);
        }
      }
      // quoteStructureHandler (quotes-handlers.ts:6733-6743) supplies the
      // primary variant's composed pages. Each slot includes every candidate.
      function screen(page, funnel, index) {
        var item = document.createElement('li');
        var sections = document.createElement('ul');
        item.setAttribute('data-outline-screen', page.page_id);
        var name = page.name || (funnel ? 'Screen ' + (index + 1) : 'Shared first page');
        var heading = rowLabel(name, true);
        drawLine(item, heading, 'screen', funnel && funnel.active_variant_public_id);
        if (funnel) item.setAttribute('data-outline-funnel', funnel.public_id);
        var context = funnel ? (structure.funnels.length > 1 && funnel.funnel_name) : (page.name && 'Shared first page');
        if (context && context !== name) {
          var caption = document.createElement('small');
          caption.textContent = context;
          item.appendChild(caption);
        }
        var controls = document.createElement('div');
        controls.setAttribute('data-outline-screen-controls', '');
        item.appendChild(controls);
        item.appendChild(sections);
        parts.appendChild(item);
        page.slots.forEach(function (slot) {
          slot.candidates.forEach(function (candidate) {
            section(sections, candidate.section_id, candidate.section_name, candidate.section_id === state.public_id);
          });
        });
      }
      if (structure && showScreens) {
        if (structure.shared_page) screen(structure.shared_page, null, 0);
        structure.funnels.forEach(function (funnel) {
          funnel.active_variant_pages.forEach(function (page, index) { screen(page, funnel, index); });
        });
      }
      // A library section can be open in a quote before it has a placement.
      if (!foundCurrent) section(parts, state.public_id, state.public_id ? 'Current section' : 'New section', true);
      // A row is as wide as the rail at any depth; its words are not.
      Array.prototype.forEach.call(parts.querySelectorAll('li'), function (item) {
        for (var depth = 0, up = item.parentNode; up !== parts; up = up.parentNode) if (up.tagName === 'UL') depth++;
        item.setAttribute('style', '--row-depth:' + depth);
      });
      loadValueNames(state && state.public_id);
      syncSelection();
      restoreFocus(focus);
    }
    parts.addEventListener('click', function (event) {
      if (dragged || event.target.closest('.studio-outline-tools, [data-outline-name-editor]')) return;
      var label = outlineRow(event.target);
      if (event.target.closest('[data-outline-toggle]') && childList(label.closest('li'))) {
        openRow(label.closest('li'), childList(label.closest('li')).hidden);
        return;
      }
      if (label && label.getAttribute('data-outline-row') === 'part' && (event.shiftKey || event.metaKey || event.ctrlKey) && pickMore(label)) return;
      selectScreenContext(label);
      var view = event.target.closest('[data-outline-view]');
      if (view) {
        var entryId = view.getAttribute('data-outline-view');
        if (entryId === 'part-answer-toast' || entryId === 'part-answers-table') {
          // Back restores the panel that was open when openView was called.
          studio.select(view.getAttribute('data-outline-for'));
          var question = studio.selected();
          if (question) inspector.openView(entryId, question, {});
        } else if (entryId === 'part-popup') {
          // The Studio island registers sectionProvider for the section owner.
          var record = sectionProvider.read();
          if (record && record.display_mode === 'popup') inspector.openView(entryId, record, { owner: 'section' });
        } else if (entryId === 'part-exit-offer' && typeof inspector.openPopupRule === 'function') {
          inspector.openPopupRule(null);
        } else if (entryId === 'part-create-account') {
          // The same record the part's own panel opens with (r6-p14 client/studio.ts): the form's Continue button.
          var form = accountForm(studio.state().content.components);
          if (form) { studio.select(null); inspector.openView(entryId, form.submit || form.password, {}); }
        }
        return;
      }
      if (label && label.getAttribute('data-outline-row') === 'part') selectPartRow(label);
      else if (label && label.closest('[data-outline-current-section]')) openSectionSettings();
      else if (label && label.getAttribute('data-outline-row') === 'screen') studio.select(null);
    });
    // Section-level settings (order and timing, colours, show when) live on the section (owner 12-08).
    // The Studio island registers sectionProvider for the section owner, as for the pop-up view.
    function openSectionSettings() {
      studio.select(null);
      var record = typeof sectionProvider !== 'undefined' && sectionProvider.read();
      if (record && inspector && typeof inspector.openView === 'function') inspector.openView('section-settings', record, { owner: 'section' });
    }

    function renamePart(label) {
      if (label.hidden) return;
      var item = label.closest('[data-outline-path]'), path = item.getAttribute('data-outline-inner') || item.getAttribute('data-outline-path');
      var ref = partForField(studio.state().content, 'content.' + path);
      if (!ref || ref.path !== path) return;
      var node = ref.node;
      function isBag(value) { return value && typeof value === 'object' && !Array.isArray(value); }
      if ((node.props !== undefined && !isBag(node.props)) ||
          (node.props && own(node.props, 'dyn') && !isBag(node.props.dyn))) {
        orderError.textContent = 'This part’s stored settings must be repaired before it can be renamed.';
        orderError.hidden = false;
        return;
      }
      selectPartRow(label);
      var editor = document.createElement('label');
      editor.setAttribute('data-outline-name-editor', '');
      editor.textContent = 'Name in the outline';
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'form-input';
      input.setAttribute('placeholder', 'Type a name');
      input.setAttribute('maxlength', '${OUTLINE_NAME_MAX_LENGTH}');
      // Only the words are the operator's. The plain name is never stored.
      var original = wordsOf(label);
      var previousName = outlineName(node);
      input.value = original;
      editor.appendChild(input);
      label.parentNode.appendChild(editor);
      label.hidden = true;
      function close(focus) {
        if (!editor.parentNode) return;
        input.removeEventListener('blur', cancel);
        editor.parentNode.removeChild(editor);
        label.hidden = false;
        if (focus) label.focus();
        if (waiting && !held) letGo();
      }
      function cancel() { close(false); }
      input.addEventListener('blur', cancel);
      input.addEventListener('keydown', function (event) {
        if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
        event.preventDefault();
        event.stopPropagation();
        var name = input.value.trim();
        close(true);
        if (event.key === 'Escape' || name === previousName || (!previousName && name === original.trim()) ||
            name.length > ${OUTLINE_NAME_MAX_LENGTH}) return;
        if (name) {
          if (!node.props) node.props = {};
          if (!node.props.dyn) node.props.dyn = {};
          node.props.dyn.name = name;
        } else {
          delete node.props.dyn.name;
          if (!Object.keys(node.props.dyn).length) delete node.props.dyn;
          if (!Object.keys(node.props).length) delete node.props;
        }
        studio.afterModelChange();
        if (rowsByPath[path]) selectPartRow(rowsByPath[path][0].querySelector('[data-outline-row="part"]'));
      });
      input.focus();
      if (input.select) input.select();
    }
    parts.addEventListener('dblclick', function (event) {
      if (editingField(event.target)) return;
      var row = outlineRow(event.target);
      if (row && row.getAttribute('data-outline-row') === 'part') {
        event.preventDefault();
        renamePart(row);
      }
    });

    var maxDepth = studioMeta.max_depth || 4;
    // References belong to one action/paint. historyUndo/Redo replaces the
    // content object, so always start with the current Studio model.
    function arrangement(qid, targetPath, innerPath) {
      if (!qid) return null;
      var picked, target, inner, groups = [];
      function visit(list, parent, base) {
        var height = 0;
        list.forEach(function (node, index) {
          if (!node) return;
          var type = types[node.type] || {};
          var path = base + '[' + index + ']';
          var ref = { node: node, type: type, list: list, index: index, parent: parent, depth: parent ? parent.depth + 1 : 1, height: 0, path: path };
          if (!picked && node.question_id === qid) picked = ref;
          if (path === targetPath) target = ref;
          if (path === innerPath) inner = ref;
          if (type.container || type.question_group) {
            groups.push(ref);
            ref.height = 1 + visit(node.children || [], ref, path + '.children');
            height = Math.max(height, ref.height);
          }
        });
        return height;
      }
      visit(studio.state().content.components, null, 'components');
      if (!picked || !entryName(picked.node)) return null;
      // subtreeMaxContainerDepth / moveIntoTargets (ui-section-studio.ts:6697,7198):
      // question groups hold only questions; no move into self, a child or the current parent.
      function fitsAt(depth) { return !picked.height || depth + picked.height - 1 <= maxDepth; }
      function accepts(group) {
        return (!group || !group.type.question_group || picked.type.question) && fitsAt(group ? group.depth + 1 : 1);
      }
      function canLandIn(group) {
        if ((group && !entryName(group.node)) || !accepts(group)) return false;
        for (var up = group; up; up = up.parent) if (up === picked) return false;
        return true;
      }
      var targets = targetPath ? [] : groups.filter(function (group) { return group !== picked.parent && canLandIn(group); });
      return { ref: picked, target: target, inner: inner || target, canLandIn: canLandIn, targets: targets, wrap: picked.depth <= maxDepth && fitsAt(picked.depth + 1),
        ungroup: picked.type.container && picked.node.children && picked.node.children.length,
        moveOut: picked.parent && accepts(picked.parent.parent) };
    }
    function actionButton(action) { return tools.querySelector('[data-outline-act="' + action + '"]'); }
    // Undo and Redo stand in the bar's ⋯ and follow the page's own history. While a funnel screen is selected they
    // also run its screen moves, so they are lent to it when only a screen move can be undone.
    var lent = {};
    function historyButton(action) {
      return document.querySelector('[data-studio-topbar] [data-studio-act="' + action + '"]') || document.querySelector('[data-studio-act="' + action + '"]');
    }
    function syncHistory() {
      ['undo', 'redo'].forEach(function (action) {
        var button = historyButton(action), can = canOrderHistory(screenContext, action);
        if (!button) return;
        if (can && button.disabled) { button.disabled = false; lent[action] = true; }
        else if (!can && lent[action]) { button.disabled = true; lent[action] = false; }
      });
    }
    document.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-studio-topbar] [data-studio-act="undo"], [data-studio-topbar] [data-studio-act="redo"]');
      if (!button || !runOrderHistory(screenContext, button.getAttribute('data-studio-act'))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    // A Save may clear history after other pending owner saves finish.
    if (typeof MutationObserver !== 'undefined') {
      var historyObserver = new MutationObserver(syncHistory);
      ['undo', 'redo'].forEach(function (action) {
        var original = historyButton(action);
        if (original) historyObserver.observe(original, { attributes: true, attributeFilter: ['disabled'] });
      });
    }
    function syncBreadcrumb() {
      if (!breadcrumb) return;
      Array.prototype.forEach.call(breadcrumb.querySelectorAll('button[data-crumb]'), function (button) {
        var name = namesById[button.getAttribute('data-crumb')];
        if (name) {
          if (!button.hasAttribute('data-outline-original')) button.setAttribute('data-outline-original', button.textContent);
          button.textContent = name;
        } else if (button.hasAttribute('data-outline-original')) {
          button.textContent = button.getAttribute('data-outline-original');
          button.removeAttribute('data-outline-original');
        }
      });
    }
    // Choice scope also rebuilds the Studio's crumb buttons without selecting another part.
    if (breadcrumb && typeof MutationObserver !== 'undefined') new MutationObserver(syncBreadcrumb).observe(breadcrumb, { childList: true });
    // The inspector's title is the row's: its icon, plain name and first words.
    function paintPartTitle() {
      var node = asTyped(studio.selected && studio.selected());
      var head = node && document.querySelector('[data-insp-root] [data-insp-entry^="part-"]:not([hidden])>.builder-group');
      // The answers table and the toast are views of the selected question with a name of their own.
      if (!head || root.querySelector('[data-outline-view="' + head.parentNode.getAttribute('data-insp-entry') + '"]')) return;
      var name = plainName(node, entryName(node)), words = rowWords(node, name);
      var icon = document.createElement('span'), title = document.createElement('b');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = typeMark('part', node, null, name);
      title.textContent = name;
      if (wordsText(words)) {
        title.appendChild(document.createTextNode(' · '));
        title.appendChild(document.createElement('span')).setAttribute('data-outline-words', '');
        paintWords(title, words);
      }
      title.appendChild(document.createTextNode(alikeNumber(node)));
      title.setAttribute('title', title.textContent);
      head.textContent = '';
      head.appendChild(icon);
      head.appendChild(title);
    }
    function syncSelection(detail) {
      syncBreadcrumb();
      paintPartTitle();
      var selected = studio.selected && studio.selected();
      var qid = detail ? detail.qid : (selected && selected.question_id);
      if (detail) {
        chosen = [];
        menuRow = null;
        if (qid) selectScreenContext(null);
        else if (!selectedPageId && !looseRow) sectionSelected = true;
      }
      // The page may open with a part selected: then that part is the selection, not the section.
      if (qid) sectionSelected = false;
      var many = manyRefs();
      Object.keys(rowsById).forEach(function (id) {
        rowsById[id].forEach(function (row) {
          row.removeAttribute('data-outline-selected');
          row.querySelector('.studio-outline-name').setAttribute('aria-pressed', 'false');
        });
      });
      (many ? chosen : qid ? [qid] : []).forEach(function (id) {
        (rowsById[id] || []).forEach(function (row) {
          row.setAttribute('data-outline-selected', '');
          row.querySelector('.studio-outline-name').setAttribute('aria-pressed', 'true');
          if (detail) for (var up = row.parentNode.parentNode.closest('li'); up; up = up.parentNode.closest('li')) openRow(up, true);
        });
      });
      var holder = rowsById[(many && menuRow) || qid];
      if (!holder) root.querySelector('.studio-outline').appendChild(tools);
      else if (tools.parentNode !== holder[0]) holder[0].appendChild(tools);
      tools.hidden = !holder;
      if (partMenu.open) partMenu.open = false;
      var refs = many || pickedRefs(), one = refs.length === 1 && refs[0], older = 'An older part is kept as it is.';
      function offer(button, reason) {
        button.disabled = !!reason;
        if (reason) button.setAttribute('title', reason);
        else button.removeAttribute('title');
      }
      var sameList = refs.every(function (s) { return s.ref.list === refs[0].ref.list; });
      var nested = refs.length && !refs.every(function (s) { return s.wrap; });
      offer(actionButton('duplicate'), !refs.length ? older : refs.some(function (s) { return s.ref.node.bind !== undefined; }) ? 'A section has one title and one subtitle.' : '');
      offer(actionButton('delete'), refs.length ? '' : older);
      offer(tools.querySelector('[data-outline-wrap="Stack"]'), !refs.length ? older : !sameList ? 'Choose parts that stand in the same group.' :
        nested ? 'Groups can stand ' + maxDepth + ' deep, not more.' : '');
      var shown = one && selected ? arrangement(selected.question_id) : null;
      offer(actionButton('ungroup'), !refs.length ? older : !one ? 'Choose one group.' : !shown || !shown.ref.type.container ? 'This is one part, not a group.' :
        shown.ungroup ? '' : 'This group is empty.');
      offer(actionButton('move-out'), !refs.length ? older : !one ? 'Choose one part.' : one.moveOut ? '' : 'This part is not in a group.');
      groupMenu.hidden = !refs.length || !sameList || nested;
      actionButton('select-all').hidden = cardsBeside(one).length < 2;
      var targets = one ? one.targets : [];
      moveInto.disabled = !targets.length;
      moveInto.textContent = '';
      var prompt = document.createElement('option');
      prompt.value = '';
      prompt.textContent = 'Move into';
      moveInto.appendChild(prompt);
      var counts = Object.create(null);
      targets.forEach(function (group) {
        var name = plainName(group.node, entryName(group.node));
        var words = wordsText(rowWords(group.node, name)).replace(valueToken, 'Value').slice(0, 60);
        name = words ? name + ' — ' + words : name;
        counts[name] = (counts[name] || 0) + 1;
        var option = document.createElement('option');
        option.value = group.node.question_id;
        option.textContent = counts[name] > 1 ? name + ' ' + counts[name] : name;
        moveInto.appendChild(option);
      });
      moveInto.value = '';
      syncScreenControls();
      syncHistory();
    }
    function ownerId(qid) { return own(ownerIds, qid) ? ownerIds[qid] : qid; }
    // What an action works on: the selected part with its folded wrapper, or every chosen part in page order.
    function pickedRefs() {
      var selected = studio.selected && studio.selected();
      var one = arrangement(selected && ownerId(selected.question_id));
      return one ? [one] : [];
    }
    function manyRefs() {
      if (chosen.length < 2) return null;
      var refs = chosen.map(function (qid) { return arrangement(ownerId(qid)); }).filter(Boolean);
      // A part inside another chosen part goes with it.
      return refs.filter(function (s) {
        for (var up = s.ref.parent; up; up = up.parent) if (refs.some(function (other) { return other.ref.node === up.node; })) return false;
        return true;
      });
    }
    function rowOrder(ids) {
      return Array.prototype.map.call(parts.querySelectorAll('[data-outline-qid]'), function (row) { return row.getAttribute('data-outline-qid'); })
        .filter(function (id, at, all) { return ids.indexOf(id) !== -1 && all.indexOf(id) === at; });
    }
    function choose(ids, row) {
      chosen = rowOrder(ids);
      menuRow = row;
      syncSelection();
    }
    // Shift-click adds a row to the selection or takes it out.
    function pickMore(label) {
      var id = label.parentNode.getAttribute('data-outline-qid'), selected = studio.selected();
      if (!id || !entryName(arrangementNode(id))) return false;
      var ids = chosen.length ? chosen.slice() : selected && rowsById[selected.question_id] ? [rowsById[selected.question_id][0].getAttribute('data-outline-qid')] : [];
      if (ids.indexOf(id) === -1) ids.push(id);
      else ids.splice(ids.indexOf(id), 1);
      if (ids.length < 2) { studio.select(ids[0] || id); return true; }
      choose(ids, ids.indexOf(id) === -1 ? ids[0] : id);
      return true;
    }
    function arrangementNode(id) {
      var path = rowsById[id][0].parentNode.getAttribute('data-outline-inner') || rowsById[id][0].parentNode.getAttribute('data-outline-path');
      return partForField(studio.state().content, 'content.' + path).node;
    }
    function cardsBeside(selection) {
      if (!selection || plainName(selection.ref.node, entryName(selection.ref.node)) !== 'Card') return [];
      return selection.ref.list.filter(function (node) { return node && node.question_id && plainName(node, entryName(node)) === 'Card'; })
        .map(function (node) { return node.question_id; });
    }
    // Grouping and moving across sibling lists drop layout.row and dissolve
    // a one-member remainder, as in clearNodeRow / leaveRow (ui-section-studio.ts:7399,7432).
    function clearRow(node) {
      // A lone row ID is valid. The outline preserves every stored field on a kept part.
      if (!node.layout || node.layout.row === undefined || !entryName(node)) return;
      delete node.layout.row;
      delete node.layout.mobile;
      if (!Object.keys(node.layout).length) delete node.layout;
    }
    function leaveSiblingRow(ref) {
      var row = ref.node.layout && ref.node.layout.row;
      if (typeof row !== 'string' || !row) return;
      clearRow(ref.node);
      var others = ref.list.filter(function (node) { return node && node.layout && node.layout.row === row; });
      if (others.length === 1) clearRow(others[0]);
    }
    function changed(qid) {
      studio.afterModelChange();
      selectShown(qid);
    }
    // A folded wrapper has no row: its part is what the operator sees selected.
    function selectShown(qid) {
      var row = rowsById[qid] && rowsById[qid][0];
      studio.select(row ? row.getAttribute('data-outline-qid') : qid);
    }

    function wordsOf(label) {
      var words = label.querySelector('[data-outline-words]');
      return words ? words.textContent : '';
    }
    function outlineRow(target) {
      var item = target && target.closest && target.closest('li');
      return item && item.closest('[data-outline-parts]') === parts ? item.querySelector('[data-outline-row]') : null;
    }
    function visibleRows() {
      return Array.prototype.filter.call(parts.querySelectorAll('[data-outline-row]'), function (row) { return !row.closest('[hidden]'); });
    }
    function funnelFor(row) {
      var screen = row && row.closest('[data-outline-screen]');
      var id = screen && screen.getAttribute('data-outline-funnel');
      return id && structure && structure.funnels.find(function (f) { return f.public_id === id; });
    }
    function selectScreenContext(row) {
      sectionSelected = !!(row && row.hasAttribute('data-outline-current-section'));
      looseRow = !!row && row.getAttribute('data-outline-row') === 'part' && !row.parentNode.getAttribute('data-outline-qid');
      var screen = row && row.getAttribute('data-outline-row') === 'screen' && row.closest('[data-outline-screen]');
      selectedPageId = screen ? screen.getAttribute('data-outline-screen') : null;
      screenContext = screen ? funnelFor(row) : null;
    }
    function selectedScreen() {
      return selectedPageId && parts.querySelector('[data-outline-screen="' + selectedPageId + '"]');
    }
    function selectedPageIndex() {
      return screenContext ? screenContext.active_variant_pages.findIndex(function (p) { return p.page_id === selectedPageId; }) : -1;
    }
    function syncScreenControls() {
      Array.prototype.forEach.call(parts.querySelectorAll('[data-outline-current-section]'), function (section) {
        if (sectionSelected) section.setAttribute('data-outline-selected', '');
        else section.removeAttribute('data-outline-selected');
        section.setAttribute('aria-pressed', String(sectionSelected));
      });
      var item = selectedScreen();
      var heading = item && item.querySelector('[data-outline-row="screen"]');
      var previous = parts.querySelector('[data-outline-row="screen"][data-outline-selected]');
      if (previous && previous !== heading) {
        previous.removeAttribute('data-outline-selected');
        previous.setAttribute('aria-pressed', 'false');
      }
      screenTools.hidden = !item;
      if (!item && inspectorName) { inspectorName.value = ''; inspectorName.disabled = true; }
      if (!item) return;
      heading.setAttribute('data-outline-selected', '');
      heading.setAttribute('aria-pressed', 'true');
      var holder = item.querySelector('[data-outline-screen-controls]');
      var index = selectedPageIndex();
      var pages = screenContext && screenContext.active_variant_pages;
      var page = index < 0 ? structure.shared_page : pages[index];
      if (screenTools.parentNode !== holder) {
        holder.appendChild(screenTools);
        screenName.value = page.name || '';
        screenName.placeholder = heading.textContent;
      }
      var locked = index < 0 || !screenContext.active_variant_public_id || !!screenWrite;
      screenName.disabled = locked;
      if (inspectorName) { inspectorName.disabled = locked; inspectorName.value = screenName.value; }
      Array.prototype.forEach.call(screenTools.querySelectorAll('[data-outline-screen-act]'), function (button) {
        var act = button.getAttribute('data-outline-screen-act');
        var lastPage = !locked && act === 'delete' && pages.length === 1;
        button.disabled = locked || lastPage || (act === 'up' && index === 0) || (act === 'down' && index === pages.length - 1);
        if (lastPage) button.setAttribute('title', 'A funnel version needs at least one screen.');
        else button.removeAttribute('title');
      });
    }
    // change/undo rebuilds the entire rail. Keep focus on the same occurrence
    // of the row (a section can appear twice), or its neighbour after deletion.
    function rowKey(row, newPageIds) {
      var item = row.closest('li'), screen = item.closest('[data-outline-screen]');
      var page = screen && screen.getAttribute('data-outline-screen');
      if (page && newPageIds && own(newPageIds, page)) page = newPageIds[page];
      var kind = row.getAttribute('data-outline-row');
      var id = kind === 'part' ? row.parentNode.getAttribute('data-outline-qid') || item.getAttribute('data-outline-path')
        : kind === 'section' ? item.getAttribute('data-outline-section') : row.getAttribute('data-outline-view');
      return JSON.stringify([page, kind, id, row.getAttribute('data-outline-for')]);
    }
    function rememberFocus(newPageIds) {
      var row = outlineRow(document.activeElement);
      if (!row) return null;
      var rows = visibleRows(), index = rows.indexOf(row), key = rowKey(row);
      // Two old rows can map to the same neighbour after a screen is deleted.
      var occurrence = rows.slice(0, index).filter(function (r) { return rowKey(r) === key; }).length;
      return { key: rowKey(row, newPageIds), index: index, occurrence: occurrence };
    }
    function restoreFocus(focus) {
      if (!focus) return;
      var rows = visibleRows();
      var same = rows.filter(function (row) { return rowKey(row) === focus.key; });
      var row = same[focus.occurrence] || rows[Math.min(focus.index, rows.length - 1)];
      if (row) row.focus();
    }
    function selectPartRow(label) {
      var qid = label.parentNode.getAttribute('data-outline-qid');
      studio.select(qid);
      if (qid || !breadcrumb) return;
      // Registered parts can have no question ID. Build their outline trail
      // from the rendered tree without assigning an ID or selecting a different part.
      var section = breadcrumb.querySelector('button[data-crumb=""]');
      if (!section) return;
      section.classList.remove('studio-crumb-current');
      var trail = [];
      for (var item = label.closest('[data-outline-path]'); item; item = item.parentNode.closest('[data-outline-path]')) {
        trail.unshift(item.querySelector('[data-outline-row="part"]'));
      }
      trail.forEach(function (row) {
        var sep = document.createElement('span');
        sep.textContent = ' › ';
        breadcrumb.appendChild(sep);
        var crumb = document.createElement(row === label ? 'span' : 'button');
        crumb.textContent = crumb.title = wordsOf(row) || row.textContent;
        if (row === label) {
          crumb.className = 'studio-crumb-current';
          crumb.setAttribute('data-outline-path-crumb', '');
        } else {
          crumb.type = 'button';
          var id = row.parentNode.getAttribute('data-outline-qid');
          if (id) crumb.setAttribute('data-crumb', id);
          crumb.addEventListener('click', function () { selectPartRow(row); });
        }
        breadcrumb.appendChild(crumb);
      });
    }
    function selectRow(row) {
      var kind = row.getAttribute('data-outline-row');
      selectScreenContext(row);
      row.focus();
      if (kind === 'view') row.click();
      else if (kind === 'part') selectPartRow(row);
      else if (row.hasAttribute('data-outline-current-section')) openSectionSettings();
      else studio.select(null);
    }

    // As in the board's slotToPut and funnelPagesToPut (quotes-tabs/funnel.ts:5569,5585).
    // Fixed candidates already carry public IDs. Rule and allocation IDs use the
    // variant's section list, with the route's stored-ID fallback for other candidates.
    function sectionRefs(funnel) {
      var refs = Object.create(null);
      funnel.variants.forEach(function (variant) {
        variant.sections.forEach(function (s) { refs[s.section_id] = s.section_public_id; });
      });
      return function (id) { return refs[id] || String(id); };
    }
    function pageToPut(page, sectionRef) {
      function slotToPut(slot) {
        if (slot.kind === 'fixed' && slot.candidates.length === 1) return { kind: 'fixed', section_id: sectionRef(slot.candidates[0].section_id) };
        if (slot.kind === 'ab') return { kind: 'ab', allocations: slot.allocations.map(function (a) {
          return { section_id: sectionRef(a.section_id), bp: a.bp };
        }) };
        if (slot.kind === 'ruled') {
          var result = { kind: 'ruled', cases: slot.rules.cases.map(function (c) {
            return { conditions: c.conditions, section_id: sectionRef(c.section_id) };
          }) };
          if (slot.rules.default_section_id != null) result.default_section_id = sectionRef(slot.rules.default_section_id);
          return result;
        }
        throw new Error('Could not read a slot in this funnel.');
      }
      return { name: page.name, slots: page.slots.map(slotToPut) };
    }
    function readScreenWrite(response) {
      return response.json().then(function (body) {
        if (!response.ok) {
          var field = Object.keys(body.fields || {})[0];
          throw new Error((field && body.fields[field]) || body.error || 'Could not save the screen.');
        }
        return body;
      });
    }
    function duplicatePage(page) {
      // The same section can occur in several slots, cases and allocations.
      // The duplicate route returns both identities of its source (sections-handlers.ts:1921).
      if (!retryCopy || retryCopy.pageId !== page.page_id) retryCopy = {
        pageId: page.page_id, refs: Object.create(null), names: [],
        // One id and the whole list: the copies name each other's new questions (section-copy-identity.ts).
        sent: { copy_id: (Math.random().toString(36) + '0000000').slice(2, 8), with: page.slots.flatMap(function (slot) {
          return slot.candidates.map(function (candidate) { return candidate.section_id; });
        }) }
      };
      var copies = retryCopy;
      var chain = Promise.resolve();
      page.slots.forEach(function (slot) {
        slot.candidates.forEach(function (candidate) {
          var id = candidate.section_id;
          chain = chain.then(function () {
            if (own(copies.refs, id)) return;
            return fetch('/api/admin/leadgen/sections/' + encodeURIComponent(id) + '/duplicate', {
              method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(copies.sent)
            }).then(readScreenWrite).then(function (copy) {
              if (!copy.public_id || copy.public_id === id || !copy.duplicated_from || copy.duplicated_from.public_id !== id) {
                throw new Error('Could not identify the copied section.');
              }
              copies.refs[id] = copies.refs[copy.duplicated_from.id] = copy.public_id;
              copies.names.push(copy.section_name);
            });
          });
        });
      });
      return chain.then(function () {
        var copy = pageToPut(page, function (id) {
          if (!own(copies.refs, id)) throw new Error('Could not find the copy of a section on this screen.');
          return copies.refs[id];
        });
        if (copy.name) copy.name += ' (copy)';
        return copy;
      });
    }
    function currentVersion(tree, funnel) {
      var fresh = tree.funnels.find(function (f) { return f.active_variant_public_id === funnel.active_variant_public_id; });
      return fresh && pageVersion(fresh.active_variant_pages) === pageVersion(funnel.active_variant_pages) ? fresh : null;
    }
    var changedScreens = 'The screens changed. Select the screen and try again.';
    function restorablePage(funnel, page, sectionRef, checked) {
      // A placed section may have been archived or recategorised since placement.
      // Removing it could succeed while preparePages rejects the inverse (quotes-handlers.ts:4106–4118).
      // Section eligibility can change independently of the pages ETag.
      return (checked ? Promise.resolve(checked) : readStructure()).then(function (tree) {
        var fresh = currentVersion(tree, funnel);
        if (!fresh) throw new Error(changedScreens);
        var variant = fresh.variants.find(function (v) { return v.public_id === fresh.active_variant_public_id; });
        var ids = new Set();
        page.slots.forEach(function (slot) {
          slot.candidates.forEach(function (candidate) { ids.add(candidate.section_id); });
        });
        var quote = tree.quote, verticals = quote.verticals_json;
        var blocked = variant.sections.find(function (section) {
          return ids.has(section.section_public_id) && (section.status !== 'active' || section.activity !== quote.activity ||
            (verticals.length > 0 && verticals.indexOf(section.vertical) < 0));
        });
        if (blocked) throw new Error('Undo needs “' + blocked.section_name + '” to be active and match this funnel’s activity and vertical.');
        return pageToPut(page, sectionRef);
      });
    }
    function screenPlan(stored, step, undo, sectionRef) {
      var ordered = stored.slice(), from = step.index, to = from;
      if (step.kind === 'move') {
        from = undo ? step.to : step.index;
        to = undo ? step.index : step.to;
        ordered.splice(to, 0, ordered.splice(from, 1)[0]);
      } else if (step.kind === 'duplicate' || step.kind === 'delete') {
        var duplicate = step.kind === 'duplicate';
        var at = duplicate ? step.index + 1 : step.index;
        var inserting = undo ? step.kind === 'delete' : duplicate;
        if (inserting) {
          ordered.splice(at, 0, null);
          from = duplicate ? step.index : Math.min(at, stored.length - 1);
          to = at;
        } else {
          ordered.splice(at, 1);
          from = at;
          to = duplicate ? step.index : Math.min(at, ordered.length - 1);
        }
      }
      var body = { pages: ordered.map(function (page, i) {
        if (!page) return step.page;
        var item = pageToPut(page, sectionRef);
        // Drag posts the board's full order. For screen edits the route inherits
        // an omitted label from the matching page (preparePages, quotes-handlers.ts:4130).
        if (step.kind === 'rename' && i === step.index) item.name = undo ? step.before : step.after;
        else if (!step.fullOrder) delete item.name;
        if (page !== stored[i]) item.page_id = page.page_id;
        return item;
      }) };
      // Same explicit final-placement removal as the board (quotes-tabs/funnel.ts:5628).
      if (ordered.length < stored.length && body.pages.every(function (p) { return !p.slots.length; })) body.clear_all = true;
      return { ordered: ordered, body: body, from: from, to: to };
    }
    // The ordinary variant PUT uses boardPagesTag (quotes-handlers.ts:3926);
    // use the IDs and revisions the operator actually saw, including on Undo.
    function pageVersion(pages) {
      return JSON.stringify(pages.map(function (p) {
        return [p.page_id, p.name, p.slots.map(function (s) { return [s.slot_id, s.slot_revision]; })];
      }));
    }
    function pagesTag(pages) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(pageVersion(pages))).then(function (bytes) {
        return '"' + Array.from(new Uint8Array(bytes), function (n) { return n.toString(16).padStart(2, '0'); }).join('') + '"';
      });
    }
    function canOrderHistory(funnel, action) {
      if (!funnel) return false;
      if (screenWrite) return screenWrite.variant === funnel.active_variant_public_id && screenWrite.remaining[action] > 0;
      var history = screenHistory[funnel.active_variant_public_id];
      return history && history[action].length > 0;
    }
    function reserveOrderStep(write, action) {
      write.remaining[action]--;
      write.remaining[action === 'undo' ? 'redo' : 'undo']++;
    }
    function runOrderHistory(funnel, action) {
      if (!funnel) return false;
      if (screenWrite && screenWrite.variant === funnel.active_variant_public_id) {
        if (canOrderHistory(funnel, action)) {
          screenWrite.pending.push(action);
          reserveOrderStep(screenWrite, action);
          syncHistory();
        }
        return true;
      }
      if (!canOrderHistory(funnel, action)) return false;
      applyOrderHistory(funnel, action);
      return true;
    }
    function applyOrderHistory(funnel, action, write) {
      var steps = screenHistory[funnel.active_variant_public_id][action], last = steps[steps.length - 1];
      saveScreenStep(funnel, last, action, write);
    }
    function saveScreenStep(funnel, step, action, write, checked) {
      if (screenWrite) return;
      var variant = funnel.active_variant_public_id;
      var stored = funnel.active_variant_pages, plan;
      var history = screenHistory[variant] || (screenHistory[variant] = { undo: [], redo: [] });
      if (!write) {
        // Reserve only steps that will exist after all preceding requests succeed.
        write = { variant: variant, pending: [], remaining: { undo: history.undo.length, redo: history.redo.length } };
        if (action === 'edit') { write.remaining.undo++; write.remaining.redo = 0; }
        else reserveOrderStep(write, action);
      }
      screenWrite = write;
      orderError.hidden = true;
      syncScreenControls();
      syncHistory();
      var sectionRef = sectionRefs(funnel);
      Promise.resolve().then(function () {
        if (step.kind === 'delete' && action !== 'undo') {
          return restorablePage(funnel, stored[step.index], sectionRef, checked).then(function (page) { step.page = page; });
        }
        if (step.kind === 'duplicate' && action === 'edit') {
          return duplicatePage(stored[step.index]).then(function (copy) { step.page = copy; });
        }
      }).then(function () {
        plan = screenPlan(stored, step, action === 'undo', sectionRef);
        return pagesTag(stored);
      }).then(function (tag) {
        return fetch('/api/admin/leadgen/variants/' + encodeURIComponent(variant), {
          method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'If-Match': tag },
          body: JSON.stringify(plan.body)
        });
      }).then(readScreenWrite).then(function (body) {
        if (!Array.isArray(body.pages) || body.pages.length !== plan.ordered.length) throw new Error('Could not read the saved pages.');
        var newPageIds = Object.create(null);
        plan.ordered.forEach(function (page, i) { if (page) newPageIds[page.page_id] = body.pages[i].page_id; });
        var focus = { from: stored[plan.from].page_id, to: body.pages[plan.to].page_id };
        if (action === 'undo') history.redo.push(history.undo.pop());
        else if (action === 'redo') history.undo.push(history.redo.pop());
        else {
          history.undo.push(step);
          history.redo.length = 0;
          if (step.kind === 'duplicate') retryCopy = null;
        }
        return loadStructure(newPageIds, funnel, body.pages, focus).then(function () {
          screenWrite = null;
          var fresh = structure && structure.funnels.find(function (f) { return f.active_variant_public_id === variant; });
          if (fresh && screenHistory[variant] === history && write.pending.length) applyOrderHistory(fresh, write.pending.shift(), write);
          else { syncScreenControls(); syncHistory(); }
        });
      }).catch(function (error) {
        orderError.textContent = error.message || 'Could not save the screen.';
        if (action === 'edit' && step.kind === 'duplicate' && retryCopy && retryCopy.names.length) {
          orderError.textContent += ' The section library contains ' + retryCopy.names.join(', ') + '.';
        }
        orderError.hidden = false;
        // A stale plan or lost reply needs a fresh base before another drag.
        write.pending.length = 0;
        write.remaining = { undo: 0, redo: 0 };
        syncHistory();
        loadStructure().then(function () { screenWrite = null; syncScreenControls(); syncHistory(); });
      });
    }

    function screenAction(action) {
      var index = selectedPageIndex();
      if (screenWrite || index < 0 || !screenContext.active_variant_public_id) return;
      var pages = screenContext.active_variant_pages;
      var heading = selectedScreen().querySelector('[data-outline-row="screen"]');
      var step = { kind: action, index: index };
      if (action === 'up' || action === 'down') {
        step.kind = 'move';
        step.to = index + (action === 'up' ? -1 : 1);
        if (step.to < 0 || step.to >= pages.length) return;
      } else if (action === 'delete') {
        if (pages.length === 1) return;
        var owner = screenContext, checked;
        window.__studio.messages.confirmStep({ title: 'Delete “' + heading.textContent + '”?', body: 'Only from this version of the funnel.',
          confirm: 'Delete', cancel: 'Cancel', beforeConfirm: function () {
            // The question owns this read. Reuse it for undo eligibility and keep If-Match on the write.
            return readStructure().then(function (tree) {
              if (owner !== screenContext || !currentVersion(tree, owner)) {
                loadStructure();
                return changedScreens;
              }
              checked = tree;
            });
          } }).then(function (yes) {
          // The screens may have been read again while the question stood.
          if (!yes || screenWrite || selectedPageId !== pages[index].page_id || selectedPageIndex() !== index || screenContext.active_variant_pages.length === 1) return;
          selectedScreen().querySelector('[data-outline-row="screen"]').focus();
          saveScreenStep(screenContext, step, 'edit', null, checked);
        });
        return;
      } else if (action !== 'duplicate') return;
      heading.focus();
      saveScreenStep(screenContext, step, 'edit');
    }
    screenTools.addEventListener('click', function (event) {
      var button = event.target.closest('[data-outline-screen-act]');
      if (button && !button.disabled) screenAction(button.getAttribute('data-outline-screen-act'));
    });
    function editPageName(event) {
      if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
      event.preventDefault();
      event.stopPropagation();
      var index = selectedPageIndex();
      if (index < 0 || screenName.disabled) return;
      var before = screenContext.active_variant_pages[index].name;
      var value = event.target.value, after = value.trim() || null;
      selectedScreen().querySelector('[data-outline-row="screen"]').focus();
      screenName.value = before || '';
      if (inspectorName) inspectorName.value = screenName.value;
      if (event.key === 'Enter' && value !== (before || '') && after !== before) {
        saveScreenStep(screenContext, { kind: 'rename', index: index, before: before, after: after }, 'edit');
      }
    }
    screenName.addEventListener('keydown', editPageName);
    if (inspectorName) inspectorName.addEventListener('keydown', editPageName);

    function clearHint() {
      if (hint) hint.item.removeAttribute('data-outline-drop');
      hint = null;
    }
    function clearDrag() {
      if (drag && drag.pointer != null && parts.hasPointerCapture(drag.pointer)) parts.releasePointerCapture(drag.pointer);
      clearHint();
      drag = null;
    }
    function partDrag(label) {
      return { kind: 'part', id: ownerId(label.parentNode.getAttribute('data-outline-qid')), path: label.closest('li').getAttribute('data-outline-path') };
    }
    function landing(item, mode, y) {
      if (!item) return null;
      var label = item.querySelector('[data-outline-row]');
      if (!label) return null;
      var rect = label.getBoundingClientRect();
      var band = (y - rect.top) / rect.height;
      if (drag.kind === 'screen') {
        if (screenWrite || !item.hasAttribute('data-outline-screen') || funnelFor(item) !== drag.funnel) return null;
        var pages = drag.funnel.active_variant_pages;
        var from = pages.findIndex(function (p) { return p.page_id === drag.id; });
        var over = pages.findIndex(function (p) { return p.page_id === item.getAttribute('data-outline-screen'); });
        if (from < 0 || over < 0 || from === over) return null;
        mode = mode || (band < 0.5 ? 'before' : 'after');
        var to = over + (mode === 'after' ? 1 : 0);
        return { item: item, mode: mode, from: from, to: from < to ? to - 1 : to };
      }
      var selection = arrangement(drag.id, item.getAttribute('data-outline-path'), item.getAttribute('data-outline-inner'));
      if (!selection || selection.ref.path !== drag.path || !selection.target || selection.target === selection.ref) return null;
      var overRef = selection.target, source = selection.ref, inside = selection.inner;
      var group = inside.type.container || inside.type.question_group;
      mode = mode || (group && band > 0.25 && band < 0.75 ? 'inside' : band < 0.5 ? 'before' : 'after');
      var parent = mode === 'inside' ? inside : overRef.parent;
      if ((mode === 'inside' && !group) || !selection.canLandIn(parent)) return null;
      var list = mode === 'inside' ? inside.node.children || [] : overRef.list;
      var index = mode === 'inside' ? list.length : overRef.index + (mode === 'after' ? 1 : 0);
      var to = source.list === list && source.index < index ? index - 1 : index;
      if (source.list !== list || source.index !== to) {
        // A vertical drop between two side-by-side siblings would split their
        // row into two unsaveable runs (content-schema.ts:2525–2530).
        var left = list[index - 1], right = list[index];
        if (left === source.node) left = list[index - 2];
        if (right === source.node) right = list[index + 1];
        if (left && left.layout && left.layout.row && right && right.layout && right.layout.row === left.layout.row) return null;
      }
      return { item: item, mode: mode, source: source, parent: parent, to: to };
    }
    function dropItem(target) { return target.closest(drag.kind === 'screen' ? '[data-outline-screen]' : 'li'); }
    parts.addEventListener('dragstart', function (event) {
      if (drag && drag.pointer != null) { event.preventDefault(); return; }
      clearDrag();
      var handle = event.target.closest('[data-outline-handle]');
      if (!handle || handle.getAttribute('draggable') !== 'true') { event.preventDefault(); return; }
      var item = handle.closest('li'), label = outlineRow(handle), kind = label.getAttribute('data-outline-row');
      if (kind === 'screen') {
        if (screenWrite) { event.preventDefault(); return; }
        drag = { kind: kind, id: item.getAttribute('data-outline-screen'), funnel: funnelFor(item) };
      } else {
        drag = partDrag(label);
      }
      selectRow(label);
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-lg-outline', kind);
      }
    });
    function preview(item, y) {
      var place = landing(item, null, y);
      if (!place) { clearHint(); return false; }
      if (!hint || hint.item !== place.item || hint.mode !== place.mode) {
        clearHint();
        hint = { item: place.item, mode: place.mode };
        hint.item.setAttribute('data-outline-drop', hint.mode);
      }
      return true;
    }
    parts.addEventListener('dragover', function (event) {
      if (!drag || !preview(dropItem(event.target), event.clientY)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    });
    parts.addEventListener('dragleave', function (event) {
      var next = event.relatedTarget;
      if (!next || !next.closest || next.closest('[data-outline-parts]') !== parts) clearHint();
    });
    parts.addEventListener('dragend', clearDrag);
    parts.addEventListener('drop', function (event) {
      if (!drag) return;
      event.preventDefault();
      dropAt(dropItem(event.target), event.clientY);
    });
    function dropAt(item, y) {
      // Recheck the displayed boundary on today's model. A drop without a
      // preview, or a drop on a different row, must never guess a destination.
      move(hint && item === hint.item && landing(item, hint.mode, y));
    }
    function move(place) {
      var source = drag;
      clearDrag();
      if (!place) return;
      if (source.kind === 'screen') {
        if (place.from !== place.to) saveScreenStep(source.funnel, { kind: 'move', index: place.from, to: place.to, fullOrder: true }, 'edit');
      } else {
        var ref = place.source, parent = place.parent;
        if (parent === ref.parent && place.to === ref.index) return;
        // A vertical canvas drop leaves its side-by-side row, then moveNodeTo
        // transfers the node (ui-section-studio.ts:9117–9121,7145).
        leaveSiblingRow(ref);
        var dest = parent ? parent.node.children || (parent.node.children = []) : studio.state().content.components;
        ref.list.splice(ref.index, 1);
        dest.splice(place.to, 0, ref.node);
        changed(ref.node.question_id);
      }
    }

    // Keep part reordering inside Layers, without waiting for an OS drag
    // session. Native drops still support screen handles and older browsers.
    function pointerItem(event) {
      var target = document.elementFromPoint(event.clientX, event.clientY);
      return target && parts.contains(target) ? target.closest('[data-outline-path]') : null;
    }
    // The icon starts a drag at once. A mouse can take the row anywhere; a finger there scrolls the list.
    var press = null, dragged = false;
    parts.addEventListener('pointerdown', function (event) {
      press = null;
      if (drag || !event.isPrimary || event.button !== 0 || !parts.setPointerCapture) return;
      if (event.target.closest('.studio-outline-tools, [data-outline-toggle], [data-outline-name-editor], [data-outline-issue]')) return;
      var label = outlineRow(event.target), grip = event.target.closest('[data-outline-handle]');
      if (!label || label.getAttribute('data-outline-row') !== 'part' || (!grip && event.pointerType === 'touch') ||
          !label.parentNode.querySelector('[data-outline-handle][draggable="true"]')) return;
      if (grip) event.preventDefault();
      press = { label: label, pointer: event.pointerId, x: event.clientX, y: event.clientY };
      if (grip) startPress();
    });
    function startPress() {
      parts.setPointerCapture(press.pointer);
      drag = partDrag(press.label);
      drag.pointer = press.pointer;
      press = null;
    }
    parts.addEventListener('pointermove', function (event) {
      // The button was let go outside the list: that press is over.
      if (press && !event.buttons) press = null;
      if (press && press.pointer === event.pointerId && Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) > 4) startPress();
      if (!drag || drag.pointer !== event.pointerId) return;
      preview(pointerItem(event), event.clientY);
      at = event;
      if (!scroller) scroller = setInterval(scrollAtEdge, 30);
    });
    // The rail is a scrolled box: a part held at its upper or lower edge brings the hidden rows.
    var at = null, scroller = 0;
    function scrollAtEdge() {
      if (!drag) { clearInterval(scroller); scroller = 0; return; }
      var rail = parts.closest('.studio-cell-library'), box = rail.getBoundingClientRect(), was = rail.scrollTop;
      rail.scrollTop += at.clientY > Math.min(box.bottom, innerHeight) - 20 ? 8 : at.clientY < box.top + 20 ? -8 : 0;
      if (rail.scrollTop !== was) preview(pointerItem(at), at.clientY);
    }
    parts.addEventListener('pointerup', function (event) {
      press = null;
      if (!drag || drag.pointer !== event.pointerId) return;
      // The click that ends a drag selects nothing.
      dragged = true;
      if (typeof setTimeout === 'function') setTimeout(function () { dragged = false; }, 0);
      else dragged = false;
      dropAt(pointerItem(event), event.clientY);
    });
    function cancelPointer(event) {
      if (drag && drag.pointer === event.pointerId) clearDrag();
    }
    parts.addEventListener('pointercancel', cancelPointer);
    parts.addEventListener('lostpointercapture', cancelPointer);
    document.addEventListener('keydown', function (event) {
      if (drag && drag.pointer != null && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        clearDrag();
      }
    }, true);
    tools.addEventListener('click', function (event) {
      var button = event.target.closest('[data-outline-act], [data-outline-wrap]');
      if (!button || button.disabled) return;
      var action = button.getAttribute('data-outline-act');
      var refs = manyRefs() || pickedRefs();
      if (!refs.length) return;
      var ref = refs[0].ref, qid = ref.node.question_id;
      var type = button.getAttribute('data-outline-wrap');
      partMenu.open = false;
      if (action === 'select-all') { choose(cardsBeside(refs[0]), qid); return; }
      if (action === 'duplicate') {
        if (refs.length === 1) studio.duplicate(qid);
        else studio.duplicateAll(refs.map(function (s) { return s.ref.node.question_id; }));
        var copy = studio.selected();
        if (copy && !own(ownerIds, copy.question_id) && rowsById[copy.question_id] &&
            rowsById[copy.question_id][0].getAttribute('data-outline-qid') !== copy.question_id) selectShown(copy.question_id);
        return;
      }
      if (action === 'delete' && refs.length === 1) { studio.remove(qid); return; }
      if (action === 'delete') {
        refs.forEach(function (s) { leaveSiblingRow(s.ref); });
        refs.forEach(function (s) { s.ref.list.splice(s.ref.list.indexOf(s.ref.node), 1); });
        chosen = [];
        changed(null);
        studio.deletedParts(refs.length);
        return;
      }
      if (type && types[type] && types[type].container && refs.every(function (s) { return s.wrap && s.ref.list === ref.list; })) {
        // Same bare wrapper and newQuestionId as wrapSelection (:7328).
        var newId = 'q_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36);
        refs.forEach(function (s) { leaveSiblingRow(s.ref); });
        var nodes = refs.map(function (s) { return s.ref.node; });
        nodes.forEach(function (node) { ref.list.splice(ref.list.indexOf(node), 1); });
        ref.list.splice(ref.index, 0, { type: type, question_id: newId, children: nodes });
        chosen = [];
        changed(newId);
        return;
      }
      if (refs.length > 1) return;
      if (action === 'ungroup') {
        // ungroupSelection (:5444) lifts all children in order, then selects the first. The group is the one the row shows.
        var shown = arrangement(studio.selected().question_id);
        if (!shown || !shown.ungroup) return;
        ref = shown.ref;
        var children = ref.node.children;
        leaveSiblingRow(ref);
        children.forEach(clearRow);
        ref.list.splice.apply(ref.list, [ref.index, 1].concat(children));
        changed(children[0].question_id);
      } else if (action === 'move-out' && refs[0].moveOut) {
        leaveSiblingRow(ref);
        ref.list.splice(ref.index, 1);
        ref.parent.list.splice(ref.parent.index + 1, 0, ref.node);
        changed(qid);
      }
    });
    // The menu opens beside its row, above it when there is no room below, and never inside the rail's scroll box.
    partMenu.addEventListener('toggle', function () {
      if (!partMenu.open) return;
      var at = partMenu.getBoundingClientRect(), pop = partMenu.querySelector('.builder-pop');
      pop.style.right = pop.style.bottom = 'auto';
      pop.style.width = '180px';
      pop.style.left = Math.max(8, Math.min(at.right - 180, window.innerWidth - 188)) + 'px';
      pop.style.top = Math.max(8, at.bottom + 4 + pop.offsetHeight > window.innerHeight - 8 ? at.top - 4 - pop.offsetHeight : at.bottom + 4) + 'px';
    });
    document.addEventListener('scroll', function (event) {
      if (partMenu.open && !partMenu.contains(event.target)) partMenu.open = false;
    }, true);
    function hasFoldTitleBelow(part) {
      return (part.children || []).some(function (child) {
        return ['TextBlock', 'QuestionHeadline', 'Subheadline'].indexOf(child.type) !== -1 || hasFoldTitleBelow(child);
      });
    }
    // A successful move can leave a line outside the folding items. Keep
    // that explanation in Layers, out of the fixed refusal/undo stack.
    var foldNote = root.querySelector('[data-outline-fold-note]');
    function explainFold(message) {
      foldNote.hidden = false;
      foldNote.textContent = message;
      foldNote.scrollIntoView({ block: 'nearest' });
    }
    moveInto.addEventListener('change', function () {
      var id = moveInto.value;
      moveInto.value = '';
      var selection = pickedRefs()[0];
      if (!id || !selection) return;
      var ref = selection.ref;
      var group = selection.targets.find(function (target) { return target.node.question_id === id; });
      if (!group) return;
      // moveIntoContainer (:7234) appends to the chosen group.
      leaveSiblingRow(ref);
      ref.list.splice(ref.index, 1);
      if (!group.node.children) group.node.children = [];
      group.node.children.push(ref.node);
      changed(ref.node.question_id);
      if (entryName(ref.node) !== 'Text' || (dynOf(group.node).show_as || {}).mode !== 'collapsible') return;
      // Only descendants count as item titles. A trailing Text also rules out groupedReviews.
      var layout = ref.node.layout || {};
      if (layout.width !== undefined || layout.nudge_x !== undefined || layout.nudge_y !== undefined || layout.align !== undefined) {
        explainFold('Positioned text stays visible. Reset width, alignment and position to fold.');
      } else if (group.node.children.some(hasFoldTitleBelow)) {
        explainFold('This text stays visible because it is outside the titled items.');
      } else if (group.node.children.length === 1) {
        explainFold('This title needs an answer before it can fold.');
      }
    });
    studio.on('select', syncSelection);

    var duplicateButton = document.querySelector('[data-studio-act="duplicate"]');
    function editingField(target) {
      if (!target || !target.closest) return false;
      var editable = target.closest('[contenteditable]');
      return target.isContentEditable || target.closest('input, textarea, select') ||
        (editable && editable.getAttribute('contenteditable').toLowerCase() !== 'false');
    }
    function deleteKey(event) {
      return event.key === 'Delete' || event.key === 'Backspace';
    }
    root.addEventListener('keydown', function (event) {
      var key = event.key, target = event.target;
      var historyKey = (event.metaKey || event.ctrlKey) && !event.altKey && (key === 'z' || key === 'Z');
      if (editingField(target) || event.isComposing) {
        // Native editing owns undo and Escape, including descendants of an
        // editable region. The Studio document has its own listeners for both.
        if (historyKey || key === 'Escape') event.stopPropagation();
        return;
      }
      if (event.defaultPrevented) return;
      var row = outlineRow(target);
      if (row && row === target && row.getAttribute('data-outline-row') === 'part' && !drag &&
          event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
        event.preventDefault();
        event.stopPropagation();
        var item = row.closest('li'), up = key === 'ArrowUp';
        var id = row.parentNode.getAttribute('data-outline-qid');
        if (!id) return;
        var occurrence = rowsById[id].indexOf(row.parentNode);
        drag = partDrag(row);
        move(landing(up ? item.previousElementSibling : item.nextElementSibling, up ? 'before' : 'after', 0));
        var moved = rowsById[id] && rowsById[id][occurrence];
        if (moved) moved.querySelector('[data-outline-row]').focus();
        return;
      }
      if (key === 'Enter' && row && row === target && row.getAttribute('data-outline-row') === 'part' &&
          !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        renamePart(row);
        return;
      }
      if (row && target === row && row.getAttribute('data-outline-row') === 'screen' && !event.altKey && !event.shiftKey) {
        if (key === 'Enter' && !event.ctrlKey && !event.metaKey && funnelFor(row) && !screenWrite) {
          event.preventDefault();
          event.stopPropagation();
          selectRow(row);
          screenName.focus();
          if (screenName.select) screenName.select();
          return;
        }
        if (selectedPageId === row.closest('li').getAttribute('data-outline-screen') && screenContext &&
            ((deleteKey(event) && !event.ctrlKey && !event.metaKey) || ((key === 'd' || key === 'D') && (event.ctrlKey || event.metaKey)))) {
          event.preventDefault();
          event.stopPropagation();
          screenAction(deleteKey(event) ? 'delete' : 'duplicate');
          return;
        }
      }
      if (row && row === target && (key === 'ArrowRight' || key === 'ArrowLeft') && !event.altKey && !event.ctrlKey && !event.metaKey &&
          !event.shiftKey && childList(row.closest('li'))) {
        event.preventDefault();
        event.stopPropagation();
        openRow(row.closest('li'), key === 'ArrowRight');
        return;
      }
      if (historyKey) {
        var historyFunnel = row && row.getAttribute('data-outline-row') === 'screen' ? funnelFor(row) :
          target.closest('[data-outline-act]') && screenContext;
        if (runOrderHistory(historyFunnel, event.shiftKey ? 'redo' : 'undo')) {
          event.preventDefault();
          event.stopPropagation();
        }
        // Part history belongs to the single document handler (ui-section-studio.ts:18829).
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'Escape')) return;
      if (!row && target !== root && target !== parts && !(target.classList && target.classList.contains('studio-outline'))) return;
      var rows = visibleRows();
      if (!row) {
        var selected = studio.selected();
        if (selected && rowsById[selected.question_id]) row = rowsById[selected.question_id][0].querySelector('[data-outline-row]');
      }
      if (key === 'Escape') {
        if (!row) return;
        var parent = row.closest('li').parentNode.closest('li');
        if (!parent) return;
        row = parent.querySelector('[data-outline-row]');
      } else {
        if (!rows.length) return;
        var index = rows.indexOf(row);
        row = index < 0 ? rows[key === 'ArrowDown' ? 0 : rows.length - 1] :
          rows[Math.max(0, Math.min(rows.length - 1, index + (key === 'ArrowDown' ? 1 : -1)))];
      }
      event.preventDefault();
      event.stopPropagation();
      selectRow(row);
    });
    function partShortcut(event, allowDelete) {
      if (event.defaultPrevented || event.isComposing) return;
      var remove = allowDelete && deleteKey(event);
      var duplicate = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
        (event.key === 'd' || event.key === 'D');
      if ((!remove && !duplicate) || editingField(event.target)) return;
      var label = outlineRow(event.target);
      var selected = studio.selected();
      if (!selected || !entryName(selected) || (duplicate && (!duplicateButton || duplicateButton.disabled))) return;
      var occurrence = label && label.getAttribute('data-outline-row') === 'part'
        ? (rowsById[selected.question_id] || []).indexOf(label.parentNode) : -1;
      event.preventDefault();
      if (chosen.length > 1) actionButton(remove ? 'delete' : 'duplicate').click();
      else if (remove) studio.remove(ownerId(selected.question_id));
      else if (own(ownerIds, selected.question_id)) actionButton('duplicate').click();
      else duplicateButton.click();
      var next = occurrence >= 0 && studio.selected();
      var newRow = next && rowsById[next.question_id] && rowsById[next.question_id][occurrence];
      if (newRow) newRow.querySelector('[data-outline-row]').focus();
    }
    document.addEventListener('keydown', function (event) {
      var target = event.target;
      if (!target || event.defaultPrevented) return;
      if (target.closest && target.closest('#lg-studio-canvas, #lg-studio-canvas-frame')) return;
      if (target === document.body || target === document.documentElement || target === root ||
          (target.closest && target.closest('.studio-outline, [data-studio-canvas]'))) partShortcut(event, true);
    });

    // onCanvasKeyDown (ui-section-studio.ts:17757) handles Delete and moves
    // with the arrow keys. Protect kept parts there and leave text editing native.
    function guardCanvasKey(event) {
      if (!deleteKey(event) && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      if (editingField(event.target)) {
        if (deleteKey(event)) event.stopPropagation();
        return;
      }
      var selected = studio.selected && studio.selected();
      if (selected && !entryName(selected)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function canvasShortcut(event) { partShortcut(event, false); }
    var surface = document.getElementById('lg-studio-canvas');
    if (surface) {
      surface.addEventListener('keydown', guardCanvasKey, true);
      surface.addEventListener('keydown', canvasShortcut);
    }
    var frame = document.getElementById('lg-studio-canvas-frame');
    function bindFrameKeys() {
      var doc = frame.contentDocument;
      if (doc && doc.body) {
        doc.body.addEventListener('keydown', guardCanvasKey);
        doc.addEventListener('keydown', canvasShortcut);
      }
    }
    if (frame) {
      frame.addEventListener('load', bindFrameKeys);
      bindFrameKeys();
    }

    // Same walk as componentByProblemPath in ui-section-studio.ts:20485.
    function partForField(content, field) {
      if (field.indexOf('content.components[') !== 0) return null;
      var steps = field.match(/components\[(\d+)\]|children\[(\d+)\]/g) || [];
      var list = content.components, node = null;
      for (var i = 0; i < steps.length; i++) {
        var index = Number(steps[i].replace(/[^0-9]/g, ''));
        if (!list || !list[index]) break;
        node = list[index];
        list = node.children;
      }
      return node ? { node: node, path: steps.slice(0, i).join('.') } : null;
    }
    function refusalIssues(body, content) {
      var fields = body.fields || {};
      var keys = Object.keys(fields);
      // An older funnel in the way, a conflict and an unsure save stand under Save only.
      if (body.fix_url || !keys.length) return [];
      return keys.map(function (field) {
        var part = partForField(content, field);
        var node = part && part.node;
        var match = field.match(/\.(props\.other\.)?choices\[(\d+)\]/);
        var choiceName = '';
        if (node && match) {
          var choices = match[1] ? node.props && node.props.other && node.props.other.choices : node.choices;
          var choice = choices && choices[Number(match[2])];
          choiceName = (choice && choice.label) || 'Choice ' + (Number(match[2]) + 1);
        }
        return { level: 'block', field: field, path: part && part.path, qid: (node && node.question_id) || null, message: typeof fields[field] === 'string' && fields[field] || 'Check this part.', choice: choiceName };
      });
    }
    function syncTopChip() {
      if (!topChip) return;
      var rows = checks.all();
      var count = rows.filter(function (row) { return row.here && row.level === 'block'; }).length;
      var left = rows.some(function (row) { return row.level !== 'ok'; });
      var text = count ? count + (count === 1 ? ' issue' : ' issues') : checks.state() || (left ? 'Open Checks' : 'No issues');
      // ✓ only after both checks have answered and found nothing to fix, in the whole funnel.
      topChip.textContent = count ? 'Checks (' + count + ')' : text === 'No issues' ? 'Checks ✓' : 'Checks';
      topChip.setAttribute('title', text);
      topChip.setAttribute('data-issue-count', String(count));
    }
    function renderIssues() {
      var issues = saveOnly.concat(checked.filter(function (issue) {
        return !saveOnly.some(function (saved) {
          if (saved.message !== issue.message || saved.qid !== issue.qid) return false;
          // A moved question has a different component path, but the same field within it.
          return saved.field === issue.field || (issue.qid && rowsById[issue.qid] && rowsById[issue.qid].length === 1 &&
            saved.field.slice(('content.' + saved.path).length) === issue.field.slice(('content.' + issue.path).length));
        });
      }));
      // The name can stop Save before a request. Keep the last check alongside its local Fix.
      if (sectionName && sectionName.getAttribute('aria-invalid') === 'true' &&
          !issues.some(function (issue) { return issue.field === 'section_name'; })) {
        issues.push({ level: 'block', field: 'section_name', message: 'Section name missing. Enter a name.' });
      }
      studio.issues().forEach(function (local) {
        if (!issues.some(function (issue) { return issue.qid === local.qid && issue.message === local.message; })) issues.push(local);
      });
      Array.prototype.forEach.call(parts.querySelectorAll('[data-outline-issue]'), function (mark) {
        mark.parentNode.removeChild(mark);
      });
      var messages = [];
      issues.forEach(function (issue) {
        // The path distinguishes missing or duplicate IDs. The ID follows a moved part.
        var rows = rowsByPath[issue.path];
        if (!rows || rows[0].getAttribute('data-outline-qid') !== issue.qid) rows = issue.qid && rowsById[issue.qid];
        var text = issue.level === 'block' ? 'Check this part.' : issue.choice ? issue.choice + ' — ' + issue.message : issue.message;
        if (!rows) {
          // A fieldless check has its reason in Checks. The missing name has its line under the bar.
          if (issue.fromSave || (issue.level === 'block' && !issue.field)) return;
          if (issue.field !== 'section_name' || !document.getElementById('lg-section-error')) messages.push(text);
          return;
        }
        rows.forEach(function (row) {
          var mark = row.querySelector('[data-outline-issue]');
          if (!mark) {
            mark = rowLabel(text, issue.qid);
            if (issue.fromSave) mark.setAttribute('title', issue.message);
            mark.setAttribute('data-outline-issue', '');
            row.appendChild(mark);
          } else {
            mark.textContent += ' ' + text;
            mark.setAttribute('title', mark.getAttribute('title') + ' ' + (issue.fromSave ? issue.message : text));
          }
          if (issue.level === 'block') mark.setAttribute('data-block', '');
          mark.setAttribute('aria-label', mark.getAttribute('title'));
        });
      });
      general.textContent = messages.join(' · ');
      general.hidden = !messages.length;
      checks.rows = issues;
      if (checks.draw) checks.draw();
      else syncTopChip();
    }

    function check(publicId, version) {
      // Keep the serialized deep copy for both the request and its field paths.
      // collectSection migrates the live model in place and belongs to Save.
      var contentJson = JSON.stringify(studio.draftSection().content);
      saveFetch('/api/admin/leadgen/sections/' + encodeURIComponent(publicId) + '/check-save', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ content_json: contentJson })
      }).then(function (response) {
        return response.json().then(function (body) {
          if (revision !== version) return;
          var fine = response.status === 200 && body.ok === true;
          if (!fine && !(response.status >= 400 && response.status < 500)) throw new Error();
          var next = fine ? [] : refusalIssues(body, JSON.parse(contentJson));
          if (!fine && !next.length && !body.fix_url) {
            // A fieldless refusal belongs in Checks once. An empty reply or a server dump isn't a reason.
            var reason = typeof body.error === 'string' ? body.error.trim() : '';
            if (!reason || reason.split(/\s+/).length > 12 || /\S{64}/.test(reason)) throw new Error();
            next.push({ level: 'block', qid: null, message: reason });
          }
          checked = next;
          before = [];
          idleText = 'No issues';
          renderIssues();
        });
      }).catch(function () {
        if (revision !== version) return;
        if (!checked.length) checked = before;
        idleText = LOST;
        renderIssues();
      });
    }
    function scheduleCheck(publicId) {
      var version = ++revision;
      if (typeof clearTimeout === 'function') clearTimeout(timer);
      if (publicId && typeof setTimeout === 'function') timer = setTimeout(function () { check(publicId, version); }, 400);
    }
    function change() {
      if (foldNote) foldNote.hidden = true;
      var state = studio.state();
      if (breadcrumb && breadcrumb.querySelector('[data-outline-path-crumb]')) studio.select(null);
      refreshParts(state);
      idleText = state.public_id ? 'Checking…' : 'Save to check';
      if (state.public_id) {
        if (checked.length) before = checked;
        checked = [];
      }
      saveOnly = saveOnly.filter(function (issue) {
        if (issue.field !== 'content_json' && issue.field.indexOf('content.') !== 0) return true;
        // New sections cannot be rechecked. Keep a refusal while the same part moves unchanged.
        return !state.public_id && issue.qid && rowsById[issue.qid] &&
          JSON.stringify(arrangementNode(issue.qid)) === issue.submittedPart;
      });
      scheduleCheck(state.public_id);
      renderIssues();
      // markDirty emits change before the Studio repaints its structural-only chip.
      // Preserve that button's Validation drawer action and finish its label before paint.
      if (topChip) Promise.resolve().then(syncTopChip);
      // historyPush updates the island's buttons after markDirty emits change.
      Promise.resolve().then(syncHistory);
    }
    studio.on('change', change);
    // A title typed in a panel waits there for Save; its row follows every key. The box for a part's name stands
    // in this list and is no title: drawing the list anew would take the box away under the first letter.
    function titlesNow() { return [boundText('section_headline'), boundText('section_subheadline')].join('\n\n'); }
    var drawnTitles = titlesNow();
    document.addEventListener('input', function (event) {
      if (studio.titleText && !event.target.closest('[data-outline-name-editor]')) Promise.resolve().then(function () {
        var titles = titlesNow();
        if (titles !== drawnTitles) { drawnTitles = titles; refreshParts(studio.state()); }
      });
    });
    var saveButton = document.getElementById('lg-section-save');
    if (saveButton) {
      saveButton.addEventListener('click', function (event) {
        var back = document.querySelector('[data-insp-back]');
        var entryId = back && back.parentNode.getAttribute('data-insp-entry');
        if (entryId !== 'part-answer-toast' && entryId !== 'part-popup') return;
        // Use the untouched-view Save rule from inspector/engine.ts:1403–1410.
        // A full section PATCH here could overwrite a newer edit from another Studio.
        if (!studio.state().public_id || dirty || inspector.canSave()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
      saveButton.addEventListener('click', function () {
        // The Studio's earlier click handler has collected the submitted tree and disabled Save.
        // A response may arrive after the operator moves a part to another row.
        if (saveButton.disabled) pendingSave = { version: revision, content: JSON.parse(JSON.stringify(studio.state().content)) };
      });
    }
    studio.on('name-validation', renderIssues);
    studio.on('save-refused', function (detail) {
      var state = studio.state();
      var submitted = pendingSave ? pendingSave.content : state.content;
      var editedSinceSave = pendingSave && pendingSave.version !== revision;
      pendingSave = null;
      // Refused without a field: the list stays as it is and the check goes on.
      if (detail.fix_url || detail.status >= 500 || !Object.keys(detail.fields || {}).length) {
        if (editedSinceSave) scheduleCheck(state.public_id);
        return;
      }
      if (!editedSinceSave) idleText = 'No issues';
      scheduleCheck(editedSinceSave ? state.public_id : null);
      refreshParts(state);
      checked = before = [];
      saveOnly = [];
      refusalIssues(detail, submitted).forEach(function (issue) {
        issue.fromSave = true;
        if (!state.public_id && issue.qid) issue.submittedPart = JSON.stringify(partForField(submitted, issue.field).node);
        saveOnly.push(issue);
      });
      renderIssues();
    });
    studio.on('saved', function () {
      pendingSave = null;
      checked = before = [];
      saveOnly = [];
      change();
    });
    change();
    // Section tab "Used in": one row per funnel from GET /sections/:id/usage. The
    // "used in N live funnels" question and both Save choices are the Save guard's
    // (ui-section-studio.ts installInspectorSaveGuard); this list never asks or writes.
    var usedIn = [];
    var editedFunnel = window.location && window.location.search && new URLSearchParams(window.location.search).get('funnel');
    function readJson(path) {
      return fetch('/api/admin/leadgen/' + path, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
        .then(function (response) {
          if (!response.ok) throw new Error('Usage HTTP ' + response.status);
          return response.json();
        });
    }
    function loadUsedIn() {
      var id = studio.state().public_id;
      if (!id || !inspector.readonly) return Promise.resolve();
      return readJson('sections/' + encodeURIComponent(id) + '/usage').then(function (body) {
        var funnels = [], byId = Object.create(null);
        body.usage.variants.forEach(function (row) {
          var key = row.funnel_public_id || 'quote:' + row.quote_public_id;
          if (!byId[key]) funnels.push(byId[key] = { id: row.funnel_public_id, quote: row.quote_name,
            name: row.funnel_name || row.quote_name + ' (shared screen)', active: false });
          if (row.variant_status === 'active' && row.served !== false) byId[key].active = true;
        });
        var candidates = body.live_funnels ? funnels.filter(function (f) { return f.id && f.active; }) : [];
        // Same live rule as the Save guard: getFunnelHandler's live_sites (quotes-handlers.ts:2480).
        return Promise.all(candidates.map(function (f) {
          if (candidates.length === body.live_funnels) return true;
          return readJson('funnels/' + encodeURIComponent(f.id) + '?live_sites=1').then(function (r) { return r.live_sites.length > 0; });
        })).then(function (live) {
          live.forEach(function (on, i) { candidates[i].live = on; });
          usedIn = funnels.map(function (f) {
            return [f.name, f.id && f.id === editedFunnel ? 'this funnel' : f.live ? 'live' : 'not live'];
          });
          inspector.readonly('usage', function () { return { rows: usedIn }; });
        });
      }).catch(function () {
        usedIn = [['Could not load where this section is used', '']];
        if (inspector.readonly) inspector.readonly('usage', function () { return { rows: usedIn }; });
      });
    }
    loadUsedIn();
    function readStructure() {
      return fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(quoteId) + '/structure', {
        credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' }
      }).then(function (response) {
        if (!response.ok) throw new Error('Funnel outline HTTP ' + response.status);
        return response.json();
      });
    }
    function loadStructure(newPageIds, savedFunnel, savedPages, focus) {
      return readStructure().then(function (tree) {
        // Only a history based on the same server revision can be replayed.
        var previous = structure;
        tree.funnels.forEach(function (f) {
          var id = f.active_variant_public_id;
          if (!screenHistory[id]) return;
          var old = previous && previous.funnels.find(function (p) { return p.active_variant_public_id === id; });
          var expected = old === savedFunnel ? savedPages : old && old.active_variant_pages;
          if (!expected || pageVersion(expected) !== pageVersion(f.active_variant_pages)) delete screenHistory[id];
        });
        structure = tree;
        root.querySelector('[data-outline-load-error]').hidden = true;
      }).catch(function () {
        // A confirmed PUT remains undoable even if the following structure read fails.
        if (savedFunnel) savedFunnel.active_variant_pages = savedPages;
        else {
          structure = null;
          selectedPageId = null;
          screenHistory = Object.create(null);
        }
        root.querySelector('[data-outline-load-error]').hidden = false;
      }).then(function () {
        if (screenContext) screenContext = structure && structure.funnels.find(function (f) { return f.active_variant_public_id === screenContext.active_variant_public_id; });
        if (focus && selectedPageId === focus.from) newPageIds[selectedPageId] = focus.to;
        if (newPageIds && own(newPageIds, selectedPageId)) selectedPageId = newPageIds[selectedPageId];
        refreshParts(studio.state(), newPageIds);
        renderIssues();
      });
    }
    if (quoteId && showScreens) loadStructure();
    // ⋯ › Funnel screens: the funnel's screens over the rows, and the funnel links under them, until merge M4.
    var funnelHead = root.querySelector('[data-outline-funnel]');
    function showFunnel(on) {
      showScreens = on;
      funnelHead.hidden = !on;
      var links = document.querySelector('[data-rail-funnel]');
      if (links) links.hidden = !on;
      if (!on) selectScreenContext(null);
      if (on && quoteId) loadStructure();
      else refreshParts(studio.state());
    }
    funnelHead.hidden = !showScreens;
    var palette = document.querySelector('[data-part-palette]');
    // The bar's own script adds the ⋯ in this same page script; wait until it has run.
    Promise.resolve().then(function () {
      var more = window.__studio && window.__studio.more;
      if (!more) return;
      more.add({ id: 'funnel-screens', label: 'Funnel screens', open: function () {
        if (palette) palette.open = false;
        showFunnel(!showScreens);
      } });
      var copy = document.querySelector('[data-rail-copy]');
      if (copy) more.add({ id: 'copy-look', label: 'Copy look', open: function () { copy.hidden = !copy.hidden; } });
    });
    // Layers | Add. The picker's own open state is the tab: adding a part closes it and shows the new row.
    var tabs = document.querySelectorAll('[data-rail-tab]');
    function showTab() {
      Array.prototype.forEach.call(tabs, function (tab) {
        tab.setAttribute('aria-selected', String((tab.getAttribute('data-rail-tab') === 'add') === palette.open));
      });
      root.hidden = palette.open;
    }
    if (palette) {
      Array.prototype.forEach.call(tabs, function (tab) {
        tab.addEventListener('click', function () {
          palette.open = tab.getAttribute('data-rail-tab') === 'add';
          showTab();
        });
      });
      palette.addEventListener('toggle', showTab);
    }
  }});`,
};
