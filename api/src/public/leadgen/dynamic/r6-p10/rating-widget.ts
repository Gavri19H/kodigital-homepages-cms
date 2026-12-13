import { escapeHtml } from "../../../../editor/sanitize";
import { registerInspectorWidget } from "../../../../admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../../../../admin/leadgen/inspector/catalogue.generated";
import { FUNNEL_TOKEN_ROLE_LABELS, FUNNEL_TOKEN_ROLES } from "../../designs/theme";
import { pickerScript } from "./pickers";

const controls = CATALOGUE.find(entry => entry.id === "part-rating")!.controls;

function chipGroup(id: string, choices: readonly string[]): string {
  const control = controls.find(row => row.id === "part-rating/" + id)!;
  const options = control.options!;
  if (options.length !== choices.length) throw new Error("Rating choices changed for " + id);
  const buttons = options.map((option, index) =>
    `<button type="button" data-insp-option="${escapeHtml(option.label)}" data-p10-mode="${choices[index]}" aria-pressed="false">${escapeHtml(option.label)}</button>`);
  return `<div role="group" aria-label="${escapeHtml(control.label)}" class="studio-segmented lg-insp-chips">${buttons.join("")}</div>`;
}

function selector(name: string, label: string, placeholder: string): string {
  return `<label>${label}<select class="form-select" data-p10-rating-${name}><option value="">${placeholder}</option></select></label>`;
}

function linkInput(name: string, label: string): string {
  return `<label>${label}<input class="form-input" type="text" inputmode="url" data-p10-rating-${name}></label>`;
}

const roles = FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}">${escapeHtml(FUNNEL_TOKEN_ROLE_LABELS[role])}</option>`).join("");
const markup = {
  avatar: chipGroup("content/avatar-shows", ["letter", "var", "picture"]) +
    `<label data-mode-fields="letter">Two letters<input type="text" class="form-input" data-p10-rating-letters autocomplete="off"></label>
    <div data-mode-fields="var">${selector("variable", "Value", "Choose a value")}</div>
    <div data-mode-fields="picture"><label>Picture<input type="text" class="form-input" data-p10-rating-picture readonly></label>
    <button type="button" class="btn btn-sm btn-outline" data-p10-rating-pick-picture>Choose a picture</button></div>`,
  colour: chipGroup("style/star-colour", ["success", "accent", "custom"]) +
    `<label data-mode-fields="custom">Theme colour<select class="form-select" data-p10-rating-colour data-insp-colour-pick>
    <option value="">Choose a theme colour</option>${roles}</select></label>`,
  action: chipGroup("action/on-tap", ["nothing", "popup_open", "link"]) +
    `<div data-mode-fields="popup_open">${selector("popup", "Pop-up", "Choose a pop-up")}</div>
    <div data-mode-fields="link">${linkInput("url", "Link elsewhere")}${linkInput("ios", "Link on iPhone")}${linkInput("android", "Link on Android")}
    <label><input type="checkbox" data-p10-rating-new-tab> Open in a new tab</label>
    <div data-p10-rating-continuation>${selector("screen", "Then go to", "None")}</div></div>`,
};

