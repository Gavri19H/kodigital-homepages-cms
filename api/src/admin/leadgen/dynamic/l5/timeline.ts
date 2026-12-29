import { MOTION_SPEED_MS, MOTION_THEME_DEFAULTS, MOTION_THEME_OPTIONS } from "../../../../public/leadgen/dynamic/l5/theme-motion";
import type { DynInspectorGroup } from "../slots";

export const timelineInspectorGroup: DynInspectorGroup = {
  lane: "l5",
  key: "motion_timeline",
  target: { kind: "component", forTypes: "*" },
  tab: "motion",
  title: "Screen timeline",
  html() {
    return `<style>
      [data-l5-timeline]{overflow-x:auto;font-size:12px}
      .lg-l5-strip{padding:2px}
      [data-l5-timeline-row]{padding:3px 0}
      [data-l5-timeline-row][aria-current="true"]{color:var(--c-primary);font-weight:700;background:var(--c-surface-alt,var(--c-surface))}
      .lg-l5-part-label{position:sticky;left:0;display:inline-block}
      .lg-l5-track{position:relative;height:1em;border-bottom:1px solid var(--c-border)}
      [data-l5-timeline-bar]{position:absolute;bottom:0;height:.5em;min-width:2px;background:var(--c-primary);border-radius:2px}
      .lg-l5-scale{position:relative;height:1.5em;color:var(--c-muted);font-size:11px}
      .lg-l5-scale span{position:absolute;top:0;white-space:nowrap;transform:translateX(-50%)}
      .lg-l5-scale span:first-child{transform:none}
      .lg-l5-scale span:last-child{transform:translateX(-100%)}
    </style><div data-l5-timeline></div><p class="studio-muted-note" data-l5-timeline-speed>Times at Normal speed.</p>`;
  },
  script: timelineScript(false),
  v2Script: timelineScript(true),
};

