import { L3_TEXT_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "scratch-content";

// R1-tm: the Scratch card's "Hidden text" and "Cover" (dynamic/l3/options.ts scratch group).
// Hidden text is the text of the card's first text part (L3_TEXT_TYPES), the copy the cover hides;
// a card with no text part gets one TextBlock child when text is typed. Cover: "A picture" stores
// cover "picture" (the first ImageBlock child is the cover); "Theme colour" keeps the stored theme
// role, or brand_primary (the Add part default, studio/add-part.ts) when the cover was a picture.
// config.cover names the covered "Cover" chips row.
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
  function scratchPressed(row) {
    var button = row && row.querySelector('[data-insp-option][aria-pressed="true"]');
    return button ? button.getAttribute('data-insp-option') : undefined;
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var input = slot.querySelector('input');
      input.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
      slot.scratchContent = { input: input, coverRow: ctx.config && ctx.covered[ctx.config.cover] };
    },
    populate: function (record, slot) {
      var view = slot.scratchContent;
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
