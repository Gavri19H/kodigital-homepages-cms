import { defaultVisualProps } from "../../../../public/leadgen/dynamic/l6/visual-model";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { VAR_PICKER_SCRIPT } from "../var-picker";
import { visualFormatScriptFor, visualQuoteContextScript } from "./inspector-formats";

const defaults = Object.fromEntries((["line", "bars", "scale", "ring", "cycle"] as const)
  .map(kind => [kind, defaultVisualProps(kind)]));

const studioRegistryName = "__LG_STUDIO_DYN__";
const pickerScript = VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
export const visualInspectorScript = (v2: boolean) => `${pickerScript}
(function () {
  'use strict';
  var defaults = ${JSON.stringify(defaults).replace(/</g, "\\u003c")};
  var valueKeys = ['start', 'end', 'min', 'max'];
  var valueToken = ${new RegExp(`^${SPAN_TOKEN_RE.source}$`)};
  var tokens = ${SPAN_TOKEN_RE};
  ${visualQuoteContextScript}
  ${visualFormatScriptFor(v2)}

  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function field(root, name) {
    return root.querySelector('#lg-l6-' + name);
  }

  function radio(root, name, value) {
    var choices = root.querySelectorAll('[name="lg-l6-' + name + '"]');
    for (var i = 0; i < choices.length; i++) {
      if (value !== undefined) choices[i].checked = choices[i].value === value;
      else if (choices[i].checked) return choices[i].value;
    }
    return choices[0].value;
  }

  function readNumber(input) {
    var raw = input.value.trim();
    var n = Number(raw);
    return raw !== '' && isFinite(n) ? n : undefined;
  }

  function setAxisTicks(root, kind, ticks) {
    root.querySelector('[data-l6-axis-ticks]').hidden = kind !== 'line';
    field(root, 'axis-start-label').value = ticks && ticks.start_label || '';
    field(root, 'axis-goal-label').value = ticks && ticks.goal_label || '';
    field(root, 'axis-every-month').checked = !ticks || ticks.every_month !== false;
    field(root, 'axis-kind').value = ticks && ticks.weeks ? 'weeks' : 'dates';
    field(root, 'axis-week-word').value = ticks && ticks.week_word || '';
  }

  function collectAxisTicks(root, props) {
    var start = field(root, 'axis-start-label').value;
    var goal = field(root, 'axis-goal-label').value;
    var monthly = field(root, 'axis-every-month').checked;
    var ticks = {};
    if (start) ticks.start_label = start;
    if (goal) ticks.goal_label = goal;
    if (!monthly || (props.axis_ticks && props.axis_ticks.every_month === true)) ticks.every_month = monthly;
    if (field(root, 'axis-kind').value === 'weeks') ticks.weeks = true;
    var week = field(root, 'axis-week-word').value;
    if (week) ticks.week_word = week;
    if (Object.keys(ticks).length) props.axis_ticks = ticks;
    else delete props.axis_ticks;
  }

  function duration(input) {
    var seconds = readNumber(input);
    if (seconds === undefined) return defaults.line.fill.seconds;
    return Math.max(Number(input.getAttribute('min')), Math.min(Number(input.getAttribute('max')), seconds));
  }

  function spansOf(input) {
    try {
      var spans = JSON.parse(input.getAttribute('data-dyn-spans') || '{}');
      return spans && typeof spans === 'object' && !Array.isArray(spans) ? spans : {};
    } catch (error) { return {}; }
  }

  function nodeSpans(props) {
    return (props.dyn && props.dyn.vars && props.dyn.vars.spans) || {};
  }

  function setValue(root, key, value) {
    var input = field(root, key + '-var');
    var picked = value && typeof value.var === 'string';
    input.value = picked ? '{{v:s1}}' : '';
    input.setAttribute('data-dyn-spans', picked ? JSON.stringify({ s1: value }) : '{}');
    field(root, key + '-num').value = value && typeof value.num === 'number' ? String(value.num) : '';
  }

  function readValue(root, key) {
    var input = field(root, key + '-var');
    var match = valueToken.exec(input.value);
    if (match) {
      var spans = spansOf(input);
      if (own(spans, match[1]) && spans[match[1]] && typeof spans[match[1]].var === 'string') {
        return spans[match[1]];
      }
    }
    var num = readNumber(field(root, key + '-num'));
    return num === undefined ? undefined : { num: num };
  }

  function eachMessage(root, visit) {
    var rows = root.querySelectorAll('[data-l6-message]');
    for (var i = 0; i < rows.length; i++) visit(rows[i], rows[i].querySelector('input'), i);
  }

  function messageTexts(root) {
    var messages = [];
    eachMessage(root, function (row, input) {
      if (!row.hidden) messages.push(input.value);
    });
    return messages;
  }

  function setMessages(root, messages) {
    eachMessage(root, function (row, input, i) {
      row.hidden = i >= messages.length;
      input.value = row.hidden ? '' : messages[i];
      input.l6BeforePick = null;
      input.l6RejectedPick = false;
      row.querySelector('[data-l6-message-status]').textContent = '';
    });
    root.querySelector('[data-l6-add]').disabled = messages.length >= 8;
  }

  function eachText(root, visit) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-l6-span-text]'), function (input) {
      for (var el = input; el !== root; el = el.parentNode) if (el.hidden) return;
      visit(input);
    });
  }

  // The picker allocates keys per input. Reserve the node's existing keys
  // before opening it, including keys just written by the details group.
  function syncSpans(root, spans) {
    var json = JSON.stringify(spans);
    root.l6OriginalSpans = JSON.parse(json);
    eachText(root, function (input) { input.setAttribute('data-dyn-spans', json); });
  }

  function mergeTextSpans(root, props) {
    var stored = nodeSpans(props);
    eachText(root, function (input) {
      var local = spansOf(input);
      input.value.replace(tokens, function (token, key) {
        var picked = own(local, key) && local[key];
        var original = own(root.l6OriginalSpans, key) && root.l6OriginalSpans[key];
        if (picked && typeof picked.var === 'string' &&
            (!own(stored, key) || !original || original.var !== picked.var || original.format !== picked.format ||
            l6Formats.restore(root.l6Owner, key, picked, stored[key]))) {
          props.dyn = props.dyn || {};
          props.dyn.vars = props.dyn.vars || {};
          props.dyn.vars.spans = stored;
          Object.defineProperty(stored, key, { value: picked, writable: true, configurable: true, enumerable: true });
        }
        return token;
      });
    });
    syncSpans(root, stored);
  }

  function repaint(input) {
    // Ask the shared picker to redraw its chips without marking a Studio edit.
    if (input.lgDynVarPreview) input.dispatchEvent(new Event('input', { bubbles: false }));
  }

  function restoreChips(root) {
    var quote = quoteContext(root);
    var changedQuote = root.l6LabelQuote !== quote;
    root.l6LabelQuote = quote;
    var inputs = root.querySelectorAll('[data-dyn-pick-only], [data-l6-span-text]');
    var missing = false;
    function needsLabels(input) {
      var preview = input.lgDynVarPreview;
      var spans = spansOf(input);
      var needed = false;
      input.value.replace(tokens, function (token, key) {
        var span = own(spans, key) && spans[key];
        if (span && (!preview.labels || !own(preview.labels, span.var))) needed = true;
        return token;
      });
      return needed;
    }
    Array.prototype.forEach.call(inputs, function (input) {
      l6Formats.bind(input, quote);
      if (!input.lgDynVarPreview) return;
      if (changedQuote) input.lgDynVarPreview.labels = null;
      if (needsLabels(input)) missing = true;
      repaint(input);
    });
    // The shared picker scans the page once at startup. Studio reuses its
    // fields for later selections, which can introduce previously unseen refs.
    if (!missing || typeof fetch !== 'function') return;
    l6Formats.catalogue(quote).ready.then(function (catalogue) {
      if (!catalogue) return;
      if (root.l6LabelQuote !== quote || quoteContext(root) !== quote) return;
      Array.prototype.forEach.call(inputs, function (input) {
        if (!input.lgDynVarPreview || !needsLabels(input)) return;
        input.lgDynVarPreview.labels = catalogue.labels;
        repaint(input);
      });
    });
  }

  function wire(root) {
    var seconds = field(root, 'seconds');
    seconds.addEventListener('change', function () { seconds.value = String(duration(seconds)); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-l6-text-row]'), function (row) {
      var input = row.querySelector('[data-l6-span-text]');
      var status = row.querySelector('[data-l6-text-status]');
      var limit = Number(input.getAttribute('maxlength'));
      row.addEventListener('input', function (event) {
        if (event.target !== input) return;
        var before = input.l6BeforePick;
        input.l6BeforePick = null;
        input.l6RejectedPick = !!before && input.value.length > limit;
        if (input.l6RejectedPick) {
          // setRangeText bypasses maxlength. Check the actual replacement.
          input.value = before.text;
          input.setAttribute('data-dyn-spans', before.spans);
          input.selectionStart = before.start;
          input.selectionEnd = before.end;
          status.textContent = 'Shorten the text so the variable fits within ' + limit + ' characters.';
          repaint(input);
          event.stopPropagation();
        } else status.textContent = '';
      });
      row.addEventListener('change', function (event) {
        if (event.target === input && input.l6RejectedPick) {
          input.l6RejectedPick = false;
          event.stopPropagation();
        }
      });
    });
    valueKeys.forEach(function (key) {
      var input = field(root, key + '-var');
      var number = field(root, key + '-num');
      function usePick() { if (input.value) number.value = ''; }
      function useNumber() {
        if (!number.value || !input.value) return;
        input.value = '';
        input.setAttribute('data-dyn-spans', '{}');
        repaint(input);
      }
      ['input', 'change'].forEach(function (event) {
        input.addEventListener(event, usePick);
        number.addEventListener(event, useNumber);
      });
    });
    root.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-dyn-var-target')) {
        quoteContext(root);
        var row = button.closest('[data-l6-text-row]');
        if (row) {
          mergeTextSpans(root, root.l6Owner.props || {});
          var input = row.querySelector('[data-l6-span-text]');
          input.l6BeforePick = { text: input.value, spans: input.getAttribute('data-dyn-spans'),
            start: input.selectionStart, end: input.selectionEnd };
        }
      } else if (button.hasAttribute('data-l6-clear')) {
        var key = button.getAttribute('data-l6-clear');
        setValue(root, key, null);
        field(root, key + '-var').dispatchEvent(new Event('input', { bubbles: true }));
      } else if (button.hasAttribute('data-l6-add') || button.hasAttribute('data-l6-remove')) {
        var messages = messageTexts(root);
        var remove = button.getAttribute('data-l6-remove');
        if (remove !== null) messages.splice(Number(remove) - 1, 1);
        else if (messages.length < 8) messages.push('');
        setMessages(root, messages);
        restoreChips(root);
        var next = remove === null ? messages.length : Math.min(Number(remove), messages.length);
        var focus = next ? field(root, 'message-' + next) : root.querySelector('[data-l6-add]');
        focus.focus();
        focus.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    var quote = document.querySelector('[data-frame-pick-quote]');
    if (quote) quote.addEventListener('change', function () { restoreChips(root); });
  }

  function populate(node, root) {
    if (!root.l6Owner) wire(root);
    root.l6Owner = node;
    var props = node.props || {};
    var kind = own(defaults, props.kind) ? props.kind : 'line';
    var seed = defaults[kind];
    radio(root, 'kind', kind);
    setAxisTicks(root, kind, props.axis_ticks);
    valueKeys.forEach(function (key) {
      root.querySelector('[data-l6-value="' + key + '"]').hidden = !own(seed, key);
      // An authored Visual can have an intentionally cleared optional value.
      setValue(root, key, own(props, key) || props.fill ? props[key] : seed[key]);
    });
    var fill = props.fill || seed.fill;
    radio(root, 'fill', fill.mode || seed.fill.mode);
    field(root, 'seconds').value = String(fill.seconds == null ? seed.fill.seconds : fill.seconds);
    field(root, 'show').value = fill.show || seed.fill.show;
    field(root, 'pause-popup').checked = fill.pause_for_popup === true;
    field(root, 'title').value = props.title || '';
    setMessages(root, fill.messages || []);
    syncSpans(root, nodeSpans(props));
    restoreChips(root);
  }

  function collect(node, root) {
    var props = node.props || (node.props = {});
    var kind = radio(root, 'kind');
    var seed = defaults[kind];
    var changed = kind !== (own(defaults, props.kind) ? props.kind : 'line');
    if (changed) {
      Object.keys(defaults).forEach(function (name) { if (own(defaults[name], name)) delete props[name]; });
      delete props.axis_ticks;
      delete props.ring;
      setAxisTicks(root, kind);
    }
    props.kind = kind;
    if (kind === 'line') collectAxisTicks(root, props);
    if (seed[kind] && !props[kind]) props[kind] = JSON.parse(JSON.stringify(seed[kind]));
    valueKeys.forEach(function (key) {
      var value = readValue(root, key);
      if (changed) {
        if (key === 'min' || key === 'max') {
          value = seed[key] && JSON.parse(JSON.stringify(seed[key]));
          setValue(root, key, value);
        }
        root.querySelector('[data-l6-value="' + key + '"]').hidden = !own(seed, key);
      }
      if (value) props[key] = value;
      else delete props[key];
    });
    var fill = props.fill || (props.fill = {});
    fill.mode = radio(root, 'fill');
    fill.seconds = duration(field(root, 'seconds'));
    fill.show = field(root, 'show').value;
    if (field(root, 'pause-popup').checked) fill.pause_for_popup = true;
    else delete fill.pause_for_popup;
    mergeTextSpans(root, props);
    var messages = messageTexts(root);
    if (messages.length || Array.isArray(fill.messages)) fill.messages = messages;
    var title = field(root, 'title').value;
    if (title) props.title = title;
    else delete props.title;
    if (changed) restoreChips(root);
    else {
      var quote = quoteContext(root);
      eachText(root, function (input) { l6Formats.bind(input, quote); });
      valueKeys.forEach(function (key) { l6Formats.bind(field(root, key + '-var'), quote); });
    }
  }

  window.${studioRegistryName}.group("l6_visual", { populate: populate, collect: collect });
}());`;