// Both presentations share the scheduler, speed and preview-theme reader.
function timelineScript(builder: boolean): string {
  return `
(function () {
  'use strict';
  var speeds = ${JSON.stringify(MOTION_SPEED_MS)};
  var enterMs = speeds.${MOTION_THEME_DEFAULTS.speed};${builder ? "\n  var themeNone = false;" : ""}
  var selected, group, pending = false, drawn = null;

  function scheduleParts(parts, enterMs) {
    var previousEnd = 0;
    return parts.map(function (part, index) {
      if (part.start === 'scroll') {
        previousEnd = null;
        return { id: part.id, start: null, end: null };
      }
      var start = part.delay;
      if (part.start === 'after_prev') {
        if (previousEnd === null) {
          return { id: part.id, start: null, end: null, after: parts[index - 1].id };
        }
        start += previousEnd;
      }
      var enter = part.enter === 'none' ? 0 : enterMs / 1000;
      previousEnd = start + Math.max(enter, part.countUp == null ? 0 : part.countUp, part.reveal == null ? 0 : part.reveal);
      return { id: part.id, start: Math.round(start * 100) / 100, end: Math.round(previousEnd * 100) / 100 };
    });
  }

  function seconds(value, fallback, max) {
    return typeof value === 'number' && isFinite(value) ? Math.max(0, Math.min(value, max)) : fallback;
  }

  function schedulePart(node, index, container${builder ? ", gap" : ""}) {
    var dyn = (node.props && node.props.dyn) || {};
    var motion = ${builder ? "window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.partMotion ? window.__LG_INSPECTOR__.partMotion(node) : dyn.motion" : "dyn.motion"};
    var part = {
      id: node.id || node.question_id || node.question_key || 'p' + index,
      enter: motion ? motion.enter || 'theme' : 'none',
      start: (motion && motion.start) || 'show',
      delay: seconds(motion && motion.delay_s, 0, 30)
    };
${builder ? `    if (gap !== undefined && (!motion || !motion.enter || motion.enter === 'theme')) {
      part.enter = themeNone ? 'none' : 'theme';
    }
    var duration = part.enter === 'none' ? 0 : (motion?.durationMs ?? enterMs) / 1000;
    part.customTime = motion?.customTime;
    part.reveal = duration;
    if (motion?.staggerMs != null) {
      var props = node.props || {};
      var children = node.children?.length || props.options?.length || props.items?.length || props.answers?.length || node.options?.length || 0;
      part.reveal += Math.max(0, children - 1) * motion.staggerMs / 1000;
    }
` : ""}    if (dyn.count_up) { part.countUp = seconds(dyn.count_up.seconds, 1.5, 10); }
    var limit = dyn.limit;
    if (container && limit && limit.reveal === 'one_by_one') {
      var children = (node.children || []).length;
      var count = Math.min(children, limit.max == null ? children : limit.max);
      var enter = ${builder ? "duration" : "part.enter === 'none' ? 0 : enterMs / 1000"};
      part.reveal = count > 0 ? (count - 1) * seconds(limit.gap_s, 0.4, 5) + enter : 0;
    }
    return part;
  }

  function partLabel(node) {
${builder ? "    if (window.__studio && window.__studio.partTitle) { return window.__studio.partTitle(node); }\n" : ""}    var props = node.props || {};
    var copy = [props.text, props.label, props.heading, props.message, props.placeholder, props.helper, props.alt, props.html];
    if (node.bind === 'section_headline' || node.bind === 'section_subheadline') {
      var input = stripInputFor(node.bind);
      copy = [input && input.value];
    }
    var label = ${builder ? "window.__studio && window.__studio.partName ? window.__studio.partName(node) : typeLabel(node.type)" : "typeLabel(node.type)"};
    for (var i = 0; i < copy.length; i++) {
      if (typeof copy[i] !== 'string') { continue; }
      var text = copy[i].trim().replace(/\\s+/g, ' ');
      if (text) {
        ${builder ? "return label + ' - ' + text;" : `// Count a surrogate pair as one character.
        return label + ' - ' + text.match(/^(?:[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|.){1,24}/)[0];`}
      }
    }
    return label;
  }

  function draw(node, root) {
    selected = node;
    group = root;
    var host = root.querySelector('${builder ? "[data-timing-rows]" : "[data-l5-timeline]"}');${builder ? "\n    if (!host) { return; }" : ""}
${builder ? `    var draft = state;
    if (!root.closest?.('[data-insp-entry][hidden]')) {
      try { draft = window.__LG_INSPECTOR__?.studio?.draftSection?.() || state; }
      catch (error) { if (error.name !== 'InspectorSaveError') throw error; }
    }
    var reveal = draft.dyn?.reveal;
    var gap = reveal?.reveal === 'one_by_one' ? seconds(reveal.gap_s, 0.4, 5) : undefined;
    var parts = [], nodes = [], turns = [];
    walkTree(state.content.components, 1, function (item) {
      // Layout-only boxes flatten away on the page. Their row points into
      // the same schedule as their first child, even through nested boxes.
      var layout = isContainerType(item.type);
      var grid = typeof isQuestionGroupType === 'function' ? isQuestionGroupType(item.type) : item.type === 'QuestionGrid';
      nodes.push(item);
      turns.push(parts.length);
      if (layout && !grid && !item.conditional &&
          !Object.keys(item.props?.dyn || {}).some(function (key) {
            var value = item.props.dyn[key];
            return key !== 'name' && value != null && (typeof value !== 'object' || Object.keys(value).length);
          }) &&
          !Object.values(item.look || {}).some(function (values) {
            return Object.keys(values || {}).some(function (key) { return /^motion[.](in|loop)[.]/.test(key); });
          })) {
        if (!item.children?.length) turns[turns.length - 1] = -1;
        return;
      }
      parts.push(schedulePart(item, parts.length, layout || grid, gap));
    });
    // In section mode only "show" follows the preceding end plus the gap.
    // An explicit start keeps its own trigger. Look waits add to the gap.
    if (gap !== undefined) {
      var customTimes = parts.some(function (part) { return part.customTime; });
      parts.forEach(function (part, index) {
        if (!index || part.start !== 'show') return;
        part.start = 'after_prev';
        part.delay = gap + (customTimes ? part.delay : 0);
      });
    }
    // Per-part entrance durations already contribute to the reveal span.
    var schedule = scheduleParts(parts, 0);
    var rows = turns.map(function (turn) { return schedule[turn] || { start: 0, end: 0 }; });
` : `    var parts = [], nodes = [], leafIndex = 0;
    walkTree(state.content.components, 1, function (item) {
      var container = isContainerType(item.type) || isQuestionGroupType(item.type);
      if (container && !(item.props && item.props.dyn)) { return; }
      parts.push(schedulePart(item, container ? 0 : leafIndex, container));
      if (!container) { leafIndex++; }
      nodes.push(item);
    });
    var rows = scheduleParts(parts, enterMs);
`}    var labels = nodes.map(partLabel);
    // One edit fires both input and change. Keep the drawn rows when nothing
    // moved so a reader never holds rows that were just swapped out.
    var key = JSON.stringify([rows, labels, ${builder ? "draft.continue_timing, draft.content?.continue_timing, gap, nodes.map(function (part) { return part.question_id; }), " : ""}nodes.indexOf(node)]);
    if (drawn && drawn.key === key && host.firstChild === drawn.strip) { return; }
    var total = rows.reduce(function (end, row) {
      return row.end === null ? end : Math.max(end, Math.ceil(row.end));
    }, 1);
    ${builder ? `var strip = document.createElement('div');
    rows.forEach(function (timing, index) {
      var row = document.createElement('div');
      if (nodes[index] === node) row.setAttribute('aria-current', 'true');
      if (state.content.components.indexOf(nodes[index]) === -1) row.setAttribute('data-timing-inside', '');
      var label = document.createElement('span');
      if (nodes[index].question_id) row.setAttribute('data-timing-part', nodes[index].question_id);
      label.title = label.textContent = labels[index];
      label.tabIndex = 0;
      label.setAttribute('role', 'button');
      function pick() { window.__studio.openSection('Timing', nodes[index].question_id); }
      row.addEventListener('click', function (event) {
        // A device switch redraws its controls before this click bubbles to the row.
        if (event.composedPath?.().some(function (el) { return el.hasAttribute?.('data-part-start') || el.hasAttribute?.('data-timing-alert'); })) return;
        if (!event.target.closest('[data-part-start],[data-timing-alert]')) pick();
      });
      label.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        pick();
        host.querySelector('[aria-current] [role=button]')?.focus();
      });
      var range = document.createElement('span');
      range.textContent = timing.start === null ? 'On scroll' : timing.start + ' s to ' + timing.end + ' s';
      row.appendChild(label);
      row.appendChild(range);
      if (gap !== undefined && index && (window.__LG_INSPECTOR__?.partMotion?.(nodes[index])?.start || 'show') === 'show') row.setAttribute('data-follows','');
      {
        var track = document.createElement('div');
        track.setAttribute('data-timing-track', '');
        var bar = document.createElement('i');
        bar.style.left = timing.start / total * 100 + '%';
        bar.style.width = (timing.end - timing.start) / total * 100 + '%';
        if (timing.start === total) bar.style.transform = 'translateX(-100%)';
        if (timing.start === null) bar.style.visibility = 'hidden';
        bar.addEventListener('pointerdown', function (event) {
          if (event.button !== 0) return;
          event.preventDefault();
          var x = event.clientX, width = track.getBoundingClientRect().width;
          function position(e) { return Math.max(0, Math.min(30, Math.round((timing.start + (e.clientX - x) * total / width) * 10) / 10)); }
          function drag(e) { bar.style.left = Math.min(100, position(e) / total * 100) + '%'; }
          function end(e) {
            window.removeEventListener('pointermove', drag);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            if (e.type === 'pointercancel' || Math.abs(e.clientX - x) < 3) { bar.style.left = timing.start / total * 100 + '%'; return; }
            var value = position(e);
            if (!row.querySelector('[data-part-start]')) pick();
            var target = '[data-part-start="' + CSS.escape(nodes[index].question_id) + '"] ';
            var select = document.querySelector(target + '[data-timing-starts]');
            if (!select) return;
            select.value = 'delay';
            select.dispatchEvent(new Event('change',{bubbles:true}));
            var input = document.querySelector(target + '[data-timing-wait] input');
            if (input) { input.value = String(value); input.dispatchEvent(new Event('change',{bubbles:true})); }
          }
          window.addEventListener('pointermove', drag);
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
        });
        track.appendChild(bar);
        row.appendChild(track);
      }
      strip.appendChild(row);
    });
    var scale = document.createElement('footer');
    scale.style.cssText = 'display:flex;justify-content:space-between';
    [0, total/2, total].forEach(function (n) { scale.appendChild(document.createElement('span')).textContent = +n.toFixed(2) + ' s'; });
    var move = draft.continue_timing || draft.content?.continue_timing;
    if (move?.mode === 'timer') {
      var time = move.delay_s ?? move.seconds ?? move.after_s ?? 0;
      var marker = document.createElement('span');
      strip.style.position = 'relative';
      marker.style.cssText = 'position:absolute;top:0;bottom:0;width:2px;background:#C0392B;pointer-events:none;left:' + Math.min(99, 100*time/total) + '%';
      strip.appendChild(marker);
      scale.appendChild(document.createElement('span')).textContent = 'Moves on ' + time + ' s';
    }
