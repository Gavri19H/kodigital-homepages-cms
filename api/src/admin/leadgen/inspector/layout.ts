// WI-37: how the inspector's rows sit, as the approved prototype draws them (studio-prototype.html, .segA): a choice of one
// is a joined row of buttons where its words fit on one row, otherwise a list in Studio; a unit stands beside its number; a row or a
// group with nothing in it is not shown, and the count-up numbers are there only while their switch is on.
// The part's own code decides what exists, this file only how it is laid out.
// An empty row that holds a closed window or form is out of the way, not gone: the page opens a window and sets the cursor in
// one step, before tidy() runs, and a cursor can't go into something that is not drawn.
export const inspectorLayoutStyles = `
[data-insp-root] :is([data-insp-empty]:not(:has(input, select, textarea, button, dialog, [role="dialog"])), [data-insp-off]) { display: none !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) { position: absolute !important; height: 0 !important; min-height: 0 !important; margin: 0 !important; border: 0 !important; padding: 0 !important; overflow: clip !important; visibility: hidden !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) :is(input, select, textarea, button, dialog, [role="dialog"]) { visibility: visible; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) summary *, [data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) > :is(.form-label, legend):not(:has(input, select, textarea)) * { visibility: hidden !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"])::details-content { content-visibility: visible; }
[data-insp-root] [data-insp-entry] [data-insp-form][data-insp-form] { display: flex; flex-wrap: wrap; gap: 4px; width: 100%; box-sizing: border-box; padding: 0; margin: 0; border: 0; background: none; }
[data-insp-root] [data-insp-entry] [data-insp-form][data-insp-form] > button { flex: none; margin: 0; border: 1px solid var(--insp-line); border-radius: 999px; padding: 2px 8px; font: 400 11px var(--insp-font); color: var(--insp-muted); background: #fff; }
[data-insp-root] [data-insp-entry] [data-insp-form="joined"][data-insp-form] { flex-wrap: nowrap; gap: 0; border: 1px solid #E1E6EE; border-radius: 7px; overflow: hidden; background: #fff; }
[data-insp-root] [data-insp-entry] [data-insp-form="joined"][data-insp-form] > button { flex: 1 1 auto; border: 0; border-radius: 0; padding: 5px 2px; font: 600 10.5px var(--insp-font); justify-content: center; text-align: center; white-space: nowrap; }
[data-insp-root] [data-insp-entry] [data-insp-form="joined"][data-insp-form] > button:not([hidden]) ~ button { border-left: 1px solid #EEF1F6; }
[data-insp-root] [data-insp-entry] [data-insp-form="joined"][data-insp-form] > button:focus-visible { outline-offset: -2px; }
[data-insp-root] [data-insp-entry] [data-insp-form][data-insp-form] > button[aria-pressed="true"] { background: var(--insp-navy); border-color: var(--insp-navy); color: #fff; opacity: 1; }
[data-insp-root] [data-insp-entry] :not([data-look-control]) > input[type="number"]:has(+ span:not([hidden])) { display: inline-block; width: 60%; vertical-align: middle; }
[data-insp-root] [data-insp-entry] input[type="number"] + span:not([hidden]) { display: inline; vertical-align: middle; margin: 0; }
[data-insp-root] [data-look-control="number"] { display: inline-block; white-space: nowrap; }
[data-insp-root] label:has(> input[type="radio"]) { display: inline-block; position: relative; margin: 0 4px 4px 0; border: 1px solid var(--insp-line); border-radius: 999px; padding: 2px 8px; font: 400 11px var(--insp-font); color: var(--insp-muted); background: #fff; cursor: pointer; }
[data-insp-root] label[hidden]:has(> input[type="radio"]) { display: none; }
[data-insp-root] [data-insp-entry] label > input[type="radio"] { appearance: none; position: absolute; width: 0; height: 0; min-width: 0; margin: 0; padding: 0; border: 0; opacity: 0; }
[data-insp-root] label:has(> input[type="radio"]:checked) { background: var(--insp-navy); border-color: var(--insp-navy); color: #fff; }
[data-insp-root] label:has(> input[type="radio"]:focus-visible) { outline: 2px solid var(--insp-navy); outline-offset: 1px; }
[data-insp-root] .lg-insp-group + .lg-insp-control { margin-top: 8px; }
[data-insp-root] td > button[aria-pressed] { white-space: nowrap; }
[data-insp-root] :is(button, label, legend, summary, th, .form-label) { overflow-wrap: normal; word-break: normal; hyphens: manual; }
`;

