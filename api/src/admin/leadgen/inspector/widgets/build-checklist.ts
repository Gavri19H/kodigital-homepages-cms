import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { PREFLIGHT_BLOCK_CODE_LABELS } from "../../quotes-tabs/shared";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "build-checklist";

const LEADGEN_ELIGIBILITY_REASON_LABELS: Readonly<Record<string, string>> = {
  no_active_schema: "No active fields",
  schema_validation_errors: "Check fields",
  test_untested: "Not tested",
  test_failed: "Test failed",
  endpoint_missing: "Missing live address",
  invalid_headers: "Check request headers",
  carrier_parse_missing: "Missing response rules",
  carrier_parse_invalid: "Check response rules",
} satisfies Record<LeadgenDynamicIneligibilityReason, string>;

export const CLASSIC_ELIGIBILITY_REASON_LABELS: Readonly<Record<string, string>> = {
  no_active_schema: "No active payload schema",
  schema_validation_errors: "Active payload schema has validation errors",
  test_untested: "Provider test has not been run yet",
  test_failed: "Last provider test failed",
  endpoint_missing: "No endpoint configured for the live (production) environment",
  invalid_headers: "A request header cannot resolve (empty name or missing macro/secret reference)",
  carrier_parse_missing: "Response parsing (carrier parse) is not configured",
  carrier_parse_invalid: "Response parsing (carrier parse) configuration is invalid",
};
const CLASSIC_ELIGIBILITY_REASON_LABELS: Readonly<Record<string, string>> = {
  no_active_schema: "No active payload schema",
  schema_validation_errors: "Active payload schema has validation errors",
  test_untested: "Provider test has not been run yet",
  test_failed: "Last provider test failed",
  endpoint_missing: "No endpoint configured for the live (production) environment",
  invalid_headers: "A request header cannot resolve (empty name or missing macro/secret reference)",
  carrier_parse_missing: "Response parsing (carrier parse) is not configured",
  carrier_parse_invalid: "Response parsing (carrier parse) configuration is invalid",
};

const checklist = CATALOGUE.find(entry => entry.id === "scr-build-path")!.controls
  .find(control => control.tab === "Checklist" && control.t === "list")!;
const labels = (checklist.drawn as { items: [string, string][] }).items.map(([label]) => label);

function checklistHtml(compact = false): string {
  const rows = labels.map((label, index) => {
    const name = escapeHtml(label.slice(label.indexOf(" ") + 1));
    return `<li data-checklist-step="${index}"><span class="lg-build-number">${index}</span> `
      + `<div><strong>${name}</strong><div><span data-checklist-state aria-live="polite">Checking…</span> <a data-checklist-fix="${index}" hidden>Fix ›</a></div></div>`
      + `<a aria-label="Open step ${index}, ${name}" data-checklist-open="${index}">Open step</a></li>`;
  }).join("");
  return `<section class="lg-build-checklist" aria-label="Build checklist">
<style>
.lg-build-checklist{position:relative;max-width:100%;min-width:0}
.lg-build-checklist ol{padding:0;margin:0;list-style:none}
.lg-build-checklist li{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:8px;align-items:start;padding:6px 0;border-bottom:1px solid #e4e8ef;line-height:1.35}
.lg-build-number{width:20px;height:20px;border-radius:50%;text-align:center;line-height:20px;font-size:11px;font-weight:700;color:white;background:#b8c1cf}
.lg-build-checklist ol:not([data-first-step]) [data-status="done"] .lg-build-number{background:#1f7a4f}
.lg-build-checklist [aria-current="step"] .lg-build-number{background:#1b3a5c}
.lg-build-checklist [data-checklist-state]{font-size:.875em;overflow-wrap:anywhere}
.lg-build-checklist [data-checklist-body]{max-width:30rem}
.lg-build-checklist .table-actions{margin-top:.5rem}
@media(max-width:1099px){.lg-editor-head .lg-build-checklist [data-checklist-body]{position:absolute;inset-inline-start:0;top:100%;width:min(22rem,80vw);max-height:70vh;overflow:auto;z-index:5;padding:12px;background:var(--c-bg,#fff);border:1px solid #e4e8ef;border-radius:8px}}
</style>
<button type="button" class="btn btn-secondary" data-checklist-show${compact ? "" : " hidden"} aria-expanded="false">${compact ? "Checks" : "Build checklist"}</button>
<div data-checklist-body${compact ? " hidden" : ""}><strong>Build checklist</strong><ol start="0">${rows}</ol>
<div class="table-actions"><a class="btn btn-primary" data-checklist-next>Next step ›</a>
<button type="button" class="btn btn-outline" data-checklist-hide>Hide the checklist</button></div></div></section>`;
}

