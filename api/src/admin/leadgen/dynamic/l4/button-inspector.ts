import { escapeHtml } from "../../../templates/layout";
import { LEADGEN_ICONS } from "../../../../public/leadgen/components/icons.generated";
import { L4_EXTRA_ICONS } from "../../../../public/leadgen/dynamic/l4/icons";
import { BUTTON_DOS, L4_KEYS, THEN_DOS, type ButtonDo } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { savedDestinationScript, ATTACH_POPUP_NOTE, PICK_QUOTE_NOTE, POPUP_LOAD_ERROR } from "../l2/popup-notes";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../var-picker";

const actionLabels: Record<ButtonDo, string> = {
  continue: "Continue (today)",
  go_to: "Go to a screen",
  skip: "Skip this question",
  link: "Open a link",
  copy: "Copy a value",
  popup_open: "Open a pop-up",
  popup_close: "Close the pop-up",
  price_list: "Apply a price list",
  scroll: "Scroll to a part on this screen",
};

function option(value: string, label: string): string {
  return `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
}

function select(key: string, label: string, options: string): string {
  return `<label class="form-label" for="l4-${key}">${label}</label>
    <select id="l4-${key}" class="form-input" data-l4="${key}">${options}</select>`;
}

function input(key: string, label: string, attrs: string): string {
  return `<label class="form-label" for="l4-${key}">${label}</label>
    <input id="l4-${key}" class="form-input" type="text" data-l4="${key}" ${attrs}>`;
}

function html(): string {
  const actions = BUTTON_DOS.map(action => option(action, actionLabels[action])).join("");
  const names = [...Object.keys(LEADGEN_ICONS).filter(name => name !== "none"), ...Object.keys(L4_EXTRA_ICONS)];
  const icons = names.map(name => {
    const label = name === "google-play" ? "Google Play" : name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, " ");
    return option(name, label);
  }).join("");
  const linkAttrs = 'inputmode="url" aria-describedby="l4-link-error"';
  return `<div class="lg-inspector-field">
    ${select("action", "Action", actions)}
    <p class="form-help" role="status" data-l4-extra-continue hidden></p>
    <div data-l4-fields="go_to" hidden>${select("screen", "Screen", option("", "Choose a screen"))}</div>
    <div data-l4-fields="link" hidden>
      ${input("link-ios", "Link on iPhone", linkAttrs)}
      ${input("link-android", "Link on Android", linkAttrs)}
      ${input("link-other", "Link elsewhere", linkAttrs + " required")}
      <p id="l4-link-error" class="form-help" role="status" hidden></p>
      <label class="lg-check"><input type="checkbox" data-l4="link-new-tab"> Open in a new tab</label>
    </div>
    <div data-l4-fields="copy" hidden>
      ${select("copy-secret", "Hidden answer to copy", option("", "None"))}
      <p class="form-help" data-l4-secret-hint hidden>No hidden answers yet. Turn on "Hide what the visitor types" on a text question to copy its answer here.</p>
      <p class="form-help">Shown as dots with an eye button. Kept in page memory only, never saved.</p>
      <div data-l4-copy-value>
      ${input("copy-text", "Value to copy", 'maxlength="500"')}
      ${renderVarPickerButton("l4-copy-text")}
      </div>
      ${input("copied-label", "Label after copying", 'maxlength="40" placeholder="Copied"')}
      <label class="lg-check"><input type="checkbox" data-l4="copy-hide-empty" checked> Hide the button when there is nothing to copy</label>
    </div>
    <div data-l4-fields="popup_open" hidden>${select("popup", "Pop-up", option("", "Choose a pop-up"))}</div>
    <div data-l4-fields="price_list" hidden>
      ${select("price-list", "Price list", option("", "Choose a price list"))}
      <label class="lg-check"><input type="checkbox" data-l4="price-close" checked> Also close the pop-up</label>
      ${select("then-popup", "Then open a pop-up", option("", "None"))}
    </div>
    <div data-l4-fields="scroll" hidden>${select("part", "Part", option("", "Choose a part"))}
      <p class="form-help">The page scrolls until this part is at the top of the screen.</p></div>
    <div data-l4-then hidden>${select("then-screen", "Then go to", option("", "None"))}
      <p class="form-help">After this action, go to the picked screen.</p></div>
    <p class="form-help" role="status" data-l4-list-note hidden></p>
    ${select("icon", "Icon", option("", "No icon") + icons)}
    <div role="group" aria-label="Icon position" data-l4-icon-position hidden>
      <label class="lg-check"><input type="radio" name="l4-icon-place" data-l4="icon-place" value="left" checked> Before the label</label>
      <label class="lg-check"><input type="radio" name="l4-icon-place" data-l4="icon-place" value="right"> After the label</label>
    </div>
  </div>`;
}

// The catalogue's "On tap" wording and order (catalogue entry part-button, Action tab).
const tapOrder: readonly ButtonDo[] = ["continue", "skip", "go_to", "link", "copy", "popup_open", "popup_close", "price_list", "scroll"];
export const tapLabels: Record<ButtonDo, string> = {
  continue: "Go to the next screen",
  skip: "Skip a screen",
  go_to: "Go to a chosen screen",
  link: "Open a link",
  copy: "Copy a value",
  popup_open: "Open a pop-up",
  popup_close: "Close the pop-up",
  price_list: "Apply a price list",
  scroll: "Scroll to a part",
};
// The catalogue's Icon chips and the stored icon each one names.
const iconChips: Record<string, string> = {
  None: "", "Arrow →": "arrow-right", Lock: "lock", Check: "check", "App Store": "apple", "Google Play": "google-play",
};
const moreIcons = "More icons…";
// WI-07: these entries make the pop-up they open (studio/new-popup.ts), then become "Open a pop-up" with it picked.
const newPopups: Record<string, string> = { checkout: "Open checkout sheet", scratch: "Open scratch card" };

// X5: only the full editor has catalogue disclosures. Keep the classic script byte-identical.
const scriptFor = (v2: boolean) => String.raw`(function () {
  var key = '${L4_KEYS.action}';
  var secretKey = '${L4_KEYS.secret}';
  var devices = ['ios', 'android', 'other'];
  var thenDos = ${JSON.stringify(THEN_DOS)};
  var noPrices = 'No price lists found \u2014 add an extra price list to the product offer first.';
  var tapOrder = ${JSON.stringify(tapOrder)};
  var tapLabels = ${JSON.stringify(tapLabels)};
  var iconChips = ${JSON.stringify(iconChips)};
  var moreIcons = ${JSON.stringify(moreIcons)};
${v2 ? `  var newPopups = ${JSON.stringify(newPopups)};
` : ""}
  function message(note, text${v2 ? ", refused" : ""}) {
${v2 ? "    note.setAttribute('role', refused ? 'alert' : 'status');\n" : ""}    note.textContent = text;
    note.hidden = !text;
  }

  function appendOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return select.appendChild(option);
  }

${v2 ? savedDestinationScript + "\n" : ""}  function fillChoices(pick, choices, selected, missingInPreview) {
    var select = pick.select;${v2 ? "\n    select.setAttribute('data-entry-list', '');" : ""}
    select.textContent = '';
    appendOption(select, '', pick.none || (pick.optional ? 'None' : 'Choose a ' + pick.noun));
    ${v2 ? `var groups = new Map();
    choices.forEach(function (choice) {
      if (choice.group && !groups.has(choice.group)) {
        var group = document.createElement('optgroup');
        group.label = choice.group;
        select.appendChild(group);
        groups.set(choice.group, group);
      }
      appendOption(groups.get(choice.group) || select, choice.value, choice.label);
    });` : "choices.forEach(function (choice) { appendOption(select, choice.value, choice.label); });"}
    if (selected && !choices.some(function (choice) { return choice.value === selected; })) {
      var saved = appendOption(select, selected, 'Saved ' + pick.noun + (missingInPreview ? ' (unavailable in this preview)' : ''));
      if (pick.prop === 'screen' || pick.prop === 'popup' || pick.prop === 'part') saved.disabled = true;
    }
    select.value = selected;
    select.disabled = !selected && !choices.length;
    if (pick.onfill) pick.onfill();${v2 ? "\n    return saved;" : ""}
  }

  function priceChoices(offers) {
    var seen = Object.create(null);
    var choices = [];
    offers.forEach(function (offer) {
      offer.price_lists.forEach(function (list) {
        if (seen[list.key]) return;
        seen[list.key] = true;
        choices.push({ value: list.key, label: list.name });
      });
    });
    return choices;
  }

  function validLink(value) {
    if (/[\\\u0000-\u001f\u007f]/.test(value)) return false;
    if (value.charAt(0) === '/') return value.charAt(1) !== '/';
    if (!/^https:\/\/[^/]/i.test(value)) return false;
    try { return !!new URL(value).hostname; } catch (error) { return false; }
  }

  function bind(root) {
    // Resolved once: the new editor moves some of these fields into their own rows.
    var fields = {};
    Array.prototype.forEach.call(root.querySelectorAll('[data-l4]'), function (el) {
      var name = el.getAttribute('data-l4');
      if (!fields[name]) fields[name] = el;
    });
    function field(name) { return fields[name] || null; }
    var linkError = root.querySelector('#l4-link-error');
    var action = field('action');
    var icon = field('icon');
    var before = root.querySelector('[data-l4="icon-place"][value="left"]');
    var after = root.querySelector('[data-l4="icon-place"][value="right"]');
    var copyText = field('copy-text');
    var variable = root.querySelector('[data-dyn-var-target="l4-copy-text"]');
    var frameQuote = document.querySelector('[data-frame-pick-quote]');
    var note = root.querySelector('[data-l4-list-note]');
    var picks = {
      go_to: { select: field('screen'), noun: 'screen', prop: 'screen',
        empty: 'No screens found in this quote.', error: 'Could not load the screens for this quote.' },
      popup_open: { select: field('popup'), noun: 'pop-up', prop: 'popup',
        empty: ${JSON.stringify(ATTACH_POPUP_NOTE)}, error: ${JSON.stringify(POPUP_LOAD_ERROR)} },
      price_list: { select: field('price-list'), noun: 'price list', prop: 'list', empty: noPrices, error: noPrices },
      copy: { select: field('copy-secret'), noun: 'hidden answer', prop: secretKey, empty: '',
        error: 'Could not load the hidden answers for this quote.', optional: true }
    };
    var thenPick = { select: field('then-screen'), noun: 'screen', prop: 'then_screen', optional: true };
    var thenPopup = { select: field('then-popup'), noun: 'pop-up', prop: 'then_popup', optional: true };
    var partPick = { select: field('part'), noun: 'part', prop: 'part' };
    var editing = null;
    var newTab = field('link-new-tab');
    var invalidLinkDrafts = new Map();
    var thenRevision = 0;
    var copyValue = root.querySelector('[data-l4-copy-value]');
    var secretHint = root.querySelector('[data-l4-secret-hint]');
    function showCopyValue() {
      copyValue.hidden = !!picks.copy.select.value;
      syncRows();
    }
    var revision = 0;
    var rows = null;

    function showContinueNotice(node) {
      var dyn = node.props && node.props.dyn;
      var first;
      if (action.value === 'continue' && !icon.value && Object.keys(dyn || {}).every(function (name) { return name === key; })) {
        walkTree(state.content.components, 1, function (part) {
          if (!first && part.type === 'ContinueButton') first = part;
        });
      }
      message(root.querySelector('[data-l4-extra-continue]'), first && first !== node${v2 ? " && !(node.question_id && first.question_id === node.question_id)" : ""}
        ? 'This additional button is hidden while it uses plain Continue. Choose a different action to show it on the canvas and to visitors.' : '');
    }

    function syncQuote() {
      var owner = root.closest('[data-lg-quote-id]');
      var editing = (owner && owner.getAttribute('data-lg-quote-id')) || new URLSearchParams(window.location.search).get('quote_id');
      var id = editing || (frameQuote && frameQuote.value) || '';
      variable.setAttribute('data-quote-id', id);
      return { id: id, editing: !!editing };
    }

    // Hidden answers come from the saved quote plus this section as it is
    // edited now, so a question just switched to hidden typing is listed
    // before saving. A question here that no longer hides drops its saved entry.
    function secretChoices(saved) {
      var drafts = {};
      var order = [];
      var plain = {};
      var components = typeof state === 'object' && state && state.content && state.content.components;
      var nameField = document.getElementById('lg-section-name');
      walkTree(components || [], 1, function (part) {
        var name = typeof part.question_key === 'string' && part.question_key ? part.question_key : part.internal_field;
        if (typeof name !== 'string' || !/^[A-Za-z0-9_-]+$/.test(name)) return;
        var ref = 'answer:' + name;
        var dyn = part.props && part.props.dyn;
        if (!dyn || typeof dyn !== 'object' || !('hidden_typing' in dyn || dyn.secret === true)) {
          plain[ref] = true;
          return;
        }
        var label = typeof part.props.label === 'string' ? part.props.label.trim() : '';
        if (!drafts[ref]) order.push(ref);
        drafts[ref] = { value: ref, label: label || (nameField && nameField.value.trim()) || name };
      });
      var choices = [];
      var seen = {};
      function add(choice) {
        if (seen[choice.value]) return;
        seen[choice.value] = true;
        choices.push(choice);
      }
      saved.forEach(function (secret) {
        if (!plain[secret.ref] || drafts[secret.ref]) add(drafts[secret.ref] || { value: secret.ref, label: secret.label });
      });
      order.forEach(function (ref) { add(drafts[ref]); });
      return choices;
    }

${v2 ? `    function destinations(data, quote) {
      if (typeof state !== 'object' || !state || !state.public_id || !Array.isArray(data.screens)) return data;
      var usage = typeof usageRows !== 'undefined' && usageRows.length ? Promise.resolve(usageRows) :
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(state.public_id) + '/usage')
          .then(function (r) { return r.json(); }).then(function (body) { return body.usage.variants; });
      return usage.then(function (rows) {
        var quotes = new Map();
        rows.forEach(function (row) { quotes.set(row.quote_public_id, row.quote_name); });
        if (!quotes.has(quote.id)) quotes.set(quote.id, '');
        return Promise.all(Array.from(quotes, function (entry) {
          var source = entry[0] === quote.id ? Promise.resolve(data) :
            fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(entry[0])).then(function (r) { return r.json(); });
          return source.then(function (body) {
            return body.screens.map(function (screen) { return Object.assign({ group: entry[1] }, screen); });
          }).catch(function () { return []; });
        })).then(function (lists) { return Object.assign({}, data, { screens: lists.flat() }); });
      }).catch(function () { return data; });
    }
` : ""}    function screenChoices(data, popup) {
      return data.screens.filter(function (screen) {
        return screen.popup === popup;
      }).map(function (screen) {
        return { value: screen.id, label: ${v2 ? "(" : ""}screen.name || screen.headline || 'Untitled ' + (popup ? 'pop-up' : 'screen')${v2 ? ") + (typeof state === 'object' && state && screen.id === state.public_id ? ' (this screen)' : ''), group: screen.group" : ""} };
      });
    }

    // "Then go to": a second step for an action that keeps the visitor on the page.
    // A link must open in a new tab. Copy shares its screens request.
    // A price list can instead be followed by "Then open a pop-up" (one or the other).
    function thenAllowed() {
      return thenDos.indexOf(action.value) !== -1 && (action.value !== 'link' || newTab.checked) &&
        !(action.value === 'price_list' && thenPopup.select.value);
    }
    function fillThen(data) {
${v2 ? `      [thenPick, thenPopup].forEach(function (pick) {
        var kept = fillChoices(pick, screenChoices(data, pick === thenPopup), pick.select.value);
        if (kept) readSavedDestination(kept, pick.noun);
      });` : `      fillChoices(thenPick, screenChoices(data, false), thenPick.select.value);
      fillChoices(thenPopup, screenChoices(data, true), thenPopup.select.value);`}
    }
    function showThen(quote, shared) {
      var block = root.querySelector('[data-l4-then]');
      block.hidden = !thenAllowed();
      syncRows();
      var request = ++thenRevision;
      if ((block.hidden && action.value !== 'price_list') || shared || !quote.id) return;
      fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote.id)).then(function (response) {
        if (!response.ok) throw new Error('Could not load choices.');
        return response.json();
      })${v2 ? ".then(function (data) { return destinations(data, quote); })" : ""}.then(function (data) {
        if (request === thenRevision) fillThen(data);
      }).catch(function () { /* The saved screen stays selected. */ });
    }

    // "Scroll to a part": the other parts of the section being edited, by name.
    function partLabel(node) {
      var props = node.props || {};
      var name = typeof typeLabel === 'function' ? typeLabel(node.type) : node.type;
      var copy = [props.text, props.label, props.heading, props.headline, props.title, props.html];
      for (var i = 0; i < copy.length; i++) {
        if (typeof copy[i] !== 'string') continue;
        var text = copy[i].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (text) return name + ' - ' + text.slice(0, 24);
      }
      return name;
    }
    function partChoices() {
      var choices = [];
      var components = typeof state === 'object' && state && state.content && state.content.components;
      walkTree(components || [], 1, function (part) {
        if (part === editing || typeof part.question_id !== 'string' || !part.question_id ||
            (editing && part.question_id === editing.question_id)) return;
        choices.push({ value: part.question_id, label: partLabel(part) });
      });
      return choices;
    }

    function showAction() {
      var kind = action.value;
      Array.prototype.forEach.call(root.querySelectorAll('[data-l4-fields]'), function (block) {
        block.hidden = block.getAttribute('data-l4-fields') !== kind;
      });
      syncRows();
      if (kind === 'link') readLinks();
      var quote = syncQuote();
      var pick = picks[kind];
      var request = ++revision;
      message(note, '');
      showThen(quote, kind === 'copy');
      secretHint.hidden = true;
      if (kind === 'scroll') {
        var parts = partChoices();
        fillChoices(partPick, parts, partPick.select.value);
        message(note, parts.length ? '' : 'Add the part to scroll to on this screen first.');
        return;
      }
      if (!pick) return;
      fillChoices(pick, kind === 'copy' ? secretChoices([]) : [], pick.select.value);
      var prices = kind === 'price_list';
      if (!prices && !quote.id) {
        if (kind !== 'copy') message(note, kind === 'popup_open' ? ${JSON.stringify(PICK_QUOTE_NOTE)} : 'Pick the quote in the preview bar to list its screens.');
        else secretHint.hidden = !!secretChoices([]).length;
        return;
      }
      if (!pick.optional) message(note, 'Loading ' + pick.noun + 's\u2026');
      var url = prices ? '/api/admin/leadgen/dyn/l8/checkout-sources'
        : '/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote.id);
      fetch(url).then(function (response) {
        if (!response.ok) throw new Error('Could not load choices.');
        return response.json();
      })${v2 ? ".then(function (data) { return prices ? data : destinations(data, quote); })" : ""}.then(function (data) {
        if (request !== revision) return;
        if (kind === 'copy' && thenAllowed()) fillThen(data);
        var choices = prices ? priceChoices(data.offers) : kind === 'copy' ? secretChoices(data.secrets || [])
          : screenChoices(data, kind === 'popup_open');
        var selected = pick.select.value;
${v2 ? `        var kept = fillChoices(pick, choices, selected, kind === 'go_to' && !quote.editing);
        if (kept && (kind === 'go_to' || kind === 'popup_open')) {
          readSavedDestination(kept, pick.noun).then(function (deleted) {
            if (request !== revision || pick.select.value !== selected) return;
            if (deleted === null) {
              message(note, 'Could not check the saved ' + pick.noun + '.', true);
            } else if (deleted) {
              message(note, 'The saved ' + pick.noun + ' no longer exists. Choose another one.', true);
            } else if (kind === 'popup_open') {
              message(note, choices.length ? '' : pick.empty);
            } else if (quote.editing) {
              fillChoices(pick, choices, '');
              message(note, 'Choose another screen in this quote for this button.', true);
            } else {
              message(note, 'The saved screen is unavailable in this preview. Choose a different screen to change the destination.', true);
            }
          });
        } else {` : `        var missing = kind === 'go_to' && selected && !choices.some(function (choice) { return choice.value === selected; });
        if (missing) {
          fillChoices(pick, choices, quote.editing ? '' : selected, !quote.editing);
          message(note, quote.editing ? 'Choose another screen in this quote for this button.'
            : 'The saved screen is unavailable in this preview. Choose a different screen to change the destination.');
        } else {
          fillChoices(pick, choices, selected);`}
          message(note, choices.length ? '' : pick.empty);
          if (kind === 'copy') secretHint.hidden = !!choices.length;
        }
      }).catch(function () {
        if (request === revision) message(note, pick.error${v2 ? ", true" : ""});
      });
    }

    function showPosition() {
      root.querySelector('[data-l4-icon-position]').hidden = !icon.value;
      syncRows();
    }

    function readLinks() {
      var links = {};
      var invalid = false;
      devices.forEach(function (device) {
        var input = field('link-' + device);
        var value = input.value;
        var valid = value ? validLink(value) : device !== 'other';
        input.setAttribute('aria-invalid', String(!valid));
        if (!valid) invalid = true;
        if (value || device === 'other') links[device] = value;
      });
      var error = '';
      if (invalid) error = !links.other ? 'Enter a link for other devices.' : 'Enter an HTTPS address or a site path starting with a single slash.';
      message(linkError, error${v2 ? ", true" : ""});
      return { links: links, valid: !invalid };
    }

    function sameLinkAction(saved, value) {
      if (!saved || saved.do !== 'link' || !saved.links) return false;
      var savedIcon = saved.icon || {};
      var icon = value.icon || {};
      return devices.every(function (device) { return saved.links[device] === value.links[device]; }) &&
        !!saved.new_tab === value.new_tab && saved.then_screen === value.then_screen &&
        savedIcon.name === icon.name && savedIcon.place === icon.place;
    }

    // A nonempty malformed URL still goes through server validation. If the
    // operator clears it, the incomplete edit must fall back to the last good action.
    function undoInvalidLink(node) {
      var id = node.question_id || node;
      var previous = invalidLinkDrafts.get(id);
      if (!previous) return;
      invalidLinkDrafts.delete(id);
      var dyn = node.props && node.props.dyn;
      if (!sameLinkAction(dyn && dyn[key], previous.draft)) return;
      if (previous.action) dyn[key] = previous.action;
      else delete dyn[key];
      if (previous.secret) dyn[secretKey] = previous.secret;
      if (!previous.hadDyn && !Object.keys(dyn).length) delete node.props.dyn;
      if (!previous.hadProps && !Object.keys(node.props).length) delete node.props;
    }

    // The new editor (inspector/spec/parts-button.ts) draws each setting as its
    // own catalogue row. Move the live field into that row, labelled by the row;
    // show the row only while its Studio block is shown. Collect is unchanged.
    function intoRows(panel) {
      var base = 'part-button/action/settings-for-the-chosen-action/';
      var found = { list: [], more: false };
      var host = root.closest('[data-insp-control]');
      var hostId = host && host.getAttribute('data-insp-control');
      // Only the rows this binding covers.
      function row(id) {
        var target = panel.querySelector('[data-insp-control="' + (id.indexOf('/') === -1 ? base + id : id) + '"]');
        return target && hostId && target.getAttribute('data-insp-covered-by') === hostId ? target : null;
      }
      function caption(target) {
        var label = target.querySelector('.form-label');
        return label ? label.textContent.trim() : '';
      }
      function place(id, elements, shownBy, control) {
        var target = row(id);
        if (!target) return null;
        var name = caption(target);
        var main = control || elements[0];
        Array.prototype.forEach.call(target.querySelectorAll('[data-insp-input]'), function (drawn) {
          var hint = drawn.getAttribute('placeholder');
          if (hint && main.tagName === 'INPUT' && !main.getAttribute('placeholder')) main.setAttribute('placeholder', hint);
          var host = drawn.closest('.lg-insp-toggle') || drawn;
          host.parentNode.removeChild(host);
        });
        var label = main.id && root.querySelector('label[for="' + main.id + '"]');
        if (label) label.parentNode.removeChild(label);
        if (main.tagName !== 'LABEL') main.setAttribute('aria-label', name);
        else main.querySelector('input').setAttribute('aria-label', name);
        elements.forEach(function (el) { target.appendChild(el); });
        found.list.push({ row: target, shownBy: shownBy });
        return target;
      }
      function chips(id, onpick) {
        var target = row(id);
        if (!target) return null;
        Array.prototype.forEach.call(target.querySelectorAll('[data-insp-option]'), function (button) {
          button.addEventListener('click', function () { onpick(button.getAttribute('data-insp-option')); });
        });
        return target;
      }
      function block(kind) { return root.querySelector('[data-l4-fields="' + kind + '"]'); }
      var label = root.querySelector('label[for="' + action.id + '"]');
      if (label) label.parentNode.removeChild(label);
      action.setAttribute('aria-label', (host && caption(host)) || 'On tap');
      tapOrder.forEach(function (value) {
        var option = action.querySelector('option[value="' + value + '"]');
        if (!option) return;
        option.textContent = tapLabels[value];
        action.appendChild(option);
      });
${v2 ? `      var opens = action.querySelector('option[value="popup_open"]');
      if (action.lgNewPopups) Object.keys(newPopups).reverse().forEach(function (kind) {
        var entry = document.createElement('option');
        entry.value = 'new:' + kind;
        entry.textContent = newPopups[kind];
        action.insertBefore(entry, opens.nextSibling);
      });
` : ""}      var copy = block('copy');
      var prices = block('price_list');
      var link = block('link');
      place('screen', [picks.go_to.select], [block('go_to')]);
      place('link-on-iphone', [field('link-ios')], [link]);
      place('link-on-android', [field('link-android')], [link]);
      place('link-elsewhere-required', [field('link-other'), linkError], [link]);
      found.openIn = chips(base + 'open-in', function (choice) {
        newTab.checked = choice === 'New tab';
        showThen(syncQuote());
      });
      if (found.openIn) {
        newTab.closest('label').hidden = true;
        found.list.push({ row: found.openIn, shownBy: [link] });
      }
      place('pop-up', [picks.popup_open.select], [block('popup_open')]);
      place('price-list', [picks.price_list.select], [prices]);
      place('also-close-the-pop-up', [field('price-close').closest('label')], [prices]);
      place('then-open-a-pop-up', [thenPopup.select], [prices]);
      place('part-to-scroll-to', [partPick.select], [block('scroll')]);
      place('hidden-answer-to-copy', [picks.copy.select, secretHint], [copy]);
      if (place('value-to-copy', [copyValue], [copy, copyValue], copyText)) {
        // Outside the widget slot the picker resolves its target document-wide; the Studio island keeps the literal ID.
        copyText.setAttribute('id', 'lg-insp-l4-copy-text');
        variable.setAttribute('data-dyn-var-target', 'lg-insp-l4-copy-text');
      }
      place('label-after-copying', [field('copied-label')], [copy]);
      place('hide-the-button-when-there-is-nothing-to-copy', [field('copy-hide-empty').closest('label')], [copy]);
      if (place('then-go-to', [thenPick.select], [root.querySelector('[data-l4-then]')])) thenPick.none = 'Stay here';
      found.icon = place('part-button/content/icon', [icon], []);
      if (found.icon) {
        Array.prototype.forEach.call(found.icon.querySelectorAll('[data-insp-option]'), function (button) {
          var choice = button.getAttribute('data-insp-option');
          if (own(iconChips, choice) || choice === moreIcons) return;
          button.disabled = true;
          button.title = 'This icon is not available yet.';
        });
        chips('part-button/content/icon', function (choice) {
          found.more = choice === moreIcons;
          if (!found.more) icon.value = iconChips[choice];
          showPosition();
        });
      }
      var position = root.querySelector('[data-l4-icon-position]');
      found.position = chips('part-button/content/icon-position', function (choice) {
        after.checked = choice === 'After the label';
        before.checked = !after.checked;
        syncRows();
      });
      if (found.position) {
        Array.prototype.forEach.call(position.querySelectorAll('label'), function (choice) { choice.hidden = true; });
        found.list.push({ row: found.position, shownBy: [position] });
      }
${v2 ? `      // showAction has updated the rows. Reveal the new choice's settings only on an explicit change.
      var settings = panel.querySelector('[data-insp-group="' + base.slice(0, -1) + '"]');
      if (settings) action.addEventListener('change', function () {
        settings.open = found.list.some(function (item) {
          return item.row.parentNode === settings && !item.row.hidden;
        });
      });
` : ""}      return found;
    }
    function own(object, name) { return Object.prototype.hasOwnProperty.call(object, name); }
    function press(target, choice) {
      if (!target) return;
      Array.prototype.forEach.call(target.querySelectorAll('[data-insp-option]'), function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === choice));
      });
    }
    function syncRows() {
      if (!rows) return;
      rows.list.forEach(function (item) {
        item.row.hidden = item.shownBy.some(function (el) { return !el || el.hidden; });
      });
      press(rows.openIn, newTab.checked ? 'New tab' : 'Same tab');
      press(rows.position, after.checked ? 'After the label' : 'Before the label');
      var chip = '';
      Object.keys(iconChips).forEach(function (choice) { if (iconChips[choice] === icon.value) chip = choice; });
      if (rows.more || (icon.value && !chip)) chip = moreIcons;
      press(rows.icon, chip);
      if (rows.icon) icon.hidden = chip !== moreIcons;
    }

    function populate(node) {
      editing = node;
      var dyn = (node.props && node.props.dyn) || {};
      var value = dyn[key] || {};
      action.value = value.do || 'continue';
      Object.keys(picks).forEach(function (kind) {
        var pick = picks[kind];
        fillChoices(pick, [], (pick.optional ? dyn[secretKey] : value[pick.prop]) || '');
      });
      fillChoices(thenPick, [], value.then_screen || '');
      fillChoices(thenPopup, [], value.then_popup || '');
      fillChoices(partPick, [], value.part || '');
      devices.forEach(function (device) { field('link-' + device).value = (value.links && value.links[device]) || ''; });
      field('link-new-tab').checked = !!value.new_tab;
      copyText.value = (value.copy && value.copy.text) || '';
      copyText.setAttribute('data-dyn-spans', JSON.stringify((value.copy && value.copy.spans) || {}));
      // Refresh any chips created by the picker without bubbling an edit to the Studio.
      copyText.dispatchEvent(new Event('input'));
      field('copied-label').value = value.copied_label || '';
      field('copy-hide-empty').checked = value.hide_when_empty !== false;
      field('price-close').checked = value.close_popup !== false;
      icon.value = (value.icon && value.icon.name) || '';
      after.checked = !!value.icon && value.icon.place === 'right';
      before.checked = !after.checked;
${v2 ? `      chosen = { action: action.value, popup: value.popup || '' };
      if (popupLine && popupLine.lgPart !== node.question_id) message(popupLine, '');
      if (popupLine) { popupLine.lgPart = node.question_id; maker.newPopupLine(node.question_id, popupLine); }
` : ""}      showPosition();
      if (rows) rows.more = false;
      showAction();
      showContinueNotice(node);
      syncRows();
    }

    function collect(node) {
      undoInvalidLink(node);
      showContinueNotice(node);
      var value = { do: action.value };
      if (icon.value) value.icon = { name: icon.value, place: after.checked ? 'right' : 'left' };
      var secret = value.do === 'copy' && picks.copy.select.value;
      var pick = picks[value.do];
      if (pick && !pick.optional) value[pick.prop] = pick.select.value;
      if (value.do === 'price_list') {
        value.close_popup = field('price-close').checked;
        if (thenPopup.select.value) value.then_popup = thenPopup.select.value;
      }
      if (value.do === 'scroll') value.part = partPick.select.value;
      if (value.do === 'link') {
        var draft = readLinks();
        value.links = draft.links;
${v2 ? `        // No address yet: the choice stays in the part and the server refuses the save, as for a malformed address.
        // Left out here, the save would say OK and the button would keep its action from before.
` : "        if (!value.links.other) return;\n"}        value.new_tab = newTab.checked;
      }
      if (secret) {
        if (field('copied-label').value) value.copied_label = field('copied-label').value;
        value.hide_when_empty = field('copy-hide-empty').checked;
      } else if (value.do === 'copy') {
        value.copy = { text: copyText.value };
        var spans = JSON.parse(copyText.getAttribute('data-dyn-spans') || '{}');
        Object.keys(spans).forEach(function (id) {
          if (copyText.value.indexOf('{{v:' + id + '}}') === -1) delete spans[id];
        });
        if (Object.keys(spans).length) value.copy.spans = spans;
        if (field('copied-label').value) value.copied_label = field('copied-label').value;
        value.hide_when_empty = field('copy-hide-empty').checked;
      }
      if (thenAllowed() && thenPick.select.value) value.then_screen = thenPick.select.value;
      var dyn = node.props && node.props.dyn;
      if (value.do === 'link' && sameLinkAction(dyn && dyn[key], value)) return;
      if (value.do === 'link' && !draft.valid) {
        invalidLinkDrafts.set(node.question_id || node, {
          draft: value, action: dyn && dyn[key], secret: dyn && dyn[secretKey], hadDyn: !!dyn, hadProps: !!node.props
        });
      }
      if (dyn) delete dyn[secretKey];
      if (value.do === 'continue' && !value.icon) {
        if (dyn) delete dyn[key];
        return;
      }
      if (!node.props) node.props = {};
      if (!node.props.dyn) node.props.dyn = {};
      node.props.dyn[key] = value;
      if (secret) node.props.dyn[secretKey] = secret;
    }