export function registerRatingWidget(): void {
  registerInspectorWidget({
    id: "r6-p10-3", lane: "4", owns: [],
    source: { kind: "script", html: () => "", script: `
  ${pickerScript}
  var forms = ${JSON.stringify(markup)};
  var widget = window.__LG_INSPECTOR__;

  function field(slot, name) { return slot.querySelector('[data-p10-rating-' + name + ']'); }
  function option(select, value, label) {
    var node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    select.appendChild(node);
  }
  function fillChoices(select, choices, selected) {
    var prompt = select.querySelector('option').textContent;
    select.textContent = '';
    option(select, '', prompt);
    choices.forEach(function (item) { option(select, item.value, item.label); });
    // Keep an existing destination visible while loading, or if it was detached after the part was saved.
    if (selected && !choices.some(function (item) { return item.value === selected; })) option(select, selected, selected);
    select.value = selected || '';
  }
  function load(slot, kind, name, initial) {
    var view = slot.ratingView;
    if (view.loading[kind]) return;
    var select = field(slot, name);
    fillChoices(select, [], initial);
    if (typeof fetch !== 'function') return;
    view.loading[kind] = true;
    p10Choices(view.ctx, kind).then(function (choices) {
      if (slot.ratingView !== view) return;
      fillChoices(select, choices, select.value);
      if (!choices.length) field(slot, 'status').textContent = kind === 'popups' ? 'This funnel has no pop-ups.' :
        kind === 'screens' ? 'This funnel has no screens.' : 'This funnel has no values.';
    }, function () {
      if (slot.ratingView !== view) return;
      view.loading[kind] = false;
      field(slot, 'status').textContent = 'Could not load the choices. Select this option again to retry.';
    });
  }
  function pressed(slot, mode) {
    each(slot, '[data-p10-mode]', function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-p10-mode') === mode));
    });
    each(slot, '[data-mode-fields]', function (fields) { fields.hidden = fields.getAttribute('data-mode-fields') !== mode; });
  }
  function paint(slot) {
    var view = slot.ratingView;
    var stored = view.stored;
    var mode = view.mode;
    var status = field(slot, 'status');
    status.textContent = '';
    pressed(slot, mode);
    if (view.kind === 'avatar') {
      if (mode === 'var') load(slot, 'variables', 'variable', stored && stored.var);
      if (mode === 'letter' && !field(slot, 'letters').value) status.textContent = 'Enter one or two letters for the avatar.';
      if (mode === 'picture' && !field(slot, 'picture').value) status.textContent = 'Choose the avatar picture from the media library.';
    } else if (view.kind === 'action') {
      if (mode === 'popup_open') load(slot, 'popups', 'popup', stored && stored.popup);
      var next = field(slot, 'new-tab').checked;
      field(slot, 'continuation').hidden = !next;
      if (mode === 'link' && next) load(slot, 'screens', 'screen', stored && stored.then_screen);
      if (mode === 'link' && !field(slot, 'url').value) status.textContent = 'Enter the link to open on other devices.';
      if (mode === 'popup_open' && !field(slot, 'popup').value && !status.textContent) status.textContent = 'Choose the pop-up to open.';
    } else if (view.kind === 'colour' && mode === 'custom' && !field(slot, 'colour').value) {
      status.textContent = 'Choose the theme colour for the stars.';
    }
  }
  function pictureNotChosen(slot) {
    var view = slot.ratingView;
    return view.kind === 'avatar' && view.mode === 'picture' && !field(slot, 'picture').value.trim();
  }
  // Z1 (review A2 dead-control scan): like FIX-X8's picture, a newly picked choice whose second step is still empty
  // ("Pick a theme colour" before a colour, "Open a pop-up" before a pop-up, "Open a link" before its link, letters or
  // a value before they are given) waits: nothing changes and nothing is refused, so every other control of the part
  // keeps working. Emptying the saved choice's own field is still refused (the operator removed a destination).
  function awaitingChoice(slot) {
    var view = slot.ratingView, mode = view.mode;
    if (pictureNotChosen(slot)) return true;
    if (mode === view.initialMode) return false;
    if (view.kind === 'avatar') return !field(slot, mode === 'letter' ? 'letters' : 'variable').value.trim();
    if (view.kind === 'colour') return mode === 'custom' && !field(slot, 'colour').value;
    if (mode === 'popup_open') return !field(slot, 'popup').value;
    return mode === 'link' && !field(slot, 'url').value;
  }
  function incomplete(view, reason) {
    view.problem = reason;
    return false;
  }
  function completeValue(slot) {
    var view = slot.ratingView, mode = view.mode, stored = view.stored;
    view.problem = '';
    if (view.kind === 'avatar') {
      var name = mode === 'letter' ? 'letters' : mode === 'var' ? 'variable' : 'picture';
      var chosen = field(slot, name).value.trim();
      if (!chosen) return incomplete(view, mode === 'letter' ? 'Enter one or two letters for the avatar.' :
        mode === 'var' ? 'Choose a value for the avatar.' : 'Choose the avatar picture from the media library.');
      if (mode === 'letter' && Array.from(chosen).length > 2) return incomplete(view, 'Enter one or two letters for the avatar.');
      view.value = {};
      view.value[mode] = chosen;
    } else if (view.kind === 'colour') {
      var role = mode === 'custom' ? field(slot, 'colour').value : mode;
      if (!role) return incomplete(view, 'Choose the theme colour for the stars.');
      view.value = role === 'success' && stored === undefined ? undefined : role;
    } else if (mode === 'nothing') {
      view.value = undefined;
    } else if (mode === 'popup_open') {
      var popup = field(slot, 'popup').value;
      if (!popup) return incomplete(view, 'Choose the pop-up to open.');
      view.value = { do: mode, popup: popup };
    } else {
      var url = field(slot, 'url').value;
      if (!url) return incomplete(view, 'Enter the link to open on other devices.');
      var link = stored && stored.do === 'link' ? cloneRecord(stored) : { do: 'link', links: {} };
      link.links.other = url;
      ['ios', 'android'].forEach(function (device) {
        var address = field(slot, device).value;
        if (address) link.links[device] = address;
        else delete link.links[device];
      });
      var newTab = field(slot, 'new-tab').checked;
      if (newTab || (stored && stored.do === 'link' && stored.new_tab === false)) link.new_tab = newTab;
      else delete link.new_tab;
      var next = newTab && field(slot, 'screen').value;
      if (next) link.then_screen = next;
      else delete link.then_screen;
      view.value = link;
    }
    return true;
  }

  function avatarHint(slot) {
    var panel = slot.closest('[data-insp-entry]');
    var look = panel.querySelector('[data-insp-control="part-rating/style/look"]');
    var hint = document.createElement('p');
    hint.className = 'form-help';
    hint.setAttribute('role', 'status');
    hint.hidden = true;
    hint.textContent = 'Choose the letters, value or picture in Content › Avatar shows to save this look.';
    look.appendChild(hint);
    function refresh() {
      var pick = look.querySelector('[data-insp-option][aria-pressed="true"]');
      var mode = pick && pick.getAttribute('data-insp-option');
      hint.hidden = !!(slot.ratingView && slot.ratingView.value) || (mode !== 'Avatar only' && mode !== 'Avatar and stars');
    }
    widget.on('changes', refresh);
    widget.on('populate', refresh);
  }

  widget.widget('r6-p10-3', {
    mount: function (slot, ctx) {
      var kind = ctx.config.mode;
      slot.innerHTML = forms[kind] + '<p class="form-help" role="status" data-p10-rating-status></p>';
      if (kind === 'avatar') {
        avatarHint(slot);
        field(slot, 'pick-picture').addEventListener('click', function () {
          if (typeof openMediaPicker !== 'function') return;
          var view = slot.ratingView;
          // A picker or upload can finish after selection changes. The modal writes only to this private input.
          var input = document.createElement('input');
          openMediaPicker({ input: input, onpick: function () {
            if (slot.ratingView !== view || view.mode !== 'picture') return;
            field(slot, 'picture').value = input.value;
            if (completeValue(slot)) {
              paint(slot);
              widget.onInput(ctx.controlId);
            }
          } });
        });
      }
      slot.addEventListener('click', function (event) {
        var button = event.target.closest('[data-p10-mode]');
        if (!button) return;
        var view = slot.ratingView;
        view.mode = button.getAttribute('data-p10-mode');
        if (view.kind === 'colour' && view.mode !== 'custom') {
          var select = field(slot, 'colour');
          widget.setColour(select, '');
          if (select.inspectorColours) select.inspectorColours.sync();
        }
        paint(slot);
        // Returning to an originally empty source restores the absent setting.
        if (!completeValue(slot) && view.mode === view.initialMode && view.stored === undefined) {
          view.problem = '';
          view.value = undefined;
        } else if (awaitingChoice(slot)) {
          // FIX-X8: "A picture" waits for its picture. Nothing changes (and nothing is refused) until one is picked.
          view.problem = '';
          view.value = view.stored;
        }
        widget.onInput(ctx.controlId);
      });
      function edited(event) {
        if (event.target.tagName !== 'SELECT' && event.target.tagName !== 'INPUT') return;
        if (event.target.hasAttribute('data-p10-rating-colour')) slot.ratingView.mode = 'custom';
        completeValue(slot);
        paint(slot);
      }
      slot.addEventListener('input', edited);
      slot.addEventListener('change', edited);
    },
    populate: function (record, slot, ctx) {
      var kind = ctx.config.mode;
      var stored = readPath(record, ctx.config.path);
      var view = slot.ratingView = { kind: kind, ctx: ctx, mode: '', loading: {}, stored: stored, value: stored };
      if (kind === 'avatar') {
        view.mode = stored && stored.picture ? 'picture' : stored && stored.letter ? 'letter' : 'var';
        field(slot, 'letters').value = stored && stored.letter || '';
        field(slot, 'picture').value = stored && stored.picture || '';
        fillChoices(field(slot, 'variable'), [], stored && stored.var);
      } else if (kind === 'colour') {
        view.mode = !stored || stored === 'success' ? 'success' : stored === 'accent' ? 'accent' : 'custom';
        widget.setColour(field(slot, 'colour'), view.mode === 'custom' ? stored : '');
      } else {
        view.mode = stored && stored.do || 'nothing';
        var links = stored && stored.links || {};
        field(slot, 'url').value = links.other || '';
        ['ios', 'android'].forEach(function (device) { field(slot, device).value = links[device] || ''; });
        field(slot, 'new-tab').checked = !!(stored && stored.new_tab);
        fillChoices(field(slot, 'popup'), [], stored && stored.popup);
        fillChoices(field(slot, 'screen'), [], stored && stored.then_screen);
      }
      view.initialMode = view.mode;
      paint(slot);
    },
    collect: function (scratch, slot, ctx) {
      if (pictureNotChosen(slot)) return;
      if (awaitingChoice(slot)) return;
      if (slot.ratingView.problem) throw new Error(slot.ratingView.problem);
      writePath(scratch, ctx.config.path, slot.ratingView.value);
    }
  });` },
  });
}
