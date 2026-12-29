// The attributes of a price box: a text box, because a number box drops a typed comma.
export const PRICE_BOX_ATTRS = 'type="text" inputmode="decimal" data-price-box';
// The same kind of box for a number that is no price: any number of decimals.
export const NUMBER_BOX_ATTRS = PRICE_BOX_ATTRS + '="number"';
// Beside them where the server refuses 0.
export const PRICE_ABOVE_ZERO = 'data-price-above-zero';

// Reads price boxes for the whole page, rows added later too: a comma or a dot before one or two
// digits is the decimal sign, and groups of three count only where the other sign ends them and the
// first begins with 1 to 9. What it takes is shown with a dot; the rest stays as typed, with a sentence for refusedBox().
// plainNumber() reads a number that is no price, for these boxes and for the rule window: a dot or a
// comma alone is the decimal sign, but 1,299 can be read two ways and is refused.
export const PRICE_BOX = String.raw`
  function plainNumber(typed, aboveZero) {
    var text = typed.trim(), says = '', twoWays = /^(-?[1-9]\d{0,2}),(\d{3})$/.exec(text);
    if (!text) return { text: text, says: says };
    if (aboveZero && /^-[\d.,]+$/.test(text)) return { text: text, says: 'enter a number above 0' };
    if (twoWays) return { text: text, says: 'type ' + twoWays[1] + '.' + twoWays[2] + ' or ' + twoWays[1] + twoWays[2] };
    if (/^-?[1-9]\d{0,2}(?:,\d{3})+\.\d*$/.test(text)) text = text.replace(/,/g, '');
    else if (/^-?[1-9]\d{0,2}(?:\.\d{3})+,\d*$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
    else if (/^-?(?:\d+,\d*|,\d+)$/.test(text)) text = text.replace(',', '.');
    if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) says = 'enter a number like 1.5';
    // Stored digit for digit: what was typed and what the number holds, without sign, point and outer zeros.
    else if (digits(text) !== digits(Number(text).toExponential())) says = 'use fewer digits';
    else if (aboveZero && !(Number(text) > 0)) says = 'enter a number above 0';
    return { text: says ? typed.trim() : text.replace(/\.$/, ''), says: says };
    function digits(number) { return number.replace(/e.*$/i, '').replace(/[-.]/g, '').replace(/^0+|0+$/g, ''); }
  }
  function readPrice(box) {
    var text = box.value.trim(), says = '', aboveZero = box.hasAttribute('${PRICE_ABOVE_ZERO}');
    var plain = box.getAttribute('data-price-box') === 'number' && plainNumber(text, aboveZero);
    if (plain) {
      if (!plain.says && plain.text && box.getAttribute('data-number-min') != null) {
        var low = box.getAttribute('data-number-min'), high = box.getAttribute('data-number-max');
        if (Number(plain.text) < Number(low) || Number(plain.text) > Number(high)) plain.says = 'enter a number between ' + low + ' and ' + high;
      }
      if (!plain.says && box.value !== plain.text) box.value = plain.text;
      box.setCustomValidity(plain.says);
      return;
    }
    var parts = /^(\d+|[1-9]\d{0,2}(?:,\d{3})+(?=\.)|[1-9]\d{0,2}(?:\.\d{3})+(?=,))(?:[.,](\d{0,2}))?$/.exec(text);
    if (parts) {
      text = parts[1].replace(/[.,]/g, '') + (parts[2] ? '.' + parts[2] : '');
      // The server takes whole cents up to Number.MAX_SAFE_INTEGER (l8/model.ts, price).
      if (Number(text.split('.')[0] + ((parts[2] || '') + '00').slice(0, 2)) > Number.MAX_SAFE_INTEGER) says = 'enter a price up to 90071992547409.91';
      else if (aboveZero && !Number(text)) says = 'enter a price above 0';
    } else if (/^-[\d.,]+$/.test(text)) says = aboveZero ? 'enter a price above 0' : 'enter a price, 0 or more';
    else if (/^[\d,]*\.\d{3,}$/.test(text)) says = 'use up to two decimals';
    else if (text) says = 'enter a price like 1299.00';
    if (!says && box.value !== text) box.value = text;
    box.setCustomValidity(says);
  }
  // On leaving, and on Enter before the form is sent.
  ['focusout', 'keydown'].forEach(function (type) {
    document.addEventListener(type, function (event) {
      if ((type === 'focusout' || event.key === 'Enter') && event.target.matches('[data-price-box]')) readPrice(event.target);
    }, true);
  });
`;

// Before a form is sent: the first box, from top to bottom, that does not take what it holds.
// Returns { target, message } or null and changes nothing. The caller shows it, opens the
// box's place and focuses it. `empty` holds words for boxes that must not be empty, by name.
// Boxes that are switched off or hidden are not asked. A closed fold or another tab still counts.
export const REFUSED_BOX = String.raw`
  function boxShown(form, box) {
    for (var node = box; node && node !== form; node = node.parentElement) {
      if (!node.hasAttribute('data-insp-tab') && getComputedStyle(node).display === 'none') return false;
    }
    return true;
  }
  function refusedBox(form, empty) {
    var boxes = form.querySelectorAll('input,select,textarea');
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i], state = box.validity;
      var missing = empty[box.name] && !state.badInput && !box.value.trim();
      if (!box.willValidate || (state.valid && !missing) || !boxShown(form, box)) continue;
      if (missing) return { target: box, message: empty[box.name] };
      var row = box.closest('[data-insp-control]');
      var caption = (box.labels && box.labels[0] && box.labels[0].querySelector('.form-label')) ||
        (box.labels && box.labels[0]) || (row && row.querySelector('.form-label,label'));
      var name = (caption ? caption.textContent : box.getAttribute('aria-label') || 'This box').replace(/\s+/g, ' ').trim();
      var min = box.min, max = box.max, takes = 'check this value';
      if (state.valueMissing) takes = 'fill this in';
      else if (state.patternMismatch && box.name === 'decimals') takes = 'enter a whole number from 0 to 4';
      else if (state.customError) takes = box.validationMessage;
      else if (box.type === 'number') {
        var range = min && max ? ' from ' + min + ' to ' + max : min ? ', ' + min + ' or more' : max ? ', ' + max + ' or less' : '';
        takes = (box.step === 'any' ? 'enter a number' : 'enter a whole number') + range;
      } else if (box.type === 'url') takes = 'enter a full address with https://';
      else if (box.type === 'email') takes = 'enter an email address';
      else if (box.type === 'datetime-local') takes = 'enter a full date and time';
      else if (state.tooLong) takes = 'use at most ' + box.maxLength + ' characters';
      return { target: box, message: name + ': ' + takes + '.' };
    }
    return null;
  }
`;
