// Inspector widgets of full-editor slice M02 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m02-ids.ts, in that order.
//
// "r6-m02" — "Whole funnel look" (catalogue 0-shared.js STD.funnelLook, D-75): "Use for whole funnel" stores this part's
// own Style settings as the funnel's look for its kind (quote area part_looks, PUT /dyn/r6-m02/part-looks, on the press,
// after a confirm); "Reset to theme" clears this part's own Style settings through the engine's clearPaths (saved with
// the section, like any edit). The funnel is one that uses the section: the one the editor was opened from, or the one
// the person picks when several do. The widget never writes on its own: open + Save writes nothing.
import { embedFn } from "../../../embed-fn";
import {
  LOOK_RESET_KEEPS, lookPaths, lookResetKeeps, lookResetPaths, lookStays, lookUnitsFor,
} from "../../../../../public/leadgen/dynamic/r6-m02/look-units";
import { ACTION_LOOK_ENTRIES, M02_ENTRY_SET, PART_LOOK_TYPES } from "../../../../../public/leadgen/dynamic/r6-m02/looks";
import { FUNNEL_LOOK_HEADING, FUNNEL_LOOK_HINT, RESET_CAPTION, USE_CAPTION } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { lookPanelKinds, lookPanelRole } from "../../../look-panel/model";
import { registerInspectorWidget } from "../../adapter";

export const WIDGET_ID = "r6-m02";

// FULL-U1 (sweep B1): per kind, what the reset never removes (lookResetKeeps) and the content lists whose items lose
// only their look fields (LOOK_RESET_KEEPS).
const RESET_KEEPS = Object.fromEntries([...M02_ENTRY_SET].map(entry => [entry, {
  keeps: lookResetKeeps(entry, PART_LOOK_TYPES),
  items: Object.fromEntries(Object.entries(LOOK_RESET_KEEPS[entry] ?? {}).filter(([, fields]) => fields.length)),
}]));

/** The names of a part's own look values, as the look panel shows them. */
export const lookNames = () => ({
  roles: Object.fromEntries(lookPanelKinds().map(k => [k.role, k.label])),
  keys: Object.fromEntries(lookPanelKinds().flatMap(k => lookPanelRole(k.role).tabs.flatMap(t => t.keys.map(key => [key.key, key.label])))),
});

