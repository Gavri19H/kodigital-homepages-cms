import { escapeHtml } from "../../templates/layout";
import type { StudioSectionView } from "../ui-section-studio";

// WI-10a · the picked "Section" (approved prototype #v-studio and #v-timing): Content · Timing · Show when, and the full
// Timing view. The inspector engine draws the tabs with its own controls (inspector/render.ts sectionTabs); the section's
// own inputs keep their ids, because Save, the change watcher and the value pickers read them by id.

/** Where the engine leaves room for the section's own fields. */
export const SECTION_SLOTS = { titles: "<!--section-titles-->", place: "<!--section-place-->", timing: "<!--section-timing-->" } as const;

function studioSectionPicker(view: StudioSectionView, key: "activity" | "vertical", label: string, prompt: string) {
  const value = escapeHtml(view[key]);
  return `<div class="builder-pair">
      <label for="lg-section-${key}">${label}</label>
      <select id="lg-section-${key}" name="${key}" data-studio-${key} required>
        <option value="${value}" selected>${value || prompt}</option>
      </select>
      <button type="button" data-studio-new-${key} aria-label="Create a new ${key}" title="Create a new ${key}">+</button>
    </div>`;
}

function sectionTitleField(id: "headline" | "subheadline", label: string, value: string, required = "") {
  return `<div class="form-group">
      <div class="studio-title-row"><label for="lg-section-${id}">${label}</label>
        <label>Show <input type="checkbox" role="switch" data-bound-toggle="section_${id}" aria-label="Show ${label}" checked></label></div>
      <textarea id="lg-section-${id}" name="${id}_text" rows="1"${required}>${escapeHtml(value)}</textarea>
    </div>`;
}

export function fillSectionView(html: string, view: StudioSectionView, maps: boolean): string {
  const fill = {
    titles: `<form id="lg-section-form" novalidate>
      ${sectionTitleField("headline", "Title", view.headline_text, " required")}
      ${sectionTitleField("subheadline", "Subtitle", view.subheadline_text ?? "")}
      <span data-vehicle-headline-tip hidden>Vehicle · {make} · {year}</span>
    </form>`,
    place: `${studioSectionPicker(view, "activity", "Activity", "Choose an activity")}
      ${studioSectionPicker(view, "vertical", "Vertical", "Choose a vertical")}
      <button type="button" data-answer-status aria-label="On answer status (read-only)">
        On answer · <span>${view.continue_mode === "auto_advance" ? "Go to next" : "Wait for Continue"}</span> ›
      </button>
      <span data-maps-strip-chip>Maps · ${maps ? "Connected" : "Offline"}</span>
      <div data-section-links>
        <button type="button" data-section-layout>Funnel layout <span data-used-count></span> ›</button>
        <button type="button" data-section-auction>Auction rules ›</button>
      </div>`,
    // The bars that stood under the canvas (dynamic/l5/timeline.ts draws them). P04 replaces them and the list above.
    timing: `<details data-screen-timeline open><summary hidden>Screen timeline · <span data-timing-speed>Normal</span></summary><div data-timing-rows></div></details>
      <button type="button" class="studio-timing-link" data-timing-open>Open full timing ›</button>`,
  };
  return (Object.keys(fill) as (keyof typeof fill)[]).reduce((out, key) => out.replace(SECTION_SLOTS[key], () => fill[key]), html);
}

/** The top bar of the full Timing view. "‹ Sections" goes one step back, to the Studio; Save presses the Studio's own Save. */
export const timingBar = `<div class="studio-timing-bar" data-timing-bar hidden>
    <a href="/admin/leadgen/sections" data-timing-close>‹ Sections</a><b data-timing-name></b><span data-timing-status></span>
    <button type="button" data-timing-play>▶ Play</button>
    <button type="button" class="btn btn-primary" data-timing-save>Save</button>
  </div>`;

