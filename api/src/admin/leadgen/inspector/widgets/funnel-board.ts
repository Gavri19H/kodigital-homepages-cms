import { QUOTE_RULES_SCRIPT } from "../../ui-rules-builder";
import { registerInspectorWidget } from "../adapter";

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
    if (!rail || rail.inspectorRoutingBound) return;
    rail.inspectorRoutingBound = true;
    ${QUOTE_RULES_SCRIPT}
  }

  function mount(slot, ctx, followBuilder) {
    var selector = ctx.config && ctx.config.selector;
    var target = selector && document.querySelector(selector);
    var panel = followBuilder ? (target ? target.closest(builderSelector) : document.querySelector(builderSelector)) : null;
    var node, observer, watchedParent, notice;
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
    }
    function unmount() {
      if (observer) observer.disconnect();
      origin.onFunnelDetach = slotAnchor.onFunnelDetach = null;
      if (node && node.parentNode === slot && origin.parentNode) origin.parentNode.replaceChild(node, origin);
      else remove(origin);
      remove(slotAnchor);
      remove(notice);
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
