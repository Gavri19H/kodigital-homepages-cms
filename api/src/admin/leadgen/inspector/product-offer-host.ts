// The saved offer has one submit button, including implicit submission by Enter.
// The inspector owns six scalars. Everything else belongs to the moved form.
export const productOfferHost = String.raw`
  var owner = 'product-offer';
  var button = host.querySelector('[data-insp-host-save]');
  var unsaved = document.createElement('span');
  unsaved.className = 'studio-unsaved';
  unsaved.setAttribute('role', 'status');
  unsaved.title = unsaved.textContent = 'Unsaved changes';
  unsaved.hidden = true;
  host.querySelector('.builder-head b').after(unsaved);
  var pending = null, uncertain = null, current = null;
  // A refused repeat ends replay, but the original PUT may have been stored.
  var refusedRepeat = null;
  var fallback = 'Not saved. Try again.';
  var lost = 'Save not confirmed. Try again.';
  var failure = '';
  var baseCanSave = inspector.canSave;
  inspector.canSave = function () { return !!uncertain || !!refusedRepeat || baseCanSave(); };
  function paintOffer() {
    var dirty = inspector.canSave();
    button.disabled = !!pending || !dirty;
    unsaved.hidden = !dirty && !pending;
    if (dirty && hostStatus.textContent === 'Saved.') {
      hostStatus.hidden = true;
      hostStatus.textContent = '';
    }
  }
  inspector.on('changes', paintOffer);
  function capture() {
    var press = root.captureOffer();
    if (!press) return null;
    press.notes = inspector.notePress();
    press.fields = legacyFields();
    if (refusedRepeat && !uncertain) includeClears(refusedRepeat, press);
    return press;
  }
  function overlay(offer, record, paths) {
    paths.forEach(function (path) {
      var key = path.split('.')[1];
      if (key) {
        var value = (record.payment_settings || {})[key];
        offer.payment_settings[key] = value || (key === 'identity' ? 'email' : key === 'plan_source' ? 'offer' : undefined);
      } else offer[path] = record[path];
    });
  }
  function accept(press) {
    legacyOpenedFields = press.fields.map(function (field) {
      var aliases = press.aliases[field.el.name];
      var key = field.text.slice(field.el.name.length + 1);
      return aliases && aliases[key] ? field.el.name + '=' + aliases[key] : field.text;
    });
    legacyOpened = legacyOpenedFields.length + '|' + legacyOpenedFields.join('\u0001');
    legacyDirty = legacyState() !== legacyOpened;
  }
  inspector.saveWithPageForm = function (name, record, paths) {
    if (name !== owner || !current) return null;
    var press = current;
    if (!press.submitted) overlay(press.offer, record, paths);
    press.submitted = true;
    return legacySave().lgSave(press).then(function (message) {
      if (!message) refusedRepeat = null;
      else if (uncertain === press && message !== lost) refusedRepeat = press;
      uncertain = message === lost ? press : null;
      if (message) {
        failure = message;
        throw new Error(message);
      }
      accept(press);
    });
  };
  function write(press) {
    current = press;
    var note = press.notes[owner];
    if (note && (note.error || note.writes.size)) {
      return inspector.saveOwners({ press: press.notes }).then(function (report) {
        if (report.failed.length || !report.saved.includes(owner)) throw new Error(fallback);
        return report;
      });
    }
    return inspector.saveWithPageForm(owner, {}, []).then(function () { return { saved: [owner], failed: [] }; });
  }

  function includeClears(previous, press) {
    press.offer.products.forEach(function (item, index) {
      if (!item.id) return;
      var stored = previous.offer.products[previous.products.indexOf(press.products[index])];
      if (!stored) return;
      ['app_plan_id','intro_provider_ref','plan_type_label','paypro_variant'].forEach(function (name) {
        if (stored[name] !== undefined && item[name] === undefined) item[name] = '';
      });
    });
  }

  // A lost PUT is repeated exactly. Rebase the second press on the acknowledged
  // rows and include an undo even if it matched the pre-loss baseline.
  function resume(previous, press) {
    var offer = press.offer;
    var aliases = previous.aliases;
    ['products', 'price_lists'].forEach(function (key) {
      press[key].forEach(function (row, index) {
        if (previous[key].indexOf(row) < 0) return;
        var item = offer[key][index];
        item.key = row.getAttribute('data-row-key');
        item.id = row.getAttribute('data-row-id');
      });
    });
    includeClears(previous, press);
    offer.products.forEach(function (p) { if (p.renews_into) p.renews_into = aliases.renews_into[p.renews_into] || p.renews_into; });
    offer.price_lists.forEach(function (l) { l.items.forEach(function (i) { i.product = aliases.renews_into[i.product] || i.product; }); });
    offer.codes.items.forEach(function (c) { if (c.list) c.list = aliases.list[c.list] || c.list; });
    var before = previous.notes[owner], now = press.notes[owner];
    if (before && now && !now.error) {
      before.writes.forEach(function (item, key) {
        overlay(offer, before.record, [item.path]);
        if (!now.writes.has(key)) now.writes.set(key, item);
      });
      now.writes.forEach(function (item, key) {
        var path = item.path.split('.');
        function get(record) { return path.reduce(function (obj, name) { return obj && obj[name]; }, record); }
        if (get(now.record) === get(before.record)) now.writes.delete(key);
      });
    }
    if ((!now || (!now.writes.size && !now.error)) && press.fields.length === previous.fields.length &&
        press.fields.every(function (field, i) { return field.text === 'addon_route=' || field.text === previous.fields[i].text; })) {
      return { saved: [owner], failed: [] };
    }
    return write(press);
  }
  root.hostSave = inspector.hostSave = function () {
    if (pending) return pending;
    legacyCheck();
    if (!inspector.canSave()) return Promise.resolve({ saved: [], failed: [] });
    // Nothing is sent or repeated from here. A lost press stays in uncertain for the next good Save.
    var stopped = root.stopAtBox();
    if (stopped) {
      hostStatus.setAttribute('role', 'alert');
      say(stopped);
      return Promise.resolve({ saved: [], failed: [{ owner: owner, message: stopped }] });
    }
    var previous = uncertain;
    if (previous && previous.notes[owner]) {
      var retry = inspector.notePress()[owner];
      if (retry) previous.notes[owner].number = retry.number;
    }
    var press = capture();
    failure = '';
    hostStatus.setAttribute('role', 'status');
    say('Saving...');
    pending = Promise.resolve().then(function () {
      if (!press) { failure = 'Give each static label a different name.'; throw new Error(failure); }
      return previous ? write(previous).then(function () { return resume(previous, press); }) : write(press);
    }).catch(function () {
      return { saved: [], failed: [{ owner: owner, message: failure || fallback }] };
    }).then(function (report) {
      pending = current = null;
      inspector.refreshChanges(true);
      paintOffer();
      if (report.failed.length) {
        hostStatus.setAttribute('role', 'alert');
        say(report.failed[0].message);
      } else if (inspector.canSave()) say('Unsaved changes.');
      else {
        say('Saved.');
        if (press.reload || (previous && previous.reload)) window.location.reload();
      }
      return report;
    });
    paintOffer();
    return pending;
  };
`;
