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
import { SIDE_BY_SIDE_ACTION, SIDE_BY_SIDE_NO, SIDE_BY_SIDE_YES } from "../../spec/std/M03";
import { IDS } from "./m03-ids";

export const M03_WIDGET_ID = IDS[0]!;
// content-schema.ts LEADGEN_MAX_ROW_MEMBERS (the Studio mirrors it as MAX_ROW_MEMBERS).
const MAX_ROW_MEMBERS = 3;

export const SIDE_BY_SIDE_TEXT = {
  // The Studio's wording for the same cases (inspector-plans.ts refresh; ui-section-studio.ts joinRowBeside).
  last: "Add a part below this one to place them side by side.",
  full: "A row holds at most 3 parts side by side. This row is full.",
  otherRow: "These parts belong to different rows. Take one out of its row first.",
  // content-schema.ts validatePlacementLayout: frame parts and the Continue button are placed by the funnel.
  excluded: "The next part’s position is set in the Quote Builder, so it cannot sit in a row.",
  excludedSelf: "This part’s position is set in the Quote Builder, so it cannot sit in a row.",
  canvas: "Open this part on the Studio canvas to place it side by side.",
} as const;

const script = `
  var api = window.__LG_INSPECTOR__;
  if (!api || typeof api.action !== 'function' || typeof api.on !== 'function') return;
  var ACTION = ${JSON.stringify(SIDE_BY_SIDE_ACTION)};
  var YES = ${JSON.stringify(SIDE_BY_SIDE_YES)};
  var NO = ${JSON.stringify(SIDE_BY_SIDE_NO)};
  var MAX = ${MAX_ROW_MEMBERS};
  var TEXT = ${JSON.stringify(SIDE_BY_SIDE_TEXT)};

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
    var row = nodeRowId(node);
    var nextRow = next ? nodeRowId(next) : null;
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
  function refresh() {
    var info = placement(current());
    var reason = info ? info.reason : TEXT.canvas;
    fields().forEach(function (field) {
      Array.prototype.forEach.call(field.querySelectorAll('[data-insp-action="' + ACTION + '"]'), function (button) {
        var caption = button.getAttribute('data-insp-option');
        var together = !!(info && info.together);
        button.setAttribute('aria-pressed', String(caption === YES ? together : !together));
        if (caption !== YES) return;
        button.disabled = !!reason;
        if (reason) button.setAttribute('title', reason);
        else button.removeAttribute('title');
      });
      var help = note(field);
      help.textContent = reason;
      help.hidden = !reason;
    });
  }
  api.action(ACTION, function (ctx) {
    var node = ctx.record;
    var want = ctx.caption === YES ? true : ctx.caption === NO ? false : null;
    if (!node || node !== current() || want === null) return;
    var info = placement(node);
    if (!info || info.together === want) { refresh(); return; }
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
      withButtonRows(function () { joinRowBeside(info.next.question_id, node.question_id, 'right'); });
      if (current() !== node && studio && typeof studio.select === 'function') studio.select(node.question_id);
    } else {
      // This part joins the next part's row, or the two start a new row.
      withButtonRows(function () { joinRowBeside(node.question_id, info.next.question_id, 'left'); });
    }
    refresh();
  });
  api.on('populate', refresh);
  refresh();
`;

registerInspectorWidget({
  id: M03_WIDGET_ID,
  lane: "1",
  owns: ["layout.row"],
  source: { kind: "script", html: () => "", script },
});
