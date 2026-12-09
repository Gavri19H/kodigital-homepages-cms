import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import {
  L3_CONTAINER_TYPES, L3_STICK_TYPES, SCROLL_TIMES, SLIDE_CHANGE_TIMES, SLIDE_START_TIMES, SLIDE_TIMES,
} from "../../../../public/leadgen/dynamic/l3/options";
import { ATTACH_POPUP_NOTE, PICK_QUOTE_NOTE, POPUP_LOAD_ERROR } from "../l2/popup-notes";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton } from "../var-picker";

function checkbox(key: string, label: string): string {
  return `<label class="lg-check lg-inspector-field"><input type="checkbox" id="lg-l3-${key}"> ${label}</label>`;
}

// R3 (N-5, N-6, N-11, N-12): every new value is picked from a list (F6).
function choices(values: readonly (string | number)[], labels: (value: string) => string, selected = ""): string {
  return values.map(raw => {
    const value = String(raw);
    return `<option value="${value}"${value === selected ? " selected" : ""}>${labels(value)}</option>`;
  }).join("");
}

function picked(key: string, label: string, options: string): string {
  return `<div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-${key}">${label}</label>
      <select class="form-input" id="lg-l3-${key}">${options}</select>
    </div>`;
}

const cornerLabels: Record<string, string> = {
  "": "No", top_right: "Top right", top_left: "Top left", bottom_right: "Bottom right", bottom_left: "Bottom left",
};

// T9: Over picture place and backing (picked, Top and None are today's look).
const pictureLabels: Record<string, string> = {
  top: "Top", middle: "Middle", bottom: "Bottom", none: "None", card: "Theme card",
};

