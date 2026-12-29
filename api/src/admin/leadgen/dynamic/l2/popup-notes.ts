export const PICK_QUOTE_NOTE = "Pick the quote in the preview bar to list its pop-ups.";
export const ATTACH_POPUP_NOTE = 'In Quote > Pop-ups, attach a pop-up and choose "Only from a button or a linked word".';
export const POPUP_LOAD_ERROR = "Could not load pop-ups for this quote.";

// A preview list describes placement, not existence. Keep the saved option on a failed read.
export const savedDestinationScript = `
  function readSavedDestination(option, noun) {
    var id = option.value;
    option.setAttribute('data-saved-destination', '');
    return Promise.resolve().then(function () {
      return fetch('/api/admin/leadgen/sections/' + encodeURIComponent(id), { credentials: 'same-origin' });
    }).then(function (response) {
      if (response.status === 404) {
        option.title = id;
        option.textContent = 'Deleted ' + noun;
        return true;
      }
      if (response.ok && noun === 'pop-up') return response.json().then(function (section) {
        if (section && section.section_name && option.value === id) option.textContent = section.section_name;
        return false;
      });
      return response.ok ? false : null;
    }).catch(function () { return null; });
  }`;
