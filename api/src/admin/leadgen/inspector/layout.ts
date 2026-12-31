import { VALUE_NAME_SCRIPT } from "../dynamic/value-names";
import { ATTACH_POPUP_NOTE } from "../dynamic/l2/popup-notes";
import { partCaptions } from "./part-captions";

// WI-37: how the inspector's rows sit, as the approved prototype draws them (studio-prototype.html, .segA): a choice of one
// is a joined row of buttons where its words fit on one row, otherwise a list in Studio; a unit stands beside its number; a row or a
// group with nothing in it is not shown, and the count-up numbers are there only while their switch is on.
// The part's own code decides what exists, this file only how it is laid out.
// An empty row that holds a closed window or form is out of the way, not gone: the page opens a window and sets the cursor in
// one step, before tidy() runs, and a cursor can't go into something that is not drawn.
// The bar of choices: its look and its script, shared with New product offer (dynamic/l8/offer-look.ts).
export const choiceBarStyles = (scope: string): string => `${scope} [data-insp-form][data-insp-form] { display: flex; flex-wrap: wrap; gap: 4px; width: 100%; box-sizing: border-box; padding: 0; margin: 0; border: 0; background: none; }
${scope} [data-insp-form][data-insp-form] > button { flex: none; margin: 0; border: 1px solid var(--insp-line); border-radius: 999px; padding: 2px 8px; font: 400 11px var(--insp-font); color: var(--insp-muted); background: #fff; }
${scope} [data-insp-form="joined"][data-insp-form] { flex-wrap: nowrap; gap: 0; border: 1px solid #E1E6EE; border-radius: 7px; overflow: hidden; background: #fff; }
${scope} [data-insp-form="joined"][data-insp-form] > button { flex: 1 1 auto; border: 0; border-radius: 0; padding: 5px 2px; font: 600 10.5px var(--insp-font); justify-content: center; text-align: center; white-space: nowrap; }
${scope} [data-insp-form="joined"][data-insp-form] > button:not([hidden]) ~ button { border-left: 1px solid #EEF1F6; }
${scope} [data-insp-form="joined"][data-insp-form] > button:focus-visible { outline-offset: -2px; }
${scope} [data-insp-form][data-insp-form] > button[aria-pressed="true"] { background: var(--insp-navy); border-color: var(--insp-navy); color: #fff; opacity: 1; }
`;
const goneScript = `    function gone(el) { return getComputedStyle(el).display === 'none'; }
`;
const choiceBarScript = `    function fits(words, room) {
      if (words.length < 2 || words.length > 5 || !room) return false;
      pen.font = '600 10.5px Inter, sans-serif';
      return words.reduce(function (sum, word) {
        return sum + Math.ceil(pen.measureText(word).width) + 13;
      }, 1) <= room;
    }
    // Keep the select as the form field. Buttons address options by index,
    // including a blank default and distinct options with the same caption.
    var entryLists = '[data-entry-list],[name=back],[data-rank-row],[data-l2=hidden-match],' +
          '[data-l2=after-popup],[data-l2=link-popup],[id$="l9-timed-list"],[id$="l9-timed-timer"],' +
          '[id$="l9-picked-first"],[id$="l9-most-popular"],[data-l9-note-other],[data-insp-unmapped-path]:not([data-insp-fixed-options]),' +
          '[data-studio-activity],[data-studio-vertical]';
    function listBar(select) {
      var bar = select.nextElementSibling;
      if (bar && bar.choiceOwner !== select) bar = null;
      if (select.selectedIndex < 0 || select.matches(entryLists + ',:has([data-studio-unset])') || select.closest('[data-insp-tab="Show when"]') || select.multiple) {
        if (bar) bar.remove();
        return;
      }
      var options = select.options.length <= 5 ? Array.from(select.options) : [];
      if (options.length < 2 || options.length > 5 || select.closest('[data-insp-row-elsewhere]')) {
        if (bar) bar.remove();
        return;
      }
      var words = options.map(function (item) { return item.label.trim(); });
      var box = select.parentElement;
      if (box.tagName === 'LABEL' && !box.clientWidth) box = box.parentElement;
      var width = Math.min(box.clientWidth, select.closest('[data-insp-entry]').clientWidth);
      // A list can share a flex line with an action or another field.
      var available = (bar || select).getBoundingClientRect().width;
      if (available && box.querySelector(':scope > :is(button,input,select):not([hidden])') &&
          Array.from(box.children).some(function (child) {
            return child !== select && child !== bar && child.matches('button,input,select') && !gone(child);
          })) width = Math.min(width, available);
      if (!width) return;
      var style = getComputedStyle(box);
      width -= parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      // Grid and flex children can get less than the parent's width.
      // Remember a failed fit so the observer won't recreate the same bar.
      var measure = JSON.stringify([width, words]);
      if (select.inspTooWide === measure || select.hidden || (!bar && gone(select)) || select.style.display === 'none' || words.includes('') || options.some(function (o) { return o.hidden; }) || !fits(words, width)) {
        if (bar) bar.remove();
        return;
      }
      if (!bar) {
        bar = document.createElement('span');
        bar.choiceOwner = select;
        bar.setAttribute('data-choice-bar', '');
        bar.setAttribute('data-insp-form', 'joined');
        bar.setAttribute('role', 'group');
        var caption = select.closest('[data-insp-control],[data-look-key]');
        var title = caption && caption.querySelector('.form-label,[data-part-caption]');
        bar.setAttribute('aria-label', select.getAttribute('aria-label') || (title && title.textContent) || 'Choose');
        select.after(bar);
      }
      if (bar.children.length !== words.length) {
        bar.replaceChildren();
        words.forEach(function (_, i) {
          var button = document.createElement('button');
          button.type = 'button';
          button.addEventListener('click', function (event) {
            event.stopPropagation();
            event.preventDefault();
            if (select.disabled || !select.options[i] || select.options[i].disabled || select.selectedIndex === i) return;
            select.selectedIndex = i;
            select.dispatchEvent(new Event('change', { bubbles:true }));
            tidy();
          });
          bar.appendChild(button);
        });
      }
      Array.from(bar.children).forEach(function (b, i) {
        var pressed = String(select.selectedIndex === i);
        if (b.textContent !== words[i]) b.textContent = words[i];
        if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
        var disabled = select.disabled || options[i].disabled;
        if (b.disabled !== disabled) b.disabled = disabled;
      });
      if (bar.clientWidth && Array.from(bar.children).some(function (b) { return b.scrollWidth > b.clientWidth; })) {
        select.inspTooWide = measure;
        bar.remove();
      }
    }
`;
const offerBarLists = "[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select[name=payment_forecast],select[name=list_kind],select[name=plan_source],select[name=identity],select[name=code_kind],select[name=paypro_delivery]";

// New product offer has no inspector root: it draws the same bars itself. A closed fold has no width, so opening one draws again.
export const offerBarsScript = `
  if (typeof ResizeObserver === 'function') {
    var pen = document.createElement('canvas').getContext('2d');
${goneScript}${choiceBarScript}    function tidy() { form.querySelectorAll('${offerBarLists}').forEach(listBar); }
    tidy();
    // The page's own script sets lists without a change event and adds rows. It hears each press first.
    form.addEventListener('change', tidy);
    form.addEventListener('click', tidy);
    form.addEventListener('toggle', tidy, true);
    new ResizeObserver(tidy).observe(form);
    if (document.fonts) document.fonts.ready.then(tidy);
  }`;

export const inspectorLayoutStyles = `
[data-builder-studio] [data-field-name]:not(:has(+ :is(input,select,textarea))),
[data-builder-studio] [data-field-name]:has(+ :is([hidden],[style*="display: none"])):not(:has(+ select + [data-choice-bar])) { display:none!important; }

[data-insp-root] .studio-map-part { display: flex; gap: 4px; margin: 8px 0 4px; white-space: nowrap; text-transform: none; letter-spacing: normal; font-size: 11.5px; font-weight: 600; color: var(--a-ink); }
[data-insp-root] .studio-map-part > :last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 400; color: var(--a-muted); }
[data-insp-root] :is([data-insp-empty]:not(:has(input, select, textarea, button, dialog, [role="dialog"])), [data-insp-off]) { display: none !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) { position: absolute !important; height: 0 !important; min-height: 0 !important; margin: 0 !important; border: 0 !important; padding: 0 !important; overflow: clip !important; visibility: hidden !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) :is(input, select, textarea, button, dialog, [role="dialog"]) { visibility: visible; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) summary *, [data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"]) > :is(.form-label, legend):not(:has(input, select, textarea)) * { visibility: hidden !important; }
[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role="dialog"])::details-content { content-visibility: visible; }
${choiceBarStyles("[data-insp-root] [data-insp-entry]")}[data-insp-root] [data-insp-entry] :not([data-look-control]) > :is(input[type="number"]:has(+ span:not([hidden])), input[data-price-box]:has(+ span:not([hidden], [role="alert"]))) { display: inline-block; width: 60%; vertical-align: middle; }
[data-insp-root] [data-insp-entry] :is(input[type="number"] + span:not([hidden]), input[data-price-box] + span:not([hidden], [role="alert"])) { display: inline; vertical-align: middle; margin: 0; }
[data-insp-root] [data-look-control="number"] { display: inline-block; white-space: nowrap; }
[data-insp-root] label:has(> input[type="radio"]) { display: inline-block; position: relative; margin: 0 4px 4px 0; border: 1px solid var(--insp-line); border-radius: 999px; padding: 2px 8px; font: 400 11px var(--insp-font); color: var(--insp-muted); background: #fff; cursor: pointer; }
[data-insp-root] label[hidden]:has(> input[type="radio"]) { display: none; }
[data-insp-root] [data-insp-entry] label > input[type="radio"] { appearance: none; position: absolute; width: 0; height: 0; min-width: 0; margin: 0; padding: 0; border: 0; opacity: 0; }
[data-insp-root] label:has(> input[type="radio"]:checked) { background: var(--insp-navy); border-color: var(--insp-navy); color: #fff; }
[data-insp-root] label:has(> input[type="radio"]:focus-visible) { outline: 2px solid var(--insp-navy); outline-offset: 1px; }
[data-insp-root] .lg-insp-group + .lg-insp-control { margin-top: 8px; }
[data-insp-root] [data-insp-control]:has(> [data-part-rows]) > :not([data-part-rows], .form-label), [data-insp-root] [data-insp-control]:not([data-insp-type="list"]):has(> [data-part-rows]) > .form-label { display: none !important; }
[data-insp-root] [data-insp-control][data-insp-type="list"]:has(> [data-part-rows]) { margin-bottom: 0 !important; padding-bottom: 0 !important; }
[data-insp-root] [data-insp-control][data-insp-type="chips"]:has(> [data-part-rows]) { margin-top: 0 !important; padding-top: 0 !important; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] { margin: 0; padding: 0; list-style: none; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; padding: 6px 0; border: 0; font: 400 11.5px/17px var(--insp-font); color: #1A1F36; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li + li, [data-insp-root] [data-insp-type="chips"] > [data-part-rows][data-part-rows] > li { border-top: 1px solid #EEF1F6; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li > span { flex: none; font: inherit; color: inherit; white-space: nowrap; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li > span + span { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: #6B7486; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li[data-lost] { color: #8A5A00; }
[data-insp-root] [data-insp-control] > [data-part-rows][data-part-rows] > li > button { flex: none; width: auto; min-height: 0; margin: 0; border: 1px solid #E1E6EE; border-radius: 7px; padding: 5px 12px; background: #fff; color: #1A1F36; font: 600 11.5px/17px var(--insp-font); }
[data-insp-root] td > button[aria-pressed] { white-space: nowrap; }
[data-insp-root] :is(button, label, legend, summary, th, .form-label) { overflow-wrap: normal; word-break: normal; hyphens: manual; }
`;

