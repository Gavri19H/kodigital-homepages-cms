// Shared by the standalone inspector scripts and the Studio closure.
export const fixedMarkScript = `
  function setFixedMark(owner, name, on) {
    if (owner && owner.hasAttribute(name) !== on) owner.toggleAttribute(name, on);
  }`;

export const tabMarkScript = `${fixedMarkScript}
  function setOtherTab(entry, label) {
    if (entry.closest('[data-builder-studio]')) setFixedMark(entry, 'data-other-tab', !!label && label !== 'Content');
  }`;
