import { L11_AREA_GLOBAL } from "../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "offers-legacy";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "9b",
  // Each use declares the paths its existing editor saves.
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var planSlot;
  var planEdits = { cells: new Map(), replacement: null };

  function rememberFields(edits, before, after, prefix) {
    new Set(Object.keys(before).concat(Object.keys(after))).forEach(function (key) {
      if (JSON.stringify(before[key]) === JSON.stringify(after[key])) return;
      if (key === 'rules') rememberFields(edits, before.rules, after.rules, 'rules.');
      else edits.set(prefix + key, after[key]);
    });
  }

  function appliedPlan(slot, ctx, before, after) {
    // Copy, add/remove and the grid toggles can change the row layout. For an edit
    // within that layout, replay only the changed fields of the cells the editor applied.
    var sameLayout = !planEdits.replacement && before.length === after.length && before.every(function (row, i) {
      var next = after[i];
      return row === next || (row.moment === next.moment && row.cells.length === next.cells.length &&
        row.cells.every(function (cell, j) { return cell.key === next.cells[j].key; }));
    });
    if (sameLayout) {
      after.forEach(function (row, i) {
        if (row === before[i]) return;
        row.cells.forEach(function (cell, j) {
          var old = before[i].cells[j];
          if (cell === old) return;
          var fields = planEdits.cells.get(cell.key) || new Map();
          rememberFields(fields, old, cell, '');
          if (fields.size) planEdits.cells.set(cell.key, fields);
        });
      });
    } else {
      planEdits.replacement = after;
      planEdits.cells.clear();
    }
    slot.offersPlan = planEdits;
    inspector.onInput(ctx.controlId);
  }

  function watchPlan(area, slot, ctx) {
    var plan = area.get().plan;
    function select() { planSlot = slot; }
    if (!planSlot) select();
    slot.addEventListener('click', select, true);
    slot.addEventListener('input', select, true);
    // writeCell, the grid toggles and Copy publish a new plan only on Apply.
    // Their selected cell keys, held rows and explicit copy matches stay with the original editors.
    area.changed(function (next) {
      var previous = plan;
      plan = next.plan;
      if (plan !== previous && planSlot === slot) appliedPlan(slot, ctx, previous, plan);
    });
  }

  function matchesConnector(row, kind) {
    return row && (row.kind === 'web' ? row.preset || row.kind : row.kind) === kind;
  }

  function watchConnector(area, list, dialog, slot, ctx) {
    var config = ctx.config;
    var field = config.field;
    var opening;
    var original = area.get();
    var edits = slot.offersEdits = new Map();
    function shown(root) {
      return JSON.stringify(Array.from(root.querySelectorAll(config.selector), function (input) {
        return input.value;
      }));
    }
    // The card handler has now built this connector's form. Done publishes the
    // area before closing it. A fresh Name input identifies each opening of the shared dialog.
    list.addEventListener('click', function (event) {
      var button = event.target.closest('[data-l11-edit]');
      if (!button) return;
      var id = button.closest('[data-l11-card]').getAttribute('data-l11-card');
      var row = area.get().connectors.find(function (item) { return item.id === id; });
      opening = null;
      if (!matchesConnector(row, config.connector)) return;
      opening = { row: row, name: dialog.querySelector('[name="name"]'), shown: shown(dialog), plan: area.get().plan };
      if (field === 'web.headers') {
        var saved = slot.offersSaved.find(function (item) { return item.id === id; });
        var headers = edits.get(id) || (saved || row).web.headers;
        opening.headers = new Map();
        dialog.querySelectorAll('[name="header_name"]').forEach(function (input, i) {
          opening.headers.set(input, { shown: shown(input.closest('.card')), value: headers[i] });
        });
      }
    });
    area.changed(function (next) {
      if (!opening || opening.name !== dialog.querySelector('[name="name"]') || opening.shown === shown(dialog)) return;
      if (field === 'plan') {
        if (opening.plan !== next.plan) appliedPlan(slot, ctx, opening.plan, next.plan);
        return;
      }
      var id = opening.row.id;
      var row = next.connectors.find(function (item) { return item.id === id; });
      if (!row) return;
      var value = readPath(row, field);
      if (JSON.stringify(value) === JSON.stringify(readPath(opening.row, field))) return;
      if (opening.headers) {
        value = Array.from(dialog.querySelectorAll('[name="header_name"]'), function (input, i) {
          var kept = opening.headers.get(input);
          return kept && kept.value && kept.shown === shown(input.closest('.card')) ? kept.value : value[i];
        });
      }
      var base = original.connectors.find(function (item) { return item.id === id; });
      var stored = slot.offersSaved.find(function (item) { return item.id === id; });
      // The original UI may display a saved regex as a list of email endings.
      if (base && stored && JSON.stringify(readPath(base, field)) === JSON.stringify(value)) value = readPath(stored, field);
      edits.set(id, value);
      inspector.onInput(ctx.controlId);
    });
  }

  function connectorButtons(record, slot, ctx) {
    var host = slot.offersConnectors;
    slot.textContent = '';
    var rows = ctx.row === undefined ? record.connectors : [record.connectors[ctx.row]];
    rows.filter(function (row) { return matchesConnector(row, ctx.config.connector); }).forEach(function (row) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary';
      button.textContent = 'Edit ' + row.name;
      button.addEventListener('click', function () {
        // renderList replaces the cards after every committed change. Resolve the saved ID at click time.
        var card = Array.from(host.list.querySelectorAll('[data-l11-card]')).find(function (item) {
          return item.getAttribute('data-l11-card') === row.id;
        });
        if (!card) return;
        card.querySelector('[data-l11-edit]').click();
        var input = host.dialog.querySelector(ctx.config.selector);
        if (input) input.focus();
      });
      slot.appendChild(button);
    });
    if (!slot.firstChild) slot.textContent = 'No matching connection selected.';
  }

  inspector.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var config = ctx.config || {};
      var area = window['${L11_AREA_GLOBAL}'];
      var block;
      if (config.connector) {
        var dialog = document.querySelector('dialog[data-l11-editor]');
        var list = document.querySelector('[data-l11-list]');
        if (area && list && dialog) {
          slot.offersConnectors = { list: list, dialog: dialog };
          if (config.field) watchConnector(area, list, dialog, slot, ctx);
          return;
        }
      } else if (typeof config.selector === 'string' && config.selector) {
        block = document.querySelector(config.selector);
        if (block && config.container) block = block.closest(config.container);
      }
      // readOffer and collectBody search the original form. readSettings also
      // searches its own group for rates and labels (ui-offer-script.ts:313-326).
      var form = block && block.closest('form');
      var slotForm = slot.closest('form');
      // FULL-FN (C-27): on an offer screen's own page the panel sits inside that page's form (native-host.ts), which
      // never submits as a page load; a block that is itself a form (the list's search) keeps its own submit there.
      var keepsForm = !form || (form === block ? !slotForm || !!slot.closest('[data-insp-native]') : slotForm === form);
      var settings = block && block.closest('[data-l8-settings]');
      var keepsSettings = !settings || settings === block || slot.closest('[data-l8-settings]') === settings;
      if (block && keepsSettings && keepsForm) {
        // FULL-FN: the form whose own save reads this block, so a native page knows which moved blocks it saves.
        if (form && form !== block && form.id) slot.setAttribute('data-offers-legacy-form', form.id);
        // FIX-X2: a block whose buttons the page wires by click delegation on a fixed container (config.delegate:
        // { container, match }) keeps working outside it: a click on a matching button is replayed on a bare copy
        // of that button inside the container, so the page's own handler reads the same data attributes.
        var delegate = config.delegate;
        var home = delegate && typeof delegate.container === 'string' ? document.querySelector(delegate.container) : null;
        if (home && typeof delegate.match === 'string' && !slot.offersDelegated) {
          slot.offersDelegated = true;
          slot.addEventListener('click', function (event) {
            var hit = event.target && event.target.closest ? event.target.closest(delegate.match) : null;
            if (!hit || !slot.contains(hit) || home.contains(slot)) return;
            var proxy = hit.cloneNode(false);
            proxy.removeAttribute('id');
            proxy.hidden = true;
            home.appendChild(proxy);
            try { proxy.click(); } finally { home.removeChild(proxy); }
          });
        }
        if (block.parentNode !== slot) slot.appendChild(block);
        // FULL-U1 (sweep SB-5): the moved block is the editor of every row it covers (its own fields and Save); the
        // catalogue's inert drawings of those rows (shown empty, never turning Save on) are hidden.
        var ownRow = slot.closest('[data-insp-control]');
        Object.keys(ctx.covered || {}).forEach(function (id) {
          if (ctx.covered[id] && ctx.covered[id] !== ownRow) ctx.covered[id].hidden = true;
        });
        // #11: a moved block with its own buttons (the share settings card's Save, the rule form's Add rule / Cancel)
        // hides the catalogue's button row for it (config.hideRows), so the buttons show once.
        (Array.isArray(config.hideRows) ? config.hideRows : []).forEach(function (id) {
          var dup = document.querySelector('[data-insp-control="' + id + '"]');
          if (dup) dup.hidden = true;
        });
        // FULL-U1 (sweep SB-1): a picker that is one column of the binding's record (config.value) saves with it.
        if (config.value) slot.setAttribute('data-offers-legacy-record', '');
        // FIX-X2: a moved block that carries its own <label for> (config.ownLabel) is the row's one label: the row's
        // catalogue label is hidden, so the label shows once ("Quote", never "Quote / Quote").
        if (config.ownLabel) {
          var row = slot.closest('[data-insp-control]');
          Array.prototype.forEach.call(row ? row.children : [], function (child) {
            if (child.tagName === 'SPAN' && child.classList.contains('form-label')) child.hidden = true;
          });
        }
        // FIX-X2: blocks the page shows instead of this one in other states (config.with, e.g. the offers table's
        // loading note and empty state) move along with it, in order, so the slot is never blank.
        (Array.isArray(config.with) ? config.with : []).forEach(function (selector) {
          var extra = typeof selector === 'string' && document.querySelector(selector);
          if (extra && extra !== block && !extra.contains(slot) && extra.parentNode !== slot) slot.appendChild(extra);
        });
        if (area && config.field === 'plan') {
          watchPlan(area, slot, ctx);
          // These rows are drawn by the mounted table or dialog itself.
          Object.keys(ctx.covered).forEach(function (id) { ctx.covered[id].hidden = true; });
        }
        if (block.hasAttribute('data-l11-cell')) {
          // Opening the dialog from the grid must also reveal its catalogue tab.
          var view = slot.closest('[data-insp-entry]');
          var grid = document.querySelector('[data-l11-grid]');
          if (grid) grid.addEventListener('click', function (event) {
            if (event.target.closest('td[data-l11-connector] button')) view.querySelector('[data-insp-tab-btn="Cell"]').click();
          }, true);
          block.addEventListener('close', function () { view.querySelector('[data-insp-tab-btn="Grid"]').click(); });
        }
        return;
      }
      // #11: some lines are true only on the split page itself (config.onSplitPage), or only while a share is open
      // there (config.shareOnly, ?share=). Elsewhere (the Studio) the block keeps its normal text. config.hideGroup
      // hides the block's whole group instead of drawing a line (the Bucket form while a share is open).
      var path = String((window.location && window.location.pathname) || '');
      var search = String((window.location && window.location.search) || '');
      var onPage = path.indexOf('/admin/leadgen/auction/') === 0 && path.slice(-5) === '/edit' &&
        (!config.shareOnly || /[?&]share=/.test(search));
      var group = config.hideGroup && onPage ? slot.closest('details.lg-insp-group') : null;
      if (group) { group.hidden = true; return; }
      if (typeof config.onSplitPage === 'string' && config.onSplitPage && onPage) {
        var pageLine = document.createElement('p');
        pageLine.className = 'form-help';
        pageLine.setAttribute('data-offers-legacy-absent', '');
        pageLine.textContent = config.onSplitPage;
        slot.appendChild(pageLine);
        return;
      }
      // FULL-FN: a block the page draws only in some states (e.g. a split's flat rules list, which a split with
      // buckets keeps per share) says why it is not here, in the words of its binding (config.absent).
      if (typeof config.absent === 'string' && config.absent) {
        var reason = document.createElement('p');
        reason.className = 'form-help';
        reason.setAttribute('data-offers-legacy-absent', '');
        reason.textContent = config.absent;
        slot.appendChild(reason);
        // #11: the rows this missing block would edit are not drawn as empty copies under its line either.
        Object.keys(ctx.covered || {}).forEach(function (id) { if (ctx.covered[id] && ctx.covered[id] !== slot.closest('[data-insp-control]')) ctx.covered[id].hidden = true; });
        return;
      }
      var link = document.createElement('a');
      if (window.location && window.location.href) {
        var url = new URL(window.location.href);
        url.searchParams.set('inspector', '1');
        link.setAttribute('href', url.pathname + url.search + url.hash);
      }
      link.textContent = 'open the old editor';
      var line = document.createElement('p');
      line.textContent = 'This part of the editor could not be found — ';
      line.appendChild(link);
      slot.appendChild(line);
    },
    populate: function (record, slot, ctx) {
      // FULL-U1 (sweep SB-1): a moved picker that is one column of the record (config.value) shows that column.
      var valuePath = ctx && ctx.config && ctx.config.value;
      var picker = valuePath && slot.querySelector(ctx.config.selector);
      if (picker && record) picker.value = record[valuePath] == null ? '' : String(record[valuePath]);
      if (slot.offersConnectors) {
        if (!slot.offersSaved) slot.offersSaved = record.connectors;
        connectorButtons(record, slot, ctx);
      }
    },
    collect: function (record, slot, ctx) {
      var valuePath = ctx && ctx.config && ctx.config.value;
      var picker = valuePath && slot.querySelector(ctx.config.selector);
      if (picker) record[valuePath] = picker.value === '' ? null : picker.value;
      if (slot.offersPlan) {
        if (planEdits.replacement) record.plan = planEdits.replacement;
        else record.plan.forEach(function (row) {
          row.cells.forEach(function (cell) {
            var fields = planEdits.cells.get(cell.key);
            if (fields) fields.forEach(function (value, path) { writePath(cell, path, value); });
          });
        });
      }
      if (slot.offersEdits && slot.offersEdits.size) {
        record.connectors.forEach(function (row) {
          if (slot.offersEdits.has(row.id)) writePath(row, ctx.config.field, slot.offersEdits.get(row.id));
        });
      }
    }
  });`,
  },
});
