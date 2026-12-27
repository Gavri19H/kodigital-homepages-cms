// The names on the board's Theme and Template chips. Two islands read the lists (funnel.ts, templates.ts) and the
// board is redrawn after a save, so the last good lists stand on window; whichever island runs first makes them.
// A reader takes a turn before it asks. Only a good answer newer than the last one taken counts: a failed one
// changes nothing, and an older good one still counts while nothing newer was taken.
// funnel.ts hangs its two painters in. ES5, no backslashes.
export const CHIP_NAMES = `var chipNames = window.__lgChipNames = window.__lgChipNames || {
    theme: { asked: 0, taken: 0, items: [], write: null },
    template: { asked: 0, taken: 0, items: [], write: null },
    ask: function (kind) { this[kind].asked += 1; return this[kind].asked; },
    take: function (kind, turn, items) {
      if (!Array.isArray(items) || !items.every(Boolean) || turn <= this[kind].taken) { return false; }
      this[kind].taken = turn;
      this[kind].items = items.filter(function (item) { return item.name && typeof item.name === 'string'; });
      this.paint();
      return true;
    },
    paint: function () {
      if (this.theme.taken && this.theme.write) { this.theme.write(this.theme.items); }
      if (this.template.taken && this.template.write) { this.template.write(this.template.items); }
    }
  };`;
