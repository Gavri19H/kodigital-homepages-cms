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
const goneScript = `    function rawRead(el,key) {
      if (key === 'getComputedStyle') return getComputedStyle(el);
      if (key === 'getBoundingClientRect') return el.getBoundingClientRect();
      return el[key];
    }
    function gone(el) { return layoutRead(el,'getComputedStyle').display === 'none'; }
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
      var parked = parkWide && bar && bar.hidden && !bar.hasAttribute('data-choice-bar');
      function tooWide() {
        if (!bar || parked) return;
        if (!parkWide) return bar.remove();
        // select:has(+[data-choice-bar]) would hide the field as well.
        bar.removeAttribute('data-choice-bar');
        bar.hidden = true;
        bar.style.setProperty('display','none','important');
        if (run?.stats) run.stats.parked++;
      }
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
      if (box.tagName === 'LABEL' && !layoutRead(box,'clientWidth')) box = box.parentElement;
      var width = Math.min(layoutRead(box,'clientWidth'), layoutRead(select.closest('[data-insp-entry]'),'clientWidth'));
      // A list can share a flex line with an action or another field.
      var available = layoutRead(parked ? select : bar || select,'getBoundingClientRect').width;
      if (available && box.querySelector(':scope > :is(button,input,select):not([hidden])') &&
          Array.from(box.children).some(function (child) {
            return child !== select && child !== bar && child.matches('button,input,select') && !gone(child);
          })) width = Math.min(width, available);
      if (!width) return;
      var style = layoutRead(box,'getComputedStyle');
      width -= parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      // Grid and flex children can get less than the parent's width.
      // Remember a failed fit so the observer won't recreate the same bar.
      var measure = JSON.stringify(rangeWide ? words : [width, words]);
      var failures = rangeWide && (select.wideByWords || (select.wideByWords = new Map()));
      if (rangeWide ? width <= failures.get(measure) : select.inspTooWide === measure) {
        if (rangeWide && run?.stats) run.stats.rangeHits++;
        tooWide();
        return;
      }
      if (select.hidden || ((!bar || parked) && gone(select)) || select.style.display === 'none' || words.includes('') || options.some(function (o) { return o.hidden; })) {
        if (bar && !parked) bar.remove();
        return;
      }
      if (!fits(words, width)) {
        if (rangeWide) failures.set(measure, width);
        tooWide();
        return;
      }
      if (parked) {
        bar.setAttribute('data-choice-bar', '');
        bar.hidden = parked = false;
        bar.style.removeProperty('display');
        if (run?.stats) run.stats.reused++;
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
        made(bar);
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
      if (layoutRead(bar,'clientWidth') && Array.from(bar.children).some(function (b) { return layoutRead(b,'scrollWidth') > layoutRead(b,'clientWidth'); })) {
        if (rangeWide) failures.set(measure, width); // (0, largest measured failure]
        else select.inspTooWide = measure;
        tooWide();
      }
    }
`;
const offerBarLists = "[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select[name=payment_forecast],select[name=list_kind]";

