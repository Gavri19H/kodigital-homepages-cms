// Inspector widgets of full-editor slice P09 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./p09-ids.ts, in that order.
//
// The pop-up view (outline.ts / add-part.ts openView("part-popup", section, { owner: "section" })) edits the pop-up
// SECTION. Three script widgets serve its controls, each binding naming its control in config.use:
//  - r6-p09   (owner section): answers, save-the-answer-as, + Add part, raw data, buttons layout, after-an-answer
//             screen, events it sends;
//  - r6-p09-2 (owner POPUP_RULE_OWNER): the funnel's pop-up rule whose popup is this section (Opens when, How often,
//             If another pop-up is open, Show when, Shape, Panel colour, Pauses while open). Its record provider finds
//             the rule through the opened funnel (quote_id), else through the funnels that use the section (C-9);
//  - r6-p09-3 (owner section): height (with the dragged edge), fine-tune position, saved looks, look for the whole funnel.
// Untouched controls never collect, so an untouched Save writes nothing (engine binder: only touched ids collect).
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { funnelColourCss } from "../../../../../public/leadgen/designs/colour";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../../public/leadgen/designs/theme";
import { FUNNEL_LOOK_HINT, RESET_CAPTION, USE_CAPTION } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { POPUP_PANEL_TEXT, popupPanels } from "../../../../../public/leadgen/dynamic/l7/popups-model";
import {
  HEIGHT_PX, NUDGE, POPUP_APPEAR, POPUP_BUTTON_LOOKS, POPUP_BUTTONS, POPUP_CLOSE, POPUP_HEIGHTS, POPUP_LOOK_FIELDS,
  POPUP_SPACES, POPUP_WIDTHS, popupLookCss, popupRowCss,
} from "../../../../../public/leadgen/dynamic/r6-p09/model";
import { CONDITION_EDITOR_SCRIPT } from "../../../dynamic/l7/condition-editor";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { VISITOR_RULE_FIELDS } from "../../../rule-fields-visitor";
import { RULES_BUILDER_SCRIPT } from "../../../ui-rules-builder";
import { registerInspectorWidget } from "../../adapter";
import { P09_LOOK_WIDGET, P09_RULE_WIDGET, P09_SECTION_WIDGET, POPUP_RULE_OWNER } from "./p09-ids";

// The Studio page script is sliced by its own top-level markers ("  var dataEl =", "  var saveBtn =", "  function …")
// in its tests and tools; the shared builder carries some of those lines. Indent the embedded copies with a tab so
// this widget's copy never matches a Studio marker (whitespace only; the code is unchanged).
const unmarked = (code: string) => code.replace(/\n {2}(?=(?:var|function) )/g, "\n\t");
const BUILDER = unmarked(RULES_BUILDER_SCRIPT);
const CONDITIONS = unmarked(CONDITION_EDITOR_SCRIPT);

const QUESTION_TYPES = Object.entries(COMPONENT_CATALOG)
  .filter(([, item]) => item.category === "question").map(([type]) => type);
const PANELS = [["", "Theme: Cards and pop-ups"], ...popupPanels.map(role => [role, FUNNEL_TOKEN_ROLE_LABELS[role]])];

// Panel colour as the visitor's pop-up draws it (l7/client/popup.ts): the colour and the text colour on it.
const PANEL_CSS = Object.fromEntries(popupPanels.map(role => [role,
  `background-color:${funnelColourCss(role, "var(--lg-card)")}!important;color:${funnelColourCss(POPUP_PANEL_TEXT[role])}!important`]));

// Canvas CSS fragments per stored value, built by the same function the visitor pack uses ("§" = the canvas scope).
const fragments: Record<string, Record<string, string>> = {};
const enumFields = {
  buttons: POPUP_BUTTONS, button_look: POPUP_BUTTON_LOOKS, close: POPUP_CLOSE, width: POPUP_WIDTHS, height: POPUP_HEIGHTS,
  space: POPUP_SPACES, appear: POPUP_APPEAR,
} as const;
// The canvas can wrap the card or omit it. Its content box owns both the inset and the row.
const content = ":is(§ .lg-question-card,§:not(:has(.lg-question-card)))";
for (const [field, values] of Object.entries(enumFields)) {
  const target = field === "space" ? content : "§";
  fragments[field] = Object.fromEntries(values.map(value => [value, popupLookCss(target, { [field]: value })]));
}
fragments.side_by_side = { true: popupRowCss(content) };

const STYLE = `
[data-insp-widget-slot^="r6-p09"] .r6p09-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}
[data-insp-widget-slot^="r6-p09"] table{width:100%;border-collapse:collapse;font-size:12px}
[data-insp-widget-slot^="r6-p09"] td,[data-insp-widget-slot^="r6-p09"] th{text-align:left;padding:3px 4px;border-bottom:1px solid #e5e7eb}
[data-insp-widget-slot^="r6-p09"] pre{max-height:220px;overflow:auto;font-size:11px;background:#f8fafc;padding:6px;white-space:pre-wrap}
[data-insp-widget-slot^="r6-p09"] textarea{width:100%;min-height:160px;font:11px ui-monospace,monospace}
[data-insp-widget-slot^="r6-p09"] .r6p09-edge{height:14px;border-radius:7px;background:#e2e8f0;position:relative;cursor:ew-resize;touch-action:none;margin:6px 0}
[data-insp-widget-slot^="r6-p09"] .r6p09-edge > span{position:absolute;top:0;bottom:0;width:22px;border-radius:7px;background:#1e293b}
[data-insp-widget-slot^="r6-p09"] small{color:#64748b}
`;

