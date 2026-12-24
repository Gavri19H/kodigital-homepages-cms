import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import { KEYS_6A } from "../../../../public/leadgen/dynamic/keys/6a";
import {
  L3_CONTAINER_TYPES, L3_STICK_TYPES, SCROLL_TIMES, SLIDE_CHANGE_TIMES, SLIDE_START_TIMES, SLIDE_TIMES, showAsOption,
} from "../../../../public/leadgen/dynamic/l3/options";
import { withPopupName } from "../../popup-name";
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

// options.ts:421–449 checks field presence when changing modes. Use its save rule for the
// classic fields and registered extensions, including settings this inspector cannot edit.
function fieldsForMode(base: { mode: string; scroll_s?: number }): string[] {
  const prefix = "props.dyn.show_as.";
  const fields = new Set([
    "nav", "peek", "autoplay_s", "labels", "continue_through", "last_label", "times", "transition", "transition_s", "start_s",
    "first_open", "single_open", "open_title", ...KEYS_6A.filter(key => key.path.startsWith(prefix)).map(key => key.path.slice(prefix.length)),
  ]);
  return [...Object.keys(base), ...[...fields].filter(field =>
    !showAsOption.validate({ ...base, [field]: undefined }, { type: "Stack" }).length)];
}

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
    <div data-fold-items>
      <div class="table-wrapper">
        <table class="table"><caption>Items</caption>
          <thead><tr><th scope="col">Title</th><th scope="col">Opens to</th><th scope="col" aria-label="Item actions"></th></tr></thead>
          <tbody data-fold-rows></tbody>
        </table>
      </div>
      <button type="button" class="btn btn-sm btn-outline" data-fold-add>+ Add item</button>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-fold-pairs">Question / answer pairs</label>
        <textarea class="form-input" id="lg-l3-fold-pairs" rows="3" aria-describedby="lg-l3-fold-format"></textarea>
        <p class="form-help" id="lg-l3-fold-format">Separate the question and answer with a tab or " | " on each line.
          Or put the question on the first line and the answer below, with a blank line between pairs.</p>
        <button type="button" class="btn btn-sm btn-outline" data-fold-paste>Paste question / answer pairs</button>
        <p class="form-help" role="status" data-fold-status></p>
      </div>
    </div>
    <div data-fold-options>
      ${checkbox("first_open", "First item starts open")}
      ${checkbox("single_open", "Only one open at a time")}
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-open_title">Title while open</label>
        <input class="form-input" id="lg-l3-open_title" type="text" maxlength="80" placeholder="Keep the title">
      </div>
    </div>
  </div>`,
  script: `
    var slideFlags = ['peek', 'continue_through'];
    var foldFlags = ['first_open', 'single_open'];
    var foldTitleTypes = ['TextBlock', 'QuestionHeadline', 'Subheadline'];
    var maxLabels = 12;
    var maxTimes = 50;
    var compatibleFields = ${JSON.stringify({
      step: fieldsForMode({ mode: "slides" }), scroll: fieldsForMode({ mode: "slides", scroll_s: SCROLL_TIMES[0] }),
      collapsible: fieldsForMode({ mode: "collapsible" }),
    })};
    var itemsControl = 'part-foldout/content/items';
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
    function showFoldWarning(node, root, mode, populate) {
      var missingItems = mode === 'collapsible' && !(node.children || []).some(isFoldableItem);
      var panel = root.querySelector('[data-collapsible-settings]');
      if (mode === 'collapsible' && (populate || panel.hidden)) drawFoldItems(node, root);
      root.querySelector('[data-fold-note]').hidden = !missingItems;
      panel.hidden = mode !== 'collapsible';
      root.querySelector('[data-fold-options]').hidden = missingItems;
      return missingItems;
    }

    function foldText(part) {
      if (!part) return '';
      if (part.bind) {
        var canonical = stripInputFor(part.bind);
        return canonical ? canonical.value : '';
      }
      return (part.props && part.props.text) || '';
    }
    function foldNode(root, part) {
      // Saving can replace the selected node and its children while the same table stays open.
      if (root.getAttribute('data-insp-covers') !== itemsControl || !part.question_id || typeof findRef !== 'function') return part;
      var ref = findRef(part.question_id);
      return ref && ref.node;
    }
    function foldChanged(root) {
      if (root.getAttribute('data-insp-covers') === itemsControl) window.__LG_INSPECTOR__.onInput(itemsControl);
      afterModelChange();
    }
    function foldCell(root, row, part, label, editable) {
      var cell = document.createElement('td');
      row.appendChild(cell);
      if (!part || !editable || part.bind) {
        cell.textContent = foldText(part);
        return cell;
      }
      var input = document.createElement('textarea');
      input.setAttribute('aria-label', label);
      input.setAttribute('rows', '1');
      input.setAttribute('cols', '8');
      input.className = 'form-input';
      var hadProps = !!part.props;
      var original = part.props && part.props.text;
      input.value = foldText(part);
      var displayed = input.value;
      function edit() {
        var target = foldNode(root, part);
        if (!target || target.bind) return;
        var value = input.value === displayed ? original : input.value;
        if (value === (target.props && target.props.text)) return;
        if (value === undefined) {
          delete target.props.text;
          if (!hadProps && !Object.keys(target.props).length) delete target.props;
        } else {
          target.props = target.props || {};
          target.props.text = value;
        }
        foldChanged(root);
      }
      input.addEventListener('input', edit);
      input.addEventListener('change', edit);
      cell.appendChild(input);
      return cell;
    }
    function drawFoldItems(node, root) {
      var rows = root.querySelector('[data-fold-rows]');
      rows.textContent = '';
      (node.children || []).forEach(function (item, index) {
        // The visitor searches descendants of each direct child in document order (collapsible.ts:150-153).
        var parts = [];
        function visit(part) {
          parts.push(part);
          (part.children || []).forEach(visit);
        }
        (item.children || []).forEach(visit);
        var title = parts.filter(function (part) { return foldTitleTypes.indexOf(part.type) !== -1; })[0];
        var simple = title && title === parts[0] &&
          (parts.length === 1 || (parts.length === 2 && parts[1].type === 'TextBlock'));
        var row = document.createElement('tr');
        foldCell(root, row, title, 'Title ' + (index + 1), simple);
        var body = foldCell(root, row, simple ? parts[1] : null, 'Opens to ' + (index + 1), simple);
        if (!simple) {
          var count = parts.length - (title ? 1 : 0);
          if (!parts.length && ${JSON.stringify(L3_CONTAINER_TYPES)}.indexOf(item.type) === -1) count = 1;
          body.textContent = '(' + count + (count === 1 ? ' part)' : ' parts)');
        }
        var actions = document.createElement('td');
        var remove = document.createElement('button');
        remove.setAttribute('type', 'button');
        remove.setAttribute('aria-label', 'Remove item ' + (index + 1));
        remove.className = 'btn btn-sm btn-outline';
        remove.textContent = 'Remove';
        remove.addEventListener('click', function () {
          var current = foldNode(root, node);
          if (!current || foldNode(root, root.lgFoldNode) !== current) return;
          var at = (current.children || []).indexOf(foldNode(root, item));
          if (at < 0 || !window.confirm('Remove this Fold-out item and its parts?')) return;
          current.children.splice(at, 1);
          drawFoldItems(current, root);
          if (root.getAttribute('data-insp-covers') !== itemsControl) showFoldWarning(current, root, 'collapsible');
          foldChanged(root);
        });
        actions.appendChild(remove);
        row.appendChild(actions);
        rows.appendChild(row);
      });
    }
    function foldPairs(text) {
      var pairs = [];
      var normalized = text.replace(/\\r\\n?/g, '\\n').replace(/^(?:[ \\t]*\\n)+|(?:\\n[ \\t]*)+$/g, '');
      var blocks = normalized.split(/\\n(?:[ \\t]*\\n)+/);
      function pair(title, answer, source) {
        if (!title.trim() || !answer.trim()) return false;
        pairs.push({ title: title.trim(), answer: answer.trim(), source: source });
        return true;
      }
      var valid = blocks.every(function (block) {
        var lines = block.split('\\n');
        if (!block.trim()) return true;
        if (!/\\t| \\| /.test(lines[0])) return pair(lines[0], lines.slice(1).join('\\n'), block);
        return lines.every(function (line) {
          var separator = line.indexOf('\\t') >= 0 ? '\\t' : ' | ';
          var at = line.indexOf(separator);
          return at >= 0 && pair(line.slice(0, at), line.slice(at + separator.length), line);
        });
      });
      return valid ? pairs : [];
    }
    function addFoldItems(root, pairs) {
      var node = foldNode(root, root.lgFoldNode);
      if (!node) return 0;
      var count = 0;
      var hadChildren = node.children !== undefined;
      for (; node.question_id && count < pairs.length; count++) {
        var item = addComponentAt('Stack', node.question_id, null, ['TextBlock', 'TextBlock']);
        if (!item) {
          // The island initializes children before its depth check.
          if (!hadChildren && node.children && !node.children.length) delete node.children;
          break;
        }
        var title = item.children[0].props;
        var answer = item.children[1].props;
        title.role = 'heading';
        title.text = pairs[count].title;
        answer.role = 'body';
        answer.text = pairs[count].answer;
      }
      if (count) {
        // A previously empty container can now pass the Collapsible guard.
        collectShowAs(node, root);
        drawFoldItems(node, root);
        foldChanged(root);
      }
      root.querySelector('[data-fold-status]').textContent = count < pairs.length
        ? 'Could not add the next item in this container.' : '';
      return count;
    }
    function mountFoldItems(root) {
      var editor = root.querySelector('[data-fold-items]');
      // Draft paste text and cell edits have their own handlers. The group collector owns only props.
      function stop(event) { event.stopPropagation(); }
      editor.addEventListener('input', stop);
      editor.addEventListener('change', stop);
      root.querySelector('[data-fold-add]').addEventListener('click', function () {
        if (addFoldItems(root, [{ title: 'Question', answer: 'Answer' }])) {
          var rows = root.querySelector('[data-fold-rows]').children;
          rows[rows.length - 1].querySelector('textarea').focus();
        }
      });
      root.querySelector('[data-fold-paste]').addEventListener('click', function () {
        var draft = field(root, 'fold-pairs');
        var pairs = foldPairs(draft.value);
        if (!pairs.length) {
          root.querySelector('[data-fold-status]').textContent = 'Enter a question and an answer for each item.';
          return;
        }
        var added = addFoldItems(root, pairs);
        if (added) draft.value = pairs.slice(added).map(function (pair) { return pair.source; }).join('\\n\\n');
      });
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
          inputs[i].lgLoadedLabel = labels[i];
          inputs[i].lgShownLabel = inputs[i].value;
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
      var links = Object.assign(Object.create(null), root.lgRankRows && root.lgRankRows.links);
      var selects = root.querySelector('[data-rank-row-list]').querySelectorAll('select');
      for (var i = 0; i < selects.length; i++) {
        var select = selects[i];
        if (select.value === select.lgShownOption) continue;
        var id = select.getAttribute('data-rank-row');
        if (select.value) links[id] = select.value;
        else delete links[id];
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
          selects[s].lgShownOption = selects[s].value;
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

    function populateShowAs(node, root) {
      if (root.getAttribute('data-insp-covers') === itemsControl) {
        // Items uses the Studio's child insertion, depth checks, confirmation and Undo.
        // The adapter supplies a scratch record. Its collect must read the same children the table edited.
        var owner = Object.assign({}, node);
        owner = foldNode(root, owner) || owner;
        if (!root.lgFoldNode) {
          var editor = root.querySelector('[data-fold-items]');
          Array.prototype.forEach.call(root.children, function (child) { child.hidden = true; });
          root.appendChild(editor);
          mountFoldItems(root);
        }
        if (!root.lgFoldNode || root.lgFoldNode.question_id !== owner.question_id) {
          field(root, 'fold-pairs').value = '';
          root.querySelector('[data-fold-status]').textContent = '';
        }
        root.lgFoldNode = owner;
        drawFoldItems(owner, root);
        return;
      }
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
        mountFoldItems(root);
        root.querySelector('[role="radiogroup"]').addEventListener('change', function (event) {
          showFoldWarning(root.lgFoldNode, root, event.target.value);
        });
      }
      if (root.lgFoldNode !== node) {
        field(root, 'fold-pairs').value = '';
        root.querySelector('[data-fold-status]').textContent = '';
      }
      root.lgFoldNode = node;
      showFoldWarning(node, root, mode, true);
      field(root, 'nav').value = saved.nav || 'dots';
      field(root, 'autoplay_s').value = String(saved.autoplay_s == null ? 0 : saved.autoplay_s);
      slideFlags.concat(foldFlags).forEach(function (key) { field(root, key).checked = saved[key] === true; });
      showFields(node, root, mode, saved, true);
      root.lgShowMode = mode;
      var initial = root.lgInitialSettings = { showAs: Object.assign({}, saved), stored: {} };
      initial.shown = root.lgShownSettings = readShowSettings(root, mode);
      Object.keys(initial.shown).forEach(function (key) { initial.stored[key] = Object.assign({}, dyn[key]); });
    }

    // Read only the settings represented by the controls. A missing choice, an explicit default
    // and an absent field can look identical. Their stored values must survive an owner switch.
    function readShowSettings(root, mode) {
      var dyn = {};
      var pull = field(root, 'pull').value;
      var corner = field(root, 'corner').value;
      if (pull) dyn.pull_up = { step: pull };
      if (corner) dyn.corner = { at: corner };
      if (mode === 'steps') {
        var lineColour = field(root, 'steps_colour').value;
        dyn.steps = lineColour && lineColour !== 'border' ? { colour: lineColour } : {};
      }
      if (mode === 'ranked') {
        dyn.limit = { ranked: true };
        if (field(root, 'colour_by_position').checked) dyn.limit.colour_by_position = true;
        var answer = field(root, 'rank_order').value === 'tap' ? pickedAnswer(root) : '';
        if (answer) dyn.limit.tap_order = answer;
        var rows = root.lgRankRows;
        var links = rows && rows.ready ? rowLinks(root) : (rows ? rows.links : {});
        if (answer && Object.keys(links).length) dyn.limit.tap_rows = links;
      }
      if (mode === 'over_picture') {
        var overValue = { picture: 'first' };
        var place = field(root, 'picture_place').value;
        var backing = field(root, 'picture_backing').value;
        if (place && place !== 'top') overValue.place = place;
        if (backing && backing !== 'none') overValue.backing = backing;
        dyn.over_picture = overValue;
      }
      if (mode === 'scratch') {
        var scratchValue = { cover: field(root, 'scratch_cover').value };
        var coverText = field(root, 'scratch_text').value;
        if (coverText.trim()) scratchValue.text = coverText;
        var revealPopup = field(root, 'scratch_popup').value;
        if (revealPopup) scratchValue.popup = revealPopup;
        if (field(root, 'scratch_hint').checked) scratchValue.hint = true;
        if (field(root, 'scratch_confetti').checked) scratchValue.confetti = true;
        dyn.scratch = scratchValue;
      }
      if (mode !== 'slides' && mode !== 'collapsible') return dyn;
      var original = root.lgInitialSettings.showAs;
      var saved = original.mode === mode ? original : {};
      var value = dyn.show_as = { mode: mode };
      if (mode === 'slides' && field(root, 'slide_move').value === 'scroll') {
        value.scroll_s = Number(field(root, 'scroll_s').value);
        return dyn;
      }
      if (mode === 'collapsible') {
        var openTitle = field(root, 'open_title').value;
        if (openTitle.trim()) value.open_title = openTitle;
      }
      function store(key, current, fallback) {
        if (current !== fallback || saved[key] !== undefined) { value[key] = current; }
      }
      var flags = mode === 'slides' ? slideFlags : foldFlags;
      flags.forEach(function (key) { store(key, field(root, key).checked, false); });
      if (mode === 'slides') {
        var startWait = field(root, 'start_s').value;
        if (startWait && !field(root, 'peek').checked) value.start_s = Number(startWait);
        var lastLabel = field(root, 'last_label').value;
        if (lastLabel) value.last_label = lastLabel;
        var nav = field(root, 'nav').value;
        store('nav', nav, 'dots');
        store('autoplay_s', Number(field(root, 'autoplay_s').value), 0);
        var transition = field(root, 'transition').value;
        var changeTime = field(root, 'transition_s').value;
        if (transition) value.transition = transition;
        if (transition && changeTime) value.transition_s = Number(changeTime);
        var timeSelects = root.querySelector('[data-slide-times]').querySelectorAll('select');
        var times = Array.isArray(saved.times) ? saved.times.slice() : [];
        var keptLength = times[times.length - 1] === 0 ? times.length : 0;
        var i;
        for (i = 0; i < timeSelects.length; i++) {
          var seconds = timeSelects[i].value;
          if (times[i] === undefined || (seconds && String(times[i]) !== seconds)) times[i] = Number(seconds);
        }
        while (times.length > keptLength && times[times.length - 1] === 0) { times.pop(); }
        if (times.length) value.times = times;
        if (nav === 'tabs') {
          var inputs = root.querySelector('[data-tab-labels]').querySelectorAll('input');
          var labels = Array.isArray(saved.labels) ? saved.labels.slice() : [];
          var existing = labels.length;
          for (i = 0; i < Math.min(inputs.length, maxLabels); i++) {
            var input = inputs[i];
            labels[i] = input.value === input.lgShownLabel && input.lgLoadedLabel !== undefined ? input.lgLoadedLabel : input.value;
          }
          while (labels.length > existing && labels[labels.length - 1] === '') { labels.pop(); }
          if (labels.length || saved.labels) value.labels = labels;
        } else {
          var stored = savedShowAs(root.lgFoldNode);
          if (stored.mode === 'slides' && stored.labels) value.labels = stored.labels;
        }
      }
      return dyn;
    }

    function collectShowAs(node, root) {
      if (root.getAttribute('data-insp-covers') === itemsControl) {
        var owner = foldNode(root, root.lgFoldNode);
        if (owner && owner.children === undefined) delete node.children;
        else if (owner) node.children = owner.children;
        return;
      }
      var picked = root.querySelectorAll('input[type="radio"]');
      var mode = root.lgShowMode;
      for (var i = 0; i < picked.length; i++) { if (picked[i].checked) mode = picked[i].value; }
      showFields(node, root, mode, savedShowAs(node), false);
      if (showFoldWarning(node, root, mode)) return;
      var before = Object.assign({}, root.lgShownSettings);
      var corner = field(root, 'corner').value;
      // A newly picked corner replaces Pull up. Merely opening an old record does not repair it.
      if (corner && (corner !== (before.corner || {}).at || field(root, 'pull').value !== ((before.pull_up || {}).step || ''))) {
        field(root, 'pull').value = '';
      }
      var after = readShowSettings(root, mode);
      var dyn = (node.props && node.props.dyn) || {};
      if (mode !== root.lgShowMode) {
        // An explicit mode switch also turns off conflicting modes in older records.
        ['show_as', 'steps', 'over_picture', 'scratch'].forEach(function (key) {
          if (!after[key] && dyn[key]) before[key] = dyn[key];
        });
        if (!after.limit && dyn.limit && dyn.limit.ranked) before.limit = { ranked: true };
      }
      Object.keys(Object.assign({}, before, after)).forEach(function (key) {
        var old = before[key];
        var next = after[key];
        if (JSON.stringify(old) === JSON.stringify(next)) return;
        var stored = dyn[key] || {};
        if (!next) {
          if (key === 'limit') {
            ['ranked', 'colour_by_position', 'tap_order', 'tap_rows'].forEach(function (fieldKey) { delete stored[fieldKey]; });
            if (Object.keys(stored).length) return;
          }
          delete dyn[key];
          return;
        }
        var initial = root.lgInitialSettings;
        var shown = initial.shown[key];
        var originalMode = shown && shown.mode === next.mode && ('scroll_s' in shown) === ('scroll_s' in next);
        var changedMode = key === 'show_as' && (stored.mode !== next.mode || (old && ('scroll_s' in old) !== ('scroll_s' in next)));
        if (changedMode) {
          var allowed = compatibleFields[next.mode === 'slides' ? ('scroll_s' in next ? 'scroll' : 'step') : next.mode];
          stored = Object.assign({}, originalMode ? initial.stored[key] : {}, stored);
          Object.keys(stored).forEach(function (name) {
            if (allowed.indexOf(name) === -1) delete stored[name];
          });
          old = undefined;
        } else if (!dyn[key]) {
          stored = Object.assign({}, originalMode ? initial.stored[key] : {});
          old = undefined;
        } else if (key === 'show_as') {
          stored = Object.assign({}, stored);
        }
        Object.keys(Object.assign({}, old, next)).forEach(function (fieldKey) {
          var value = next[fieldKey];
          if (old && JSON.stringify(old[fieldKey]) === JSON.stringify(value)) return;
          // A newly revealed input has not been edited. Another inspector may already have
          // saved its value, including trailing zero times that look like the default.
          if (changedMode && fieldKey !== 'mode' && dyn[key] && Object.prototype.hasOwnProperty.call(dyn[key], fieldKey) &&
              !(before[key] && Object.prototype.hasOwnProperty.call(before[key], fieldKey))) return;
          // Restoring the loaded display also restores an explicit default or missing key.
          if (originalMode && JSON.stringify(shown[fieldKey]) === JSON.stringify(value)) value = initial.stored[key][fieldKey];
          if (value === undefined) delete stored[fieldKey];
          else stored[fieldKey] = value;
        });
        dyn[key] = stored;
      });
      if (Object.keys(dyn).length && !(node.props && node.props.dyn)) {
        node.props = node.props || {};
        node.props.dyn = dyn;
      }
      root.lgShowMode = mode;
      root.lgShownSettings = after;
    }

    window.__LG_STUDIO_DYN__.group('show_as', { populate: populateShowAs, collect: collectShowAs });

    // The inspector starts immediately after the groups in the Studio island. Its catalogue
    // rows share the save rules at options.ts:443-448,477-480 with the classic slide controls.
    var slidesPanel = document.querySelector('[data-insp-entry="part-slides"]');
    if (slidesPanel) Promise.resolve().then(function () {
      var inspector = window.__LG_INSPECTOR__;
      if (!inspector || !inspector.studio || typeof inspector.studio.selected !== 'function') return;
      function showSteppedFields() {
        if (slidesPanel.hidden) return;
        var node = inspector.studio.selected();
        if (!node) return;
        var slides = savedShowAs(node);
        ['content/tab-labels-when-moving-with-tabs', 'content/continue-label-on-the-last-slide',
          'style/move-between-slides-with', 'style/next-slide-peeks-in', 'animation/auto-play-every',
          'action/continue-goes-through-the-slides-first'].forEach(function (id) {
          var control = slidesPanel.querySelector('[data-insp-control="part-slides/' + id + '"]');
          if (control) control.hidden = !!slides.scroll_s || (id === 'style/next-slide-peeks-in' && !!slides.start_s);
        });
      }
      inspector.on('populate', showSteppedFields);
      showSteppedFields();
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
  lane: "l3", key: "stick", target: { kind: "component", forTypes: [...L3_STICK_TYPES, "Timer"] },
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
        var timer = node.type === 'Timer' && root.getAttribute('data-insp-covers') === 'part-timer/style/position';
        var custom = timer && saved !== undefined && to !== 'top' && to !== 'bottom';
        if (to !== 'top' && to !== 'bottom' && to !== 'bottom_after_first') { to = 'no'; }
        root.lgStickShown = custom ? 'custom' : to;
        root.lgStickSaved = saved;
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        var captions = { no: 'In place', top: 'Stuck to the top', bottom: 'Stuck to the bottom', bottom_after_first: 'Custom (kept)' };
        for (var i = 0; i < radios.length; i++) {
          var radio = radios[i];
          radio.checked = radio.value === to;
          if (!timer) continue;
          var label = radio.parentNode;
          label.textContent = '';
          label.appendChild(radio);
          label.appendChild(document.createTextNode(' ' + captions[radio.value]));
          radio.disabled = radio.value === 'bottom_after_first';
          label.hidden = radio.disabled && !custom;
          if (custom) radio.checked = radio.disabled;
        }
      },
      collect: function (node, root) {
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        for (var i = 0; i < radios.length; i++) {
          if (!radios[i].checked || radios[i].disabled) continue;
          var to = radios[i].value;
          if (to === root.lgStickShown) return;
          if (to === 'no') {
            if (node.props && node.props.dyn) delete node.props.dyn.stick;
          } else {
            node.props = node.props || {};
            node.props.dyn = node.props.dyn || {};
            node.props.dyn.stick = Object.assign({}, node.props.dyn.stick || root.lgStickSaved, { to: to });
          }
          root.lgStickShown = to;
          return;
        }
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

// The classic Studio keeps its bytes; the full editor also names a saved pop-up that is not in its list.
const keptPopup = "        kept.textContent = 'Saved pop-up';";
const named = [showAs, limit].find(group => group.script.includes(keptPopup))!;
named.v2Script = withPopupName(named.script, keptPopup,
  keptPopup + "\n        lgPopupName(selected, function (name, gone) { kept.textContent = (gone ? '' : 'Open pop-up: ') + name; });");

export const containerGroups: DynInspectorGroup[] = [showAs, limit, stick, cardColour];
