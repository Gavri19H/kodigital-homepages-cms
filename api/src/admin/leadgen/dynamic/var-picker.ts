import { SPAN_TOKEN_RE } from "../../../public/leadgen/dynamic/shared/variables";
import { escapeHtml } from "../../templates/layout";
import { SAVE_FETCH } from "../save-fetch";
import { STUDIO_COLOR, STUDIO_RADIUS } from "../studio-tokens";
import { VALUE_NAME_SCRIPT } from "./value-names";

const dialogId = "lg-dyn-var-picker";
const pickerCss = `
#${dialogId}{box-sizing:border-box;width:calc(100% - 48px);max-width:720px;max-height:80vh;overflow:auto;margin:auto;padding:16px;background:var(--c-card,${STUDIO_COLOR.white});color:var(--c-text,${STUDIO_COLOR.ink});border:1px solid var(--c-border,${STUDIO_COLOR.linePanel});border-radius:${STUDIO_RADIUS.card}px;font:inherit}
#${dialogId}::backdrop{background:rgba(15,23,42,.45)}
#${dialogId}[open]{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;column-gap:12px}
#${dialogId} > *{grid-column:1/-1}
#${dialogId} h2{grid-area:1/1;align-self:center;margin:0;font-size:16px}
#${dialogId} [data-dyn-var-close]{grid-area:1/2}
#${dialogId} input{box-sizing:border-box;width:100%;margin-top:12px;border-radius:${STUDIO_RADIUS.control}px}
#${dialogId} p{margin:8px 0;color:var(--c-muted,${STUDIO_COLOR.muted});font-size:13px}
#${dialogId} [role="status"]:empty{margin:0}
#${dialogId} fieldset{min-width:0;margin:16px 0 0;padding:0;border:0}
#${dialogId} legend{margin-bottom:4px;padding:0;font-size:13px;font-weight:700}
#${dialogId} [data-dyn-var-list] button{box-sizing:border-box;display:flex;align-items:baseline;justify-content:space-between;gap:12px;width:100%;margin:4px 0 0;padding:8px 12px;border:1px solid var(--c-border,${STUDIO_COLOR.lineControl});border-radius:${STUDIO_RADIUS.control}px;background:var(--c-card,${STUDIO_COLOR.white});color:inherit;text-align:start;white-space:normal;overflow-wrap:anywhere}
#${dialogId} [data-dyn-var-list] button:hover{background:var(--c-surface,${STUDIO_COLOR.navyTint})}
#${dialogId} button:focus-visible{outline:2px solid var(--c-primary,${STUDIO_COLOR.navy});outline-offset:1px}
#${dialogId} .var-screen{color:var(--c-muted,${STUDIO_COLOR.muted});font-size:12px;text-align:end}
`;

export function renderVarPickerButton(targetInputId: string, quoteId?: string): string {
  const quote = quoteId === undefined ? "" : ` data-quote-id="${escapeHtml(quoteId)}"`;
  return `<button type="button" class="btn btn-secondary btn-sm" data-dyn-var-target="${escapeHtml(targetInputId)}"${quote} aria-haspopup="dialog" aria-controls="${dialogId}" aria-expanded="false">+ Variable</button>`;
}

const hiddenAnswerFilter = `          // A hidden-typing answer is always empty, except where the button says it is used.
          if (item.hidden && !active.button.hasAttribute('data-dyn-var-hidden-answers')) return false;
`;

const initialTokens = `      if (button.studioSelection && button.studioSelection.value === field.value) {
        state.start = button.studioSelection.start;
        state.end = button.studioSelection.end;
        button.studioSelection = null;
      }
      if (field.studioTokens) { state.groups = []; renderList(); }
`;
const localTokens = `      if (active.field.studioTokens) {
        var tokens = active.field.studioTokens.filter(function (token) { return token.label.toLowerCase().indexOf(query) !== -1; });
        tokens.forEach(function (token) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = token.label;
          button.addEventListener('click', function () {
            var field = active.field;
            field.setRangeText(token.value, active.start, active.end, 'end');
            closePicker();
            notifyEdit(field);
          });
          list.appendChild(button);
        });
      }
`;

