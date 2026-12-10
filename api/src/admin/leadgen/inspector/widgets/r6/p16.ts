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
  function openTool(tool) {
    var dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', tool.name);
    dialog.style.cssText = 'width:min(68rem,96vw);max-width:96vw;max-height:96vh;padding:12px;border:1px solid #cbd5e1;border-radius:8px';
    var close = document.createElement('button');
    close.type = 'button'; close.className = 'btn btn-secondary'; close.textContent = 'Close';
    close.onclick = function () { dialog.close(); };
    dialog.appendChild(close);
    dialog.appendChild(frame(tool, toolUrl(tool.id, true)));
    dialog.addEventListener('close', function () { dialog.remove(); });
    document.body.appendChild(dialog); dialog.showModal();
  }
  function navigation() {
    var section = document.getElementById('lg-section-editor');
    var quote = document.getElementById('lg-quote-editor');
    var anchor = section && document.querySelector('[data-insp-screens]') ? section.querySelector('[data-studio-topbar]') : quote && quote.querySelector('.lg-editor-head');
    if (!anchor || !toolUrl(tools[0].id) || document.querySelector('[data-p16-navigation]')) return;
    var nav = document.createElement('details'); nav.setAttribute('data-p16-navigation','');
    var summary = document.createElement('summary'); summary.textContent = 'Funnel offer tools';
    nav.appendChild(summary);
    tools.forEach(function (tool) {
      var link = document.createElement('a'); link.textContent = tool.name;
      link.setAttribute('href',toolUrl(tool.id)); link.setAttribute('data-p16-open',tool.id);
      link.className = 'btn btn-sm btn-secondary';
      link.addEventListener('click', function (event) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); openTool(tool);
      });
      nav.appendChild(link);
    });
    anchor.appendChild(nav);
    if (quote && window.location) {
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
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', navigation, {once:true});
  else navigation();
  ` },
});