` : `var strip = document.createElement('div');
    strip.className = 'lg-l5-strip';
    strip.style.minWidth = total * (String(total).length + 5) + 'ch';
    rows.forEach(function (timing, index) {
      var row = document.createElement('div');
      row.setAttribute('data-l5-timeline-row', '');
      if (nodes[index] === node) { row.setAttribute('aria-current', 'true'); }
      var label = document.createElement('span');
      label.className = 'lg-l5-part-label';
      label.textContent = labels[index];
      row.appendChild(label);
      var track = document.createElement('div');
      track.className = 'lg-l5-track';
      var mark = document.createElement('span');
      if (timing.start === null) {
        mark.className = 'studio-muted-note';
        mark.setAttribute('data-start-s', 'scroll');
        mark.textContent = 'on scroll';
      } else {
        mark.setAttribute('data-l5-timeline-bar', '');
        mark.setAttribute('data-start-s', String(timing.start));
        mark.setAttribute('data-end-s', String(timing.end));
        var range = timing.start + ' s to ' + timing.end + ' s';
        mark.title = range;
        mark.setAttribute('role', 'img');
        mark.setAttribute('aria-label', range);
        mark.style.left = timing.start / total * 100 + '%';
        mark.style.width = (timing.end - timing.start) / total * 100 + '%';
        if (timing.start === total) { mark.style.transform = 'translateX(-100%)'; }
      }
      track.appendChild(mark);
      row.appendChild(track);
      strip.appendChild(row);
    });
    var scale = document.createElement('div');
    scale.className = 'lg-l5-scale';
    for (var tick = 0; tick <= total; tick++) {
      var time = document.createElement('span');
      time.style.left = tick / total * 100 + '%';
      time.textContent = tick + ' s';
      scale.appendChild(time);
    }
    strip.appendChild(scale);`}
${builder ? `    host.rowObserver?.disconnect();
    var editor = host.querySelector('[data-part-start]');
    var current = strip.querySelector('[aria-current="true"]');
    if (editor && current) current.appendChild(editor);
