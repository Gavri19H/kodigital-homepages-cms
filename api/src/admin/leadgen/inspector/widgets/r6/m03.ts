// Inspector widgets of full-editor slice M03 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m03-ids.ts, in that order.
//
// r6-m03 — Style › More placement (More style) › "Side by side with the next part": No · Yes (up to 3 in a row)
// (catalogue 0-shared.js:54). spec/std/M03.ts binds the control on every part entry as the action
// SIDE_BY_SIDE_ACTION; this script registers that action and shows the stored state.
//
// Stored: today's placement row (content-schema.ts:726–741). "Yes" = this part and the next sibling share one
// `layout.row` id; "No" = they do not. The edit goes through the Studio's own row helpers (ui-section-studio.ts
// joinRowBeside / leaveRow), the same ones a canvas drag uses: eligibility, the three-part limit, contiguity, the
// one-member remainder cleanup and one Undo step. Opening the part, or picking the option already shown, writes
// nothing. A part with no next part, a next part that cannot sit in a row, or a full row shows "Yes" disabled with
// the reason under the chips.
import { registerInspectorWidget } from "../../adapter";
import { SIDE_BY_SIDE_TEXT, SIDE_BY_SIDE_KEEP, SIDE_BY_SIDE_ACTION, SIDE_BY_SIDE_NO, SIDE_BY_SIDE_YES } from "../../spec/std/M03";
import { NUDGE_ACTION, NUDGE_LIMIT_PX, NUDGE_STEPS, REMOVE_FROM_ROW_ACTION } from "../../spec/std/M03";
import { IDS } from "./m03-ids";

export { SIDE_BY_SIDE_TEXT };
export const M03_WIDGET_ID = IDS[0]!;
// content-schema.ts LEADGEN_MAX_ROW_MEMBERS (the Studio mirrors it as MAX_ROW_MEMBERS).
const MAX_ROW_MEMBERS = 3;

// FULL-FH: the other two placement actions of the same catalogue group, on the same stored `layout`
// (content-schema.ts validatePlacementLayout): "When it sits in a row with other parts › Take out of the row" and
// "Fine-tune position (up to 48 px each way)". Both run the Studio's own placement code — removeSelectedFromRow (the
// classic inspector's "Remove from row": clearNodeRow + the one-member remainder cleanup) and stepPlacementNudge
// (layout.nudge_x / nudge_y, clamped to ±48 px, 0 removes the key) — with one Undo step each.
export const PLACEMENT_TEXT = {
  notInRow: "Not in a row. Use Beside next part.",
  // The Studio's placement rule (placementEligible) and the server's (LEADGEN_PLACEMENT_EXCLUDED_TYPES / frame parts).
  fixed: "This part’s position is set in the Quote Builder, so it cannot be fine-tuned here.",
  canvas: "Open this part on the Studio canvas to move it.",
} as const;

