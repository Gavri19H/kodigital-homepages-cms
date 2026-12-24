import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "saved-values";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: [],
  source: {
    kind: "script",
    html: () => '<label class="lg-insp-toggle"><input type="checkbox" role="switch" aria-label="Show saved values on the preview (editor only)" checked> Show saved values on the preview</label>',
    script: `
  var key = 'lg-inspector-show-saved-values';
  var enabled = true;
  try { enabled = window.localStorage.getItem(key) !== '0'; } catch (_) {}
  var frame = document.getElementById('lg-studio-canvas-frame');
  var toggle = document.querySelector('[data-insp-widget-slot="saved-values"] input');
  if (!toggle) enabled = false; // The switch is on the developer page (WI-03); without it the canvas carries no marks.
  var region, observer;

  function choiceLabel(choice) {
    var title = choice.querySelector('.lg-card-title, .lg-tscard-title, .lg-vlabel, [data-studio-edit-text]');
    if (title) return title.textContent;
    // Plain buttons carry their label as text alongside media, markers and Studio's remove control.
    return Array.prototype.map.call(choice.childNodes, function (node) {
      return node.nodeType === 3 ? node.textContent : '';
    }).join('');
  }

  function decorate() {
    if (!region) return;
    if (!enabled) {
      region.querySelectorAll('[data-studio-saved-value]').forEach(function (chip) {
        var choice = chip.savedValueChoice;
        if (!choice) return;
        if (choice.tagName === 'OPTION') {
          if (chip.originalLabel === null) choice.removeAttribute('label');
          else choice.setAttribute('label', chip.originalLabel);
        } else if (chip.originalAnchor !== undefined) {
          choice.style.anchorName = chip.originalAnchor;
        }
        chip.parentNode.removeChild(chip);
      });
      return;
    }
    region.querySelectorAll('[data-lg-choice]').forEach(function (choice, index) {
      var next = choice.nextSibling;
      if (next && next.savedValueChoice === choice) return;
      var option = choice.tagName === 'OPTION';
      var label = option && choice.hasAttribute('label') ? choice.getAttribute('label') : choiceLabel(choice);
      var value = choice.getAttribute('data-lg-choice');
      if (value === label) return;
      var chip = frame.contentDocument.createElement(option ? 'template' : 'span');
      chip.savedValueChoice = choice;
      chip.setAttribute('data-studio-saved-value', '');
      chip.textContent = 'saved: ' + value;
      if (option) {
        // Native selects paint the option label. An inert sibling keeps its original label for toggle-off.
        chip.originalLabel = choice.getAttribute('label');
        choice.setAttribute('label', label + ' (' + chip.textContent + ')');
      } else {
        chip.style.cssText = 'width:fit-content;max-width:100%;overflow-wrap:anywhere;align-self:center;pointer-events:none;' +
          'border:1px solid var(--c-border);border-radius:1em;padding:1px 6px;' +
          'background:var(--c-surface);color:var(--c-muted);font:500 11px/1.4 system-ui';
        // Anchor the sibling to its own button without consuming another cell in the answer grid.
        if ('anchorName' in choice.style) {
          chip.originalAnchor = choice.style.anchorName;
          choice.style.anchorName = '--lg-saved-value-' + index;
          chip.style.positionAnchor = choice.style.anchorName;
          chip.style.position = 'absolute';
          chip.style.right = 'anchor(right)';
          chip.style.bottom = 'anchor(bottom)';
        }
      }
      choice.parentNode.insertBefore(chip, choice.nextSibling);
    });
  }

  function bindFrame() {
    var doc = frame.contentDocument;
    var next = doc && doc.getElementById('lg-studio-canvas-render');
    if (next === region) return;
    if (observer) observer.disconnect();
    region = next;
    if (!region) return;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(decorate);
      observer.observe(region, { childList: true });
    }
    decorate();
  }
  if (frame) {
    frame.addEventListener('load', bindFrame);
    bindFrame();
  }
  if (toggle) {
    toggle.checked = enabled;
    toggle.addEventListener('change', function () {
      enabled = toggle.checked;
      try { window.localStorage.setItem(key, enabled ? '1' : '0'); } catch (_) {}
      decorate();
    });
  }
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', { collect: function () {} });`,
  },
});
