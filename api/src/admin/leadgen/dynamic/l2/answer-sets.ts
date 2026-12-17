import { ANSWER_SET_REFS, ANSWER_SETS_KEY, groups as answerSetGroups } from "../../../../public/leadgen/dynamic/l2/answer-sets";
import type { DynInspectorGroup } from "../slots";

// F8 "When picked, set": per answer, the funnel values a pick sets (props.dyn.answer_sets). The validator
// (public l2/answer-sets.ts) owns the settable refs; this editor draws one box per ref on every answer.
// Newer-engine funnels only: a stored props.dyn turns a classic funnel's page onto the dyn engine, so the rows stay
// hidden until every funnel using this section answers dyn_engine: true (GET /funnels/:id/engine, C-37), and the
// collector writes nothing while they are hidden. X5: drawn only in the full editor (v2Only).
const REF_BOXES: Record<(typeof ANSWER_SET_REFS)[number], { label: string; hint: string; max: number; upper: boolean }> = {
  "ready:price_country": { label: "Price country", hint: "e.g. GB", max: 2, upper: true },
  "ready:visitor_country": { label: "Country", hint: "e.g. US", max: 2, upper: true },
  "ready:price_currency": { label: "Currency", hint: "e.g. EUR", max: 3, upper: true },
  "ready:price_plan": { label: "Plan", hint: "plan key", max: 60, upper: false },
  "ready:answer_label": { label: "Label", hint: "any text", max: 60, upper: false },
};
const refs = ANSWER_SET_REFS.map(ref => ({ ref, ...REF_BOXES[ref] }));
const forTypes = answerSetGroups[0]!.forTypes;

export const ANSWER_SETS_CLASSIC_NOTE = "Only on funnels that run on the newer page engine. A funnel using this screen runs on the older one.";
export const ANSWER_SETS_UNCHECKED_NOTE = "Could not check which page engine this screen’s funnels run on, so this setting is hidden.";

function html(): string {
  return `
    <p class="form-help" data-l2="sets-note" role="status" hidden></p>
    <div data-l2="sets-body" hidden>
      <div data-l2="sets-rows"></div>
      <p class="form-help">Countries take a two-letter code, currencies a three-letter one. Prices show in that currency; payment keeps the offer's own. Plan takes the plan key from the offer. Leave blank to change nothing.</p>
    </div>
    <template data-l2="sets-answer-template">
      <fieldset class="form-group">
        <legend class="form-label">"<span></span>"</legend>
      </fieldset>
    </template>
    <template data-l2="sets-field-template">
      <label class="form-label"><span></span> <input class="form-input" type="text" data-l2="sets-value" data-value="" data-var="" autocomplete="off"></label>
    </template>`;
}