// Studio flushes each dynamic group on edits, reselection and Save. Keep this
// paired role/hex control under that single owner, independently of the
// global native override handlers used by TextBlock's featureColor control.
export const visualStyleScript = `(function () {
  function populate(node, root) {
    var colour = node.design_overrides && node.design_overrides.featureColor || '';
    var custom = colour.charAt(0) === '#';
    var select = root.querySelector('select');
    var input = root.querySelector('input');
    if (!root.l6ColourWired) {
      root.l6ColourWired = true;
      input.addEventListener('input', function (event) { event.stopPropagation(); });
      input.addEventListener('change', function () {
        if (!input.value.trim()) select.value = '';
      });
    }
    select.value = custom ? 'custom' : colour;
    root.querySelector('[data-l6-custom-colour]').hidden = !custom;
    input.value = custom ? colour : '';
    root.querySelector('[role="status"]').textContent = '';
  }
  function collect(node, root) {
    var select = root.querySelector('select');
    var input = root.querySelector('input');
    var colour = select.value;
    var custom = colour === 'custom';
    var status = root.querySelector('[role="status"]');
    status.textContent = '';
    root.querySelector('[data-l6-custom-colour]').hidden = !custom;
    if (custom) {
      colour = input.value.trim();
      if (!colour) return;
      if (!/^#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(colour)) {
        status.textContent = 'Enter a hex colour with 3, 4, 6 or 8 digits.';
        return;
      }
    } else input.value = '';
    if (colour) {
      var overrides = node.design_overrides || (node.design_overrides = {});
      overrides.featureColor = colour;
    } else if (node.design_overrides) {
      delete node.design_overrides.featureColor;
      if (!Object.keys(node.design_overrides).length) delete node.design_overrides;
    }
  }
  window.${studioRegistryName}.group("l6_visual_style", { populate: populate, collect: collect });
}());`;