const showAs: DynInspectorGroup = {
  lane: "l3", key: "show_as", target: { kind: "component", forTypes: L3_CONTAINER_TYPES },
  tab: "content", title: "Show as",
  html: () => `<div role="radiogroup" aria-label="Show as" class="studio-toolbar">
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="list" checked> List</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="slides"> Slides</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="collapsible"> Collapsible</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="over_picture"> Over picture</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="ranked"> Ranked list</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="steps"> Steps</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="scratch"> Scratch to reveal</label>
  </div>
  <p class="form-help" role="status" data-fold-note hidden>Fold-out needs items with a title. Add Fold-out items or pick List.</p>
  <div data-scratch-settings hidden>
    ${picked("scratch_cover", "Cover", '<option value="picture">The first picture in this container</option>'
      + choices(FUNNEL_TOKEN_ROLES, value => "Theme colour: " + funnelTokenRoleLabel(value), "brand_primary"))}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-scratch_text">Text on the cover</label>
      <input class="form-input" id="lg-l3-scratch_text" type="text" maxlength="80" placeholder="No text">
    </div>
    ${checkbox("scratch_hint", "Show a hand hint until the first touch")}
    ${checkbox("scratch_confetti", "Celebrate on reveal: confetti")}
    ${picked("scratch_popup", "When revealed", '<option value="">Nothing more</option>')}
    <p class="form-help" data-scratch-popup-note hidden></p>
    <p class="form-help">The visitor scratches the cover away. At half scratched the cover fades out and the parts show. A pop-up picked here opens over a pop-up that holds this card; both close together.</p></div>
  <div data-picture-settings hidden>
    ${picked("picture_place", "Place on the picture", choices(["top", "middle", "bottom"], value => pictureLabels[value]!))}
    ${picked("picture_backing", "Content backing", choices(["none", "card"], value => pictureLabels[value]!))}
    <p class="form-help">The first picture is the background. None keeps the theme's dark shade behind the parts; Theme card puts them on a rounded card in the theme's card colour that fits the parts.</p></div>
  <div data-steps-settings hidden>
    ${picked("steps_colour", "Line colour between the steps", choices(FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel, "border"))}
    <p class="form-help">A line joins each item's first part to the next item's first part.</p></div>
  <div data-ranked-settings hidden>${checkbox("colour_by_position", "Colour by position")}
    ${picked("rank_order", "Order", '<option value="">As built</option><option value="tap">By tap order of an answer</option>')}
    <div class="form-group lg-inspector-field" data-rank-tap hidden>
      <label class="form-label" for="lg-l3-rank_tap">Multi-choice answer</label>
      <input class="form-input" id="lg-l3-rank_tap" type="text" readonly data-dyn-pick-only data-dyn-spans="{}">
      ${renderVarPickerButton("lg-l3-rank_tap")}
      <p class="form-help">Items whose Show when names this answer take their places in the order the visitor tapped the answers. Other items keep their places.</p>
    </div>
    <div class="form-group lg-inspector-field" data-rank-rows hidden>
      <p class="form-label">Show each item</p>
      <div data-rank-row-list></div>
      <p class="form-help" data-rank-rows-status></p>
      <p class="form-help">An item set to an option shows only when the visitor tapped that option, at its place in the tap order.</p>
    </div>
    <p class="form-help">Text inside each item can pick Position in ranked list and Items shown in ranked list (group Ranked list). Items shown in ranked list also works anywhere else on the same screen. Colour by position paints each item's highlighted words and picked values in the theme's visual colour for its place.</p></div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-pull">Pull up over the part above</label>
    <select class="form-input" id="lg-l3-pull"><option value="">None</option><option value="sm">Small</option>
      <option value="md">Medium</option><option value="lg">Large</option></select>
  </div>
  ${picked("corner", "Sit on a corner of the part above", choices(Object.keys(cornerLabels), value => cornerLabels[value]!))}
  <div data-slide-settings hidden>
    ${picked("slide_move", "Slides move", '<option value="step">One at a time</option><option value="scroll">Continuous scroll</option>')}
    <div data-slide-scroll-settings hidden>
      ${picked("scroll_s", "Time for one full round (seconds)", choices(SCROLL_TIMES, String, "30"))}
    </div>
    <div data-slide-step-settings>
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-nav">Move between slides with</label>
      <select id="lg-l3-nav" class="form-input">
        <option value="tabs">Tabs</option><option value="dots" selected>Dots</option>
        <option value="arrows">Arrows</option><option value="swipe">Swipe only</option>
      </select>
    </div>
    <div data-tab-labels></div>
    ${checkbox("peek", "Next slide peeks in")}
    ${picked("start_s", "Wait before the first slide (seconds)", '<option value="">No wait</option>' + choices(SLIDE_START_TIMES, String))}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-autoplay_s">Auto-play (seconds, 0 = off)</label>
      <input class="form-input" id="lg-l3-autoplay_s" type="number" min="0" max="30" step="any" value="0">
    </div>
    ${checkbox("continue_through", "Continue goes through the slides first")}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-last_label">Continue label on the last slide</label>
      <input class="form-input" id="lg-l3-last_label" type="text" maxlength="80" list="lg-l3-last-labels" placeholder="Use button label">
      <datalist id="lg-l3-last-labels"><option value="Get Started"></option><option value="Continue"></option><option value="Finish"></option></datalist>
    </div>
    <div data-slide-times></div>
    ${picked("transition", "Slide change", '<option value="">Theme motion</option><option value="fade">Fade</option><option value="up">Leave upward</option>')}
    <div data-transition-time hidden>
      ${picked("transition_s", "Slide change time (seconds)", '<option value="">Theme motion time</option>' + choices(SLIDE_CHANGE_TIMES, String))}
    </div>
    </div>
  </div>
  <div data-collapsible-settings hidden>
    ${checkbox("first_open", "First item starts open")}
    ${checkbox("single_open", "Only one open at a time")}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-open_title">Title while open</label>
      <input class="form-input" id="lg-l3-open_title" type="text" maxlength="80" placeholder="Keep the title">
    </div>
  </div>`,
  script: `
    var slideFlags = ['peek', 'continue_through'];
    var foldFlags = ['first_open', 'single_open'];
    var foldTitleTypes = ['TextBlock', 'QuestionHeadline', 'Subheadline'];
    var maxLabels = 12;
    var maxTimes = 50;
    var slideTimeOptions = '<option value="0">Auto-play time</option>' + ${JSON.stringify(choices(SLIDE_TIMES, String))};

    function field(root, key) { return root.querySelector('#lg-l3-' + key); }
    function savedShowAs(node) { return (node.props && node.props.dyn && node.props.dyn.show_as) || {}; }
    function containsFoldTitle(part) {
      return foldTitleTypes.indexOf(part.type) !== -1 || (part.children || []).some(containsFoldTitle);
    }
    function isFoldableItem(item) {
      // collapsible.ts:44-53,150-153: the title or one of its wrappers needs a sibling inside this item.
      var parts = item.children || [];
      while (parts.length === 1) { parts = parts[0].children || []; }
      return parts.some(containsFoldTitle);
    }
    function showFoldWarning(node, root, mode) {
      var missingItems = mode === 'collapsible' && !(node.children || []).some(isFoldableItem);
      root.querySelector('[data-fold-note]').hidden = !missingItems;
      root.querySelector('[data-collapsible-settings]').hidden = mode !== 'collapsible' || missingItems;
      return missingItems;
    }
    function showAsFormValues(root) {
      return JSON.stringify(Array.prototype.map.call(root.querySelectorAll('input,select'), function (control) {
        return [control.value, control.checked, control.getAttribute('data-dyn-spans')];
      }));
    }
    function showFields(node, root, mode, saved, populate) {
      root.querySelector('[data-slide-settings]').hidden = mode !== 'slides';
      root.querySelector('[data-ranked-settings]').hidden = mode !== 'ranked';
      root.querySelector('[data-steps-settings]').hidden = mode !== 'steps';
      root.querySelector('[data-picture-settings]').hidden = mode !== 'over_picture';
      root.querySelector('[data-scratch-settings]').hidden = mode !== 'scratch';
      if (mode === 'scratch') scratchPopups(root);
      var tapping = mode === 'ranked' && field(root, 'rank_order').value === 'tap';
      root.querySelector('[data-rank-tap]').hidden = !tapping;
      showRows(node, root, tapping ? pickedAnswer(root) : '', populate ? (((node.props || {}).dyn || {}).limit || {}).tap_rows || {} : null);
      var scroll = field(root, 'slide_move').value === 'scroll';
      root.querySelector('[data-slide-scroll-settings]').hidden = !scroll;
      root.querySelector('[data-slide-step-settings]').hidden = scroll;
      root.querySelector('[data-transition-time]').hidden = !field(root, 'transition').value;
      var timeBox = root.querySelector('[data-slide-times]');
      var timeCount = mode === 'slides' && !scroll && node.children ? Math.min(node.children.length, maxTimes) : 0;
      var t;
      if (timeBox.children.length !== timeCount || populate) {
        timeBox.textContent = '';
        for (t = 0; t < timeCount; t++) {
          var timeLabel = document.createElement('label');
          timeLabel.className = 'form-label lg-inspector-field';
          timeLabel.textContent = 'Slide ' + (t + 1) + ' time (seconds)';
          var timeSelect = document.createElement('select');
          timeSelect.className = 'form-input';
          timeSelect.innerHTML = slideTimeOptions;
          timeSelect.value = String((saved.times && saved.times[t]) || 0);
          timeLabel.appendChild(timeSelect);
          timeBox.appendChild(timeLabel);
        }
      }
      var box = root.querySelector('[data-tab-labels]');
      var tabs = mode === 'slides' && field(root, 'nav').value === 'tabs';
      var count = tabs && node.children ? node.children.length : 0;
      var i;
      if (box.children.length !== count) {
        box.textContent = '';
        for (i = 0; i < count; i++) {
          var label = document.createElement('label');
          label.className = 'form-label lg-inspector-field';
          label.textContent = 'Tab ' + (i + 1) + ' label';
          var input = document.createElement('input');
          input.className = 'form-input';
          input.setAttribute('type', 'text');
          input.setAttribute('maxlength', '40');
          input.setAttribute('placeholder', String(i + 1));
          if (i >= maxLabels) {
            input.setAttribute('readonly', '');
            input.setAttribute('title', 'Tabs after the first 12 use their slide number.');
          }
          label.appendChild(input);
          box.appendChild(label);
        }
        populate = true;
      }
      if (populate) {
        var inputs = box.querySelectorAll('input');
        var labels = saved.labels || [];
        for (i = 0; i < inputs.length; i++) {
          var text = i < maxLabels ? (labels[i] || '') : String(i + 1);
          if (inputs[i].value !== text) { inputs[i].value = text; }
        }
      }
    }

    // R5 N-2 (b): the pick-only answer holds one {{v:s1}} token and its span.
    function pickedAnswer(root) {
      var input = field(root, 'rank_tap');
      var spans;
      try { spans = JSON.parse(input.getAttribute('data-dyn-spans') || '{}'); } catch (error) { return ''; }
      var match = /^\\{\\{v:([A-Za-z0-9_-]+)\\}\\}$/.exec(input.value);
      var span = match && spans && Object.prototype.hasOwnProperty.call(spans, match[1]) ? spans[match[1]] : null;
      return span && typeof span.var === 'string' && span.var.indexOf('answer:') === 0 ? span.var : '';
    }
    function setPickedAnswer(root, ref) {
      var input = field(root, 'rank_tap');
      input.value = ref ? '{{v:s1}}' : '';
      input.setAttribute('data-dyn-spans', ref ? JSON.stringify({ s1: { var: ref } }) : '{}');
    }

    // R8 MAJOR-4: "Show this item when this option is tapped". Each item picks
    // one option of the picked answer, read from the quote's variables.
    var optionLoads = {};
    function quoteOf(root) {
      var owner = root.closest && root.closest('[data-lg-quote-id]');
      if (owner) return owner.getAttribute('data-lg-quote-id');
      var frame = document.querySelector('[data-frame-pick-quote]');
      if (frame && frame.value) return frame.value;
      var search = window.location && window.location.search;
      var match = search && /[?&]quote_id=([^&]+)/.exec(search);
      return match ? decodeURIComponent(match[1]) : '';
    }
    function answerOptions(quote, ref) {
      var url = '/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quote);
      if (!optionLoads[url]) {
        try {
          optionLoads[url] = fetch(url).then(function (response) {
            if (!response.ok) throw new Error('Could not load the answer options.');
            return response.json();
          });
        } catch (error) {
          optionLoads[url] = Promise.reject(error);
        }
        optionLoads[url].then(null, function () { delete optionLoads[url]; });
      }
      return optionLoads[url].then(function (data) {
        var found = null;
        (data.answers || []).forEach(function (item) { if (item.id === ref) found = item; });
        return found && Array.isArray(found.choices) ? found.choices : [];
      });
    }
    function partText(part) {
      var props = (part && part.props) || {};
      var text = typeof props.text === 'string' ? props.text : (typeof props.label === 'string' ? props.label : '');
      var children = (part && part.children) || [];
      for (var i = 0; !text && i < children.length; i++) text = partText(children[i]);
      return text.replace(/\\{\\{[^}]*\\}\\}/g, '').replace(/\\s+/g, ' ').trim().slice(0, 40);
    }
    function rowLinks(root) {
      var links = {};
      var selects = root.querySelector('[data-rank-row-list]').querySelectorAll('select');
      for (var i = 0; i < selects.length; i++) {
        if (selects[i].value) links[selects[i].getAttribute('data-rank-row')] = selects[i].value;
      }
      return links;
    }
    function showRows(node, root, ref, saved) {
      var box = root.querySelector('[data-rank-rows]');
      var list = root.querySelector('[data-rank-row-list]');
      var status = root.querySelector('[data-rank-rows-status]');
      box.hidden = !ref;
      if (!ref) { root.lgRankRows = null; return; }
      var children = node.children || [];
      var state = root.lgRankRows;
      if (state && state.ref === ref && state.count === children.length && !saved) return;
      state = root.lgRankRows = { ref: ref, count: children.length, ready: false,
        links: saved || (state && state.ready ? rowLinks(root) : (state && state.links) || {}) };
      list.textContent = '';
      status.textContent = '';
      children.forEach(function (child, i) {
        if (!child || typeof child.question_id !== 'string') return;
        var label = document.createElement('label');
        label.className = 'form-label lg-inspector-field';
        var text = partText(child);
        label.textContent = 'Item ' + (i + 1) + (text ? ': ' + text : '');
        var select = document.createElement('select');
        select.className = 'form-input';
        select.setAttribute('data-rank-row', child.question_id);
        select.innerHTML = '<option value="">Always shown</option>';
        select.disabled = true;
        label.appendChild(select);
        list.appendChild(label);
      });
      answerOptions(quoteOf(root), ref).then(function (choices) {
        if (root.lgRankRows !== state) return;
        var selects = list.querySelectorAll('select');
        for (var s = 0; s < selects.length; s++) {
          choices.forEach(function (choice) {
            var option = document.createElement('option');
            option.setAttribute('value', String(choice.value));
            option.textContent = 'Only when "' + choice.label + '" is tapped';
            selects[s].appendChild(option);
          });
          selects[s].value = state.links[selects[s].getAttribute('data-rank-row')] || '';
          selects[s].disabled = false;
        }
        state.ready = true;
        if (!choices.length) status.textContent = 'This answer has no options to pick.';
      }, function () {
        if (root.lgRankRows === state) status.textContent = "Could not load the answer's options. Saved links are kept.";
      });
    }

    // T5 G11: "When revealed: open pop-up" lists the quote's pop-ups (picked, F6).
    var popupNotes = ${JSON.stringify({ pick: PICK_QUOTE_NOTE, attach: ATTACH_POPUP_NOTE, error: POPUP_LOAD_ERROR })};
    function popupChoices(select, screens, selected) {
      select.innerHTML = '<option value="">Nothing more</option>';
      screens.forEach(function (screen) {
        var option = document.createElement('option');
        option.setAttribute('value', screen.id);
        option.textContent = 'Open pop-up: ' + (screen.name || screen.headline || 'Pop-up');
        select.appendChild(option);
      });
      select.value = selected;
      if (selected && select.value !== selected) {
        var kept = document.createElement('option');
        kept.setAttribute('value', selected);
        kept.textContent = 'Saved pop-up';
        kept.disabled = true;
        select.appendChild(kept);
        select.value = selected;
      }
    }
    function scratchPopups(root) {
      var select = field(root, 'scratch_popup');
      var note = root.querySelector('[data-scratch-popup-note]');
      var quote = quoteOf(root);
      if (root.lgScratchPopups && root.lgScratchPopups.quote === quote) return;
      var list = root.lgScratchPopups = { quote: quote };
      note.textContent = quote ? popupNotes.error : popupNotes.pick;
      note.hidden = !!quote;
      if (!quote) return;
      fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote)).then(function (response) {
        if (!response.ok) throw new Error('Could not list pop-ups.');
        return response.json();
      }).then(function (data) {
        if (root.lgScratchPopups !== list) return;
        var screens = (data.screens || []).filter(function (screen) { return screen.popup === true; });
        popupChoices(select, screens, select.value);
        note.textContent = popupNotes.attach;
        note.hidden = screens.length > 0;
      }, function () {
        if (root.lgScratchPopups === list) note.hidden = false;
      });
    }

    window.__LG_STUDIO_DYN__.group('show_as', {
      populate: function (node, root) {
        var saved = savedShowAs(node);
        var dyn = (node.props && node.props.dyn) || {};
        var mode = dyn.over_picture ? 'over_picture' : (dyn.scratch ? 'scratch' : (dyn.steps ? 'steps'
          : (dyn.limit && dyn.limit.ranked ? 'ranked' : (saved.mode || 'list'))));
        var scratch = dyn.scratch || {};
        field(root, 'scratch_cover').value = scratch.cover || 'brand_primary';
        field(root, 'scratch_text').value = scratch.text || '';
        field(root, 'scratch_hint').checked = scratch.hint === true;
        field(root, 'scratch_confetti').checked = scratch.confetti === true;
        root.lgScratchPopups = null;
        popupChoices(field(root, 'scratch_popup'), [], scratch.popup || '');
        field(root, 'colour_by_position').checked = !!(dyn.limit && dyn.limit.colour_by_position);
        var tapOrder = (dyn.limit && dyn.limit.tap_order) || '';
        field(root, 'rank_order').value = tapOrder ? 'tap' : '';
        setPickedAnswer(root, tapOrder);
        field(root, 'start_s').value = saved.start_s ? String(saved.start_s) : '';
        field(root, 'pull').value = dyn.pull_up ? dyn.pull_up.step : '';
        field(root, 'corner').value = dyn.corner ? dyn.corner.at : '';
        field(root, 'steps_colour').value = (dyn.steps && dyn.steps.colour) || 'border';
        var over = dyn.over_picture || {};
        field(root, 'picture_place').value = over.place || 'top';
        field(root, 'picture_backing').value = over.backing || 'none';
        field(root, 'slide_move').value = saved.scroll_s ? 'scroll' : 'step';
        field(root, 'scroll_s').value = String(saved.scroll_s || 30);
        field(root, 'transition').value = saved.transition || '';
        field(root, 'transition_s').value = saved.transition_s ? String(saved.transition_s) : '';
        field(root, 'open_title').value = saved.open_title || '';
        field(root, 'last_label').value = saved.last_label || '';
        var radios = root.querySelectorAll('input[type="radio"]');
        for (var i = 0; i < radios.length; i++) { radios[i].checked = radios[i].value === mode; }
        if (!root.lgFoldNode) {
          root.querySelector('[role="radiogroup"]').addEventListener('change', function (event) {
            showFoldWarning(root.lgFoldNode, root, event.target.value);
          });
        }
        root.lgFoldNode = node;
        showFoldWarning(node, root, mode);
        field(root, 'nav').value = saved.nav || 'dots';
        field(root, 'autoplay_s').value = String(saved.autoplay_s == null ? 0 : saved.autoplay_s);
        slideFlags.concat(foldFlags).forEach(function (key) { field(root, key).checked = saved[key] === true; });
        showFields(node, root, mode, saved, true);
        // Opening a stored fold must preserve even values the controls display as defaults.
        root.lgStoredFoldForm = saved.mode === 'collapsible' ? showAsFormValues(root) : null;
      },
      collect: function (node, root) {
        var radios = root.querySelectorAll('input[type="radio"]');
        var mode = 'list';
        var i;
        for (i = 0; i < radios.length; i++) { if (radios[i].checked) { mode = radios[i].value; } }
        var saved = savedShowAs(node);
        showFields(node, root, mode, saved, false);
        if (showFoldWarning(node, root, mode)) return;
        if (root.lgStoredFoldForm && saved.mode === 'collapsible' && showAsFormValues(root) === root.lgStoredFoldForm) return;
        root.lgStoredFoldForm = null;
        var corner = field(root, 'corner').value;
        // A corner places the container; Pull up would move it a second time.
        if (corner) field(root, 'pull').value = '';
        var pull = field(root, 'pull').value;
        var dyn = node.props && node.props.dyn;
        if (!dyn && mode === 'list' && !pull && !corner) return;
        node.props = node.props || {};
        dyn = node.props.dyn = dyn || {};
        if (pull) dyn.pull_up = { step: pull };
        else delete dyn.pull_up;
        if (corner) dyn.corner = { at: corner };
        else delete dyn.corner;
        if (mode === 'steps') {
          var lineColour = field(root, 'steps_colour').value;
          dyn.steps = lineColour && lineColour !== 'border' ? { colour: lineColour } : {};
        } else delete dyn.steps;
        if (mode === 'ranked') {
          dyn.limit = dyn.limit || {};
          dyn.limit.ranked = true;
          if (field(root, 'colour_by_position').checked) dyn.limit.colour_by_position = true;
          else delete dyn.limit.colour_by_position;
          var answer = field(root, 'rank_order').value === 'tap' ? pickedAnswer(root) : '';
          if (answer) dyn.limit.tap_order = answer;
          else delete dyn.limit.tap_order;
          var rows = root.lgRankRows;
          var links = rows && rows.ready ? rowLinks(root) : (rows ? rows.links : {});
          if (answer && Object.keys(links).length) dyn.limit.tap_rows = links;
          else delete dyn.limit.tap_rows;
        } else if (dyn.limit && dyn.limit.ranked) {
          delete dyn.limit.ranked;
          delete dyn.limit.colour_by_position;
          delete dyn.limit.tap_order;
          delete dyn.limit.tap_rows;
          if (!Object.keys(dyn.limit).length) delete dyn.limit;
        }
        if (mode === 'over_picture') {
          var overValue = { picture: 'first' };
          var place = field(root, 'picture_place').value;
          var backing = field(root, 'picture_backing').value;
          if (place && place !== 'top') overValue.place = place;
          if (backing && backing !== 'none') overValue.backing = backing;
          dyn.over_picture = overValue;
        } else delete dyn.over_picture;
        if (mode === 'scratch') {
          var scratchValue = { cover: field(root, 'scratch_cover').value };
          var coverText = field(root, 'scratch_text').value;
          if (coverText.trim()) scratchValue.text = coverText;
          var revealPopup = field(root, 'scratch_popup').value;
          if (revealPopup) scratchValue.popup = revealPopup;
          if (field(root, 'scratch_hint').checked) scratchValue.hint = true;
          if (field(root, 'scratch_confetti').checked) scratchValue.confetti = true;
          dyn.scratch = scratchValue;
        } else delete dyn.scratch;
        if (mode === 'list' || mode === 'ranked' || mode === 'over_picture' || mode === 'steps' || mode === 'scratch') {
          delete dyn.show_as;
          return;
        }
        var value = saved.mode === mode ? saved : { mode: mode };
        if (mode === 'slides' && field(root, 'slide_move').value === 'scroll') {
          dyn.show_as = { mode: 'slides', scroll_s: Number(field(root, 'scroll_s').value) };
          return;
        }
        delete value.scroll_s;
        if (mode === 'collapsible') {
          var openTitle = field(root, 'open_title').value;
          if (openTitle.trim()) value.open_title = openTitle;
          else delete value.open_title;
        }
        function store(key, current, fallback) {
          if (current !== fallback || value[key] !== undefined) { value[key] = current; }
        }
        var flags = mode === 'slides' ? slideFlags : foldFlags;
        flags.forEach(function (key) { store(key, field(root, key).checked, false); });
        if (mode === 'slides') {
          var startWait = field(root, 'start_s').value;
          if (startWait && !field(root, 'peek').checked) value.start_s = Number(startWait);
          else delete value.start_s;
          var lastLabel = field(root, 'last_label').value;
          if (lastLabel) value.last_label = lastLabel;
          else delete value.last_label;
          var nav = field(root, 'nav').value;
          store('nav', nav, 'dots');
          store('autoplay_s', Number(field(root, 'autoplay_s').value), 0);
          var transition = field(root, 'transition').value;
          var changeTime = field(root, 'transition_s').value;
          if (transition) value.transition = transition;
          else delete value.transition;
          if (transition && changeTime) value.transition_s = Number(changeTime);
          else delete value.transition_s;
          var timeSelects = root.querySelector('[data-slide-times]').querySelectorAll('select');
          var times = [];
          for (i = 0; i < timeSelects.length; i++) { times.push(Number(timeSelects[i].value)); }
          while (times.length && times[times.length - 1] === 0) { times.pop(); }
          if (times.length) value.times = times;
          else delete value.times;
          if (nav === 'tabs') {
            var inputs = root.querySelector('[data-tab-labels]').querySelectorAll('input');
            var labels = [];
            for (i = 0; i < Math.min(inputs.length, maxLabels); i++) { labels.push(inputs[i].value); }
            var existing = value.labels ? value.labels.length : 0;
            while (labels.length > existing && labels[labels.length - 1] === '') { labels.pop(); }
            if (labels.length || value.labels) { value.labels = labels; }
          }
        }
        dyn.show_as = value;
      }
    });`,
};