const script = `
  var SET_REFS = ${JSON.stringify(refs)};
  var CLASSIC_NOTE = ${JSON.stringify(ANSWER_SETS_CLASSIC_NOTE)};
  var UNCHECKED_NOTE = ${JSON.stringify(ANSWER_SETS_UNCHECKED_NOTE)};
  var engineVerdicts = Object.create(null);

  function control(root, name) {
    return root.querySelector('[data-l2="sets-' + name + '"]');
  }

  function answers(node) {
    if (node.type !== 'TwoButtonYesNo') { return node.choices || []; }
    var props = node.props || {};
    return [{ value: 'true', label: props.yesLabel || 'Yes' }, { value: 'false', label: props.noLabel || 'No' }];
  }

  function readJson(url) {
    return fetch(url).then(function (reply) {
      if (!reply.ok) { throw new Error('The engine check was refused.'); }
      return reply.json();
    });
  }

  // 'dyn' only when every funnel using this section runs on the dyn engine. A section on no funnel has no live page
  // (C-37: no served version edits as dyn). One classic funnel = 'classic'; any failure = 'unchecked' (hidden).
  function engineVerdict() {
    var id = typeof state === 'object' && state && state.public_id;
    if (!id) { return Promise.resolve('dyn'); }
    if (engineVerdicts[id]) { return engineVerdicts[id]; }
    var api = '/api/admin/leadgen/';
    engineVerdicts[id] = readJson(api + 'sections/' + encodeURIComponent(id) + '/usage').then(function (body) {
      var rows = body && body.usage && Array.isArray(body.usage.variants) ? body.usage.variants : null;
      if (!rows) { throw new Error('Could not list the funnels using this section.'); }
      var funnels = [];
      var quotes = [];
      function add(list, value) { if (value && list.indexOf(value) === -1) { list.push(value); } }
      rows.forEach(function (row) {
        if (!row) { return; }
        if (!row.funnel_public_id && !row.quote_public_id) { throw new Error('A usage row names no funnel and no quote.'); }
        // A row with no funnel is quote-wide (the quote's shared page or settings): every funnel of that quote counts.
        if (row.funnel_public_id) { add(funnels, row.funnel_public_id); } else { add(quotes, row.quote_public_id); }
      });
      return Promise.all(quotes.map(function (quote) {
        return readJson(api + 'quotes/' + encodeURIComponent(quote) + '/funnels').then(function (body) {
          if (!body || !Array.isArray(body.items)) { throw new Error('Could not list the funnels of a quote using this section.'); }
          body.items.forEach(function (item) { add(funnels, item && item.public_id); });
        });
      })).then(function () { return funnels; });
    }).then(function (funnels) {
      return Promise.all(funnels.map(function (funnel) {
        return readJson(api + 'funnels/' + encodeURIComponent(funnel) + '/engine').then(function (reply) {
          var dyn = reply && reply.dyn_engine;
          if (dyn !== true && dyn !== false) { throw new Error('The engine check gave no answer'); }
          return dyn;
        });
      }));
    }).then(function (engines) {
      return engines.indexOf(false) === -1 ? 'dyn' : 'classic';
    }, function (error) {
      if (typeof console !== 'undefined') { console.error('Could not tell which page engine this section runs on.', error); }
      delete engineVerdicts[id];
      return 'unchecked';
    });
    return engineVerdicts[id];
  }

  function cleaned(entry, value) {
    var text = String(value || '').trim();
    return entry.upper ? text.toUpperCase() : text;
  }

  // answer value -> { ref: typed value } for the displayed boxes.
  function displayedFields(root) {
    var fields = {};
    root.querySelectorAll('[data-l2="sets-value"]').forEach(function (input) {
      var value = input.getAttribute('data-value');
      var ref = input.getAttribute('data-var');
      var entry = SET_REFS.filter(function (item) { return item.ref === ref; })[0];
      if (!entry) { return; }
      fields[value] = fields[value] || {};
      fields[value][ref] = cleaned(entry, input.value);
    });
    return fields;
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.answer_sets || {};
    var rows = control(root, 'rows');
    var answerTemplate = control(root, 'answer-template').content.querySelector('fieldset');
    var fieldTemplate = control(root, 'field-template').content.querySelector('label');
    rows.textContent = '';
    answers(node).forEach(function (answer) {
      var value = String(answer.value);
      var list = Array.isArray(saved[value]) ? saved[value] : [];
      var box = answerTemplate.cloneNode(true);
      box.querySelector('span').textContent = answer.label;
      SET_REFS.forEach(function (entry) {
        var row = list.filter(function (item) { return item && item.var === entry.ref; })[0];
        var field = fieldTemplate.cloneNode(true);
        field.querySelector('span').textContent = entry.label;
        var input = field.querySelector('input');
        input.setAttribute('data-value', value);
        input.setAttribute('data-var', entry.ref);
        input.setAttribute('maxlength', String(entry.max));
        input.setAttribute('placeholder', entry.hint);
        input.value = row && typeof row.value === 'string' ? row.value : '';
        box.appendChild(field);
      });
      rows.appendChild(box);
    });
    root.l2SetsOpened = { saved: saved, fields: displayedFields(root), edited: {} };
    root.l2SetsOpen = false;
    control(root, 'body').hidden = true;
    var note = control(root, 'note');
    note.hidden = true;
    var token = {};
    root.l2SetsToken = token;
    engineVerdict().then(function (verdict) {
      if (root.l2SetsToken !== token) { return; }
      root.l2SetsOpen = verdict === 'dyn';
      control(root, 'body').hidden = !root.l2SetsOpen;
      note.textContent = verdict === 'classic' ? CLASSIC_NOTE : verdict === 'unchecked' ? UNCHECKED_NOTE : '';
      note.hidden = root.l2SetsOpen;
    });
  }

  // The saved rows in their order with the displayed boxes applied; refs this editor does not draw are kept.
  function nextList(savedList, typed) {
    var list = [];
    var done = {};
    (Array.isArray(savedList) ? savedList : []).forEach(function (row) {
      if (!row || !Object.prototype.hasOwnProperty.call(typed, row.var)) { list.push(row); return; }
      done[row.var] = true;
      if (typed[row.var]) { list.push({ var: row.var, value: typed[row.var] }); }
    });
    SET_REFS.forEach(function (entry) {
      if (!done[entry.ref] && typed[entry.ref]) { list.push({ var: entry.ref, value: typed[entry.ref] }); }
    });
    return list;
  }

  function collect(node, root) {
    // Older-engine funnel or no answer yet: the rows are hidden and nothing is written.
    if (!root.l2SetsOpen || !root.l2SetsOpened) { return; }
    var opened = root.l2SetsOpened;
    var saved = node.props && node.props.dyn && node.props.dyn.answer_sets || {};
    var fields = displayedFields(root);
    var sets;
    // The Studio can collect again into a fresh copy of the opened node: replay only edited answers.
    Object.keys(fields).forEach(function (value) {
      var same = JSON.stringify(fields[value]) === JSON.stringify(opened.fields[value]);
      if (same && !opened.edited[value]) { return; }
      if (!same) { opened.edited[value] = true; }
      var list = same ? opened.saved[value] : nextList(saved[value], fields[value]);
      if (JSON.stringify(list || []) === JSON.stringify(saved[value] || [])) { return; }
      if (!sets) { sets = Object.assign(Object.create(null), saved); }
      if (list && list.length) { sets[value] = list; } else { delete sets[value]; }
    });
    if (!sets) { return; }
    if (Object.keys(sets).length) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.answer_sets = sets;
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.answer_sets;
    }
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(ANSWER_SETS_KEY)}, { populate: populate, collect: collect });`
  .replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: ANSWER_SETS_KEY,
  target: { kind: "component", forTypes },
  tab: "content",
  title: "When picked, set",
  html,
  script,
  // X5: the classic Studio never draws it, so its bytes do not move.
  v2Only: true,
}];