${v2 ? `    // Before every other listener: an entry that makes a pop-up is never stored as the button's action.
    var popupPick = picks.popup_open.select;
    var opened = action.querySelector('option[value="popup_open"]');
    var chosen = { action: 'continue', popup: '' };
    var inspector = window.__LG_INSPECTOR__;
    var maker = inspector && inspector.studio && inspector.studio.newPopup && action.parentNode ? inspector.studio : null;
    var popupLine = null;
    if (maker) {
      action.lgNewPopups = true;
      popupLine = document.createElement('p');
      popupLine.className = 'form-help';
      popupLine.setAttribute('role', 'status');
      popupLine.setAttribute('data-l4-new-popup', '');
      popupLine.hidden = true;
      action.parentNode.insertBefore(popupLine, action.nextSibling);
    }
    // The closed menu names what the button opens.
    picks.popup_open.onfill = function () {
      var shown = popupPick.options && popupPick.options[popupPick.selectedIndex];
      opened.textContent = shown && shown.value && !shown.disabled ? 'Open \u00b7 ' + shown.textContent : tapLabels.popup_open;
    };
    function followPopup() {
      var before = chosen;
      chosen = { action: action.value, popup: popupPick.value };
      if (!maker) return;
      message(popupLine, '');
      if (before.action === 'popup_open' && before.popup && (chosen.action !== 'popup_open' || chosen.popup !== before.popup)) {
        maker.newPopupLeft(before.popup, popupLine);
      }
    }
    function makePopup(kind) {
      var id = editing.question_id;
      action.disabled = true;
      maker.newPopup(kind, id, syncQuote().id, popupLine).then(function (popup) {
        action.disabled = false;
        if (!popup) {
          // After Cancel nothing has the focus.
          if (editing && editing.question_id === id && document.activeElement === document.body) action.focus();
          return;
        }
        // Another part was picked meanwhile: nothing is linked. The same entry on the first part links it.
        var now = maker.selected();
        if (!now || now.question_id !== id || editing.question_id !== id) { maker.newPopupLeft(popup.id, popupLine); return; }
        if (!popupPick.querySelector('option[value="' + popup.id + '"]')) appendOption(popupPick, popup.id, popup.name);
        popupPick.disabled = false;
        popupPick.value = popup.id;
        action.value = 'popup_open';
        action.dispatchEvent(new Event('change', { bubbles: true }));
        maker.newPopupMade(popup, popupLine);
      });
    }
    ['input', 'change'].forEach(function (type) {
      action.addEventListener(type, function (event) {
        if (action.value.indexOf('new:') !== 0) { if (type === 'change') followPopup(); return; }
        var kind = action.value.slice(4);
        action.value = chosen.action;
        event.stopImmediatePropagation();
        makePopup(kind);
      });
    });
    popupPick.addEventListener('change', function () { picks.popup_open.onfill(); followPopup(); });
` : ""}    action.addEventListener('change', showAction);
    devices.forEach(function (device) { field('link-' + device).addEventListener('input', readLinks); });
    picks.copy.select.addEventListener('change', showCopyValue);
    picks.copy.onfill = showCopyValue;
    picks.go_to.select.addEventListener('change', function () {
      if (picks.go_to.select.value) message(note, '');
    });
    icon.addEventListener('change', showPosition);
    newTab.addEventListener('change', function () { showThen(syncQuote()); });
    thenPopup.select.addEventListener('change', function () {
      root.querySelector('[data-l4-then]').hidden = !thenAllowed();
      syncRows();
    });
    if (frameQuote) frameQuote.addEventListener('change', showAction);
    variable.addEventListener('click', syncQuote);
    var panel = root.closest && root.closest('[data-insp-widget-slot]') && root.closest('[data-insp-entry]');
    if (panel) rows = intoRows(panel);
    return { populate: populate, collect: collect };
  }

  function controls(root) {
    if (!root.l4ButtonInspector) root.l4ButtonInspector = bind(root);
    return root.l4ButtonInspector;
  }
  window.__LG_STUDIO_DYN__.group(key, {
    populate: function (node, root) { controls(root).populate(node); },
    collect: function (node, root) { controls(root).collect(node); }
  });
}());
${VAR_PICKER_SCRIPT}`.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

export const groups: DynInspectorGroup[] = [{
  lane: "l4", key: L4_KEYS.action, target: { kind: "component", forTypes: ["ContinueButton"] },
  tab: "content", title: "Button action", html, script: scriptFor(false), v2Script: scriptFor(true),
}];
