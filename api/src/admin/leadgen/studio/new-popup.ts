// WI-07 (R8-044): the action menus make the pop-up they open. "Open checkout sheet" and "Open scratch card" on a Button
// (dynamic/l4/button-inspector.ts), "Open reward sheet" and "Open checkout sheet" on a Scratch card
// (r6-p08/scratch-editor.ts). The pop-up is an ordinary section in Pop-up mode, made of the Add tab's own parts.
// Order: section, then the funnel's rule that names it, then the link. A stop halfway never leaves a button that opens
// nothing: without the rule the visitor page doesn't load the pop-up (dynamic/l4/screens-handler.ts lists only named ones).
export const newPopupScript = String.raw`
(function () {
  var admin = '/api/admin/leadgen/';
  // A sheet is a sheet on phones and a centre card on wider screens, whatever the theme's other pop-ups are.
  var kinds = {
    checkout: { name: 'Checkout sheet', shape: 'sheet_card' },
    scratch: { name: 'Scratch card' },
    reward: { name: 'Reward sheet', shape: 'sheet_card' }
  };
  // Made in this visit: by part and kind, so a second pick opens the same one, and by id, so it can be removed again.
  var made = {}, byId = {};
  // The pop-up being made now: { key, part, host, done, cancel }. cancel is there while a question waits for its answer.
  var running = null;
  // Taken back in this visit, by id: Undo can bring a link to one back into the draft.
  var gone = {};
  var line = null; // the menu line drawn last: { part, host }
  // Its rule had no answer and could not be read again: the next pick of the same entry goes on with it.
  var halfMade = {};
  // Its removal is under way, or had no answer: never linked again before the server said what is true.
  var leaving = {};

  function request(path, method, body, tag) {
    var headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (tag) headers['If-Match'] = tag;
    return fetch(admin + path, { method: method || 'GET', credentials: 'same-origin', headers: headers, body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    }).catch(function () { throw unsure(); }).then(function (response) {
      return response.json().catch(function () { if (response.ok) throw unsure(); return {}; }).then(function (reply) {
        if (response.ok) { if (reply.rules) reply.tag = response.headers.get('ETag'); return reply; }
        if (response.status >= 500) throw unsure();
        var issue = (reply.issues || [])[0];
        var refused = new Error((issue && issue.message) || reply.error || 'It could not be saved. Try again.');
        refused.status = response.status;
        refused.changed = reply.changed;
        throw refused;
      });
    });
  }
  // No answer is no refusal: the write may be stored. What is stored is read again before anything is taken back.
  function unsure() { var error = new Error('No answer from the server.'); error.unsure = true; return error; }
  function settings(quote) { return 'dyn/l7/settings?quote=' + encodeURIComponent(quote); }
  function funnelOf(quote) {
    if (quote) return Promise.resolve(quote);
    return (inspectorApi.funnelContext ? inspectorApi.funnelContext() : Promise.resolve(null)).then(function (row) {
      if (!row || row.quote_id == null) throw new Error('No funnel uses this section yet. Add it to a funnel first.');
      return String(row.quote_id);
    });
  }
  function inDraft(id) { return JSON.stringify(inspectorApi.studio.draftSection().content).indexOf(id) !== -1; }
  function say(host, text, refused) { host.setAttribute('role', refused ? 'alert' : 'status'); host.textContent = text; host.hidden = !text; host.lgLink = ''; }
  function here(partId, host) {
    var node = inspectorApi.studio.selected();
    return !!node && node.question_id === partId && host.isConnected !== false;
  }
  // An answer can come late: the line then belongs to another part, or its panel is gone.
  function tell(run, text, refused) { if (here(run.part, run.host)) say(run.host, text, refused); }
  function add(host, tag, text) { var el = document.createElement(tag); el.textContent = text; host.appendChild(el); return el; }

  // The same starting part the Add tab inserts (add-part.ts data-part-seed).
  function part(entry, props) {
    var tile = document.querySelector('[data-part-id="' + entry + '"][data-part-seed]');
    var seed = JSON.parse(tile.getAttribute('data-part-seed'));
    var node = makeInspectorNode(seed.type);
    node.props = Object.assign(node.props || {}, seed.defaultProps, props);
    return node;
  }
  // The sheet sells what this screen's plans sell. Its own look is the theme's.
  var sells = ['source', 'products', 'picked_first', 'picked_first_by_variant', 'popular_text', 'items', 'timed_list', 'price_shown'];
  function plansHere() {
    var found = null;
    walkTree(inspectorApi.studio.draftSection().content.components, 1, function (node) {
      var props = node.props || {};
      if (!found && node.type === 'Checkout' && props.source && props.mode !== 'one_tap') found = props;
    });
    var kept = found && {};
    sells.forEach(function (key) { if (found && found[key] !== undefined) kept[key] = found[key]; });
    return kept;
  }
  function cancelled() { var error = new Error(''); error.cancelled = true; return error; }
  function pickOffer(run) {
    var host = run.host, plans = plansHere();
    if (plans) return Promise.resolve(plans);
    return request('dyn/l8/checkout-sources').then(function (data) {
      if (!data.offers.length) throw new Error('Add a product offer first. The checkout sheet sells it.');
      if (data.offers.length === 1) return { source: { offer: data.offers[0].id } };
      // The question belongs to the part whose menu asked.
      if (!here(run.part, host)) throw cancelled();
      return new Promise(function (choose, stop) {
        run.cancel = function () { run.cancel = null; say(host, ''); stop(cancelled()); };
        say(host, '');
        host.hidden = false;
        var label = add(host, 'label', 'Which offer does it sell?');
        label.className = 'form-label';
        var select = add(label, 'select', '');
        select.className = 'form-select';
        select.setAttribute('data-new-popup-offer', '');
        [{ id: '', name: 'Choose an offer' }].concat(data.offers).forEach(function (offer) {
          add(select, 'option', offer.name).setAttribute('value', offer.id);
        });
        // This choice belongs to the new sheet, not to the part being edited.
        ['input', 'change'].forEach(function (type) {
          select.addEventListener(type, function (event) {
            event.stopPropagation();
            if (type === 'change' && select.value && run.cancel) { run.cancel = null; choose({ source: { offer: select.value } }); }
          });
        });
        var no = add(host, 'button', 'Cancel');
        no.setAttribute('type', 'button');
        no.className = 'btn btn-sm btn-outline';
        no.addEventListener('click', function () { if (run.cancel) run.cancel(); });
        select.focus();
      });
    });
  }
  function parts(kind, run) {
    if (kind === 'checkout') return pickOffer(run).then(function (offer) {
      return [part('part-checkout', Object.assign({ show: { plans: false, summary: true, payment: true, guarantee: false } }, offer))];
    });
    if (kind === 'scratch') return Promise.resolve([part('part-scratch')]);
    // Empty texts: the visitor sees only what the operator writes.
    return Promise.resolve([part('part-text', { role: 'heading', text: '' }), part('part-text', { role: 'body', text: '' }),
      part('part-button', { label: 'Continue', dyn: { button_action: { do: 'popup_close' } } })]);
  }
  function create(kind, quote, run) {
    return request(settings(quote)).then(function (before) {
      return parts(kind, run).then(function (components) {
        var names = before.popups.map(function (row) { return row.name; });
        var name = kinds[kind].name, n = 2;
        while (names.indexOf(name) !== -1) name = kinds[kind].name + ' ' + n++;
        tell(run, 'Making the ' + kinds[kind].name.toLowerCase() + '…');
        var section = inspectorApi.studio.draftSection();
        return request('sections', 'POST', { section_name: name, headline_text: name, activity: section.activity, vertical: section.vertical,
          status: 'active', display_mode: 'popup', content_json: { components: components } }).catch(function (error) {
          if (!error.unsure) throw error;
          return request(settings(quote)).then(function (now) {
            var known = before.popups.map(function (row) { return row.section_public_id; });
            var rows = now.popups.filter(function (row) { return row.name === name && known.indexOf(row.section_public_id) === -1; });
            // A colleague can make one of the same name in the same moment: ours holds the part made here, by its own id.
            return Promise.all(rows.map(function (row) { return request('sections/' + encodeURIComponent(row.section_public_id)); }));
          }).then(function (sections) {
            var found = sections.filter(function (item) {
              var first = ((item.content_json || {}).components || [])[0];
              return first && first.question_id === components[0].question_id;
            })[0];
            if (!found) throw new Error('No answer from the server. Nothing was made. Try again.');
            return found;
          });
        });
      });
    }).then(function (section) {
      return { id: section.public_id, name: section.section_name, kind: kind, quote: quote, shape: kinds[kind].shape };
    });
  }
  function hasRule(popup) {
    return request(settings(popup.quote)).then(function (now) {
      return { rules: now.rules, tag: now.tag,
        stored: now.rules.some(function (rule) { return rule.popup === popup.id; }),
        active: now.popups.some(function (row) { return row.section_public_id === popup.id; }) };
    });
  }
  // Read again: the rules are saved as one list, and a colleague may have changed it meanwhile. When that happens
  // between this read and the write, the server refuses (412) and it is read once more.
  function storeRule(kind, popup, tries) {
    return hasRule(popup).then(function (now) {
      if (now.stored) return;
      var rule = { id: 'menu-' + Date.now().toString(36), popup: popup.id, trigger: { kind: 'manual' }, where: [], once: false };
      if (kinds[kind].shape) rule.shape = kinds[kind].shape;
      return request(settings(popup.quote), 'PUT', { rules: now.rules.concat(rule) }, now.tag).catch(function (error) {
        if (error.status === 412 && tries) return storeRule(kind, popup, tries - 1);
        if (!error.unsure) throw error;
        return hasRule(popup).then(function (after) {
          if (!after.stored) throw new Error('No answer from the server. Nothing was made. Try again.');
        });
      });
    });
  }
  function giveRule(kind, popup) {
    return storeRule(kind, popup, 3).then(function () { return popup; }, function (error) {
      // Rule and pop-up go together or stay together, so a rule never names a pop-up that is gone. A rule that still
      // arrives after this is refused by the server.
      return remove(popup).then(function () {
        throw error.unsure ? new Error('No answer from the server. Nothing was made. Try again.') : error;
      }, function (failed) {
        if (failed.unsure) throw unsure();
        throw error;
      });
    });
  }
  function removal(popup) { return { quote: popup.quote, popup: popup.id, section: state.public_id, shape: popup.shape }; }
  function remove(popup) { return request('dyn/l7/new-popup/remove', 'POST', removal(popup)); }
  // Gives true when it is gone, false when the server keeps it (409). Any other answer says nothing about the pop-up.
  // sure: the person was asked. Otherwise the server keeps what somebody changed since it was made.
  function takeBack(popup, sure) {
    popup.changed = false;
    return request('dyn/l7/new-popup/remove', 'POST', Object.assign(removal(popup), { untouched: !sure })).then(function () { return true; }, function (error) {
      if (error.status === 404) return true;
      if (error.status === 409) { popup.kept = error.message; popup.changed = error.changed; return false; }
      throw error;
    }).then(function (away) {
      if (leaving[popup.key] === popup) delete leaving[popup.key];
      if (away) { delete byId[popup.id]; gone[popup.id] = popup; } else made[popup.key] = popup;
      return away;
    });
  }

  // host: the line under the menu. Resolves to { id, name }, or null when nothing was made (the line says why).
  inspectorApi.studio.newPopup = function (kind, partId, quote, host) {
    var key = partId + '/' + kind;
    if (running) {
      // A question that waits gives way to the next pick.
      if (running.cancel) {
        var before = running.done;
        running.cancel();
        return before.then(function () { return inspectorApi.studio.newPopup(kind, partId, quote, host); });
      }
      if (running.key !== key) say(host, 'Another pop-up is being made. Try again in a moment.', true);
      return Promise.resolve(null);
    }
    var run = running = { key: key, part: partId, host: host };
    say(host, 'Making the ' + kinds[kind].name.toLowerCase() + '…');
    run.done = Promise.resolve(made[key] ? again(kind, made[key]) : leaving[key] && stillThere(key)).then(function (back) {
      return back || make(kind, key, quote, run);
    }).then(function (popup) {
      made[key] = byId[popup.id] = popup;
      popup.key = key;
      popup.part = partId;
      tell(run, '');
      return popup;
    }).catch(function (error) {
      if (!error.cancelled) tell(run, error.unsure ? 'No answer from the server. Pick it again when you are back online.' : error.message, true);
      return null;
    }).then(function (popup) {
      running = null;
      // The panel was drawn again meanwhile, so the part has a new line.
      if (line && line.host !== host) inspectorApi.studio.newPopupLine(line.part, line.host);
      return popup;
    });
    return run.done;
  };
  // Picked before in this visit. Another window can have archived it since, or removed its rule.
  function again(kind, popup) {
    return hasRule(popup).then(function (now) {
      if (now.active) return now.stored ? popup : storeRule(kind, popup, 3).then(function () { return popup; });
      // Its rule can still stand in the list, and the server takes no list that names an archived pop-up.
      return takeBack(popup, true).then(function (away) {
        if (!away) throw new Error(popup.name + ' was archived. Activate it in Sections, then pick this again.');
        delete made[popup.key];
        return null;
      });
    });
  }
  // Asks once more to take it back. Gives null when it is gone, the pop-up when the server keeps it.
  function stillThere(key) {
    var popup = leaving[key];
    return popup.removal.catch(function () { return takeBack(popup); }).then(function (away) { return away ? null : popup; });
  }
  function make(kind, key, quote, run) {
    return (halfMade[key] ? Promise.resolve(halfMade[key]) : funnelOf(quote).then(function (id) { return create(kind, id, run); })).then(function (popup) {
      halfMade[key] = popup;
      return giveRule(kind, popup).then(function () { delete halfMade[key]; return popup; }, function (error) {
        if (!error.unsure) delete halfMade[key];
        throw error;
      });
    });
  }
  // After the pick: where to fill it in. The open section keeps its unsaved edits, so it opens beside it.
  inspectorApi.studio.newPopupMade = function (popup, host) {
    say(host, popup.kind === 'scratch' ? 'Scratch card made. Add content under the empty cover. ' :
      popup.name + ' made. ' + (popup.saved ? '' : 'Save this section to keep the link. '));
    host.lgLink = 'made';
    var link = add(host, 'a', 'Fill it in ›');
    // Whoever opens it may be writing in it: from here on it is taken back only when asked. The right button's menu and
    // dragging the link can open it too, unseen: in doubt it stays.
    ['click', 'auxclick', 'contextmenu', 'dragstart'].forEach(function (type) { link.addEventListener(type, function () { popup.opened = true; }); });
    link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(popup.id) + '/edit?quote_id=' + encodeURIComponent(popup.quote));
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener');
  };
  // The part points elsewhere now. Left alone, the unused pop-up would stop the funnel's Checks before publishing.
  inspectorApi.studio.newPopupLeft = function (id, host) {
    var popup = byId[id];
    if (!popup || inDraft(id)) return;
    say(host, popup.name + ' is still in this funnel. ');
    host.lgLink = 'left';
    var press = add(host, 'button', 'Remove it');
    press.setAttribute('type', 'button');
    press.className = 'btn btn-sm btn-outline';
    press.addEventListener('click', function () { takeAway(false); });
    function takeAway(sure) {
      // Asked at the press: since this line was drawn a part of the draft can point to it again. The server asks the same
      // of everything that is stored, and refuses.
      if (inDraft(id)) { say(host, popup.name + ' stays. This section opens it.'); return; }
      // The save under way may carry the link this draft no longer has.
      if (studioSaveButton && saveBusy()) { press.disabled = false; host.firstChild.textContent = popup.name + ' stays while this section is being saved. Press again after that. '; return; }
      press.disabled = true;
      // From here on it can be gone, also when no answer comes: the same entry makes a new one, or asks first.
      delete made[popup.key];
      leaving[popup.key] = popup;
      popup.removal = takeBack(popup, sure);
      function ours() { return press.parentNode === host; } // or the line says something else by now
      popup.removal.then(function (away) {
        if (!ours()) return;
        if (!away && popup.changed) return ask();
        if (away && inDraft(id)) sayGone(popup, host);
        else say(host, away ? popup.name + ' removed.' : popup.kept);
      }, function (error) {
        if (!ours()) return;
        // Pressing again is safe: what is gone already is answered as removed.
        press.disabled = false;
        host.setAttribute('role', 'alert');
        host.firstChild.textContent = (error.unsure ? 'No answer from the server.' : error.message) + ' Press again to remove ' + popup.name + '. ';
      });
    }
    // Somebody filled it in: what they wrote goes only after a yes.
    function ask() {
      return window.__studio.messages.confirmStep({
        title: 'Remove “' + popup.name + '”?',
        body: 'Somebody changed it since it was made. It goes to the archived sections, and no button can open it any more.',
        confirm: 'Remove', cancel: 'Keep it'
      }).then(function (yes) {
        if (yes) takeAway(true);
        else say(host, popup.name + ' stays.');
      });
    }
  };
  function sayGone(popup, host) {
    say(host, popup.name + ' was removed. This section opens it again: pick the action once more. ');
    host.lgLink = 'gone';
  }

  // A menu's line, each time its part is shown: at a pick, and after Undo and Redo. What it says about the pop-up made
  // from this part follows the draft.
  inspectorApi.studio.newPopupLine = function (partId, host) {
    line = { part: partId, host: host };
    setTimeout(function () {
      if (running || !here(partId, host)) return;
      function ofPart(list, linked) {
        return Object.keys(list).map(function (id) { return list[id]; }).filter(function (popup) {
          return popup.part === partId && inDraft(popup.id) === linked;
        })[0];
      }
      var away = ofPart(gone, true), left = ofPart(byId, false), linked = ofPart(byId, true);
      if (away) sayGone(away, host);
      else if (left) { if (!leaving[left.key]) inspectorApi.studio.newPopupLeft(left.id, host); }
      else if (linked) inspectorApi.studio.newPopupMade(linked, host);
      else if (host.lgLink) say(host, '');
    }, 0);
  };
  inspectorApi.studio.on('select', function () {
    if (running && running.cancel && !here(running.part, running.host)) running.cancel();
  });
  // The parts of a section that name the pop-up themselves.
  function openers(content, id) {
    var parts = [];
    walkTree((content && content.components) || [], 1, function (node) {
      if (JSON.stringify(node.props || {}).indexOf(id) !== -1) parts.push(node.question_id);
    });
    return parts;
  }
  // Undo can bring back the link to a pop-up that is gone, also of a part that isn't shown now. Only a link that isn't
  // stored yet stops the save: one that is stored stops no other edit. The server refuses a deleted one, not an archived one.
  inspectorApi.studio.on('before-save', function (save) {
    if (!Object.keys(gone).length && !Object.keys(leaving).length) return; // the draft is collected only when needed
    var stored = (savedSectionBody && savedSectionBody.content_json) || null, draft = inspectorApi.studio.draftSection().content;
    if (typeof stored === 'string') stored = JSON.parse(stored);
    [[gone, 'was removed'], [leaving, 'may be gone: the server has not answered yet']].forEach(function (list) {
      Object.keys(list[0]).forEach(function (key) {
        var popup = list[0][key];
        var had = openers(stored, popup.id);
        if (openers(draft, popup.id).some(function (part) { return had.indexOf(part) === -1; })) save.cancel('This section opens “' + popup.name + '”, which ' + list[1] + '. Pick that action once more, then save.');
      });
    });
  });
  inspectorApi.studio.on('saved', function (saved) {
    var stored = JSON.stringify((saved.body && saved.body.content_json) || '');
    Object.keys(byId).forEach(function (id) { byId[id].saved = stored.indexOf(id) !== -1; });
  });

  // Leaving the editor: what nothing stored opens goes with the edits that are not saved. The server decides, and keeps
  // what somebody filled in. A save under way can still store the link, so then nothing is asked.
  var sent = false;
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', function () {
      if (studioSaveButton && saveBusy()) return;
      [byId, halfMade].forEach(function (list) {
        Object.keys(list).forEach(function (key) {
          if (list[key].opened || list[key].saved) return;
          sent = true;
          fetch(admin + 'dyn/l7/new-popup/remove', { method: 'POST', credentials: 'same-origin', keepalive: true,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign(removal(list[key]), { untouched: true }))
          }).catch(function () {});
        });
      });
    });
    // The Back button can show this page as it was left: its draft names what was taken back.
    window.addEventListener('pageshow', function (event) { if (event.persisted && sent) window.location.reload(); });
  }
}());
`;