export const inspectorLayoutScript = `(function () {
  function start() {
    var root = document.querySelector('[data-insp-root]');
    if (!root || typeof MutationObserver !== 'function' || typeof ResizeObserver !== 'function') return;
    var pen = document.createElement('canvas').getContext('2d');
    // Rewriting even an identical attribute wakes the legacy slot observer.
    function mark(el, key, value) {
      if (el.getAttribute(key) !== value) el.setAttribute(key, value);
    }
    var holds = 'button,input,select,textarea,a,img,svg,canvas,video,iframe';
${goneScript}    // Does the box hold anything besides its own heading? Works in a closed group too: only display is read.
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
        var label = row && (row.querySelector('[data-part-caption]') || row.querySelector('.form-label,legend,span'));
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
      var labels = buttons.map(choiceText);
      var words = labels.map(function (label, i) { return shortChoice(buttons[i], label); });
      // A second press clears Picture cards' tile style. A select cannot
      // reselect its current option, so expose that same action explicitly.
      // The look's own row of the same setting has no second press: there its Reset is that action.
      var tile = group.closest('[data-insp-control="part-picture-answers/style/look"],[data-look-preset="part-picture-answers/style/look"][data-look-editing="place.variant"]');
      if (tile) words.push('Plain tile');
      var key = JSON.stringify(words);
      if (key !== select.inspWords) {
        select.inspWords = key;
        select.textContent = '';
        words.forEach(function (word) { select.add(new Option(word, word)); });
      }
      var picked = -1;
      buttons.forEach(function (b, i) {
        if (labels[i] === customChoice && words[i] !== labels[i]) mark(select.options[i], 'title', b.title);
        if (select.options[i].disabled !== b.disabled) select.options[i].disabled = b.disabled;
        if (b.checked || b.getAttribute('aria-pressed') === 'true' && (picked < 0 || !group.storyControl)) picked = i;
      });
      if (tile) {
        select.inspButtons = buttons.concat(tile.querySelector(':scope > [data-look-reset]') || buttons[picked]);
        if (picked < 0) picked = buttons.length;
      }
      // A partial preset has no selected shortcut. Show that explicitly
      // without adding a choice that could write to the underlying widget.
      var own = select.options[buttons.length];
      if (!tile && picked < 0) {
        if (!own) {
          own = new Option('Own', '');
          own.disabled = true;
          select.add(own);
        }
        picked = buttons.length;
      } else if (!tile && own) own.remove();
      if (select.selectedIndex !== picked) select.selectedIndex = picked;
    }
${VALUE_NAME_SCRIPT}    var listNames = {
      'Add a part inside': 'Add inner part',
      'End of this year': 'Year end',
      'kg shown in lbs': 'kg to lbs', 'lbs shown in kg': 'lbs to kg',
      'cm shown in inches': 'cm to inches', 'cm shown in ft + in': 'cm to ft/in',
      "In the visitor's unit": "Visitor’s unit", 'A, B and C': 'A, B & C',
      'Add picture for an answer': 'Add answer picture',
      '+ Add logo (Upload · Library)': '+ Add logo',
      'Paste question / answer pairs': 'Paste Q&A pairs',
      'Same as bar colour': 'Match bar colour',
      'A and B and C': 'And between items',
      'Country name (IL → Israel)': 'Country name',
      '— only when marked Required —': 'Follow Required setting',
      'Email is already a customer': 'Existing customer email',
      'Coupon id (payment provider)': 'Provider coupon ID',
      'First or returning purchase': 'Purchase kind',
      'Bought an add-on on this visit': 'Add-on bought',
      'Final predicted value after add-ons': 'Final predicted value',
      'Measurement ID of this site': 'Measurement ID',
      'All ad details (first and latest)': 'All ad details',
      'Device (mobile or desktop)': 'Device type',
      'Seconds on this screen': 'Seconds here', 'Seconds in the funnel': 'Funnel seconds',
      'Label set by an answer': 'Answer label',
      'Position in ranked list': 'Rank', 'Items shown in ranked list': 'Ranked items shown',
      'Plan length in days': 'Plan days',
      'First letter of a value': 'Value’s first letter',
      '+ Open a pop-up when it ends': '+ Pop-up at end',
      '+ Value for another offer': '+ Another offer value',
      'From a button, linked words or a revealed scratch card': 'Button, link, scratch',

      'Send a fixed value': 'Fixed value', 'Send a calculated date': 'Calculated date', 'Send mixed types of values': 'Mixed values',
      'No funnel uses this pop-up yet': 'No linked funnel',
      'Show a message, then move on': 'Message, then on',
      'Show a message and stay': 'Message and stay',
      'Came back from payment without paying': 'Came back unpaid',
      'Blend start and end': 'Blend endpoints',
      'One of several options': 'One of several',
      'Round, picture rises above': 'Raised circle',
      'Round photo rising above': 'Raised circle',
      'Same as the band': 'Match band',
      'Soft box in a theme colour': 'Soft box',
      'Soft pill in a theme colour': 'Soft pill',
      'Apply a saved look': 'Apply look',
      'A colour per bar': 'Individual bar colours',
      'A glow keeps travelling round the loop': 'Looping glow',
      'A number of weeks': 'Weeks',
      'A range (from – to)': 'Date range',
      'Add the matching new part': 'Add matching part',
      'After the last point': 'After last point',
      'All at the end': 'All at end',
      'Appear with the words': 'With words',
      'Appears at the value': 'At value',
      'Apply a price list': 'Apply prices',
      'As soon as the answer is valid': 'On valid answer',
      'At the bottom of the screen': 'Screen bottom',
      'Back to the funnel default': 'Use funnel default',
      'Band above the card': 'Band above card',
      'Big digits, small cents': 'Small cents',
      'Bottom of the screen': 'Screen bottom',
      'Bubble over the handle': 'Above handle',
      'By tap order of an answer': 'By tap order',
      'By the tap order of an answer': 'By tap order',
      'Calendar on the page': 'Inline calendar',
      'Card over dimmed page': 'Dim behind card',
      'Circle on the left': 'Circle left',
      'Close and carry on': 'Close and continue',
      'Count down from the old price': 'Count down',
      'Count one after another': 'Count in sequence',
      'Crop and focus point': 'Crop and focus',
      'Day · Month · Year boxes': 'Day · Month · Year',
      'Delete (asks first on live screens)': 'Delete',
      'Draw between the words': 'Between words',
      'Drop a set here': 'Drop set here',
      'Edit on the offer ›': 'Edit offer ›',
      'End of the row': 'Row end',
      'Fades into the page': 'Fade into page',
      'Fades up after it': 'Fade up afterwards',
      'First unit on the left': 'First unit left',
      'Format of a value…': 'Value format',
      'From today to a date': 'Today to date',
      'From where the visitor is': 'Visitor location',
      'Go to a chosen screen': 'Choose screen',
      'Go to a screen': 'Go to screen',
      'Go to the next screen': 'Next screen',
      'Hidden until their turn': 'Show in sequence',
      'Label above, value with icon': 'Above with icon',
      'Label left, answer right': 'Label left',
      'Label on the photo': 'On photo',
      'Label under the photo': 'Below photo',
      'Leaving the page (desktop)': 'Leaving on desktop',
      'Letters and spaces only': 'Letters and spaces',
      'Light up last, one by one': 'Light up last',
      'Light up with the rest': 'Light up together',
      'List with tick boxes': 'Checkbox list',
      'Loop until the screen ends': 'Loop throughout',
      'Months between the dates': 'Months between dates',
      'Move a box out': 'Move box out',
      'Move on after a delay': 'Wait then continue',
      'Move on at once': 'Continue immediately',
      'Once per screen visit': 'Once per visit',
      'One at a time': 'One by one',
      'One box with calendar': 'Box with calendar',
      'Only by a button': 'Button only',
      'Only the visitor’s store': 'Visitor’s store only',
      'Open on top (today)': 'Open on top',
      'Over a set time': 'Fixed duration',
      'Photo with label bar': 'Photo and bar',
      'Pick a theme colour': 'Choose theme colour',
      'Picks it and opens the checkout': 'Choose and pay',
      'Picture on the right': 'Picture right',
      'Pop in as the line reaches them': 'As line arrives',
      'Pops in after the line': 'After line',
      'Pops in when the marker stops': 'When marker stops',
      'Put it in a card': 'Add to card',
      'Rise from the bottom': 'Rise from below',
      'Same as the others': 'Match others',
      'Same as the part': 'Match part',
      'Scroll slowly in a loop': 'Slow loop',
      'Second unit on the left': 'Second unit left',
      'Sheet on phones, card on desktop': 'Sheet / desktop card',
      'Side by side (stacks on phones)': 'Stack on phones',
      'Slides from the lowest end to the value': 'Slide from minimum',
      'Slides once to show it moves': 'Slide once',
      'Slows at the end': 'Slow finish',
      'Stay on the last slide': 'Keep last slide',
      'Stay on the screen': 'Stay here',
      'Stays until the screen changes': 'Until screen changes',
      'Stops and starts like real loading': 'Start and stop',
      'Take it out of the card': 'Leave card',
      'The first picture inside': 'First picture',
      'The visitor scrolls to the end': 'Scrolled to end',
      'Three side by side': 'Three across',
      'Tick in one by one': 'Tick in sequence',
      'Tick replaces the number': 'Tick replaces number',
      'Top of the screen': 'Screen top',
      'Two side by side': 'Two across',
      'Underlined, in brand colour': 'Brand underline',
      'Use this look for every part of this kind': 'Set as default',
      'When scrolled into view': 'When in view',
      'When the part above finishes': 'After previous part',
      'Wiggles until first touch': 'Wiggle until touched',
      'With a line under': 'Underlined',
      'With the section timing': 'Use section timing',
      'Words at start and end': 'Start and end',
      '▶ Replay on the sample': 'Replay sample',
      'After time on the screen': 'After delay',
      'When the visitor tries to leave': 'On exit',
      'When a timer ends': 'When timer ends',
      'When a rule is true': 'When rule matches',
      'When a part reaches N %': 'At part percentage',
      'Nothing on its screen': 'Nothing',
      'Nothing: the timer that opened it has ended': 'Timer already ended',
      'Seconds on the screen': 'Seconds here',
      'Could not load timers': 'Timers unavailable',
      'Saved with the section': 'Saved with section',
      'Screen to go to': 'Destination screen',
      'Could not load screens': 'Screens unavailable',
      'Funnel default (Part and motion defaults › Short messages)': 'Funnel default',
      'Saved screen (not in this funnel)': 'Other funnel’s screen',
      'Close, keep today’s prices': 'Close, keep prices',
      'Apply price, next pop-up': 'Price then pop-up',
      'Apply price, go to:': 'Price then screen',
      'Set by the auction': 'Auction decides',
      'The offer just paid': 'Paid offer',
      'Payment methods from the offer': 'Offer payment methods',
      'Feature unlock (one payment)': 'One-time unlock',
      'App account (Funnel connections)': 'App account',
      'Go on without sending an email': 'Skip email',
      'Send a set-password email and go on': 'Send password link',
      'Same offer the visitor just paid with': 'Same paid offer',
      'Could not load add-ons': 'Add-ons unavailable',
      'No add-ons in this offer': 'No add-ons',
      'No screens in this funnel': 'No screens',
      'Scroll to a part on this screen': 'Scroll to part',
      'Scroll to a part': 'Scroll to part',
      'Choose a price list': 'Choose price list',
      'Choose an offer or auction': 'Offer or auction',
      'Order: as listed above': 'As listed',
      'Weeks (Week 1 to N, one per point)': 'Week numbers',
      'Waiting for a timer': 'Choose timer',
      'When the screen shows': 'On screen entry',
      'After the part before it': 'After previous part',
      'Pick a saved look…': 'Pick saved look',
      'Name of this look': 'Look name',
      'Saved look to apply': 'Saved look',
      'ZIP code (5 digits)': 'Five-digit ZIP',
      'All funnels using this section': 'All linked funnels',
      'Box to move out': 'Box to move',
      'Open in the Auction ›': 'Open auction ›',
      'The date from the date rule': 'Date rule',
      'Crop to the box': 'Crop to fit',
      'Keep the face in frame': 'Keep face visible',
      'Pick from the library': 'Pick from library',
      'Choose from the Media library': 'Choose media',
      'Not on the first screen': 'After first screen',
      'Place on the picture': 'On picture',
      'A line joins each item': 'Join with line',
      'Pull up over the part above': 'Overlap previous part',
      'The first picture in this container': 'First picture',
      'Use the time for each bar': 'Per bar',
      'Design default (up to 320 px when unpinned)': 'Design default',
      'Stuck to the bottom after the first part scrolls away': 'Stuck after scrolling',
      'Bottom, after the first part scrolls away': 'Bottom after scrolling',
      'When the answers on this screen are valid': 'With valid answers',
      'Street, then city · state · ZIP': 'Street first',
      'Fill in one by one': 'One by one',
      '— not mapped —':'Not mapped',
      'Stuck to the top':'Stuck on top', 'Stuck to the bottom':'Stuck below',
      'No default — the visitor picks':'No default',
      'Bold, in a theme colour':'Bold, coloured', 'Bold, accent colour':'Bold, coloured', 'Bold, in colour':'Bold, coloured',
      'Shuffled for each visitor': 'Shuffle per visitor', 'Story bars at the top': 'Story bars',
      'Ring starts full, only the number counts':'Ring starts full',
      'An exit price list applies':'Use exit prices', 'A discount code applies':'Discount code',
      'By the visitor’s country':'By country', 'Bold in a theme colour':'Bold colour', 'Tap to skip ahead':'Tap to skip', 'Full name in one box':'Full name', 'Show above the answers':'Show',
      'Custom (drag the edge)': 'Custom', 'Yes (up to 3 in a row)': 'Yes',
      'Keep side by side on phones': 'Keep on phones', 'Keep side by side': 'Side by side',
      'When the answers on this screen are valid': 'Answers are valid', 'When a part finishes': 'A part finishes',
      'Hide on this screen': 'Hide',
      'Turn on the Continue button': 'Enable Continue', 'Move on to the next screen': 'Next screen'
    };
    // Checkout's own short names, only in the four settings they belong to.
    var checkoutNames = {
      'part-checkout/style/width': { 'Narrow card on desktop':'Narrow card' },
      'part-checkout/style/messages-show': { 'Under the Pay button':'Below Pay', 'In a box above the form':'Above the form' },
      'part-checkout/animation/while-paying': { 'Spinner in the button':'Button spinner' },
      'part-checkout/animation/when-the-total-changes': { 'Count to the new price':'Count' }
    };
    function shortChoice(item, word) {
      if (item.tagName === 'OPTION') {
        // The destination belongs to the operator. Only shorten the action around it.
        if (item.closest('[data-insp-entry=part-exit-offer]') && word.startsWith('Apply price, go to: '))
          return word.replace('Apply price, go to: ', 'Apply price → ');
        if (item.closest('[data-insp-entry=part-create-account]') && word.startsWith('Go to: '))
          return word.endsWith(' (next screen)') && !item.value ? 'Next: ' + word.slice('Go to: '.length, -' (next screen)'.length) : word;
      }
      if (item.closest('[data-m06-answer],[data-entry-list],[data-studio-user-name]')) return word;
      if (item.closest('[data-look-key="size.width"],[data-look-key="size.max_width"],[data-insp-control="part-card/style/width"],[data-look-preset="part-card/style/width"]')) {
        if (word === 'L') return 'Large';
        if (word === 'M') return 'Medium';
        if (word === 'S') return 'Small';
      }
      var row = item.closest('[data-insp-entry=part-checkout] [data-insp-control]');
      var own = row && checkoutNames[row.dataset.inspControl];
      if (own && Object.hasOwn(own, word)) return own[word];
      return Object.hasOwn(listNames, word) ? listNames[word] : word;
    }
    var customChoice = 'Custom (drag the edge)';
    function choiceText(item) {
      var name = item.dataset.inspOption || item.dataset.lookChip || item.inspChoiceName;
      if (name === customChoice || item.dataset.inspOption) return name;
      return (item.type === 'radio' ? item.parentElement : item).textContent.trim();
    }
    function shapeRadios(group) {
      var radios = Array.prototype.slice.call(group.querySelectorAll(':scope > label:not([hidden]) > input[type=radio]'));
      if (!group.querySelector('input[type=radio]')) return;
      if (radios.length < 2) {
        mirror(group, radios, false);
        group.removeAttribute('data-insp-form');
        return;
      }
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
      if (group.hasAttribute('data-choice-bar') || group.matches('[role=radiogroup]:has(input[type=radio])')) return;
      var list = Array.prototype.filter.call(group.children, function (b) {
        return b.matches('button[aria-pressed]:not([hidden],[data-look-desktop],[data-insp-action]:not([data-insp-option]))') &&
          (group.inspList ? b.style.display !== 'none' : !gone(b));
      });
      var owner = group.closest('[data-insp-control]');
      // The original widget derives Nothing when both switches are off.
      if (owner && owner.dataset.inspControl === 'part-story/style/shows-progress-with') {
        list = list.filter(function (button) {
          if (choiceText(button) !== 'Nothing') return true;
          button.hidden = true;
          return false;
        });
      }
      var several = owner && ['part-story/style/shows-progress-with','part-story/action/visitor-can','part-timer/content/show',
        'part-reviews/content/each-review-also-has/fields','part-loading-steps/style/while-filling-when-done'].includes(owner.dataset.inspControl);
      if (group.matches('[data-insp-several],:has(>[data-m06-answer])') || several || owner && owner.matches('[data-insp-control$="/hide-the-line-while"]') || list.map(choiceText).join('|') === 'Plans|Order summary|Payment') {
        mirror(group, list, false);
        group.removeAttribute('data-insp-form');
        if (!group.hasAttribute('data-studio-switches')) group.setAttribute('data-studio-switches', '');
        list.forEach(function (b) {
          var word = choiceText(b);
          if (!b.matches('[data-m06-answer]') && Object.hasOwn(listNames,word) && !b.children.length && b.textContent !== listNames[word]) b.textContent = listNames[word];
          if (b.getAttribute('role') !== 'switch') b.setAttribute('role', 'switch');
          if (b.getAttribute('aria-checked') !== b.getAttribute('aria-pressed')) b.setAttribute('aria-checked', b.getAttribute('aria-pressed'));
        });
        return;
      }
      if (!group.hidden && list.length === 1 && owner && owner.dataset.inspControl === 'part-yes-no/content/saved-as') {
        var fixed = document.createElement('span');
        fixed.textContent = choiceText(list[0]);
        group.after(fixed);
        group.hidden = true;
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
      var labels = list.map(choiceText);
      var loop = group.closest('[data-insp-control$="/animation/keeps-drawing-attention"],[data-look-editing^="motion.loop.effect"]');
      var captions = labels.map(function (label, i) { return shortChoice(list[i], label); });
      var measure = JSON.stringify([room, captions]);
      if (group.inspOverflow !== measure) group.inspOverflow = null;
      var form = !loop && !group.inspOverflow && fits(captions, room) ? 'joined' : 'list';
      list.forEach(function (item, i) {
        var label = labels[i];
        var short = captions[i];
        if (short === label) return;
        // Dispatch the original option even when the bar shows a shorter caption.
        if (item.hasAttribute('data-insp-action')) mark(item, 'data-studio-caption', label);
        if (label === 'Keep side by side on phones' && item.getAttribute('aria-label') === label) item.setAttribute('aria-label', short);
        if (label === customChoice) {
          item.inspChoiceName = label;
          if (!item.disabled || !item.title) mark(item, 'title', label);
        } else if (!item.dataset.inspOption && !item.hasAttribute('data-account-choice')) return;
        if (item.lastChild && item.lastChild.nodeType === 3 && item.lastChild.data !== short) {
          item.lastChild.data = short;
        }
      });
      mark(group, 'data-insp-form', form);
      if (form === 'joined' && list.some(function (item) {
        var cell = item.type === 'radio' ? item.parentElement : item;
        return cell.clientWidth && cell.scrollWidth > cell.clientWidth;
      })) {
        group.inspOverflow = measure;
        form = 'list';
        mark(group, 'data-insp-form', form);
      }
      mirror(group, list, form === 'list');
    }
${choiceBarScript}    function shape(group) {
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
      mark(group, 'data-insp-form', need <= room ? 'joined' : 'chips');
      if (group.scrollWidth > group.clientWidth) mark(group, 'data-insp-form', 'chips'); // a word would be cut off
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
      var list = entry.querySelector('[data-defaults-list]');
      if (list) {
        if (active) list.value = active.getAttribute('data-insp-tab-btn');
        list.oninput = list.onchange = function () {
          var value = list.value;
          var button = Array.prototype.find.call(entry.querySelectorAll('[data-insp-tab-btn]'), function (el) {
            return el.getAttribute('data-insp-tab-btn') === value;
          });
          if (button && button.getAttribute('aria-selected') !== 'true') button.click();
          list.focus({ preventScroll: true });
        };
      }
      if (!active && first) first.click();
    }
    // Leave the row itself in its list. Reorder, remove and collect all use that node.
    function compactRows(entry) {
      // Keep every title editable in the list. The icon, second line and
      // row actions use the widget's original nodes and event listeners.
      entry.querySelectorAll('[data-p05-item]').forEach(function (row) {
        if (!row.cells || row.cells.length !== 3 || row.querySelector('[data-item-options]')) return;
        var icon = row.cells[0], title = row.cells[1], line = row.cells[2];
        var details = document.createElement('details');
        details.setAttribute('data-item-options', '');
        details.appendChild(document.createElement('summary')).textContent = 'Item settings';
        var iconLabel = document.createElement('div');
        iconLabel.className = 'form-label';
        iconLabel.textContent = 'Icon';
        details.appendChild(iconLabel);
        while (icon.firstChild) details.appendChild(icon.firstChild);
        var second = details.appendChild(document.createElement('label'));
        second.className = 'form-label';
        second.textContent = 'Second line';
        second.appendChild(line.querySelector('input'));
        var actions = details.appendChild(document.createElement('div'));
        actions.className = 'studio-pair';
        row.querySelectorAll('button').forEach(function (button) {
          if (button.textContent === 'Move up' || button.textContent === 'Move down') {
            mark(button, 'aria-label', button.textContent);
            button.textContent = button.textContent === 'Move up' ? '↑' : '↓';
          }
          actions.appendChild(button);
        });
        title.appendChild(details);
      });
      entry.querySelectorAll('[data-plan-key]').forEach(function (row) {
        if (!row.cells || row.cells.length < 3 || row.querySelector('[data-plan-copy]')) return;
        var details = document.createElement('details');
        details.setAttribute('data-plan-copy', '');
        details.appendChild(document.createElement('summary')).textContent = 'Plan text';
        row.cells[1].appendChild(details);
        var headings = row.closest('table').querySelectorAll('th');
        Array.from(row.cells).slice(2).forEach(function (cell, i) {
          var label = document.createElement('span');
          label.className = 'form-label';
          label.textContent = headings[i + 2].textContent;
          cell.prepend(label);
        });
      });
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
    var roles = {
      brand_primary:'Brand', brand_secondary:'Second brand', accent:'Accent', success:'Success', error:'Error',
      page_background:'Page', card_background:'Card', surface_wash:'Soft fill', border:'Border', text_primary:'Text',
      text_muted:'Muted text', button_primary_bg:'Button', button_primary_text:'Button text', button_secondary_bg:'Second button'
    };
    var theme;
    function colourBox(box, palette) {
      var select = box.querySelector('select'), code = box.querySelector('input[type=text]');
      if (!select || !code) return;
      if (box.matches('[data-look-control=colour]') && !select.inspectorColours) window.__LG_INSPECTOR__?.colourTools?.(select);
      if (root.inspectorPalette) theme = root.inspectorPalette;
      if (!theme) {
        var meta = document.getElementById('lg-studio-meta');
        try {
          var seed = JSON.parse(meta && meta.textContent || '{}');
          theme = seed.canvasRoles || seed.roles || {};
        } catch (_) { theme = {}; }
      }
      var screen = select.dataset.screenRole;
      var head = screen && select.closest('tr').querySelector('th');
      var heading = roles[screen];
      if (head && heading && head.textContent !== heading) head.textContent = heading;
      var key = select.value || box.dataset.inherited || screen || select.dataset.inspInheritedColour;
      var option = select.options[select.selectedIndex];
      if (option && option.dataset.inspColour) key = option.dataset.inspColour;
      // Legacy palette options can store the literal in data-insp-colour.
      // Sync only when the selection changes, never while typing a new code.
      var literal = String(key || '').replace(/^own_/, '#');
      if (select.value && code.lastPick !== key && document.activeElement !== code &&
          /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(literal)) code.value = literal.toUpperCase();
      code.lastPick = key;
      var role = Object.hasOwn(roles, key) ? key : select.dataset.inspInheritedColour;
      if (!role && option && Object.hasOwn(roles, option.value)) role = option.value;
      if (!role && key === 'Theme card') role = 'card_background';
      var name = screen && !select.value ? 'Theme' : roles[role] || 'Theme';
      if (option && !role && /^(None|Transparent|Follow the line|Automatic)$/.test(option.textContent)) name = option.textContent;
      if (box.closest('[data-look-key~="box.fill.colour2"]') && !select.value && !code.value) name = 'None';
      if (code.placeholder !== name) code.placeholder = name;
      Array.from(select.options).forEach(function (opt) {
        var hex = opt.value.replace(/^own_/, '#');
        var label = (Object.hasOwn(roles, opt.value) && roles[opt.value]) || (/^#[0-9a-f]{6,8}$/i.test(hex) ? hex.toUpperCase() :
          !opt.value || /^Theme:|^Follows the theme/.test(opt.textContent) ? 'Theme' : opt.textContent);
        if (opt.textContent !== label) {
          if (!opt.hasAttribute('value')) opt.value = opt.value;
          opt.textContent = label;
        }
      });
      var row = box.closest('[data-look-key]');
      var editing = row && (row.dataset.lookEditing || row.dataset.lookKey).split(' ')[0];
      var oldColours = row && row.closest('[data-insp-entry]').oldColours;
      var sectionRole = !row || (oldColours && oldColours.has(editing));
      var value = code.value || (screen ? key : (sectionRole && palette[role]) || role || key);
      var colour = Object.hasOwn(theme,value) ? theme[value] : value || theme[role];
      var spot = box.querySelector('input[type=color],[data-look-spot]');
      if (!spot) {
        spot = document.createElement('i');
        spot.setAttribute('data-look-spot', '');
        box.prepend(spot);
      }
      if (!/^#[0-9a-f]{3,8}$/i.test(colour || '')) {
        colour = theme[role] || (box.closest('[data-look-key*="shadow"]') ? '#FFFFFF' : theme.text_primary || '#1A1F36');
      }
      colour = colour.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
      if (spot.type === 'color') {
        if (spot.value !== colour.slice(0,7).toLowerCase()) spot.value = colour.slice(0,7);
      } else if (spot.lastColour !== colour) {
        spot.style.backgroundColor = colour;
        spot.lastColour = colour;
      }
    }
    var wordsFor = {
      'Only after these answers': ${JSON.stringify(partCaptions["Only after these answers"])},
      ${JSON.stringify(ATTACH_POPUP_NOTE)}: 'Attach one in Quote › Pop-ups.',
      '+ New timer in Funnel › Values': 'Logic › Variables',
      'No pop-ups yet. Add one in the funnel’s Pop-ups tab.':'None yet. Add one in the funnel’s Logic tab.',
      'This section is not in a funnel yet. Add it to a funnel to choose a pop-up.':'Add this section to a funnel first.',
      'This section is not in a funnel yet. Add it to a funnel to choose a screen.':'Add this section to a funnel first.',
      'Could not load the pop-ups. The saved choice is kept.':'Not loaded, choice kept. Reload the page.',
      'Could not load the screens. The saved choice is kept.':'Not loaded, choice kept. Reload the page.',
      'Only on funnels that run on the newer page engine. A funnel using this screen runs on the older one.':'Off while an older funnel uses this screen.',
      'Could not check which page engine this screen’s funnels run on, so this setting is hidden.':'Could not check funnels. Reload the page.',
      'Look for the whole funnel':'Funnel look', 'Count up when shown':'Count up', 'Ask for':'Asks for',
      'Show up to':'Show at most', 'Minimum bars':'Show at least', 'Gap between the items':'Gap',
      'Gap between items (seconds)':'Gap', 'Show at most (items)':'Show at most',
      'Show at least (fill with the first hidden items)':'Show at least',
      'Follow the unit chosen on':'Follow unit from', 'Follow units':'Follow unit from',
      'Label in the second unit (':'Second label (', 'Line under the name':'Second line',
      'Discount while a timer runs':'Timed sale price', 'Mask input':'Hide typing',
      'Hide what the visitor types (passwords)':'Hide typing', 'Show answer hints':'Small lines',
      'Show each answer’s small line under its label':'Small lines',
      'Message when the answer is valid':'Message', 'Message (can use answers)':'Message',
      'Bold, in colour':'Bold, coloured', 'All bars take':'Total time',
      'total time ms':'Total time', 'Total time ms':'Total time',
      '-sm':'Minus small', '-md':'Minus medium', '-lg':'Minus large',
      'Make answer comes from':'Make source', 'Year answer comes from':'Year source',
      'Tap to skip ahead':'Tap to skip', 'Story bars at the top':'Story bars',
      'Show above the answers':'Show', 'Hide on the page (screen readers still read it)':'Hide',
      "Show each answer's subtitle under its label":'Small lines',
      '+ Show another plan from this offer':'+ Show plan',
      'rem':'× page text', 'em':'× text', 'number':'Plain number', 'custom':'Own value', 'x':'×', 'Xxl':'Huge',
      '-xs':'Overlap extra small', '-s':'Overlap small', '-m':'Overlap medium', '-l':'Overlap large',
      '-xl':'Overlap extra large', '-xxl':'Overlap huge', '—':'None', '— none —':'None', '— always shown —':'Always',
      'lower case':'Lower case', 'This question asks for':'Asks for', 'Look up a make':'Find make',
      'Add a message for an answer':'Message', 'Site for the monthly AI quota':'AI quota site',
      'Label in the second unit':'Second label', 'First unit, the one saved':'Saved unit',
      'Hide what the visitor types':'Hide typing', 'Answer whose taps set the order':'Order from',
      'First letter of a value':'First letter', 'Question name (the question’s Analytics label)':'Saved as',
      'Choices come from the vehicle database. Names and years update when the yearly refresh goes live.':'Vehicle choices update yearly',
      'Numbers count one after another':'One by one', 'Space above after':'Gap after page'
    };
    var messageNames = {
      'Secure line':'Checkout label', 'Pay button with amount':'Pay with amount', 'Checkout not showing? link':'Missing checkout link',
      'Payment did not go through':'Payment failed', 'Bank did not approve':'Bank declined',
      'Bank return not verified':'Unverified bank return', 'Choose the plan from the bank check':'Choose plan (bank)',
      'Wallet not on this device':'Wallet unavailable', 'Prices did not load':'Prices missing',
      'Payment form did not load':'Payment form missing', 'Secure checkout did not open':'Checkout stayed closed',
      'Could not prepare payment':'Payment setup failed', 'Could not resume payment':'Payment resume failed',
      'Could not save for a bank return':'Bank save failed', 'Plan no longer exists':'Plan removed',
      'Plan did not load':'Plan load failed', 'Total not confirmed (plan)':'Plan total unconfirmed',
      'Try in a moment':'Try again later', 'Could not start checkout':'Checkout start failed',
      'Could not replace the old checkout':'Old checkout stays', 'Membership not active yet':'Membership pending',
      'Membership can no longer finish':'Membership incomplete', 'Choose the plan from PayPro':'Choose plan (PayPro)',
      'PayPro not confirmed yet':'PayPro unconfirmed', 'PayPro order on hold':'PayPro on hold',
      'PayPro order on hold, with number':'PayPro hold number', 'PayPro: already a member':'PayPro member exists',
      'Sign in to add':'Sign-in needed', 'Bank result not verified':'Bank not verified',
      'Saved card can’t be used':"Card can't pay"
    };
    function sizeMessage(box) {
      if (!box.clientWidth || window.CSS?.supports?.('field-sizing', 'content')) return;
      // Measure outside the observed inspector. Resizing the live field
      // temporarily would queue another layout pass on every read.
      var style = getComputedStyle(box);
      var text = box.value || box.placeholder;
      var sizeKey = JSON.stringify([text, style.width, style.font, style.lineHeight]);
      if (box.messageSizeKey === sizeKey) return;
      box.messageSizeKey = sizeKey;
      var probe = box.cloneNode(false);
      probe.removeAttribute('id');
      probe.value = text;
      probe.style.cssText = 'position:fixed;visibility:hidden;height:0;min-height:0;box-sizing:border-box';
      ['width','font','lineHeight','whiteSpace','overflowWrap','padding','border','letterSpacing'].forEach(function (key) {
        probe.style[key] = style[key];
      });
      document.body.appendChild(probe);
      var height = (probe.scrollHeight + 2) + 'px';
      probe.remove();
      if (box.style.height !== height) box.style.height = height;
    }
    function messageLabels(entry) {
      entry.querySelectorAll('th[scope=row] + td > textarea[data-insp-input]').forEach(function (box) {
        var head = box.parentElement.previousElementSibling;
        sizeMessage(box);
        if (head.hasAttribute('data-message-label')) return;
        box.addEventListener('input', function () { sizeMessage(box); });
        box.addEventListener('blur', function () { box.scrollTop = box.scrollLeft = 0; });
        var name = head.textContent.trim();
        head.setAttribute('data-message-label', '');
        mark(head, 'title', name);
        mark(box, 'title', name);
        if (Object.hasOwn(messageNames, name)) head.textContent = messageNames[name];
        if (name === 'Total changed' && entry.dataset.inspEntry === 'part-addon-offer') head.textContent = 'Add-on total changed';
      });
    }
    var highlightPickerId = 0;
    var fieldNameIndex = 0;
    // Some widgets supply only accessible names for the fields of a compound row.
    // Keep the widget's own nodes, order, ids and edit handlers intact.
    function labelFields(entry) {
      var names = {
        'Exact card height':'Card height', 'Minimum answer height':'Minimum answer height',
        'Country code':'Country code', 'Typing pattern':'Typing pattern',
        'First name answer key':'First name key', 'Last name answer key':'Last name key',
        'How to highlight the selected words':'Highlight style',
        'Use a value':'Saved value', 'Required when field':'Field',
        'Required-when operator':'Comparison', 'Required-when value':'Value',
        'Required-when choice value':'Choice', 'Required-when boolean value':'Value',
        'Picture link':'Picture link', 'Emoji':'Emoji', 'Title':'Title'
      };
      entry.querySelectorAll('input[aria-label],select[aria-label],textarea[aria-label]').forEach(function (field) {
        var text = field.getAttribute('aria-label');
        var name = Object.hasOwn(names, text) ? names[text] :
          field.closest('div[data-insp-list]') && /^(Text|Picture|Title|Tab|Stays|Icon) [0-9]+$/.test(text) ? text : '';
        if (!name || !field.isConnected || field.closest('label') || field.closest('[data-studio-colour],[data-look-control=colour]')) return;
        var label = field.studioFieldName;
        if (label && label.isConnected) {
          if (label.textContent !== name) label.textContent = name;
          return;
        }
        if (field.labels?.length || field.hasAttribute('aria-labelledby')) return;
        var row = field.closest('[data-insp-control]');
        var caption = row && row.querySelector(':scope > .form-label');
        if (caption && [text, name].includes(caption.textContent.trim())) return;
        label = document.createElement('label');
        label.setAttribute('data-insp-label', '');
        label.setAttribute('data-field-name', '');
        label.className = 'form-label';
        if (!field.id) field.id = 'studio-field-' + (++fieldNameIndex);
        label.htmlFor = field.id;
        label.textContent = name;
        field.before(label);
        field.studioFieldName = label;
      });
    }
    function studioWords(entry) {
      // Only the Studio panel uses the short captions. Keep the original
      // choice values and the shared inspector templates intact.
      function caption(selector, text) {
        var el = entry.querySelector(selector);
        if (el && el.textContent !== text) el.textContent = text;
      }
      caption('[data-l2=hidden-required]', 'Turn off Required first.');
      caption('[data-maps-jobs-block] > .form-label:first-child', 'Maps tasks');
      caption('[data-maps-zero-job-banner]', 'Choose a task or turn off Maps.');
      caption('.studio-maps-job-row:has([data-maps-job=auction]) .lg-check-label', 'Auction targeting');
      var help = entry.querySelector('.studio-maps-job-row:has([data-maps-job=auction]) .form-help');
      if (help && help.firstChild && help.firstChild.nodeType === 3 && help.firstChild.data.indexOf('Turn the ZIP') === 0)
        help.firstChild.data = 'Allow/block by state, city or ZIP. ';
      entry.querySelectorAll('.form-label,option').forEach(function (el) {
        if (el.textContent === 'Also fill these fields from the resolved address') {
          if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.value = el.value;
          el.textContent = 'Fill address fields';
        }
      });
      var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
      var state = studio && studio.state && studio.state();
      if (entry.dataset.inspEntry === 'part-number') {
        var hint = entry.querySelector('[data-l2=units-hint]');
        var unit = hint && !hint.hidden && hint.querySelector('[data-unit-label=a]');
        entry.querySelectorAll('[data-insp-control$="/lowest"] input + .form-help,[data-insp-control$="/highest"] input + .form-help').forEach(function (suffix) {
          var text = unit ? unit.textContent : '';
          if (suffix.textContent !== text) suffix.textContent = text;
        });
      }
      entry.querySelectorAll('[data-choice-field=analytics_id]').forEach(function (input) {
        if (input.placeholder !== 'Analytics ID') input.placeholder = 'Analytics ID';
      });
      entry.querySelectorAll('.lg-choice-valuebox [data-choice-field=value]').forEach(function (input) {
        if (input.previousElementSibling?.hasAttribute('data-value-label')) return;
        var label = document.createElement('label');
        label.className = 'lg-choice-cell-label';
        label.setAttribute('data-value-label', '');
        label.textContent = 'Fixed value';
        if (!input.id) input.id = 'studio-value-' + (++fieldNameIndex);
        label.htmlFor = input.id;
        input.before(label);
      });
      // Presets, unit pickers and their numeric fields share the setting's visible caption.
      entry.querySelectorAll('[data-look-key]').forEach(function (row) {
        var caption = row.querySelector(':scope > [data-part-caption]');
        if (!caption) return;
        if (!caption.id) caption.id = 'studio-setting-' + (++fieldNameIndex);
        row.querySelectorAll('input:not([aria-labelledby]),select:not([aria-labelledby])').forEach(function (input) {
          if (!input.closest('label') && !input.labels?.length) input.setAttribute('aria-labelledby', caption.id);
        });
      });
      entry.querySelectorAll('.lg-choice-cell-label,.lg-choice-style-label').forEach(function (name) {
        name.toggleAttribute('data-insp-label', true);
      });
      var palette = state && state.design_overrides && state.design_overrides.palette || {};
      entry.querySelectorAll('[data-studio-colour],[data-look-control=colour]').forEach(function (box) { colourBox(box, palette); });
      if (entry.matches('[data-insp-entry=part-checkout],[data-insp-entry=part-addon-offer]')) messageLabels(entry);
      // Some editors show the same destination in a second, saved-only list.
      // Share labels by destination ID, never by the spelling of a name.
      var popups = entry.querySelectorAll('select[data-popup-list], select[data-l2=after-popup], select[data-l2=link-popup]');
      var names = new Map();
      popups.forEach(function (list) {
        Array.from(list.options).forEach(function (option) {
          if (option.value && !option.matches('[data-m06-kept],[data-saved-destination]')) names.set(option.value, option.textContent);
        });
      });
      popups.forEach(function (list) {
        list.querySelectorAll('[data-m06-kept],[data-saved-destination]').forEach(function (option) {
          var name = names.get(option.value);
          if (name && option.textContent !== name) option.textContent = name;
        });
      });
      entry.querySelectorAll('[data-insp-rule-summary]').forEach(function (summary) {
        var longName = 'Came back from payment without paying';
        if (summary.textContent.includes(longName)) summary.textContent = summary.textContent.replaceAll(longName, listNames[longName]);
      });
      entry.querySelectorAll('option,a[data-insp-timer-values],.m07-head>span,[data-part-caption],.form-label,.studio-panel-eyebrow,legend,summary,label,th,p,button:not([data-insp-option]),[data-look-control=number]>span').forEach(function (el) {
        // Offer and destination pickers mix generated actions with editable names.
        if (el.tagName === 'OPTION' && el.closest('[data-insp-entry=part-checkout],[data-insp-entry=part-addon-offer],[data-insp-entry=part-exit-offer],[data-insp-entry=part-create-account]')) {
          var original = el.text.trim();
          var action = original;
          if (original === 'Close, keep today’s prices' ||
              original === 'Choose an offer or auction' && !el.value ||
              original === 'Same offer the visitor just paid with' && el.value === 'follow_payment' ||
              original === 'Apply price, next pop-up') action = listNames[original];
          else if (/^(Apply price, go to: |Go to: )/.test(original)) action = shortChoice(el, original);
          if (action !== original && el.label !== action) el.label = action;
        }
        // Mixed lists also contain operator names. Only caption built-in entries.
        if (el.tagName === 'OPTION') {
          var builtIn = el.text.trim();
          // Value pickers can prefix the reference with the source kind.
          var readyId = el.value.match(/ready:(click_aleid|click_alart|link_discount_code|link_referral_code|screen_report_name|ab_report_name)$/);
          if (readyId) {
            var valueName = nameOf({ id: readyId[0], label: builtIn });
            if (el.label !== valueName) el.label = valueName;
          }
          var moment = el.value.match(/ready:m_[a-z0-9_]+$/);
          if (moment && builtIn.startsWith('This moment: ')) {
            var eventName = nameOf({ id: moment[0], label: builtIn });
            if (el.label !== eventName) el.label = eventName;
          }
          var fixed = /^(?:.*:)?ready:/.test(el.value) || el.value === 'dyn:l11:already_customer' ||
            el.value === 'dyn:l9:back_from_payment' ||
            el.closest('[data-inspector-reqcond=when]') && !el.value ||
            el.value === 'country_name' || el.value === 'list_each';
          if (el.closest('[data-insp-control$="/middle-colour"]') && builtIn === 'Blend start and end') fixed = true;
          if (fixed && Object.hasOwn(listNames, builtIn) && el.label !== listNames[builtIn]) el.label = listNames[builtIn];
        }
        if (el.closest(entryLists + ',select[data-insp-list],[data-m06-answer],[data-plan-key] button[aria-pressed],[data-addon-switches],[data-m07-answer],[data-studio-user-name]')) return;
        if (el.closest('[data-studio-activity],[data-studio-vertical],[data-studio-colour],[data-look-control=colour],[data-choice-bar],[data-insp-row-elsewhere]')) return;
        Array.from(el.childNodes).forEach(function (node) {
          if (node.nodeType !== 3) return;
          var text = node.data.trim();
          if (!text) return;
          if (el.matches('label,legend,.form-label,.studio-panel-eyebrow') && /^(Google Maps|Vehicle database)$/.test(text)) el.toggleAttribute('data-studio-heading',true);
          if (text === 'Remove') el.toggleAttribute('data-studio-remove',true);
          if (text.startsWith('Choices come from the vehicle database') || text === 'Vehicle choices update yearly') el.toggleAttribute('data-studio-note',true);
          if (text === 'Source' && el.closest('[data-insp-control$="/answers-come-from"]') && !el.children.length) el.toggleAttribute('data-studio-explanation',true);
          if (/^(em|rem|x|number|custom)$/.test(text) && !el.closest('[data-look-control]')) return;
          var short = Object.hasOwn(wordsFor,text) ? wordsFor[text] : text;
          if (el.tagName === 'BUTTON' && /^Provider values: [0-9]+[/][0-9]+ Offers$/.test(text))
            short = text.replace('Provider values: ', 'Mapped: ');
          if (text === 'disabled' && el.querySelector('[data-choice-disabled]')) short = 'Disabled';
          if (entry.dataset.inspEntry === 'part-trust' && (text === 'Box colour' || el.closest('[data-look-key="box.fill.colour"]') && text === 'Fill colour')) short = 'Background colour';
          if (el.matches('.form-label') && text === 'Overlay colour' && el.closest('[data-insp-control="part-beforeafter/style/overlay-colour"]')) short = 'Label colour';
          if (el.matches('.form-label') && text === 'Fill colour' && el.closest('[data-insp-control="part-ring-loader/style/fill-colour"]')) short = 'Ring colour';
          if (text === 'Box corner radius' && el.closest('[data-part-fold="Corners"]')) short = 'All corners';
          if (entry.dataset.inspEntry === 'part-car' && el.matches('[data-part-caption]') && text === 'Columns') short = 'Answers per row';
          // Some widgets build their own labels and buttons outside the standard choice bar.
          if (el.matches('label,button,option,[data-part-caption],.form-label,legend') && short === text) short = shortChoice(el, text);
          if (el.matches('[data-m07-label]') && text.startsWith('Message for ')) {
            var value = text.slice(12).replace(/^[“"]|[”"]$/g, '');
            var letters = Array.from(value);
            mark(el, 'title', 'Message: ' + value);
            short = 'Message: ' + letters.slice(0,24).join('') + (letters.length > 24 ? '…' : '');
          }
          if (text.startsWith('Sale price until ')) short = 'Timed sale price';
          if (text.startsWith('One plan, more settings')) short = text.replace(/^One plan, more settings(?: [(](.*)[)])?$/, function (_, plan) {
            return plan ? 'More in ' + plan.replace(/^Option /, '') : 'Plan details';
          });
          if (el.tagName === 'OPTION') {
            short = short.replace(/^ButtonAnswerGroup /,'Choice ');
            if (/^q_/.test(text) && state && state.content) {
              var part = (state.content.components || []).find(function (part) {
                return [part.question_id, part.question_key, 'q_' + part.question_id].includes(text);
              });
              var props = part && part.props || {};
              short = props.label || props.title || props.question || props.dyn && props.dyn.name || state.headline_text || 'Question';
            }
          }
          if (short === text) return;
          if (el.tagName === 'OPTION') {
            // Legacy widgets still use option text when matching a stored choice.
            if (el.closest('[data-l2=after-then],[data-look-key]') && el.hasAttribute('value')) {
              node.data = short;
            } else if (el.label !== short) el.label = short;
            return;
          }
          if (el.hasAttribute('data-insp-action') && !el.hasAttribute('data-studio-caption')) el.setAttribute('data-studio-caption', text);
          node.data = node.data.replace(text, short);
        });
      });
    }
    function studioRows(entry) {
      entry.querySelectorAll('[data-inspector-choices],[data-other-values],[data-l2=after-popup-answers]').forEach(function (list) {
        if (list.matches('[data-inspector-choices]')) {
          // Keep the six-row viewport compact while retaining the group title on every answer.
          Array.from(list.children).forEach(function (row) {
            var more = row.querySelector('[data-answer-more]');
            var group = row.querySelector('[data-choice-cell=group_title]');
            if (!more || !group) return;
            if (list.children[6] && group.parentNode !== more) more.insertBefore(group, more.querySelector(':scope > [data-choice-provider]'));
            if (!list.children[6] && group.parentNode === more) more.before(group);
          });
        }
        var last = list.children[5];
        if (!last || !list.children[6]) {
          if (list.style.maxHeight) list.style.removeProperty('max-height');
          return;
        }
        if (!list.clientWidth) return;
        var height = Math.ceil(last.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop);
        if (list.style.maxHeight !== height + 'px') list.style.maxHeight = height + 'px';
      });
      var list = entry.querySelector('[data-inspector-choices]');
      if (list && entry.dataset.inspEntry === 'part-answers-table') {
        if (!entry.querySelector('[data-answer-head]')) {
          var head = document.createElement('div');
          head.setAttribute('data-answer-head', '');
          head.setAttribute('role', 'row');
          head.innerHTML = '<span role="columnheader">Answer</span><span role="columnheader">Actions</span>';
          list.before(head);
        }
        Array.from(list.children).forEach(function (row) { mark(row, 'role', 'row'); });
      }
      entry.querySelectorAll('[data-quickmap-notsent]').forEach(function (warning) {
        var count = warning.getAttribute('data-quickmap-notsent');
        var note = count + (count === '1' ? ' unmapped answer' : ' unmapped answers');
        if (warning.textContent !== note) warning.textContent = note;
      });
      entry.querySelectorAll('[data-l2=sets-rows] legend').forEach(function (name) {
        Array.from(name.childNodes).forEach(function (node) {
          if (node.nodeType === 3 && node.data.trim() === '"') node.remove();
        });
      });
      entry.querySelectorAll('[data-l2=sets-value][placeholder="plan key"]').forEach(function (field) {
        field.placeholder = 'Plan name';
      });
      var help = entry.querySelector('[data-l2=sets-body]>.form-help');
      if (help && help.textContent.includes('plan key')) help.textContent = 'Leave blank to keep existing values.';

      // Empty target lists can be rebuilt on focus. A placeholder must never dispatch an edit.
      var unsetLists = 'select[data-l2=after-delay],select[data-l2=after-popup],' +
        '[data-insp-control="part-answer-toast/action/move-on-after"] select,' +
        '[data-insp-control="part-answer-toast/action/pop-up-when-open-a-pop-up"] select';
      entry.querySelectorAll(unsetLists).forEach(function (select) {
        var empty = select.querySelector('[data-studio-unset]');
        if (select.selectedIndex < 0) {
          if (!empty) {
            empty = new Option('Not set', '');
            empty.disabled = true;
            empty.setAttribute('data-studio-unset', '');
            select.add(empty);
          }
          empty.selected = true;
        } else if (empty && !empty.selected) empty.remove();
      });
      entry.querySelectorAll('[data-p08-column]').forEach(function (input) {
        var cell = input.closest('td');
        if (!cell || cell.hasAttribute('data-stage-label')) return;
        cell.setAttribute('data-stage-label', input.getAttribute('aria-label'));
        if (entry.dataset.inspEntry === 'part-plan-stages' && input.dataset.p08Column === 'picture') {
          // Keep each stage's picker and its original handlers together.
          var more = document.createElement('details');
          var title = document.createElement('summary');
          title.textContent = 'Picture link';
          mark(input, 'aria-label', title.textContent);
          more.appendChild(title);
          while (cell.firstChild) more.appendChild(cell.firstChild);
          cell.appendChild(more);
        }
      });
      entry.querySelectorAll('[data-answer-more] > [data-answer-format]').forEach(function (tools) {
        var label = tools.closest('.lg-choice-row')?.querySelector('[data-choice-cell=label]');
        if (label) label.appendChild(tools);
      });
      entry.querySelectorAll('[data-insp-control="part-question-group/action/save-the-answer-as"],[data-insp-control="part-email/content/if-this-email-already-has-an-app-account"]').forEach(function (field) {
        var source = field.querySelector('input:disabled');
        if (!source) return;
        var plain = field.querySelector('[data-plain-value]');
        if (!plain) {
          plain = document.createElement('div');
          plain.setAttribute('data-plain-value','');
          source.after(plain);
        }
        var url = source.value === 'No app account sign-up in Funnel connections.' && window.__LG_INSPECTOR__.connectionsUrl();
        if (plain.lastValue === source.value && plain.lastUrl === url) return;
        plain.lastUrl = url;
        plain.lastValue = source.value;
        plain.textContent = source.value;
        if (url) {
          plain.textContent = 'No sign-up connected. ';
          var link = plain.appendChild(document.createElement('a'));
          link.textContent = 'Funnel connections';
          link.href = url;
        }
      });
      entry.querySelectorAll('[data-p10-rating-variable],[data-insp-control$="/pre-picked-answer"]:not([data-insp-control^=part-yes-no]) select').forEach(function (select) {
        if (!select.hasAttribute('data-entry-list')) select.setAttribute('data-entry-list','');
      });
      var small = entry.querySelector('[data-insp-control="part-highlight/content/small-line"] input');
      if (small && small.placeholder !== 'e.g. Published in a journal') small.placeholder = 'e.g. Published in a journal';
      // Highlight's number picker has its own range and format handlers.
      // Keep those actions on the same pair used by other value boxes.
      entry.querySelectorAll('[data-insp-control="part-highlight/content/or-a-value"] button').forEach(function (button) {
        if (button.textContent === '+ Value') {
          mark(button, 'aria-label', 'Insert value');
          var source = button.parentElement.querySelector('select[aria-label="Use a value"]');
          if (source && !button.hasAttribute('data-dyn-var-target')) {
            // Delegate to the section picker, then pass the selected ID through
            // the existing Highlight endpoint and format change handler.
            var bridge = document.createElement('input');
            bridge.type = 'hidden';
            bridge.id = 'studio-highlight-value-' + (++highlightPickerId);
            button.parentElement.appendChild(bridge);
            button.setAttribute('data-dyn-var-target', bridge.id);
            bridge.addEventListener('change', function () {
              var spans = JSON.parse(bridge.getAttribute('data-dyn-spans') || '{}');
              var ref = spans[bridge.value.slice(bridge.value.lastIndexOf('{{v:') + 4,-2)];
              if (!ref) return;
              if (!Array.from(source.options).some(function (option) { return option.value === ref.var; }))
                source.add(new Option(ref.var,ref.var));
              source.value = ref.var;
              source.dispatchEvent(new Event('change',{bubbles:true}));
            });
          }
        } else if (button.textContent === 'Format of a value…') {
          button.textContent = 'Format';
          mark(button, 'aria-label', 'Format value');
        }
      });
      var number = entry.querySelector('[data-insp-control="part-highlight/content/the-number"] [data-insp-widget-slot]');
      var picker = entry.querySelector('[data-insp-control="part-highlight/content/or-a-value"] [data-p05-row]');
      if (number && picker && !picker.parentElement.hasAttribute('data-number-tools')) {
        var row = number.closest('[data-insp-control]');
        picker.parentElement.setAttribute('data-number-tools', '');
        row.after(picker.parentElement);
      }
      studioWords(entry);
      labelFields(entry);
      compactRows(entry);
      entry.querySelectorAll('details.lg-insp-group').forEach(function (group) {
        var heading = group.firstElementChild.textContent.trim().replace(/ [(][0-9]+[)]$/, '');
        var first = Array.from(group.children).find(function (row) {
          return !row.matches('summary,[hidden],[data-insp-off],[data-insp-empty],[data-studio-blank]') && !gone(row) &&
            !(getComputedStyle(row).display === 'contents' && Array.from(row.children).every(gone));
        });
        // Hidden fields can precede the first switch in a disclosure.
        if (group.firstSetting !== first) {
          if (group.firstSetting) group.firstSetting.removeAttribute('data-first-setting');
          if (first) first.setAttribute('data-first-setting', '');
          group.firstSetting = first;
        }
        var caption = first && first.querySelector(':scope > .form-label,:scope > [data-part-caption],:scope > [data-insp-control] > .form-label');
        var repeat = caption && !first.querySelector('[data-here-dot]') && !caption.children.length && (caption.textContent.trim() === heading ||
          (first.dataset.inspControl || '').startsWith('part-checkout/content/busy-please-wait'));
        if (group.repeatLabel && group.repeatLabel !== caption) group.repeatLabel.removeAttribute('data-fold-repeat');
        if (caption) caption.toggleAttribute('data-fold-repeat', repeat);
        group.repeatLabel = repeat ? caption : null;
      });
      // A row that moved to another fold lost its mark when its old fold gave it up.
      entry.querySelectorAll('details.lg-insp-group').forEach(function (group) {
        if (group.firstSetting && !group.firstSetting.hasAttribute('data-first-setting')) group.firstSetting.setAttribute('data-first-setting', '');
      });
      entry.querySelectorAll('[data-choice-bar]').forEach(function (bar) {
        if (!bar.choiceOwner || bar.choiceOwner.multiple || bar.previousElementSibling !== bar.choiceOwner) bar.remove();
      });
      entry.querySelectorAll('.studio-segmented > button:not([data-insp-action])').forEach(function (button) {
        if (!button.hasAttribute('aria-pressed')) button.fromClass = true;
        else if (button.className === button.previousClass) return;
        button.previousClass = button.className;
        if (!button.fromClass) return;
        var pressed = String(button.classList.contains('active') || button.classList.contains('selected'));
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      });
      var head = entry.querySelector(':scope > .builder-group');
      if (head && !head.children.length && entry.dataset.inspEntry !== 'section-settings') {
        var title = document.createElement('b'), icon = document.createElement('span');
        title.textContent = head.textContent.replace(' inside a section', '');
        icon.textContent = title.textContent === 'Answers table' ? '▦' : '▣';
        icon.setAttribute('aria-hidden','true');
        head.replaceChildren(icon, title);
      }
      var heading = head && head.querySelector('b');
      if (heading) mark(heading, 'title', heading.textContent);
      entry.querySelectorAll('fieldset:has(> label > [data-l2=media-place])').forEach(function (field) {
        var bar = document.createElement('div');
        bar.setAttribute('role', 'radiogroup');
        bar.setAttribute('aria-label', 'Place');
        field.querySelectorAll(':scope > label').forEach(function (label) { bar.appendChild(label); });
        field.appendChild(bar);
      });
      entry.querySelectorAll('[data-insp-widget-slot] p:has(a)').forEach(function (line) {
        if (line.textContent.startsWith('No app account sign-up in ')) line.replaceChildren('No sign-up connected. ', line.querySelector('a'));
      });
      entry.querySelectorAll('[data-insp-widget-slot]:not(:has(*)),' +
        'p[role=status],[data-insp-widget-slot] small,[data-m03-note],[data-l2=after-at-once-note]>span,.form-help:not(:has(*)),.form-hint:not(:has(*)),output:not(:has(*)),[data-r6p09-nudge]').forEach(function (note) {
        var words = note.textContent.trim();
        if (words.startsWith('No funnel uses this screen yet. Add it to a funnel')) note.textContent = 'Add this screen to a funnel first.';
        if (words === 'No app account sign-up in Funnel connections.') note.textContent = 'No sign-up connected.';
        if (words === '% of text size (80–300)') note.textContent = '% (80-300)';
        if (words === 's (funnel default 2 to 10)') note.textContent = 's (2–10)';
        if (words === 's from screen entry' || entry.dataset.inspEntry === 'part-line-chart' && words.startsWith('s,')) note.textContent = 's';
        if (words === 'px, up to the row width') note.textContent = 'px';
        if (words.startsWith('Saved before this setting:')) note.textContent = 'Older setting kept.';
        if (note.closest('[data-insp-control$="/all-bars-take"]') && words.startsWith('s,')) note.textContent = 's';
        else if (/^(px|items) /i.test(words) && note.matches('.form-help')) note.textContent = words.split(' ')[0];
        else if (/^No question part:/.test(words)) note.textContent = 'Buttons only close this pop-up';
        else if (note.matches('[data-m04-height-note]') && /^[0-9]+ px[.]/.test(words)) note.textContent = words.split('.')[0];
        else if (words === 'Parts with their own look keep it.') note.textContent = 'Custom looks stay';
        if (words.startsWith('Move on at once needs this to be')) note.textContent = 'Needs to be the only question on the screen.';
        if (words.startsWith('Move on at once needs a tap')) note.textContent = 'Needs a tap answer.';
        if (words.startsWith('Move on at once needs a question')) note.textContent = 'Needs an always visible question.';
        if (words.startsWith('Used when After an answer')) note.textContent = 'Used only when After an answer waits.';
        var omit = words === 'same person and style' || words === 'fills with the first hidden items' ||
          words.startsWith('Turn on Picture changes with an answer to add pictures') ||
          words.startsWith('· read-only · set on that part') || words.includes('position is set in the Quote Builder');
        var prose = note.matches('.form-hint,.form-help:not([role=alert],[role=status],[data-reqcond-sentence],[data-insp-rule-summary])') &&
          note.textContent.trim().split(/\\s+/).length > 6;
        // A row locked because its settings could not be read keeps its reason in sight.
        if (note.matches('[data-insp-unavailable-reason]') && words.includes('could not be loaded')) prose = false;
        note.toggleAttribute('data-studio-explanation', omit || prose);
      });
      entry.querySelectorAll('input[type=checkbox]').forEach(function (input) {
        var row = input.closest('[data-insp-control]');
        if (!row || input.closest('label,td,.studio-row-between') || !row.querySelector(':scope > .form-label')) return;
        row.toggleAttribute('data-switch-row', row.querySelectorAll('input,select,textarea').length === 1);
      });
      entry.querySelectorAll('button:not([aria-pressed]),a').forEach(function (el) {
        var words = el.textContent.trim();
        if (words.endsWith('›')) el.toggleAttribute('data-studio-jump', true);
        if (el.children.length || (el.hasAttribute('data-insp-option') && !/^[←→↑↓] 4 px$/.test(words)
          && !el.closest('[data-insp-control$="/look-for-the-whole-funnel"]'))) return;
        var names = { 'Take out of the row':'Leave the row', 'Move on 0.1 s after the answer':'Wait 0.1 s', 'Use for whole funnel':'Use for funnel', 'Reset to theme':'Use theme',
          'Open in outline':'Settings ›', 'Move to the right column':'Move right', 'Move to the left column':'Move left',
          'Create with AI':'AI image', 'Pick from saved reviews':'Saved reviews', 'Save these for other funnels':'Save set', 'Funnel layout':'Layout', 'Auction rules':'Rules',
          'Follows the theme':'Theme' };
        var short = /^[←→↑↓] 4 px$/.test(words) ? words[0] : Object.hasOwn(names, words) && names[words];
        if (!short) return;
        if (el.hasAttribute('data-insp-action')) mark(el, 'data-studio-caption', words);
        if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', words);
        el.textContent = short;
      });
    }
    function thumbnailState(event) {
      var img = event.target;
      if (!img.matches?.('[data-builder-studio] img.lg-choice-thumb')) return;
      img.toggleAttribute('data-preview-missing', event.type === 'error');
    }
    root.addEventListener('error', thumbnailState, true);
    root.addEventListener('load', thumbnailState, true);
    // Is the last thing one sees of this fold a closed fold: itself, or the last one inside it?
    function endsClosed(fold) {
      while (fold && fold.matches('details[open]')) {
        fold = fold.lastElementChild;
        while (fold && !fold.getBoundingClientRect().height) fold = fold.previousElementSibling;
      }
      return !!fold && fold.matches('details');
    }
    // A widget can replace its slot during populate. Remember the visible control,
    // never the hidden chip clicked by a mirrored list. Stop on the next navigation.
    var placementFocus;
    function forgetPlacement() { placementFocus = null; }
    function rememberPlacement(event) {
      var field = event.target.closest('button,select');
      if (!field || !field.getClientRects().length || !field.closest('[data-builder-studio]')) return;
      var row = field.closest('[data-look-preset],[data-insp-control]');
      var id = row && (row.dataset.lookPreset || row.dataset.inspControl);
      if (!id || !/[/](pull-up-over-the-part-above|fine-tune-position-up-to-48-px-each-way|side-by-side-with-the-next-part|space-above-and-below-overrides-the-section-gap)$/.test(id)) return;
      placementFocus = { id: id, entry: row.closest('[data-insp-entry]'), field: field,
        label: field.tagName === 'BUTTON' ? choiceText(field) : null };
    }
    function restorePlacement(entry) {
      var last = placementFocus;
      if (!last || last.entry !== entry || document.activeElement !== document.body) return;
      var row = entry.querySelector('[data-look-preset="' + last.id + '"]') ||
        entry.querySelector('[data-insp-control="' + last.id + '"]');
      if (!row) return;
      var next = Array.prototype.find.call(row.querySelectorAll(last.label === null ? 'select' : 'button'), function (field) {
        return !field.disabled && field.getClientRects().length && (last.label === null || choiceText(field) === last.label);
      });
      // Removing a custom option can make a list fit as a bar again.
      if (!next && last.label === null) next = row.querySelector('[data-insp-form=joined] button[aria-pressed=true]');
      if (next) {
        last.field = next;
        next.focus({ preventScroll: true });
      }
    }
    document.addEventListener('pointerdown', forgetPlacement, true);
    document.addEventListener('keydown', function (event) { if (event.key === 'Tab') forgetPlacement(); }, true);
    document.addEventListener('focusin', function (event) {
      if (placementFocus && placementFocus.field !== event.target) forgetPlacement();
      if (event.target.matches('[data-choice-field=label]') && event.relatedTarget?.id === 'lg-choice-add') {
        var row = event.target.closest('[data-inspector-choices] > [data-choice-row]:last-child');
        // The add handler focuses before the list and its containing panel finish resizing.
        if (row) setTimeout(function () {
          if (row.contains(document.activeElement)) row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }, 0);
      }
    }, true);
    root.addEventListener('click', rememberPlacement, true);
    root.addEventListener('change', rememberPlacement, true);
    function tidy() {
      var entry = root.querySelector('[data-insp-entry]:not([hidden])');
      if (!entry) return;
      var id = entry.getAttribute('data-insp-entry');
      var studio = entry.closest('[data-builder-studio]') && (id.indexOf('part-') === 0 || id === 'section-settings');
      if (studio) studioRows(entry);
      if (id === 'scr-event-plan') entry.querySelectorAll('[data-l11-cell] select:not([multiple])').forEach(listBar);
      if (entry.closest('[data-insp-native="product-offer"]')) {
        entry.querySelectorAll('[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select:is([name=payment_forecast],[name=paypro_delivery],[name=list_kind])').forEach(listBar);
      }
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
      // The templates Settings host is outside Section Studio.
      if (!studio && id === 'part-defaults') tidyTabs(entry);
      if (studio) {
        Array.from(entry.querySelectorAll('details[data-insp-group],details[data-part-fold]')).reverse().forEach(function (group) {
          var empty = !hasSetting(group) && !group.querySelector('a[href], [data-insp-view], [data-insp-link], [data-m08-plan-links]');
          if (group.hasAttribute('data-studio-blank') !== empty) {
            group.toggleAttribute('data-studio-blank', empty);
            for (var parent = group.parentElement; parent !== entry; parent = parent.parentElement) {
              if (parent.matches('.lg-insp-group')) parent.toggleAttribute('data-insp-empty', !filled(parent));
            }
          }
        });
        entry.querySelectorAll(':is([data-l2=units-start-row],[data-l2=units-start-row]>.lg-insp-control):has(>label:not([hidden])>input[data-l2=units-start])').forEach(function (row) {
          var group = document.createElement('div');
          group.setAttribute('role','radiogroup');
          group.setAttribute('aria-label','Start in');
          row.querySelectorAll(':scope > label:has(>input[data-l2=units-start])').forEach(function (label) { group.appendChild(label); });
          row.appendChild(group);
        });
        Array.prototype.forEach.call(entry.querySelectorAll('[role=radiogroup]'), shapeRadios);
        entry.querySelectorAll('select:not([multiple],[data-insp-list],[data-insp-colour-pick],[data-screen-role])').forEach(function (select) {
          if (!select.closest('[data-defaults-list],[data-insp-control$="/pop-up-frame/shape"],[data-studio-colour],[data-look-control=colour],[data-insp-type=color],[data-insp-form=list],dialog,[role=dialog]')) listBar(select);
        });
        // The unit already stands outside a compact numeric field.
        entry.querySelectorAll('input[type=number][placeholder]').forEach(function (field) {
          var number = field.placeholder.match(/-?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)/);
          if (!number) field.removeAttribute('placeholder');
          else if (field.placeholder !== number[0]) field.placeholder = number[0];
        });
        entry.querySelectorAll('select:not([multiple])').forEach(function (select) {
          var option = select.selectedOptions[0];
          if (!option || select.closest('[data-studio-colour],[data-look-control=colour]')) return;
          var customTitle = (select.inspButtons || option.hasAttribute('data-saved-destination')) && option.title;
          if (option.text.length > 15 || select.inspTitle || customTitle) {
            var title = customTitle || (!option.text.startsWith('Go to:') && option.title && select.hasAttribute('data-entry-list') ? option.title : option.text);
            if (select.title !== title) select.title = title;
            select.inspTitle = true;
          }
        });
        if (id !== 'section-settings') tidyTabs(entry);
        entry.querySelectorAll('[data-insp-tab="Show when"] [data-insp-control$="/show-when"]>.form-label').forEach(function (name) {
          if (id !== 'section-settings' && name.textContent !== 'Show') name.textContent = 'Show';
        });
        restorePlacement(entry);
        // Conditional rows can separate two neighbouring folds in the DOM.
        // A wrapper without a box of its own (display: contents) counts by what stands in it.
        var painted = function (el) { return el.getBoundingClientRect().height || getComputedStyle(el).display === 'contents' && Array.from(el.children).some(painted); };
        entry.querySelectorAll('details.lg-insp-group').forEach(function (fold) {
          var prev = fold.previousElementSibling;
          while (prev && !painted(prev)) prev = prev.previousElementSibling;
          var closed = id === 'part-checkout' && endsClosed(prev);
          fold.toggleAttribute('data-after-closed', closed);
          fold.toggleAttribute('data-after-setting', !!prev && !closed && !prev.matches('details:not([open]),summary'));
        });
      }
    }
    // Both run before the page is painted, so nothing is seen moving.
    new MutationObserver(tidy).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'style', 'aria-pressed', 'disabled', 'class'] });
    new ResizeObserver(tidy).observe(root);
    var frame = document.getElementById('lg-studio-canvas-frame');
    if (frame) frame.addEventListener('load', tidy);
    if (document.fonts) document.fonts.ready.then(tidy);
    root.addEventListener('change', tidy);
    var inspector = window.__LG_INSPECTOR__;
    if (inspector && inspector.on) inspector.on('populate', tidy);
    tidy();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());`;