const sectionPanel = "[data-builder-studio] [data-insp-entry=section-settings]";
const studioPartRoot = "[data-builder-studio] [data-insp-root]";
const studioShowWhenTab = `${studioPartRoot} [data-insp-entry^=part-] [data-insp-tab="Show when"]`;
// The full Timing view hides the "Used in ..." notice until Save asks: its "Save for all" and "Cancel" stand inside it.
export const sectionViewCss = `
${sectionPanel}>[data-insp-back],${sectionPanel}>.studio-tabs+[data-insp-back]{display:none}
${sectionPanel}[data-insp-entry]>.builder-group{display:flex;align-items:center;gap:8px;margin:0 0 8px;font:600 13px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
${sectionPanel}>.builder-group>span{display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:11px}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group:has(>b){display:flex;align-items:center;gap:6px;margin:0 0 8px;font:400 12.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group>span{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:12px}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group>b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder-studio] [data-insp-root] .studio-tabs [data-insp-tab-btn]{border-radius:6px;padding:3px 8px;font-weight:600}
[data-builder-studio] [data-insp-root] .lg-insp-chips button{max-width:100%}
${sectionPanel} :is(.lg-insp-control>.form-label,.form-group label,.builder-pair label){font-size:10.5px;letter-spacing:normal;text-transform:none}
${studioPartRoot}[data-insp-root] :is(label,.form-label,legend.form-label,.lg-choice-cell-label,.lg-choice-style-label,.lg-insp-label){font-size:10.5px;letter-spacing:normal;text-transform:none}
${studioShowWhenTab} [data-insp-control]>.form-label{display:block!important}
${studioShowWhenTab} :is([data-rules-summary-dot],[data-cond-sentence],legend,p.studio-cond-fullrow,[data-reqcond-closed]>:not(.studio-cond-sentence)){display:none!important}
${studioShowWhenTab} [data-insp-rule-summary],${studioShowWhenTab} [data-reqcond-sentence]{display:block;margin:0;padding:6px 8px;min-height:0;border:1px solid #E1E6EE;border-radius:7px;background:#fff;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
${studioShowWhenTab} :is([data-insp-rule-summary],[data-reqcond-sentence]){flex:1 1 100%;grid-column:1/-1;box-sizing:border-box;width:100%;cursor:pointer}
${studioShowWhenTab} :is([data-insp-rule-summary],[data-reqcond-sentence])::after{content:"▾";float:right;color:var(--a-faint)}
${studioShowWhenTab} [data-rules-always-row]{display:flex;gap:8px;margin:0;padding:0;border:0;background:none}
${studioShowWhenTab} :is(.studio-add-condition-btn,[data-rules-remove-condition]){margin:4px 0 0;padding:0;flex:none;justify-self:start;width:auto;text-align:left;min-height:0;border:0;background:none;color:var(--a-navy);font:600 11px/1.45 var(--a-font)}
${sectionPanel} #lg-section-form>.form-group,${sectionPanel} [data-insp-tab=Content]>:is(.builder-pair,[data-answer-status]){margin:0 0 8px}
${sectionPanel} #lg-section-form>.form-group>textarea{width:100%;min-height:0;resize:none;field-sizing:content}
${sectionPanel} .studio-title-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
${sectionPanel} .studio-title-row label:last-child{display:flex;align-items:center;gap:6px}
${sectionPanel} [data-timing-inside]:not([aria-current]),
${sectionPanel} [data-insp-tab=Timing]:not([data-one-by-one]) [data-insp-control$=screen-timeline-read-only]>:not(.form-label),
${sectionPanel} [data-insp-tab=Timing][data-one-by-one] [data-screen-timeline]{display:none}
[data-builder-studio] .studio-cell-inspector button.studio-timing-link{display:block;margin:8px 0 0;padding:0;min-height:0;border:0;background:none;color:#2a5d93;font:600 11px/1.45 var(--a-font);text-align:left}
[data-builder-studio][data-timing-view] [data-insp-entry][data-insp-entry]>.builder-group.builder-group,[data-builder-studio][data-timing-view] [data-insp-live-notice][data-insp-live-notice]:not(:has(:is([data-insp-save-all],[data-insp-save-cancel]):not([hidden]))),[data-builder-studio][data-timing-view] .studio-cell-inspector button[data-timing-open],[data-builder-studio] .studio-cell-inspector button.studio-timing-link[hidden]{display:none}
[data-builder-studio] .studio-timing-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 12px;border-bottom:1px solid var(--a-line);background:#fff}
[data-builder-studio] .studio-timing-bar[hidden]{display:none}
[data-builder-studio] .studio-timing-bar a{font-size:11px;color:var(--a-muted);background:var(--a-tint);padding:2px 8px;border-radius:6px;text-decoration:none}
[data-builder-studio] .studio-timing-bar b{font-size:13px;min-width:0;overflow-wrap:anywhere}
[data-builder-studio] [data-timing-status]{flex:1 1 0;min-width:0;min-height:1.45em;font:400 11px/1.45 var(--a-font);color:var(--a-muted);text-align:right}
@media(max-width:900px){[data-builder-studio] [data-timing-status]{order:1;flex-basis:100%;text-align:left}[data-builder-studio] [data-timing-name]{flex:1 1 0}}
[data-builder-studio][data-timing-view] :is(.studio-topbar,.studio-cell-library,[data-studio-module=play]>:not([data-play-status])){display:none}
@media(min-width:901px){
 [data-builder-studio][data-timing-view] .builder-grid{grid-template-columns:minmax(0,1fr) 300px}
 [data-builder-studio][data-timing-view] .studio-cell-inspector{order:-1;border-left:0;border-right:1px solid var(--a-line)}
 [data-builder-studio][data-timing-view] .studio-cell-canvas{width:262px}
}`;