const limit: DynInspectorGroup = {
  lane: "l3", key: "limit", target: { kind: "component", forTypes: L3_CONTAINER_TYPES },
  tab: "content", title: "Limits and reveal",
  html: () => `<div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-max">Show at most (items)</label>
    <input class="form-input" id="lg-l3-limit-max" type="number" min="1" max="50" step="1">
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-min">Show at least (fill with the first hidden items)</label>
    <select class="form-input" id="lg-l3-limit-min"><option value="">None</option>
      ${Array.from({ length: 50 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("")}</select>
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-reveal">Reveal items</label>
    <select class="form-input" id="lg-l3-limit-reveal">
      <option value="all">All at once</option><option value="one_by_one">One by one</option>
    </select>
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-gap">Gap between items (seconds)</label>
    <input class="form-input" id="lg-l3-limit-gap" type="number" min="0.1" max="5" step="any" value="0.4" disabled>
  </div>`,
  script: `
    function field(root, key) { return root.querySelector('#lg-l3-limit-' + key); }
    function gapField(root, oneByOne) {
      var gap = field(root, 'gap');
      gap.disabled = !oneByOne;
      return gap;
    }
    window.__LG_STUDIO_DYN__.group('limit', {
      populate: function (node, root) {
        var saved = (node.props && node.props.dyn && node.props.dyn.limit) || {};
        var oneByOne = saved.reveal === 'one_by_one';
        field(root, 'max').value = saved.max == null ? '' : String(saved.max);
        field(root, 'min').value = saved.min == null ? '' : String(saved.min);
        field(root, 'reveal').value = oneByOne ? 'one_by_one' : 'all';
        var gap = gapField(root, oneByOne);
        gap.value = saved.gap_s == null ? gap.getAttribute('value') : String(saved.gap_s);
      },
      collect: function (node, root) {
        var max = field(root, 'max').value;
        var min = field(root, 'min').value;
        var oneByOne = field(root, 'reveal').value === 'one_by_one';
        var gap = gapField(root, oneByOne);
        var dyn = node.props && node.props.dyn;
        if (max === '' && min === '' && !oneByOne && !(dyn && dyn.limit && dyn.limit.ranked)) {
          if (dyn) { delete dyn.limit; }
          return;
        }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        var value = node.props.dyn.limit || {};
        if (max === '') { delete value.max; } else { value.max = Number(max); }
        if (min === '') { delete value.min; } else { value.min = Number(min); }
        if (oneByOne) { value.reveal = 'one_by_one'; } else { delete value.reveal; }
        var seconds = Number(gap.value);
        if (oneByOne && gap.value !== '' && (seconds !== Number(gap.getAttribute('value')) || value.gap_s !== undefined)) {
          value.gap_s = seconds;
        } else {
          delete value.gap_s;
        }
        node.props.dyn.limit = value;
      }
    });`,
};