` : ""}    host.textContent = '';
    host.appendChild(strip);
${builder ? `    host.appendChild(scale);
    window.__LG_INSPECTOR__?.renderTimingErrors?.();
    // The editor and its refusal expand the viewport beyond six ordinary rows.
    if (current && typeof ResizeObserver !== 'undefined') {
      host.rowObserver = new ResizeObserver(function () {
        if (!current.offsetHeight) return;
        strip.style.setProperty('--timing-extra', 'calc(' + current.offsetHeight + 'px - var(--timing-row))');
        var top = current.getBoundingClientRect().top - strip.getBoundingClientRect().top;
        if (top < 0) strip.scrollTop += top;
        else if (top + current.offsetHeight > strip.clientHeight) strip.scrollTop += top + current.offsetHeight - strip.clientHeight;
        // The list begins with a whole row: on to the next one when the first is cut. The picked row is one of them, so it stays.
        var edge = strip.getBoundingClientRect().top;
        for (var i = 0; i < strip.children.length; i++) {
          var row = strip.children[i];
          var gap = row.offsetHeight ? row.getBoundingClientRect().top - edge : -1;
          if (gap < -0.5) continue;
          if (gap > 0.5) strip.scrollTop += gap;
          break;
        }
      });
      host.rowObserver.observe(current);
    }
