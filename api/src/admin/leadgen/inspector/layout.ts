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
      var words = buttons.map(choiceText);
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
    function choiceText(item) {
      return (item.type === 'radio' ? item.parentElement : item).textContent.trim();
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
        return b.matches('button[aria-pressed]:not([hidden],[data-look-desktop],[data-insp-action])') &&
          (group.inspList ? b.style.display !== 'none' : !gone(b));
      });
      if (list.length < 2 || list.some(function (b) { return b.children.length; }) || group.closest('[data-insp-several]')) {
        mirror(group, list, false);
        group.removeAttribute('data-insp-form');
        return;
      }
      // Only the alternatives belong in the bar, never tools or fields alongside them.
      if (group.querySelector(':scope > :not(button,[data-insp-list])')) return;
      fit(group, list);
    }
    function fit(group, list) {
      var room = group.offsetWidth;
      if (!room) return;
      pen.font = '600 10.5px Inter, sans-serif';
      var need = list.reduce(function (sum, b) { return sum + Math.ceil(pen.measureText(choiceText(b)).width) + 5; }, 2);
      var form = list.length <= 5 && need <= room ? 'joined' : 'list';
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
        if (el.matches('[data-here-role]:disabled,[data-part-timing],[data-insp-view],.studio-timing-link') || el.closest('summary,[data-insp-empty],[data-insp-pending],.form-help:not([data-reqcond-sentence])')) return false;
        for (; el && el !== tab; el = el.parentElement) if (el.hidden || gone(el)) return false;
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
    function tidy() {
      var entry = root.querySelector('[data-insp-entry]:not([hidden])');
      if (!entry) return;
      var id = entry.getAttribute('data-insp-entry');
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
      if (entry.closest('[data-builder-studio]') && (id.indexOf('part-') === 0 || id === 'section-settings')) {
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
