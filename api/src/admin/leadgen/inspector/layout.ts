// WI-37: how the inspector's rows sit, as the approved prototype draws them (studio-prototype.html, .segA): a choice of one
// is a joined row of buttons where its words fit on one row, otherwise chips; a unit stands beside its number; a row or a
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
    function shape(group) {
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
    }
    // Both run before the page is painted, so nothing is seen moving.
    new MutationObserver(tidy).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'style'] });
    new ResizeObserver(tidy).observe(root);
    root.addEventListener('change', tidy);
    var inspector = window.__LG_INSPECTOR__;
    if (inspector && inspector.on) inspector.on('populate', tidy);
    tidy();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());`;