// The picker stands last: it appears once the funnels are read, and must not move the buttons.
const html = () => `<div class="lg-insp-m02">`
  + `<div class="lg-insp-buttons"><button type="button" data-m02-use>${USE_CAPTION}</button>`
  + `<button type="button" data-m02-reset>${RESET_CAPTION}</button></div>`
  + `<p class="form-help" data-m02-note role="status">${FUNNEL_LOOK_HINT}</p>`
  + `<label class="form-help" data-m02-pick-label hidden>Which funnel? `
  + `<select class="form-select" data-m02-funnel aria-label="Which funnel"><option value="">Pick a funnel</option></select></label></div>`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns: [],
  source: {
    kind: "script",
    html,
    script: `
  // The original catalogue action stays available to standalone hosts.
  // When Studio installs its record providers, give it the same independent
  // look picker, confirmation and reset as the other part kinds.
  window.__LG_INSPECTOR__.installPartLook = function (row, entry) {
    if (${jsonForScriptTag(ACTION_LOOK_ENTRIES)}.indexOf(entry) === -1) return false;
    var id = row.getAttribute('data-insp-control');
    var binding = data.bindings[id];
    if (!binding || binding.action !== 'look-funnel-default') return false;
    var buttons = row.querySelector('[data-insp-action]');
    if (!buttons) return false;
    var slot = document.createElement('div');
    slot.setAttribute('data-insp-widget-slot', 'r6-m02');
    slot.setAttribute('data-insp-covers', id);
    slot.innerHTML = ${jsonForScriptTag(html())};
    // In place of the button row, never inside it: the row paints its first child as the main button.
    buttons.parentNode.parentNode.replaceChild(slot, buttons.parentNode);
    data.bindings[id] = { kind: 'widget', widget: 'r6-m02', covers: [id], owns: [] };
    return true;
  };
  var m02UnitsFor = ${embedFn(lookUnitsFor)};
  var m02PathsOf = ${embedFn(lookPaths)};
  var m02StaysOf = ${embedFn(lookStays)};
  var m02Names = ${jsonForScriptTag(lookNames())};
  // The sentence that names what a press leaves on the part; '' when everything went along.
  window.__LG_INSPECTOR__.lookStays = function (entry, sent, part) {
    var names = data.entries[entry] ? m02StaysOf(entry, data.entries[entry].controls, data.bindings, sent, part, m02Names) : [];
    return names.length ? ' These stay on this part only: ' + names.join(', ') + '.' : '';
  };
  var m02ResetPathsOf = ${embedFn(lookResetPaths)};
  var m02Keeps = ${jsonForScriptTag(RESET_KEEPS)};
  var m02Lists = new Map();
  function m02Own(record, key) { return record != null && Object.prototype.hasOwnProperty.call(record, key); }
  function m02Read(record, path) {
    return path.split('.').reduce(function (parent, key) {
      return parent && typeof parent === 'object' && m02Own(parent, key) ? parent[key] : undefined;
    }, record);
  }
  function m02Request(query, init) {
    return fetch('/api/admin/leadgen/dyn/r6-m02/part-looks?' + query, init).then(function (reply) {
      return reply.text().then(function (text) {
        var body = null;
        try { body = JSON.parse(text); } catch (e) {}
        if (reply.ok && body) return body;
        var reasons = body && Array.isArray(body.issues) ? body.issues.map(function (issue) { return issue.message; }) : [];
        throw new Error(reasons.length ? reasons.join(' ') : (body && body.error) || text || ('HTTP ' + reply.status));
      });
    });
  }
  function m02SectionRef() {
    var found = ((window.location && window.location.pathname) || '').match(/\\/sections\\/([^/]+)\\/edit/);
    return found ? decodeURIComponent(found[1]) : null;
  }
  function m02Funnels(quoteId) {
    // With both, the route answers the quote's funnel only when it uses this section, else the funnels that do.
    var query = [quoteId === null ? '' : 'quote=' + encodeURIComponent(quoteId), m02SectionRef() ? 'section=' + encodeURIComponent(m02SectionRef()) : '']
      .filter(Boolean).join('&') || 'section=';
    if (!m02Lists.has(query)) {
      m02Lists.set(query, m02Request(query).then(function (body) { return body.funnels || []; }, function (error) {
        m02Lists.delete(query);
        throw error;
      }));
    }
    return m02Lists.get(query);
  }
  function m02Units(entry) {
    var shown = data.entries[entry];
    return shown ? m02UnitsFor(entry, shown.controls, data.bindings) : [];
  }
  function m02Target(view) {
    if (!view.funnels) return null;
    if (view.funnels.length === 1) return view.funnels[0];
    var picked = view.picker.value;
    return view.funnels.filter(function (funnel) { return String(funnel.quote_id) === picked; })[0] || null;
  }
  function m02Enable(button, on, why) {
    if (on) { button.removeAttribute('disabled'); button.removeAttribute('title'); }
    else { button.setAttribute('disabled', ''); button.setAttribute('title', why); }
  }
  function m02Note(view, text) { view.note.textContent = text; }
  // What the box says before a press: why the button waits, or what it leaves alone.
  function m02Hint(view) {
    if (view.error) return 'Could not load the funnel. Reload the page.';
    if (view.funnels && !view.funnels.length) return 'Add this section to a funnel first.';
    if (view.funnels && !m02Target(view)) return 'Pick the funnel first.';
    return ${jsonForScriptTag(FUNNEL_LOOK_HINT)};
  }
  function m02Show(slot, said) {
    var view = slot.m02;
    // The answer to a press stays when the funnels arrive after it.
    if (said !== undefined) view.said = said;
    var row = slot.closest('[data-insp-control]');
    if (row) {
      // studio-records.ts hides this row for kinds outside FUNNEL_DEFAULT_TARGETS; M02 draws them.
      row.hidden = false;
      var heading = row.querySelector('.form-label');
      if (heading) heading.textContent = ${jsonForScriptTag(FUNNEL_LOOK_HEADING)};
    }
    view.pickLabel.hidden = !view.funnels || view.funnels.length < 2;
    m02Enable(view.use, !!m02Target(view), view.funnels ? m02Hint(view) : 'Loading the funnel…');
    m02Enable(view.reset, view.paths.length > 0, 'This part has no look settings yet.');
    m02Note(view, view.said || m02Hint(view));
    view.note.title = view.error || '';
  }
  // FULL-INT: the funnel list is read once the row is on screen (IntersectionObserver), or at once where the page has
  // no observer; a page without fetch (script-only hosts) never reads it. Opening a part therefore costs no request
  // while the Style tab is closed.
  function m02LoadWhenShown(slot) {
    var view = slot.m02;
    if (view.loading || view.funnels || view.watching || typeof fetch !== 'function') return;
    var Observer = window.IntersectionObserver;
    if (typeof Observer !== 'function') {
      // No visibility signal: read the funnels on the person's first touch of this row, never on open.
      view.watching = { disconnect: function () {} };
      ['focusin', 'pointerdown', 'mouseover'].forEach(function (type) {
        slot.addEventListener(type, function first() {
          slot.removeEventListener(type, first);
          view.watching = null;
          m02Load(slot);
        });
      });
      return;
    }
    view.watching = new Observer(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      view.watching.disconnect();
      view.watching = null;
      m02Load(slot);
    });
    view.watching.observe(slot);
  }
  function m02Load(slot) {
    var view = slot.m02;
    if (view.loading || view.funnels || typeof fetch !== 'function') return;
    view.loading = true;
    m02Funnels(view.quoteId).then(function (funnels) {
      view.funnels = funnels;
      view.error = null;
      Array.prototype.slice.call(view.picker.querySelectorAll('option'), 1).forEach(function (option) {
        view.picker.removeChild(option);
      });
      funnels.forEach(function (funnel) {
        var option = document.createElement('option');
        option.value = String(funnel.quote_id);
        option.textContent = funnel.name || ('Funnel ' + funnel.quote_id);
        view.picker.appendChild(option);
      });
    }, function (error) { view.error = error.message; }).then(function () {
      view.loading = false;
      m02Show(slot);
    });
  }
  function m02CurrentPart(view) {
    var inspector = window.__LG_INSPECTOR__;
    var studio = inspector.studio;
    var selected = studio && typeof studio.selected === 'function' && studio.selected();
    var node = selected && selected.question_id && view.record && selected.question_id === view.record.question_id ? selected : view.record;
    return node ? inspector.collect(node).record : null;
  }
  function m02Use(slot, today) {
    var view = slot.m02;
    var target = m02Target(view);
    if (!target) return;
    var part = m02CurrentPart(view);
    var look = {};
    view.paths.forEach(function (path) {
      var value = m02Read(part, path);
      if (value !== undefined) look[path] = JSON.parse(JSON.stringify(value));
    });
    var stays = window.__LG_INSPECTOR__.lookStays(view.entry, view.paths, part);
    if (!Object.keys(look).length) {
      m02Note(view, stays ? 'Nothing saved for the whole funnel.' + stays
        : 'Change the style of this part first.');
      return;
    }
    var kind = view.name.toLowerCase();
    var press = window.__LG_INSPECTOR__.pressFunnelLook;
    if (!today && press && press({ entry: view.entry, id: part.question_id, look: look, name: kind,
      say: function (text) { m02Note(view, text); } }, function () { m02Use(slot, true); })) return;
    if (!window.confirm('Use this look for every ' + kind + ' in ' + target.name + '? Parts that set their own look keep it.')) return;
    m02Note(view, 'Saving…');
    m02Request('quote=' + encodeURIComponent(target.quote_id), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry: view.entry, look: look })
    }).then(function (body) {
      var saved = body.funnels && body.funnels[0];
      if (saved) target.looks = saved.looks;
      m02Show(slot, 'Saved for the whole funnel.' + stays);
    }, function (error) { m02Note(view, 'Could not save. ' + error.message); });
  }
  // FULL-U1 (sweep B1): the look paths this part can give back to the funnel default — never what makes it its kind
  // or content it needs (a bars chart's bars and direction, a scratch card's cover).
  function m02Resets(view, record) {
    var plan = m02Keeps[view.entry] || { keeps: [], items: {} };
    return m02ResetPathsOf(view.paths, plan.keeps, plan.items, record);
  }
  function m02Reset(slot) {
    var view = slot.m02;
    var current = view.record && m02CurrentPart(view);
    var paths = current ? m02Resets(view, current) : [];
    var own = paths.some(function (path) { return m02Read(current, path) !== undefined; });
    if (!own) { m02Note(view, 'This part already follows the theme.'); return; }
    var plan = m02Keeps[view.entry] || { keeps: [], items: {} };
    window.__LG_INSPECTOR__.clearPaths(paths, plan.keeps);
    var kept = view.units.filter(function (unit) {
      return !m02ResetPathsOf(unit.paths, plan.keeps, {}, current).length &&
        unit.paths.some(function (path) { return m02Read(current, path) !== undefined; });
    }).map(function (unit) { return unit.label.toLowerCase(); });
    view.record = m02CurrentPart(view);
    m02Show(slot, 'Follows the theme' + (kept.length ? ', except ' + (kept.length === 1 ? kept[0] : kept.length + ' settings it needs') : ' now') + '. Save to keep it.');
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var entry = ctx.controlId.split('/')[0];
      var units = m02Units(entry);
      var view = slot.m02 = {
        entry: entry, name: (data.entries[entry] && data.entries[entry].name) || 'part', quoteId: ctx.quoteId,
        units: units, paths: m02PathsOf(units), funnels: null, record: null,
        picker: slot.querySelector('[data-m02-funnel]'),
        pickLabel: slot.querySelector('[data-m02-pick-label]'),
        use: slot.querySelector('[data-m02-use]'), reset: slot.querySelector('[data-m02-reset]'),
        note: slot.querySelector('[data-m02-note]')
      };
      // The picker and buttons are this widget's own: the engine never sees them as an edit of the part.
      ['input', 'change', 'click'].forEach(function (type) {
        slot.addEventListener(type, function (event) {
          var target = event.target;
          if (!target || !target.closest || !target.closest('.lg-insp-m02')) return;
          event.stopPropagation();
          if (type === 'change' && target === view.picker) m02Show(slot, '');
          if (type === 'click' && target.closest('[data-m02-use]')) m02Use(slot);
          if (type === 'click' && target.closest('[data-m02-reset]')) m02Reset(slot);
        });
      });
    },
    populate: function (record, slot) {
      var view = slot.m02;
      view.record = record;
      m02Show(slot, '');
      m02LoadWhenShown(slot);
    },
    collect: function () {}
  });`,
  },
});