// Both hosts use this island. A numeric inspector quote ID resolves to the public ID in the
// activation response. The connectors route accepts only that public ID (l11/routes.ts:70–81).
function checklistClient(inspectorV2 = true): string {
  // The classic quote golden includes the original motion links. Only that fallback emits their old query.
  const motionQuery = inspectorV2 ? `'/edit?'
      + (quote ? 'quote_id=' + encodeURIComponent(quote) + '&' : '') + (part && part.question_id
        ? 'q=' + encodeURIComponent(part.question_id) + '&tab=Animation' : 'build_step=motion')`
    : `'/edit?inspector=2'
      + (quote ? '&quote_id=' + encodeURIComponent(quote) : '') + (part && part.question_id
        ? '&q=' + encodeURIComponent(part.question_id) + '&tab=Animation' : '&build_step=motion')`;
  return `
  var unreadable = "Couldn't check — open the step";
  var blockLabels = ${jsonForScriptTag(PREFLIGHT_BLOCK_CODE_LABELS)};
  var eligibilityLabels = ${jsonForScriptTag(inspectorV2 ? LEADGEN_ELIGIBILITY_REASON_LABELS : CLASSIC_ELIGIBILITY_REASON_LABELS)};
  var tabs = {1:'builder', 2:'themes', 4:'dyn-connectors', 6:'dyn-connectors', 7:'dyn-flow', 8:'activation'};
  var targets = {4:'[data-l11-list]', 6:'[data-l11-grid]', 7:'[data-l12-test]'};

  function read(url) {
    return Promise.resolve().then(function () { return fetch(url, {credentials:'same-origin'}); })
      .then(function (response) { return response.ok ? response.json() : null; })
      .catch(function () { return null; });
  }
  function jsonIn(editor, selector) {
    var element = editor && editor.querySelector(selector);
    try { return element && JSON.parse(element.textContent); } catch (e) { return null; }
  }
  function countLabel(count, singular, plural) {
    return count + ' ' + (count === 1 ? singular : plural);
  }
  function motionLink(editor, quote, base, column, useBoard, funnel) {
    // Studio can reopen a known question_id. The board's parts use dynPartId, which can
    // name a different field. Let the destination Studio choose a real part from its own tree.
    var studio = !editor && window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
    var state = studio && studio.state && studio.state();
    var part = state && studio.selected && studio.selected();
    var data = jsonIn(editor, '#lg-quote-data') || {};
    // refreshBoard replaces its column while lg-quote-data remains the original snapshot.
    // Only a non-board A/B arm needs that snapshot's selected-variant section list.
    var placed = !useBoard && Array.isArray(data.sections) && data.sections[0];
    var chip = useBoard && column.querySelector('[data-sec-chip][data-section-public-id]');
    var sharedList = editor && editor.querySelector('[data-shared-col] [data-chip-list]');
    var shared = sharedList && sharedList.querySelector('[data-sec-chip]');
    var id = (state && state.public_id) || (chip && chip.getAttribute('data-section-public-id'))
      || (placed && placed.public_id) || (shared && shared.getAttribute('data-section-public-id'));
    if (id) return '/admin/leadgen/sections/' + encodeURIComponent(id) + ${motionQuery};
    var picker = column && column.querySelector('[data-theme-picker]');
    var preset = picker ? picker.getAttribute('data-theme-preset-id') : data.theme && data.theme.theme && data.theme.theme.theme_id;
    if (preset) return '/admin/leadgen/themes?theme=' + encodeURIComponent(preset) + '#tm-tab-motion';
    // Only a positively empty arm and shared page open the unpersisted new Section Studio.
    // Its own seed supplies a real headline for Animation (ui-section-studio.ts:813).
    var emptyArm = useBoard ? Array.isArray(funnel.pages) && funnel.pages.every(function (page) {
      return page && Array.isArray(page.slots) && !page.slots.length;
    }) : column && data.funnel_public_id === column.getAttribute('data-funnel-public-id')
      && data.selected_variant === editor.getAttribute('data-variant-public-id')
      && Array.isArray(data.sections) && !data.sections.length;
    if (quote && emptyArm && !chip && sharedList && !shared && picker && preset === '') {
      return '/admin/leadgen/sections/new?${inspectorV2 ? "" : "inspector=2&"}quote_id=' + encodeURIComponent(quote) + '&build_step=motion';
    }
    // A screen-only host opens the quote editor to resolve its own section or theme.
    return base + (editor ? '' : '?build_step=motion') + '#tab=themes';
  }
  function currentFunnel(editor) {
    var board = jsonIn(editor, '#lg-board-data');
    if (!board || !Array.isArray(board.funnels)) return null;
    var picked = String(window.location && window.location.hash || '').slice(1).split('&').find(function (item) {
      return item.indexOf('funnel=') === 0;
    });
    var selected = editor.getAttribute('data-funnel-public-id');
    // Match saveTargetFunnelPublicId in quotes-tabs/funnel.ts:1721–1729.
    return (picked && board.funnels.find(function (f) { return 'funnel=' + encodeURIComponent(f.public_id) === picked; }))
      || board.funnels.find(function (f) { return f.public_id === selected; });
  }
  function blockReason(block) {
    var fields = block.fields.map(function (field) {
      return block.code === 'offer_ineligible' ? eligibilityLabels[field] || field.replace(/_/g, ' ') : field;
    });
    return [block.section_name, block.offer_name, blockLabels[block.code] || block.code.replace(/_/g, ' ')]
      .filter(Boolean).join(' · ') + (fields.length ? ': ' + fields.join(', ') : '');
  }
  function problemStep(problem) {
    if (problem.scope === 'theme' || problem.scope === 'frame') return 2;
    if (problem.scope === 'mapping' || problem.path.indexOf('activation.rule.') === 0) return 5;
    if (['section', 'component', 'choice'].indexOf(problem.scope) !== -1) return 1;
    return 8;
  }
  function checklistView(slot) {
    var root = slot.querySelector('.lg-build-checklist');
    var rows = Array.prototype.slice.call(root.querySelectorAll('[data-checklist-step]'));
    var next = root.querySelector('[data-checklist-next]');
    var body = root.querySelector('[data-checklist-body]');
    var hide = root.querySelector('[data-checklist-hide]');
    var show = root.querySelector('[data-checklist-show]');
    var editor, requestKey, publicId, base, targetHash, currentColumn, nextStep = 1;
    var planVersion = 0, checkVersion = 0, observer;
    var destinations = [], fixes = [];

    ${inspectorV2 ? `function hasScreens() {
      return typeof window !== 'undefined' && window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.screens;
    }
    ` : ""}function tabPlace(tab, target) {
      ${inspectorV2 ? `if (tab === 'dyn-flow') return {
        href:base + (base.indexOf('?') === -1 ? '?' : '&') + 'screen=scr-test-links#tab=dyn-flow' + targetHash,
        tab:tab, target:'[data-insp-screen="scr-test-links"]'
      };
      ` : ""}return {href:base + ${inspectorV2 ? "(target === targets[6] ? (base.indexOf('?') === -1 ? '?' : '&') + 'screen=scr-event-plan' : '') + " : ""}'#tab=' + tab + targetHash, tab:tab, target:target};
    }
    function openPlace(index) {
      return fixes[index] && !fixes[index].inline ? fixes[index] : destinations[index];
    }
    function setStep(index, text, status, fix) {
      var row = rows[index];
      row.setAttribute('data-status', status);
      row.querySelector('[data-checklist-state]').textContent = text;
      fixes[index] = fix || null;
      var inline = row.querySelector('[data-checklist-fix]');
      inline.hidden = !(fix && fix.inline);
      if (inline.hidden) inline.removeAttribute('href');
      else inline.setAttribute('href', fix.href);
      row.querySelector('[data-checklist-open]').setAttribute('href', openPlace(index).href);
    }
    function suggest() {
      var pending = rows.findIndex(function (row) {
        var status = row.getAttribute('data-status');
        return status === 'open' || status === 'unknown' || status === 'loading';
      });
      nextStep = rows[0].getAttribute('data-status') === 'loading' || pending < 0 ? 1 : pending;
      if (nextStep === 1) rows[0].parentNode.setAttribute('data-first-step', '');
      else rows[0].parentNode.removeAttribute('data-first-step');
      rows.forEach(function (row, index) {
        if (index === nextStep) row.setAttribute('aria-current', 'step');
        else row.removeAttribute('aria-current');
      });
      next.setAttribute('href', openPlace(nextStep).href);
    }
    function configureLinks() {
      var quote = publicId || requestKey;
      base = quote ? '/admin/leadgen/quotes/' + encodeURIComponent(quote) + '/edit' : '/admin/leadgen/quotes';
      var funnel = currentFunnel(editor);
      var editorFunnel = editor && editor.getAttribute('data-funnel-public-id');
      var selectedArm = editor && editor.getAttribute('data-variant-public-id');
      var address = editor && window.location && window.location.href && new URL(window.location.href);
      if (selectedArm && address && address.searchParams.get('variant') === selectedArm) {
        base += '?variant=' + encodeURIComponent(selectedArm);
      }
      targetHash = funnel && funnel.public_id !== editorFunnel ? '&funnel=' + encodeURIComponent(funnel.public_id) : '';
      Object.keys(tabs).forEach(function (i) { destinations[i] = tabPlace(tabs[i], targets[i]); });
      destinations[0] = {href:'/admin/leadgen/quotes/new'};
      currentColumn = funnel && Array.prototype.find.call(editor.querySelectorAll('[data-funnel-col]'), function (col) {
        return col.getAttribute('data-funnel-public-id') === funnel.public_id;
      });
      var sameArm = funnel && funnel.settings && (funnel.public_id !== editorFunnel
        || !selectedArm || selectedArm === funnel.settings.variant_public_id);
      var motion = motionLink(editor, quote, base, currentColumn, currentColumn && sameArm, funnel);
      destinations[3] = motion === base + '#tab=themes' ? tabPlace('themes') : {href:motion};
      var split = sameArm ? funnel.settings.auction_id : slot.getAttribute('data-checklist-auction');
      if (split) destinations[5] = {href:'/admin/leadgen/auction/' + encodeURIComponent(split) + '/edit'};
      // The board settings dialog always edits its active arm. A different arm with no
      // assigned split still has its real Lead offers destination, without opening that dialog.
      else if (funnel && !sameArm) destinations[5] = {href:'/admin/leadgen/offers'};
      else {
        destinations[5] = tabPlace('builder');
        destinations[5].funnel = funnel && funnel.public_id;
        destinations[5].href = base + (base.indexOf('?') === -1 ? '?' : '&') + 'build_step=split#tab=builder' + targetHash;
      }
      rows.forEach(function (row, i) { row.querySelector('[data-checklist-open]').setAttribute('href', openPlace(i).href); });
      next.setAttribute('href', openPlace(nextStep).href);
    }
    function reveal(place) {
      if (!place) return false;
      if (place.button && place.button.isConnected !== false) { place.button.click(); return true; }
      var tab = editor && place.tab && editor.querySelector('[data-tab="' + place.tab + '"]');
      if (!tab) return false;
      // Editor hashes are restored on load. Its own tab button opens this panel in place.
      tab.click();
      if (place.funnel) {
        var options = currentColumn && currentColumn.querySelector('[data-funnel-kebab]');
        var settings = editor.querySelector('[data-menu-action="funnel-settings"]');
        if (options && settings) { options.click(); settings.click(); }
      }
      var target = place.target && editor.querySelector(place.target);
      ${inspectorV2 ? `if (place.tab === 'dyn-flow') {
        if (!hasScreens()) target = null;
        if (target && target.getAttribute('aria-pressed') !== 'true') target.click();
        if (!target) target = editor.querySelector(targets[7]);
      } else {
        var screen = place.target === targets[6] ? 'scr-event-plan' : place.target === targets[4] ? 'scr-connections' : '';
        var plan = screen && document.querySelector('[data-insp-screens] [data-insp-screen="' + screen + '"]');
        // The tab opens the screen it showed last a moment later.
        if (plan) Promise.resolve().then(function () {
          plan.click();
          var grid = editor.querySelector(place.target);
          if (grid) { grid.scrollIntoView({block:'nearest'}); grid.focus(); }
        });
      }
      for (var shut = target && target.closest('details:not([open])'); shut; shut = target.closest('details:not([open])')) shut.open = true;
      ` : ""}if (target) { target.scrollIntoView({block:'nearest'}); target.focus(); }
      return true;
    }
    root.addEventListener('click', function (event) {
      var link = event.target.closest('a');
      if (!link) return;
      configureLinks();
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      var fix = link.getAttribute('data-checklist-fix');
      var index = link === next ? nextStep : Number(link.getAttribute('data-checklist-open'));
      if (reveal(fix === null ? openPlace(index) : fixes[Number(fix)])) event.preventDefault();
    });
    root.addEventListener('focusin', function (event) {
      if (event.target.closest('a')) configureLinks();
    });
    function fixPlace(url, problem, inline) {
      if (typeof url !== 'string' || url.indexOf('/admin/leadgen/') !== 0) return null;
      if (!/^\\/admin\\/leadgen\\/quotes\\/[^/]+\\/edit$/.test(url)) return {href:url, inline:inline};
      if (!problem) return null;
      // Reuse the Publish panel's own fix button: it already knows the precise section, rule,
      // Templates or Themes destination (activation.ts:218–258,289–305).
      var reason = editor && Array.prototype.find.call(editor.querySelectorAll('[data-publish-reason]'), function (li) {
        return li.firstChild && li.firstChild.textContent === problem.message;
      });
      var button = reason && reason.querySelector('[data-publish-fix-sel]');
      var tab = (button && button.getAttribute('data-publish-fix-tab'))
        || (problem.scope === 'frame' ? 'templates' : problem.scope === 'theme' ? 'themes' : 'builder');
      var place = tabPlace(tab);
      place.button = button;
      if (button) place.target = button.getAttribute('data-publish-fix-sel');
      else if (/^activation\\.rule\\.[A-Za-z0-9_-]+$/.test(problem.path)) {
        place.target = '[data-qr-card][data-rule-public-id="' + problem.path.slice('activation.rule.'.length) + '"]';
      }
      return place;
    }
    var compact = ${inspectorV2 ? "slot.closest('[data-builder] .lg-editor-head') ? { matches: true } : " : ""}slot.closest('.lg-editor-head') && window.matchMedia && window.matchMedia('(max-width:1099px)');
${inspectorV2 ? `    // Under the funnel editor's bar each step has one short line; the reasons in full stand in its menu.
    var brief = !!slot.closest('[data-builder] .lg-editor-head');
    function missing(issues) { return countLabel(issues.length, 'thing missing', 'things missing'); }
` : ""}    function expanded(on) {
      body.hidden = !on;
      show.hidden = on && !(compact && compact.matches);
      show.setAttribute('aria-expanded', String(on));
    }
    hide.addEventListener('click', function () { expanded(false); show.focus(); });
    show.addEventListener('click', function () {
      var opening = body.hidden;
      expanded(opening);
      if (opening) { refresh(true, true); next.focus(); }
    });
    if (compact && compact.matches) expanded(false);${inspectorV2 ? `
    if (slot.closest('[data-builder] .lg-editor-head')) {
      // Let the operator leave the list open while editing. Saved steps refresh in place.
      root.addEventListener('click', function (event) {
        if (event.target.closest('a')) expanded(false);
      });
      root.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && !body.hidden) { expanded(false); show.focus(); }
      });
    }` : ""}

    function connectors(area) {
      var available = area && area.v === 1 && Array.isArray(area.connectors);
      if (available) {
        var count = area.connectors.length;
        setStep(4, count ? countLabel(count, 'connection set', 'connections set') : 'Not needed', 'done');
      } else setStep(4, unreadable, 'unknown');
      if (!area || area.v !== 1 || !Array.isArray(area.plan) || !area.plan.every(function (r) {
        return r && typeof r.moment === 'string' && Array.isArray(r.cells);
      })) {
        setStep(6, unreadable, 'unknown');
      } else {
        // The Event plan groups rows by moment. Only saved cells send (plan-script.ts:67–70,166–178).
        // A moment with no saved row has no operator instruction to send.
        var sending = new Set(), configured = new Set(), text = [];
        area.plan.forEach(function (r) { configured.add(r.moment); if (r.cells.length) sending.add(r.moment); });
        var off = configured.size - sending.size;
        if (sending.size) text.push(countLabel(sending.size, 'moment sending', 'moments sending'));
        if (off) text.push(countLabel(off, 'moment off', 'moments off'));
        setStep(6, text.join(' · ') || 'Not needed', 'done');
      }
      suggest();
    }
    function activation(result) {
      var resolved = result && typeof result.quote_id === 'string' && result.quote_id;
      var pf = resolved && result.activation_preflight;
      setStep(0, resolved ? 'done' : unreadable, resolved ? 'done' : 'unknown');
      if (!pf || typeof pf.ok !== 'boolean' || !Array.isArray(pf.blocks) || !pf.blocks.every(function (b) {
        return b && typeof b.code === 'string' && Array.isArray(b.fields)
          && b.fields.every(function (f) { return typeof f === 'string'; });
      }) || !Array.isArray(pf.problems) || !pf.problems.every(function (p) {
        return p && typeof p.path === 'string' && typeof p.message === 'string'
          && (p.severity === 'error' || p.severity === 'warning');
      })) {
        [1, 2, 3, 5, 8].forEach(function (i) { setStep(i, unreadable, 'unknown'); });
        suggest();
        return;
      }
      // These are the publish panel's own blocks, including the production offer verdict and mappings
      // (quotes-handlers.ts:7385–7477). Group findings for display without validating the saved fields.
      var findings = {1:[], 2:[], 5:[], 8:[]};
      pf.blocks.forEach(function (b) {
        var step = b.code === 'dependency_missing_field' ? 1 : 5;
        var links = b.fix_links || {};
        findings[step].push({text:blockReason(b), fix:fixPlace(links.section_mapping || links.offer_schema, null, step === 5)});
      });
      pf.problems.forEach(function (p) {
        if (p.severity === 'error') findings[problemStep(p)].push({text:p.message, fix:fixPlace(p.fix_url, p, false)});
      });
      [1, 2, 5].forEach(function (step) {
        var issues = findings[step];
        setStep(step, issues.length ? ${inspectorV2 ? "brief ? missing(issues) : " : ""}issues.map(function (r) { return r.text; }).join(' · ') : 'done',
          issues.length ? 'open' : 'done', issues.length && issues[0].fix);
      });
      setStep(3, ${inspectorV2 ? "'Optional · defaults apply'" : "'Optional · defaults apply where unset'"}, 'done');
      // quotes-tabs/activation.ts:126–146 — only blocks and error-severity problems prevent publishing.
      var blockers = [1, 2, 5].filter(function (step) { return findings[step].length; });
      if (!pf.ok || blockers.length || findings[8].length) {
        var why = blockers.length ? (blockers.length === 1 ? 'blocked by step ' : 'blocked by steps ') + blockers.join(', ') : 'Blocked';
        if (findings[8].length) why += ' · ' + ${inspectorV2 ? "(brief ? missing(findings[8]) : findings[8][0].text)" : "findings[8][0].text"};
        setStep(8, why, 'open');
      } else if (Array.isArray(result.sites) && result.sites.every(function (s) {
        return s && typeof s.activated === 'boolean' && typeof s.enabled === 'boolean';
      })) {
        var live = result.sites.some(function (s) { return s.activated && s.enabled; });
        setStep(8, live ? 'done' : 'Ready to publish', live ? 'done' : 'open');
      } else setStep(8, unreadable, 'unknown');
      suggest();
    }
    function readPlan() {
      var version = ++planVersion;
      if (!publicId) { connectors(null); return; }
      read('/api/admin/leadgen/dyn/l11/quotes/' + encodeURIComponent(publicId) + '/connectors').then(function (area) {
        if (version === planVersion) connectors(area);
      });
    }
    function refresh(check, plan) {
      if (!requestKey) { setStep(7, unreadable, 'unknown'); activation(null); connectors(null); return; }
      var needId = !publicId;
      if (plan && !needId) readPlan();
      if (!check && !needId) return;
      var version = ++checkVersion;
      read('/api/admin/leadgen/dyn/l8/quotes/' + encodeURIComponent(publicId || requestKey) + '/test-visits?summary=1').then(function (visits) {
        if (version !== checkVersion) return;
        var at = visits && visits.last_reached_offer_at;
        if (visits && at === null) setStep(7, ${inspectorV2 ? "hasScreens() ? 'No test reached an offer (7 days)' : " : ""}'No test visit reached an offer in the last 7 days', 'open');
        else if (typeof at === 'number' && isFinite(at)) {
          setStep(7, ${inspectorV2 ? "hasScreens() ? 'Offer reached ' + new Date(at * 1000).toUTCString().slice(5, 22) + ' GMT' : " : ""}'Last test visit reached an offer at ' + new Date(at * 1000).toUTCString(), 'done');
        } else setStep(7, unreadable, 'unknown');
        suggest();
      });
      read('/api/admin/leadgen/quotes/' + encodeURIComponent(publicId || requestKey) + '/activation').then(function (result) {
        if (version !== checkVersion) return;
        var pub = result && typeof result.quote_id === 'string' && result.quote_id;
        if (publicId && pub !== publicId) result = null;
        else if (pub) publicId = pub;
        configureLinks();
        activation(result);
        if (needId) readPlan();
      });
    }
    function stopWatching() {
      if (observer) observer.disconnect();
      if (document.removeEventListener) document.removeEventListener('lg:theme-autosaved', savedTheme);
    }
    function savedTheme() {
      if (root.isConnected === false) stopWatching();
      else if (!body.hidden) refresh(true, false);
    }
    function watchSaves() {
      stopWatching();
      if (!editor || typeof MutationObserver !== 'function') return;
      var preflight = editor.querySelector('#lg-preflight-panel');
      var ok = editor.querySelector('#lg-quote-ok');
      var saved = editor.querySelector('[data-l11-status]');
      // renderPreflight repaints this panel on save and on activation refusal (funnel.ts:1322,
      // 4829,4836). A frame-only save or board replacement can succeed without that repaint
      // (:1815,5195). Like the Event plan (plan-script.ts:1032), use notices only to re-read.
      document.addEventListener('lg:theme-autosaved', savedTheme);
      observer = new MutationObserver(function (records) {
        if (root.isConnected === false) { stopWatching(); return; }
        if (body.hidden) return;
        var check = records.some(function (r) {
          if (r.target === preflight) return true;
          if (r.target === ok) return /^Saved\\./.test(ok.textContent);
          return r.target === editor && Array.prototype.some.call(r.addedNodes, function (el) {
            return el.getAttribute && el.getAttribute('data-panel') === 'builder';
          });
        });
        var plan = records.some(function (r) { return r.target === saved && saved.textContent === 'Saved'; });
        if (check || plan) refresh(check, plan);
      });
      [editor, preflight, ok, saved].forEach(function (el) { if (el) observer.observe(el, {childList:true}); });
    }
    function followEditorLink() {
      if (!editor || !slot.hasAttribute('data-checklist-host') || !window.location || !window.location.href) return;
      var url = new URL(window.location.href);
      var which = url.searchParams.get('build_step');
      if (which !== 'motion' && which !== 'split') return;
      var place = destinations[which === 'motion' ? 3 : 5];
      // Keep this one-time navigation out of reloads and the Back path.
      url.searchParams.delete('build_step');
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      if (!reveal(place) && typeof window.location.replace === 'function') window.location.replace(place.href);
    }
    return function load(quote) {
      var page = document.getElementById('lg-quote-editor');
      var numeric = page && page.getAttribute('data-quote-id');
      var pub = page && page.getAttribute('data-quote-public-id');
      var host = page && (!quote || quote === numeric || quote === pub) ? page : null;
      var id = (host && pub) || quote;
      if (requestKey === id && editor === host) return;
      editor = host;
      requestKey = id;
      publicId = id && !/^\\d+$/.test(id) ? id : '';
      checkVersion++;
      planVersion++;
      fixes = [];
      configureLinks();
      rows.forEach(function (row, i) { setStep(i, 'Checking…', 'loading'); });
      suggest();
      watchSaves();
      refresh(true, true);
      followEditorLink();
    };
  }
  function mount(slot, ctx) {
    Object.keys(ctx.covered || {}).forEach(function (id) { ctx.covered[id].hidden = true; });
    if (!slot.buildChecklistLoad) slot.buildChecklistLoad = checklistView(slot);
    slot.buildChecklistLoad(ctx.quoteId == null ? '' : String(ctx.quoteId));
  }`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "9b",
  owns: [],
  source: {
    kind: "script",
    html: checklistHtml,
    get script() {
      return `${checklistClient()}
  window.__LG_INSPECTOR__.widget('build-checklist', {
    mount: mount,
    populate: function (record, slot, ctx) { mount(slot, ctx); },
    collect: function () {}
  });
  // ui-section-studio.ts:4717–4753 exposes selection and real catalogue tabs. This is only
  // for a checklist link whose source knows the section but has no Studio question_id.
  if (document.getElementById('lg-section-editor') && window.location
      && new URL(window.location.href).searchParams.get('build_step') === 'motion') {
    var openPartMotion = function () {
      var studio = window.__LG_INSPECTOR__.studio;
      if (!studio || !studio.state) return;
      var node = studio.selected();
      if (!node) {
        var state = studio.state();
        node = state && state.content && Array.isArray(state.content.components)
          && state.content.components.find(function (n) { return n && n.question_id; });
      }
      if (!node || !node.question_id) return;
      studio.select(node.question_id);
      studio.openTab('Animation');
      if (window.history && window.history.replaceState) {
        var url = new URL(window.location.href);
        url.searchParams.delete('build_step');
        url.searchParams.set('q', node.question_id);
        url.searchParams.set('tab', 'Animation');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openPartMotion, {once:true});
    else Promise.resolve().then(openPartMotion);
  }`;
    },
  },
});

// L10-30 inserts html in .lg-editor-head and appends script to the quote page's scripts.
// quoteEditorHtml has selected.auction_id, including for non-active arms omitted by the board.
export function buildChecklistHost(quotePublicId: string, selectedAuctionId?: number | null, inspectorV2 = true): { html: string; script: string } {
  const auction = typeof selectedAuctionId === "number" && Number.isSafeInteger(selectedAuctionId) && selectedAuctionId > 0
    ? ` data-checklist-auction="${selectedAuctionId}"` : "";
  return {
    html: `<div data-checklist-host="${escapeHtml(quotePublicId)}"${auction}>${checklistHtml(inspectorV2)}</div>`,
    script: `\n;(function () {${checklistClient(inspectorV2)}
  Array.prototype.forEach.call(document.querySelectorAll('[data-checklist-host]'), function (slot) {
    mount(slot, {quoteId:slot.getAttribute('data-checklist-host')});
  });
}());\n`,
  };
}
