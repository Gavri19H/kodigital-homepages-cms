import { L3_TEXT_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "scratch-content";

// R1-tm: the Scratch card's "Hidden text" and "Cover" (dynamic/l3/options.ts scratch group).
// Hidden text is the text of the card's first text part (L3_TEXT_TYPES), the copy the cover hides;
// a card with no text part gets one TextBlock child when text is typed. Cover: "A picture" stores
// cover "picture" (the first ImageBlock child is the cover); "Theme colour" keeps the stored theme
// role, or brand_primary (the Add part default, studio/add-part.ts) when the cover was a picture.
// config.cover names the covered "Cover" chips row.
// FIX-W1 (M3): Under the cover › Picture on a card with no picture under the cover opens the picture picker at once
// and stays unpressed (Save stays off) until a picture is chosen; the chosen picture is added as an ImageBlock child.
// config.under names the "Under the cover" chips row (its own scalar binding writes props.dyn.scratch.under_cover).
registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6a",
  owns: ["props.dyn.scratch.cover", "children"],
  source: {
    kind: "script",
    html: () => `<input class="form-input" type="text" data-insp-input aria-label="Hidden text">`,
    script: `
  var scratchTextTypes = ${JSON.stringify(L3_TEXT_TYPES)};
  function scratchTextIndex(record) {
    var kids = record && Array.isArray(record.children) ? record.children : [];
    for (var i = 0; i < kids.length; i++) {
      if (kids[i] && typeof kids[i] === 'object' && scratchTextTypes.indexOf(kids[i].type) !== -1) return i;
    }
    return -1;
  }
  function scratchCoverLabel(cover) {
    return cover === 'picture' ? 'A picture' : 'Theme colour';
  }
  function scratchPicturesUnder(record, coverLabel) {
    var kids = record && Array.isArray(record.children) ? record.children : [];
    var pictures = kids.filter(function (kid) { return kid && kid.type === 'ImageBlock'; }).length;
    return pictures - (coverLabel === 'A picture' ? 1 : 0);
  }
  function scratchPressed(row) {
    var button = row && row.querySelector('[data-insp-option][aria-pressed="true"]');
    return button ? button.getAttribute('data-insp-option') : undefined;
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var input = slot.querySelector('input');
      input.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
      var view = slot.scratchContent = { input: input, coverRow: ctx.config && ctx.covered[ctx.config.cover] };
      var entry = slot.closest('[data-insp-entry]');
      var underRow = ctx.config && ctx.config.under && entry &&
        entry.querySelector('[data-insp-control="' + ctx.config.under + '"]');
      if (!underRow) return;
      var picked = document.createElement('input');
      picked.type = 'hidden';
      slot.appendChild(picked);
      view.underRow = underRow;
      view.picked = picked;
      // Runs before the editor's own chip handler on the panel root: without a picture under the cover, Picture
      // is not pressed and nothing is edited; the picker opens, and only a chosen picture presses it.
      underRow.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-option]');
        if (!button || button.disabled || button.getAttribute('data-insp-option') !== 'Picture') return;
        if (button.getAttribute('aria-pressed') === 'true' || view.picked.value) return;
        if (scratchPicturesUnder(view.record, scratchPressed(view.coverRow) || view.coverLabel) > 0) return;
        event.stopPropagation();
        var studio = window.__LG_INSPECTOR__.studio;
        if (!studio || typeof studio.openMediaPicker !== 'function') return;
        var record = view.record;
        studio.openMediaPicker({ input: picked, onpick: function () {
          // A picture chosen after the selection moved on belongs to no card.
          if (view.record !== record || !picked.value) { picked.value = ''; return; }
          Array.prototype.forEach.call(underRow.querySelectorAll('[data-insp-option]'), function (option) {
            option.setAttribute('aria-pressed', String(option === button));
          });
          window.__LG_INSPECTOR__.onInput(ctx.controlId);
          window.__LG_INSPECTOR__.onInput(ctx.config.under);
        } });
      });
    },
    populate: function (record, slot) {
      var view = slot.scratchContent;
      view.record = record;
      if (view.picked) view.picked.value = '';
      var index = scratchTextIndex(record);
      var text = index === -1 ? undefined : readPath(record, 'children.' + index + '.props.text');
      view.text = typeof text === 'string' ? text : '';
      view.input.value = view.text;
      view.cover = readPath(record, 'props.dyn.scratch.cover');
      view.coverLabel = scratchCoverLabel(view.cover);
      if (view.coverRow) {
        Array.prototype.forEach.call(view.coverRow.querySelectorAll('[data-insp-option]'), function (button) {
          button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === view.coverLabel));
        });
      }
    },
    collect: function (scratch, slot) {
      var view = slot.scratchContent;
      var pressed = scratchPressed(view.coverRow);
      if (pressed !== undefined && pressed !== view.coverLabel) {
        var role = typeof view.cover === 'string' && view.cover !== 'picture' ? view.cover : 'brand_primary';
        writePath(scratch, 'props.dyn.scratch.cover', pressed === 'A picture' ? 'picture' : role);
      }
      var media = view.picked && view.picked.value;
      if (media && scratchPressed(view.underRow) === 'Picture' && !(scratch.children || []).some(function (kid) {
        return kid && kid.type === 'ImageBlock' && kid.props && kid.props.logoMediaId === media;
      })) {
        if (!Array.isArray(scratch.children)) scratch.children = [];
        scratch.children.push({ type: 'ImageBlock',
          question_id: 'q_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36),
          props: { logoMediaId: media, alt: 'Picture under the cover' } });
      }
      var typed = view.input.value;
      if (typed === view.text) return;
      var index = scratchTextIndex(scratch);
      if (index !== -1) {
        writePath(scratch, 'children.' + index + '.props.text', typed);
      } else if (typed.trim() !== '') {
        if (!Array.isArray(scratch.children)) scratch.children = [];
        scratch.children.push({ type: 'TextBlock',
          question_id: 'q_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36),
          props: { text: typed } });
      }
    }
  });`,
  },
});
