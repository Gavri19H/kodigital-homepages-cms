// Inspector widgets of full-editor slice M05 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m05-ids.ts, in that order.
import { registerInspectorWidget } from "../../adapter";
import { IDS } from "./m05-ids";
import { CANVAS_DRAG_TYPES, CUSTOM_OPTION, EDGE_OPTION, PRESET_PX, WIDTH_PRESETS, WIDTH_PX, WIDTH_WIDGET_ID } from "../../spec/std/M05";

if (IDS[0] !== WIDTH_WIDGET_ID) throw new Error("widgets/r6/m05-ids.ts must list " + WIDTH_WIDGET_ID + " first");

// A part's Style › Width. Stored at design_overrides.size.width (content-schema.ts:586-599): "s" | "m" | "l" | "full" |
// { custom_px }. Absent draws Full (presets.ts sizeStyleEntries: no size = the base 100% width).
// Custom stores the part's measured width on the Studio canvas, snapped to 4 px and kept within 200–600 px. A drag on
// the canvas writes the part itself; this control then shows the dragged width.
// Edge to edge (Picture only) is K6b-13 props.dyn.picture.edge_to_edge; picking it clears the width and the other way round.
registerInspectorWidget({
  id: WIDTH_WIDGET_ID,
  lane: "1",
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  var M05_PRESETS = ${JSON.stringify(WIDTH_PRESETS)};
  var M05_PRESET_PX = ${JSON.stringify(PRESET_PX)};
  var M05_CUSTOM = ${JSON.stringify(CUSTOM_OPTION)};
  var M05_EDGE = ${JSON.stringify(EDGE_OPTION)};
  // Height owns size for pruning. These parts keep Width independently on the width leaf
  // (and the Picture edge flag), so Reset can use the widget's own paths.
  var M05_PART_WIDTH = /^part-(choice|dropdown|headline|multi-select|number|picture|picture-answers|slider)$/;
  function m05Same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function m05Custom(width) {
    return width !== null && typeof width === 'object' && typeof width.custom_px === 'number' ? width.custom_px : null;
  }
  function m05Snap(px) {
    var snapped = Math.round(px / ${WIDTH_PX.grid}) * ${WIDTH_PX.grid};
    return Math.max(${WIDTH_PX.min}, Math.min(${WIDTH_PX.max}, snapped));
  }
  // The option the stored value draws. Absent = Full. A stored value no option names shows none pressed.
  function m05Shown(view) {
    if (view.edgePath && view.edge === true) return M05_EDGE;
    if (view.width === undefined) return 'Full';
    if (m05Custom(view.width) !== null) return M05_CUSTOM;
    var shown = null;
    Object.keys(M05_PRESETS).forEach(function (label) { if (M05_PRESETS[label] === view.width) shown = label; });
    return shown;
  }
  function m05Draw(slot) {
    var view = slot.r6m05;
    var shown = m05Shown(view);
    Array.prototype.forEach.call(view.group.querySelectorAll('[data-insp-option]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === shown));
    });
    var px = m05Custom(view.width);
    if (slot.picturePixels) slot.picturePixels.value = px === null ? '' : String(px);
    view.note.textContent = px !== null
      ? '≈ ' + px + (view.partWidth ? ' px' : ' px. Drag the side edge of the part on the canvas to change it.')
      : shown === null ? 'Saved width kept until you pick one.' : '';
    view.note.hidden = !view.note.textContent;
  }
  function m05Measure(view) {
    // The editing canvas (Edit on canvas) first, then the Studio preview canvas the person is looking at.
    var docs = [typeof canvasFrameDoc === 'function' ? canvasFrameDoc() : null];
    Array.prototype.forEach.call(document.querySelectorAll ? document.querySelectorAll('iframe.studio-preview-canvas') : [], function (frame) {
      try { docs.push(frame.contentDocument); } catch (e) { /* another origin: skip */ }
    });
    var width = 0;
    docs.forEach(function (doc) {
      var el = !width && doc && view.qid && doc.querySelector ? doc.querySelector('[data-question-id="' + view.qid + '"]') : null;
      if (el && el.getBoundingClientRect) width = el.getBoundingClientRect().width;
    });
    if (!(width > 0)) width = M05_PRESET_PX[typeof view.width === 'string' ? view.width : 'full'] || M05_PRESET_PX.full;
    return m05Snap(width);
  }
  // A canvas drag writes the selected part itself (ui-section-studio.ts onWidthHandleMouseDown). Show it here and
  // treat it as already stored, so a later Save does not write the width back over it.
  function m05FollowCanvas(slot) {
    var view = slot.r6m05;
    var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
    var node = studio && typeof studio.selected === 'function' ? studio.selected() : null;
    if (!node || !view.qid || node.question_id !== view.qid) return;
    var now = readPath(node, view.path);
    if (m05Same(now, view.nodeSeen)) return;
    view.nodeSeen = now === undefined ? undefined : cloneRecord(now);
    view.width = view.loaded = view.nodeSeen === undefined ? undefined : cloneRecord(view.nodeSeen);
    // A dragged width on an edge-to-edge Picture replaces Edge to edge (the same clear-the-other rule as the chips).
    var dragged = view.edgePath && view.edge === true && m05Custom(view.width) !== null;
    if (dragged) view.edge = undefined;
    m05Draw(slot);
    if (dragged) window.__LG_INSPECTOR__.onInput(view.controlId);
  }

  // "Custom (drag the edge)" on the canvas for the parts the classic Studio gives no live edge handle
  // (CANVAS_DRAG_TYPES). This script runs only in the full editor, inside the Studio island; the classic Studio script
  // itself is unchanged. The side edges drag the width with the Studio's own gesture (onWidthHandleMouseDown: snapped
  // to 4 px within 200-600 px, written to design_overrides.size.width, then followed above). The height keeps the
  // Height control's own bottom-edge handle (r6-m04), so the corner and top/bottom handles stay inert here.
  var M05_DRAG_TYPES = ${JSON.stringify(Object.fromEntries(CANVAS_DRAG_TYPES.map(type => [type, 1])))};
  function m05Draggable(node) { return !!node && M05_DRAG_TYPES[node.type] === 1; }
  function m05InertHeightHandles(wrap, qid) {
    Array.prototype.forEach.call(wrap.querySelectorAll('[data-field-resize-handle]'), function (handle) {
      if (handle.getAttribute('data-field-resize-handle') !== qid || !handle.getAttribute('data-fr-hside')) return;
      handle.removeEventListener('mousedown', onWidthHandleMouseDown);
      ['data-field-resize-handle', 'data-fr-wside', 'data-fr-hside', 'data-width-handle', 'data-handle-side'].forEach(function (name) {
        handle.removeAttribute(name);
      });
      handle.style.cursor = '';
      handle.style.pointerEvents = 'none';
    });
  }
  if (typeof decorateFieldSelection === 'function' && typeof isSizeConsumingType === 'function' &&
      typeof onWidthHandleMouseDown === 'function') {
    var m05DecorateField = decorateFieldSelection;
    decorateFieldSelection = function (el, qid, node) {
      if (!m05Draggable(node)) return m05DecorateField(el, qid, node);
      var consumes = isSizeConsumingType;
      isSizeConsumingType = function (type) { return consumes(type) || M05_DRAG_TYPES[type] === 1; };
      try { m05DecorateField(el, qid, node); } finally { isSizeConsumingType = consumes; }
      if (el && el.parentNode) m05InertHeightHandles(el.parentNode, qid);
    };
  }
  // Headline and Subheadline keep their own selection look (outline + name tag) and gain the two side-edge handles.
  if (typeof decorateSimpleSelection === 'function' && typeof buildHandle === 'function' && typeof findRef === 'function') {
    var m05DecorateSimple = decorateSimpleSelection;
    decorateSimpleSelection = function (el, kind, node) {
      m05DecorateSimple(el, kind, node);
      var qid = kind === 'headline' && el && el.getAttribute ? el.getAttribute('data-question-id') : null;
      var ref = qid ? findRef(qid) : null;
      var wrap = el && el.parentNode;
      if (!ref || !m05Draggable(ref.node) || !wrap || !wrap.getBoundingClientRect || !el.getBoundingClientRect) return;
      var box = el.getBoundingClientRect();
      var outer = wrap.getBoundingClientRect();
      var left = box.left - outer.left - 5.5;
      var midY = box.top - outer.top + box.height / 2 - 5.5;
      wrap.appendChild(buildHandle(left, midY, 'ew-resize', 'left', '', qid));
      wrap.appendChild(buildHandle(left + box.width, midY, 'ew-resize', 'right', '', qid));
    };
  }

  window.__LG_INSPECTOR__.widget('${WIDTH_WIDGET_ID}', {
    mount: function (slot, ctx) {
      var config = ctx.config || {};
      var field = slot.closest('[data-insp-control]');
      var partWidth = M05_PART_WIDTH.test(ctx.controlId.split('/')[0]);
      if (field && partWidth) field.canResetOwn = true;
      var caption = field && field.querySelector('.form-label');
      var group = document.createElement('div');
      group.className = 'studio-segmented lg-insp-chips';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', caption ? caption.textContent.trim() : 'Width');
      (config.options || []).forEach(function (label) {
        var button = document.createElement('button');
        button.setAttribute('type', 'button');
        button.setAttribute('data-insp-option', label);
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', 'false');
        button.textContent = label;
        group.appendChild(button);
      });
      var note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('data-r6-m05-note', '');
      note.hidden = true;
      slot.appendChild(group);
      slot.appendChild(note);
      slot.r6m05 = { group: group, note: note, path: config.path, edgePath: config.edge || null, controlId: ctx.controlId, partWidth: partWidth };
      slot.setPicturePixels = function (value) {
        var view = slot.r6m05;
        if (m05Same(value, view.width) && !view.edge) return;
        view.width = value;
        view.edge = undefined;
        m05Draw(slot);
        window.__LG_INSPECTOR__.onInput(view.controlId);
      };
      slot.addEventListener('click', function (event) {
        var button = event.target && event.target.closest ? event.target.closest('[data-insp-option]') : null;
        if (!button || button.disabled || !slot.r6m05.loadedOnce) return;
        var view = slot.r6m05;
        var label = button.getAttribute('data-insp-option');
        if (label === M05_CUSTOM && slot.picturePixels && m05Shown(view) === M05_CUSTOM) { slot.picturePixels.focus(); return; }
        if (label === m05Shown(view) && !(view.edgePath && label === 'Full' && view.width === undefined)) return;
        if (label === M05_EDGE) {
          view.edge = true;
          view.width = undefined;
        } else if (label === M05_CUSTOM) {
          view.width = { custom_px: m05Measure(view) };
          view.edge = undefined;
        } else if (Object.prototype.hasOwnProperty.call(M05_PRESETS, label)) {
          view.width = M05_PRESETS[label];
          view.edge = undefined;
        } else return;
        m05Draw(slot);
        window.__LG_INSPECTOR__.onInput(view.controlId);
      });
    },
    populate: function (record, slot) {
      var view = slot.r6m05;
      var width = readPath(record, view.path);
      view.qid = record && record.question_id;
      view.width = view.loaded = width === undefined ? undefined : cloneRecord(width);
      // Reset redraws from a draft before Studio collects it. Its change event still
      // sees the old canvas node, which must not be mistaken for another drag.
      var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
      var node = view.partWidth && studio && typeof studio.selected === 'function' && studio.selected();
      var seen = node && node.question_id === view.qid ? readPath(node, view.path) : width;
      view.nodeSeen = seen === undefined ? undefined : cloneRecord(seen);
      view.edge = view.loadedEdge = view.edgePath ? readPath(record, view.edgePath) : undefined;
      view.loadedOnce = true;
      m05Draw(slot);
      if (!view.follows && studio && typeof studio.on === 'function') {
        view.follows = true;
        studio.on('change', function () { m05FollowCanvas(slot); });
      }
    },
    collect: function (scratch, slot) {
      var view = slot.r6m05;
      if (!m05Same(view.width, view.loaded)) writePath(scratch, view.path, view.width);
      if (view.edgePath && !m05Same(view.edge, view.loadedEdge)) writePath(scratch, view.edgePath, view.edge);
    }
  });`,
  },
});