const stick: DynInspectorGroup = {
  lane: "l3", key: "stick", target: { kind: "component", forTypes: L3_STICK_TYPES },
  tab: "content", title: "Stick to screen",
  html: () => `<div role="radiogroup" aria-label="Stick to screen" class="studio-toolbar">
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="no" checked> No</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="top"> Top</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="bottom"> Bottom</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="bottom_after_first"> Bottom, after the first part scrolls away</label>
  </div>`,
  script: `
    window.__LG_STUDIO_DYN__.group('stick', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.stick;
        var to = saved && saved.to;
        if (to !== 'top' && to !== 'bottom' && to !== 'bottom_after_first') { to = 'no'; }
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        for (var i = 0; i < radios.length; i++) { radios[i].checked = radios[i].value === to; }
      },
      collect: function (node, root) {
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        for (var i = 0; i < radios.length; i++) {
          if (radios[i].checked && radios[i].value !== 'no') {
            node.props = node.props || {};
            node.props.dyn = node.props.dyn || {};
            node.props.dyn.stick = { to: radios[i].value };
            return;
          }
        }
        if (node.props && node.props.dyn) { delete node.props.dyn.stick; }
      }
    });`,
};

// T9 (d): the Card part tinted with a picked theme colour (light fill,
// stronger border); no colour keeps the theme's card. F4: Strength "Solid"
// fills it with the colour itself (Light tint is today's look, saved as nothing).
const cardColour: DynInspectorGroup = {
  lane: "l3", key: "card_colour", target: { kind: "component", forTypes: ["CardPanel"] },
  tab: "content", title: "Card colour",
  html: () => `${picked("card_colour", "Card colour", '<option value="">Theme card</option>' + choices(FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel))}
  ${picked("card_colour_strength", "Strength", '<option value="">Light tint</option><option value="solid">Solid</option>')}
  ${picked("card_colour_text", "Text colour on the card", '<option value="">Automatic</option>' + choices(FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel))}
  <p class="form-help">Light tint: a light tint of the picked theme colour fills the card and a stronger tint draws its border. Solid: the colour itself fills the card and its text takes the theme's matching text colour, or the text colour you pick (Solid only).</p>`,
  script: `
    window.__LG_STUDIO_DYN__.group('card_colour', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.card_colour;
        root.querySelector('#lg-l3-card_colour').value = (saved && saved.colour) || '';
        root.querySelector('#lg-l3-card_colour_strength').value = saved && saved.strength === 'solid' ? 'solid' : '';
        root.querySelector('#lg-l3-card_colour_text').value = (saved && saved.strength === 'solid' && saved.text) || '';
        // The text colour pick applies to a Solid card only, so it shows only then.
        root.querySelector('#lg-l3-card_colour_text').parentNode.hidden = !(saved && saved.strength === 'solid');
      },
      collect: function (node, root) {
        var colour = root.querySelector('#lg-l3-card_colour').value;
        var strength = root.querySelector('#lg-l3-card_colour_strength').value;
        var text = root.querySelector('#lg-l3-card_colour_text').value;
        root.querySelector('#lg-l3-card_colour_text').parentNode.hidden = strength !== 'solid';
        if (colour) {
          node.props = node.props || {};
          node.props.dyn = node.props.dyn || {};
          node.props.dyn.card_colour = strength === 'solid' ? { colour: colour, strength: 'solid' } : { colour: colour };
          if (strength === 'solid' && text) node.props.dyn.card_colour.text = text;
        } else if (node.props && node.props.dyn) { delete node.props.dyn.card_colour; }
      }
    });`,
};

export const containerGroups: DynInspectorGroup[] = [showAs, limit, stick, cardColour];
