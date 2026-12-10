import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { IDS } from "./p16-ids";

const names = ["scr-funnel-offer-rules", "scr-answer-offer-map", "scr-connections", "scr-build-path"].map(id => {
  const entry = CATALOGUE.find(item => item.id === id)!;
  return { id, name: entry.name };
});

registerInspectorWidget({
  id: IDS[0]!, lane: "9b", owns: [],
  source: { kind: "script", html: () => "", script: `
  var tools = ${jsonForScriptTag(names)};
  var inspector = window.__LG_INSPECTOR__;
  inspector.readonly('Build path steps', function () { return {rows:${jsonForScriptTag((CATALOGUE.find(e => e.id === "scr-build-path")!.controls.find(c => c.label === "The order")!.drawn as { rows: string[][] }).rows)}}; });
  function toolUrl(id, embedded) {
    var section = document.getElementById('lg-section-editor');
    var quote = document.getElementById('lg-quote-editor');
    if ((!section && !quote) || !window.location || typeof URLSearchParams !== 'function') return null;
    var params = new URLSearchParams();
    if (section && section.getAttribute('data-section-public-id')) {
      params.set('section', section.getAttribute('data-section-public-id'));
      var original = new URLSearchParams(window.location && window.location.search || '');
      ['quote_id','variant','q'].forEach(function (key) { if (original.get(key)) params.set(key, original.get(key)); });
      if (inspector.studio && inspector.studio.selected) {
        var selected = inspector.studio.selected();
        if (selected && selected.question_id) params.set('q', selected.question_id);
      }
    } else if (quote) {
      params.set('quote_id', quote.getAttribute('data-quote-public-id'));
      if (quote.getAttribute('data-variant-public-id')) params.set('variant',quote.getAttribute('data-variant-public-id'));
    } else return null;
    if (embedded) params.set('embedded', '1');
    return '/admin/leadgen/dyn/r6-p16/' + encodeURIComponent(id) + '?' + params;
  }
  function frame(tool, url) {
    var el = document.createElement('iframe');
    el.title = tool.name;
    el.setAttribute('src', url);
    el.style.cssText = 'display:block;width:100%;height:70vh;border:0';
    return el;
  }
  // The rules page's "Funnel settings" link (r6-p16/rules.ts) opens the quote editor with ?p16-settings=<funnel>:
  // open that funnel's settings there. (FULL-INT: the former "Funnel offer tools" top-bar menu is removed; the four
  // screens open from the Studio's screen switcher, screen-entries.ts.)
  function openFunnelSettings() {
    var quote = document.getElementById('lg-quote-editor');
    if (!quote || !window.location || typeof URLSearchParams !== 'function') return;
    var target = new URLSearchParams(window.location.search).get('p16-settings');
    Array.prototype.forEach.call(target ? quote.querySelectorAll('[data-funnel-col]') : [], function (column) {
      if (column.getAttribute('data-funnel-public-id') !== target) return;
      var opener = column.querySelector('[data-funnel-kebab]');
      if (opener) {
        opener.click();
        var settings = document.querySelector('[data-board-menu="funnel"] [data-menu-action="funnel-settings"]');
        if (settings) settings.click();
      }
    });
  }
  inspector.widget('r6-p16', {
    populate: function (record, slot, ctx) {
      var config = ctx.config || {};
      var tool = tools.find(function (item) { return item.id === config.screen; });
      if (!tool) return;
      var url = toolUrl(tool.id, true);
      if (!url) return;
      if (config.tab) url += '&tab=' + encodeURIComponent(config.tab);
      Object.keys(ctx.covered).forEach(function (id) { ctx.covered[id].hidden = true; });
      if (slot.firstChild && slot.firstChild.getAttribute('src') === url) return;
      slot.textContent = '';
      slot.appendChild(frame(tool, url));
    },
    collect: function () {}
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFunnelSettings, {once:true});
  else openFunnelSettings();
  ` },
});