export const inspectorLayoutScript = `(function () {
  function start() {
    var root = document.querySelector('[data-insp-root]');
    if (!root || typeof MutationObserver !== 'function' || typeof ResizeObserver !== 'function') return;
    var pen = document.createElement('canvas').getContext('2d');
    var holds = 'button,input,select,textarea,a,img,svg,canvas,video,iframe';
    function gone(el) { return getComputedStyle(el).display === 'none'; }
    // Does the box hold anything besides its own heading? Works in a closed group too: only display is read.
    function filled(box) {
      return Array.prototype.some.call(box.childNodes, function (child) {
        if (child.nodeType === 3) return !!child.data.trim();
        if (child.nodeType !== 1 || child.matches('summary,script,style,template') || gone(child)) return false;
        // A label that holds its own field is not a heading. A help button in a heading doesn't count.
        if (child.matches('.form-label,legend') && child.parentElement === box && box.hasAttribute('data-insp-control') && !child.querySelector('input,select,textarea')) return false;
        return child.matches(holds) || filled(child);
      });
    }
    // Keep the original buttons as the only owners of values and events. A list
    // merely presses one of them, even when a widget redraws on every edit.
    function mirror(group, buttons, needed) {
      var select = group.inspList;
      if (!needed) {
        if (select) select.remove();
        group.inspList = null;
        return;
      }
      if (!select || select.parentElement !== group) {
        select = group.inspList = document.createElement('select');
        select.setAttribute('data-insp-list', '');
        var row = group.closest('[data-insp-control],[data-look-key]');
        var label = row && row.querySelector('.form-label,legend,span');
        select.setAttribute('aria-label', group.getAttribute('aria-label') || (label && label.textContent.trim()) || 'Choose');
        select.addEventListener('input', function (event) { event.stopPropagation(); });
        select.addEventListener('change', function (event) {
          event.stopPropagation();
          var button = select.inspButtons[select.selectedIndex];
          if (button && !button.disabled) button.click();
          tidy();
        });
        group.appendChild(select);
      }
      select.inspButtons = buttons;
      var words = buttons.map(function (item) {
        var word = choiceText(item);
        return Object.hasOwn(listNames, word) ? listNames[word] : word;
      });
      var key = JSON.stringify(words);
      if (key !== select.inspWords) {
        select.inspWords = key;
        select.textContent = '';
        words.forEach(function (word) { select.add(new Option(word, word)); });
      }
      var picked = -1;
      buttons.forEach(function (b, i) {
        if (select.options[i].disabled !== b.disabled) select.options[i].disabled = b.disabled;
        if (b.checked || b.getAttribute('aria-pressed') === 'true') picked = i;
      });
      if (select.selectedIndex !== picked) select.selectedIndex = picked;
    }
    var listNames = {
      'Shuffled for each visitor': 'Shuffle per visitor', 'Soft box in a theme colour': 'Soft theme box',
      'Custom (drag the edge)': 'Custom · drag edge', 'Yes (up to 3 in a row)': 'Yes · up to 3',
      'Keep side by side on phones': 'Also on phones', 'Street, then city · state · ZIP': 'Street, then locality',
      'Turn on the Continue button': 'Enable Continue', 'Move on to the next screen': 'Next screen'
    };
    function choiceText(item) {
      return item.getAttribute('data-insp-option') || (item.type === 'radio' ? item.parentElement : item).textContent.trim();
    }
    function shapeRadios(group) {
      var radios = Array.prototype.slice.call(group.querySelectorAll(':scope > label:not([hidden]) > input[type=radio]'));
      if (radios.length < 2) return;
      var captions = { tap: 'Tap', last_answer: 'After answer', timer: 'After time', visual: 'Chart ends', slides: 'Slides end' };
      radios.forEach(function (radio) {
        var text = radio.nextSibling;
        if (radio.getAttribute('data-l4') === 'move-on' && text && text.nodeType === 3 && captions[radio.value] && text.data.trim() !== captions[radio.value]) {
          text.data = captions[radio.value];
          radio.removeAttribute('aria-describedby');
        }
      });
      fit(group, radios);
    }
    function studioShape(group) {
      var list = Array.prototype.filter.call(group.children, function (b) {
        return b.matches('button[aria-pressed]:not([hidden],[data-look-desktop],[data-insp-action]:not([data-insp-option]))') &&
          (group.inspList ? b.style.display !== 'none' : !gone(b));
      });
      if (group.matches('[data-insp-several],[data-insp-widget-slot="r6-p12-2"],[data-insp-covers="part-story/style/shows-progress-with"],[data-insp-covers="part-story/action/visitor-can"]') ||
          list.map(choiceText).join('|') === 'Plans|Order summary|Payment') {
        if (!group.hasAttribute('data-studio-switches')) group.setAttribute('data-studio-switches', '');
        list.forEach(function (b) {
          if (b.getAttribute('role') !== 'switch') b.setAttribute('role', 'switch');
          if (b.getAttribute('aria-checked') !== b.getAttribute('aria-pressed')) b.setAttribute('aria-checked', b.getAttribute('aria-pressed'));
        });
        return;
      }
      if (list.length < 2) {
        mirror(group, list, false);
        group.removeAttribute('data-insp-form');
        return;
      }
      // Only the alternatives belong in the bar, never tools or fields alongside them.
      if (group.querySelector(':scope > :not(button,[data-insp-list])')) {
        if (!group.matches('.studio-segmented,[data-insp-widget-slot]')) return;
        var bar = document.createElement('div');
        list[0].before(bar);
        list.forEach(function (b) { bar.appendChild(b); });
        group = bar;
      }
      fit(group, list);
    }
    function fit(group, list) {
      var room = group.offsetWidth;
      if (!room) return;
      pen.font = '600 10.5px Inter, sans-serif';
      var need = list.reduce(function (sum, b) { return sum + Math.ceil(pen.measureText(choiceText(b)).width) + 5; }, 2);
      var form = list.length <= 5 && need <= room && !list.some(function (b) { return choiceText(b).trim().split(/\\s+/).length > 3; }) ? 'joined' : 'list';
      if (group.getAttribute('data-insp-form') !== form) group.setAttribute('data-insp-form', form);
      mirror(group, list, form === 'list');
    }
    function shape(group) {
      if (group.closest('[data-builder-studio] :is([data-insp-entry^="part-"],[data-insp-entry="section-settings"])')) return studioShape(group);
      var list = Array.prototype.filter.call(group.children, function (b) { return b.matches('button[aria-pressed]') && !gone(b); });
      // Picture tiles, and choices where several can be on, keep their own form.
      if (list.length < 2 || list.some(function (b) { return b.children.length; }) || group.closest('[data-insp-several]')) {
        group.removeAttribute('data-insp-form');
        group.inspShape = '';
        return;
      }
      var room = group.offsetWidth;
      if (!room) return;
      pen.font = '600 10.5px ' + getComputedStyle(list[0]).fontFamily;
      var need = list.reduce(function (sum, b) { return sum + pen.measureText(b.textContent.trim()).width + 8; }, 2);
      // Another script may answer every write in its rows (inspector/adapter.ts), so the same buttons are measured once.
      var same = [room, need].concat(list.map(function (b) { return b.textContent; })).join('|');
      if (group.inspShape === same) return;
      group.inspShape = same;
      group.setAttribute('data-insp-form', need <= room ? 'joined' : 'chips');
      if (group.scrollWidth > group.clientWidth) group.setAttribute('data-insp-form', 'chips'); // a word would be cut off
    }
    var countUp = '/animation/count-up-when-shown', itsRows = ['count-up-from', 'count-up-time', 'several-numbers', 'speed'];
    function hasSetting(tab) {
      // A closed disclosure still owns its fields. Ignore the tab's own hidden
      // state, and walk only as far as the tab when checking its children.
      return Array.prototype.some.call(tab.querySelectorAll('input:not([type=hidden]),textarea,select,button,[data-insp-rule-summary],[data-reqcond-sentence]'), function (el) {
        if (tab.tagName === 'DETAILS' && el.matches(':disabled')) return false;
        if (el.matches('[data-here-role]:disabled,[data-part-timing],[data-insp-view],.studio-timing-link') || el.closest('summary,[data-insp-pending],.form-help:not([data-reqcond-sentence])')) return false;
        for (; el && el !== tab; el = el.parentElement) if (el.hidden || el.hasAttribute('data-insp-empty') || gone(el)) return false;
        return true;
      });
    }
    function tidyTabs(entry) {
      var first, active;
      Array.prototype.forEach.call(entry.querySelectorAll('[data-insp-tab-btn]'), function (button) {
        var name = button.getAttribute('data-insp-tab-btn');
        var tab = entry.querySelector('[data-insp-tab="' + name + '"]');
        var show = tab && hasSetting(tab);
        if (button.hidden === !!show) button.hidden = !show;
        if (!show) return;
        if (!first) first = button;
        if (!tab.hidden) active = button;
      });
      if (!active && first) first.click();
    }
    // Leave the row itself in its list. Reorder, remove and collect all use that node.
    function compactRows(entry) {
      entry.querySelectorAll('[data-address-row],[data-grid-question-row],[data-r6-review]').forEach(function (row) {
        var box = row.querySelector(':scope > details[data-entry-fields]');
        if (!box) {
          box = document.createElement('details');
          box.setAttribute('data-entry-fields', '');
          box.open = !row.previousElementSibling;
          box.appendChild(document.createElement('summary'));
          var fields = document.createElement('div');
          while (row.firstChild) fields.appendChild(row.firstChild);
          box.appendChild(fields);
          row.appendChild(box);
        }
        var pick = row.querySelector('[data-address-field-kind],[data-grid-q-field=type]');
        var title = pick && pick.selectedOptions[0] ? pick.selectedOptions[0].textContent :
          'Review ' + (Number(row.getAttribute('data-r6-review')) + 1);
        if (box.firstChild.textContent !== title) box.firstChild.textContent = title;
      });
    }
    function studioRows(entry) {
      compactRows(entry);
      var head = entry.querySelector(':scope > .builder-group');
      if (head && !head.children.length && entry.dataset.inspEntry !== 'section-settings') {
        var title = document.createElement('b'), icon = document.createElement('span');
        title.textContent = head.textContent.replace(' inside a section', '');
        icon.textContent = title.textContent === 'Answers table' ? '▦' : '▣';
        icon.setAttribute('aria-hidden','true');
        head.replaceChildren(icon, title);
      }
      entry.querySelectorAll('fieldset:has(> label > [data-l2=media-place])').forEach(function (field) {
        var bar = document.createElement('div');
        bar.setAttribute('role', 'radiogroup');
        bar.setAttribute('aria-label', 'Place');
        field.querySelectorAll(':scope > label').forEach(function (label) { bar.appendChild(label); });
        field.appendChild(bar);
      });
      entry.querySelectorAll('.form-help:not(:has(*)),output:not(:has(*)),[data-r6p09-nudge]').forEach(function (note) {
        var words = note.textContent.trim();
        if (/^(px|items) /i.test(words) && note.matches('.form-help')) note.textContent = words.split(' ')[0];
        else if (/^No question part:/.test(words)) note.textContent = 'Buttons only close this pop-up';
        else if (/^Moved [-0-9]+ px/.test(words)) note.textContent = 'Offset ' + words.match(/-?[0-9]+/g).join(' × ') + ' px';
        else if (note.matches('[data-m04-height-note]') && /^[0-9]+ px[.]/.test(words)) note.textContent = words.split('.')[0];
        else if (words === 'Parts with their own look keep it.') note.textContent = 'Custom looks stay';
        var prose = note.matches('.form-help:not([role=alert],[role=status],[data-reqcond-sentence],[data-insp-rule-summary])') &&
          note.textContent.trim().split(/\\s+/).length > 6;
        note.toggleAttribute('data-studio-explanation', prose);
      });
      entry.querySelectorAll('button:not([aria-pressed]),a,[data-studio-colour] option').forEach(function (el) {
        if (el.children.length || el.hasAttribute('data-insp-option')) return;
        var words = el.textContent.trim();
        var names = { 'Use for whole funnel':'Use for funnel', 'Reset to theme':'Use theme',
          'Open in outline':'Outline', 'Move to the right column':'Move right', 'Move to the left column':'Move left',
          'Create with AI':'AI image', 'Pick from saved reviews':'Saved reviews', 'Save these for other funnels':'Save set', 'Funnel layout':'Layout', 'Auction rules':'Rules',
          'Follows the theme':'Theme' };
        var short = /^[←→↑↓] 4 px$/.test(words) ? words[0] : Object.hasOwn(names, words) && names[words];
        if (!short) return;
        if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', el.value);
        if (el.hasAttribute('data-insp-action')) el.setAttribute('data-studio-caption', words);
        if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', words);
        el.textContent = short;
      });
    }
    function tidy() {
      var entry = root.querySelector('[data-insp-entry]:not([hidden])');
      if (!entry) return;
      var id = entry.getAttribute('data-insp-entry');
      var studio = entry.closest('[data-builder-studio]') && (id.indexOf('part-') === 0 || id === 'section-settings');
      if (studio) studioRows(entry);
      var toggle = entry.querySelector('[data-insp-control="' + id + countUp + '"] input[type="checkbox"]');
      if (toggle) itsRows.forEach(function (key) {
        var row = entry.querySelector('[data-insp-control="' + id + '/animation/' + key + '"]');
        if (row) row.toggleAttribute('data-insp-off', !toggle.checked);
      });
      new Set(Array.prototype.map.call(entry.querySelectorAll('button[aria-pressed]'), function (b) { return b.parentElement; })).forEach(shape);
      // Inner boxes first: a group whose rows are all empty is empty too.
      // The Screen timeline row is only the heading of the bars drawn below it (studio/section-view.ts).
      Array.prototype.slice.call(entry.querySelectorAll('[data-insp-control]:not([data-insp-control$="/screen-timeline-read-only"]),.lg-insp-group')).reverse().forEach(function (box) {
        box.toggleAttribute('data-insp-empty', !filled(box));
      });
      if (studio) {
        Array.from(entry.querySelectorAll('details[data-insp-group],details[data-part-fold]')).reverse().forEach(function (group) {
          var empty = !hasSetting(group) && !group.querySelector('a[href], [data-insp-view]');
          if (group.hasAttribute('data-studio-blank') !== empty) {
            group.toggleAttribute('data-studio-blank', empty);
            for (var parent = group.parentElement; parent !== entry; parent = parent.parentElement) {
              if (parent.matches('.lg-insp-group')) parent.toggleAttribute('data-insp-empty', !filled(parent));
            }
          }
        });
        Array.prototype.forEach.call(entry.querySelectorAll('[role=radiogroup]'), shapeRadios);
        if (id !== 'section-settings') tidyTabs(entry);
      }
    }
    // Both run before the page is painted, so nothing is seen moving.
    new MutationObserver(tidy).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'style', 'aria-pressed', 'disabled'] });
    new ResizeObserver(tidy).observe(root);
    root.addEventListener('change', tidy);
    var inspector = window.__LG_INSPECTOR__;
    if (inspector && inspector.on) inspector.on('populate', tidy);
    tidy();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());`;
