// The native quote tabs and their catalogue views share the original event-bound
// panels. Restore both a block and its nested settings before switching native tabs.
export const nativeQuotePanelsScript = `
  (function () {
    var host = editor.querySelector('[data-insp-templates-host]');
    if (!host) return;
    var uses = new Map();
    function visible(view) { return host.classList.contains('active') && !view.entry.hidden; }
    function show(slot, view) {
      if (!slot.unmountFunnelBlock) view.widget.mount(slot, view.context);
      view.widget.populate(null, slot);
    }
    function sync() {
      var slots = Array.from(uses.keys());
      slots.slice().reverse().forEach(function (slot) {
        if (!visible(uses.get(slot)) && slot.unmountFunnelBlock) slot.unmountFunnelBlock();
      });
      slots.forEach(function (slot) { if (visible(uses.get(slot))) show(slot, uses.get(slot)); });
    }
    ['funnel-board', 'funnel-ab'].forEach(function (id) {
      var widget = inspector.funnelEditorBlock(id === 'funnel-board');
      inspector.widget(id, {
        mount: function (slot, context) {
          var entry = slot.closest('[data-insp-entry]');
          if (entry && entry.closest('[data-insp-templates-host]') === host) uses.set(slot, { widget: widget, entry: entry, context: context });
          else widget.mount(slot, context);
        },
        populate: function (record, slot, context) {
          var view = uses.get(slot);
          if (!view) { widget.populate(record, slot, context); return; }
          if (visible(view)) show(slot, view);
        },
        unmount: function (slot) { uses.delete(slot); widget.unmount(slot); }
      });
    });
    inspector.on('populate', sync);
    if (typeof MutationObserver === 'function') new MutationObserver(sync).observe(host, { attributes: true, attributeFilter: ['class'] });
  }());`;
