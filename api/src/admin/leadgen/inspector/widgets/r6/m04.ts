// Inspector widgets of full-editor slice M04 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m04-ids.ts, in that order.
//
// "r6-m04" — the part Height control: Auto / Small / Medium / Large / Custom (drag the edge), stored at today's
// design_overrides.size.height (components/content-schema.ts:597-599). Custom is set on the Studio canvas: a handle on
// the selected part's bottom edge. Dragging it previews the height; dropping writes { custom_px } (the dragged box
// height, 4 px grid, 4-600 px: the save validator's range). A press without movement writes nothing.
// Visitor, canvas and Play drawing: dynamic/r6-m04/height.ts (server markup).
import { registerInspectorWidget } from "../../adapter";
import { HEIGHT_PX_GRID, HEIGHT_PX_MAX, HEIGHT_PX_MIN } from "../../../../../public/leadgen/dynamic/r6-m04/height";
import { STUDIO_STEP_SHAPES } from "../../../studio-tokens";
import { IDS } from "./m04-ids";

export const WIDGET_ID = IDS[0]!;
export const HEIGHT_OPTIONS = ["Auto", "Small", "Medium", "Large", "Custom (drag the edge)"] as const;

function heightHtml(): string {
  const buttons = HEIGHT_OPTIONS.map(option =>
    `<button type="button" data-insp-option="${option}" aria-label="${option}" aria-pressed="false">${option}</button>`).join("");
  return `<div class="studio-segmented lg-insp-chips" role="group" aria-label="Height">${buttons}</div>`
    + `<p class="form-help" data-m04-height-note hidden></p>`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6a",
  owns: ["design_overrides.size"],
  source: {
    kind: "script",
    html: heightHtml,
    script: `
  var M04_ID = '${WIDGET_ID}';
  var M04_CUSTOM = 'Custom (drag the edge)';
  var M04_PRESETS = { Small: 'small', Medium: 'medium', Large: 'large' };
  var M04_MIN = ${HEIGHT_PX_MIN}, M04_MAX = ${HEIGHT_PX_MAX}, M04_GRID = ${HEIGHT_PX_GRID};
  // presets.ts sizes these on an inner box: each answer, the text box or the select (dynamic/r6-m04/height.ts).
  var M04_ANSWERS = { ButtonAnswerGroup: 1, TwoButtonYesNo: 1, IconCardAnswerGrid: 1, ImageCardAnswerGrid: 1, MultiChoiceCardGroup: 1 };
  var M04_INPUTS = { FreeTextQuestion: 1, NumberInputQuestion: 1, EmailInputQuestion: 1, PhoneInputQuestion: 1, DateQuestion: 1, ZIPInputQuestion: 1 };
  var M04_SELECTS = { DropdownQuestion: 1, SearchableDropdownQuestion: 1 };
  var m04Active = null; // { slot, qid, type } of the shown Height control, else null
  var m04Handle = null, m04Doc = null, m04Observer = null, m04Dragging = false, m04Queued = false;
  // A part can show two Height controls on the same stored field (the picture's Style › Height and its
  // More placement › Height): the handle follows the one last used, and an edit repaints the other.
  var m04Last = null;

  function m04Snap(px) {
    return Math.max(M04_MIN, Math.min(M04_MAX, Math.round(px / M04_GRID) * M04_GRID));
  }
  function m04Size(record) {
    var size = readPath(record, 'design_overrides.size');
    return size && typeof size === 'object' && !Array.isArray(size) ? size : undefined;
  }
  function m04Caption(height) {
    if (height === undefined) return 'Auto';
    if (height && typeof height === 'object' && typeof height.custom_px === 'number') return M04_CUSTOM;
    var found = null;
    Object.keys(M04_PRESETS).forEach(function (caption) { if (M04_PRESETS[caption] === height) found = caption; });
    return found;
  }
  function m04Paint(slot) {
    var caption = m04Caption(slot.m04Value);
    var picked = slot.hasAnswerPixels && slot.hasAnswerPixels() ? M04_CUSTOM : caption;
    Array.prototype.forEach.call(slot.querySelectorAll('[data-insp-option]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === picked));
    });
    if (slot.slotPixels) {
      slot.slotPixels.hidden = caption !== M04_CUSTOM;
      slot.slotPixels.value = caption === M04_CUSTOM ? String(slot.m04Value.custom_px) : '';
    }
    var note = slot.querySelector('[data-m04-height-note]');
    if (!note) return;
    var value = slot.m04Value;
    if (slot.picturePixels) slot.picturePixels.value = caption === M04_CUSTOM ? String(value.custom_px) : '';
    var text = '';
    if (caption === M04_CUSTOM) text = value.custom_px + ' px. Drag the bottom edge of the part on the canvas to change it.';
    else if (slot.m04Hint) text = 'Drag the bottom edge of the part on the canvas.';
    else if (caption === null) text = 'Kept: ' + JSON.stringify(value) + '. Pick a height to replace it.';
    note.textContent = text;
    note.hidden = !text;
  }
  function m04Marked(slot, value) {
    if (value === undefined) return false;
    return slot.m04Marks === true || slot.m04Account === true && typeof value === 'object';
  }
  function m04Edit(slot, value) {
    // A repeated step can still replace a separate answer height.
    if (slot.writeAnswerHeight) return slot.writeAnswerHeight(function () { return m04Write(slot, value); },
      typeof value === 'string' && value === slot.m04Value);
    return m04Write(slot, value);
  }
  function m04Write(slot, value) {
    // The same height picked again is a change where the stored one was never drawn.
    // Create account: dragged pixels are the height of all its boxes. A size picked over them is this box's alone, and the
    // drag goes from the others too. They are written first, so the edit below records them in its own Undo step.
    var others = slot.m04Account && (value && typeof value === 'object' || slot.m04Shown) &&
      window.__LG_INSPECTOR__.accountHeight(value && typeof value === 'object' ? value : undefined, slot.m04Id);
    if (!others && JSON.stringify(value) === JSON.stringify(slot.m04Value) && (value === undefined && slot.m04Stands ? !slot.m04Shown : !m04Marked(slot, value) || slot.m04Shown)) return false;
    slot.m04Shown = m04Marked(slot, value);
    slot.m04Value = value === undefined ? undefined : cloneRecord(value);
    slot.m04Hint = false;
    m04Paint(slot);
    onInput(slot.m04ControlId);
    m04Siblings(slot).forEach(function (other) {
      other.m04Value = slot.m04Value === undefined ? undefined : cloneRecord(slot.m04Value);
      other.m04Shown = slot.m04Shown;
      other.m04Hint = false;
      m04Paint(other);
    });
    // The last height chosen stands: the panel takes an exact height away in the same Undo step (looks-copy/part-panel.ts).
    if (slot.m04Stands && value !== undefined) slot.dispatchEvent(new Event('m04-picked'));
    return true;
  }
  function m04Siblings(slot) {
    var entry = slot.closest('[data-insp-entry]');
    if (!entry) return [];
    return Array.prototype.filter.call(entry.querySelectorAll('[data-insp-widget-slot="' + M04_ID + '"]'), function (other) {
      return other !== slot && other.m04ControlId;
    });
  }

  // --- canvas: the bottom-edge handle of the selected part -------------------------------------------------
  function m04FrameDoc() {
    return typeof canvasFrameDoc === 'function' ? canvasFrameDoc() : null;
  }
  function m04PartEl(doc, active) {
    if (!doc || !active || !active.qid || !doc.querySelectorAll) return null;
    var found = null;
    Array.prototype.forEach.call(doc.querySelectorAll('[data-question-id],[data-lg-dyn-id]'), function (el) {
      if (!found && (!el.getClientRects || el.getClientRects().length) && (el.getAttribute('data-question-id') || el.getAttribute('data-lg-dyn-id')) === active.qid) found = el;
    });
    return found;
  }
  // The box the renderer gives the height to (and so the box a drag measures).
  function m04SizedEl(doc, active) {
    var el = m04PartEl(doc, active);
    if (!el) return null;
    var tick = el.querySelector('.l2-tick-label');
    if (tick) return tick;
    if (active.slot.m04Account) return el.tagName === 'INPUT' ? el : (el.querySelector('input:not([type=hidden])') || el);
    if (el.classList.contains('lg-vehicle')) return el.querySelector('input') || el;
    if (M04_ANSWERS[active.type] === 1) return el.querySelector('[data-lg-choice]') || el;
    if (M04_INPUTS[active.type] === 1) {
      if (el.tagName === 'INPUT') return el;
      return Array.prototype.find.call(el.querySelectorAll('input'), function (box) {
        return box.type !== 'hidden' && (!box.getClientRects || box.getClientRects().length);
      }) || el;
    }
    if (M04_SELECTS[active.type] === 1) return el.tagName === 'SELECT' ? el : (el.querySelector('select, input') || el);
    return el;
  }
  // Every box that takes this height, the measured one first: all of them follow the hand.
  function m04Boxes(doc, active, el) {
    var part = m04PartEl(doc, active), all = [];
    if (active.slot.m04Account) all = window.__LG_INSPECTOR__.accountBoxes(doc);
    else if (M04_ANSWERS[active.type] === 1 && el.hasAttribute('data-lg-choice')) all = part.querySelectorAll('[data-lg-choice]');
    return [el].concat(Array.prototype.filter.call(all, function (box) { return box !== el; }));
  }
  function m04Remove() {
    if (m04Handle && m04Handle.parentNode) m04Handle.parentNode.removeChild(m04Handle);
    m04Handle = null;
  }
  function m04Watch(doc) {
    if (doc === m04Doc) return;
    if (m04Observer) m04Observer.disconnect();
    m04Doc = doc;
    m04Observer = null;
    var view = doc.defaultView;
    if (view && typeof view.MutationObserver === 'function' && doc.body) {
      m04Observer = new view.MutationObserver(function (records) {
        var own = records.every(function (record) { return record.target === m04Handle || record.target === doc.body &&
          Array.prototype.every.call(record.addedNodes.length ? record.addedNodes : record.removedNodes, function (node) { return node === m04Handle; }); });
        if (!own) m04Queue();
      });
      m04Observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }
    if (view && view.addEventListener) {
      view.addEventListener('resize', m04Queue);
      view.addEventListener('scroll', m04Queue);
    }
  }
  function m04Queue() {
    // No canvas (a panel opened outside the Studio): nothing to place.
    if (m04Queued || m04Dragging || typeof canvasFrameDoc !== 'function') return;
    m04Queued = true;
    Promise.resolve().then(function () { m04Queued = false; m04Place(); });
  }
  // The bottom of a pinned bar cannot move. Resize from its free edge.
  function m04Position(doc, rect, fromTop) {
    // Include the white border in the 48 x 12 grip. Slide along the
    // lower edge first, then try the nearest clear line of the part.
    var centre = rect.left + rect.width / 2;
    var y = fromTop ? rect.top + 3 : rect.height >= 40 ? rect.bottom - 15 : Math.round(rect.bottom - 4);
    var words = [], rows = [y];
    var range = doc.createRange && doc.createRange();
    if (doc.createTreeWalker && range && range.getClientRects) {
      var walker = doc.createTreeWalker(doc.body, 4), text;
      while ((text = walker.nextNode())) {
        if (!text.data.trim() || text.parentElement.closest('script,style,[data-canvas-name],[data-container-chip],[data-selection-chrome]')) continue;
        range.selectNodeContents(text);
        var chip = text.parentElement.closest('[data-l1-chip]');
        Array.prototype.forEach.call((chip || range).getClientRects(), function (r) {
          if (!r.width || !r.height || r.bottom < rect.top - 16 || r.top > rect.bottom + 16) return;
          words.push(r);
          rows.push(r.top - 14, r.bottom + 2);
        });
      }
    }
    if (doc.querySelectorAll) doc.querySelectorAll('[data-lg-story-preview-dots]').forEach(function (dots) {
      var bounds = dots.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      words.push(bounds);
      rows.push(bounds.top - 15, bounds.bottom + 3);
    });
    if (doc.createTreeWalker && doc.querySelectorAll) {
      Array.prototype.forEach.call(doc.querySelectorAll('img,svg,canvas,hr,video,button,input,textarea,select,[role=button],[data-lg-choice],${STUDIO_STEP_SHAPES}'), function (el) {
        if (el.closest('[data-selection-wrap],[data-canvas-name],[data-container-chip],.lg-frame-background,.lg-bg-panel-img')) return;
        var r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.bottom < rect.top - 16 || r.top > rect.bottom + 16) return;
        words.push(r);
        rows.push(r.top - 14, r.bottom + 2);
      });
    }
    // A clear patch in the middle of a tall part is not its resize edge.
    rows.push(rect.bottom + 2, rect.top - 14, rect.bottom - 12, rect.top);
    // A short grip can fit at the side even when the button spans the centre.
    words.forEach(function (r) { rows.push(r.bottom, r.top - 12); });
    rows.sort(function (a, b) {
      return Math.abs(a - y) - Math.abs(b - y);
    });
    function fit(width) {
      var x = centre - width / 2;
      var columns = [x, rect.left, rect.right - width, rect.left - width, rect.right];
      words.forEach(function (r) { columns.push(r.left - width - 2, r.right + 2); });
      columns.sort(function (a, b) { return Math.abs(a-x) - Math.abs(b-x); });
      for (var i = 0; i < rows.length; i++) {
        var top = rows[i];
        if (top < 0 || top < rect.top - 14 || top > rect.bottom + 2) continue;
        for (var j = 0; j < columns.length; j++) {
          var left = columns[j];
          if (left < 0 || left + width > (doc.documentElement && doc.documentElement.clientWidth || rect.right) ||
              left + width < rect.left || left > rect.right) continue;
          if (Math.min(Math.abs(top + 6 - rect.bottom), Math.abs(top + 6 - rect.top),
              Math.abs(left + width / 2 - rect.left), Math.abs(left + width / 2 - rect.right)) > width) continue;
          if (words.some(function (r) {
            return r.right > left && r.left < left + width && r.bottom > top && r.top < top + 12;
          })) continue;
          m04Handle.style.width = (width - 4) + 'px';
          m04Handle.style.left = left + 'px';
          m04Handle.style.top = top + 'px';
          return true;
        }
      }
      return false;
    }
    // In a tightly set paragraph a shorter grip can fit in a free margin.
    if (!fit(48) && !fit(16)) {
      m04Handle.style.left = (centre - 24) + 'px';
      m04Handle.style.top = y + 'px';
    }
  }
  function m04Place() {
    if (m04Dragging) return;
    var doc = m04FrameDoc();
    var active = m04Active;
    var entry = active && active.slot.closest('[data-insp-entry]');
    if (active && (!entry || entry.hidden || entry !== panel)) active = null;
    var el = active && m04SizedEl(doc, active);
    if (!el || !doc.body) { m04Remove(); return; }
    m04Watch(doc);
    var rect = el.getBoundingClientRect();
    if (!m04Handle || m04Handle.ownerDocument !== doc) {
      m04Remove();
      m04Handle = doc.createElement('div');
      m04Handle.setAttribute('data-m04-height-handle', active.qid);
      m04Handle.setAttribute('role', 'slider');
      m04Handle.setAttribute('title', 'Drag to set the height');
      m04Handle.addEventListener('mousedown', m04Down);
      m04Handle.addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); });
    }
    m04Handle.setAttribute('data-m04-height-handle', active.qid);
    m04Handle.setAttribute('aria-valuenow', String(Math.round(rect.height)));
    m04Handle.style.cssText = 'position:fixed;'
      + 'width:44px;height:8px;border-radius:4px;background:#1B3A5C;border:2px solid #fff;box-sizing:content-box;'
      + 'cursor:ns-resize;z-index:2147483000;pointer-events:auto;box-shadow:0 1px 3px rgba(0,0,0,.35)';
    var fromTop = el.getAttribute('data-lg-stick-fixed') === 'bottom';
    m04Handle.setAttribute('aria-label', fromTop ? 'Height: drag the top edge' : 'Height: drag the bottom edge');
    m04Position(doc, rect, fromTop);
    if (m04Handle.parentNode !== doc.body) doc.body.appendChild(m04Handle);
  }
  function m04Down(event) {
    if (event.button !== undefined && event.button !== 0) return;
    var doc = m04FrameDoc();
    var active = m04Active;
    var el = active && m04SizedEl(doc, active);
    if (!el) return;
    event.preventDefault();
    event.stopPropagation();
    var frame = typeof canvasFrameEl === 'function' ? canvasFrameEl() : null;
    var startY = event.clientY;
    var startHeight = el.getBoundingClientRect().height;
    var fromTop = el.getAttribute('data-lg-stick-fixed') === 'bottom';
    var boxes = m04Boxes(doc, active, el);
    var before = boxes.map(function (box) { return { minHeight: box.style.minHeight, boxSizing: box.style.boxSizing, height: box.style.height }; });
    var moved = false;
    m04Dragging = true;
    // Outside the frame the pointer is in the editor's pixels; the canvas may be drawn smaller.
    function frameY(clientY, viaParent) {
      if (!viaParent || !frame || !frame.getBoundingClientRect) return clientY;
      var box = frame.getBoundingClientRect();
      return (clientY - box.top) / (box.width / frame.offsetWidth || 1);
    }
    function heightAt(clientY, viaParent) {
      return m04Snap(startHeight + (fromTop ? -1 : 1) * (frameY(clientY, viaParent) - startY));
    }
    // The size picked before is drawn by a rule that beats a plain inline height.
    function paint(px) {
      boxes.forEach(function (box) {
        box.style.boxSizing = 'border-box';
        box.style.setProperty('min-height', px + 'px', 'important');
        // An exact height goes with this drag: it must not hold the box meanwhile.
        if (active.slot.m04Stands) box.style.setProperty('height', 'auto', 'important');
      });
    }
    function move(ev, viaParent) {
      if (frameY(ev.clientY, viaParent) === startY && !moved) return;
      moved = true;
      // Preview only: the canvas re-renders the saved value from the server after the drop.
      paint(heightAt(ev.clientY, viaParent));
      if (m04Handle) {
        var rect = el.getBoundingClientRect();
        m04Position(doc, rect, fromTop);
        m04Handle.setAttribute('aria-valuenow', String(Math.round(rect.height)));
      }
    }
    function moveInner(ev) { move(ev, false); }
    function moveOuter(ev) { move(ev, true); }
    function upInner(ev) { finish(ev, false); }
    function upOuter(ev) { finish(ev, true); }
    function cleanup() {
      doc.removeEventListener('mousemove', moveInner);
      doc.removeEventListener('mouseup', upInner);
      document.removeEventListener('mousemove', moveOuter);
      document.removeEventListener('mouseup', upOuter);
      m04Dragging = false;
    }
    function finish(ev, viaParent) {
      cleanup();
      if (!moved && frameY(ev.clientY, viaParent) === startY) return; // a press without movement writes nothing
      var px = heightAt(ev.clientY, viaParent);
      paint(px);
      if (!activeRecord || activeRecord.question_id !== active.qid || !m04Active ||
          m04Active.qid !== active.qid || m04Active.slot !== active.slot ||
          !panel || panel.hidden || !panel.contains(active.slot) || !m04Edit(active.slot, { custom_px: px })) {
        boxes.forEach(function (box, i) {
          box.style.minHeight = before[i].minHeight;
          box.style.boxSizing = before[i].boxSizing;
          box.style.height = before[i].height;
        });
      } else {
        // The panel's own row of sizes shows Custom at once.
        active.slot.dispatchEvent(new Event('m04-dragged'));
      }
      m04Queue();
    }
    doc.addEventListener('mousemove', moveInner);
    doc.addEventListener('mouseup', upInner);
    document.addEventListener('mousemove', moveOuter);
    document.addEventListener('mouseup', upOuter);
  }
  function m04Follow() {
    // Every panel populate: show the handle only while this part's Height control is on screen.
    var slots = panel && activeRecord ? Array.prototype.slice.call(panel.querySelectorAll('[data-insp-widget-slot="' + M04_ID + '"]')) : [];
    var slot = slots.indexOf(m04Last) >= 0 ? m04Last : slots[0];
    m04Active = slot && slot.m04ControlId ? { slot: slot, qid: activeRecord.question_id, type: activeRecord.type } : null;
    m04Queue();
  }
  on('populate', m04Follow);

  window.__LG_INSPECTOR__.widget(M04_ID, {
    mount: function (slot, ctx) {
      slot.m04ControlId = ctx.controlId;
      slot.paintHeight = function () { m04Paint(slot); };
      if (ctx.controlId === 'part-slider/style/more-style/height' || ctx.controlId === 'part-story/style/more-placement/height') {
        var input = slot.slotPixels = document.createElement('input');
        input.type = 'number';
        input.className = 'form-input';
        input.min = '4';
        input.max = '600';
        input.style.width = '6em';
        input.setAttribute('aria-label', 'Height (px)');
        input.addEventListener('change', function () {
          if (input.value && input.checkValidity()) m04Edit(slot, { custom_px: Number(input.value), exact: true });
          else m04Paint(slot);
        });
        slot.appendChild(input);
      }
      slot.setPicturePixels = function (value) { m04Edit(slot, value); };
      slot.addEventListener('click', function (event) {
        var button = event.target.closest('[data-insp-option]');
        if (!button || button.disabled || populating) return;
        var caption = button.getAttribute('data-insp-option');
        m04Last = slot;
        if (m04Active && m04Active.slot !== slot) m04Active = { slot: slot, qid: m04Active.qid, type: m04Active.type };
        if (caption === M04_CUSTOM) {
          if (slot.slotPixels) {
            if (m04Caption(slot.m04Value) !== M04_CUSTOM) m04Edit(slot, { custom_px: 96, exact: true });
            slot.slotPixels.focus();
            return;
          }
          if (slot.picturePixels) { slot.picturePixels.focus(); return; }
          // Custom has no fixed value: the canvas drag supplies the pixels.
          if (m04Caption(slot.m04Value) !== M04_CUSTOM) { slot.m04Hint = true; m04Paint(slot); }
          m04Queue();
          return;
        }
        m04Edit(slot, caption === 'Auto' ? undefined : M04_PRESETS[caption]);
      });
    },
    populate: function (record, slot, ctx) {
      slot.m04ControlId = ctx.controlId;
      // A minimum below the list's content height has no visible effect.
      if (ctx.controlId.indexOf('part-iconlist/') === 0) {
        slot.querySelectorAll('[data-insp-option]').forEach(function (button) {
          if (M04_PRESETS[button.getAttribute('data-insp-option')]) button.remove();
        });
      }
      var size = m04Size(record);
      slot.m04Value = size && size.height !== undefined ? cloneRecord(size.height) : undefined;
      if (slot.slotPixels) {
        var held = record.look && record.look.slot && record.look.slot['size.height'];
        slot.hadSlotHeight = typeof held === 'string' && held.endsWith('px');
        if (slot.hadSlotHeight) slot.m04Value = { custom_px: parseInt(held, 10), exact: true };
      }
      // These parts left a stored height undrawn before; one picked now is marked, and only that one is drawn.
      slot.m04Marks = record.type === 'TwoButtonYesNo' || !!record.props && record.props.choice_source === 'vehicle';
      // Where the last height chosen stands. Cards drawn from the look have one height for both rows: theirs is written there.
      slot.m04Stands = slot.m04Marks && record.type !== 'ButtonAnswerGroup';
      // A box of Create account: dragged pixels belong to all the form's boxes.
      slot.m04Id = record.question_id;
      slot.m04Account = !!window.__LG_INSPECTOR__.accountMembers && window.__LG_INSPECTOR__.accountMembers().some(function (part) {
        return part.question_id === record.question_id;
      });
      slot.m04Shown = !!(size && size.height_shown === true);
      slot.m04Hint = false;
      m04Paint(slot);
    },
    collect: function (scratch, slot) {
      var size = m04Size(scratch);
      var next = size ? cloneRecord(size) : {};
      var exact = slot.slotPixels && slot.m04Value && slot.m04Value.exact;
      if (slot.slotPixels && (exact || slot.hadSlotHeight)) {
        var values = Object.assign({}, scratch.look && scratch.look.slot);
        if (exact) values['size.height'] = slot.m04Value.custom_px + 'px';
        else delete values['size.height'];
        writePath(scratch, 'look.slot', Object.keys(values).length ? values : undefined);
      }
      if (exact || slot.m04Value === undefined) delete next.height;
      else next.height = cloneRecord(slot.m04Value);
      if (slot.m04Value !== undefined && slot.m04Shown) next.height_shown = true;
      else delete next.height_shown;
      // Auto removes the height; an emptied size is removed too (an empty size draws the theme height).
      writePath(scratch, 'design_overrides.size', Object.keys(next).length ? next : undefined);
    }
  });`,
  },
});
