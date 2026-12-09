import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "offers-legacy";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "9b",
  // Each WidgetBinding declares its own paths. The page's existing Save reads the controls.
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var selector = ctx.config && ctx.config.selector;
      var block = typeof selector === 'string' && selector && document.querySelector(selector);
      // readOffer and collectBody search the original form. readSettings also
      // searches its own group for rates and labels (ui-offer-script.ts:313-326).
      var form = block && block.closest('form');
      var settings = block && block.closest('[data-l8-settings]');
      var keepsSettings = !settings || settings === block || slot.closest('[data-l8-settings]') === settings;
      if (block && keepsSettings && (!form || slot.closest('form') === form)) {
        if (block.parentNode !== slot) slot.appendChild(block);
        return;
      }
      var url = new URL(window.location.href);
      url.searchParams.delete('inspector');
      var link = document.createElement('a');
      link.setAttribute('href', url.pathname + url.search + url.hash);
      link.textContent = 'open the old editor';
      var line = document.createElement('p');
      line.textContent = 'This part of the editor could not be found — ';
      line.appendChild(link);
      slot.appendChild(line);
    }
  });`,
  },
});