const answersHeading = "'Earlier answers'";
const classicAnswersHeading = "'Answers (only from screens before this one)'";

// Some lanes append the picker before the editor version is known (including checkout).
// Swap the ASCII picker as a unit so new v2-only branches stay out of classic groups.
export function classicPickerScript(script: string): string {
  if (script.includes(VAR_PICKER_SCRIPT)) {
    return script.replace(VAR_PICKER_SCRIPT, () => CLASSIC_VAR_PICKER_SCRIPT);
  }
  // Other picker variants (e.g. search by ID) still share these fragments.
  return script.replace(hiddenAnswerFilter, "").replace(localTokens, "").replace(initialTokens, "")
    .replace(answersHeading, classicAnswersHeading);
}

// Only with shortNames: what a row shows, and the line under the search box.
const shortNameHelpers = `${VALUE_NAME_SCRIPT}    function exampleOf(item) {
      var text = item.example;
      if (item.valueType === 'text' || !/\\.\\d{3}|e/i.test(text) || !isFinite(text)) return text;
      return String(Number(Number(text).toFixed(2)));
    }
    function say(text, refused) {
      status.setAttribute('role', refused ? 'alert' : 'status');
      status.textContent = text;
    }

`;

const longRow = `          if (item.screen) {
            option.textContent = item.label;
            var screen = document.createElement('span');
            screen.className = 'var-screen';
            screen.textContent = item.screen;
            option.appendChild(screen);
            if (item.example) option.title = item.example;
          } else {
            option.textContent = item.example ? item.label + ' \\u00b7 ' + item.example : item.label;
          }
`;
const shortRow = `          option.setAttribute('data-dyn-var-id', item.id);
          var example = exampleOf(item);
          if (item.screen) {
            [['var-name', nameOf(item)], ['var-screen', item.screen]].forEach(function (part) {
              var span = document.createElement('span');
              span.className = part[0];
              span.textContent = part[1];
              option.appendChild(span);
            });
            option.title = [nameOf(item), item.screen, example].filter(Boolean).join(' \\u00b7 ');
          } else {
            option.textContent = example ? nameOf(item) + ' \\u00b7 ' + example : nameOf(item);
            option.title = option.textContent;
          }
`;

export const VALUE_LOAD_FAILED = `    function valueLoadFailed(field) {
      if (field.l1LoadNote && field.l1LoadNote.parentNode) return;
      var note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('role', 'status');
      note.style.color = '#8A5A00';
      note.textContent = 'Not loaded. Reload the page.';
      // Keep the note out of the text box's chip overlay and button pair.
      var control = field.closest('[data-insp-entry="part-text"] [data-insp-control]');
      var anchor = control || (field.l1Cover && field.l1Cover.l1Box) || field.l1Cover || field;
      while (anchor.nextElementSibling && anchor.nextElementSibling.matches('[data-l1-value-button],[data-l1-format-button],[data-dyn-var-target],[data-l1-preview-for]')) {
        anchor = anchor.nextElementSibling;
      }
      note.style.cssText += ';display:block;flex-basis:100%;grid-column:1/-1';
      anchor.insertAdjacentElement('afterend', note);
      field.l1LoadNote = note;
    }
`;

/** shortNames: the names of value-names.ts in list and search, short examples and short words.
 *  release2: what release 2 added. Off by default: the old pages (?inspector=1) keep release 1's text letter for letter. */
