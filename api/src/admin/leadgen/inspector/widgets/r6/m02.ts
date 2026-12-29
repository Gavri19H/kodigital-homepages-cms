// Inspector widgets of full-editor slice M02 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m02-ids.ts, in that order.
//
// "r6-m02" — "Whole funnel look" (catalogue 0-shared.js STD.funnelLook, D-75): "Use for whole funnel" stores this part's
// own Style settings as the funnel's look for its kind (theme_json.part_looks, PUT /dyn/r6-m02/part-looks, on the press,
// after a confirm); "Reset to theme" clears this part's own Style settings through the engine's clearPaths (saved with
// the section, like any edit). The funnel is one that uses the section: the one the editor was opened from, or the one
// the person picks when several do. The widget never writes on its own: open + Save writes nothing.
import { SAVE_FETCH, CHANGED_ELSEWHERE } from "../../../save-fetch";
import { embedFn } from "../../../embed-fn";
import {
  LOOK_RESET_KEEPS, lookPaths, lookResetKeeps, lookResetPaths, lookUnitsFor,
} from "../../../../../public/leadgen/dynamic/r6-m02/look-units";
import { ACTION_LOOK_ENTRIES, M02_ENTRY_SET, PART_LOOK_TYPES } from "../../../../../public/leadgen/dynamic/r6-m02/looks";
import { FUNNEL_LOOK_HEADING, FUNNEL_LOOK_HINT, RESET_CAPTION, USE_CAPTION } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../../adapter";

export const WIDGET_ID = "r6-m02";

// FULL-U1 (sweep B1): per kind, what the reset never removes (lookResetKeeps) and the content lists whose items lose
// only their look fields (LOOK_RESET_KEEPS).
const RESET_KEEPS = Object.fromEntries([...M02_ENTRY_SET].map(entry => [entry, {
  keeps: lookResetKeeps(entry, PART_LOOK_TYPES),
  items: Object.fromEntries(Object.entries(LOOK_RESET_KEEPS[entry] ?? {}).filter(([, fields]) => fields.length)),
}]));

