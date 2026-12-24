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

  function request(path, method, body) {
    return fetch(admin + path, { method: method || 'GET', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body && JSON.stringify(body)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (reply) {
        if (response.ok) return reply;
        var issue = (reply.issues || [])[0];
        throw new Error((issue && issue.message) || reply.error || 'It could not be saved. Try again.');
      });
    });
  }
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
          status: 'active', display_mode: 'popup', content_json: { components: components } });
      });
    }).then(function (section) {
      var popup = { id: section.public_id, name: section.section_name, quote: quote };
      // Read again: the rules are saved as one list, and a colleague may have changed it meanwhile.
      return request(settings(quote)).then(function (now) {
        var rule = { id: 'menu-' + Date.now().toString(36), popup: popup.id, trigger: { kind: 'manual' }, where: [], once: false };
        if (kinds[kind].shape) rule.shape = kinds[kind].shape;
        return request(settings(quote), 'PUT', { rules: now.rules.concat(rule) });
      }).then(function () { return popup; }, function (error) {
        function fail() { throw error; }
        return request('sections/' + encodeURIComponent(popup.id), 'PATCH', { status: 'archived' }).then(fail, fail);
      });
    });
  }

  // host: the line under the menu. Resolves to { id, name }, or null when nothing was made (the line says why).
  inspectorApi.studio.newPopup = function (kind, partId, quote, host) {
    if (busy) return Promise.resolve(null);
    var key = partId + '/' + kind;
    if (made[key]) return Promise.resolve(made[key]);
    busy = true;
    say(host, 'Making the ' + kinds[kind].name.toLowerCase() + '…');
    return funnelOf(quote).then(function (id) { return create(kind, id, host); }).then(function (popup) {
      made[key] = byId[popup.id] = popup;
      popup.key = key;
      say(host, '');
      return popup;
    }).catch(function (error) {
      say(host, error.message);
      return null;
    }).then(function (popup) { busy = false; return popup; });
  };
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
    var remove = add(host, 'button', 'Remove it');
    remove.setAttribute('type', 'button');
    remove.className = 'btn btn-sm btn-outline';
    remove.addEventListener('click', function () {
      // Asked at the press: since this line was drawn a part of the draft can point to it again. The server asks the same
      // of everything that is stored, and refuses.
      if (inDraft(id)) { say(host, popup.name + ' stays. This section opens it.'); return; }
      remove.disabled = true;
      request('dyn/l7/new-popup/remove', 'POST', { quote: popup.quote, popup: id }).then(function () {
        delete made[popup.key];
        delete byId[id];
        say(host, popup.name + ' removed.');
      }).catch(function (error) { say(host, error.message); });
    });
  };
}());
`;
