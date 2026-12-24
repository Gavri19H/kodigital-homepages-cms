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
  var made = {}, byId = {}, busy = false;
  // Its rule had no answer and could not be read again: the next pick of the same entry goes on with it.
  var halfMade = {};
  // Its removal is under way, or had no answer: never linked again before the server said what is true.
  var leaving = {};

  function request(path, method, body) {
    return fetch(admin + path, { method: method || 'GET', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    }).catch(function () { throw unsure(); }).then(function (response) {
      return response.json().catch(function () { if (response.ok) throw unsure(); return {}; }).then(function (reply) {
        if (response.ok) return reply;
        if (response.status >= 500) throw unsure();
        var issue = (reply.issues || [])[0];
        throw new Error((issue && issue.message) || reply.error || 'It could not be saved. Try again.');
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
  function say(host, text) { host.textContent = text; host.hidden = !text; }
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
  function pickOffer(host) {
    var here = plansHere();
    if (here) return Promise.resolve(here);
    return request('dyn/l8/checkout-sources').then(function (data) {
      if (!data.offers.length) throw new Error('Add a product offer first. The checkout sheet sells it.');
      if (data.offers.length === 1) return { source: { offer: data.offers[0].id } };
      return new Promise(function (choose) {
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
            if (type === 'change' && select.value) choose({ source: { offer: select.value } });
          });
        });
        select.focus();
      });
    });
  }
  function parts(kind, host) {
    if (kind === 'checkout') return pickOffer(host).then(function (offer) {
      return [part('part-checkout', Object.assign({ show: { plans: false, summary: true, payment: true, guarantee: false } }, offer))];
    });
    if (kind === 'scratch') return Promise.resolve([part('part-scratch')]);
    // Empty texts: the visitor sees only what the operator writes.
    return Promise.resolve([part('part-text', { role: 'heading', text: '' }), part('part-text', { role: 'body', text: '' }),
      part('part-button', { label: 'Continue', dyn: { button_action: { do: 'popup_close' } } })]);
  }
  function create(kind, quote, host) {
    return request(settings(quote)).then(function (before) {
      return parts(kind, host).then(function (components) {
        var names = before.popups.map(function (row) { return row.name; });
        var name = kinds[kind].name, n = 2;
        while (names.indexOf(name) !== -1) name = kinds[kind].name + ' ' + n++;
        say(host, 'Making the ' + kinds[kind].name.toLowerCase() + '…');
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
      return { id: section.public_id, name: section.section_name, quote: quote };
    });
  }
  function hasRule(popup) {
    return request(settings(popup.quote)).then(function (now) {
      return { rules: now.rules, stored: now.rules.some(function (rule) { return rule.popup === popup.id; }) };
    });
  }
  function giveRule(kind, popup) {
    // Read again: the rules are saved as one list, and a colleague may have changed it meanwhile.
    return hasRule(popup).then(function (now) {
      if (now.stored) return;
      var rule = { id: 'menu-' + Date.now().toString(36), popup: popup.id, trigger: { kind: 'manual' }, where: [], once: false };
      if (kinds[kind].shape) rule.shape = kinds[kind].shape;
      return request(settings(popup.quote), 'PUT', { rules: now.rules.concat(rule) }).catch(function (error) {
        if (!error.unsure) throw error;
        return hasRule(popup).then(function (after) {
          if (!after.stored) throw new Error('No answer from the server. Nothing was made. Try again.');
        });
      });
    }).then(function () { return popup; }, function (error) {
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
  function remove(popup) { return request('dyn/l7/new-popup/remove', 'POST', { quote: popup.quote, popup: popup.id, section: state.public_id }); }

  // host: the line under the menu. Resolves to { id, name }, or null when nothing was made (the line says why).
  inspectorApi.studio.newPopup = function (kind, partId, quote, host) {
    if (busy) return Promise.resolve(null);
    var key = partId + '/' + kind;
    if (made[key]) return Promise.resolve(made[key]);
    busy = true;
    say(host, 'Making the ' + kinds[kind].name.toLowerCase() + '…');
    return Promise.resolve(leaving[key] && stillThere(key)).then(function (back) {
      return back ? Promise.resolve(back) : make(kind, key, quote, host);
    }).then(function (popup) {
      made[key] = byId[popup.id] = popup;
      popup.key = key;
      say(host, '');
      return popup;
    }).catch(function (error) {
      say(host, error.unsure ? 'No answer from the server. Pick it again when you are back online.' : error.message);
      return null;
    }).then(function (popup) { busy = false; return popup; });
  };
  // Asks once more to take it back. Gives null when it is gone, the pop-up when the server keeps it.
  function stillThere(key) {
    var popup = leaving[key];
    return popup.removal.catch(function () { return remove(popup); }).then(function () { delete leaving[key]; return null; }, function (error) {
      if (error.unsure) throw error;
      delete leaving[key];
      return popup;
    });
  }
  function make(kind, key, quote, host) {
    return (halfMade[key] ? Promise.resolve(halfMade[key]) : funnelOf(quote).then(function (id) { return create(kind, id, host); })).then(function (popup) {
      halfMade[key] = popup;
      return giveRule(kind, popup).then(function () { delete halfMade[key]; return popup; }, function (error) {
        if (!error.unsure) delete halfMade[key];
        throw error;
      });
    });
  }
  // After the pick: where to fill it in. The open section keeps its unsaved edits, so it opens beside it.
  inspectorApi.studio.newPopupMade = function (popup, host) {
    say(host, popup.name + ' made. Save this section to keep the link. ');
    var link = add(host, 'a', 'Fill it in ›');
    link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(popup.id) + '/edit?quote_id=' + encodeURIComponent(popup.quote));
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener');
  };
  // The part points elsewhere now. Left alone, the unused pop-up would stop the funnel's Checks before publishing.
  inspectorApi.studio.newPopupLeft = function (id, host) {
    var popup = byId[id];
    if (!popup || inDraft(id)) return;
    say(host, popup.name + ' is still in this funnel. ');
    var press = add(host, 'button', 'Remove it');
    press.setAttribute('type', 'button');
    press.className = 'btn btn-sm btn-outline';
    press.addEventListener('click', function () {
      // Asked at the press: since this line was drawn a part of the draft can point to it again. The server asks the same
      // of everything that is stored, and refuses.
      if (inDraft(id)) { say(host, popup.name + ' stays. This section opens it.'); return; }
      press.disabled = true;
      // From here on it can be gone, also when no answer comes: the same entry makes a new one, or asks first.
      delete made[popup.key];
      leaving[popup.key] = popup;
      popup.removal = remove(popup);
      popup.removal.then(function () {
        if (leaving[popup.key] === popup) delete leaving[popup.key];
        delete byId[id];
        say(host, inDraft(id) ? popup.name + ' was removed before this section opened it again. Pick the action once more.' : popup.name + ' removed.');
      }, function (error) {
        if (!error.unsure) {
          if (leaving[popup.key] === popup) { delete leaving[popup.key]; made[popup.key] = popup; }
          say(host, error.message);
          return;
        }
        // Pressing again is safe: what is gone already is answered as removed.
        if (press.parentNode !== host) return; // the same entry was picked meanwhile and has its own line
        press.disabled = false;
        host.firstChild.textContent = 'No answer from the server. Press again to remove ' + popup.name + '. ';
      });
    });
  };
}());
`;
