import { escapeHtml } from "../../../templates/layout";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const SECTION_REVEAL_WIDGET_ID = "section-reveal";

// Section "Order and timing" › "Parts appear" and its covered "Gap between parts".
// Stored as section dyn.reveal = { reveal: "one_by_one", gap_s?: 0.1–5 } (K7b-31, validated by
// public/leadgen/dynamic/l5/index.ts validateSectionReveal). Absent = all at once; absent gap = 0.4 s
// (l5/timeline.ts seconds(limit.gap_s, 0.4, 5)).
export const SECTION_REVEAL_OWNS = ["dyn.reveal"] as const;
export const REVEAL_GAP_SECONDS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5, 2, 3, 5] as const;
const DEFAULT_GAP = 0.4;

const entry = CATALOGUE.find(item => item.id === "section-settings");
const partsAppear = entry?.controls.find(control => control.id === "section-settings/order-and-timing/parts-appear");
const gapControl = "section-settings/order-and-timing/gap-between-parts";
if (!partsAppear?.options || partsAppear.options.length !== 2 || !entry?.controls.some(control => control.id === gapControl)) {
  throw new Error("The catalogue no longer draws Parts appear / Gap between parts as this widget expects.");
}
const [allAtOnce, oneByOne] = partsAppear.options.map(option => option.label) as [string, string];

function html(): string {
  const buttons = [allAtOnce, oneByOne].map(label => {
    const text = escapeHtml(label);
    return `<button type="button" data-insp-option="${text}" aria-label="${text}" aria-pressed="${label === allAtOnce}">${text}</button>`;
  }).join("");
  return `<div class="studio-segmented lg-insp-chips" role="group" aria-label="${escapeHtml(partsAppear!.label)}" data-reveal-parts>${buttons}</div>`;
}

const script = `
  var allAtOnce = ${JSON.stringify(allAtOnce)};
  var oneByOne = ${JSON.stringify(oneByOne)};
  var gapId = ${JSON.stringify(gapControl)};
  var gaps = ${JSON.stringify(REVEAL_GAP_SECONDS)};
  var defaultGap = ${DEFAULT_GAP};
  function own(record, key) {
    return record !== null && typeof record === 'object' && !Array.isArray(record) && Object.prototype.hasOwnProperty.call(record, key);
  }
  function storedReveal(record) {
    var dyn = own(record, 'dyn') ? record.dyn : undefined;
    return own(dyn, 'reveal') ? dyn.reveal : undefined;
  }
  function gapSelect(ctx) {
    var row = ctx.covered && ctx.covered[gapId];
    return row && row.querySelector('select');
  }
  function pressed(slot) {
    var on = slot.querySelector('[data-insp-option][aria-pressed="true"]');
    return on ? on.getAttribute('data-insp-option') : allAtOnce;
  }
  function press(slot, label) {
    Array.prototype.forEach.call(slot.querySelectorAll('[data-insp-option]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  function syncGap(slot, ctx) {
    var select = gapSelect(ctx);
    if (select) select.disabled = pressed(slot) !== oneByOne;
  }
  function fillGap(select, stored) {
    select.textContent = '';
    var kept = stored !== undefined && gaps.indexOf(stored) === -1;
    gaps.forEach(function (seconds) {
      var option = document.createElement('option');
      option.value = String(seconds);
      option.textContent = seconds + ' s';
      select.appendChild(option);
    });
    if (kept) {
      // A stored gap with no matching choice stays as it is until the operator picks one.
      var custom = document.createElement('option');
      custom.value = JSON.stringify(stored);
      custom.textContent = 'Custom (kept)';
      custom.setAttribute('title', String(stored));
      custom.setAttribute('data-insp-custom-kept', '');
      custom.setAttribute('disabled', '');
      select.appendChild(custom);
    }
    select.value = stored === undefined ? String(defaultGap) : kept ? JSON.stringify(stored) : String(stored);
    return select.value;
  }
  widget(${JSON.stringify(SECTION_REVEAL_WIDGET_ID)}, {
    mount: function (slot, ctx) {
      slot.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-option]');
        if (!button || button.disabled || button.getAttribute('aria-pressed') === 'true') return;
        press(slot, button.getAttribute('data-insp-option'));
        syncGap(slot, slot.revealCtx || ctx);
        onInput(ctx.controlId);
      });
    },
    populate: function (record, slot, ctx) {
      var reveal = storedReveal(record);
      var stepped = own(reveal, 'reveal') && reveal.reveal === 'one_by_one';
      var gap = own(reveal, 'gap_s') ? reveal.gap_s : undefined;
      press(slot, stepped ? oneByOne : allAtOnce);
      var select = gapSelect(ctx);
      slot.revealCtx = ctx;
      slot.revealLoaded = { reveal: reveal, gap: gap, gapValue: select ? fillGap(select, gap) : null };
      syncGap(slot, ctx);
    },
    collect: function (record, slot, ctx) {
      var loaded = slot.revealLoaded;
      if (!loaded) return;
      var select = gapSelect(ctx);
      var gap = loaded.gap;
      if (select && select.value !== loaded.gapValue) {
        var picked = Number(select.value);
        if (isFinite(picked)) gap = picked;
      }
      var reveal = storedReveal(record);
      if (pressed(slot) !== oneByOne) {
        if (own(record, 'dyn') && own(record.dyn, 'reveal')) delete record.dyn.reveal;
        return;
      }
      var next = own(reveal, 'reveal') || own(reveal, 'gap_s') ? JSON.parse(JSON.stringify(reveal)) : {};
      next.reveal = 'one_by_one';
      if (gap === undefined) delete next.gap_s;
      else next.gap_s = gap;
      if (!own(record, 'dyn') || record.dyn === null || typeof record.dyn !== 'object') record.dyn = {};
      record.dyn.reveal = next;
    }
  });
`;

registerInspectorWidget({
  id: SECTION_REVEAL_WIDGET_ID,
  lane: "2",
  owns: SECTION_REVEAL_OWNS,
  source: { kind: "script", html, script },
});