// The picker stands last: it appears once the funnels are read, and must not move the buttons.
const html = () => `<div class="lg-insp-m02">`
  + `<div class="lg-insp-buttons"><button type="button" data-m02-use>${USE_CAPTION}</button>`
  + `<button type="button" data-m02-reset>${RESET_CAPTION}</button>`
  + `<button type="button" data-m02-clear hidden>Reset funnel default</button></div>`
  + `<p class="form-help" data-m02-note role="status">${FUNNEL_LOOK_HINT}</p>`
  + `<label class="form-help" data-m02-pick-label hidden>Which funnel? `
  + `<select class="form-select" data-m02-funnel data-entry-list aria-label="Which funnel"><option value="">Pick a funnel</option></select></label></div>`;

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
  var m02ResetPathsOf = ${embedFn(lookResetPaths)};
  var m02Keeps = ${jsonForScriptTag(RESET_KEEPS)};
  ${SAVE_FETCH}
  var m02Lists = new Map();
  function m02Own(record, key) { return record != null && Object.prototype.hasOwnProperty.call(record, key); }
  function m02Read(record, path) {
    return path.split('.').reduce(function (parent, key) {
      return parent && typeof parent === 'object' && m02Own(parent, key) ? parent[key] : undefined;
    }, record);
  }
  function m02Request(query, init) {
    return saveFetch('/api/admin/leadgen/dyn/r6-m02/part-looks?' + query, init).then(function (reply) {
      if (!reply.ok) {
        if (!(reply.status >= 400 && reply.status < 500)) throw reply.status;
        return reply.json().catch(function () { return {}; }).then(function (body) {
          var issue = body && body.issues && body.issues[0];
          throw { status: reply.status, message: (issue && issue.message) || (body && body.error) };
        });
      }
      return reply.json().then(function (body) {
        if (!body.funnels || !body.funnels[0] || !body.funnels[0].own || !body.funnels[0].revision) throw 0;
        return body.funnels[0];
      });
    });
  }
  function m02Funnels() {
    return window.__LG_INSPECTOR__.lookFunnels().then(function (rows) {
      return Promise.all(rows.map(function (row) {
        var query = 'quote=' + encodeURIComponent(row.quote_id) + '&funnel=' + encodeURIComponent(row.public_id);
        if (!m02Lists.has(query)) {
          m02Lists.set(query, m02Request(query).then(function (target) {
            target.query = query;
            target.funnel = row.public_id;
            return target;
          }, function (error) {
            m02Lists.delete(query);
            throw error;
          }));
        }
        return m02Lists.get(query);
      }));
    });
  }
  function m02Units(entry) {
    var shown = data.entries[entry];
    return shown ? m02UnitsFor(entry, shown.controls, data.bindings) : [];
  }
  function m02Target(view) {
    if (!view.funnels) return null;
    if (view.funnels.length === 1) return view.funnels[0];
    // The page picker can default to the first preview. Only an explicit
    // choice here (or a single eligible funnel) authorizes a whole-funnel write.
    var picked = view.picker.value;
    return view.funnels.filter(function (funnel) { return funnel.funnel === picked; })[0] || null;
  }
  function m02Enable(button, on, why) {
    if (on) { button.removeAttribute('disabled'); button.removeAttribute('title'); }
    else { button.setAttribute('disabled', ''); button.setAttribute('title', why); }
  }
  function m02Note(view, text) {
    view.note.setAttribute('role', /^(Save |Not saved|Changed in another window|Could not load)/.test(text) ? 'alert' : 'status');
    view.note.textContent = text;
  }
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
    var target = m02Target(view);
    view.clear.hidden = !(target && target.own[view.entry]);
    m02Enable(view.reset, view.paths.length > 0, 'This part has no look settings yet.');
    m02Note(view, (typeof view.said === 'function' ? view.said() : view.said) || m02Hint(view));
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
    m02Funnels().then(function (funnels) {
      view.funnels = funnels;
      view.error = null;
      Array.prototype.slice.call(view.picker.querySelectorAll('option'), 1).forEach(function (option) {
        view.picker.removeChild(option);
      });
      funnels.forEach(function (funnel) {
        var option = document.createElement('option');
        option.value = funnel.funnel;
        option.textContent = funnel.name || ('Funnel ' + funnel.quote_id);
        view.picker.appendChild(option);
      });
    }, function () { view.error = 'Could not load the funnel. Reload the page.'; }).then(function () {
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
  function m02Use(slot, reset) {
    var view = slot.m02;
    var target = m02Target(view);
    if (!target || target.saving) return;
    var save = document.getElementById('lg-section-save');
    var studio = window.__LG_INSPECTOR__.studio;
    if (save && (!save.disabled || (studio && studio.sectionSaveBusy && studio.sectionSaveBusy()))) {
      m02Show(slot, 'Save the section first, then use its look.');
      return;
    }
    if (reset && !target.own[view.entry]) return;
    var part = reset ? null : m02CurrentPart(view);
    var look = reset ? null : {};
    if (!reset) view.paths.forEach(function (path) {
      var value = m02Read(part, path);
      if (value !== undefined) look[path] = JSON.parse(JSON.stringify(value));
    });
    var inspector = window.__LG_INSPECTOR__;
    if (!reset && inspector.pressFunnelLook && inspector.pressFunnelLook({
      entry: view.entry, id: part && part.question_id, look: look, name: view.name.toLowerCase(),
      funnel: target.funnel, funnelName: target.name, say: function (text, refused) {
        m02Show(slot, refused ? 'Not saved. ' + text : text);
      }
    }, function () { if (target === m02Target(view)) saveDefault(); })) return;
    saveDefault();

    function saveDefault() {
      if (!reset && !Object.keys(look).length) {
        m02Note(view, 'Change the style of this part first.');
        return;
      }
      var kind = view.name.toLowerCase();
      var entry = view.entry;
      var local = entry === 'part-foldout' || entry === 'part-story' ? 'Letter case' :
        entry === 'part-scratch' || entry === 'part-group' ? 'Height' : '';
      var stays = local ? local + ' stays on this part.' : '';
      function update(saved) {
        target.looks = saved.looks;
        target.own = saved.own;
        target.revision = saved.revision;
        target.pending = null;
        m02Show(slot, reset ? 'Funnel default reset for ' + target.name + '.' : stays ? 'Saved. ' + stays : 'Saved for the whole funnel: ' + target.name + '.');
      }
      function check() {
        return m02Request(target.query).then(function (saved) {
          var pending = target.pending;
          if (JSON.stringify(saved.own[pending.entry] || null) === JSON.stringify(pending.look)) {
            update(saved);
            return pending.entry === entry && JSON.stringify(pending.look) === JSON.stringify(look);
          }
          if (saved.revision !== target.revision) throw 412;
          return false;
        }, function () { throw 0; }); // A failed read says nothing about the preceding PUT.
      }
      window.__studio.messages.confirmStep({ title: reset ? 'Reset the ' + kind + ' default in ' + target.name + '?' : 'Use this look for every ' + kind + ' in ' + target.name + '?',
        body: (!reset && stays) || 'Parts with their own look keep it.', confirm: reset ? 'Reset' : 'Use', cancel: 'Cancel' }).then(function (yes) {
        if (!yes || target !== m02Target(view) || target.saving) return;
        target.saving = true;
        m02Note(view, 'Saving…');
        var uncertain = 'Save not confirmed. Try again.';
        (target.pending ? check() : Promise.resolve(false)).then(function (landed) {
          if (landed) return;
          target.pending = { entry: entry, look: look };
          return m02Request(target.query, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry: entry, look: look, revision: target.revision, previous: target.own[entry] || null })
          }).then(update, function (status) {
            if (status && status.status >= 400 && status.status < 500) throw status;
            return check().then(function (stored) { if (!stored) throw 0; });
          });
        }).then(function () {
          view.uncertain = false;
        }, function (failure) {
          var status = failure && failure.status || failure;
          var reason = failure && typeof failure.message === 'string' ? failure.message : '';
          view.uncertain = !(status >= 400 && status < 500);
          if (!view.uncertain) target.pending = null;
          m02Show(slot, view.uncertain ? uncertain : status === 412 ? ${jsonForScriptTag(CHANGED_ELSEWHERE)} : reason ? 'Not saved. ' + reason : 'Not saved. Try again.');
        }).finally(function () { target.saving = false; });
      });
    }
  }
  // FULL-U1 (sweep B1): the look paths this part can give back to the funnel default — never what makes it its kind
  // or content it needs (a bars chart's bars and direction, a scratch card's cover).
  function m02Resets(view, record) {
    var plan = m02Keeps[view.entry] || { keeps: [], items: {} };
    return m02ResetPathsOf(view.paths, plan.keeps, plan.items, record);
  }
  // Order 95 (S0, REQUESTS row 2427): what a part without a look of its own follows. null: the funnel is not read.
  function m02Follows(view) {
    if (!view.funnels) return null;
    var picked = m02Target(view), all = picked ? [picked] : view.funnels;
    var styled = all.filter(function (funnel) { return Object.keys((funnel.looks || {})[view.entry] || {}).length; }).length;
    return !styled ? 'the theme' : styled === all.length ? 'the whole funnel look' : 'the whole funnel look, or the theme in a funnel without one,';
  }
  function m02Reset(slot) {
    var view = slot.m02;
    var current = view.record && m02CurrentPart(view);
    var paths = current ? m02Resets(view, current) : [];
    var own = paths.some(function (path) { return m02Read(current, path) !== undefined; });
    // Both sentences are made when they are shown, so a funnel that arrives after the press is named too.
    m02Load(slot);
    var plan = m02Keeps[view.entry] || { keeps: [], items: {} };
    var kept = (current ? view.units : []).filter(function (unit) {
      return !m02ResetPathsOf(unit.paths, plan.keeps, {}, current).length &&
        unit.paths.some(function (path) { return m02Read(current, path) !== undefined; });
    }).map(function (unit) { return unit.label.toLowerCase(); });
    var needed = kept.length === 1 ? kept[0] : kept.length + ' settings it needs';
    var except = kept.length ? ', except ' + needed : '';
    if (!own) {
      m02Show(slot, function () {
        var follows = m02Follows(view);
        if (!follows) return except ? 'Keeps ' + needed + '.' : 'This part has no look of its own.';
        return 'This part already follows ' + follows.replace(/,$/, '') + except + '.';
      });
      return;
    }
    window.__LG_INSPECTOR__.clearPaths(paths, plan.keeps);
    view.record = m02CurrentPart(view);
    m02Show(slot, function () {
      var follows = m02Follows(view);
      return (follows ? 'Follows ' + (except ? follows.replace(/,$/, '') + except : follows + ' now') : 'Reset' + except) + '. Save to keep it.';
    });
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
        clear: slot.querySelector('[data-m02-clear]'),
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
          if (type === 'click' && target.closest('[data-m02-clear]')) m02Use(slot, true);
          if (type === 'click' && target.closest('[data-m02-reset]')) m02Reset(slot);
        });
      });
    },
    populate: function (record, slot) {
      var view = slot.m02;
      view.record = record;
      m02Show(slot, view.uncertain ? undefined : '');
      m02LoadWhenShown(slot);
    },
    collect: function () {}
  });`,
  },
});
