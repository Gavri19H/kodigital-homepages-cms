import { escapeHtml } from "../../../templates/layout";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "ai-pictures";

// The Studio binds the file, prompt and grid IDs to its existing media handlers.
export function renderAiPictures(aiImageAvailable = false): string {
  const entry = CATALOGUE.find(item => item.id === "fn-ai-pictures")!;
  const contents: Record<string, string> = {
    Create: `<label class="form-label" for="lg-media-ai-prompt">Describe the picture once</label>
      <textarea class="form-input" id="lg-media-ai-prompt" rows="3"${aiImageAvailable ? "" : " disabled"}></textarea>
      <button type="button" class="btn btn-sm btn-primary" id="lg-media-ai-generate" disabled>Create picture</button>`,
    Results: '<p class="form-help">No pictures to review.</p>',
    "Size and crop": '<p class="form-help">No picture selected.</p>',
    "Upload and library": `<div class="form-label">Add a picture</div>
      <div class="studio-pair" role="group" aria-label="Add a picture">
        <button type="button" class="btn btn-sm btn-secondary" data-ai-upload>Upload</button>
        <button type="button" class="btn btn-sm btn-secondary" id="lg-media-library-btn">Library</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-create${aiImageAvailable ? "" : " disabled"}>Create with AI</button>
      </div>
      <input type="file" id="lg-media-upload-file" accept="image/*" aria-label="Upload an image" hidden>
      <div class="lg-media-grid" id="lg-media-picker-grid"></div>`,
  };
  const tabs = entry.tabs.map((tab, i) =>
    `<button type="button" class="studio-tab${i === 0 ? " active" : ""}" id="lg-pictures-tab-${i}" role="tab" aria-controls="lg-pictures-panel-${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${escapeHtml(tab)}</button>`
  );
  const panels = entry.tabs.map((tab, i) =>
    `<section role="tabpanel" id="lg-pictures-panel-${i}" aria-labelledby="lg-pictures-tab-${i}"${i === 0 ? "" : " hidden"}>${contents[tab]}</section>`
  );
  return `<div class="studio-tabs" role="tablist" aria-label="Pictures">${tabs.join("")}</div>
    ${panels.join("")}
    <p class="form-help" id="lg-pictures-unavailable" data-ai-unavailable${aiImageAvailable ? " hidden" : ""}>The CMS AI image service is not connected.</p>
    <span class="form-help" id="lg-media-picker-status" role="status"></span>`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6b",
  owns: ["choices.$row.imageMediaId", "choices.$row.image_alt"],
  source: {
    kind: "script",
    // Only the shared dialog may expose the IDs that Studio wires at startup.
    html: () => `<template>${renderAiPictures()}</template>`,
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var dialog = document.querySelector('#lg-media-picker[data-insp-widget-slot="${WIDGET_ID}"]');
  var pendingPick, listening = false;

  function observePick(slot) {
    var bound = slot.pictureRow;
    var choice = bound.choice;
    var image = choice.imageMediaId, alt = choice.image_alt;
    // Studio closes the picker, applies its alt rule, then emits change via
    // afterModelChange (ui-section-studio.ts:16492–16512, :7675, :4693).
    // Upload and AI use this same path without going through the grid button.
    pendingPick = function () {
      if (slot.pictureRow !== bound || (image === choice.imageMediaId && alt === choice.image_alt)) return;
      if (image !== choice.imageMediaId) bound.picked.imageMediaId = true;
      if (alt !== choice.image_alt) bound.picked.image_alt = true;
      if (bound.controlId) inspector.onInput(bound.controlId);
    };
    if (!listening) {
      inspector.studio.on('change', function () {
        if (!pendingPick || !dialog.classList.contains('lg-hidden')) return;
        var finish = pendingPick;
        pendingPick = null;
        finish();
      });
      listening = true;
    }
  }

  function mountRow(slot, actions) {
    var library = actions.querySelector('#lg-media-library-btn');
    var create = actions.querySelector('[data-ai-create]');
    library.removeAttribute('id');
    slot.appendChild(actions);
    var available = dialog.getAttribute('data-ai-image-available') === 'true';
    slot.enablePictureActions = function (enabled) {
      actions.querySelector('[data-ai-upload]').disabled = library.disabled = !enabled;
      create.disabled = !enabled || !available;
    };
    actions.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      var bound = slot.pictureRow;
      if (!button || button.disabled || !bound) return;
      var node = inspector.studio.selected();
      if (!node || node.question_id !== bound.qid || !node.choices) return;
      var index = node.choices.indexOf(bound.choice);
      // Like the row binder (engine.ts:242–250), only fall back to Studio's
      // index/value lookup (ui-section-studio.ts:5046) for a rebuilt list.
      if (index === -1 && node.choices !== bound.list && typeof choiceIndexOf === 'function' &&
          !node.choices.some(function (item) { return bound.list.indexOf(item) !== -1; })) {
        index = choiceIndexOf(node, { index: bound.row, value: bound.choice.value });
      }
      if (index === -1) return;
      bound.list = node.choices;
      bound.choice = node.choices[index];
      inspector.studio.openMediaPicker({ qid: node.question_id, value: { index: index, value: bound.choice.value } });
      observePick(slot);
      if (button === create) return; // The dialog opens on Create with its prompt focused.
      var action = dialog.querySelector(button === library ? '#lg-media-library-btn' : '[data-ai-upload]');
      document.getElementById(action.closest('[role="tabpanel"]').getAttribute('aria-labelledby')).click();
      action.click();
    });
  }

  var pictures = {
    mount: function (slot) {
      var template = slot.querySelector('template');
      if (template) {
        if (dialog && slot !== dialog) {
          mountRow(slot, template.content.querySelector('[data-ai-upload]').closest('[role="group"]'));
          slot.removeChild(template);
          return;
        }
        slot.appendChild(template.content);
        slot.removeChild(template);
      }
      var signal = slot.closest('[data-ai-image-available]') || document.querySelector('[data-ai-image-available]');
      var available = !!signal && signal.getAttribute('data-ai-image-available') === 'true';
      var tabs = slot.querySelectorAll('[role="tab"]');
      var panels = slot.querySelectorAll('[role="tabpanel"]');
      var prompt = slot.querySelector('#lg-media-ai-prompt');
      var generate = slot.querySelector('#lg-media-ai-generate');
      var create = slot.querySelector('[data-ai-create]');
      var file = slot.querySelector('#lg-media-upload-file');
      var reason = slot.querySelector('[data-ai-unavailable]');
      function show(index) {
        Array.prototype.forEach.call(tabs, function (tab, i) {
          var active = i === index;
          tab.setAttribute('aria-selected', String(active));
          tab.setAttribute('tabindex', active ? '0' : '-1');
          if (active) tab.classList.add('active'); else tab.classList.remove('active');
          panels[i].hidden = !active;
        });
      }
      Array.prototype.forEach.call(tabs, function (tab, index) {
        tab.addEventListener('click', function () { show(index); });
        tab.addEventListener('keydown', function (event) {
          var next;
          if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
          else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = tabs.length - 1;
          else return;
          event.preventDefault();
          show(next);
          tabs[next].focus();
        });
      });
      function updateCreate() { generate.disabled = !available || !prompt.value.trim(); }
      reason.hidden = available;
      create.disabled = prompt.disabled = !available;
      if (!available) {
        create.setAttribute('aria-describedby', reason.id);
        generate.setAttribute('aria-describedby', reason.id);
      }
      prompt.addEventListener('input', updateCreate);
      create.addEventListener('click', function () {
        if (!available) return;
        show(0);
        prompt.focus();
      });
      slot.querySelector('[data-ai-upload]').addEventListener('click', function () {
        file.value = '';
        file.click();
      });
      var close = slot.querySelector('#lg-media-picker-close');
      if (close) close.addEventListener('click', function () { pendingPick = null; });
      slot.openAiPictures = function (focus) {
        if (focus) {
          pendingPick = null;
          if (slot.pictureRow) observePick(slot);
        }
        prompt.value = file.value = '';
        slot.querySelector('#lg-media-picker-status').textContent = '';
        slot.querySelector('#lg-media-picker-grid').textContent = '';
        show(0);
        updateCreate();
        if (focus) (available ? prompt : tabs[0]).focus();
      };
    },
    populate: function (record, slot, ctx) {
      var row = ctx && ctx.row;
      var choice = Array.isArray(record.choices) && Number.isInteger(row) && record.choices[row];
      var bound = slot.pictureRow;
      if (!choice) slot.pictureRow = null;
      else if (!bound || bound.choice !== choice || bound.row !== row) {
        slot.pictureRow = { qid: record.question_id, list: record.choices, row: row, choice: choice,
          controlId: ctx.controlId, picked: {} };
      }
      if (slot.enablePictureActions) slot.enablePictureActions(!!choice);
      else slot.openAiPictures(false);
    },
    collect: function (scratch, slot, ctx) {
      var bound = slot.pictureRow;
      if (!bound || bound.row !== ctx.row || !scratch.choices || !scratch.choices[ctx.row]) return;
      var choice = scratch.choices[ctx.row];
      // A later Studio pick can update this same choice before Save.
      Object.keys(bound.picked).forEach(function (field) {
        if (Object.prototype.hasOwnProperty.call(bound.choice, field)) choice[field] = bound.choice[field];
        else delete choice[field];
      });
    }
  };
  inspector.widget('${WIDGET_ID}', pictures);
  if (dialog) pictures.mount(dialog);`,
  },
});