const script = String.raw`
  var P09 = { section: ${jsonForScriptTag(P09_SECTION_WIDGET)}, rule: ${jsonForScriptTag(P09_RULE_WIDGET)},
    look: ${jsonForScriptTag(P09_LOOK_WIDGET)}, owner: ${jsonForScriptTag(POPUP_RULE_OWNER)} };
  var questionTypes = ${jsonForScriptTag(QUESTION_TYPES)};
  var panels = ${jsonForScriptTag(PANELS)}, panelCss = ${jsonForScriptTag(PANEL_CSS)};
  var lookFields = ${jsonForScriptTag(POPUP_LOOK_FIELDS)};
  var fragments = ${jsonForScriptTag(fragments)};
  var heightPx = ${jsonForScriptTag(HEIGHT_PX)}, nudgeStep = ${NUDGE.step}, nudgeMax = ${NUDGE.max};
  var visitorFields = ${jsonForScriptTag(VISITOR_RULE_FIELDS)};
  (function () {
    if (document.head && !document.getElementById('lg-r6-p09-insp')) {
      var css = document.createElement('style');
      css.setAttribute('id', 'lg-r6-p09-insp');
      css.textContent = ${jsonForScriptTag(STYLE)};
      document.head.appendChild(css);
    }
  }());
  function p09Own(o, k) { return o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); }
  function p09Clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function p09El(parent, tag, text, cls) {
    var el = parent.appendChild(document.createElement(tag));
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function p09Button(parent, text, pressed) {
    var b = p09El(parent, 'button', text);
    b.type = 'button';
    b.className = 'btn btn-sm btn-outline';
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(!!pressed));
    return b;
  }
  function p09Chips(slot, labels, current, onPick) {
    var row = p09El(slot, 'div', undefined, 'studio-segmented lg-insp-chips r6p09-row');
    row.setAttribute('role', 'group');
    labels.forEach(function (label) {
      var b = p09Button(row, label, label === current);
      b.setAttribute('data-r6p09-option', label);
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(row.children, function (c) { c.setAttribute('aria-pressed', String(c === b)); });
        onPick(label);
      });
    });
    return row;
  }
  function p09Request(path, options) {
    // A page without fetch reports a failed read (the row's own message), never a broken panel.
    return new Promise(function (resolve) {
      resolve(fetch('/api/admin/leadgen' + path, Object.assign({ credentials: 'same-origin' }, options || {})));
    }).then(function (reply) {
      return reply.text().then(function (text) {
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (_) {}
        if (!reply.ok) throw new Error((body && body.error) || ('HTTP ' + reply.status));
        if (options && options.tagged) return { body: body, tag: reply.headers && reply.headers.get('ETag') };
        return body;
      });
    });
  }
  function p09Studio() {
    var inspector = window.__LG_INSPECTOR__;
    return inspector && inspector.studio;
  }
  function p09Section() {
    var studio = p09Studio();
    return (studio && studio.state && studio.state()) || null;
  }
  function p09Nodes() {
    var section = p09Section();
    var out = [];
    (function walk(list, parent) {
      (list || []).forEach(function (node) {
        if (!node) return;
        out.push({ node: node, parent: parent });
        walk(node.children, node);
      });
    }(section && section.content && section.content.components, null));
    return out;
  }
  function p09Question() {
    var found = p09Nodes().find(function (item) { return questionTypes.indexOf(item.node.type) !== -1; });
    return found ? found.node : null;
  }
  function p09Buttons() {
    return p09Nodes().filter(function (item) { return item.node.type === 'ContinueButton'; });
  }
  function p09Part(record) {
    var dyn = p09Own(record, 'dyn') ? record.dyn : undefined;
    return p09Own(dyn, 'popup_part') && dyn.popup_part && typeof dyn.popup_part === 'object' ? dyn.popup_part : undefined;
  }
  // Write one popup_part field on the scratch record; removes the emptied object again.
  function p09SetField(record, field, value) {
    if (value === undefined) {
      var part = p09Part(record);
      if (!part || !p09Own(part, field)) return;
      delete part[field];
      if (!Object.keys(part).length) delete record.dyn.popup_part;
      return;
    }
    if (!p09Own(record, 'dyn') || !record.dyn || typeof record.dyn !== 'object') record.dyn = {};
    if (!p09Part(record)) record.dyn.popup_part = {};
    record.dyn.popup_part[field] = p09Clone(value);
  }
  function p09Select(qid) {
    var studio = p09Studio();
    if (studio && studio.select && qid) studio.select(qid);
  }
  function labelOf(list, value) {
    var hit = list.find(function (item) { return JSON.stringify(item[1]) === JSON.stringify(value); });
    return hit ? hit[0] : null;
  }

  // --- The funnel's pop-up rule for this section (C-9 on the Sections-list path) ---
  var ruleState = { why: 'Loading the pop-up rule…', pending: null, loaded: false, record: null };
  function ruleQuotes(pid) {
    if (quote) return Promise.resolve([String(quote)]);
    return p09Request('/sections/' + encodeURIComponent(pid) + '/usage').then(function (body) {
      var seen = [];
      ((body && body.usage && body.usage.variants) || []).forEach(function (row) {
        var id = row && row.quote_id != null ? String(row.quote_id) : null;
        if (id && seen.indexOf(id) === -1) seen.push(id);
      });
      return seen;
    });
  }
  function ruleLoad() {
    var section = p09Section();
    var pid = section && section.public_id;
    if (!pid) { ruleState.why = 'Save the section first.'; return Promise.resolve(null); }
    return ruleQuotes(pid).then(function (quotes) {
      if (!quotes.length) {
        ruleState.why = 'No funnel uses this pop-up yet. Add it to a funnel in Funnel tools › Pop-ups.';
        return null;
      }
      var i = 0, first = null;
      function next() {
        if (i >= quotes.length) return first;
        var q = quotes[i++];
        return p09Request('/dyn/l7/settings?quote=' + encodeURIComponent(q)).then(function (body) {
          var rules = (body && body.rules) || [];
          var at = rules.findIndex(function (rule) { return rule && rule.popup === pid; });
          var record = { quote: q, popup: pid, funnels: quotes.length, rule: at >= 0 ? p09Clone(rules[at]) : null,
            screens: (body && body.screens) || [], questions: (body && body.questions) || [] };
          if (at >= 0) return record;
          if (!first) first = record;
          return next();
        });
      }
      return next();
    });
  }
  var ruleProvider = {
    label: 'Pop-up rule',
    get why() { return ruleState.why; },
    read: function () {
      if (ruleState.loaded) return ruleState.record;
      if (!ruleState.pending) ruleState.pending = ruleLoad().then(function (record) {
        ruleState.loaded = true;
        ruleState.pending = null;
        ruleState.record = record;
        return record;
      }, function (error) {
        ruleState.pending = null;
        ruleState.why = 'Could not load the pop-up rule. ' + (error && error.message || '');
        throw error;
      });
      return ruleState.pending;
    },
    write: function (record, paths) {
      if (!paths.length || !ruleState.record) return;
      // One save at a time, so a quick second press never meets the first one as somebody else's.
      var typed = p09Clone(record), turn = ruleTurn.then(function () { return ruleWrite(typed); });
      ruleTurn = turn.catch(function () {});
      return turn;
    }
  };
  var ruleTurn = Promise.resolve();
  function ruleWrite(record) {
    var loaded = ruleState.record, edited = record.rule;
    if (JSON.stringify(edited) === JSON.stringify(loaded.rule)) return;
    var url = '/dyn/l7/settings?quote=' + encodeURIComponent(loaded.quote);
    return p09Request(url, { tagged: true }).then(function (stored) {
      var rules = (stored.body && stored.body.rules) || [];
      // Another window saved the same setting since: say it once, the next Save counts.
      var clash = 'Someone else changed this setting. Save again to use yours.', told = false;
      if (!loaded.rule) {
        var made = rules.find(function (rule) { return rule && rule.popup === loaded.popup; });
        if (made && edited) { loaded.rule = p09Clone(made); throw new Error(clash); }
        if (edited) rules.push(edited);
      } else {
        var at = rules.findIndex(function (rule) { return rule && rule.id === loaded.rule.id && rule.popup === loaded.popup; });
        if (at < 0) throw new Error('This pop-up rule changed in another editor. Reload the page to review it.');
        var current = p09Clone(rules[at]), before = loaded.rule;
        var keys = Object.keys(before).concat(Object.keys(edited || {})).filter(function (k, n, all) { return all.indexOf(k) === n; });
        keys.forEach(function (key) {
          if (key === 'id') return;
          var after = edited && p09Own(edited, key) ? edited[key] : undefined;
          var was = p09Own(before, key) ? before[key] : undefined;
          if (JSON.stringify(after) === JSON.stringify(was)) return;
          var now = JSON.stringify(current[key]);
          if (now !== JSON.stringify(was) && now !== JSON.stringify(after)) {
            told = true;
            before[key] = p09Clone(rules[at][key]);
          }
          if (after === undefined) delete current[key];
          else current[key] = p09Clone(after);
        });
        if (told) throw new Error(clash);
        rules[at] = current;
      }
      var headers = { 'Content-Type': 'application/json' };
      if (stored.tag) headers['If-Match'] = stored.tag; // the rules may change between this read and the write
      return p09Request(url, { method: 'PUT', headers: headers, body: JSON.stringify({ rules: rules }) });
    }).then(function () {
      var kept = loaded.rule && loaded.rule.id;
      ruleState.record = p09Clone(record);
      if (kept && ruleState.record.rule) ruleState.record.rule.id = kept;
    });
  }
  records(P09.owner, ruleProvider);

  var ruleFieldRequest;
  function ruleFields(q) {
    if (!ruleFieldRequest) ruleFieldRequest = p09Request('/dyn/l12/flow?quote_id=' + encodeURIComponent(q)).then(function (body) {
      var fields = ((body && body.rule_fields) || []).slice();
      visitorFields.forEach(function (visitor) {
        if (!fields.some(function (field) { return field.internal_field === visitor.internal_field; })) fields.push(visitor);
      });
      return fields;
    }).catch(function (error) { ruleFieldRequest = null; throw error; });
    return ruleFieldRequest;
  }
  // The shared pop-up condition editor (dynamic/l7/condition-editor.ts), as the Exit offer view uses it.
  function conditionEditor(root, fields, ruleControl) {
    function button(host, text) { return p09Button(host, text); }
    if (!window.lgRulesBuilder) { ${BUILDER} }
    root.textContent = '';
    var box = p09El(root, 'div');
    box.setAttribute('id', 'lg-l7-cond');
    box.hidden = true;
    var hidden = p09El(box, 'input');
    hidden.type = 'hidden';
    hidden.setAttribute('id', 'lg-l7-cond-input');
    var fieldList = p09El(box, 'div', JSON.stringify(fields));
    fieldList.setAttribute('data-l7-cond-fields', '');
    fieldList.hidden = true;
    var mount = p09El(box, 'div');
    mount.setAttribute('data-l7-cond-mount', '');
    p09El(mount, 'div', undefined, 'lg-rb-cards');
    var doneButton = p09El(box, 'button', 'Done', 'btn btn-sm');
    doneButton.type = 'button';
    doneButton.setAttribute('data-l7-cond-done', '');
    var cancelButton = p09El(box, 'button', 'Cancel', 'btn btn-sm');
    cancelButton.type = 'button';
    cancelButton.setAttribute('data-l7-cond-cancel', '');
    ${CONDITIONS}
    return { open: openCondition, close: closeCondition, summary: conditionSummary };
  }
  var screenParts = Object.create(null);
  function partsOnScreens(ids) {
    return Promise.all(ids.map(function (id) {
      if (!screenParts[id]) screenParts[id] = p09Request('/sections/' + encodeURIComponent(id)).then(function (row) {
        var content = row && (row.content_json || row.content);
        if (typeof content === 'string') { try { content = JSON.parse(content); } catch (_) { content = null; } }
        var list = [];
        (function walk(nodes) {
          (nodes || []).forEach(function (node) { if (node) { list.push(node); walk(node.children); } });
        }(content && content.components));
        return list;
      }).catch(function () { return []; });
      return screenParts[id];
    })).then(function (lists) { return [].concat.apply([], lists); });
  }
  function typeLabel(type) {
    return String(type || 'Part').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, function (c) { return c.toUpperCase(); });
  }
  var triggerKinds = [
    ['after_answer', 'After an answer'], ['time_on_screen', 'After time on the screen'],
    ['leave', 'When the visitor tries to leave'], ['leave_pointer', 'Leaving the page (desktop)'], ['back_press', 'On Back'],
    ['timer_end', 'When a timer ends'], ['condition', 'When a rule is true'],
    ['manual', 'From a button, linked words or a revealed scratch card'], ['part_percent', 'When a part reaches N %']
  ];
  var onceChoices = [['Once per visitor', true], ['Once per screen visit', 'screen_visit'], ['Every time', false]];
  var overlapChoices = [['Wait, then open', 'wait_then_open'], ['Skip this time', 'skip_time'],
    ['Replace it (today)', 'replace'], ['Open on top (today)', 'open_top']];
  var shapeChoices = [['Theme pop-up frame', undefined], ['Card over dimmed page', 'card'], ['Sheet from bottom', 'sheet'],
    ['Full screen', 'full'], ['Sheet on phones, card on desktop', 'sheet_card'], ['Small toast', 'toast']];
  function p09RuleId() {
    return ('p' + Math.random().toString(36).slice(2, 10)).slice(0, 32);
  }

  widget(P09.rule, {
    populate: function (record, slot, ctx) {
      var use = ctx.config && ctx.config.use;
      slot.textContent = '';
      // The Exit offer view (ruling C-17b) binds Show when on the funnel's pop-up rules record (owner
      // quote-area:popups, { rules }) at the open rule row; the Pop-up view binds the { rule, quote } record.
      var atRow = !!record && Array.isArray(record.rules) && typeof ctx.row === 'number';
      var opened = atRow ? record.rules[ctx.row] : record && record.rule;
      var view = { use: use, rule: opened ? p09Clone(opened) : null, edited: false, row: atRow ? ctx.row : undefined };
      slot.p09 = view;
      if (!record) return;
      var ruleQuote = record.quote || quote || window.__LG_INSPECTOR__.popupsQuote;
      function changed() { view.edited = true; onInput(ctx.controlId); }
      var funnelNote = record.funnels > 1 && !quote ? 'The rule in the first of ' + record.funnels + ' funnels that use this pop-up.' : '';
      if (!view.rule) {
        if (use !== 'trigger') { p09El(slot, 'small', 'No pop-up rule opens this pop-up yet. Set it in “Opens when”.'); return; }
        p09El(slot, 'small', 'No pop-up rule opens this pop-up yet.');
        var add = p09Button(slot, 'Add a pop-up rule for this pop-up');
        add.addEventListener('click', function () {
          view.rule = { id: p09RuleId(), popup: record.popup, trigger: { kind: 'manual' }, where: [], once: true };
          changed();
          drawTrigger();
        });
        return;
      }
      var rule = view.rule;
      if (use === 'shape') {
        p09Chips(slot, shapeChoices.map(function (c) { return c[0]; }), labelOf(shapeChoices, rule.shape) || 'Custom (kept)', function (label) {
          var value = shapeChoices.find(function (c) { return c[0] === label; })[1];
          if (value === undefined) delete rule.shape; else rule.shape = value;
          changed();
        });
      } else if (use === 'panel') {
        var select = p09El(slot, 'select', undefined, 'form-select');
        select.setAttribute('aria-label', 'Panel colour');
        panels.forEach(function (item) { p09El(select, 'option', item[1]).value = item[0]; });
        select.setAttribute('data-insp-colour-pick', '');
        setColour(select, rule.panel || '');
        colourTools(select);
        select.addEventListener('change', function () {
          if (select.value) rule.panel = select.value; else delete rule.panel;
          changed();
        });
      } else if (use === 'once') {
        var once = p09Own(rule, 'once') ? rule.once : true;
        p09Chips(slot, onceChoices.map(function (c) { return c[0]; }), labelOf(onceChoices, once), function (label) {
          rule.once = onceChoices.find(function (c) { return c[0] === label; })[1];
          changed();
        });
      } else if (use === 'overlap') {
        var picked = p09Own(rule, 'if_another_open') ? labelOf(overlapChoices, rule.if_another_open) : null;
        p09Chips(slot, overlapChoices.map(function (c) { return c[0]; }), picked, function (label) {
          rule.if_another_open = overlapChoices.find(function (c) { return c[0] === label; })[1];
          changed();
        });
        if (!picked) p09El(slot, 'small', 'Saved before this setting: keeps today’s behaviour until you pick one.');
      } else if (use === 'show-when') {
        var summary = p09El(slot, 'output', rule.show_when === undefined ? 'Always' : 'Saved condition');
        var row = p09El(slot, 'div', undefined, 'r6p09-row');
        var setOnly = p09Button(row, 'Set condition'), clear = p09Button(row, 'Clear condition');
        setOnly.setAttribute('data-l7-show-set', '');
        clear.hidden = rule.show_when === undefined;
        var drawer = p09El(slot, 'div'), editor, fieldsLoad;
        function loadEditor() {
          if (!fieldsLoad) fieldsLoad = ruleFields(ruleQuote).then(function (fields) {
            if (slot.p09 !== view) return null;
            editor = conditionEditor(drawer, fields, function () { return setOnly; });
            if (rule.show_when !== undefined) summary.textContent = editor.summary(rule.show_when);
            return editor;
          });
          return fieldsLoad;
        }
        function openEditor() {
          drawer.removeAttribute('role');
          editor.open(rule, function () {
            changed();
            clear.hidden = rule.show_when === undefined;
            summary.textContent = rule.show_when === undefined ? 'Always' : editor.summary(rule.show_when);
          }, 'show');
        }
        // The Exit offer view (rule row) opens with no request at all (fbc-1-exit-offer-addressing): its condition
        // fields load on "Set condition".
        if (!atRow) loadEditor().catch(function () {});
        setOnly.addEventListener('click', function () {
          if (editor) { openEditor(); return; }
          if (!atRow) { drawer.setAttribute('role', 'alert'); drawer.textContent = 'Could not load the answers for conditions. Try again.'; return; }
          loadEditor().then(function (loaded) { if (loaded) openEditor(); }, function () {
            fieldsLoad = null;
            drawer.setAttribute('role', 'alert'); drawer.textContent = 'Could not load the answers for conditions. Try again.';
          });
        });
        clear.addEventListener('click', function () {
          if (editor) editor.close();
          delete rule.show_when;
          clear.hidden = true;
          summary.textContent = 'Always';
          changed();
        });
      } else if (use === 'pauses') {
        var out = p09El(slot, 'output', 'Nothing on its screen');
        out.setAttribute('data-r6p09-pauses', '');
        var trigger = rule.trigger || {};
        if (trigger.kind === 'part_percent' && trigger.part) {
          var waitScreens = rule.where && rule.where.length ? rule.where : record.screens.map(function (s) { return s.section_public_id; });
          partsOnScreens(waitScreens).then(function (parts) {
            if (slot.p09 !== view) return;
            var part = parts.find(function (p) { return p.question_id === trigger.part; });
            if (!part) { out.textContent = 'The part it waits for (' + trigger.part + ')'; return; }
            var keeps = part.props && part.props.pause_for_popup === false;
            out.textContent = keeps ? 'Nothing: ' + typeLabel(part.type) + ' keeps moving' : typeLabel(part.type);
          });
        } else if (trigger.kind === 'timer_end') out.textContent = 'Nothing: the timer that opened it has ended';
        p09El(slot, 'small', ' · read-only · set on that part (“Pause while a pop-up is open”)');
      } else if (use === 'trigger') {
        drawTrigger();
      }

      function drawTrigger() {
        slot.textContent = '';
        rule = view.rule;
        var trig = rule.trigger || (rule.trigger = { kind: 'manual' });
        var select = p09El(slot, 'select', undefined, 'form-select');
        select.setAttribute('aria-label', 'Opens when');
        if (!triggerKinds.some(function (k) { return k[0] === trig.kind; })) {
          var kept = p09El(select, 'option', 'Custom (kept)'); kept.value = trig.kind; kept.disabled = true;
        }
        triggerKinds.forEach(function (k) { p09El(select, 'option', k[1]).value = k[0]; });
        select.value = trig.kind;
        var params = p09El(slot, 'div', undefined, 'r6p09-row');
        select.addEventListener('change', function () {
          rule.trigger = { kind: select.value };
          changed();
          drawTrigger();
        });
        if (trig.kind === 'time_on_screen') {
          var seconds = p09El(params, 'input', undefined, 'form-input');
          seconds.type = 'number'; seconds.min = '1'; seconds.max = '600';
          seconds.setAttribute('aria-label', 'Seconds on the screen');
          seconds.value = trig.seconds === undefined ? '' : String(trig.seconds);
          p09El(params, 'small', 's (1 to 600)');
          seconds.addEventListener('input', function () {
            if (seconds.value === '') delete trig.seconds; else trig.seconds = Number(seconds.value);
            changed();
          });
        } else if (trig.kind === 'after_answer') {
          var question = p09El(params, 'select', undefined, 'form-select');
          question.setAttribute('data-entry-list', '');
          question.setAttribute('aria-label', 'Question');
          p09El(question, 'option', 'Any answer').value = '';
          record.questions.forEach(function (q) { p09El(question, 'option', q.label).value = q.question_key; });
          if (trig.question && !record.questions.some(function (q) { return q.question_key === trig.question; })) {
            var keptQ = p09El(question, 'option', 'Custom (kept)'); keptQ.value = trig.question; keptQ.disabled = true;
          }
          question.value = trig.question || '';
          var answer = p09El(params, 'input', undefined, 'form-input');
          answer.setAttribute('aria-label', 'Answer value');
          answer.placeholder = 'Any value';
          answer.value = trig.value === undefined ? '' : String(trig.value);
          question.addEventListener('change', function () {
            if (question.value) trig.question = question.value; else delete trig.question;
            changed();
          });
          answer.addEventListener('input', function () {
            if (answer.value === '') delete trig.value; else trig.value = answer.value;
            changed();
          });
        } else if (trig.kind === 'timer_end') {
          var timer = p09El(params, 'select', undefined, 'form-select');
          timer.setAttribute('data-entry-list', '');
          timer.setAttribute('aria-label', 'Timer');
          p09El(timer, 'option', 'Loading timers…').value = '';
          timer.disabled = true;
          p09Request('/dyn/variables?quote_id=' + encodeURIComponent(record.quote)).then(function (body) {
            if (slot.p09 !== view) return;
            timer.textContent = '';
            p09El(timer, 'option', 'Choose a timer').value = '';
            var found = false;
            ((body && body.groups) || []).forEach(function (group) { (group.items || []).forEach(function (item) {
              if (String(item.id).indexOf('timer:') !== 0) return;
              p09El(timer, 'option', item.label).value = item.id;
              if (item.id === trig.timer) found = true;
            }); });
            if (trig.timer && !found) { var keptT = p09El(timer, 'option', 'Custom (kept)'); keptT.value = trig.timer; keptT.disabled = true; }
            timer.value = trig.timer || '';
            timer.disabled = false;
          }).catch(function () { timer.firstChild.textContent = 'Could not load timers'; });
          timer.addEventListener('change', function () { trig.timer = timer.value; changed(); });
        } else if (trig.kind === 'part_percent') {
          var part = p09El(params, 'select', undefined, 'form-select');
          part.setAttribute('data-entry-list', '');
          part.setAttribute('aria-label', 'Part');
          p09El(part, 'option', 'Loading parts…').value = trig.part || '';
          var percent = p09El(params, 'input', undefined, 'form-input');
          percent.type = 'number'; percent.min = '1'; percent.max = '99';
          percent.setAttribute('aria-label', 'Percent');
          percent.value = trig.percent === undefined ? '' : String(trig.percent);
          p09El(params, 'small', '%');
          var screens = rule.where && rule.where.length ? rule.where : record.screens.map(function (s) { return s.section_public_id; });
          partsOnScreens(screens).then(function (parts) {
            if (slot.p09 !== view) return;
            part.textContent = '';
            p09El(part, 'option', 'Choose a part').value = '';
            parts.forEach(function (p) { if (p.question_id) p09El(part, 'option', typeLabel(p.type) + ' · ' + p.question_id).value = p.question_id; });
            if (trig.part && !parts.some(function (p) { return p.question_id === trig.part; })) {
              var keptP = p09El(part, 'option', 'Custom (kept)'); keptP.value = trig.part; keptP.disabled = true;
            }
            part.value = trig.part || '';
          });
          part.addEventListener('change', function () { trig.part = part.value; changed(); });
          percent.addEventListener('input', function () {
            if (percent.value === '') delete trig.percent; else trig.percent = Number(percent.value);
            changed();
          });
        } else if (trig.kind === 'condition') {
          var condSummary = p09El(params, 'output', trig.condition ? 'Saved condition' : 'No condition yet');
          var setTrigger = p09Button(params, 'Set condition');
          setTrigger.setAttribute('data-l7-trigger-set', '');
          var condDrawer = p09El(slot, 'div'), condEditor;
          ruleFields(record.quote).then(function (fields) {
            if (slot.p09 !== view) return;
            condEditor = conditionEditor(condDrawer, fields, function () { return setTrigger; });
            if (trig.condition) condSummary.textContent = condEditor.summary(trig.condition);
          }).catch(function () {});
          setTrigger.addEventListener('click', function () {
            if (!condEditor) { condDrawer.setAttribute('role', 'alert'); condDrawer.textContent = 'Could not load the answers for conditions. Try again.'; return; }
            condDrawer.removeAttribute('role');
            condEditor.open(rule, function () {
              changed();
              condSummary.textContent = rule.trigger.condition ? condEditor.summary(rule.trigger.condition) : 'No condition yet';
            }, 'trigger');
          });
        }
        if (funnelNote) p09El(slot, 'small', funnelNote);
      }
    },
    collect: function (record, slot) {
      var view = slot.p09;
      if (!view || !view.edited || !record) return;
      var rule = view.rule, use = view.use;
      if (use === 'trigger') {
        var t = rule && rule.trigger;
        if (t && ((t.kind === 'time_on_screen' && !(t.seconds >= 1 && t.seconds <= 600)) ||
            (t.kind === 'timer_end' && !t.timer) || (t.kind === 'condition' && !t.condition) ||
            (t.kind === 'part_percent' && (!t.part || !(t.percent >= 1 && t.percent <= 99 && t.percent % 1 === 0))))) {
          throw saveError(slot, 'Opens when', 'Choose the timer, condition, part or time for this trigger.');
        }
        if (!record.rule) record.rule = p09Clone(rule);
        else record.rule.trigger = p09Clone(rule.trigger);
      } else if (rule) {
        var target = view.row !== undefined ? record.rules && record.rules[view.row] : record.rule;
        var key = { shape: 'shape', panel: 'panel', once: 'once', overlap: 'if_another_open', 'show-when': 'show_when' }[use];
        if (!key || !target) return;
        if (p09Own(rule, key)) target[key] = p09Clone(rule[key]);
        else delete target[key];
      }
      collectedField(slot);
    }
  });

  // --- The pop-up section's own content and behaviour ---
  readonly('r6-p09:popup-id', function () {
    var section = p09Section();
    return section && section.public_id ? section.public_id : 'Saved with the section';
  });
  function builtButtons() {
    var question = p09Question();
    var sideBySide = p09Buttons().some(function (item) {
      return item.parent && item.parent.type === 'Columns' &&
        (item.parent.children || []).filter(function (c) { return c && c.type === 'ContinueButton'; }).length > 1;
    });
    var columns = question && question.design_overrides && question.design_overrides.columns;
    return sideBySide || columns > 1 ? 'row' : 'stacked';
  }
  function screenChoices() {
    return Promise.resolve(ruleProvider.read()).then(function (record) { return record ? record.screens : null; });
  }
  widget(P09.section, {
    populate: function (record, slot, ctx) {
      var use = ctx.config && ctx.config.use;
      var view = { use: use, edited: false };
      slot.p09 = view;
      slot.textContent = '';
      function changed() { view.edited = true; onInput(ctx.controlId); }
      var question = p09Question();
      var part = p09Part(record) || {};
      if (use === 'answers') {
        var table = p09El(slot, 'table');
        var head = p09El(p09El(table, 'thead'), 'tr');
        p09El(head, 'th', 'Button'); p09El(head, 'th', 'Saved as');
        var body = p09El(table, 'tbody');
        var rows = [];
        if (question && question.props && Array.isArray(question.props.choices)) {
          question.props.choices.forEach(function (choice) {
            rows.push([choice && (choice.label || choice.text) || '', choice && choice.value != null ? String(choice.value) : '', question.question_id]);
          });
        } else {
          p09Buttons().forEach(function (item) {
            rows.push([(item.node.props && item.node.props.label) || 'Button', item.node.question_key || '—', item.node.question_id]);
          });
        }
        rows.forEach(function (row) {
          var tr = p09El(body, 'tr');
          var edit = p09El(p09El(tr, 'td'), 'button', row[0], 'btn btn-sm btn-ghost');
          edit.type = 'button';
          edit.setAttribute('data-r6p09-answer', row[2]);
          edit.addEventListener('click', function () { p09Select(row[2]); });
          p09El(tr, 'td', row[1]);
        });
        if (!rows.length) p09El(slot, 'small', 'No answers yet.');
        var add = p09Button(slot, '+ Add answer');
        add.addEventListener('click', function () {
          var studio = p09Studio();
          var buttons = p09Buttons();
          if (question) p09Select(question.question_id);
          else if (buttons.length && studio && studio.duplicate) studio.duplicate(buttons[buttons.length - 1].node.question_id);
          else p09AddPart();
        });
      } else if (use === 'save-as') {
        var key = question ? (question.question_key || question.internal_field || '') : '';
        var line = p09El(slot, 'div', undefined, 'r6p09-row');
        var out = p09El(line, 'output', key || (question ? 'Not named yet' : 'No question part: the buttons only close the pop-up'));
        out.setAttribute('data-r6p09-save-as', '');
        if (question) {
          p09Button(line, 'Edit').addEventListener('click', function () { p09Select(question.question_id); });
        }
      } else if (use === 'add-part') {
        p09Button(slot, '+ Add part').addEventListener('click', p09AddPart);
      } else if (use === 'raw') {
        var buttons = p09El(slot, 'div', undefined, 'r6p09-row');
        var viewB = p09Button(buttons, 'View'), editB = p09Button(buttons, 'Edit raw data…');
        var pane = p09El(slot, 'div');
        viewB.addEventListener('click', function () {
          pane.textContent = '';
          p09El(pane, 'pre', JSON.stringify({ display_mode: record.display_mode || 'popup', popup_part: p09Part(record) || {} }, null, 2));
        });
        editB.addEventListener('click', function () {
          if (!window.confirm('Raw data skips the checks of each control. Edit it anyway? It is checked again before saving.')) return;
          pane.textContent = '';
          var area = p09El(pane, 'textarea');
          area.setAttribute('aria-label', 'Raw pop-up settings');
          area.value = JSON.stringify(p09Part(record) || {}, null, 2);
          var apply = p09Button(pane, 'Apply');
          var error = p09El(pane, 'p', '', 'alert alert-error');
          error.hidden = true;
          apply.addEventListener('click', function () {
            var parsed;
            try { parsed = JSON.parse(area.value); } catch (_) { parsed = undefined; }
            var allowed = lookFields.concat(['go_to', 'name']);
            var bad = !parsed || typeof parsed !== 'object' || Array.isArray(parsed) ? 'Enter one JSON object.' :
              Object.keys(parsed).filter(function (k) { return allowed.indexOf(k) === -1; }).map(function (k) { return 'Unknown setting "' + k + '".'; })[0];
            error.hidden = !bad;
            error.textContent = bad || '';
            if (bad) return;
            view.raw = parsed;
            changed();
          });
        });
      } else if (use === 'buttons') {
        var stored = part.buttons;
        view.value = stored;
        p09Chips(slot, ['Stacked', 'Side by side'], (stored || builtButtons()) === 'row' ? 'Side by side' : 'Stacked', function (label) {
          var next = label === 'Side by side' ? 'row' : 'stacked';
          // Picking what the parts already draw keeps the field absent.
          view.value = !stored && next === builtButtons() ? undefined : next;
          changed();
        });
      } else if (use === 'after') {
        var go = part.go_to;
        view.value = go;
        var screen = document.createElement('select');
        p09Chips(slot, ['Close and carry on', 'Go to a screen'], go ? 'Go to a screen' : 'Close and carry on', function (label) {
          screen.hidden = label !== 'Go to a screen';
          view.value = label === 'Go to a screen' ? (screen.value || null) : undefined;
          changed();
        });
        slot.appendChild(screen);
        screen.className = 'form-select';
        screen.setAttribute('aria-label', 'Screen to go to');
        screen.hidden = !go;
        p09El(screen, 'option', 'Loading screens…').value = go || '';
        screenChoices().then(function (screens) {
          if (slot.p09 !== view) return;
          screen.textContent = '';
          p09El(screen, 'option', screens ? 'Choose a screen' : 'No funnel uses this pop-up yet').value = '';
          (screens || []).forEach(function (s) { p09El(screen, 'option', s.name || s.section_public_id).value = s.section_public_id; });
          if (go && !(screens || []).some(function (s) { return s.section_public_id === go; })) {
            var kept = p09El(screen, 'option', 'Custom (kept)'); kept.value = go; kept.disabled = true;
          }
          screen.value = go || '';
        }).catch(function () { screen.firstChild.textContent = 'Could not load screens'; });
        screen.addEventListener('change', function () { view.value = screen.value || null; changed(); });
      } else if (use === 'events') {
        var name = part.name || (record && record.section_name) || 'This pop-up';
        var list = p09El(slot, 'ul');
        [['Pop-up shown', 'popup_shown'], ['Pop-up answered', 'popup_answered'], ['Pop-up closed', 'popup_closed']].forEach(function (item) {
          p09El(list, 'li', item[0] + ' · ' + name).setAttribute('data-r6p09-event', item[1]);
        });
        var link = p09El(slot, 'a', '+ Add event (Event plan)');
        link.setAttribute('data-r6p09-event-plan', '');
        Promise.resolve(quote ? { quote: quote } : ruleProvider.read()).then(function (found) {
          if (found && found.quote) link.setAttribute('href', '/admin/leadgen/quotes/' + encodeURIComponent(found.quote) + '/edit#tab=dyn-connectors');
          else link.textContent = 'Add this pop-up to a funnel to plan its events';
        }).catch(function () {});
        p09El(slot, 'small', 'Pop-ups never send “Screen seen”.');
      }
    },
    collect: function (record, slot) {
      var view = slot.p09;
      if (!view || !view.edited) return;
      if (view.use === 'buttons') p09SetField(record, 'buttons', view.value);
      else if (view.use === 'after') {
        // FULL-U1 (sweep B3): "Go to a screen" before a screen is chosen is a step, not a failure: the reason is shown
        // on the row (and Save is held, as for any reason) and nothing is written — never thrown at the page.
        if (view.value === null) { saveError(slot, 'After an answer', 'Choose the screen to go to.'); return; }
        p09SetField(record, 'go_to', view.value);
      } else if (view.use === 'raw' && view.raw) {
        if (!p09Own(record, 'dyn') || !record.dyn || typeof record.dyn !== 'object') record.dyn = {};
        if (Object.keys(view.raw).length) record.dyn.popup_part = p09Clone(view.raw);
        else delete record.dyn.popup_part;
      }
      collectedField(slot);
    }
  });
  function p09AddPart() {
    var add = document.querySelector('[data-rail-tab="add"]');
    if (add) add.click(); // the list of parts stands behind this tab
    var tab = document.getElementById('lg-add-parts-tab');
    if (tab) tab.click();
    var search = document.querySelector('[data-part-search]');
    if (search) {
      if (search.scrollIntoView) search.scrollIntoView({ block: 'center' });
      search.focus();
    }
  }

  // --- The pop-up's look ---
  // The pop-up's look as it stands now: the open section edits (other look controls) over the saved value.
  function p09CurrentLook(record) {
    var part;
    try { part = sessions.section ? p09Part(draftRecord(sessions.section)) : p09Part(record); } catch (_) { part = p09Part(record); }
    var look = {};
    lookFields.forEach(function (field) { if (part && p09Own(part, field)) look[field] = p09Clone(part[field]); });
    return look;
  }
  var heightChoices = [['Auto', undefined], ['Small', 's'], ['Medium', 'm'], ['Large', 'l'], ['Custom (drag the edge)', 'custom']];
  widget(P09.look, {
    populate: function (record, slot, ctx) {
      var use = ctx.config && ctx.config.use;
      var part = p09Part(record) || {};
      var view = { use: use, edited: false, set: Object.create(null) };
      slot.p09 = view;
      slot.textContent = '';
      function set(field, value) { view.set[field] = value; view.edited = true; onInput(ctx.controlId); }
      if (use === 'height') {
        var h = part.height;
        var px = typeof h === 'number' ? h : 360;
        var edge = document.createElement('div');
        p09Chips(slot, heightChoices.map(function (c) { return c[0]; }),
          typeof h === 'number' ? 'Custom (drag the edge)' : (labelOf(heightChoices, h) || 'Auto'), function (label) {
            var value = heightChoices.find(function (c) { return c[0] === label; })[1];
            edge.hidden = value !== 'custom';
            set('height', value === 'custom' ? px : value);
          });
        slot.appendChild(edge);
        edge.hidden = typeof h !== 'number';
        var bar = p09El(edge, 'div', undefined, 'r6p09-edge');
        bar.setAttribute('role', 'slider');
        bar.setAttribute('tabindex', '0');
        bar.setAttribute('aria-label', 'Drag the edge to set the height');
        bar.setAttribute('aria-valuemin', String(heightPx.min));
        bar.setAttribute('aria-valuemax', String(heightPx.max));
        var knob = p09El(bar, 'span');
        var label = p09El(edge, 'small');
        function draw() {
          knob.style.left = 'calc(' + ((px - heightPx.min) / (heightPx.max - heightPx.min) * 100) + '% - 11px)';
          bar.setAttribute('aria-valuenow', String(px));
          label.textContent = px + ' px';
        }
        function to(value) {
          px = Math.max(heightPx.min, Math.min(heightPx.max, Math.round(value / 10) * 10));
          draw();
          set('height', px);
        }
        draw();
        bar.addEventListener('pointerdown', function (event) {
          var box = bar.getBoundingClientRect();
          function move(e) { to(heightPx.min + (e.clientX - box.left) / box.width * (heightPx.max - heightPx.min)); }
          move(event);
          if (bar.setPointerCapture) bar.setPointerCapture(event.pointerId);
          bar.addEventListener('pointermove', move);
          bar.addEventListener('pointerup', function up() {
            bar.removeEventListener('pointermove', move);
            bar.removeEventListener('pointerup', up);
          });
        });
        bar.addEventListener('keydown', function (event) {
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { to(px + 10); event.preventDefault(); }
          if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { to(px - 10); event.preventDefault(); }
        });
      } else if (use === 'nudge') {
        var nudge = window.__LG_INSPECTOR__.positionOf(part.nudge, nudgeStep, true);
        var row = p09El(slot, 'div', undefined, 'r6p09-row');
        var out = p09El(slot, 'output');
        out.setAttribute('data-r6p09-nudge', '');
        var show = function () { out.textContent = window.__LG_INSPECTOR__.positionText(nudge, true); };
        [['← 4 px', -1, 0], ['→ 4 px', 1, 0], ['↑ 4 px', 0, -1], ['↓ 4 px', 0, 1], ['Reset', 0, 0]].forEach(function (b) {
          var step = p09Button(row, b[0]);
          step.setAttribute('data-r6p09-step', b[0]);
          step.addEventListener('click', function () {
            delete nudge.custom;
            if (b[0] === 'Reset') nudge = { x: 0, y: 0 };
            else {
              nudge.x = Math.max(-nudgeMax, Math.min(nudgeMax, nudge.x + b[1] * nudgeStep));
              nudge.y = Math.max(-nudgeMax, Math.min(nudgeMax, nudge.y + b[2] * nudgeStep));
            }
            show();
            var value = {};
            if (nudge.x) value.x = nudge.x;
            if (nudge.y) value.y = nudge.y;
            set('nudge', Object.keys(value).length ? value : undefined);
          });
        });
        show();
      } else if (use === 'funnel-look') {
        // FULL-FD (C-18, step 16): one store for every part — the quote area part_looks (M02, entry "part-popup").
        // studio-records.ts hides this row on entries without a theme funnel-default target; the pop-up has its own.
        var lookRow = slot.closest && slot.closest('[data-insp-control]');
        if (lookRow) lookRow.hidden = false;
        var row2 = p09El(slot, 'div', undefined, 'r6p09-row');
        var useLook = p09Button(row2, '${USE_CAPTION}');
        var back = p09Button(row2, '${RESET_CAPTION}');
        var which = p09El(slot, 'select', undefined, 'form-select');
        which.setAttribute('aria-label', 'Funnel to use this look');
        which.hidden = true;
        var note = p09El(slot, 'small', 'Loading the funnel…');
        note.setAttribute('role', 'status');
        var funnels = null;
        // Quote and section together: the route then returns the quote only when it uses the section (S-8327dc3d).
        var sectionId = (p09Section() && p09Section().public_id) || '';
        var funnelQuery = [quote && 'quote=' + encodeURIComponent(quote), (sectionId || !quote) && 'section=' + encodeURIComponent(sectionId)]
          .filter(Boolean).join('&');
        function showDefault() {
          if (!funnels) return;
          note.setAttribute('role', 'status');
          note.textContent = funnels.length ? ${jsonForScriptTag(FUNNEL_LOOK_HINT)} : 'No funnel uses this pop-up yet.';
        }
        p09Request('/dyn/r6-m02/part-looks?' + funnelQuery).then(function (body) {
          if (slot.p09 !== view) return;
          funnels = (body && body.funnels) || [];
          showDefault();
        }).catch(function (error) { if (slot.p09 === view) { note.setAttribute('role', 'alert'); note.textContent = 'Could not load the funnel. ' + error.message; } });
        function promote(target) {
          var look = {};
          var own = p09CurrentLook(record);
          Object.keys(own).forEach(function (field) { look['dyn.popup_part.' + field] = own[field]; });
          if (!Object.keys(look).length) { note.setAttribute('role', 'alert'); note.textContent = 'Set this pop-up’s look first, then use it for the whole funnel.'; return; }
          var label = target.name || ('Funnel ' + target.quote_id);
          if (!window.confirm('Use this look for every pop-up in ' + label + '? Pop-ups that set their own look keep it.')) return;
          note.setAttribute('role', 'status'); note.textContent = 'Saving…';
          p09Request('/dyn/r6-m02/part-looks?quote=' + encodeURIComponent(target.quote_id), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry: 'part-popup', look: look })
          }).then(function (body) {
            var saved = body && body.funnels && body.funnels[0];
            if (saved) target.looks = saved.looks;
            showDefault();
            note.textContent = 'Saved as the funnel default for every pop-up in ' + label + '.';
          }).catch(function (error) { note.setAttribute('role', 'alert'); note.textContent = 'Could not save the funnel default. ' + error.message; });
        }
        useLook.addEventListener('click', function () {
          if (!funnels) { note.setAttribute('role', 'status'); note.textContent = 'Loading the funnel…'; return; }
          if (!funnels.length) { note.setAttribute('role', 'alert'); note.textContent = 'Add this pop-up to a funnel first.'; return; }
          if (funnels.length === 1) { promote(funnels[0]); return; }
          // Several funnels use the pop-up: the person picks one; nothing is written before the pick.
          which.textContent = '';
          p09El(which, 'option', 'Pick the funnel…').value = '';
          funnels.forEach(function (f) { p09El(which, 'option', f.name || ('Funnel ' + f.quote_id)).value = String(f.quote_id); });
          which.hidden = false;
        });
        which.addEventListener('change', function (event) {
          event.stopPropagation();
          var target = (funnels || []).filter(function (f) { return String(f.quote_id) === which.value; })[0];
          if (target) { which.hidden = true; promote(target); }
        });
        back.addEventListener('click', function () {
          if (!Object.keys(p09CurrentLook(record)).length) { note.setAttribute('role', 'status'); note.textContent = 'This pop-up already uses the funnel default.'; return; }
          view.funnel = 'reset';
          note.setAttribute('role', 'status'); note.textContent = 'This pop-up goes back to the funnel default look after Save.';
          view.edited = true;
          onInput(ctx.controlId);
        });
      } else if (use === 'saved') {
        // FULL-FD (C-18, step 16): one store for every part — the named looks of the component-presets list (M01),
        // { name, component_type: "part-popup", look: { field: value } }. Saving writes nothing to the pop-up.
        var row3 = p09El(slot, 'div', undefined, 'r6p09-row');
        var apply = p09Button(row3, 'Apply a saved look'), save = p09Button(row3, 'Save this look');
        var pane = p09El(slot, 'div');
        apply.addEventListener('click', function () {
          pane.textContent = 'Loading saved looks…';
          p09Request('/component-presets').then(function (body) {
            if (slot.p09 !== view) return;
            var looks = ((body && body.items) || []).filter(function (item) {
              return item && item.component_type === 'part-popup' && item.look && typeof item.look === 'object';
            });
            pane.textContent = '';
            if (!looks.length) { p09El(pane, 'small', 'No saved pop-up looks yet. Use “Save this look” on a pop-up.'); return; }
            var select = p09El(pane, 'select', undefined, 'form-select');
            select.setAttribute('aria-label', 'Saved look');
            looks.forEach(function (look, n) { p09El(select, 'option', look.name).value = String(n); });
            p09Button(pane, 'Apply').addEventListener('click', function () {
              var chosen = looks[Number(select.value)];
              var own = p09CurrentLook(record);
              if (lookFields.every(function (field) { return JSON.stringify(own[field]) === JSON.stringify(chosen.look[field]); })) {
                pane.textContent = 'This pop-up already has the look “' + chosen.name + '”.';
                return;
              }
              view.apply = {};
              lookFields.forEach(function (field) { view.apply[field] = p09Own(chosen.look, field) ? chosen.look[field] : undefined; });
              pane.textContent = 'Applied “' + chosen.name + '”. Save to keep it.';
              view.edited = true;
              onInput(ctx.controlId);
            });
          }).catch(function () { pane.textContent = 'Could not load saved looks.'; });
        });
        save.addEventListener('click', function () {
          pane.textContent = '';
          var input = p09El(pane, 'input', undefined, 'form-input');
          input.setAttribute('aria-label', 'Look name');
          input.maxLength = 64;
          ['input', 'change'].forEach(function (type) { input.addEventListener(type, function (event) { event.stopPropagation(); }); });
          p09Button(pane, 'Save look').addEventListener('click', function () {
            var name = input.value.trim();
            if (!name) { input.focus(); return; }
            var look = p09CurrentLook(record);
            if (!Object.keys(look).length) { pane.textContent = 'Set this pop-up’s look first, then save it.'; return; }
            // One list for every part (M01): replacing a look of the same name is confirmed first.
            p09Request('/component-presets').then(function (body) {
              var taken = ((body && body.items) || []).some(function (item) { return item && item.name === name; });
              if (taken && !window.confirm('A saved look named “' + name + '” already exists. Replace it?')) throw new Error('Not saved.');
              return p09Request('/component-presets', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name, component_type: 'part-popup', look: look })
              });
            }).then(function () {
              pane.textContent = 'Saved “' + name + '”. It is listed under “Apply a saved look” on every pop-up.';
            }).catch(function (error) { pane.textContent = error.message === 'Not saved.' ? 'Not saved.' : 'The look was not saved. ' + error.message; });
          });
        });
      }
    },
    collect: function (record, slot) {
      var view = slot.p09;
      if (!view || !view.edited) return;
      Object.keys(view.set).forEach(function (field) { p09SetField(record, field, view.set[field]); });
      if (view.apply) Object.keys(view.apply).forEach(function (field) { p09SetField(record, field, view.apply[field]); });
      if (view.funnel === 'reset') lookFields.forEach(function (field) { p09SetField(record, field, undefined); });
      collectedField(slot);
    }
  });

  // --- Studio canvas: draw the pop-up's stored look on the open section while the pop-up view is shown ---
  function p09CanvasCss(part, scope) {
    var css = [];
    Object.keys(fragments).forEach(function (field) {
      if (part[field] === undefined) return;
      var frag = fragments[field][String(part[field])];
      // The visitor's dialog host spans the viewport, not the page column.
      if (typeof frag === 'string') css.push(field === 'width' ? frag.replace(/100%/g, '100vw') : frag);
    });
    var box = [];
    if (typeof part.height === 'number') box.push('height:' + part.height + 'px;min-height:0;max-height:calc(var(--lg-studio-device-height,100vh) - 48px);overflow:auto');
    var pulls = { sm: 8, md: 16, lg: 32 };
    var move = window.__LG_INSPECTOR__.positionOf(part.nudge, nudgeStep, true);
    var x = move.x, y = move.y - (p09Own(pulls, part.pull_up) ? pulls[part.pull_up] : 0);
    if (x || y) box.push('translate:' + x + 'px ' + y + 'px');
    if (box.length) css.push('§{' + box.join(';') + '}');
    return css.join('\n').split('§').join(scope);
  }
  // An Exit offer's Panel colour is in the funnel's rules, not in the section. Nothing picked: the theme's panel colour.
  function p09RulePanel(rule, doc) {
    var own = /^own_([0-9a-f]{6})$/i.exec(rule.panel || '');
    if (own) {
      // The text on an own colour: black or white, as designs/colour.ts ownColourInk picks it.
      var light = [0.2126, 0.7152, 0.0722].reduce(function (sum, share, i) {
        var c = parseInt(own[1].slice(i * 2, i * 2 + 2), 16) / 255;
        return sum + share * (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
      }, 0);
      return 'background-color:#' + own[1] + '!important;color:' + (light > 0.179 ? '#000' : '#fff') + '!important';
    }
    if (p09Own(panelCss, rule.panel)) return panelCss[rule.panel];
    // The theme writes its colour for an open pop-up only (l7/theme-popups.ts), and the canvas has none open.
    var theme = 'var(--lg-card)';
    Array.prototype.forEach.call(doc.styleSheets, function (sheet) {
      var rules = [];
      try { rules = sheet.cssRules; } catch (_) {}
      Array.prototype.forEach.call(rules, function (item) {
        if (/^\.lg-dyn-popup-host\[data-lg-dyn-popup-open\]\s*>\s*\[data-lg-section\]$/.test(item.selectorText || '')) {
          theme = item.style.backgroundColor || theme;
        }
      });
    });
    return 'background-color:' + theme;
  }
  // Only while the pop-up view or the Exit offer view (same section store, ruling C-17b) is open (and once more to
  // clear it); every other panel is left alone.
  function p09PopupPanel() {
    var entry = panel && panel.getAttribute('data-insp-entry');
    return entry === 'part-popup' || entry === 'part-exit-offer';
  }
  var p09Painted = false, p09FunnelLook;
  function p09PaintCanvas() {
    var open = p09PopupPanel();
    if (!open && !p09Painted) return;
    var part, rule, pickedWidth = false;
    try {
      var session = open && sessions.section;
      var draft = session && draftRecord(session);
      part = draft && p09Part(draft);
      // Exit offers share the window look but keep their own movement on the section.
      var exit = draft && draft.dyn && draft.dyn.exit_offer;
      var rules = open && panel.getAttribute('data-insp-entry') === 'part-exit-offer' && sessions['quote-area:popups'];
      rule = rules && rules.owner.record && (draftRecord(rules).rules || [])[activeRow];
      // Auto has no stored key. Only an explicit pick previews the default dialog.
      if (session) session.state.touched.forEach(function (id) {
        if (data.bindings[id] && data.bindings[id].path === 'dyn.popup_part.width') pickedWidth = true;
      });
    } catch (_) { return; }
    // Opened from a funnel, the canvas draws that funnel's pop-up look (part_looks) under the pop-up's own look.
    if (open && quote && p09FunnelLook === undefined) {
      p09FunnelLook = null;
      p09Request('/dyn/r6-m02/part-looks?quote=' + encodeURIComponent(quote)).then(function (body) {
        var looks = body && body.funnels && body.funnels[0] && body.funnels[0].looks;
        var stored = looks && looks['part-popup'];
        if (!stored) return;
        p09FunnelLook = {};
        Object.keys(stored).forEach(function (path) { p09FunnelLook[path.replace('dyn.popup_part.', '')] = stored[path]; });
        p09PaintCanvas();
      }).catch(function () {});
    }
    if (open && p09FunnelLook) {
      var merged = p09Clone(p09FunnelLook);
      Object.keys(part || {}).forEach(function (field) { merged[field] = part[field]; });
      part = merged;
    }
    if ((pickedWidth || rule) && !part) part = {};
    if (exit && exit.nudge && panel.getAttribute('data-insp-entry') === 'part-exit-offer') {
      part = Object.assign({}, part, { nudge: exit.nudge });
    }
    p09Painted = !!part;
    var section = p09Section();
    var pid = section && section.public_id;
    Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (frame) {
      var doc;
      try { doc = frame.contentDocument; } catch (_) { return; }
      if (!doc || !doc.getElementById) return;
      // The classic canvas render, or the V2 preview canvas (preview.ts srcdoc: the section element as visitors get it).
      var scope = doc.getElementById('lg-studio-canvas-render') ? '#lg-studio-canvas-render .lg-content'
        : pid && doc.querySelector('[data-lg-section][data-lg-section-id="' + pid + '"]')
          ? '[data-lg-section][data-lg-section-id="' + pid + '"]' : null;
      if (!scope) return;
      var style = doc.getElementById('lg-r6-p09-canvas');
      if (!part) { if (style) style.parentNode.removeChild(style); return; }
      if (!style) {
        style = doc.createElement('style');
        style.setAttribute('id', 'lg-r6-p09-canvas');
        (doc.head || doc.documentElement).appendChild(style);
      }
      // The render root fills the device (min-height:inherit!important).
      // Size the dialog section inside it, or the unit's content without a frame.
      // Both selectors survive the canvas replacing its markup on edits.
      var sizeDialog = part.width || pickedWidth;
      if (scope === '#lg-studio-canvas-render' && (sizeDialog || part.height)) {
        scope += ' :is([data-lg-section],.lg-preview > .lg-content)';
      }
      var panelCss = rule ? scope + ',' + scope + ' [data-lg-section]{' + p09RulePanel(rule, doc) + '}' : '';
      // A picked panel colour gives its text colour to the headlines too (l7/client/popup.ts).
      if (rule && rule.panel) panelCss += scope + ' :is(.lg-headline,.lg-subheadline){color:inherit}';
      panelCss += sizeDialog || part.height
        ? scope + '{box-sizing:border-box;margin-inline:auto;overflow:auto;}' : '';
      if (sizeDialog) {
        var rootStyle = doc.defaultView.getComputedStyle(doc.documentElement);
        var desktop = rootStyle.getPropertyValue('--lg-bp-desktop-min').trim() || '640px';
        panelCss += scope + '{position:relative;left:50%;transform:translateX(-50%);margin-inline:0;flex-shrink:0;' +
          'width:100vw;max-width:100vw}' +
          '@media(min-width:' + desktop + '){' + scope + '{width:min(100vw,var(--lg-dyn-popups-width-desktop,480px))}}';
      }
      style.textContent = panelCss + p09CanvasCss(part, scope);
    });
  }
  // No 'changes' subscriber: a subscriber makes every widget edit publish synchronously (engine onInput), which
  // changes when other parts' widgets collect. Repaint after the panel's own handlers instead.
  ['click', 'input', 'change'].forEach(function (type) {
    root.addEventListener(type, function () {
      if (p09PopupPanel()) Promise.resolve().then(p09PaintCanvas);
    });
  });
  on('populate', p09PaintCanvas);
  // The preview canvas redraws as a new srcdoc after each edit: paint the reloaded document too.
  document.addEventListener('load', function (event) {
    if (event.target && event.target.tagName === 'IFRAME' && p09PopupPanel()) p09PaintCanvas();
  }, true);
`;

registerInspectorWidget({ id: P09_SECTION_WIDGET, lane: "4", owns: ["dyn.popup_part"], source: { kind: "script", html: () => "", script } });
registerInspectorWidget({ id: P09_RULE_WIDGET, lane: "4", owns: ["rule"], source: { kind: "script", html: () => "", script: "" } });
registerInspectorWidget({ id: P09_LOOK_WIDGET, lane: "4", owns: ["dyn.popup_part"], source: { kind: "script", html: () => "", script: "" } });
