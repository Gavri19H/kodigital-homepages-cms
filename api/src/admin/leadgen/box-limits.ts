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
      else if (box.type === 'number') {
        var range = min && max ? ' from ' + min + ' to ' + max : min ? ', ' + min + ' or more' : max ? ', ' + max + ' or less' : '';
        if (box.step === '0.01') takes = state.stepMismatch && !state.rangeUnderflow && !state.rangeOverflow ? 'use up to two decimals' : 'enter a price' + (state.rangeOverflow ? ' up to ' + max : min ? ', ' + min + ' or more' : '');
        else takes = (box.step === 'any' ? 'enter a number' : 'enter a whole number') + range;
      } else if (box.type === 'url') takes = 'enter a full address with https://';
      else if (box.type === 'email') takes = 'enter an email address';
      else if (box.type === 'datetime-local') takes = 'enter a full date and time';
      else if (state.tooLong) takes = 'use at most ' + box.maxLength + ' characters';
      return { target: box, message: name + ': ' + takes + '.' };
    }
    return null;
  }
`;
