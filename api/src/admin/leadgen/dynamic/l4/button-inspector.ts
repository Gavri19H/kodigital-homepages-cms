import { escapeHtml } from "../../../templates/layout";
import { LEADGEN_ICONS } from "../../../../public/leadgen/components/icons.generated";
import { L4_EXTRA_ICONS } from "../../../../public/leadgen/dynamic/l4/icons";
import { BUTTON_DOS, L4_KEYS, THEN_DOS, type ButtonDo } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { ATTACH_POPUP_NOTE, PICK_QUOTE_NOTE, POPUP_LOAD_ERROR } from "../l2/popup-notes";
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

const script = String.raw`(function () {
  var key = '${L4_KEYS.action}';
  var secretKey = '${L4_KEYS.secret}';
  var devices = ['ios', 'android', 'other'];
  var thenDos = ${JSON.stringify(THEN_DOS)};
  var noPrices = 'No price lists found \u2014 add an extra price list to the product offer first.';

  function message(note, text) {
    note.textContent = text;
    note.hidden = !text;
  }

  function appendOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return select.appendChild(option);
  }

  function fillChoices(pick, choices, selected, missingInPreview) {
    var select = pick.select;
    select.textContent = '';
    appendOption(select, '', pick.optional ? 'None' : 'Choose a ' + pick.noun);
    choices.forEach(function (choice) { appendOption(select, choice.value, choice.label); });
    if (selected && !choices.some(function (choice) { return choice.value === selected; })) {
      var saved = appendOption(select, selected, 'Saved ' + pick.noun + (missingInPreview ? ' (unavailable in this preview)' : ''));
      if (pick.prop === 'screen' || pick.prop === 'popup' || pick.prop === 'part') saved.disabled = true;
    }
    select.value = selected;
    select.disabled = !selected && !choices.length;
    if (pick.onfill) pick.onfill();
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
    function field(name) { return root.querySelector('[data-l4="' + name + '"]'); }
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
    }
    var revision = 0;

    function showContinueNotice(node) {
      var dyn = node.props && node.props.dyn;
      var first;
      if (action.value === 'continue' && !icon.value && Object.keys(dyn || {}).every(function (name) { return name === key; })) {
        walkTree(state.content.components, 1, function (part) {
          if (!first && part.type === 'ContinueButton') first = part;
        });
      }
      message(root.querySelector('[data-l4-extra-continue]'), first && first !== node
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

    function screenChoices(data, popup) {
      return data.screens.filter(function (screen) {
        return screen.popup === popup;
      }).map(function (screen) {
        return { value: screen.id, label: screen.name || screen.headline || 'Untitled ' + (popup ? 'pop-up' : 'screen') };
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
      fillChoices(thenPick, screenChoices(data, false), thenPick.select.value);
      fillChoices(thenPopup, screenChoices(data, true), thenPopup.select.value);
    }
    function showThen(quote, shared) {
      var block = root.querySelector('[data-l4-then]');
      block.hidden = !thenAllowed();
      var request = ++thenRevision;
      if ((block.hidden && action.value !== 'price_list') || shared || !quote.id) return;
      fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote.id)).then(function (response) {
        if (!response.ok) throw new Error('Could not load choices.');
        return response.json();
      }).then(function (data) {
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
      }).then(function (data) {
        if (request !== revision) return;
        if (kind === 'copy' && thenAllowed()) fillThen(data);
        var choices = prices ? priceChoices(data.offers) : kind === 'copy' ? secretChoices(data.secrets || [])
          : screenChoices(data, kind === 'popup_open');
        var selected = pick.select.value;
        var missing = kind === 'go_to' && selected && !choices.some(function (choice) { return choice.value === selected; });
        if (missing) {
          fillChoices(pick, choices, quote.editing ? '' : selected, !quote.editing);
          message(note, quote.editing ? 'Choose another screen in this quote for this button.'
            : 'The saved screen is unavailable in this preview. Choose a different screen to change the destination.');
        } else {
          fillChoices(pick, choices, selected);
          message(note, choices.length ? '' : pick.empty);
          if (kind === 'copy') secretHint.hidden = !!choices.length;
        }
      }).catch(function () {
        if (request === revision) message(note, pick.error);
      });
    }

    function showPosition() {
      root.querySelector('[data-l4-icon-position]').hidden = !icon.value;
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
      message(root.querySelector('#l4-link-error'), error);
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
      showPosition();
      showAction();
      showContinueNotice(node);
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
        if (!value.links.other) return;
        value.new_tab = newTab.checked;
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

    action.addEventListener('change', showAction);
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
    });
    if (frameQuote) frameQuote.addEventListener('change', showAction);
    variable.addEventListener('click', syncQuote);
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
  tab: "content", title: "Button action", html, script,
}];