/** Runs inside the Studio island (studio/workspace.ts): its functions, state and inspectorApi are in reach. ES5. */
export const sectionViewScript = String.raw`
(function () {
  var shell = document.querySelector('[data-builder-studio]');
  if (!shell) return;
  function one(selector) { return shell.querySelector(selector); }
  function all(selector, fn) { Array.prototype.forEach.call(shell.querySelectorAll(selector), fn); }
  var panel = one('[data-insp-entry="section-settings"]');
  if (!panel) return;
  var studio = inspectorApi.studio;
  var root = one('[data-insp-root]');
  var notice = one('[data-insp-live-notice]');
  var timeline = one('[data-screen-timeline]');
  var timingTab = panel.querySelector('[data-insp-tab="Timing"]');
  var bar = one('[data-timing-bar]');
  var save = document.getElementById('lg-section-save');

  // --- the Show when tab as the prototype draws it: one box per rule; "Required when" opens its fields from its box
  all('[data-rules-add-condition],[data-rules-add-row],[data-reqcond-add-row],[data-continuecond-add-row]', function (button) { button.textContent = '+ Condition'; });
  var required = one('[data-reqcond-wrap]'), requiredBox = one('[data-reqcond-sentence]');
  function openRequired(open) {
    required[open ? 'removeAttribute' : 'setAttribute']('data-reqcond-closed', '');
    requiredBox.setAttribute('aria-expanded', String(open));
  }
  root.addEventListener('click', function (event) {
    var add = event.target.closest('[data-insp-rule-summary]') && one('[data-rules-add-condition]');
    if (add && !add.hidden) add.click();
  });
  if (required && requiredBox) {
    requiredBox.setAttribute('role', 'button');
    requiredBox.tabIndex = 0;
    openRequired(false);
    requiredBox.addEventListener('click', function () { openRequired(required.hasAttribute('data-reqcond-closed')); });
    requiredBox.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      openRequired(required.hasAttribute('data-reqcond-closed'));
    });
    studio.on('select', function () { openRequired(false); });
  }

  // --- opening the Section view, on a tab and at a part's row
  function openSection(tab, partId) {
    var record = sectionProvider.read();
    var row = one('[data-outline-current-section]');
    if (panel.hidden && row) row.click();
    if (panel.hidden && record) inspectorApi.populate('section-settings', record, { owner: 'section' });
    var button = panel.querySelector('[data-insp-tab-btn="' + tab + '"]');
    if (panel.hidden || !button) return false;
    button.click();
    var ref = partId && findRef(partId);
    if (ref) {
      drawTimeline(ref.node);
      var line = timeline && timeline.querySelector('[aria-current="true"]') || timeline;
      if (line && line.scrollIntoView) line.scrollIntoView({ block: 'center' });
    }
    return true;
  }
  // Save sends the value a part's panel still holds, whatever the Section's own field says: that panel is the place to correct it.
  function revealWaiting(key) {
    var waiting = inspectorApi.changes().filter(function (change) { return change.path === key; })[0];
    var field = waiting && one('[data-insp-control="' + waiting.control + '"] [data-insp-input]');
    var home = field && field.closest('[data-insp-entry]');
    if (!home) return false;
    var entry = home.getAttribute('data-insp-entry'), opening;
    if (home.hidden) {
      var part = /^part-(sub)?headline$/.test(entry) && findBoundNode(key === 'subheadline_text' ? 'section_subheadline' : 'section_headline');
      if (part) studio.select(part.question_id);
      else if (entry === 'fn-outline') inspectorApi.openView(entry, studio.selected() || {}, { owner: 'part' });
      else if (entry === 'part-popup') inspectorApi.openView(entry, sectionProvider.read(), { owner: 'section' });
      else if (entry === 'part-exit-offer') opening = inspectorApi.openPopupRule(null);
      else return false;
    }
    Promise.resolve(opening).then(function () {
      var tab = field.closest('[data-insp-tab]');
      if (tab && tab.hidden) home.querySelector('[data-insp-tab-btn="' + tab.getAttribute('data-insp-tab') + '"]').click();
      field.focus();
    });
    return true;
  }
  // A field that a message, a link or a failed save points at must be in sight.
  function revealField(input) {
    if (!input || !panel.contains(input)) return false;
    var funnel = one('[data-funnel-panel]');
    if (funnel && !funnel.hidden) funnel.querySelector('[data-panel-close]').click();
    if (revealWaiting(input.name)) return true;
    var tab = input.closest('[data-insp-tab]');
    openSection(tab ? tab.getAttribute('data-insp-tab') : 'Content');
    input.focus();
    return true;
  }
  window.__studio = window.__studio || {};
  window.__studio.openSection = openSection;
  window.__studio.revealField = revealField;

  // --- the timeline and each part's "Starts … › Timing" line
  var groups = window.__LG_STUDIO_DYN__ && window.__LG_STUDIO_DYN__._groups;
  var timing = groups && groups.motion_timeline;
  if (timeline && !timing) timeline.hidden = true;
  function drawTimeline(node) {
    var reveal = state.dyn && state.dyn.reveal;
    timingTab[!!(reveal && reveal.reveal === 'one_by_one') ? 'setAttribute' : 'removeAttribute']('data-one-by-one', '');
    if (timing && timeline) timing.populate(node, timeline);
  }
  function startWords(node) {
    var motion = node && node.props && node.props.dyn && node.props.dyn.motion || {};
    var wait = typeof motion.delay_s === 'number' && motion.delay_s > 0 ? motion.delay_s + ' s ' : '';
    if (motion.start === 'scroll') return 'on scroll';
    if (motion.start === 'after_prev') return wait + 'after the previous part';
    return wait ? wait + 'after the screen' : 'with the screen';
  }
  function isHidden(node) { return !!(node && node.props && node.props.dyn && node.props.dyn.hidden === true); }
  function hiddenNote(el) { return el.closest('[data-insp-tab]').querySelector('[data-part-hidden-note]'); }
  all('[data-part-hidden] input', function (box) {
    // It writes the part at once, as one Undo step. The panel must not take the switch for a setting of its own.
    box.addEventListener('input', function (event) { event.stopPropagation(); });
    box.addEventListener('change', function (event) {
      event.stopPropagation();
      var node = selectedNode(), hide = box.checked;
      if (!node || isHidden(node) === hide) return;
      if (hide && inspectorApi.onlyWayOn(node)) {
        box.checked = false;
        hiddenNote(box).hidden = false;
        return;
      }
      if (inspectorApi.collect(node).changed) inspectorApi.select(node); // edits still in the panel go into the part first (swapType)
      if (hide) ensureObj(ensureObj(node, 'props'), 'dyn').hidden = true;
      else {
        delete node.props.dyn.hidden;
        cleanupEmpty(node.props, 'dyn');
        cleanupEmpty(node, 'props');
      }
      afterModelChange();
    });
  });
  function refresh() {
    var node = selectedNode();
    drawTimeline(node);
    all('[data-part-timing]', function (link) {
      if (link.closest('[data-insp-entry]').hidden) return;
      link.hidden = !node;
      link.textContent = 'Starts ' + startWords(node) + ' › Timing';
    });
    all('[data-part-hidden]', function (row) {
      if (row.closest('[data-insp-entry]').hidden) return;
      row.hidden = !node;
      row.querySelector('input').checked = isHidden(node);
      hiddenNote(row).hidden = true;
    });
    // The section's own list says when a shown title is taken off the screen, and puts it back.
    all('[data-bound-toggle]', function (box) {
      var bind = box.getAttribute('data-bound-toggle');
      box.checked = findBoundNode(bind) !== null;
      if (box.checked) delete switchedOff[bind];
    });
  }
  // "Show" off keeps the part, so that on puts back the same part: in its card or group, after the part it stood after.
  var switchedOff = {};
  function switchOff(bind, node) {
    var ref = findRef(node.question_id);
    switchedOff[bind] = { node: node, parent: ref.parent && ref.parent.question_id,
      before: ref.list.slice(0, ref.index).map(function (item) { return item.question_id; }) };
    removeNode(node.question_id);
  }
  function switchOn(kept) {
    var parent = kept.parent && findRef(kept.parent), list = parent ? parent.node.children || (parent.node.children = []) : state.content.components;
    var at = list.length;
    while (at > 0 && kept.before.indexOf(list[at - 1].question_id) === -1) at--;
    list.splice(at, 0, kept.node);
    afterModelChange();
  }
  all('[data-bound-toggle]', function (box) {
    // On click: the input event that follows redraws this list and would put the old state back first.
    box.addEventListener('click', function () {
      var bind = box.getAttribute('data-bound-toggle'), node = findBoundNode(bind);
      if (!box.checked) { if (node) switchOff(bind, node); return; }
      if (!node && switchedOff[bind]) { switchOn(switchedOff[bind]); return; }
      if (node || !insertBoundNodeAtTop(bind) || bind !== 'section_subheadline') return;
      var list = state.content.components, title = findBoundNode('section_headline');
      if (title && list[1] === title) { list.splice(0, 2, title, list[0]); afterModelChange(); }
    });
  });

  // The Must be answered switch is a pending edit until Save, so "Required when" reads the switch, not the stored part.
  if (inspectorApi.on) inspectorApi.on('changes', function () {
    var node = selectedNode(), box = one('[data-insp-entry]:not([hidden]) [data-insp-control$="/must-be-answered"] input');
    if (node && box && typeof renderConditionSentences === 'function') renderConditionSentences(Object.assign({}, node, { required: box.checked }));
  });

  // --- the full Timing view
  function mirrorSave() { one('[data-timing-save]').disabled = save.disabled; }
  function fullTiming(open) {
    if (open === shell.hasAttribute('data-timing-view')) return;
    shell[open ? 'setAttribute' : 'removeAttribute']('data-timing-view', '');
    bar.hidden = !open;
    if (!open) {
      // A played screen covers the canvas; Refresh ends Play, so parts can be picked again.
      var redraw = one('.studio-play-host') && one('[data-preview-refresh]');
      if (redraw) redraw.click();
      return;
    }
    var name = document.getElementById('lg-section-name');
    one('[data-timing-name]').textContent = name && name.value.trim() || 'New section';
    mirrorSave();
    // The view opens at its tabs and Move on, not at the link that was pressed.
    one('.studio-cell-inspector').scrollTop = 0;
    if (bar.scrollIntoView) bar.scrollIntoView();
  }
  if (window.MutationObserver) new window.MutationObserver(mirrorSave).observe(save, { attributes: true, attributeFilter: ['disabled'] });
  shell.addEventListener('click', function (event) {
    var el = event.target;
    if (el.closest('[data-part-timing]')) {
      var node = selectedNode();
      if (node) openSection('Timing', node.question_id);
    }
    if (el.closest('[data-timing-open]')) fullTiming(true);
    if (el.closest('[data-timing-close]')) { event.preventDefault(); fullTiming(false); }
    if (el.closest('[data-timing-play]')) inspectorApi.playScreen(one('[data-timing-status]'));
    if (el.closest('[data-timing-save]')) save.click();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !event.defaultPrevented) fullTiming(false);
  });

  // --- which panel is open
  function panelChanged() {
    var open = !panel.hidden;
    if (!open) fullTiming(false);
    // The "Used in …" notice stands under the heading of the Section view, and on top of every other panel.
    if (notice && root) {
      var home = open ? panel : root, before = open ? panel.querySelector('.studio-tabs') : root.firstChild;
      if (notice.parentNode !== home && home.insertBefore) home.insertBefore(notice, before);
    }
    refresh();
  }
  if (inspectorApi.on) inspectorApi.on('populate', panelChanged);
  studio.on('select', refresh);
  studio.on('change', refresh);

  // The Section is what the Studio opens on, as in the prototype; a link to one of its fields goes to that field.
  Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
    var target = window.location && /^#lg-section-\w+$/.test(window.location.hash || '') && document.getElementById(window.location.hash.slice(1));
    if (target && revealField(target)) return;
    var screens = inspectorApi.screens;
    // A check's Fix link names the Section's tab (dynamic/check/fix-links.ts). Without a part (q) it means the Section, even
    // though the Studio has picked the first question by itself.
    var search = window.location && window.location.search || '', tab = /[?&]tab=(content|timing|show%20when)(&|$)/.exec(search);
    if ((!tab || /[?&]q=/.test(search)) && (studio.selected() || !screens || screens.current() !== 'screen-settings')) return;
    openSection(!tab || tab[1] === 'content' ? 'Content' : tab[1] === 'timing' ? 'Timing' : 'Show when');
  });
}());`;