` : ""}    drawn = { key: key, strip: strip };
  }

  function redraw() {
    if (!group || group.hidden || pending) { return; }
    pending = true;
    setTimeout(function () {
      pending = false;
      ${builder ? `// Swapping rows while typing would detach the focused Wait input.
      var editing = group.querySelector('[data-part-start]:focus-within');
      if (editing) {
        editing.addEventListener('focusout', redraw, { once: true });
        return;
      }
      ` : ""}if (!group.hidden) { draw(selected, group); }
    }, 0);
  }

  // Sections can be reused in several quotes. Use the theme selected for this
  // Studio preview for both the entrance label and the timeline.
  var picker = document.getElementById('lg-preview-theme');
  var followTheme = document.querySelector('#lg-l5-motion-enter option[value="theme"]');
  var speedNote = document.querySelector('${builder ? "[data-timing-speed]" : "[data-l5-timeline-speed]"}');
  var requestNumber = 0;
  function showTheme(motion, status) {
    var speed = Object.prototype.hasOwnProperty.call(speeds, motion.speed) ? motion.speed : '${MOTION_THEME_DEFAULTS.speed}';
    var enter = ${JSON.stringify(MOTION_THEME_OPTIONS.enter)}.indexOf(motion.enter) >= 0 ? motion.enter : '${MOTION_THEME_DEFAULTS.enter}';
    enterMs = speeds[speed];${builder ? "\n    themeNone = enter === 'none';" : ""}
    followTheme.textContent = status ? 'Follow theme' : 'Follow theme (' + enter.replace('_', ' ') + ')';
    speedNote.textContent = ${builder ? `(status ? 'Preview · ' : '') + speed.charAt(0).toUpperCase() + speed.slice(1)` : `(status ? status + ' ' : '') + 'Times at ' + speed.charAt(0).toUpperCase() + speed.slice(1) + ' speed.'`};
    redraw();
  }
  function readPreviewTheme() {
    var request = ++requestNumber;
    if (!picker.value) { showTheme({}); return; }
    showTheme({}, 'Loading preview theme.');
    fetch('/api/admin/leadgen/themes/' + encodeURIComponent(picker.value), {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (response) {
      if (!response.ok) { throw new Error('Could not load preview theme.'); }
      return response.json();
    }).then(function (body) {
      if (request === requestNumber) { showTheme((body.item.dyn && body.item.dyn.motion) || {}); }
    }).catch(function () {
      if (request === requestNumber) { showTheme({}, 'Preview theme unavailable.'); }
    });
  }
  if (picker && followTheme && speedNote) {
    picker.addEventListener('change', readPreviewTheme);
    if (picker.value) { readPreviewTheme(); }
    var source = window.__LG_INSPECTOR__;
    if (source && source.funnelContext) {
      var initial = requestNumber;
      source.funnelContext().then(function (row) {
        if (!row || requestNumber !== initial) return;
        var theme = row.theme_json || {};
        if (theme.dyn && theme.dyn.motion) showTheme(theme.dyn.motion);
        else if (theme.theme_id && picker.querySelector('option[value="' + CSS.escape(theme.theme_id) + '"]')) {
          picker.value = theme.theme_id;
          readPreviewTheme();
        }
      }).catch(function () { if (requestNumber === initial) showTheme({}, 'Preview theme unavailable.'); });
    }
  }

  window.__LG_STUDIO_DYN__.group('motion_timeline', { populate: draw, collect: function () {} });
  var inspector = document.getElementById('lg-studio-inspector');
  if (inspector) {
    inspector.addEventListener('input', redraw);
    inspector.addEventListener('change', redraw);
  }
}());`;
}
