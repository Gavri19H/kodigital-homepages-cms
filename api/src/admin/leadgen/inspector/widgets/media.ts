import { MEDIA_PENDING_REF } from "../../../../public/view-models/media-url";
import { dynInspectorGroups } from "../../dynamic/slots";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "media";

function mediaHtml(): string {
  const group = dynInspectorGroups().find(item => item.key === "media");
  return `<div class="lg-choice-image-row">
    <img class="lg-choice-thumb" data-insp-media-thumb alt="" hidden>
    <input class="form-input" data-insp-media-key type="text" aria-label="Picture" placeholder="Image URL">
    <button type="button" class="btn btn-sm btn-outline" data-insp-media-choose>Choose…</button>
  </div>
  <div data-insp-media-group hidden>
    <template>${group?.html() ?? ""}</template>
    <span data-insp-media-custom hidden>Custom (kept)</span>
  </div>`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "4",
  // Each binding owns its configured picture path and, for ImageBlock, optionally props.dyn.media.
  owns: [],
  source: {
    kind: "script",
    html: mediaHtml,
    script: `
  var mediaGroup = dynGroupWidget('media', 'Media');

  function picturePath(record, ctx) {
    var path = ctx.config && ctx.config.path;
    if (typeof path === 'string' && path) return resolveRowPath(record, path, ctx.row);
  }
  function pictureText(stored) {
    return stored == null || stored === '${MEDIA_PENDING_REF}' ? '' : String(stored);
  }
  function showThumb(slot) {
    if (typeof setChoiceThumb === 'function') {
      setChoiceThumb(slot.querySelector('[data-insp-media-thumb]'), slot.mediaKey.value);
    }
  }
  function runMediaGroup(method, record, root) {
    // The existing group looks up this ID inside its root. Keep the visible label
    // bound to this slot's own input between calls, including while the picker is open.
    var file = root.mediaFile;
    var id = file.id;
    file.setAttribute('id', 'lg-l3-video-file');
    try { mediaGroup[method](record, root); }
    finally { file.setAttribute('id', id); }
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var input = slot.mediaKey = slot.querySelector('[data-insp-media-key]');
      var choose = slot.querySelector('[data-insp-media-choose]');
      var caption = slot.closest('[data-insp-control]').querySelector('.form-label');
      if (caption) input.setAttribute('aria-label', caption.textContent);
      function keyEdited() {
        slot.mediaKeyTouched = true;
        showThumb(slot);
      }
      input.addEventListener('input', keyEdited);
      input.addEventListener('change', keyEdited);
      choose.addEventListener('click', function () {
        if (!input.readOnly && typeof openMediaPicker === 'function') {
          openMediaPicker({ input: input, onpick: function () {
            input.dispatchEvent(new Event('input', { bubbles: true }));
          } });
        }
      });
      // L6b-31 replaced the dialog's #lg-media-library-btn with [data-picture-library] (widgets/ai-pictures.ts).
      var library = document.querySelector('#lg-media-picker [data-picture-library]');
      var address = ctx.covered && ctx.covered['part-picture/content/or-a-web-address'];
      if (library && (address || ctx.controlId.indexOf('part-beforeafter/content/') === 0)) {
        if (!address) input.hidden = true;
        var actions = library.parentNode;
        var tab = document.getElementById(library.closest('[role="tabpanel"]').getAttribute('aria-labelledby'));
        slot.mediaActions = actions.cloneNode(true);
        each(slot.mediaActions, 'button', function (button, index) {
          var original = actions.querySelectorAll('button')[index];
          button.addEventListener('click', function () {
            if (choose.disabled) return;
            choose.click();
            tab.click();
            // FIX-X8 (C-30): Upload here uploads this row's picture (the picker's target), not only into the library.
            var dialog = document.getElementById('lg-media-picker');
            if (original.hasAttribute('data-ai-upload') && dialog && typeof dialog.chooseLibraryFiles === 'function') dialog.chooseLibraryFiles(true);
            else original.click();
          });
        });
        // The generic picker may have supplied actions before this slot mounted.
        if (choose.pictureActions) choose.pictureActions.remove();
        choose.hidden = true;
        choose.parentNode.appendChild(slot.mediaActions);
      }
      slot.querySelector('[data-insp-media-thumb]').addEventListener('click', function () { choose.click(); });

      if (!ctx.config || ctx.config.mediaGroup !== true) return;
      var root = slot.querySelector('[data-insp-media-group]');
      root.mediaCovered = ctx.covered;
      var template = root.querySelector('template');
      var content = template.content;
      var file = content.querySelector('#lg-l3-video-file');
      if (!file) return;
      var id = 'lg-insp-video-' + ctx.controlId;
      file.setAttribute('id', id);
      content.querySelector('label[for="lg-l3-video-file"]').setAttribute('for', id);
      each(content, 'input[type="radio"]', function (radio) {
        radio.setAttribute('name', 'lg-insp-media-' + ctx.controlId);
      });
      root.mediaFile = file;
      root.appendChild(content);
      root.removeChild(template);
      // Brief step 29 (C-15): on a Picture, Content › Show is the one Picture / Video / Moving picture choice; these
      // radios stay as its hidden mirror (P05 Show checks them), never a second control.
      var entryPanel = slot.closest('[data-insp-entry]');
      if (entryPanel && entryPanel.querySelector('[data-insp-control="part-picture/content/show"]')) {
        var kinds = root.querySelector('[role="radiogroup"]');
        if (kinds) kinds.hidden = true;
      }
      function groupEdited() {
        if (root.hidden) return;
        root.mediaTouched = true;
        // The classic collector also reveals the video controls and refreshes their values.
        runMediaGroup('collect', root.mediaDraft, root);
        root.querySelector('[data-insp-media-custom]').hidden = true;
      }
      root.addEventListener('input', groupEdited);
      root.addEventListener('change', groupEdited);
    },
    populate: function (record, slot, ctx) {
      var path = picturePath(record, ctx);
      var stored = path === undefined ? undefined : readPath(record, path);
      var input = slot.mediaKey;
      var root = slot.querySelector('[data-insp-media-group]');
      // A picker holds its input element. Once this slot belongs to another part
      // or row, a pending upload or selection must not fill the reused element.
      if (slot.mediaSnapshot !== state.snapshot && typeof mediaPickTarget !== 'undefined' && mediaPickTarget &&
          mediaPickTarget.input && (mediaPickTarget.input === input || mediaPickTarget.input === root.mediaFile)) {
        closeMediaPicker();
      }
      input.value = pictureText(stored);
      slot.mediaInitialValue = input.value;
      slot.mediaSnapshot = state.snapshot;
      slot.mediaKeyTouched = false;
      input.readOnly = path === undefined || !!(record.props && record.props.source === 'auto_logo');
      slot.querySelector('[data-insp-media-choose]').disabled = input.readOnly || typeof openMediaPicker !== 'function';
      if (slot.mediaActions) slot.mediaActions.hidden = input.readOnly;
      showThumb(slot);

      root.hidden = !root.mediaFile || input.readOnly || record.type !== 'ImageBlock';
      root.mediaTouched = false;
      if (!root.mediaFile || record.type !== 'ImageBlock') return;
      root.mediaDraft = cloneRecord(record);
      runMediaGroup('populate', record, root);
      root.querySelector('[data-insp-media-custom]').hidden = Array.prototype.some.call(
        root.querySelectorAll('input[type="radio"]'), function (radio) { return radio.checked; });
    },
    collect: function (scratch, slot, ctx) {
      var input = slot.mediaKey;
      var path = picturePath(scratch, ctx);
      if (path === undefined || input.readOnly || (scratch.props && scratch.props.source === 'auto_logo')) return;
      if (slot.mediaKeyTouched) {
        // Studio can accept a collected record without repopulating the controls.
        var initial = slot.mediaSnapshot === state.snapshot ? slot.mediaInitialValue : pictureText(readPath(state.snapshot, path));
        if (input.value !== initial) writePath(scratch, path, input.value === '' ? undefined : input.value);
      }
      var root = slot.querySelector('[data-insp-media-group]');
      if (!root.hidden && root.mediaTouched) runMediaGroup('collect', scratch, root);
    }
  });`,
  },
});
