import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { DynInspectorGroup } from "../slots";
import { withPopupName } from "../../popup-name";
import { ATTACH_POPUP_NOTE, PICK_QUOTE_NOTE, POPUP_LOAD_ERROR } from "./popup-notes";

const studioGlobal = "__LG_STUDIO_DYN__";
const controls = `
  function field(root, name) {
    return root.querySelector('[data-l2="' + name + '"]');
  }`;

function tickHtml(): string {
  return `
    <label class="form-label"><input type="checkbox" data-l2="tick-on"> Show as a tick box</label>
    <p class="form-help">The text is the Yes label above. Start ticked by setting the default answer to Yes.</p>
    <div data-l2="tick-settings" hidden>
      <label class="form-label"><input type="checkbox" data-l2="tick-must"> Must be ticked to continue</label>
      <label class="form-label" data-l2="tick-message-field" hidden>Message when not ticked
        <input class="form-input" type="text" data-l2="tick-must-text" placeholder="Please tick the box to continue.">
      </label>
    </div>`;
}

const tickScript = `${controls}
  function showSettings(root) {
    field(root, 'tick-settings').hidden = !field(root, 'tick-on').checked;
    field(root, 'tick-message-field').hidden = !field(root, 'tick-must').checked;
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.tick_box;
    field(root, 'tick-on').checked = !!saved;
    field(root, 'tick-must').checked = !!saved && saved.must_tick === true;
    field(root, 'tick-must-text').value = saved && saved.must_tick_text || '';
    showSettings(root);
  }

  function collect(node, root) {
    var dyn = node.props && node.props.dyn;
    var wasEnabled = !!(dyn && dyn.tick_box);
    var enabled = field(root, 'tick-on').checked;
    showSettings(root);
    if (enabled) {
      node.props = node.props || {};
      dyn = node.props.dyn = dyn || {};
      var tick = dyn.tick_box = dyn.tick_box || {};
      tick.must_tick = field(root, 'tick-must').checked;
      var message = field(root, 'tick-must-text').value;
      if (message) { tick.must_tick_text = message; }
      else if (tick.must_tick_text) { delete tick.must_tick_text; }
    } else if (dyn) {
      delete dyn.tick_box;
      delete dyn.linked_words;
    }

    // Studio collects only the edited group. Keep the sibling's visibility and
    // links in the same edit, including rows restored by turning the box back on.
    if (wasEnabled !== enabled) {
      var linked = root.parentNode && root.parentNode.querySelector('[data-dyn-group="${L2_KEYS.linkedWords}"]');
      if (linked && !linked.hidden) { window.${studioGlobal}._groups.${L2_KEYS.linkedWords}.collect(node, linked); }
    }
  }

  window.${studioGlobal}.group(${JSON.stringify(L2_KEYS.tickBox)}, { populate: populate, collect: collect });`;

function linkedHtml(): string {
  return `
    <p class="form-help" data-l2="link-tick-note" hidden>Turn on the tick box to add linked words.</p>
    <div data-l2="link-editor">
      <div data-l2="link-rows"></div>
      <button class="btn btn-secondary btn-sm" type="button" data-l2="link-add">Add linked words</button>
      <p class="form-help" data-l2="link-popup-note" role="status" hidden>${PICK_QUOTE_NOTE}</p>
    </div>
    <template data-l2="link-template">
      <div class="form-group" data-l2="link-row">
        <label class="form-label">Words <input class="form-input" type="text" data-l2="link-words"></label>
        <p class="form-help" data-l2="link-words-warning" role="status" hidden>These words are not in the text.</p>
        <label class="form-label">Destination
          <select class="form-select" data-l2="link-kind">
            <option value="url">Opens a web address</option>
            <option value="popup">Opens a pop-up</option>
          </select>
        </label>
        <label class="form-label" data-l2="link-url-field">Web address
          <input class="form-input" type="text" inputmode="url" data-l2="link-url">
        </label>
        <p class="form-help" data-l2="link-url-warning" role="status" hidden>Enter an address starting with https:// or a site path starting with /.</p>
        <label class="form-label" data-l2="link-popup-field" hidden>Pop-up
          <select class="form-select" data-l2="link-popup"></select>
        </label>
        <button class="btn btn-secondary btn-sm" type="button" data-l2="link-remove">Remove linked words</button>
      </div>
    </template>`;
}

