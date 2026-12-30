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
    function barRoom(select) {
      var bar = select.nextElementSibling;
      if (bar && bar.choiceOwner !== select) bar = null;
      if (select.selectedIndex < 0 || select.matches(entryLists + ',:has([data-studio-unset])') || select.closest('[data-insp-tab="Show when"],[data-insp-row-elsewhere]') ||
          select.multiple || select.options.length < 2 || select.options.length > 5) return 0;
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
      if (!bar && gone(select)) return 0;
      return width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    }
    function listBar(select, width, checks) {
      if (width === undefined) return;
      var bar = select.nextElementSibling;
      if (bar && bar.choiceOwner !== select) bar = null;
      if (!width || select.matches(entryLists)) {
        if (bar) bar.remove();
        return;
      }
      var options = Array.from(select.options);
      var words = options.map(function (item) { return item.label.trim(); });
      // Grid and flex children can get less than the parent's width.
      // Remember a failed fit so the observer won't recreate the same bar.
      var measure = JSON.stringify([width, words]);
      if (select.inspTooWide === measure || select.hidden || select.style.display === 'none' || words.includes('') || options.some(function (o) { return o.hidden; }) || !fits(words, width)) {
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
      checks.push(function () {
        if (bar.clientWidth && Array.from(bar.children).some(function (b) { return b.scrollWidth > b.clientWidth; })) {
          return function () {
            select.inspTooWide = measure;
            bar.remove();
          };
        }
      });
    }
    // Read every rendered candidate before correcting any of them.
    function measure(checks) {
      return checks.map(function (check) { return check(); }).filter(Boolean);
    }
    function apply(write) { write(); }
`;
const offerBarLists = "[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select[name=payment_forecast],select[name=list_kind]";

// New product offer has no inspector root: it draws the same bars itself. A closed fold has no width, so opening one draws again.
export const offerBarsScript = `
  if (typeof ResizeObserver === 'function') {
    var pen = document.createElement('canvas').getContext('2d');
${goneScript}${choiceBarScript}    function tidy() {
      var selects = Array.from(form.querySelectorAll('${offerBarLists}'));
      var rooms = selects.map(barRoom), checks = [];
      selects.forEach(function (select, i) { listBar(select, rooms[i], checks); });
      measure(checks).forEach(apply);
    }
    tidy();
    // The page's own script sets lists without a change event and adds rows. It hears each press first.
    form.addEventListener('change', tidy);
    form.addEventListener('click', tidy);
    form.addEventListener('toggle', tidy, true);
    new ResizeObserver(tidy).observe(form);
    if (document.fonts) document.fonts.ready.then(tidy);
  }`;

export const inspectorLayoutStyles = `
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
    var holds = 'button,input,select,textarea,a,img,svg,canvas,video,iframe';
${goneScript}    // Does the box hold anything besides its own heading? Works in a closed group too: only display is read.
    function filled(box, hidden) {
      return Array.prototype.some.call(box.childNodes, function (child) {
        if (child.nodeType === 3) return !!child.data.trim();
        if (child.nodeType !== 1 || child.matches('summary,script,style,template') || hidden(child)) return false;
        // A label that holds its own field is not a heading. A help button in a heading doesn't count.
        if (child.matches('.form-label,legend') && child.parentElement === box && box.hasAttribute('data-insp-control') && !child.querySelector('input,select,textarea')) return false;
        return child.matches(holds) || filled(child, hidden);
      });
    }
    // Keep the original buttons as the only owners of values and events. A list
    // merely presses one of them, even when a widget redraws on every edit.
    function mirror(group, buttons, needed) {
      var select = group.inspList;
      if (!needed) {
        if (select) {
          select.remove();
          group.inspList = null;
          if (group.inspShape) group.inspShape = '';
        }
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
      var labels = buttons.map(choiceText);
      var words = labels.map(function (label, i) { return shortChoice(buttons[i], label); });
      // A second press clears Picture cards' tile style. A select cannot
      // reselect its current option, so expose that same action explicitly.
      var tile = group.closest('[data-insp-control="part-picture-answers/style/look"]');
      if (tile) words.push('Plain tile');
      var key = JSON.stringify(words);
      if (key !== select.inspWords) {
        select.inspWords = key;
        select.textContent = '';
        words.forEach(function (word) { select.add(new Option(word, word)); });
      }
      var picked = -1;
      buttons.forEach(function (b, i) {
        if (labels[i] === customChoice && words[i] !== labels[i] && select.options[i].title !== b.title) select.options[i].title = b.title;
        if (select.options[i].disabled !== b.disabled) select.options[i].disabled = b.disabled;
        if (b.checked || b.getAttribute('aria-pressed') === 'true' && (picked < 0 || !group.storyControl)) picked = i;
      });
      var targets = tile ? buttons.concat(buttons[picked]) : buttons;
      if (!select.inspButtons || select.inspButtons.length !== targets.length ||
          targets.some(function (button, i) { return select.inspButtons[i] !== button; })) select.inspButtons = targets;
      if (tile && picked < 0) picked = buttons.length;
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
    var listNames = {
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
      if (item.closest('[data-m06-answer],[data-entry-list],[data-studio-user-name]')) return word;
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
    function flag(el, name, on) {
      if (el.hasAttribute(name) !== !!on) el.toggleAttribute(name, !!on);
    }
    function shapeRadios(group, room, checks) {
      var radios = Array.prototype.slice.call(group.querySelectorAll(':scope > label:not([hidden]) > input[type=radio]'));
      if (!group.querySelector('input[type=radio]')) return;
      if (radios.length < 2) {
        mirror(group, radios, false);
        flag(group, 'data-insp-form', false);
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
      fit(group, radios, room, checks);
    }
    function studioShape(group, room, hidden, checks) {
      if (group.hasAttribute('data-choice-bar') || group.matches('[role=radiogroup]:has(input[type=radio])')) return;
      var list = Array.prototype.filter.call(group.children, function (b) {
        return b.matches('button[aria-pressed]:not([hidden],[data-look-desktop],[data-insp-action]:not([data-insp-option]))') &&
          (group.inspList ? b.style.display !== 'none' : !hidden.has(b));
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
        flag(group, 'data-insp-form', false);
        if (!group.hasAttribute('data-studio-switches')) group.setAttribute('data-studio-switches', '');
        list.forEach(function (b) {
          var word = choiceText(b);
          if (!b.matches('[data-m06-answer]') && Object.hasOwn(listNames,word) && !b.children.length && b.textContent !== listNames[word]) b.textContent = listNames[word];
          if (b.getAttribute('role') !== 'switch') b.setAttribute('role', 'switch');
          if (b.getAttribute('aria-checked') !== b.getAttribute('aria-pressed')) b.setAttribute('aria-checked', b.getAttribute('aria-pressed'));
        });
        return;
      }
      if (list.length < 2) {
        mirror(group, list, false);
        flag(group, 'data-insp-form', false);
        return;
      }
      // Only the alternatives belong in the bar, never tools or fields alongside them.
      if (group.querySelector(':scope > :not(button,[data-insp-list])')) {
        if (!group.matches('.studio-segmented,[data-insp-widget-slot]')) return;
        var bar = document.createElement('div');
        list[0].before(bar);
        list.forEach(function (b) { bar.appendChild(b); });
        group = bar;
        room = undefined;
      }
      fit(group, list, room, checks);
    }
    function fit(group, list, room, checks) {
      if (room === 0) return;
      var labels = list.map(choiceText);
      var words = labels.map(function (label, i) { return shortChoice(list[i], label); });
      // New wrappers have no box yet. Try the joined form and check their actual room with overflow.
      var form = fits(words, room === undefined ? Infinity : room) ? 'joined' : 'list';
      list.forEach(function (item, i) {
        var label = labels[i];
        var short = words[i];
        if (short === label) return;
        // Dispatch the original option even when the bar shows a shorter caption.
        if (item.hasAttribute('data-insp-action') && item.getAttribute('data-studio-caption') !== label) item.setAttribute('data-studio-caption', label);
        if (label === 'Keep side by side on phones' && item.getAttribute('aria-label') === label) item.setAttribute('aria-label', short);
        if (label === customChoice) {
          if (item.inspChoiceName !== label) item.inspChoiceName = label;
          if ((!item.disabled || !item.title) && item.title !== label) item.title = label;
        } else if (!item.dataset.inspOption && !item.hasAttribute('data-account-choice')) return;
        if (item.lastChild && item.lastChild.nodeType === 3 && item.lastChild.data !== short) item.lastChild.data = short;
      });
      // A real flex cell can overflow even when the short words fit on canvas.
      // Retry a rejected row when its room, rendered text or font metrics change.
      function shapeKey(width) {
        pen.font = '600 10.5px Inter, sans-serif';
        var context = [];
        for (var el = group; el && el !== root; el = el.parentElement) {
          context.push(Array.from(el.attributes || [], function (attr) { return [attr.name, attr.value]; }));
        }
        return JSON.stringify([width, words, context, window.devicePixelRatio, list.map(function (item) {
          var cell = item.type === 'radio' ? item.parentElement : item;
          return [cell.innerHTML, pen.measureText(cell.textContent).width, cell.className, cell.style.cssText];
        })]);
      }
      if (form === 'joined' && group.inspList && group.inspShape && group.inspShape === shapeKey(room)) form = 'list';
      if (group.getAttribute('data-insp-form') !== form) group.setAttribute('data-insp-form', form);
      if (form === 'list') return mirror(group, list, true);
      checks.push(function () {
        var width = room === undefined ? group.offsetWidth : room;
        var overflow = room === undefined && !fits(words, width) || list.some(function (item) {
          var cell = item.type === 'radio' ? item.parentElement : item;
          return cell.clientWidth && cell.scrollWidth > cell.clientWidth;
        });
        if (overflow || group.inspList) return function () {
          if (overflow) group.setAttribute('data-insp-form', 'list');
          mirror(group, list, overflow);
          if (overflow) group.inspShape = shapeKey(width);
        };
      });
    }
${choiceBarScript}    function shape(group, writes, checks) {
      var list = Array.prototype.filter.call(group.children, function (b) { return b.matches('button[aria-pressed]') && !gone(b); });
      // Picture tiles, and choices where several can be on, keep their own form.
      if (list.length < 2 || list.some(function (b) { return b.children.length; }) || group.closest('[data-insp-several]')) {
        writes.push(function () {
          flag(group, 'data-insp-form', false);
          if (group.inspShape) group.inspShape = '';
        });
        return;
      }
      var room = group.offsetWidth;
      if (!room) return;
      pen.font = '600 10.5px ' + getComputedStyle(list[0]).fontFamily;
      var need = list.reduce(function (sum, b) { return sum + pen.measureText(b.textContent.trim()).width + 8; }, 2);
      // Another script may answer every write in its rows (inspector/adapter.ts), so the same buttons are measured once.
      var same = [room, need].concat(list.map(function (b) { return b.textContent; })).join('|');
      if (group.inspShape === same) return;
      var form = need <= room ? 'joined' : 'chips';
      if (form === 'joined' && group.getAttribute('data-insp-form') === 'joined') {
        if (group.scrollWidth > group.clientWidth) form = 'chips';
      } else if (form === 'joined' && checks) {
        checks.push(function () {
          if (group.scrollWidth > group.clientWidth) return function () { group.setAttribute('data-insp-form', 'chips'); };
        });
      }
      writes.push(function () {
        group.inspShape = same;
        if (group.getAttribute('data-insp-form') !== form) group.setAttribute('data-insp-form', form);
      });
    }
    var countUp = '/animation/count-up-when-shown', itsRows = ['count-up-from', 'count-up-time', 'several-numbers', 'speed'];
    function hasSetting(tab, hidden) {
      // A closed disclosure still owns its fields. Ignore the tab's own hidden
      // state, and walk only as far as the tab when checking its children.
      return Array.prototype.some.call(tab.querySelectorAll('input:not([type=hidden]),textarea,select,button,[data-insp-rule-summary],[data-reqcond-sentence]'), function (el) {
        if (tab.tagName === 'DETAILS' && el.matches(':disabled')) return false;
        if (el.matches('[data-here-role]:disabled,[data-part-timing],[data-insp-view],.studio-timing-link') || el.closest('summary,[data-insp-pending],.form-help:not([data-reqcond-sentence])')) return false;
        for (; el && el !== tab; el = el.parentElement) if (el.hidden || hidden(el)) return false;
        return true;
      });
    }
    function tidyTabs(entry, hidden, writes) {
      var first, active;
      Array.prototype.forEach.call(entry.querySelectorAll('[data-insp-tab-btn]'), function (button) {
        var name = button.getAttribute('data-insp-tab-btn');
        var tab = entry.querySelector('[data-insp-tab="' + name + '"]');
        var show = tab && hasSetting(tab, hidden);
        if (button.hidden === !!show) writes.push(function () { button.hidden = !show; });
        if (!show) return;
        if (!first) first = button;
        if (!tab.hidden) active = button;
      });
      if (!active && first) writes.push(function () { first.click(); });
    }
    // Take one snapshot per tidy, before formatting writes can force repeated layout.
    // A closed fold still draws its summary and counts for the next fold's spacing.
    var rowSelector = '[data-insp-control],[data-look-key],[data-look-preset],details.lg-insp-group,.lg-choice-row,[data-answer-format],' +
      '[data-p05-item],[data-plan-key],[data-address-row],[data-grid-question-row],[data-r6-review]';
    // A hidden select can still own a visible bar.
    var concealed = '[hidden]:not(select),[data-insp-off],[data-insp-empty],[data-studio-blank],' +
      '[data-look-tab-body][aria-hidden=true],details:not([open]) > :not(summary)';
    function drawn(row) {
      if (row.checkVisibility ? row.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) :
          row.getClientRects().length && getComputedStyle(row).visibility === 'visible') return true;
      return getComputedStyle(row).display === 'contents' && Array.from(row.children).some(drawn);
    }
    function rowScan(entry) {
      var skipped = new Set();
      entry.querySelectorAll(rowSelector).forEach(function (row) {
        if (row.closest(concealed) || !drawn(row)) skipped.add(row);
      });
      return function (selector) {
        return Array.prototype.filter.call(entry.querySelectorAll(selector), function (el) {
          return !el.closest(concealed) && !skipped.has(el.closest(rowSelector));
        });
      };
    }
    // Leave the row itself in its list. Reorder, remove and collect all use that node.
    function compactRows(scan) {
      // Keep every title editable in the list. The icon, second line and
      // row actions use the widget's original nodes and event listeners.
      scan('[data-p05-item]').forEach(function (row) {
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
            button.setAttribute('aria-label', button.textContent);
            button.textContent = button.textContent === 'Move up' ? '↑' : '↓';
          }
          actions.appendChild(button);
        });
        title.appendChild(details);
      });
      scan('[data-plan-key]').forEach(function (row) {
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
      scan('[data-address-row],[data-grid-question-row],[data-r6-review]').forEach(function (row) {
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
      if (select.value && code.lastPick !== key && document.activeElement !== code && code.value !== literal.toUpperCase() &&
          /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(literal)) code.value = literal.toUpperCase();
      if (code.lastPick !== key) code.lastPick = key;
      var role = Object.hasOwn(roles, key) ? key : select.dataset.inspInheritedColour;
      if (!role && option && Object.hasOwn(roles, option.value)) role = option.value;
      if (!role && key === 'Theme card') role = 'card_background';
      var name = screen && !select.value ? 'Theme' : roles[role] || 'Theme';
      if (option && !role && /^(None|Transparent|Follow the line|Automatic)$/.test(option.textContent)) name = option.textContent;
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
    function sizeMessage(box, writes, checks) {
      if (window.CSS?.supports?.('field-sizing', 'content') || !box.clientWidth) return;
      // Measure outside the observed inspector. Resizing the live field
      // temporarily would queue another layout pass on every read.
      var style = getComputedStyle(box);
      var text = box.value || box.placeholder;
      var sizeKey = JSON.stringify([text, style.width, style.font, style.lineHeight]);
      if (box.messageSizeKey === sizeKey) return;
      var styles = {};
      ['width','font','lineHeight','whiteSpace','overflowWrap','padding','border','letterSpacing'].forEach(function (key) {
        styles[key] = style[key];
      });
      var probe;
      writes.push(function () {
        box.messageSizeKey = sizeKey;
        probe = box.cloneNode(false);
        probe.removeAttribute('id');
        probe.value = text;
        probe.style.cssText = 'position:fixed;visibility:hidden;height:0;min-height:0;box-sizing:border-box';
        Object.assign(probe.style, styles);
        document.body.appendChild(probe);
      });
      checks.push(function () {
        var height = (probe.scrollHeight + 2) + 'px';
        return function () {
          probe.remove();
          if (box.style.height !== height) box.style.height = height;
        };
      });
    }
    function messageLabels(entry, scan) {
      scan('th[scope=row] + td > textarea[data-insp-input]').forEach(function (box) {
        var head = box.parentElement.previousElementSibling;
        if (head.hasAttribute('data-message-label')) return;
        box.addEventListener('input', function () {
          var writes = [], checks = [];
          sizeMessage(box, writes, checks);
          writes.forEach(apply);
          measure(checks).forEach(apply);
        });
        box.addEventListener('blur', function () { box.scrollTop = box.scrollLeft = 0; });
        var name = head.textContent.trim();
        head.setAttribute('data-message-label', '');
        head.title = box.title = name;
        if (Object.hasOwn(messageNames, name)) head.textContent = messageNames[name];
        if (name === 'Total changed' && entry.dataset.inspEntry === 'part-addon-offer') head.textContent = 'Add-on total changed';
      });
    }
    function studioWords(entry, scan) {
      var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
      var state = studio && studio.state && studio.state();
      var palette = state && state.design_overrides && state.design_overrides.palette || {};
      scan('[data-studio-colour],[data-look-control=colour]').forEach(function (box) { colourBox(box, palette); });
      if (entry.matches('[data-insp-entry=part-checkout],[data-insp-entry=part-addon-offer]')) messageLabels(entry, scan);
      // Some editors show the same destination in a second, saved-only list.
      // Share labels by destination ID, never by the spelling of a name.
      var popupLists = 'select[data-popup-list], select[data-l2=after-popup], select[data-l2=link-popup]';
      var names = new Map();
      entry.querySelectorAll(popupLists).forEach(function (list) {
        Array.from(list.options).forEach(function (option) {
          if (option.value && !option.matches('[data-m06-kept],[data-saved-destination]')) names.set(option.value, option.textContent);
        });
      });
      scan(popupLists).forEach(function (list) {
        list.querySelectorAll('[data-m06-kept],[data-saved-destination]').forEach(function (option) {
          var name = names.get(option.value);
          if (name && option.textContent !== name) option.textContent = name;
        });
      });
      scan('option,.m07-head>span,[data-part-caption],.form-label,.studio-panel-eyebrow,legend,summary,label,th,p,button:not([data-insp-option]),[data-look-control=number]>span').forEach(function (el) {
        if (el.closest(entryLists + ',select[data-insp-list],[data-m06-answer],[data-plan-key] button[aria-pressed],[data-addon-switches],[data-m07-answer],[data-studio-user-name]')) return;
        if (el.closest('[data-studio-activity],[data-studio-vertical],[data-studio-colour],[data-look-control=colour],[data-choice-bar],[data-insp-row-elsewhere]')) return;
        Array.from(el.childNodes).forEach(function (node) {
          if (node.nodeType !== 3) return;
          var text = node.data.trim();
          if (!text) return;
          if (el.matches('label,legend,.form-label,.studio-panel-eyebrow') && /^(Google Maps|Vehicle database)$/.test(text)) flag(el, 'data-studio-heading',true);
          if (text === 'Remove') flag(el, 'data-studio-remove',true);
          if (text.startsWith('Choices come from the vehicle database') || text === 'Vehicle choices update yearly') flag(el, 'data-studio-note',true);
          if (text === 'Source' && el.closest('[data-insp-control$="/answers-come-from"]') && !el.children.length) flag(el, 'data-studio-explanation',true);
          if (/^(em|rem|x|number|custom)$/.test(text) && !el.closest('[data-look-control]')) return;
          var short = Object.hasOwn(wordsFor,text) ? wordsFor[text] : text;
          if (text === 'disabled' && el.querySelector('[data-choice-disabled]')) short = 'Disabled';
          if (entry.dataset.inspEntry === 'part-trust' && (text === 'Box colour' || el.closest('[data-look-key="box.fill.colour"]') && text === 'Fill colour')) short = 'Background colour';
          if (el.matches('.form-label') && text === 'Overlay colour' && el.closest('[data-insp-control="part-beforeafter/style/overlay-colour"]')) short = 'Label colour';
          if (el.matches('.form-label') && text === 'Fill colour' && el.closest('[data-insp-control="part-ring-loader/style/fill-colour"]')) short = 'Ring colour';
          if (text === 'Box corner radius' && el.closest('[data-part-fold="Corners"]')) short = 'All corners';
          if (entry.dataset.inspEntry === 'part-car' && el.matches('[data-part-caption]') && text === 'Columns') short = 'Answers per row';
          if (el.matches('label:has(input[name=lg-l3-stick])') && Object.hasOwn(listNames,text)) short = listNames[text];
          if (el.matches('[data-m07-label]') && text.startsWith('Message for ')) {
            var value = text.slice(12).replace(/^[“"]|[”"]$/g, '');
            var letters = Array.from(value);
            el.title = 'Message: ' + value;
            short = 'Message: ' + letters.slice(0,24).join('') + (letters.length > 24 ? '…' : '');
          }
          if (text.startsWith('Sale price until ')) short = 'Timed sale price';
          if (text.startsWith('One plan, more settings')) short = text.replace(/^One plan, more settings(?: [(](.*)[)])?$/, function (_, plan) {
            return plan ? 'More in ' + plan.replace(/^Option /, '') : 'Plan details';
          });
          if (el.tagName === 'OPTION') {
            if (Object.hasOwn(listNames,text)) short = listNames[text];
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
            if (el.label !== short) el.label = short;
            return;
          }
          node.data = node.data.replace(text, short);
        });
      });
    }
    function studioRows(entry, scan) {
      // Empty target lists can be rebuilt on focus. A placeholder must never dispatch an edit.
      var unsetLists = 'select[data-l2=after-delay],select[data-l2=after-popup],' +
        '[data-insp-control="part-answer-toast/action/move-on-after"] select,' +
        '[data-insp-control="part-answer-toast/action/pop-up-when-open-a-pop-up"] select';
      scan(unsetLists).forEach(function (select) {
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
      scan('[data-p08-column]').forEach(function (input) {
        var cell = input.closest('td');
        if (!cell || cell.hasAttribute('data-stage-label')) return;
        cell.setAttribute('data-stage-label', input.getAttribute('aria-label'));
        if (entry.dataset.inspEntry === 'part-plan-stages' && input.dataset.p08Column === 'picture') {
          // Keep each stage's picker and its original handlers together.
          var more = document.createElement('details');
          var title = document.createElement('summary');
          title.textContent = 'Picture link';
          input.setAttribute('aria-label', title.textContent);
          more.appendChild(title);
          while (cell.firstChild) more.appendChild(cell.firstChild);
          cell.appendChild(more);
        }
      });
      scan('[data-answer-more] > [data-answer-format]').forEach(function (tools) {
        var label = tools.closest('.lg-choice-row')?.querySelector('[data-choice-cell=label]');
        if (label) label.appendChild(tools);
      });
      scan('[data-insp-control="part-question-group/action/save-the-answer-as"],[data-insp-control="part-email/content/if-this-email-already-has-an-app-account"]').forEach(function (field) {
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
        plain.textContent = url ? 'No sign-up connected. ' : source.value;
        if (url) {
          var link = plain.appendChild(document.createElement('a'));
          link.textContent = 'Funnel connections';
          link.href = url;
        }
      });
      scan('[data-p10-rating-variable],[data-insp-control$="/pre-picked-answer"]:not([data-insp-control^=part-yes-no]) select').forEach(function (select) {
        if (!select.hasAttribute('data-entry-list')) select.setAttribute('data-entry-list','');
      });
      var small = scan('[data-insp-control="part-highlight/content/small-line"] input')[0];
      if (small && small.placeholder !== 'e.g. Published in a journal') small.placeholder = 'e.g. Published in a journal';
      // Highlight's number picker has its own range and format handlers.
      // Keep those actions on the same pair used by other value boxes.
      scan('[data-insp-control="part-highlight/content/or-a-value"] button').forEach(function (button) {
        if (button.textContent === '+ Value') {
          button.textContent = '{+}';
          button.setAttribute('aria-label', 'Insert value');
        } else if (button.textContent === 'Format of a value…') {
          button.textContent = 'Format';
          button.setAttribute('aria-label', 'Format value');
        }
      });
      var number = scan('[data-insp-control="part-highlight/content/the-number"] [data-insp-widget-slot]')[0];
      var picker = scan('[data-insp-control="part-highlight/content/or-a-value"] [data-p05-row]')[0];
      if (number && picker && !picker.parentElement.hasAttribute('data-number-tools')) {
        var row = number.closest('[data-insp-control]');
        picker.parentElement.setAttribute('data-number-tools', '');
        row.after(picker.parentElement);
      }
      studioWords(entry, scan);
      compactRows(scan);
    }
    function markFirst(groups, firstRows) {
      groups.forEach(function (group, i) {
        var heading = group.firstElementChild.textContent.trim().replace(/ [(][0-9]+[)]$/, '');
        var first = firstRows[i];
        // Hidden fields can precede the first switch in a disclosure.
        if (group.firstSetting !== first) {
          if (group.firstSetting) flag(group.firstSetting, 'data-first-setting', false);
          if (first) flag(first, 'data-first-setting', true);
          group.firstSetting = first;
        }
        var caption = first && first.querySelector(':scope > .form-label,:scope > [data-part-caption],:scope > [data-insp-control] > .form-label');
        var repeat = caption && !first.querySelector('[data-here-dot]') && !caption.children.length && (caption.textContent.trim() === heading ||
          (first.dataset.inspControl || '').startsWith('part-checkout/content/busy-please-wait'));
        if (group.repeatLabel && group.repeatLabel !== caption) flag(group.repeatLabel, 'data-fold-repeat', false);
        if (caption) flag(caption, 'data-fold-repeat', repeat);
        var repeated = repeat ? caption : null;
        if (group.repeatLabel !== repeated) group.repeatLabel = repeated;
      });
      // A row that moved to another fold lost its mark when its old fold gave it up.
      groups.forEach(function (group) {
        if (group.firstSetting && !group.firstSetting.hasAttribute('data-first-setting')) group.firstSetting.setAttribute('data-first-setting', '');
      });
    }
    function studioControls(entry, scan, changes) {
      scan('[data-choice-bar]').forEach(function (bar) {
        if (!bar.choiceOwner || bar.choiceOwner.multiple || bar.previousElementSibling !== bar.choiceOwner) bar.remove();
      });
      scan('.studio-segmented > button:not([data-insp-action])').forEach(function (button) {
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
      if (heading && heading.title !== heading.textContent) changes.push(function () { heading.title = heading.textContent; });
      scan('fieldset:has(> label > [data-l2=media-place])').forEach(function (field) {
        var bar = document.createElement('div');
        bar.setAttribute('role', 'radiogroup');
        bar.setAttribute('aria-label', 'Place');
        field.querySelectorAll(':scope > label').forEach(function (label) { bar.appendChild(label); });
        field.appendChild(bar);
      });
      scan('[data-insp-widget-slot] p:has(a)').forEach(function (line) {
        if (line.textContent.startsWith('No app account sign-up in ')) line.replaceChildren('No sign-up connected. ', line.querySelector('a'));
      });
      scan('[data-insp-widget-slot]:not(:has(*)),' +
        'p[role=status],[data-insp-widget-slot] small,[data-m03-note],[data-l2=after-at-once-note]>span,.form-help:not(:has(*)),.form-hint:not(:has(*)),output:not(:has(*)),[data-r6p09-nudge]').forEach(function (note) {
        var words = note.textContent.trim();
        if (words === 'No app account sign-up in Funnel connections.') note.textContent = 'No sign-up connected.';
        if (words === '% of text size (80–300)') note.textContent = '% (80-300)';
        if (words === 's (funnel default 2 to 10)') note.textContent = 's (2–10)';
        if (words === 's from screen entry') note.textContent = 's';
        if (words === 'px, up to the row width') note.textContent = 'px';
        if (words.startsWith('Saved before this setting:')) note.textContent = 'Older setting kept.';
        if (words.startsWith('s,') && (entry.dataset.inspEntry === 'part-line-chart' || note.closest('[data-insp-control$="/all-bars-take"]'))) note.textContent = 's';
        else if (/^(px|items) /i.test(words) && note.matches('.form-help') && note.textContent !== words.split(' ')[0]) note.textContent = words.split(' ')[0];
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
        flag(note, 'data-studio-explanation', omit || prose);
      });
      scan('input[type=checkbox]').forEach(function (input) {
        var row = input.closest('[data-insp-control]');
        if (!row || input.closest('label,td,.studio-row-between') || !row.querySelector(':scope > .form-label')) return;
        flag(row, 'data-switch-row', row.querySelectorAll('input,select,textarea').length === 1);
      });
      scan('button:not([aria-pressed]),a').forEach(function (el) {
        var words = el.textContent.trim();
        if (words.endsWith('›')) flag(el, 'data-studio-jump', true);
        if (el.children.length || (el.hasAttribute('data-insp-option') && !/^[←→↑↓] 4 px$/.test(words)
          && !el.closest('[data-insp-control$="/look-for-the-whole-funnel"]'))) return;
        var names = { 'Take out of the row':'Leave the row', 'Move on 0.1 s after the answer':'Wait 0.1 s', 'Use for whole funnel':'Use for funnel', 'Reset to theme':'Use theme',
          'Open in outline':'Outline', 'Move to the right column':'Move right', 'Move to the left column':'Move left',
          'Create with AI':'AI image', 'Pick from saved reviews':'Saved reviews', 'Save these for other funnels':'Save set', 'Funnel layout':'Layout', 'Auction rules':'Rules',
          'Follows the theme':'Theme' };
        var short = /^[←→↑↓] 4 px$/.test(words) ? words[0] : Object.hasOwn(names, words) && names[words];
        if (!short) return;
        if (el.hasAttribute('data-insp-action') && el.getAttribute('data-studio-caption') !== words) el.setAttribute('data-studio-caption', words);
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
    function endsClosed(fold, skipped) {
      while (fold && fold.matches('details[open]')) {
        fold = fold.lastElementChild;
        while (fold && (skipped(fold) || !fold.getBoundingClientRect().height)) fold = fold.previousElementSibling;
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
      if (next) return function () {
        if (!entry.contains(next) || document.activeElement !== document.body || placementFocus !== last) return;
        last.field = next;
        next.focus({ preventScroll: true });
      };
    }
    document.addEventListener('pointerdown', forgetPlacement, true);
    document.addEventListener('keydown', function (event) { if (event.key === 'Tab') forgetPlacement(); }, true);
    document.addEventListener('focusin', function (event) {
      if (placementFocus && placementFocus.field !== event.target) forgetPlacement();
    }, true);
    root.addEventListener('click', rememberPlacement, true);
    root.addEventListener('change', rememberPlacement, true);
    function tidy() {
      var entry = root.querySelector('[data-insp-entry]:not([hidden])');
      if (!entry) return;
      var id = entry.getAttribute('data-insp-entry');
      var studio = entry.closest('[data-builder-studio]') && (id.indexOf('part-') === 0 || id === 'section-settings');
      var scan = rowScan(entry);
      var writes = [], checks = [], changes = [], rooms = new Map(), hidden = new Set();
      var selects = [];
      if (studio) {
        if (id === 'part-checkout' || id === 'part-addon-offer') {
          scan('th[scope=row] + td > textarea[data-insp-input]').forEach(function (box) { sizeMessage(box, writes, checks); });
        }
        scan('button[aria-pressed],.studio-segmented > button:not([data-insp-action])').forEach(function (b) {
          var group = b.parentElement;
          if (group.hasAttribute('data-choice-bar')) return;
          if (!rooms.has(group)) rooms.set(group, group.offsetWidth);
          if (!group.inspList && gone(b)) hidden.add(b);
        });
        scan('[role=radiogroup]').forEach(function (group) { rooms.set(group, group.offsetWidth); });
        selects = scan('select:not([multiple],[data-insp-list],[data-insp-colour-pick],[data-screen-role])').filter(function (select) {
          return !select.closest('[data-studio-colour],[data-look-control=colour],[data-insp-type=color],[data-insp-form=list],dialog,[role=dialog]');
        });
      } else {
        new Set(scan('button[aria-pressed]').map(function (b) { return b.parentElement; })).forEach(function (group) {
          if (!group.choiceOwner) shape(group, writes, checks);
        });
      }
      if (id === 'scr-event-plan') selects = scan('[data-l11-cell] select:not([multiple])');
      if (entry.closest('[data-insp-native="product-offer"]')) {
        selects = scan('[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select:is([name=payment_forecast],[name=paypro_delivery],[name=list_kind])');
      }
      var widths = selects.map(barRoom);

      // Apply structural changes and candidate forms together. No geometry reads here.
      writes.forEach(apply);
      if (studio) {
        studioRows(entry, scan);
        studioControls(entry, scan, changes);
      }
      var toggle = entry.querySelector('[data-insp-control="' + id + countUp + '"] input[type="checkbox"]');
      if (toggle) itsRows.forEach(function (key) {
        var row = entry.querySelector('[data-insp-control="' + id + '/animation/' + key + '"]');
        if (row) flag(row, 'data-insp-off', !toggle.checked);
      });
      if (studio) {
        new Set(scan('button[aria-pressed]').map(function (b) { return b.parentElement; })).forEach(function (group) {
          studioShape(group, rooms.get(group), hidden, checks);
        });
        scan(':is([data-l2=units-start-row],[data-l2=units-start-row]>.lg-insp-control):has(>label:not([hidden])>input[data-l2=units-start])').forEach(function (row) {
          var group = document.createElement('div');
          group.setAttribute('role','radiogroup');
          group.setAttribute('aria-label','Start in');
          row.querySelectorAll(':scope > label:has(>input[data-l2=units-start])').forEach(function (label) { group.appendChild(label); });
          row.appendChild(group);
        });
        scan('[role=radiogroup]').forEach(function (group) { shapeRadios(group, rooms.get(group), checks); });
      }
      selects.forEach(function (select, i) {
        if (select.closest(concealed)) return;
        listBar(select, widths[i], checks);
        var bar = select.nextElementSibling;
        if (!studio && bar && bar.choiceOwner === select) {
          checks.push(function () { shape(bar, changes); });
        }
      });

      // Visibility depends on the new rows, switches and forms. Propagate decisions
      // from children to parents in memory, including rows in inactive tabs.
      var empty = new Map(), blank = new Map(), displays = new Map();
      function skipped(el) {
        return (empty.has(el) ? empty.get(el) : el.hasAttribute('data-insp-empty')) ||
          (blank.has(el) ? blank.get(el) : el.hasAttribute('data-studio-blank'));
      }
      function hiddenRow(el) {
        if (skipped(el)) return true;
        // An old empty/blank marker may still be suppressing a newly filled row.
        if (el.hasAttribute('data-studio-blank') || el.hasAttribute('data-insp-empty') && !el.querySelector('input,select,textarea,button,dialog,[role=dialog]')) {
          return el.hidden || el.style.display === 'none' || el.hasAttribute('data-insp-off');
        }
        if (!displays.has(el)) displays.set(el, gone(el));
        return displays.get(el);
      }
      // The Screen timeline is just the heading of the bars below it.
      var boxes = '[data-insp-control]:not([data-insp-control$="/screen-timeline-read-only"]),.lg-insp-group';
      var folds = 'details[data-insp-group],details[data-part-fold]';
      Array.from(entry.querySelectorAll(studio ? boxes + ',' + folds : boxes)).reverse().forEach(function (box) {
        if (box.matches(boxes)) empty.set(box, !filled(box, hiddenRow));
        if (studio && box.matches(folds)) {
          blank.set(box, !hasSetting(box, hiddenRow) && !box.querySelector('a[href], [data-insp-view], [data-insp-link], [data-m08-plan-links]'));
        }
      });
      if (studio) {
        var groups = scan('details.lg-insp-group[open]');
        var firstRows = groups.map(function (group) {
          return Array.from(group.children).find(function (row) {
            if (row.matches('summary,[hidden],[data-insp-off],[data-insp-empty],[data-studio-blank]') || !skipped(group) && skipped(row)) return false;
            var display = getComputedStyle(row).display;
            return display !== 'none' && !(display === 'contents' && Array.from(row.children).every(gone));
          });
        });
        if (id !== 'section-settings') tidyTabs(entry, hiddenRow, changes);
        var focus = restorePlacement(entry);
        // Conditional rows can separate neighbouring folds. A display:contents wrapper counts by its children.
        var painted = function (el) {
          return !skipped(el) && (el.getBoundingClientRect().height || getComputedStyle(el).display === 'contents' && Array.from(el.children).some(painted));
        };
        scan('details.lg-insp-group').forEach(function (fold) {
          if (skipped(fold)) return;
          var prev = fold.previousElementSibling;
          while (prev && !painted(prev)) prev = prev.previousElementSibling;
          var closed = id === 'part-checkout' && endsClosed(prev, skipped);
          changes.push(function () {
            flag(fold, 'data-after-closed', closed);
            flag(fold, 'data-after-setting', !!prev && !closed && !prev.matches('details:not([open]),summary'));
          });
        });
      }
      var corrections = measure(checks);
      if (studio) markFirst(groups, firstRows);
      empty.forEach(function (value, box) { flag(box, 'data-insp-empty', value); });
      blank.forEach(function (value, box) { flag(box, 'data-studio-blank', value); });
      changes.forEach(apply);
      corrections.forEach(apply);
      if (studio) {
        // The unit already stands outside a compact numeric field.
        scan('input[type=number][placeholder]').forEach(function (field) {
          var number = field.placeholder.match(/-?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)/);
          if (!number) field.removeAttribute('placeholder');
          else if (field.placeholder !== number[0]) field.placeholder = number[0];
        });
        scan('select:not([multiple])').forEach(function (select) {
          var option = select.selectedOptions[0];
          if (!option || select.closest('[data-studio-colour],[data-look-control=colour]')) return;
          var customTitle = select.inspButtons && option.title;
          if (option.text.length > 15 || select.inspTitle || customTitle) {
            var title = customTitle || (!option.text.startsWith('Go to:') && option.title && select.hasAttribute('data-entry-list') ? option.title : option.text);
            if (select.title !== title) select.title = title;
            if (!select.inspTitle) select.inspTitle = true;
          }
        });
        scan('[data-insp-tab="Show when"] [data-insp-control$="/show-when"]>.form-label').forEach(function (name) {
          if (id !== 'section-settings' && name.textContent !== 'Show') name.textContent = 'Show';
        });
        if (focus) focus();
      }
    }
    // Both run before the page is painted, so nothing is seen moving.
    new MutationObserver(tidy).observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['hidden', 'open', 'aria-hidden', 'data-insp-off', 'data-insp-empty', 'data-studio-blank', 'style', 'aria-pressed', 'disabled', 'class'] });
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