const script = `
  var api = window.__LG_INSPECTOR__;
  if (!api || typeof api.action !== 'function' || typeof api.on !== 'function') return;
  var KEEP = ${JSON.stringify(SIDE_BY_SIDE_KEEP)};
  var ACTION = ${JSON.stringify(SIDE_BY_SIDE_ACTION)};
  var YES = ${JSON.stringify(SIDE_BY_SIDE_YES)};
  var NO = ${JSON.stringify(SIDE_BY_SIDE_NO)};
  var MAX = ${MAX_ROW_MEMBERS};
  var TEXT = ${JSON.stringify(SIDE_BY_SIDE_TEXT)};
  var REMOVE = ${JSON.stringify(REMOVE_FROM_ROW_ACTION)};
  var NUDGE = ${JSON.stringify(NUDGE_ACTION)};
  var NUDGE_STEPS = ${JSON.stringify(NUDGE_STEPS)};
  var NUDGE_LIMIT = ${NUDGE_LIMIT_PX};
  var PLACE = ${JSON.stringify(PLACEMENT_TEXT)};

  function studioReady() {
    return typeof findRef === 'function' && typeof nodeRowId === 'function' &&
      typeof joinRowBeside === 'function' && typeof leaveRow === 'function';
  }
  function current() {
    var node = api.studio && typeof api.studio.selected === 'function' ? api.studio.selected() : null;
    if (!node && typeof activeRecord !== 'undefined') node = activeRecord;
    return node || null;
  }
  function eligible(node) {
    // R6 C-13: side-by-side rows also take the Button (ContinueButton); its other placement stays the Quote Builder's.
    if (node && node.type === 'ContinueButton') return true;
    return typeof placementEligible === 'function' ? placementEligible(node) : true;
  }
  // R6 C-13: the Studio's own row helper (joinRowBeside) refuses placement-excluded parts. For this action only, the
  // Button (ContinueButton) may join a row; the Studio script itself is unchanged (flag-off Studio stays byte-identical).
  function withButtonRows(run) {
    var original = placementEligible;
    placementEligible = function (node) { return original(node) || (!!node && node.type === 'ContinueButton'); };
    try { run(); } finally { placementEligible = original; }
  }
  function members(list, rowId) {
    var n = 0;
    for (var i = 0; i < list.length; i++) if (nodeRowId(list[i]) === rowId) n++;
    return n;
  }
  // Where this part stands: its next sibling, both row ids, whether they already share a row, and why "Yes" cannot
  // be picked ('' = it can).
  function placement(node) {
    if (!node || !node.question_id || !studioReady()) return null;
    var ref = findRef(node.question_id);
    if (!ref || ref.node !== node) return null;
    var next = ref.list[ref.index + 1] || null;
    var row = inRow(node) ? nodeRowId(node) : null;
    var nextRow = inRow(next) ? nodeRowId(next) : null;
    var together = !!row && row === nextRow;
    var reason = '';
    if (!together) {
      if (!next) reason = TEXT.last;
      else if (!eligible(node)) reason = TEXT.excludedSelf;
      else if (!eligible(next)) reason = TEXT.excluded;
      else if (row && nextRow) reason = TEXT.otherRow;
      else if ((row || nextRow) && members(ref.list, row || nextRow) >= MAX) reason = TEXT.full;
    }
    return { ref: ref, next: next, row: row, together: together, reason: reason };
  }
  function fields() {
    var found = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-insp-action="' + ACTION + '"]'), function (button) {
      var field = button.closest('[data-insp-control]');
      if (field && found.indexOf(field) === -1) found.push(field);
    });
    return found;
  }
  function note(field) {
    var el = field.querySelector('[data-m03-note]');
    if (!el) {
      el = document.createElement('p');
      el.className = 'form-help';
      el.setAttribute('data-m03-note', '');
      el.setAttribute('role', 'status');
      field.appendChild(el);
    }
    return el;
  }
  function keptOnPhones(info) {
    return info && info.together && info.ref.list.some(function (node) {
      return nodeRowId(node) === info.row && node.layout.mobile === 'keep';
    });
  }
  function inRow(node) {
    var ref = node && node.question_id && studioReady() ? findRef(node.question_id) : null;
    var row = ref && ref.node === node ? nodeRowId(node) : null;
    return !!row && [ref.index - 1, ref.index + 1].some(function (at) { return nodeRowId(ref.list[at]) === row; });
  }
  var following = null;
  function followRow() {
    if (api.showAlignmentInRow) api.showAlignmentInRow(inRow(current()));
    // The Studio is there only after this script has run.
    if (following === api.studio || !api.studio || typeof api.studio.on !== 'function') return;
    following = api.studio;
    following.on('change', followRow);
  }
  function refresh() {
    var info = placement(current());
    var keep = keptOnPhones(info);
    var reason = info ? info.reason : TEXT.canvas;
    fields().forEach(function (field) {
      Array.prototype.forEach.call(field.querySelectorAll('[data-insp-action="' + ACTION + '"]'), function (button) {
        var caption = button.getAttribute('data-insp-option');
        var together = !!(info && info.together);
        button.setAttribute('aria-pressed', String(caption === (together ? (keep ? KEEP : YES) : NO)));
        if (caption === NO) return;
        button.disabled = !!reason;
        if (!button.rowTitle) button.rowTitle = button.title || caption;
        button.title = reason || button.rowTitle;
      });
      var help = note(field);
      help.textContent = reason;
      help.hidden = !reason;
    });
  }
  api.action(ACTION, function (ctx) {
    var node = ctx.record;
    var keep = ctx.caption === KEEP;
    var want = keep || ctx.caption === YES ? true : ctx.caption === NO ? false : null;
    if (!node || node !== current() || want === null) return;
    var info = placement(node);
    if (!info || (!info.together && !want)) { refresh(); return; }
    if (info.together && want) {
      if (keptOnPhones(info) === keep) return;
      keepDraft(node);
      setRowPhones(info.ref.list, info.row, keep);
      api.studio.afterModelChange();
      refresh();
      return;
    }
    if (want && info.reason) {
      if (typeof showRefusal === 'function') showRefusal(info.reason);
      refresh();
      return;
    }
    var studio = ctx.studio || api.studio;
    // Keep the part's unsaved inspector edits before the Studio takes its Undo snapshot (swapType does the same).
    if (api.collect(node).changed) api.select(node);
    if (!want) {
      // Split between this part and the next. In a row of three the two still-adjacent members stay together.
      var previous = info.ref.list[info.ref.index - 1];
      leaveRow(previous && nodeRowId(previous) === info.row ? info.next.question_id : node.question_id);
      if (studio && typeof studio.afterModelChange === 'function') studio.afterModelChange();
    } else if (info.row) {
      // The next part joins this part's row.
      withButtonRows(function () { joinRowBeside(info.next.question_id, node.question_id, 'right', keep); });
      if (current() !== node && studio && typeof studio.select === 'function') studio.select(node.question_id);
    } else {
      // This part joins the next part's row, or the two start a new row.
      withButtonRows(function () { joinRowBeside(node.question_id, info.next.question_id, 'left', keep); });
    }
    refresh();
    refreshPlacement();
  });
  api.on('populate', refresh);
  refresh();
  api.on('populate', followRow);

  // FULL-FH: Take out of the row / Fine-tune position.
  function placementReady() {
    return studioReady() && typeof removeSelectedFromRow === 'function' && typeof stepPlacementNudge === 'function' &&
      typeof cleanupLayout === 'function' && typeof selectedNode === 'function' && typeof afterModelChange === 'function';
  }
  function selectedPart() {
    var node = current();
    return node && placementReady() && node.question_id && selectedNode() === node ? node : null;
  }
  // R6 C-26: the Button (ContinueButton) takes a fine-tune position too (content-schema.ts accepts nudge_x / nudge_y on
  // it; presets.ts draws it inline and in the Continue slot). Other placement-excluded parts stay the Quote Builder's.
  function nudgeEligible(node) {
    return !!node && (node.type === 'ContinueButton' || placementEligible(node));
  }
  function nudgeOf(node) {
    var layout = node && node.layout && typeof node.layout === 'object' ? node.layout : {};
    return api.positionOf({ x: layout.nudge_x, y: layout.nudge_y }, 1, true);
  }
  function hasNudge(node) {
    return !!(node && node.layout && (node.layout.nudge_x !== undefined || node.layout.nudge_y !== undefined));
  }
  function actionFields(action) {
    var found = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-insp-action="' + action + '"]'), function (button) {
      var field = button.closest('[data-insp-control]');
      if (field && found.indexOf(field) === -1) found.push(field);
    });
    return found;
  }
  function placementNote(field) {
    var el = field.querySelector('[data-fh-placement-note]');
    if (!el) {
      el = document.createElement('p');
      el.className = 'form-help';
      el.setAttribute('data-fh-placement-note', '');
      el.setAttribute('role', 'status');
      field.appendChild(el);
    }
    return el;
  }
  function refreshPlacement() {
    // Outside the Studio (no placement code on the page) the rows are left as drawn.
    if (!placementReady()) return;
    var node = selectedPart();
    var together = inRow(node);
    actionFields(REMOVE).forEach(function (field) {
      if (field.hidden !== !together) field.hidden = !together;
      var reason = !node ? PLACE.canvas : together ? '' : PLACE.notInRow;
      Array.prototype.forEach.call(field.querySelectorAll('[data-insp-action="' + REMOVE + '"]'), function (button) {
        // As with Adjust position, keep focus when this press disables the action.
        button.disabled = !node;
        button.setAttribute('aria-disabled', String(!!reason));
        if (!button.rowTitle) button.rowTitle = button.title || button.getAttribute('data-studio-caption') || button.textContent;
        button.title = reason || button.rowTitle;
      });
      var help = placementNote(field);
      help.textContent = reason;
      help.hidden = !reason;
    });
    var movable = nudgeEligible(node);
    var moved = nudgeOf(node);
    actionFields(NUDGE).forEach(function (field) {
      var reason = !node ? PLACE.canvas : movable ? '' : PLACE.fixed;
      Array.prototype.forEach.call(field.querySelectorAll('[data-insp-action="' + NUDGE + '"]'), function (button) {
        var caption = button.getAttribute('data-studio-caption') || button.textContent;
        var step = NUDGE_STEPS[caption];
        // An arrow stops at 48 px that way; Reset needs a move to undo.
        var off = !!reason || (caption === 'Reset' ? !hasNudge(node)
          : !!step && moved[step[0]] === (step[1] < 0 ? -NUDGE_LIMIT : NUDGE_LIMIT));
        // A native disabled button loses focus on the last step and on Reset.
        // The action below already ignores a press that would not change the value.
        button.disabled = !!reason;
        button.setAttribute('aria-disabled', String(off));
        if (reason) button.setAttribute('title', reason); else button.removeAttribute('title');
      });
      var help = placementNote(field);
      help.textContent = reason || api.positionText(moved, false);
      help.hidden = false;
    });
  }
  // Keep the part's unsaved inspector edits before the Studio takes its Undo snapshot (as Side by side does).
  function keepDraft(node) { if (api.collect(node).changed) api.select(node); }
  api.action(REMOVE, function (ctx) {
    var node = selectedPart();
    if (!node || ctx.record !== node || !inRow(node)) { refreshPlacement(); return; }
    keepDraft(node);
    // Leaving the middle in place separates the two neighbours. Split once
    // before removal so the normal singleton cleanup finishes in one Undo.
    var info = placement(node);
    if (info && info.together && nodeRowId(info.ref.list[info.ref.index - 1]) === info.row) {
      leaveRow(info.next.question_id);
    }
    removeSelectedFromRow();
    refresh();
    refreshPlacement();
    // Leave the row disappears. Continue at the visible Beside next part choice.
    var beside = fields().find(function (field) { return field.getClientRects().length; });
    if (beside) {
      var next = Array.prototype.find.call(beside.querySelectorAll('select,button[aria-pressed=true]'), function (el) {
        return !el.disabled && el.getClientRects().length;
      });
      if (next) next.focus();
    }
  });
  api.action(NUDGE, function (ctx) {
    var node = selectedPart();
    if (!node || ctx.record !== node || !nudgeEligible(node)) { refreshPlacement(); return; }
    var moved = nudgeOf(node);
    if (ctx.caption === 'Reset') {
      if (!hasNudge(node)) return;
      keepDraft(node);
      delete node.layout.nudge_x;
      delete node.layout.nudge_y;
      cleanupLayout(node);
      if (typeof populatePlacementControls === 'function') populatePlacementControls(node);
      if (typeof applyCanvasDecoration === 'function') applyCanvasDecoration();
      afterModelChange();
    } else {
      var step = NUDGE_STEPS[ctx.caption];
      if (!step) return;
      var next = Math.max(-NUDGE_LIMIT, Math.min(NUDGE_LIMIT, moved[step[0]] + step[1]));
      if (next === moved[step[0]]) { refreshPlacement(); return; }
      keepDraft(node);
      if (moved.custom) {
        delete node.layout.nudge_x;
        delete node.layout.nudge_y;
      }
      stepPlacementNudge(step[0], step[1]);
    }
    refreshPlacement();
  });
  api.on('populate', refreshPlacement);
  refreshPlacement();
`;

registerInspectorWidget({
  id: M03_WIDGET_ID,
  lane: "1",
  owns: ["layout.row"],
  source: { kind: "script", html: () => "", script },
});
