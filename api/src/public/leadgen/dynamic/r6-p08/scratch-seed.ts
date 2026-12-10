// Add Part reads this attribute for clicks and drags. Its search results and recent items clone the
// category button. A new Scratch part starts with the catalogue's drawn Confetti and Continue choices.
// The drawn price list is a sample name, so no price list is picked for the person.
export const scratchSeedScript = `
  var scratchTileSelector = '[data-part-id="part-scratch"][data-part-seed]';
  var scratchLibrary = document.querySelector('[data-studio-module="add-part"]');
  function seedScratchTiles() {
    Array.prototype.forEach.call(scratchLibrary.querySelectorAll(scratchTileSelector), function (button) {
      var raw = button.getAttribute('data-part-seed');
      var seed = JSON.parse(raw);
      var options = seed.defaultProps && seed.defaultProps.dyn;
      var scratch = options && options.scratch;
      if (seed.type !== 'Stack' || !scratch || typeof scratch !== 'object') return;
      if (scratch.confetti === undefined) scratch.confetti = true;
      // Leave any action authored in the original tile alone, including an explicit Continue.
      if (scratch.on_reveal === undefined) scratch.on_reveal = { do: 'continue' };
      var next = JSON.stringify(seed);
      if (next !== raw) button.setAttribute('data-part-seed', next);
    });
  }
  if (scratchLibrary && scratchLibrary.querySelector(scratchTileSelector)) {
    seedScratchTiles();
    ['pointerenter', 'focusin', 'pointerdown', 'dragstart'].forEach(function (event) {
      scratchLibrary.addEventListener(event, seedScratchTiles);
    });
  }
`;
