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
    button.setAttribute('aria-disabled', String(!!pending || !dirty));
    unsaved.hidden = !dirty && !pending;
    if (dirty && hostStatus.textContent === 'Saved.') {
      hostStatus.hidden = true;
      hostStatus.textContent = '';
    }
    settleIssues();
  }
  // What each box of the page's form held at the last good save, by box: rows come and go.
  var stored = new Map();
  window.setTimeout(function () {
    legacyFields().forEach(function (field) { stored.set(field.el, field.text); });
  }, 0);
  // What stands on the page now. A half-typed number reads as empty but is not the empty box that was stored.
  function standing(notes) {
    var texts = new Map();
    legacyFields().forEach(function (field) {
      texts.set(field.el, field.text + (field.el.validity.badInput ? '\u0001' : ''));
    });
    return { texts: texts, notes: notes || inspector.notePress() };
  }
  function changed(target, at) {
    var path = root.ownedPath(target);
    if (path) {
      var note = at.notes[owner];
      return !!note && (!!note.error || Array.from(note.writes.values()).some(function (item) { return item.path === path; }));
    }
    var boxes = target.type === 'radio' ? root.querySelectorAll('[name="' + target.name + '"]')
      : target.matches('input,select,textarea') ? [target] : target.querySelectorAll('input,select,textarea');
    return Array.from(boxes).some(function (box) { return at.texts.get(box) !== stored.get(box); });
  }
  function stillOpen(issues) {
    if (!inspector.canSave()) return [];
    var now = standing();
    return issues.filter(function (issue) {
      return root.contains(issue.target) && !(issue.changed && !changed(issue.target, now));
    });
  }
  function noLine() {
    hostStatus.hidden = true;
    hostStatus.textContent = '';
    hostStatus.setAttribute('role', 'status');
  }
  // A refusal goes once its setting is again as saved. One whose setting stood as saved when Save was
  // pressed (a new plan's empty ID) stays until nothing is unsaved. The line at Save says the first left.
  function settleIssues() {
    var open = root.openIssues;
    if (!open.length || pending) return;
    var left = stillOpen(open);
    if (left.length === open.length) return;
    open.forEach(function (issue) { if (left.indexOf(issue) < 0) root.dropIssue(issue.target); });
    root.openIssues = left;
    if (!left.length) noLine();
    else if (hostStatus.textContent !== left[0].message) say(left[0].message);
  }
  ['input', 'change', 'click'].forEach(function (type) {
    document.addEventListener(type, function () { window.setTimeout(settleIssues, 0); }, true);
  });
  function refuse(issues, at) {
    issues.forEach(function (issue) { issue.changed = changed(issue.target, at); });
    var left = root.openIssues = stillOpen(issues);
    if (!left.length) return noLine();
    // The line first: it moves the page, and the page is placed once.
    hostStatus.setAttribute('role', 'alert');
    say(left[0].message);
    root.drawIssues(left);
  }
  inspector.on('changes', paintOffer);
  // Typing is compared one turn later, so it is compared here first.
  window.addEventListener('beforeunload', function (event) {
    legacyCheck();
    // A typed key has its own Save key, so it lights nothing here. A saved one empties its box.
    var typedKey = Array.from(document.querySelectorAll('[data-l8-key] input')).some(function (box) { return box.value !== ''; });
    if (pending || inspector.canSave() || typedKey) { event.preventDefault(); event.returnValue = ''; }
  });
  function capture() {
    var press = root.captureOffer();
    if (!press) return null;
    press.notes = inspector.notePress();
    press.fields = legacyFields();
    press.standing = standing(press.notes);
    if (refusedRepeat && !uncertain) {
      includeClears(refusedRepeat, press);
      // The server compares: is one of these exactly what is stored, it is this window's own Save and no other's.
      var before = refusedRepeat.offer;
      press.offer.lost = [Object.assign({}, before, { lost: undefined })].concat(before.lost || []);
    }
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
    stored = new Map(press.fields.map(function (field, index) { return [field.el, legacyOpenedFields[index]]; }));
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
      // While the page scrolls, the second click may hit an unrelated control.
      function guard(event) {
        if (event.detail > 1) { event.preventDefault(); event.stopImmediatePropagation(); }
      }
      // The second mouse press can transfer focus before its click is dispatched.
      document.addEventListener('mousedown', guard, true);
      document.addEventListener('click', guard, true);
      setTimeout(function () {
        document.removeEventListener('mousedown', guard, true);
        document.removeEventListener('click', guard, true);
      }, 500);
      refuse([stopped], standing());
      (stopped.focus || stopped.target).focus({ preventScroll: true });
      return Promise.resolve({ saved: [], failed: [{ owner: owner, message: stopped.message }] });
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
      var refused = previous && previous.issues ? previous : press;
      if (report.failed.length && refused && refused.issues) refuse(refused.issues, refused.standing);
      else if (report.failed.length) {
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
