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
  owns: [],
  source: {
    kind: "script",
    html: renderAiPictures,
    script: `
  var pictures = {
    mount: function (slot) {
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
      slot.openAiPictures = function (focus) {
        prompt.value = file.value = '';
        slot.querySelector('#lg-media-picker-status').textContent = '';
        slot.querySelector('#lg-media-picker-grid').textContent = '';
        show(0);
        updateCreate();
        if (focus) (available ? prompt : tabs[0]).focus();
      };
    },
    populate: function (record, slot) { slot.openAiPictures(false); },
    // A confirmed pick belongs to the Studio target. Navigation owns no stored paths.
    collect: function () {}
  };
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', pictures);
  var dialog = document.querySelector('#lg-media-picker[data-insp-widget-slot="${WIDGET_ID}"]');
  if (dialog) pictures.mount(dialog);`,
  },
});
