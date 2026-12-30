// Shared by the standalone inspector scripts and the Studio closure.
export const fixedMarkScript = `
  function setFixedMark(owner, name, on) {
    if (owner && owner.hasAttribute(name) !== on) owner.toggleAttribute(name, on);
  }`;

export const tabMarkScript = `${fixedMarkScript}
  function setOtherTab(entry, button) {
    var label = button.getAttribute('data-insp-tab-btn'), other = false;
    Array.prototype.forEach.call(entry.querySelectorAll('[data-insp-tab]'), function (tab) {
      tab.hidden = tab.getAttribute('data-insp-tab') !== label;
      if (!tab.hidden && label !== 'Content') other = true;
    });
    if (entry.closest('[data-builder-studio]')) setFixedMark(entry, 'data-other-tab', other);
    Array.prototype.forEach.call(entry.querySelectorAll('[data-insp-tab-btn]'), function (el) {
      el.setAttribute('aria-selected', String(el === button));
    });
  }`;