export function varPickerScript(searchIds = false, v2 = true, shortNames = false, release2 = shortNames): string {
  const name = shortNames ? "nameOf(item)" : "item.label";
  const heading = `active.context.sectionId && group.group === 'Answers'
          ? ${v2 ? answersHeading : classicAnswersHeading} : group.group`;
  return `(function () {
  function init() {
    if (document.getElementById('${dialogId}')) return;
    var style = document.createElement('style');
    style.textContent = ${JSON.stringify(pickerCss)};
    (document.head || document.body).appendChild(style);
    var dialog = document.createElement('dialog');
    dialog.setAttribute('id', '${dialogId}');
    dialog.setAttribute('aria-label', 'Insert a variable');
    // The classic Studio keeps its original picker. Its V2 surface is rendered before these scripts run.
    var panel = document.querySelector('[data-insp-root]');
    var classicStudio = typeof window !== 'undefined' && window.__LG_STUDIO_DYN__ && !panel;
    dialog.innerHTML = '<h2>Insert a variable</h2>' +
      '<input class="form-input" type="search" aria-label="Search values" placeholder="Search values">' +
      '<p data-dyn-var-note hidden>${shortNames ? 'Open from a funnel to pick answers.' : 'Open this section from a funnel to pick its answers'}</p>' +
      '<p role="status"></p><div data-dyn-var-list></div>' +
      (classicStudio ? '' : '<div data-dyn-var-dialog-preview></div>') +
      '<button class="btn btn-secondary btn-sm" type="button" data-dyn-var-close>Close</button>';
    document.body.appendChild(dialog);
    var search = dialog.querySelector('input');
    var note = dialog.querySelector('[data-dyn-var-note]');
    var status = dialog.querySelector('[role="status"]');
    var list = dialog.querySelector('[data-dyn-var-list]');
    var dialogPreview = dialog.querySelector('[data-dyn-var-dialog-preview]');
    var spanToken = ${SPAN_TOKEN_RE};
    var active = null;

${shortNames ? shortNameHelpers : ""}    function studioApi() {
      var inspector = typeof window !== 'undefined' && window.__LG_INSPECTOR__;
      return inspector && inspector.studio;
    }

    function quoteIdFor(button, studio) {
      var frameQuote = document.querySelector('[data-frame-pick-quote]');
      if (frameQuote && studio) return frameQuote.value;
      var id = button.getAttribute('data-quote-id');
      if (id !== null) return id;
      var owner = button.closest('[data-lg-quote-id]');
      if (owner) return owner.getAttribute('data-lg-quote-id');
      return frameQuote ? frameQuote.value : '';
    }

    function partBoundary(button, model, selected) {
      var target = button.getAttribute('data-dyn-var-target');
      var bind = target === 'lg-section-headline' ? 'section_headline' :
        target === 'lg-section-subheadline' ? 'section_subheadline' : null;
      var before = !bind && selected && selected.question_id;
      var preceding = Object.create(null);
      function visit(parts) {
        for (var i = 0; i < parts.length; i++) {
          var part = parts[i];
          if (!part) continue;
          if (bind ? part.bind === bind : before && part.question_id === before) {
            before = part.question_id;
            return true;
          }
          preceding[part.question_id ? 'id:' + part.question_id : 'key:' + part.question_key] = true;
          if (Array.isArray(part.children) && visit(part.children)) return true;
        }
        return false;
      }
      var parts = model.content && model.content.components;
      if (!Array.isArray(parts)) return { before: before };
      if (!visit(parts)) return { before: '', preceding: Object.create(null) };
      return { before: before, preceding: preceding };
    }

    function contextFor(button) {
      var studio = studioApi();
      var quoteId = quoteIdFor(button, studio);
      var model = studio && studio.state();
      var sectionId = model && model.public_id;
      var boundary;
      var query = [];
      if (quoteId) query.push('quote_id=' + encodeURIComponent(quoteId));
      if (sectionId) {
        query.push('section_id=' + encodeURIComponent(sectionId));
        boundary = partBoundary(button, model, studio.selected());
        query.push('before=' + encodeURIComponent(boundary.before || ''));
        if (quoteId) {
          var funnel = document.querySelector('[data-frame-pick-funnel]');
          var variant = document.querySelector('[data-frame-pick-variant]');
          if (funnel && funnel.value) query.push('funnel_id=' + encodeURIComponent(funnel.value));
          if (variant && variant.value) query.push('variant_id=' + encodeURIComponent(variant.value));
        }
      }
      return { url: '/api/admin/leadgen/dyn/variables' + (query.length ? '?' + query.join('&') : ''),
        quoteId: quoteId, sectionId: sectionId, newSection: model && !sectionId, preceding: boundary && boundary.preceding };
    }

    function readSpans(field) {
      try {
        var saved = field.getAttribute('data-dyn-spans');
        var spans = JSON.parse(saved === null ? '{}' : saved);
        return spans && typeof spans === 'object' && !Array.isArray(spans) ? spans : null;
      } catch (error) { return null; }
    }

    function eachSpanKey(value, visit) {
      var match;
      spanToken.lastIndex = 0;
      while ((match = spanToken.exec(value)) !== null) visit(match[1]);
    }

    function isPickOnly(field) {
      return field.readOnly && field.hasAttribute('data-dyn-pick-only');
    }

    function notifyEdit(field) {
      field.focus();
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }

${release2 ? VALUE_LOAD_FAILED : ""}    function sampleFor(field, button) {
${shortNames ? "      if (!contextFor(button).sectionId) return;\n" : ""}      if (classicStudio || field.lgDynVarSample) return field.lgDynVarSample;
      var home = document.createElement('div');
      field.insertAdjacentElement('afterend', home);${release2 ? `
      var studioField = panel && (field.hasAttribute('data-l1-variable-field') || button.hasAttribute('data-l1-value-button'));
      if (studioField) home.hidden = true;` : ""}
      var row = document.createElement('div');
      row.className = 'form-help';
      row.setAttribute('data-dyn-var-preview', '');
      row.innerHTML = '<strong>Preview</strong><div data-sample-missing>No sample visitor for this section yet</div>' +
        '<div data-sample-fields><label class="form-label">Sample visitor: <select class="form-select" aria-label="Sample visitor">' +
        '<option>Sample answers from Values</option></select></label><div>Shows: <output aria-label="Shows"></output></div>' +
        '<span data-sample-error hidden>Could not load the sample value. Reopen the picker to retry.</span></div>';
      home.appendChild(row);
      var missing = row.querySelector('[data-sample-missing]');
      var details = row.querySelector('[data-sample-fields]');
      var output = row.querySelector('output');
      var error = row.querySelector('[data-sample-error]');
      var key, previous = {}, signature, requestId = 0, pending = false;
      function refresh(picked, reload) {
        var spans = readSpans(field) || {};
        var first, changed, found = false;
        eachSpanKey(field.value, function (id) {
          if (!spans[id] || typeof spans[id].var !== 'string') return;
          if (!first) first = id;
          if (previous[id] && spans[id].format !== previous[id].format) changed = id;
          if (key === id) found = true;
        });
        key = picked || changed || (found ? key : first);
        previous = spans;
        var span = key && spans[key];
        var quote = quoteIdFor(button, studioApi());
        row.hidden = !span && (!!quote || row.parentNode !== dialogPreview);
        missing.hidden = !!quote;
        details.hidden = !quote || !span;
        var next = JSON.stringify([quote, span && span.var, span && span.format]);
        if (signature === next && (!reload || pending || !span || !quote)) return;
        signature = next;
        var current = ++requestId;
        output.textContent = '';
        output.parentNode.hidden = false;
        error.hidden = true;
        pending = !!(span && quote);
        if (!pending) return;
        fetch('/api/admin/leadgen/dyn/l1/variables/example?quote_id=' + encodeURIComponent(quote), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
          body: JSON.stringify({ ref: span.var, format: span.format })
        }).then(function (response) {
          if (!response.ok) throw new Error();
          return response.json();
        }).then(function (example) {
          if (typeof example.text !== 'string') throw new Error();
          if (current === requestId) {
            output.textContent = example.text;
            pending = false;
          }
        }).catch(function () {
          if (current !== requestId) return;
          pending = false;
          output.parentNode.hidden = true;
${release2 ? `          if (studioField) {
            valueLoadFailed(field);
            error.textContent = 'Not loaded. Reload the page.';
          }
` : ""}          error.hidden = false;
        });
      }
      // The input and change handlers can finish writing a format (e.g. a timer's default).
      function edited() { Promise.resolve().then(function () { refresh(); }); }
      field.addEventListener('input', edited);
      field.addEventListener('change', edited);
      field.lgDynVarSample = { row: row, home: home, refresh: refresh, edited: edited };
      return field.lgDynVarSample;
    }

    function renderChips(field, labels) {
      var preview = field.lgDynVarPreview;
      if (!preview) {
        var row = document.createElement('div');
        row.setAttribute('aria-label', 'Inserted variables');
        row.setAttribute('role', 'group');
        field.insertAdjacentElement('afterend', row);
        preview = { row: row };
        field.lgDynVarPreview = preview;
        field.addEventListener('input', function () { renderChips(field); });
      }
      if (labels) preview.labels = labels;
      var spans = readSpans(field);
      preview.row.textContent = '';
${release2 ? `      if (isPickOnly(field) && field.closest('[data-builder]') && /^l8-/.test(field.id)) {
        field.hidden = true;
        preview.row.className = 'form-input';
        preview.row.style.cssText = 'display:flex;align-items:center;gap:6px;height:auto;min-height:32px';
        var picked = document.createElement('span');
        picked.style.cssText = 'flex:1;min-width:0;overflow-wrap:anywhere';
        picked.textContent = field.value ? (preview.labels && preview.labels[field.value] || 'Selected value') : '';
        preview.row.appendChild(picked);
      }
      if (!field.hidden) ` : "      "}eachSpanKey(field.value, function (key) {
        var ref = spans && spans[key];
        var label = ref && preview.labels && preview.labels[ref.var];
${shortNames ? `        if (!label && preview.labels && field.closest('[data-l11-plan]')) label = 'Unavailable variable';
` : ""}        if (typeof label !== 'string') return;
        var chip = document.createElement('span');
        chip.className = 'badge';
        chip.textContent = label;
        preview.row.appendChild(chip);
      });
      if (isPickOnly(field) && !field.disabled && field.value) {
        var clear = document.createElement('button');
        clear.setAttribute('type', 'button');
        clear.setAttribute('aria-label', 'Clear variable');
        clear.setAttribute('data-dyn-var-clear', '');
        clear.className = 'btn btn-secondary btn-sm';
        clear.textContent = '\\u00d7';
        clear.addEventListener('click', function () {
          if (field.disabled || !isPickOnly(field)) return;
          field.value = '';
          field.setAttribute('data-dyn-spans', '{}');
          notifyEdit(field);
        });
        preview.row.appendChild(clear);
      }
      preview.row.hidden = !preview.row.firstChild;${shortNames ? `
      // An open or failed read can draw just the clear button. Keep the plan's
      // restored marks until this row has taken over every saved reference.
      if (field.lgDynRestoredChips && (preview.labels || !field.value)) {
        field.lgDynRestoredChips.remove();
        delete field.lgDynRestoredChips;
      }` : ""}
    }

    function updatePreview(field, groups, context) {
      var labels = Object.create(null);
      var funnelLabels = Object.create(null);${shortNames ? `
      var inPlan = field.closest('[data-l11-plan]');` : ""}
      if (context.sectionId || context.newSection) {
        var spans = readSpans(field) || {};
        var previous = field.lgDynVarPreview && field.lgDynVarPreview.labels;
        Object.keys(spans).forEach(function (key) {
          var id = spans[key] && spans[key].var;
          if (typeof id === 'string' && id.indexOf('answer:') === 0) {
            labels[id] = (previous && previous[id]) || 'Custom (kept)';
          }
        });
      }
      groups.forEach(function (group) {
        group.items.forEach(function (item) {
          // A shared section stores the same reference in every funnel. Its
          // chip can have several names until a preview funnel is chosen.
          if (context.sectionId && !context.quoteId && /^(calc|timer):/.test(item.id)) {
            var names = funnelLabels[item.id] || (funnelLabels[item.id] = []);
            if (names.indexOf(item.label) < 0) names.push(item.label);
            labels[item.id] = names.join(' / ');
          } else labels[item.id] = ${shortNames ? "nameOf(item)" : "item.label"};
        });
      });
      renderChips(field, labels);
    }

    function closePicker() {
      if (!active) return;
      var button = active.button;
      var sample = active.field.lgDynVarSample;
      if (sample) {
        sample.home.appendChild(sample.row);
        sample.edited();
      }
      button.setAttribute('aria-expanded', 'false');
      active = null;
      dialog.close();
      button.focus();
    }

    function insert(item) {
      var field = active.field;
      var start = active.start;
      var end = active.end;
      var pickOnly = isPickOnly(field);
      var spans = pickOnly ? {} : readSpans(field);
      if (!spans) {
${release2 ? `        if (field.lgDynVarSample && field.lgDynVarSample.home.hidden) { valueLoadFailed(field); return; }
` : ""}        status.textContent = 'The saved variable references could not be read.';
        return;
      }
      var n = 1;
      if (!pickOnly) {
        var used = Object.create(null);
        Object.keys(spans).forEach(function (key) { used[key] = true; });
        eachSpanKey(field.value, function (key) { used[key] = true; });
        while (used['s' + n]) n++;
      }
      var key = 's' + n;
      var token = '{{v:' + key + '}}';
      spans[key] = { var: item.id };
      if (pickOnly) field.value = token;
      else if (start === null) field.value += token;
      else field.setRangeText(token, start, end, 'end');
      field.setAttribute('data-dyn-spans', JSON.stringify(spans));
      closePicker();
      notifyEdit(field);
${release2 ? "      if (pickOnly && field.hidden) renderChips(field);\n" : ""}      if (field.lgDynVarSample) field.lgDynVarSample.refresh(key);
    }

    function renderList() {
      if (!active || !active.groups) return;
      var query = search.value.trim().toLowerCase();
      list.textContent = '';
${shortNames ? "      list.scrollTop = 0;\n" : ""}${v2 ? localTokens : ""}      active.groups.forEach(function (group) {
        if (group.group === 'This moment' && !active.button.closest('[data-l11-plan]')) return;
${shortNames ? `        var heading = ${heading};
` : ""}        var groupMatches = ${shortNames ? "heading" : "group.group"}.toLowerCase().indexOf(query) !== -1;
        var matches = group.items.filter(function (item) {
${v2 ? hiddenAnswerFilter : ""}          if (active.context.newSection && item.id.indexOf('answer:') === 0) return false;
          // A saved question may have moved below the text in the open draft.
          if (item.part && active.context.preceding && !active.context.preceding[item.part]) return false;
          return groupMatches || ${searchIds ? "item.id.toLowerCase().indexOf(query) !== -1 || " : ""}${name}.toLowerCase().indexOf(query) !== -1 ||
            (item.screen && item.screen.toLowerCase().indexOf(query) !== -1);
        });
        if (!matches.length) return;
${shortNames ? `        var folded = !query && /^(App account|This moment|Timers|Calculations)$/i.test(heading);
        var section = document.createElement(folded ? 'details' : 'fieldset');
        var legend = document.createElement(folded ? 'summary' : 'legend');` : `        var section = document.createElement('fieldset');
        var legend = document.createElement('legend');`}
        legend.textContent = ${shortNames ? "heading" : heading};
        section.appendChild(legend);
        matches.forEach(function (item) {
          var option = document.createElement('button');
          option.type = 'button';
          option.className = 'btn btn-secondary btn-sm';
${shortNames ? shortRow : longRow}          option.addEventListener('click', function () { insert(item); });
          section.appendChild(option);
        });
        list.appendChild(section);
      });
      ${shortNames ? "if (active.loaded) say(list.firstChild ? '' : 'No value found.')" : "status.textContent = list.firstChild ? '' : 'No matching variables.'"};
    }

${shortNames ? SAVE_FETCH + "\n" : ""}    function loadGroups(url) {
      return ${shortNames ? "saveFetch" : "fetch"}(url).then(function (response) {
        if (!response.ok) throw new Error('Could not load variables.');
        return response.json();
      }).then(function (data) { return data.groups; });
    }

    // Restore chips for fields that already contain saved spans. Fields in
    // the same section, part and quote share this read. Opening reads afresh.
    var initialLoads = Object.create(null);
    Array.prototype.forEach.call(document.querySelectorAll('[data-dyn-var-target]'), function (button) {
      var field = document.getElementById(button.getAttribute('data-dyn-var-target'));
      if (!field) return;
      var saved = field.hasAttribute('data-dyn-spans') && field.value.match(spanToken);
      if (saved) {
        var sample = sampleFor(field, button);
        if (sample) sample.refresh();
      }
      if (isPickOnly(field)) renderChips(field);
      if (!saved${release2 ? " && !(isPickOnly(field) && field.value && field.hidden)" : ""}) return;
      var context = contextFor(button);
      if (!initialLoads[context.url]) initialLoads[context.url] = loadGroups(context.url);
      initialLoads[context.url].then(function (groups) {
        var preview = field.lgDynVarPreview;
        if ((!preview || !preview.labels) && contextFor(button).url === context.url) updatePreview(field, groups, context);
      }, function () {});
    });

    document.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-dyn-var-target]');
      if (!button || active) return;
      var field = document.getElementById(button.getAttribute('data-dyn-var-target'));
      if (!field || (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA') || field.disabled) return;
      if (field.readOnly && !isPickOnly(field)) return;
      var sample = sampleFor(field, button);
      if (sample) {
        dialogPreview.appendChild(sample.row);
        sample.refresh();
      }
      if (field.readOnly) renderChips(field);
      var context = contextFor(button);
      var state = { button: button, field: field, start: field.selectionStart, end: field.selectionEnd, groups: null, context: context };
      active = state;
      search.value = '';
      list.textContent = '';
      note.hidden = ${shortNames ? '!context.newSection' : '!!(context.quoteId || context.sectionId)'};
      ${shortNames ? "say('Loading\\u2026')" : "status.textContent = 'Loading variables\\u2026'"};
      button.setAttribute('aria-expanded', 'true');
      dialog.showModal();
      search.focus();
${v2 ? initialTokens : ""}      var loading = loadGroups(context.url);
      // The funnel's visitor may have been edited in Values since this picker last opened.
      if (sample) sample.refresh(null, true);
      loading.then(function (groups) {
        if (active !== state) return;
        state.groups = groups;
${shortNames ? "        state.loaded = true;\n" : ""}        updatePreview(field, groups, context);
        renderList();
      }).catch(function () {
        if (active === state) ${shortNames ? "say('Values not loaded. Close, then open again.', true)" : "status.textContent = 'Could not load variables. Close and reopen to retry.'"};
      });
    });
    document.addEventListener('change', function (event) {
      if (!event.target.hasAttribute('data-frame-pick-quote')) return;
      Array.prototype.forEach.call(document.querySelectorAll('[data-dyn-var-target]'), function (button) {
        var field = document.getElementById(button.getAttribute('data-dyn-var-target'));
        if (field && field.lgDynVarSample) field.lgDynVarSample.edited();
      });
    });
    // Studio also populates text fields after the picker starts. Observe just the stored
    // span attribute so every format writer uses the same preview, including on a restored part.
    if (!classicStudio && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function (changes) {
        changes.forEach(function (change) {
          var field = change.target;
          if (field.lgDynVarSample) { field.lgDynVarSample.refresh(); return; }
          if (!field.id || !field.value || !field.value.match(spanToken)) return;
          var button = Array.prototype.find.call(document.querySelectorAll('[data-dyn-var-target]'), function (item) {
            return !item.hidden && item.getAttribute('data-dyn-var-target') === field.id;
          });
          if (button) sampleFor(field, button)${release2 ? "?" : ""}.refresh();
        });
      }).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-dyn-spans'] });
    }
    search.addEventListener('input', renderList);
    dialog.querySelector('[data-dyn-var-close]').addEventListener('click', closePicker);
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); closePicker(); });
    dialog.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); closePicker(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      var options = list.querySelectorAll('button');
      if (!options.length) return;
      var index = Array.prototype.indexOf.call(options, event.target);
      if (index < 0 && event.target !== search) return;
      event.preventDefault();
      var next = event.key === 'ArrowDown' ? Math.min(index + 1, options.length - 1) : Math.max(0, index - 1);
      options[next].focus();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
}

export const VAR_PICKER_SCRIPT = varPickerScript(false, true, false, true);
export const CLASSIC_VAR_PICKER_SCRIPT = varPickerScript(false, false);
/** The section editor's window (dynInspectorGroupsFor). ASCII, like the script it stands in for. */
export const SHORT_VAR_PICKER_SCRIPT = varPickerScript(false, true, true);