const linkedScript = String.raw`${controls}
  // Match l2/shared/linked-words.ts, including site paths and the check on the parsed address.
  function isSafeLinkUrl(url) {
    if (typeof url !== 'string' || url.trim() !== url || /[\u0000-\u001f\u007f\\]/.test(url)) { return false; }
    if (url.startsWith('/')) { return !url.startsWith('//'); }
    if (!/^https:\/\/[^/?#]/i.test(url)) { return false; }
    try { return new URL(url).protocol === 'https:'; } catch (error) { return false; }
  }

  function quoteIdFor(root) {
    var id = root.getAttribute('data-quote-id');
    if (id !== null) { return id; }
    var owner = root.closest('[data-lg-quote-id]');
    if (owner) { return owner.getAttribute('data-lg-quote-id'); }
    var frame = document.querySelector('[data-frame-pick-quote]');
    if (frame && frame.value) { return frame.value; }
    return (window.location && new URLSearchParams(window.location.search).get('quote_id')) || '';
  }

  function popupOptions(select, screens, selected) {
    function add(value, label) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return select.appendChild(option);
    }
    select.textContent = '';
    add('', 'Choose a pop-up');
    screens.forEach(function (screen) {
      add(screen.id, screen.name || screen.headline || 'Pop-up');
    });
    select.value = selected;
    if (selected && select.value !== selected) {
      add(selected, 'Saved pop-up').disabled = true;
      select.value = selected;
    }
  }

  function refreshPopups(root) {
    var note = field(root, 'link-popup-note');
    var quote = quoteIdFor(root);
    if (root.l2PopupList && root.l2PopupList.quote === quote) { return; }
    var list = root.l2PopupList = { quote: quote, screens: [] };
    function fill() {
      root.querySelectorAll('[data-l2="link-popup"]').forEach(function (select) {
        popupOptions(select, list.screens, select.value);
      });
    }
    fill();
    note.textContent = quote ? ${JSON.stringify(POPUP_LOAD_ERROR)} : ${JSON.stringify(PICK_QUOTE_NOTE)};
    note.hidden = !!quote;
    if (!quote) { return; }
    fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote)).then(function (response) {
      if (!response.ok) { throw new Error('Could not list pop-ups.'); }
      return response.json();
    }).then(function (data) {
      // A different component or preview quote may now own these controls.
      if (root.l2PopupList !== list) { return; }
      list.screens = data.screens.filter(function (screen) { return screen.popup === true; });
      fill();
      if (!list.screens.length) {
        note.textContent = ${JSON.stringify(ATTACH_POPUP_NOTE)};
        note.hidden = false;
      }
    }).catch(function () {
      if (root.l2PopupList === list) { note.hidden = false; }
    });
  }

  function addRow(root, link) {
    var row = field(root, 'link-template').content.querySelector('[data-l2="link-row"]').cloneNode(true);
    field(row, 'link-words').value = link.words || '';
    field(row, 'link-kind').value = link.popup ? 'popup' : 'url';
    field(row, 'link-url').value = link.url || '';
    popupOptions(field(row, 'link-popup'), root.l2PopupList ? root.l2PopupList.screens : [], link.popup || '');
    var rows = field(root, 'link-rows');
    rows.appendChild(row);
    field(root, 'link-add').disabled = rows.children.length >= 10;
    field(row, 'link-remove').addEventListener('click', function () {
      rows.removeChild(row);
      field(root, 'link-add').disabled = rows.children.length >= 10;
      root.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return row;
  }

  function readLinks(node, root) {
    var props = node.props || {};
    var yesNo = node.type === 'TwoButtonYesNo';
    var enabled = !yesNo || !!(props.dyn && props.dyn.tick_box);
    field(root, 'link-editor').hidden = !enabled;
    field(root, 'link-tick-note').hidden = enabled;
    var links = [];
    var needsPopups = false;
    var text = yesNo ? props.yesLabel : props.text;
    if (typeof text !== 'string') { text = yesNo ? 'Yes' : ''; }
    var rows = enabled ? root.querySelectorAll('[data-l2="link-row"]') : [];
    rows.forEach(function (row) {
      var words = field(row, 'link-words').value;
      var popup = field(row, 'link-kind').value === 'popup';
      if (popup) { needsPopups = true; }
      var destination = field(row, popup ? 'link-popup' : 'link-url').value;
      field(row, 'link-url-field').hidden = popup;
      field(row, 'link-popup-field').hidden = !popup;
      field(row, 'link-words-warning').hidden = !words.trim() || text.indexOf(words) !== -1;
      field(row, 'link-url-warning').hidden = popup || !destination || isSafeLinkUrl(destination);
      // Complete rows get the worker's save checks, including a phrase missing from the text.
      if (words.trim() && destination.trim()) {
        links.push(popup ? { words: words, popup: destination } : { words: words, url: destination });
      }
    });
    if (!needsPopups) {
      root.l2PopupList = null;
      field(root, 'link-popup-note').hidden = true;
    } else if (!root.l2PopupList) {
      refreshPopups(root);
    }
    return links;
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.linked_words;
    root.l2PopupList = null;
    field(root, 'link-rows').textContent = '';
    var add = field(root, 'link-add');
    add.disabled = false;
    if (saved && Array.isArray(saved.links)) { saved.links.forEach(function (link) { addRow(root, link); }); }
    readLinks(node, root);
    if (!root.l2LinkButtonsBound) {
      root.l2LinkButtonsBound = true;
      add.addEventListener('click', function () {
        field(addRow(root, {}), 'link-words').focus();
      });
      var frame = document.querySelector('[data-frame-pick-quote]');
      if (frame) {
        frame.addEventListener('change', function () {
          if (!root.hidden && root.l2PopupList) { refreshPopups(root); }
        });
      }
    }
  }

  function collect(node, root) {
    var links = readLinks(node, root);
    if (links.length) {
      var saved = node.props && node.props.dyn && node.props.dyn.linked_words;
      // Keep untouched quotes byte-identical even when a destination was stored before its words.
      if (saved && Array.isArray(saved.links) && saved.links.length === links.length && links.every(function (link, i) {
        var old = saved.links[i];
        return old.words === link.words && old.url === link.url && old.popup === link.popup;
      })) { return; }
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.linked_words = { links: links };
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.linked_words;
    }
  }

  window.${studioGlobal}.group(${JSON.stringify(L2_KEYS.linkedWords)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [
  { lane: "l2", key: L2_KEYS.tickBox, target: { kind: "component", forTypes: ["TwoButtonYesNo"] },
    tab: "content", title: "Tick box", html: tickHtml, script: tickScript },
  { lane: "l2", key: L2_KEYS.linkedWords, target: { kind: "component", forTypes: ["TwoButtonYesNo", "TextBlock"] },
    tab: "content", title: "Linked words", html: linkedHtml, script: linkedScript,
    v2Script: withPopupName(linkedScript, "      add(selected, 'Saved pop-up').disabled = true;",
      `      var kept = add(selected, 'Saved pop-up');
      kept.disabled = true;
      lgPopupName(selected, function (name) { kept.textContent = name; });`) },
];
