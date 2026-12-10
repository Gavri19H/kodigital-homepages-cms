import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "custom-kept";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  function removeOnPick(event) {
    var target = event.target.closest('[data-insp-option], [data-insp-input]');
    if (!target || target.disabled) return;
    if (event.type === 'click' && !target.hasAttribute('data-insp-option')) return;
    var kept = this.querySelector('[data-insp-custom-kept]');
    if (!kept || (kept.tagName === 'OPTION' && target.value === kept.value)) return;
    if (target.getAttribute('type') === 'checkbox') {
      target.indeterminate = false;
      target.setAttribute('role', 'switch');
      kept = kept.parentNode;
    }
    kept.parentNode.removeChild(kept);
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function () {},
    populate: function (record, field, ctx) {
      var select = field.querySelector('select[data-insp-input]');
      var toggle = field.querySelector('input[type="checkbox"][data-insp-input]');
      var kept = field.querySelector('[data-insp-custom-kept]');
      if (!kept) {
        kept = document.createElement(select ? 'option' : 'button');
        kept.setAttribute('data-insp-custom-kept', '');
        kept.setAttribute('disabled', '');
        if (select) {
          select.appendChild(kept);
        } else {
          kept.setAttribute('type', 'button');
          kept.setAttribute('aria-pressed', 'true');
          var group = field.querySelector('[role="group"]');
          if (toggle) {
            group = document.createElement('span');
            group.className = 'lg-insp-chips';
            field.appendChild(group);
          }
          (group || field).appendChild(kept);
        }
      }
      var stored = typeof ctx.value === 'string' ? ctx.value : JSON.stringify(ctx.value);
      // The Progress style picker displays the stored style name when it has no picture.
      kept.textContent = ctx.controlId === 'theme-progress/style/style' && typeof ctx.value === 'string'
        ? ctx.value : 'Custom (kept)';
      kept.setAttribute('title', stored);
      if (select) {
        // A record picker may itself offer an answer named "Custom (kept)".
        var values = Array.prototype.map.call(select.querySelectorAll('option'), function (option) {
          return option === kept ? null : option.value;
        });
        var value = kept.textContent;
        while (values.indexOf(value) !== -1) value += ' ';
        kept.value = value;
        select.value = value;
        kept.setAttribute('selected', '');
      } else {
        Array.prototype.forEach.call(field.querySelectorAll('[data-insp-option][aria-pressed="true"]'), function (option) {
          option.setAttribute('aria-pressed', 'false');
        });
      }
      if (toggle) {
        // A native checkbox can announce a mixed state until the operator chooses On or Off.
        toggle.removeAttribute('role');
        toggle.indeterminate = true;
      }
      if (!field.inspectorWatchesCustomPick) {
        field.addEventListener('click', removeOnPick);
        field.addEventListener('input', removeOnPick);
        field.addEventListener('change', removeOnPick);
        field.inspectorWatchesCustomPick = true;
      }
    },
    collect: function () {}
  });`,
  },
});
