import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { SAVE_FETCH } from "../../../save-fetch";
import { P16_FORMS } from "./p16-es5.generated";
import { pickerChange } from "./p16-bindings";
import { IDS } from "./p16-ids";

registerInspectorWidget({
  id: IDS[0]!, lane: "9b", owns: [],
  source: { kind: "script", html: () => "", script: `
  var inspector = window.__LG_INSPECTOR__;
  inspector.readonly('Build path steps', function () { return {rows:${jsonForScriptTag((CATALOGUE.find(e => e.id === "scr-build-path")!.controls.find(c => c.label === "The order")!.drawn as { rows: string[][] }).rows)}}; });
  // FULL-FN (C-27): on the traffic split's own page the funnel offer rules follow its rules panel's Quote / Funnel /
  // Version pickers (ui-rules-builder.ts renderRelocatedRulesEditor).
  function rulesPanelUrl(id, part) {
    var picked = ['quote', 'funnel', 'variant'].map(function (name) {
      var select = document.getElementById('lg-frr-' + name);
      return select && select.value ? select.value : '';
    });
    if (!picked[0] || (part !== 'Rule' && !picked[2]) || typeof URLSearchParams !== 'function') return null;
    var params = new URLSearchParams();
    params.set('quote_id', picked[0]);
    if (picked[1]) params.set('funnel', picked[1]);
    if (picked[2]) params.set('variant', picked[2]);
    params.set('panel', '1');
    // The rules panel above already picks and lists: each view draws only its own part (r6-p16/page.ts "only").
    if (part) params.set('only', part === 'Rule' ? 'rule' : 'intro');
    return '/admin/leadgen/dyn/r6-p16/' + encodeURIComponent(id) + '?' + params;
  }
  function toolUrl(id, part) {
    var section = document.getElementById('lg-section-editor');
    var quote = document.getElementById('lg-quote-editor');
    if (!section && !quote && document.getElementById('lg-frr-root')) return rulesPanelUrl(id, part);
    if ((!section && !quote) || !window.location || typeof URLSearchParams !== 'function') return null;
    var params = new URLSearchParams();
    if (section && section.getAttribute('data-section-public-id')) {
      params.set('section', section.getAttribute('data-section-public-id'));
      var original = new URLSearchParams(window.location && window.location.search || '');
      ['quote_id','variant','q'].forEach(function (key) { if (original.get(key)) params.set(key, original.get(key)); });
      if (inspector.mappingQuestion) params.set('q', inspector.mappingQuestion);
      else if (inspector.studio && inspector.studio.selected) {
        var selected = inspector.studio.selected();
        if (selected && selected.question_id) params.set('q', selected.question_id);
      }
    } else if (quote) {
      params.set('quote_id', quote.getAttribute('data-quote-public-id'));
      if (quote.getAttribute('data-variant-public-id')) params.set('variant',quote.getAttribute('data-variant-public-id'));
    } else return null;
    params.set('panel', '1');
    return '/admin/leadgen/dyn/r6-p16/' + encodeURIComponent(id) + '?' + params;
  }
  // Each slot owns one escaped server fragment, never a second page. These pickers
  // navigate the panel only. The two mapping tabs share a single selection.
  ${P16_FORMS}
  var panels = [];
  var mapping = { origin: null, url: null };
  function paintMapping(slot, data) {
    var entry = slot.closest('[data-insp-entry]');
    function row(id) { return entry.querySelector('[data-insp-control="scr-answer-offer-map/mapping/' + id + '"]'); }
    var values = row('value-per-answer-allstate');
    var empty = row('when-the-answer-is-empty-send');
    var actions = row('btns-10');
    var offers = row('offers-on-this-section');
    if (offers) offers.hidden = data.section !== document.getElementById('lg-section-editor').getAttribute('data-section-public-id');
    if (values) {
      values.hidden = !data.values || !data.values.length;
      values.querySelector('.form-label').textContent = 'Value per answer' + (data.offer ? ' · ' + data.offer : '');
      inspector.readonly('Mapped answers', function () { return { rows: data.values || [] }; });
    }
    if (empty) {
      empty.hidden = data.empty == null;
      empty.querySelector('[data-insp-input]').value = data.empty == null ? '' : data.empty;
    }
    if (actions) {
      actions.hidden = !data.question;
      var lock = actions.querySelector('[data-insp-widget-slot="lock"]');
      if (data.question && lock && lock.selectMapping) lock.selectMapping(data);
    }
  }
  function bindPanel(slot, data, currentUrl, navigate) {
    if (data.body) {
      var output = slot.querySelector('[data-payload]');
      fetch(data.endpoint, { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(data.body) }).then(function (reply) {
        return reply.json().then(function (result) {
          if (!reply.ok) throw new Error(result.error || 'Could not preview this mapping.');
          var offer = result.offers.find(function (item) { return item.offer_id === data.offerId; });
          output.setAttribute('role', 'status'); output.textContent = offer ? JSON.stringify(offer.payload, null, 2) : 'No saved payload for this offer.';
        });
      }).catch(function (error) { output.setAttribute('role', 'alert'); output.textContent = error.message; });
    } else if (data.endpoint || data.saved) {
      bindForms(slot, data, currentUrl, navigate);
    }
  }
  ${SAVE_FETCH}
  // Split and In the funnel on an auction's own page: they speak of the picked variant alone.
  function ofVariant(item) {
    return item.id === 'scr-funnel-offer-rules' && item.tab !== 'Rule' && !!document.getElementById('lg-frr-root')
      && !document.getElementById('lg-section-editor') && !document.getElementById('lg-quote-editor');
  }
  function load(item, url) {
    var slot = item.slot;
    var ticket = ++item.revision;
    var retried = item.retried;
    item.retried = false;
    item.url = url;
    if (item.map && item.tab === 'Mapping') paintMapping(slot, {});
    slot.textContent = '';
    if (ofVariant(item)) {
      slot.hidden = !url;
      if (!url) { item.origin = null; slot.removeAttribute('aria-busy'); return; }
    }
    var status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.className = 'form-help';
    slot.appendChild(status);
    if (!url) {
      item.origin = null;
      slot.removeAttribute('aria-busy');
      status.textContent = 'Choose a quote to view its rules.';
      return;
    }
    status.textContent = 'Loading…';
    slot.setAttribute('aria-busy', 'true');
    function navigate(path) {
      if (ticket !== item.revision) return;
      var next = new URL(path, url);
      if (item.map) mapping.url = next.href;
      load(item, next.href);
    }
    (ofVariant(item) ? saveFetch : fetch)(url, { credentials:'same-origin', headers:{Accept:'application/json'} }).then(function (reply) {
      return reply.json().then(function (result) {
        if (!reply.ok || typeof result.html !== 'string') throw new Error(result.error || 'Could not load this panel.');
        if (ticket !== item.revision) return;
        slot.removeAttribute('aria-busy');
        // The route returns only server-rendered, escaped form controls. There is
        // no executable content or page shell to inject into the inspector.
        var template = document.createElement('template');
        template.innerHTML = result.html;
        slot.textContent = '';
        slot.appendChild(template.content);
        if (item.map && item.tab === 'Mapping') paintMapping(slot, result.data);
        bindPanel(slot, result.data, url, navigate);
      });
    }).catch(function (error) {
      if (ticket !== item.revision) return;
      slot.removeAttribute('aria-busy');
      slot.textContent = '';
      if (ofVariant(item)) {
        var line = document.createElement('p'), again = document.createElement('button');
        line.setAttribute('role', 'alert'); line.textContent = 'Not loaded. ';
        again.type = 'button'; again.className = 'btn btn-sm btn-outline'; again.textContent = 'Retry';
        again.setAttribute('data-look-retry', '');
        again.addEventListener('click', function () { item.retried = true; navigate(url); });
        line.appendChild(again); slot.appendChild(line);
        if (retried && (!document.activeElement || document.activeElement === document.body)) again.focus();
        return;
      }
      status.setAttribute('role', 'alert'); status.textContent = error.message;
      slot.appendChild(status);
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', function () { navigate(url); });
      slot.appendChild(retry);
    });
  }
  function refresh(item) {
    var base = toolUrl(item.id, item.tab);
    if (!base) {
      if (item.id === 'scr-funnel-offer-rules') load(item, null);
      return;
    }
    var url = new URL(base, window.location.href);
    if (item.map) {
      if (mapping.origin !== url.href) {
        mapping.origin = url.href;
        mapping.url = url.href;
      }
      if (item.slot.closest('[data-insp-tab]').hidden) return;
      url = new URL(mapping.url);
    }
    if (item.tab) url.searchParams.set('tab', item.tab);
    if (item.origin === url.href && !item.map) return;
    item.origin = url.href;
    load(item, url.href);
  }
  function mountPanel(slot, config) {
    var item = { slot:slot, id:config.screen, tab:config.tab, revision:0, map:config.screen === 'scr-answer-offer-map' };
    panels.push(item);
    slot.classList.add('p16');
    slot.addEventListener('input', function (event) { event.stopPropagation(); });
    slot.addEventListener('change', function (event) {
      event.stopPropagation();
      var picker = event.target.closest('[data-picker]');
      if (!picker || !item.url) return;
      var url = new URL(item.url);
${pickerChange}
      if (item.map) mapping.url = url.href;
      load(item, url.href);
    });
    slot.addEventListener('click', function (event) {
      var link = event.target.closest('a[href]');
      if (!link || !item.url || link.pathname !== new URL(item.url).pathname || !new URL(link.href).searchParams.has('panel')) return;
      event.preventDefault();
      load(item, link.href);
    });
    return item;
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
      if (!config.screen || typeof fetch !== 'function') return;
      // Connections has these settings in its own list (dynamic/l11/connector-rows.ts).
      if (config.screen === 'scr-connections') return;
      Object.keys(ctx.covered).forEach(function (id) { ctx.covered[id].hidden = true; });
      var item = panels.find(function (p) { return p.slot === slot; }) || mountPanel(slot, config);
      refresh(item);
    },
    collect: function () {}
  });
  document.addEventListener('click', function (event) {
    var tab = event.target.closest && event.target.closest('[data-insp-tab-btn]');
    if (!tab || !tab.closest('[data-insp-entry="scr-answer-offer-map"]')) return;
    panels.forEach(function (item) {
      if (item.map && item.tab === tab.getAttribute('data-insp-tab-btn')) refresh(item);
    });
  });
  document.addEventListener('change', function (event) {
    if (!event.target.closest || !event.target.closest('.lg-frr-picker')) return;
    panels.forEach(function (item) { if (item.id === 'scr-funnel-offer-rules') refresh(item); });
  });
  document.addEventListener('lg-frr-picked', function () {
    panels.forEach(function (item) { if (ofVariant(item)) refresh(item); });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFunnelSettings, {once:true});
  else openFunnelSettings();
  ` },
});