// New product offer has no inspector root: it draws the same bars itself. A closed fold has no width, so opening one draws again.
export const offerBarsScript = `
  if (typeof ResizeObserver === 'function') {
    var pen = document.createElement('canvas').getContext('2d');
    var layoutRead = rawRead, parkWide = false, rangeWide = false;
    function made() {}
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
        if (labels[i] === customChoice && words[i] !== labels[i]) select.options[i].title = b.title;
        if (select.options[i].disabled !== b.disabled) select.options[i].disabled = b.disabled;
        if (b.checked || b.getAttribute('aria-pressed') === 'true' && (picked < 0 || !group.storyControl)) picked = i;
      });
      if (tile) {
        select.inspButtons = buttons.concat(buttons[picked]);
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
      if (select.selectedIndex !== picked) { select.selectedIndex = picked; wrote(); }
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
      if (group.choiceOwner || group.hasAttribute('data-choice-bar') || group.matches('[role=radiogroup]:has(input[type=radio])')) return;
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
      var room = layoutRead(group,'offsetWidth');
      if (!room) return;
      var labels = list.map(choiceText);
      var form = fits(labels.map(function (label, i) { return shortChoice(list[i], label); }), room) ? 'joined' : 'list';
      list.forEach(function (item, i) {
        var label = labels[i];
        var short = shortChoice(item, label);
        if (short === label) return;
        // Dispatch the original option even when the bar shows a shorter caption.
        if (item.hasAttribute('data-insp-action')) item.setAttribute('data-studio-caption', label);
        if (label === 'Keep side by side on phones' && item.getAttribute('aria-label') === label) item.setAttribute('aria-label', short);
        if (label === customChoice) {
          item.inspChoiceName = label;
          if (!item.disabled || !item.title) item.title = label;
        } else if (!item.dataset.inspOption && !item.hasAttribute('data-account-choice')) return;
        if (item.lastChild && item.lastChild.nodeType === 3 && item.lastChild.data !== short) {
          if (item.matches('button[data-insp-action]')) item.setAttribute('data-studio-caption', label);
          item.lastChild.data = short;
        }
      });
      if (group.getAttribute('data-insp-form') !== form) group.setAttribute('data-insp-form', form);
      if (form === 'joined' && list.some(function (item) {
        var cell = item.type === 'radio' ? item.parentElement : item;
        return layoutRead(cell,'clientWidth') && layoutRead(cell,'scrollWidth') > layoutRead(cell,'clientWidth');
      })) {
        form = 'list';
        group.setAttribute('data-insp-form', form);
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
      var room = layoutRead(group,'offsetWidth');
      if (!room) return;
      pen.font = '600 10.5px ' + layoutRead(list[0],'getComputedStyle').fontFamily;
      var need = list.reduce(function (sum, b) { return sum + pen.measureText(b.textContent.trim()).width + 8; }, 2);
      // Another script may answer every write in its rows (inspector/adapter.ts), so the same buttons are measured once.
      var same = [room, need].concat(list.map(function (b) { return b.textContent; })).join('|');
      if (group.inspShape === same) return;
      group.inspShape = same;
      group.setAttribute('data-insp-form', need <= room ? 'joined' : 'chips');
      if (layoutRead(group,'scrollWidth') > layoutRead(group,'clientWidth')) group.setAttribute('data-insp-form', 'chips'); // a word would be cut off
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
      // Keep every title editable in the list. The icon, second line and
      // row actions use the widget's original nodes and event listeners.
      scan(entry, '[data-p05-item]').forEach(function (row) {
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
      scan(entry, '[data-plan-key]').forEach(function (row) {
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
      scan(entry, '[data-address-row],[data-grid-question-row],[data-r6-review]').forEach(function (row) {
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
          /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(literal)) { code.value = literal.toUpperCase(); wrote(); }
      code.lastPick = key;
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
        if (spot.value !== colour.slice(0,7).toLowerCase()) { spot.value = colour.slice(0,7); wrote(); }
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
    function sizeMessage(box) {
      if (!layoutRead(box,'clientWidth') || window.CSS?.supports?.('field-sizing', 'content')) return;
      // Measure outside the observed inspector. Resizing the live field
      // temporarily would queue another layout pass on every read.
      var style = layoutRead(box,'getComputedStyle');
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
      scan(entry, 'th[scope=row] + td > textarea[data-insp-input]').forEach(function (box) {
        var head = box.parentElement.previousElementSibling;
        sizeMessage(box);
        if (head.hasAttribute('data-message-label')) return;
        box.addEventListener('input', function () { sizeMessage(box); });
        box.addEventListener('blur', function () { box.scrollTop = box.scrollLeft = 0; });
        var name = head.textContent.trim();
        head.setAttribute('data-message-label', '');
        head.title = box.title = name;
        if (Object.hasOwn(messageNames, name)) head.textContent = messageNames[name];
        if (name === 'Total changed' && entry.dataset.inspEntry === 'part-addon-offer') head.textContent = 'Add-on total changed';
      });
    }
    function studioWords(entry) {
      var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
      var state = studio && studio.state && studio.state();
      var palette = state && state.design_overrides && state.design_overrides.palette || {};
      scan(entry, '[data-studio-colour],[data-look-control=colour]').forEach(function (box) { colourBox(box, palette); });
      if (entry.matches('[data-insp-entry=part-checkout],[data-insp-entry=part-addon-offer]')) messageLabels(entry);
      // Some editors show the same destination in a second, saved-only list.
      // Share labels by destination ID, never by the spelling of a name.
      var popups = scan(entry, 'select[data-popup-list], select[data-l2=after-popup], select[data-l2=link-popup]');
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
      scan(entry, 'option,.m07-head>span,[data-part-caption],.form-label,.studio-panel-eyebrow,legend,summary,label,th,p,button:not([data-insp-option]),[data-look-control=number]>span').forEach(function (el) {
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
    function studioRows(entry) {
      // Empty target lists can be rebuilt on focus. A placeholder must never dispatch an edit.
      var unsetLists = 'select[data-l2=after-delay],select[data-l2=after-popup],' +
        '[data-insp-control="part-answer-toast/action/move-on-after"] select,' +
        '[data-insp-control="part-answer-toast/action/pop-up-when-open-a-pop-up"] select';
      scan(entry, unsetLists).forEach(function (select) {
        var empty = select.querySelector('[data-studio-unset]');
        if (select.selectedIndex < 0) {
          if (!empty) {
            empty = new Option('Not set', '');
            empty.disabled = true;
            empty.setAttribute('data-studio-unset', '');
            select.add(empty);
          }
          empty.selected = true; wrote();
        } else if (empty && !empty.selected) empty.remove();
      });
      scan(entry, '[data-p08-column]').forEach(function (input) {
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
      scan(entry, '[data-answer-more] > [data-answer-format]').forEach(function (tools) {
        var label = tools.closest('.lg-choice-row')?.querySelector('[data-choice-cell=label]');
        if (label) label.appendChild(tools);
      });
      scan(entry, '[data-insp-control="part-question-group/action/save-the-answer-as"],[data-insp-control="part-email/content/if-this-email-already-has-an-app-account"]').forEach(function (field) {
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
      scan(entry, '[data-p10-rating-variable],[data-insp-control$="/pre-picked-answer"]:not([data-insp-control^=part-yes-no]) select').forEach(function (select) {
        if (!select.hasAttribute('data-entry-list')) select.setAttribute('data-entry-list','');
      });
      var small = entry.querySelector('[data-insp-control="part-highlight/content/small-line"] input');
      if (small && small.placeholder !== 'e.g. Published in a journal') small.placeholder = 'e.g. Published in a journal';
      // Highlight's number picker has its own range and format handlers.
      // Keep those actions on the same pair used by other value boxes.
      scan(entry, '[data-insp-control="part-highlight/content/or-a-value"] button').forEach(function (button) {
        if (button.textContent === '+ Value') {
          button.textContent = '{+}';
          button.setAttribute('aria-label', 'Insert value');
        } else if (button.textContent === 'Format of a value…') {
          button.textContent = 'Format';
          button.setAttribute('aria-label', 'Format value');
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
      compactRows(entry);
      var marks = [];
      scan(entry, 'details.lg-insp-group').forEach(function (group) {
        var heading = group.firstElementChild.textContent.trim().replace(/ [(][0-9]+[)]$/, '');
        var first = Array.from(group.children).find(function (row) {
          return !row.matches('summary,[hidden],[data-insp-off],[data-insp-empty],[data-studio-blank]') && !gone(row) &&
            !(layoutRead(row,'getComputedStyle').display === 'contents' && Array.from(row.children).every(gone));
        });
        // Hidden fields can precede the first switch in a disclosure.
        function mark() {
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
        }
        if (batch) marks.push(mark); else mark();
      });
      marks.forEach(function (fn) { fn(); });
      // A row that moved to another fold lost its mark when its old fold gave it up.
      scan(entry, 'details.lg-insp-group').forEach(function (group) {
        if (group.firstSetting && !group.firstSetting.hasAttribute('data-first-setting')) group.firstSetting.setAttribute('data-first-setting', '');
      });
      scan(entry, '[data-choice-bar]').forEach(function (bar) {
        if (!bar.choiceOwner || bar.choiceOwner.multiple || bar.previousElementSibling !== bar.choiceOwner) bar.remove();
      });
      scan(entry, '.studio-segmented > button:not([data-insp-action])').forEach(function (button) {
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
      if (heading) heading.title = heading.textContent;
      scan(entry, 'fieldset:has(> label > [data-l2=media-place])').forEach(function (field) {
        var bar = document.createElement('div');
        bar.setAttribute('role', 'radiogroup');
        bar.setAttribute('aria-label', 'Place');
        field.querySelectorAll(':scope > label').forEach(function (label) { bar.appendChild(label); });
        field.appendChild(bar);
      });
      scan(entry, '[data-insp-widget-slot] p:has(a)').forEach(function (line) {
        if (line.textContent.startsWith('No app account sign-up in ')) line.replaceChildren('No sign-up connected. ', line.querySelector('a'));
      });
      scan(entry, '[data-insp-widget-slot]:not(:has(*)),' +
        'p[role=status],[data-insp-widget-slot] small,[data-m03-note],[data-l2=after-at-once-note]>span,.form-help:not(:has(*)),.form-hint:not(:has(*)),output:not(:has(*)),[data-r6p09-nudge]').forEach(function (note) {
        var words = note.textContent.trim();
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
      scan(entry, 'input[type=checkbox]').forEach(function (input) {
        var row = input.closest('[data-insp-control]');
        if (!row || input.closest('label,td,.studio-row-between') || !row.querySelector(':scope > .form-label')) return;
        row.toggleAttribute('data-switch-row', row.querySelectorAll('input,select,textarea').length === 1);
      });
      scan(entry, 'button:not([aria-pressed]),a').forEach(function (el) {
        var words = el.textContent.trim();
        if (words.endsWith('›')) el.toggleAttribute('data-studio-jump', true);
        if (el.children.length || (el.hasAttribute('data-insp-option') && !/^[←→↑↓] 4 px$/.test(words)
          && !el.closest('[data-insp-control$="/look-for-the-whole-funnel"]'))) return;
        var names = { 'Take out of the row':'Leave the row', 'Move on 0.1 s after the answer':'Wait 0.1 s', 'Use for whole funnel':'Use for funnel', 'Reset to theme':'Use theme',
          'Open in outline':'Outline', 'Move to the right column':'Move right', 'Move to the left column':'Move left',
          'Create with AI':'AI image', 'Pick from saved reviews':'Saved reviews', 'Save these for other funnels':'Save set', 'Funnel layout':'Layout', 'Auction rules':'Rules',
          'Follows the theme':'Theme' };
        var short = /^[←→↑↓] 4 px$/.test(words) ? words[0] : Object.hasOwn(names, words) && names[words];
        if (!short) return;
        if (el.hasAttribute('data-insp-action')) el.setAttribute('data-studio-caption', words);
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
        while (fold && !layoutRead(fold,'getBoundingClientRect').height) fold = fold.previousElementSibling;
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
    }, true);
    root.addEventListener('click', rememberPlacement, true);
    root.addEventListener('change', rememberPlacement, true);
    function tidyBody() {
      var entry = root.querySelector('[data-insp-entry]:not([hidden])');
      if (!entry) return;
      var id = entry.getAttribute('data-insp-entry');
      var studio = entry.closest('[data-builder-studio]') && (id.indexOf('part-') === 0 || id === 'section-settings');
      census(entry);
      if (studio) studioRows(entry);
      if (id === 'scr-event-plan') scan(entry, '[data-l11-cell] select:not([multiple])').forEach(listBar);
      if (entry.closest('[data-insp-native="product-offer"]')) {
        scan(entry, '[data-l8-product] select:is([name=kind],[name=unit],[name=addon_route]),select:is([name=payment_forecast],[name=paypro_delivery],[name=list_kind])').forEach(listBar);
      }
      var toggle = entry.querySelector('[data-insp-control="' + id + countUp + '"] input[type="checkbox"]');
      if (toggle) itsRows.forEach(function (key) {
        var row = entry.querySelector('[data-insp-control="' + id + '/animation/' + key + '"]');
        if (row) row.toggleAttribute('data-insp-off', !toggle.checked);
      });
      new Set(Array.prototype.map.call(scan(entry, 'button[aria-pressed]'), function (b) { return b.parentElement; })).forEach(shape);
      // Inner boxes first: a group whose rows are all empty is empty too.
      // The Screen timeline row is only the heading of the bars drawn below it (studio/section-view.ts).
      Array.prototype.slice.call(scan(entry, '[data-insp-control]:not([data-insp-control$="/screen-timeline-read-only"]),.lg-insp-group')).reverse().forEach(function (box) {
        box.toggleAttribute('data-insp-empty', !filled(box));
      });
      if (studio) {
        Array.from(scan(entry, 'details[data-insp-group],details[data-part-fold]')).reverse().forEach(function (group) {
          var empty = !hasSetting(group) && !group.querySelector('a[href], [data-insp-view], [data-insp-link], [data-m08-plan-links]');
          if (group.hasAttribute('data-studio-blank') !== empty) {
            group.toggleAttribute('data-studio-blank', empty);
            for (var parent = group.parentElement; parent !== entry; parent = parent.parentElement) {
              if (parent.matches('.lg-insp-group')) parent.toggleAttribute('data-insp-empty', !filled(parent));
            }
          }
        });
        scan(entry, ':is([data-l2=units-start-row],[data-l2=units-start-row]>.lg-insp-control):has(>label:not([hidden])>input[data-l2=units-start])').forEach(function (row) {
          var group = document.createElement('div');
          group.setAttribute('role','radiogroup');
          group.setAttribute('aria-label','Start in');
          row.querySelectorAll(':scope > label:has(>input[data-l2=units-start])').forEach(function (label) { group.appendChild(label); });
          row.appendChild(group);
        });
        Array.prototype.forEach.call(scan(entry, '[role=radiogroup]'), shapeRadios);
        scan(entry, 'select:not([multiple],[data-insp-list],[data-insp-colour-pick],[data-screen-role])').forEach(function (select) {
          if (!select.closest('[data-studio-colour],[data-look-control=colour],[data-insp-type=color],[data-insp-form=list],dialog,[role=dialog]')) listBar(select);
        });
        // The unit already stands outside a compact numeric field.
        scan(entry, 'input[type=number][placeholder]').forEach(function (field) {
          var number = field.placeholder.match(/-?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)/);
          if (!number) field.removeAttribute('placeholder');
          else if (field.placeholder !== number[0]) field.placeholder = number[0];
        });
        scan(entry, 'select:not([multiple])').forEach(function (select) {
          var option = select.selectedOptions[0];
          if (!option || select.closest('[data-studio-colour],[data-look-control=colour]')) return;
          var customTitle = select.inspButtons && option.title;
          if (option.text.length > 15 || select.inspTitle || customTitle) {
            var title = customTitle || (!option.text.startsWith('Go to:') && option.title && select.hasAttribute('data-entry-list') ? option.title : option.text);
            if (select.title !== title) select.title = title;
            select.inspTitle = true;
          }
        });
        if (id !== 'section-settings') tidyTabs(entry);
        scan(entry, '[data-insp-tab="Show when"] [data-insp-control$="/show-when"]>.form-label').forEach(function (name) {
          if (id !== 'section-settings' && name.textContent !== 'Show') name.textContent = 'Show';
        });
        restorePlacement(entry);
        // Conditional rows can separate two neighbouring folds in the DOM.
        // A wrapper without a box of its own (display: contents) counts by what stands in it.
        var spacing = [];
        var painted = function (el) { return layoutRead(el,'getBoundingClientRect').height || layoutRead(el,'getComputedStyle').display === 'contents' && Array.from(el.children).some(painted); };
        scan(entry, 'details.lg-insp-group').forEach(function (fold) {
          var prev = fold.previousElementSibling;
          while (prev && !painted(prev)) prev = prev.previousElementSibling;
          var closed = id === 'part-checkout' && endsClosed(prev);
          function space() {
            fold.toggleAttribute('data-after-closed', closed);
            fold.toggleAttribute('data-after-setting', !!prev && !closed && !prev.matches('details:not([open]),summary'));
          }
          if (batch) spacing.push(space); else space();
        });
        spacing.forEach(function (fn) { fn(); });
      }
    }
    // Throwaway S0 measurement. Keep the panel's observer in its original
    // delivery slot. An identical second queue gives offsets of records
    // generated synchronously inside tidy, even in a mixed delivery.
    var mode = window.__TIDY_SWITCH__;
    var combined = mode === 'F' || mode === 'E+F' || mode === 'I';
    var suppress = mode === 'A' || combined;
    var visibleOnly = mode === 'C' || combined;
    var batch = mode === 'D' || combined;
    var parkWide = mode === 'G' || mode === 'I';
    var rangeWide = mode === 'H' || mode === 'I';
    var stats, run, cache, hiddenRows, bars, initial, removedRules = 0;
    var clock = performance.now.bind(performance);
    var watch = { subtree:true, childList:true, characterData:true, attributes:true,
      attributeFilter:['hidden','open','style','aria-pressed','disabled','class'] };
    var pending = 0, own = new Set();
    var shadow = new MutationObserver(function (records) { pending += records.length; });
    var writes = new MutationObserver(function () {});
    function active() { return stats && clock() < stats.end; }
    function targetName(record) {
      var el = record.target, tag = el.localName || el.nodeName;
      if (!el.dataset) el = el.parentElement;
      if (el) {
        var d = el.dataset || {};
        var key = d.inspControl || d.lookKey || d.lookPreset || d.inspTab || el.name ||
          (typeof el.className === 'string' && el.className) || el.id;
        if (key) tag += '[' + String(key).slice(0,80) + ']';
      }
      return tag + '@' + (record.attributeName || record.type);
    }
    function changed(records) {
      if (!mode) return tidy('other');
      pending = 0;
      shadow.takeRecords();
      var mine = own.size, other = records.length - mine;
      if (active()) {
        stats.ownRecords += mine;
        stats.otherRecords += other;
        records.forEach(function (record,i) {
          var names = own.has(i) ? stats.ownTop : stats.otherTop;
          var key = targetName(record);
          names[key] = (names[key] || 0) + 1;
        });
      }
      own.clear();
      if (active()) stats.callbacks[mine ? (other ? 'mixed' : 'own') : 'other']++;
      if (suppress && !other) {
        if (active()) stats.suppressed++;
        return;
      }
      schedule(mine ? (other ? 'mixed' : 'own') : 'other');
    }
    var scheduled = false;
    function schedule(cause) {
      if (cause === 'resize' && active()) stats.callbacks.resize++;
      if (mode !== 'B') return tidy(cause);
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () {
        scheduled = false;
        tidy(cause);
      });
    }

    // Include attributes outside the root observer's filter in invalidation.
    // A read after a write is a candidate, not evidence of a layout flush.
    function wrote() {
      if (!run) return;
      run.dirty = true;
      run.ever = true;
      cache = null;
    }
    function layoutRead(el, key) {
      if (!run) return rawRead(el,key);
      if (writes.takeRecords().length) wrote();
      var saved;
      if (batch) {
        if (!cache) cache = new Map();
        saved = cache.get(el);
        if (!saved) cache.set(el, saved = {});
        if (key in saved) { if (run.stats) run.stats.hits++; return saved[key]; }
      }
      if (run.stats) {
        var counts = run.stats.reads[key];
        counts[0]++;
        if (run.ever) counts[1]++;
        if (run.dirty) counts[2]++;
      }
      run.dirty = false;
      var value = rawRead(el,key);
      if (saved) saved[key] = value;
      return value;
    }
    function timed(name, fn) {
      return function (el) {
        if (!run || !run.stats) return fn(el);
        var t = clock(), s = run.stats;
        try { return fn(el); }
        finally { s.inside[name] += Math.max(0, Math.min(clock(),s.end) - t); }
      };
    }

    // One census at run entry. A display:contents wrapper can draw children
    // without a box. Include rows below the scroll viewport.
    var rowSelector = '[data-insp-control],[data-look-key],[data-look-preset]';
    var concealed = '[hidden],details:not([open]),[data-insp-off],[data-look-tab-body][aria-hidden=true]';
    function drawn(row) {
      if (row.closest(concealed)) return false;
      if (row.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true})) return true;
      return Array.from(row.children).some(drawn);
    }
    function census(entry) {
      if (!visibleOnly && !run?.stats) return;
      var t = clock();
      hiddenRows = new Set();
      var rows = entry.querySelectorAll(rowSelector);
      rows.forEach(function (row) { if (!drawn(row)) hiddenRows.add(row); });
      if (run?.stats) {
        run.stats.census += clock() - t;
        run.stats.rows += rows.length;
        run.stats.drawn += rows.length - hiddenRows.size;
        run.stats.processed += rows.length - (visibleOnly ? hiddenRows.size : 0);
      }
    }
    function scan(entry, selector) {
      var all = entry.querySelectorAll(selector);
      if (!visibleOnly) return all;
      return Array.prototype.filter.call(all, function (el) {
        // A hidden select still owns a visible bar. Test its surrounding
        // panel/row. Leave tab availability checks to hasSetting().
        var context = el.matches('select') ? el.parentElement : el;
        if (context.closest(concealed)) return false;
        return !hiddenRows.has(context.closest(rowSelector));
      });
    }

    function barKey(bar) {
      var select = bar.choiceOwner, row = select.closest(rowSelector + ',[data-insp-tab]');
      var d = row?.dataset;
      return JSON.stringify([select.closest('[data-insp-entry]')?.dataset.inspEntry,
        d?.inspControl || d?.lookKey || d?.lookPreset || d?.inspTab,
        select.name, select.getAttribute('aria-label'), row ? Array.prototype.indexOf.call(row.querySelectorAll('select'),select) : -1]);
    }
    function made(bar) {
      if (active()) {
        stats.made++;
        bars.set(bar,barKey(bar));
      }
    }
    function reconcile() {
      if (!stats) return;
      // Also catch removals by a panel rebuild outside listBar. Moving the
      // same bar within the root between checks does not count as rebuilding.
      bars.forEach(function (key,bar) {
        if (!root.contains(bar)) { stats.removed++; bars.delete(bar); }
      });
    }
    if (mode) window.__TIDY_PROBE__ = {
      mode: mode, removedRules: 0,
      begin: function (t) {
        bars = new Map();
        initial = new Map();
        root.querySelectorAll('[data-choice-bar],select + span[hidden]').forEach(function (bar) {
          if (!bar.choiceOwner) return;
          var key = barKey(bar);
          bars.set(bar,key);
          initial.set(key,{ bar:bar, html:bar.outerHTML });
        });
        stats = {
          end:t+5000, times:[], spans:[], busy:0, ownRecords:0, otherRecords:0, suppressed:0,
          ownTop:{}, otherTop:{}, callbacks:{own:0,other:0,mixed:0,resize:0},
          causes:{own:0,other:0,mixed:0,resize:0,change:0,populate:0,load:0,fonts:0,direct:0,init:0},
          inside:{studioRows:0,listBar:0,studioWords:0,gone:0},
          reads:{getComputedStyle:[0,0,0],getBoundingClientRect:[0,0,0],clientWidth:[0,0,0],offsetWidth:[0,0,0],scrollWidth:[0,0,0]},
          parked:0, reused:0, rangeHits:0, hits:0, made:0, removed:0, equal:0, rows:0, drawn:0, processed:0, census:0
        };
      },
      end: function () {
        if (!stats) return;
        reconcile();
        bars.forEach(function (key,bar) {
          var old = initial.get(key);
          if (old && old.bar !== bar && !bars.has(old.bar) && old.html === bar.outerHTML) stats.equal++;
        });
        var result = stats;
        stats = bars = initial = null;
        return result;
      }
    };

    // Delete document CSS selectors containing :has, including inside media
    // rules. Preserve other members of a selector list and all JS selectors.
    function stripHas(sheet) {
      var rules = sheet.cssRules;
      for (var i = rules.length - 1; i >= 0; i--) {
        var rule = rules[i], text = rule.selectorText || '';
        if (rule.cssRules?.length) stripHas(rule);
        if (!text.includes(':has(')) continue;
        var keep = [], start = 0, depth = 0, quote = '';
        for (var j = 0; j <= text.length; j++) {
          var c = text[j];
          if (c === String.fromCharCode(92)) { j++; continue; }
          if (quote) { if (c === quote) quote = ''; continue; }
          if (c === '"' || c === "'") quote = c;
          if (c === '(' || c === '[') depth++;
          if (c === ')' || c === ']') depth--;
          if (depth || (c !== ',' && j !== text.length)) continue;
          var part = text.slice(start,j);
          if (part.includes(':has(')) removedRules++;
          else keep.push(part);
          start = j+1;
        }
        if (!keep.length) sheet.deleteRule(i);
        else if (keep.join(',') !== text) rule.selectorText = keep.join(',');
      }
    }
    if (mode === 'E' || mode === 'E+F') {
      Array.from(document.styleSheets).forEach(function (sheet) {
        if (!sheet.href || new URL(sheet.href).origin === location.origin)
          stripHas(sheet);
      });
      window.__TIDY_PROBE__.removedRules = removedRules;
    }

    function tidy(cause) {
      if (!mode) return tidyBody();
      var t = clock(), outer = run, previousRows = hiddenRows;
      var s = active() ? stats : null;
      if (s) s.causes[cause || 'direct']++;
      if (!outer) {
        pending += shadow.takeRecords().length;
        if (s || batch) writes.observe(root,{subtree:true,childList:true,characterData:true,attributes:true});
      } else if (writes.takeRecords().length) wrote();
      run = {stats:s, ever:false, dirty:false};
      cache = null;
      try {
        tidyBody();
      } finally {
        if (!outer) {
          writes.disconnect();
          var count = shadow.takeRecords().length;
          for (var i=0; i<count; i++) own.add(pending++);
          if (s) reconcile();
        }
        run = outer;
        if (outer) wrote();
        cache = null;
        hiddenRows = previousRows;
        if (s) {
          var ms = Math.min(clock(),s.end) - t;
          s.times.push(ms);
          if (!outer) {
            s.busy += ms;
            s.spans.push([t,t+ms]);
          }
        }
      }
    }
    if (mode) {
      studioRows = timed('studioRows',studioRows);
      studioWords = timed('studioWords',studioWords);
      listBar = timed('listBar',listBar);
      gone = timed('gone',gone);
    }
    new MutationObserver(changed).observe(root,watch);
    if (mode) shadow.observe(root,watch);
    new ResizeObserver(function () { schedule('resize'); }).observe(root);
    var frame = document.getElementById('lg-studio-canvas-frame');
    if (frame) frame.addEventListener('load', function () { tidy('load'); });
    if (document.fonts) document.fonts.ready.then(function () { tidy('fonts'); });
    root.addEventListener('change', function () { tidy('change'); });
    var inspector = window.__LG_INSPECTOR__;
    if (inspector && inspector.on) inspector.on('populate', function () { tidy('populate'); });
    tidy('init');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());`;
