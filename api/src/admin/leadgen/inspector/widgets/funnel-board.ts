import { builderQuoteRulesScript } from "../../quote-rule-warnings";
import { QUOTE_RULES_SCRIPT } from "../../ui-rules-builder";
import { registerInspectorWidget } from "../adapter";

// Shared by the funnel blocks and the offer editor blocks (offers-legacy): one control per catalogue row (C-15).
export const COVER_ROWS_SCRIPT = `
  // FULL-U2 (C-15: one control per catalogue row, every row works). The moved block draws and saves the rows it
  // covers itself, so the catalogue's own drawings of those rows (never wired) are not shown. On a tab that holds
  // covered rows, the block's row follows the operator there (placed where the first covered row sits), so each
  // tab's rows are the block's working controls; on the block's own tab it goes back to its place.
  function coverRows(slot, ctx) {
    var home = slot.closest('[data-insp-control]');
    var entry = home && home.closest('[data-insp-entry]');
    if (!home || !entry) return null;
    var state = { home: home, entry: entry, mark: document.createElement('span'), first: {}, hid: [] };
    state.mark.hidden = true;
    state.mark.setAttribute('data-funnel-home', '');
    home.parentNode.insertBefore(state.mark, home);
    var homeTab = home.closest('[data-insp-tab]');
    Object.keys(ctx.covered || {}).forEach(function (id) {
      var row = ctx.covered[id];
      if (!row || row === home) return;
      if (!row.hidden) { row.hidden = true; state.hid.push(row); }
      var tab = row.closest('[data-insp-tab]');
      var name = tab && tab.getAttribute('data-insp-tab');
      if (!tab || tab === homeTab || !name) return;
      var seen = state.first[name];
      if (!seen || (seen.compareDocumentPosition && (seen.compareDocumentPosition(row) & 2))) state.first[name] = row;
    });
    var at = null;
    // A group whose every row is now drawn by the block is not shown empty.
    Object.keys(ctx.covered || {}).forEach(function (id) {
      var row = ctx.covered[id];
      var group = row && row !== home && row.closest('[data-insp-group]');
      if (!group || group.hidden || group.contains(home)) return;
      var shown = Array.prototype.some.call(group.querySelectorAll('[data-insp-control]'), function (other) { return !other.hidden; });
      if (!shown) { group.hidden = true; state.hid.push(group); }
    });
    function follow(name) {
      var before = (name && state.first[name] && state.first[name].parentNode) ? state.first[name] : null;
      if (before === at) return;
      if (before) before.parentNode.insertBefore(home, before);
      else if (state.mark.parentNode) state.mark.parentNode.insertBefore(home, state.mark);
      at = before;
    }
    state.onClick = function (event) {
      var button = event.target.closest && event.target.closest('[data-insp-tab-btn]');
      if (button && button.closest('[data-insp-entry]') === entry) follow(button.getAttribute('data-insp-tab-btn'));
    };
    entry.addEventListener('click', state.onClick);
    var open = Array.prototype.filter.call(entry.querySelectorAll('[data-insp-tab]'), function (tab) { return !tab.hidden; })[0];
    follow(open && open.getAttribute('data-insp-tab'));
    state.restore = function () {
      entry.removeEventListener('click', state.onClick);
      follow(null);
      if (state.mark.parentNode) state.mark.parentNode.removeChild(state.mark);
      state.hid.forEach(function (row) { row.hidden = false; });
    };
    return state;
  }
`;

export const WIDGET_IDS = ["funnel-board", "funnel-routing", "funnel-ab"] as const;

