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
    if (kept && (kept.tagName !== 'OPTION' || target.value !== kept.value)) {
      kept.parentNode.removeChild(kept);
    }
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function () {},
    populate: function (record, field, ctx) {
      var select = field.querySelector('select[data-insp-input]');
      var kept = field.querySelector('[data-insp-custom-kept]');
      if (!kept) {
        kept = document.createElement(select ? 'option' : 'button');
        kept.textContent = 'Custom (kept)';
        kept.setAttribute('data-insp-custom-kept', '');
        kept.setAttribute('disabled', '');
        if (select) {
          select.appendChild(kept);
          select.value = kept.value;
          kept.setAttribute('selected', '');
        } else {
          kept.setAttribute('type', 'button');
          kept.setAttribute('aria-pressed', 'true');
          (field.querySelector('[role="group"]') || field).appendChild(kept);
        }
      }
      kept.setAttribute('title', typeof ctx.value === 'string' ? ctx.value : JSON.stringify(ctx.value));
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
