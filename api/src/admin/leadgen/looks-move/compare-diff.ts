// S9-m3 (CONTRACT §8 F5; §6 rule 4 "No silent engine switch"): the per-card difference list of "Move to the new engine".
// Once both frames of a card have loaded (compare-view.ts), this browser code reads each frame's drawn funnel and lists,
// element by element, what the newer engine would draw differently, so an editor sees exactly what would change.
// The funnel is read from its root as the preview marks it: #lg-funnel-root (framed and legacy shells), else the
// [data-funnel-design].lg-preview wrapper, else the body. Only visible elements count (a display:none subtree is
// skipped). Elements are keyed by tag plus a stable data id where the markup has one, and paired in document order
// by the longest common run of keys, so one extra element on a side is listed once and does not shift every later
// pair. Each pair compares a fixed short list of computed style values plus the drawn width and height (whole px).
// Browser code, embedded into compare-view.ts as a function expression; it only reads, and returns plain text lines.

export const LOOKS_MOVE_IDENTICAL = "Identical";
export const LOOKS_MOVE_COMPARE_FAILED = "Could not compare this card.";
export const LOOKS_MOVE_ONLY_OLDER = "only in older engine";
export const LOOKS_MOVE_ONLY_NEWER = "only in newer engine";
/** Longest list shown under one card; the rest is summed up as "and N more". */
export const LOOKS_MOVE_DIFF_MAX_LINES = 50;
/** How long a card waits for both frames to load before it says it could not be compared. */
export const LOOKS_MOVE_COMPARE_TIMEOUT_MS = 8000;

/** The computed style values compared on every paired element (width and height come from the drawn box). */
export const LOOKS_MOVE_DIFF_PROPERTIES = [
  "color", "background-color", "font-family", "font-size", "font-weight", "line-height",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "display", "opacity", "text-transform", "letter-spacing",
] as const;

/** Data attributes that name an element the same way in both engines, checked in this order. */
export const LOOKS_MOVE_DIFF_ID_ATTRS = [
  "data-lg-section-id", "data-question-id", "data-lg-question", "data-lg-node",
] as const;

/**
 * function (olderDoc, newerDoc) → { identical: boolean, lines: string[] }. lines holds at most
 * LOOKS_MOVE_DIFF_MAX_LINES entries "<element>: <property> <older> → <newer>" or "<element>: only in … engine",
 * then "and N more" when more differ.
 */
export const looksMoveDiffScript = `function looksMoveDiff(olderDoc, newerDoc) {
  var props = ${JSON.stringify(LOOKS_MOVE_DIFF_PROPERTIES)};
  var idAttrs = ${JSON.stringify(LOOKS_MOVE_DIFF_ID_ATTRS)};
  var maxLines = ${LOOKS_MOVE_DIFF_MAX_LINES}, maxElements = 1500;
  var skip = { SCRIPT: 1, STYLE: 1, TEMPLATE: 1, NOSCRIPT: 1, LINK: 1, META: 1, TITLE: 1, HEAD: 1 };
  function rootOf(doc) {
    return doc.getElementById('lg-funnel-root') || doc.querySelector('[data-funnel-design].lg-preview') ||
      doc.querySelector('.lg-preview') || doc.body;
  }
  // Whole px stay whole; fractions are kept to two places, so rounding noise is not listed as a difference.
  function tidy(value) {
    return String(value == null ? '' : value).trim().replace(/(-?\\d*\\.\\d+)px/g, function (all, num) {
      return String(Math.round(parseFloat(num) * 100) / 100) + 'px';
    });
  }
  function idOf(node) {
    for (var i = 0; i < idAttrs.length; i++) {
      var value = node.getAttribute(idAttrs[i]);
      if (value) return value;
    }
    return '';
  }
  function labelOf(node, tag, id, order) {
    if (id) return tag + ' [' + id + ']';
    var text = String(node.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text) return tag + ' "' + (text.length > 30 ? text.slice(0, 30) + '…' : text) + '"';
    return tag + ' #' + order;
  }
  function inventory(doc) {
    var view = doc.defaultView, list = [], root = rootOf(doc);
    function walk(node) {
      if (!node || list.length >= maxElements || skip[node.tagName]) return;
      var style = view.getComputedStyle(node);
      if (style.getPropertyValue('display') === 'none') return;
      if (style.getPropertyValue('visibility') !== 'hidden') {
        var tag = String(node.tagName).toLowerCase(), id = idOf(node), box = node.getBoundingClientRect();
        var values = {};
        props.forEach(function (name) { values[name] = tidy(style.getPropertyValue(name)); });
        values.width = Math.round(box.width) + 'px';
        values.height = Math.round(box.height) + 'px';
        list.push({ key: tag + '|' + id, label: labelOf(node, tag, id, list.length + 1), values: values });
      }
      var kids = node.children || [];
      for (var i = 0; i < kids.length; i++) walk(kids[i]);
    }
    if (root) walk(root);
    return list;
  }
  // Pairs the two lists in document order: same key ends first and last, the middle by longest common run of keys.
  function align(a, b) {
    var start = 0, endA = a.length, endB = b.length, steps = [], tail = [], i, j;
    while (start < endA && start < endB && a[start].key === b[start].key) { steps.push([a[start], b[start]]); start++; }
    while (endA > start && endB > start && a[endA - 1].key === b[endB - 1].key) { endA--; endB--; tail.unshift([a[endA], b[endB]]); }
    var n = endA - start, m = endB - start, width = m + 1, run = new Int32Array((n + 1) * width);
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        run[i * width + j] = a[start + i].key === b[start + j].key ? run[(i + 1) * width + j + 1] + 1
          : Math.max(run[(i + 1) * width + j], run[i * width + j + 1]);
      }
    }
    i = 0; j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i].key === b[start + j].key) { steps.push([a[start + i], b[start + j]]); i++; j++; }
      else if (j >= m || (i < n && run[(i + 1) * width + j] >= run[i * width + j + 1])) { steps.push([a[start + i], null]); i++; }
      else { steps.push([null, b[start + j]]); j++; }
    }
    return steps.concat(tail);
  }
  var lines = [], total = 0;
  function add(line) { total++; if (lines.length < maxLines) lines.push(line); }
  align(inventory(olderDoc), inventory(newerDoc)).forEach(function (pair) {
    var older = pair[0], newer = pair[1];
    if (!newer) { add(older.label + ': ' + ${JSON.stringify(LOOKS_MOVE_ONLY_OLDER)}); return; }
    if (!older) { add(newer.label + ': ' + ${JSON.stringify(LOOKS_MOVE_ONLY_NEWER)}); return; }
    props.concat(['width', 'height']).forEach(function (name) {
      if (older.values[name] !== newer.values[name]) {
        add(older.label + ': ' + name + ' ' + older.values[name] + ' → ' + newer.values[name]);
      }
    });
  });
  if (total > lines.length) lines.push('and ' + (total - lines.length) + ' more');
  return { identical: total === 0, lines: lines };
}`;