// All three registrations use the same mover. Emit the rail's existing
// controller once, including when only the whole builder is mounted.
const funnelWidgetScript = `
  var builderSelector = '[data-panel="builder"]';
  function missingBlock(ctx) {
    var editor = document.getElementById('lg-quote-editor');
    var quoteId = (editor && editor.getAttribute('data-quote-public-id')) || ctx.quoteId;
    var link = document.createElement('a');
    link.setAttribute('href', quoteId ? '/admin/leadgen/quotes/' + encodeURIComponent(quoteId) + '/edit' : '/admin/leadgen/quotes');
    link.textContent = 'open the funnel editor';
    var line = document.createElement('p');
    line.textContent = 'This part of the editor could not be found — ';
    line.appendChild(link);
    return line;
  }

  function remove(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }
  function anchor(onDetach) {
    var tag = 'lg-funnel-widget-anchor';
    if (!window.customElements.get(tag)) {
      var Anchor = function () { return Reflect.construct(window.HTMLElement, [], Anchor); };
      Anchor.prototype = Object.create(window.HTMLElement.prototype);
      Anchor.prototype.constructor = Anchor;
      Anchor.prototype.disconnectedCallback = function () {
        if (!this.isConnected && this.onFunnelDetach) this.onFunnelDetach();
      };
      window.customElements.define(tag, Anchor);
    }
    var marker = document.createElement(tag);
    marker.hidden = true;
    marker.onFunnelDetach = onDetach;
    return marker;
  }

  function bindFreshRail() {
    // importNode copies markup. The routing island binds listeners directly
    // to its root and modal (ui-rules-builder.ts), unlike the board delegates.
    var rail = document.getElementById('lg-qr-rail');
    if (!rail || rail.inspectorRoutingBound || rail.hasAttribute('data-qr-screens')) return; // Screens: rules-rail.ts
    rail.inspectorRoutingBound = true;
    ${builderQuoteRulesScript(QUOTE_RULES_SCRIPT)}
  }

  // FULL-FM (fn-routing in the Studio): the quote editor's routing-rules rail lives only on the quote editor page.
  // Elsewhere (the Studio) the routing screen draws the SAME rail for the funnel in view, or for a funnel picked among
  // the funnels that use the open section (C-9): GET /admin/leadgen/quotes/<id>/routing-rail (renderQuoteRulesRail),
  // run by the rail's own island (QUOTE_RULES_SCRIPT, bindFreshRail) with the condition builder it mounts
  // (window.lgRulesBuilder, loaded once from /admin/leadgen/rules-builder.js). The rail saves each rule itself
  // through the routing-rules routes; the widget owns no path, so the Studio's Save writes nothing for it.
  var railApi = '/api/admin/leadgen';
  function railJson(url) {
    return fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (res) {
      if (!res.ok) throw new Error('The request failed (' + res.status + ').');
      return res.json();
    });
  }
  function railQuotes() {
    var root = document.querySelector('[data-insp-root]');
    var quote = root && root.getAttribute('data-insp-quote-id');
    if (quote) return Promise.resolve([quote]);
    var editor = document.getElementById('lg-section-editor');
    var section = editor && editor.getAttribute('data-section-public-id');
    if (!section) return Promise.resolve([]);
    return railJson(railApi + '/sections/' + encodeURIComponent(section) + '/usage').then(function (res) {
      var seen = [];
      var usage = res && res.usage || {};
      (usage.variants || []).concat(usage.rules || []).forEach(function (item) {
        var id = item && (item.quote_public_id || (String(item.link || '').match(new RegExp('/quotes/([^/?#]+)')) || [])[1]);
        if (id && seen.indexOf(id) === -1) seen.push(id);
      });
      return seen;
    });
  }
  var railBuilderLoad = null;
  function railBuilder() {
    if (window.lgRulesBuilder) return Promise.resolve();
    if (railBuilderLoad) return railBuilderLoad;
    railBuilderLoad = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = '/admin/leadgen/rules-builder.js';
      script.onload = script.onerror = function () { resolve(); };
      document.head.appendChild(script);
    });
    return railBuilderLoad;
  }
  function railNote(box, text) {
    var note = box.querySelector('[data-fm-rail-note]');
    if (!note) {
      note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('data-fm-rail-note', '');
      note.setAttribute('role', 'status');
      box.insertBefore(note, box.firstChild);
    }
    note.textContent = text;
    note.hidden = !text;
  }
  function studioRail(slot, before) {
    var box = document.createElement('div');
    box.setAttribute('data-fm-rail', '');
    slot.insertBefore(box, before);
    var host = document.createElement('div');
    host.setAttribute('data-fm-rail-host', '');
    function show(quote) {
      var old = document.getElementById('lg-qr-rail');
      if (old && old.parentNode && box.contains(old)) old.parentNode.removeChild(old);
      railNote(box, 'Loading the routing rules…');
      return Promise.all([railBuilder(), fetch('/admin/leadgen/quotes/' + encodeURIComponent(quote) + '/routing-rail',
        { credentials: 'same-origin' }).then(function (res) {
          if (!res.ok) throw new Error('The routing rules could not be loaded (' + res.status + ').');
          return res.text();
        })]).then(function (out) {
        // One rail per page: its island reads #lg-qr-rail / #lg-qr-modal by id.
        if (document.getElementById('lg-qr-rail')) { railNote(box, 'The routing rules are open elsewhere on this page.'); return; }
        var holder = document.createElement('div');
        holder.innerHTML = out[1];
        while (holder.firstChild) host.appendChild(holder.firstChild);
        railNote(box, '');
        bindFreshRail();
      }).catch(function (error) { railNote(box, error && error.message || 'The routing rules could not be loaded.'); });
    }
    railNote(box, 'Loading the routing rules…');
    railQuotes().then(function (quotes) {
      if (!quotes.length) { railNote(box, 'No funnel uses this section yet, so there are no routing rules to show.'); return; }
      if (quotes.length > 1) {
        var label = document.createElement('label');
        label.className = 'form-label';
        label.textContent = 'Funnel';
        var pick = document.createElement('select');
        pick.className = 'form-select';
        pick.setAttribute('data-fm-rail-quote', '');
        quotes.forEach(function (id) {
          var option = document.createElement('option');
          option.value = id;
          option.textContent = id;
          pick.appendChild(option);
        });
        label.appendChild(pick);
        box.appendChild(label);
        pick.addEventListener('change', function () { show(pick.value); });
        // The funnels' own names (GET /quotes/:id) replace the ids once read.
        quotes.forEach(function (id, i) {
          railJson(railApi + '/quotes/' + encodeURIComponent(id)).then(function (quote) {
            var name = quote && (quote.quote_name || (quote.quote && quote.quote.quote_name));
            if (name) pick.options[i].textContent = name;
          }, function () {});
        });
      }
      box.appendChild(host);
      return show(quotes[0]);
    }, function (error) { railNote(box, error && error.message || 'The funnels could not be loaded.'); });
    return box;
  }

${COVER_ROWS_SCRIPT}
  // FULL-U2 (SA-1): the funnel-settings dialog is drawn in place on its tab, open, with its own Save.
  var inlineStyle, picture, pictureHome;
  // T133: the one picture picker stands in the fold Opening lander. A board drawn again brings a new fold; the picker
  // itself (its open list, its unsaved pick) is kept and moves over.
  function placePicture(node, slot) {
    var entry = slot.closest('[data-insp-entry]'), place = node.querySelector('[data-fs-picture]');
    if (!picture) picture = entry && entry.querySelector('[data-insp-control="fn-board/settings/lander-picture"]');
    if (!picture || !place) return;
    if (!pictureHome) {
      pictureHome = document.createElement('span');
      pictureHome.hidden = true;
      picture.parentNode.insertBefore(pictureHome, picture);
      var name = picture.querySelector('.form-label');
      if (name) name.textContent = 'Picture';
    }
    if (picture.parentNode !== place) place.appendChild(picture);
  }
  function pictureBack() {
    if (picture && pictureHome && pictureHome.parentNode) pictureHome.parentNode.replaceChild(picture, pictureHome);
    picture = pictureHome = null;
  }
  function showInline(node, slot) {
    if (!node || !node.hasAttribute('data-funnel-settings')) return;
    if (!inlineStyle) {
      inlineStyle = document.createElement('style');
      inlineStyle.textContent = '[data-insp-widget-slot] > .lg-board-guard[data-funnel-settings]:not(.lg-hidden)'
        + '{position:static;inset:auto;z-index:auto;display:block;background:none;padding:0}'
        + '[data-insp-widget-slot] > [data-funnel-settings] .lg-board-guard-panel{width:auto;box-shadow:none;border:1px solid #EEF1F6}';
      var styleHost = document.head || document.body || document.documentElement;
      if (styleHost) styleHost.appendChild(inlineStyle);
    }
    placePicture(node, slot);
    var field = slot.closest('[data-insp-control]');
    Array.prototype.forEach.call(field ? field.children : [], function (child) {
      if ((' ' + child.className + ' ').indexOf(' form-label ') !== -1) child.hidden = true;
    });
    if (typeof window.__lgFunnelSettingsInline === 'function') window.__lgFunnelSettingsInline(node);
  }

  function mount(slot, ctx, followBuilder) {
    var selector = ctx.config && ctx.config.selector;
    var target = selector && document.querySelector(selector);
    if (!target && ctx.config && ctx.config.rail && !document.getElementById('lg-quote-editor')) {
      if (!slot.fmRail) slot.fmRail = studioRail(slot, null);
      // The rail draws these rows itself (its list and its rule window), so the catalogue's drawings stay hidden.
      Object.keys(ctx.covered || {}).forEach(function (id) { if (ctx.covered[id] !== slot.closest('[data-insp-control]')) ctx.covered[id].hidden = true; });
      return;
    }
    var panel = followBuilder ? (target ? target.closest(builderSelector) : document.querySelector(builderSelector)) : null;
    var node, observer, watchedParent, notice;
    var tabs = coverRows(slot, ctx);
    var origin = anchor(function () {
      // replaceChild immediately calls rebindBoardRefs. Retire the old
      // dialog before its document.querySelector can see it in an earlier
      // slot. MutationObserver delivery comes after that synchronous lookup.
      if (slot.isConnected && panel && !panel.isConnected && node && node.parentNode === slot) remove(node);
    });
    var slotAnchor = anchor(unmount);
    slot.appendChild(slotAnchor);
    slot.unmountFunnelBlock = unmount;
    // Two entries can show the same block (the Flow tab form). Opening one moves it there;
    // opening the other moves it back. Blocks that follow the builder keep their observer.
    slot.refreshFunnelBlock = function () {
      var current = !panel && selector && document.querySelector(selector);
      if (!current || current.parentNode === slot) return;
      if (current !== node) place(current);
      else slot.insertBefore(node, slotAnchor);
    };

    function place(next) {
      if (node && node !== next && node.parentNode === slot) remove(node);
      remove(notice);
      notice = null;
      node = next;
      if (!node) {
        notice = slot.insertBefore(missingBlock(ctx), slotAnchor);
      } else if (node.parentNode !== slot) {
        node.parentNode.insertBefore(origin, node);
        slot.insertBefore(node, slotAnchor);
      }
      showInline(node, slot);
    }
    function unmount() {
      if (observer) observer.disconnect();
      if (node && node.hasAttribute('data-funnel-settings')) pictureBack();
      origin.onFunnelDetach = slotAnchor.onFunnelDetach = null;
      if (node && node.parentNode === slot && origin.parentNode) origin.parentNode.replaceChild(node, origin);
      else remove(origin);
      remove(slotAnchor);
      remove(notice);
      if (tabs) tabs.restore();
      slot.unmountFunnelBlock = slot.refreshFunnelBlock = null;
      slot.inspectorMounted = null;
    }
    function watchParent() {
      if (panel.parentNode !== watchedParent) {
        observer.disconnect();
        watchedParent = panel.parentNode;
        observer.observe(watchedParent, { childList: true });
      }
    }
    // The A/B panel keeps its DOM for allocation edits and its lifecycle
    // actions navigate or reload the document. Only the builder is replaced.
    place(target);
    if (panel) {
      // The inspector can first open after refreshBoard imported an inert rail.
      if (window.__lgPanelsStale) bindFreshRail();
      observer = new MutationObserver(function () {
        var current = document.querySelector(builderSelector);
        if (!current) return;
        if (panel !== current) {
          panel = current;
          place(selector && (panel.matches(selector) ? panel : panel.querySelector(selector)));
          bindFreshRail();
        }
        // A later binding may have moved the whole builder into another slot.
        watchParent();
      });
      watchParent();
    }
  }
  window.__LG_INSPECTOR__.funnelEditorBlock = function (followBuilder) {
    return {
      mount: function (slot, ctx) { mount(slot, ctx, followBuilder); },
      populate: function (record, slot) { if (slot.refreshFunnelBlock) slot.refreshFunnelBlock(); },
      unmount: function (slot) { if (slot.unmountFunnelBlock) slot.unmountFunnelBlock(); }
    };
  };`;

for (const id of WIDGET_IDS) {
  registerInspectorWidget({
    id,
    lane: "10",
    owns: [],
    source: {
      kind: "script",
      html: () => "",
      script: `${id === "funnel-board" ? funnelWidgetScript : ""}
  window.__LG_INSPECTOR__.widget('${id}', window.__LG_INSPECTOR__.funnelEditorBlock(${id !== "funnel-ab"}));`,
    },
  });
}
