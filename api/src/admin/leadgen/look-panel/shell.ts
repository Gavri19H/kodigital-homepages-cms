// The look panel shell (draw-api v1 §10 CR-S6-1): ONE function that draws the tabs of one element kind from given
// values and reports each edit. The theme look panel (panel.ts) uses it; S6's "different here" panel reuses it with the
// theme's values in grey. It runs in the browser: it is embedded with embedFn, so it reads nothing outside itself.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
//
// lookTabs(host, { role, model, values, grey?, onChange(key, value | null) }):
//   model  = lookPanelRole(role) (model.ts): tabs Box, Text, Size, Placement, States, Motion;
//   values = the look values shown (key → value; "@desktop" twins included);
//   grey   = values shown in grey where `values` has none (S6: the theme's values);
//   onChange(key, value) on every edit; null = back to not set (reset);
//   kinds  = kinds/index.ts kindsSource(): each value is drawn by the kind its control names, else by the kind "field".
//            Without kinds every value is drawn by the built-in input.
// The tabs are one row (plan v2 §6 F1) and one is always open; the tooltip of a closed tab lists
// its set values in plain words. A preset chip writes its option's keys and stands in one row with the exact
// field of the same value (model.ts); the monitor button on a value edits its "@desktop" twin. The shell stores nothing: the caller saves.
import type { LookPanelRole } from "./model";

export interface LookTabsOptions {
  role: string;
  model: LookPanelRole;
  values: Record<string, unknown>;
  grey?: Record<string, unknown>;
  /** key -> a sentence under a stored value, shown while that value stands in the row. */
  notes?: Record<string, string>;
  onChange(key: string, value: unknown): void;
  /** Save must be a press target before leaving a number commits it. */
  onTyping?(active: boolean): void;
  /** Decorations which can move the next control must wait for the rows. */
  onRedraw?(): void;
  /** The object kindsSource() writes into the page script. */
  kinds?: any;
  /** Which level is edited; a kind reads it as ctx.scope. Default "part". */
  scope?: "theme" | "part" | "section";
}

// The DOM is typed loosely on purpose: the Worker build has no DOM types, and the panel test runs a small fake one.
export function lookTabs(host: any, o: LookTabsOptions) {
  var doc = host.ownerDocument;
  var values: Record<string, unknown> = {};
  Object.keys(o.values || {}).forEach(function (k) { values[k] = o.values[k]; });
  var grey: Record<string, unknown> = o.grey || {};
  var DESKTOP = "@desktop";
  var HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
  var refreshers: Array<() => void> = [];

  function el(tag: string, attrs?: Record<string, string>, text?: string): any {
    var node = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, attrs![name]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function clear(node: any): void { while (node.firstChild) node.removeChild(node.firstChild); }
  function words(s: string): string { return String(s).replace(/[._]/g, " "); }
  function same(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
  function option(select: any, value: string, text: string): void {
    var node = el("option", { value: value }, text);
    node.value = value;
    select.appendChild(node);
  }
  // A value in plain words: "8 px", "brand primary", "on", "custom".
  function show(value: unknown, control: any): string {
    if (value === undefined) return "";
    if (typeof value === "boolean") return value ? "on" : "off";
    if (typeof value === "number") {
      var unit = control && control.kind === "number" ? control.unit : "";
      return value + (unit ? (unit === "%" || unit === "x" ? unit : " " + unit) : "");
    }
    if (typeof value === "string") return HEX.test(value) ? value.toUpperCase() : words(value).replace(/(\d)px$/, "$1 px");
    return Array.isArray(value) ? "custom curve" : "custom";
  }
  // Two values for one property (a step or chips, and exact values): the one set last replaces the other. model.rivals
  // names them; a chips row can add its own pair. A minimum height goes to 0, not to "not set", or the default minimum
  // would hold a smaller exact height.
  var pairs: any[] = o.model.tabs.flatMap(function (tab) { return tab.presets.flatMap(function (p) { return p.pair ? [p.pair] : []; }); });
  var rivals: Record<string, readonly string[]> = o.model.rivals || {};
  // A step that draws several numbers (the shadow: model.drawn) is one choice with them. This level stores, at each width,
  // nothing, a step, or numbers that draw a whole shadow together with what lies below: never a few numbers alone, which
  // would draw a hard edge or a shadow in the text colour. own = this level, below = the levels under it.
  var drawn: Record<string, Record<string, Record<string, unknown>>> = o.model.drawn || {};
  var own: Record<string, unknown> = {}, below: Record<string, unknown> = o.model.levels ? o.model.levels.below : grey;
  Object.keys(o.model.levels ? o.model.levels.own : values).forEach(function (k) { own[k] = (o.model.levels ? o.model.levels.own : values)[k]; });
  // Numbers Save will refuse, by key: shown and sent, so that the person reads why, but no part of the shadow.
  var refusable: Record<string, unknown> = {};
  // The own step that numbers took the place of in this visit, by its key: Reset brings it back.
  var replaced: Record<string, unknown> = {};
  function stepOf(base: string): string | undefined {
    return drawn[base] ? base : (rivals[base] || []).filter(function (name) { return drawn[name]; })[0];
  }
  type Form = { step?: any; numbers?: Record<string, unknown> };
  /** What counts at one width: a step, numbers, or neither. At the desktop width "neither" means the base width's. */
  function form(step: string, end: string, underneath?: boolean): Form {
    var numbers: Record<string, unknown> = {}, mine = false;
    if (!underneath && own[step + end] !== undefined) return { step: own[step + end] };
    rivals[step]!.forEach(function (name) {
      if (!underneath && own[name + end] !== undefined) { numbers[name] = own[name + end]; mine = true; }
      else if (below[name + end] !== undefined) numbers[name] = below[name + end];
    });
    if (!mine && below[step + end] !== undefined) return { step: below[step + end] };
    if (mine && below[step + end] !== undefined) rivals[step]!.forEach(function (name) { if (own[name + end] === undefined) delete numbers[name]; });
    return Object.keys(numbers).length ? { numbers: numbers } : {};
  }
  function counts(step: string, end: string, underneath?: boolean): Form {
    var here = form(step, end, underneath);
    return end && here.step === undefined && !here.numbers ? form(step, "") : here;
  }
  /** An offset without a blur (a hard edge), or a shadow without a colour (drawn in the text colour). */
  function broken(step: string, end: string): boolean {
    var here = form(step, end), base: Form = end ? form(step, "") : {};
    if (here.step !== undefined || (!here.numbers && base.step !== undefined)) return false;
    function at(name: string): unknown { return (here.numbers || {})["box.shadow." + name] ?? (base.numbers || {})["box.shadow." + name]; }
    return (!at("colour") && Boolean(at("x") || at("y") || at("blur") || at("spread"))) || (Boolean(at("x") || at("y")) && !at("blur"));
  }
  /** Complete an edit from a base step, or supply a missing colour and blur for a new shadow. */
  function complete(step: string, end: string): void {
    var numbers = form(step, end).numbers, base: Form = end ? form(step, "") : {};
    if (!numbers) return;
    var under = base.step !== undefined ? drawn[step]![base.step] || {} : base.numbers || {};
    var missing = rivals[step]!.filter(function (name) { return numbers![name] === undefined; });
    if (base.step !== undefined) missing.forEach(function (name) { if (under[name] !== undefined) own[name + end] = under[name]; });
    var colour = missing.filter(function (name) { return under[name] === undefined && /\.colour$/.test(name); })[0];
    var blur = "box.shadow.blur";
    var needsBlur = (numbers["box.shadow.x"] || numbers["box.shadow.y"]) && numbers[blur] === undefined && under[blur] === undefined;
    if ((!colour && !needsBlur) || !rivals[step]!.some(function (name) { return numbers![name] ?? under[name]; })) return; // None draws nothing
    var steps = drawn[step]!, like = steps[(replaced[step + end] ?? counts(step, end, true).step) as string] || steps[Object.keys(steps)[0]!];
    if (like && colour) own[colour + end] = like[colour];
    if (like && needsBlur) own[blur + end] = like[blur];
  }
  /** A number past its field's limits, or between its steps (12.5 where only whole numbers count). */
  function outside(name: string, value: unknown): boolean {
    return typeof value === "number" && o.model.tabs.some(function (tab) {
      return tab.keys.some(function (k) {
        var c: any = k.control;
        return k.key === name && c.kind === "number" && (value < c.min || value > c.max || (value - c.min) % c.step !== 0);
      });
    });
  }
  function setDrawn(step: string, base: string, end: string, value: unknown, chip?: boolean): void {
    var before = Object.assign({}, own, refusable), names = rivals[step]!, key = base + end;
    var whole = !broken(step, end), follow = false;
    // Desktop numbers at either level can lean on the shared line.
    var desktop = !end ? form(step, DESKTOP).numbers : undefined;
    var phone: Form = desktop ? form(step, "") : {};
    var prior = phone.numbers || {};
    // An old step supplies only the missing colour. Missing desktop lengths draw as zero.
    if (phone.step !== undefined && broken(step, DESKTOP)) prior = { "box.shadow.colour": drawn[step]![phone.step]?.["box.shadow.colour"] };
    function clearNumbers(at: string): void { names.forEach(function (name) { delete own[name + at]; }); }
    // Compare both desktop lines over the shared values below. A step supplies no individual lengths or colour.
    function sameDesktop(): boolean {
      var shared = form(step, "", true).numbers;
      function picture(underneath: boolean) {
        var line = counts(step, DESKTOP, underneath);
        const numbers = line.numbers || drawn[step]![line.step];
        if (!numbers) return line.step;
        return names.map(function (name) { return numbers[name] ?? shared?.[name] ?? (/\.colour$/.test(name) ? undefined : 0); });
      }
      return same(picture(false), picture(true));
    }
    function takeBack(): void {
      clearNumbers(end);
      if (replaced[step + end] !== undefined) own[step + end] = replaced[step + end];
      delete replaced[step + end];
    }
    delete refusable[key];
    if (outside(base, value)) refusable[key] = value;
    else if (value === null || value === undefined) {
      var shared: Form = end ? form(step, "") : {};
      var under = counts(step, end, true), from: any = replaced[step + end] ?? under.step, draws = drawn[step]![from];
      var left = names.filter(function (name) { return name !== base && own[name + end] !== undefined; });
      var sizes = left.filter(function (name) { return !/\.colour$/.test(name); });
      var none = sizes.length > 0 && sizes.every(function (name) { return own[name + end] === 0; });
      // Resetting the last different desktop size takes the colour with it, even if the colour differs.
      var resetSize = end === DESKTOP && base !== step && own[key] !== undefined && !/\.colour$/.test(base);
      follow = resetSize && sizes.every(function (name) {
        return own[name + end] === (draws?.[name] ?? under.numbers?.[name] ?? shared.numbers?.[name] ?? drawn[step]![shared.step as string]?.[name] ?? 0);
      });
      delete own[key];
      if (follow) takeBack();
      else if (base === step) { /* the step alone */ }
      // Over a shared step only this size follows it. Completing the others would replace their zeros.
      else if (resetSize && draws && !none && form(step, "").step !== undefined) {
        if (draws[base] !== 0) own[key] = draws[base];
        follow = true;
      }
      // Numbers below: this one comes back on its own (a colour filled in for it goes with it).
      else if (from === undefined && under.numbers && !none) {
        if (!sizes.length && !names.every(function (name) { return under.numbers![name] !== undefined; })) clearNumbers(end);
      }
      // Another number was changed too: this one takes the step's value. Otherwise the step itself is back.
      else if (draws && !none && left.length === names.length - 1 && left.some(function (name) { return !same(own[name + end], draws![name]); })) own[key] = draws[base];
      else takeBack();
      if (whole && broken(step, end)) takeBack();
      // After the last shared Reset, keep or remove the desktop line as a whole.
      if (!end && ![step].concat(names).some(function (name) { return own[name] !== undefined; })) {
        if (sameDesktop()) {
          clearNumbers(DESKTOP);
          delete own[step + DESKTOP];
          delete replaced[step + DESKTOP];
          desktop = undefined;
        }
      }
    } else if (base === step) {
      clearNumbers(end);
      names.forEach(function (name) { delete refusable[name + end]; });
      own[key] = value;
      delete replaced[key];
    } else {
      var now = counts(step, end);
      if (own[step + end] !== undefined) replaced[step + end] = own[step + end];
      delete own[step + end];
      // One number typed over a step: the others are filled from it, so that the shadow keeps its size.
      if (!chip && now.step !== undefined) Object.assign(own, Object.fromEntries(Object.entries(drawn[step]![now.step] || {}).map(function (e) { return [e[0] + end, e[1]]; })));
      own[key] = value;
    }
    if (refusable[key] === undefined) {
      // Reset adds nothing to a line where this level has no number left.
      var adds = function (at: string): boolean { return (value !== null && value !== undefined) || names.some(function (name) { return own[name + at] !== undefined; }); };
      if (!follow && (end || !chip || base === step) && adds(end)) complete(step, end);
      var inherited = desktop && below[step] !== undefined ? form(step, DESKTOP, true).numbers : undefined;
      if (inherited && Object.keys(inherited).length < names.length && sameDesktop()) {
        // Release 1's partial desktop line follows the typed field and colour. Keep its other missing lengths at zero.
        clearNumbers(DESKTOP);
        const line = form(step, "").numbers;
        if (!chip && line) names.forEach(function (name) {
          if (name !== base && !/\.colour$/.test(name) && inherited![name] === undefined && line[name]) own[name + DESKTOP] = 0;
        });
      } else if (desktop && adds(DESKTOP)) {
        // A desktop box-shadow reads base numbers, not the base step. Missing lengths draw as zero.
        var after = form(step, "").numbers || {};
        names.forEach(function (name) {
          if (desktop![name] !== undefined) return;
          var fallback = /\.colour$/.test(name) ? undefined : 0;
          var old = prior[name] ?? fallback;
          if (old !== undefined && !same(old, after[name] ?? fallback)) own[name + DESKTOP] = old;
        });
      }
    }
    [""].concat(DESKTOP).forEach(function (at) {
      var shown = form(step, at);
      [step].concat(names).forEach(function (name) {
        var full = name + at, mine = refusable[full] ?? own[full];
        var now: any = refusable[full] ?? (o.model.levels ? (name === step ? shown.step : (shown.numbers || {})[name]) : own[full]);
        if (now === undefined) delete values[full]; else values[full] = now;
        if (!same(mine, before[full])) o.onChange(full, mine ?? null);
      });
    });
  }
  function set(key: string, value: unknown, chip?: boolean): void {
    var end = key.slice(-DESKTOP.length) === DESKTOP ? DESKTOP : "";
    var base = end ? key.slice(0, -end.length) : key, given = value !== null && value !== undefined, step = stepOf(base);
    if (step) {
      setDrawn(step, base, end, value, chip);
      redraw();
      return;
    }
    if (given) values[key] = value;
    else delete values[key];
    var others = (rivals[base] || []).slice();
    pairs.forEach(function (pair) {
      var at = pair.indexOf(base);
      if (at >= 0 && others.indexOf(pair[1 - at]) < 0) others.push(pair[1 - at]);
    });
    if (given) others.forEach(function (name) {
      var other = name + end;
      if (values[other] === undefined) return;
      if (other.indexOf("size.min_height") === 0) values[other] = 0; else delete values[other];
      o.onChange(other, values[other] ?? null);
    });
    o.onChange(key, value === undefined ? null : value);
    redraw();
  }
  // A field is left while the mouse button or the key that leaves it is still down. Redrawing right then removes the
  // field being pressed, and the press goes nowhere: wait for the release, then keep the cursor in its place.
  var down = false, waiting = false, disarm = function () {};
  var editing: any = null;
  var tracked = new WeakSet();
  function redraw(): void {
    if (down) { waiting = true; return; }
    waiting = false;
    refreshers.forEach(function (fn) { fn(); });
    if (o.onRedraw) o.onRedraw();
  }
  // Even a partial number ("-") or an edit taken back can read as the original value.
  function track(field: any): void {
    tracked.add(field);
    function typing(active: boolean): void {
      editing = active ? field : null;
      if (o.onTyping && field.getAttribute("type") === "number") o.onTyping(active);
    }
    field.addEventListener("input", function () { typing(true); });
    field.addEventListener("change", function () { typing(false); }); // Enter or an arrow can commit in place
    field.addEventListener("blur", function () {
      if (editing === field) typing(false);
      if (waiting && !down) redraw(); // left the panel without a change or another press here
    });
  }
  function fieldsOf(row: any): any[] { return Array.from(row.querySelectorAll("input,select,textarea,button")); }
  function released(first: any, dragged: boolean): void {
    down = false;
    if (tabRow.parentNode !== host) return;
    var field = doc.activeElement;
    if (field && field === editing) return;
    if (first && field === first) {
      if (dragged) return; // keep the hand selection; blur can finish a pending redraw
      if (!waiting) field.select();
    }
    if (!waiting) return;
    var row = host.contains(field) ? field.closest("[data-look-key]") : null;
    var at = row ? fieldsOf(row).indexOf(field) : -1;
    redraw();
    var next = at >= 0 && doc.activeElement !== field ? fieldsOf(row)[at] : null;
    if (!next) return;
    next.focus();
    if (next.select) next.select(); // a number filled in meanwhile is replaced by what is typed, not joined to it
  }
  function hold(ends: string[]): (start: any) => void {
    return function (start: any) {
      disarm();
      down = true;
      var first = start?.type === "pointerdown" && start.button === 0 && tracked.has(start.target)
        && start.target !== doc.activeElement ? start.target : null;
      var dragged = false;
      function end(event: any): void {
        if (first && (event.type === "pointermove" || event.type === "pointerup") &&
          Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 3) dragged = true;
        if (event.type === "pointermove" && event.buttons || event.type === "change" && event.target.tagName !== "SELECT") return;
        var press = disarm;
        disarm();
        setTimeout(function () { if (press === disarm) released(event.type === "pointerup" ? first : null, dragged); }, 0);
      }
      disarm = function () { ends.forEach(function (name) { doc.removeEventListener(name, end, true); }); };
      ends.forEach(function (name) { doc.addEventListener(name, end, true); });
    };
  }
  // A scroll by touch ends with pointercancel, and an opened list can swallow the release: then its pick, or the next move
  // without a button, ends the press.
  // Save is a sibling of the tabs in both panels. Include it and the space beside it.
  (host.parentNode || host).onpointerdown = hold(["pointerup", "pointercancel", "pointermove", "change"]);
  host.onkeydown = hold(["keyup"]);

  // What an empty control shows: the theme's value in a few words, never as a colour code.
  function unset(themes: unknown, control: any): string {
    return themes === undefined ? "Not set" : "Theme: " + (typeof themes === "string" && HEX.test(themes) ? "own colour" : show(themes, control));
  }

  // One input for one control; done(value) on an edit, done(null) when cleared.
  function input(control: any, value: unknown, greyValue: unknown, done: (v: unknown) => void): any {
    var notSet = unset(greyValue, control);
    if (control.kind === "colour") {
      var box = el("span", { "data-look-control": "colour" });
      var roles = el("select", { "aria-label": "Theme colour" });
      option(roles, "", notSet);
      control.roles.forEach(function (role: string) { option(roles, role, words(role)); });
      var hex = el("input", { type: "text", placeholder: "#RRGGBB", "aria-label": "Hex colour" });
      roles.value = typeof value === "string" && !HEX.test(value) ? value : "";
      hex.value = typeof value === "string" && HEX.test(value) ? value : "";
      track(hex);
      roles.addEventListener("change", function () { done(roles.value === "" ? null : roles.value); });
      hex.addEventListener("change", function () {
        var v = String(hex.value).trim();
        if (v === "") done(null);
        else if (HEX.test(v)) done(v.toUpperCase());
      });
      box.appendChild(roles);
      box.appendChild(hex);
      return box;
    }
    if (control.kind === "select" || control.kind === "toggle") {
      var select = el("select", { "data-look-control": control.kind });
      option(select, "", notSet);
      if (control.kind === "toggle") { option(select, "true", "Yes"); option(select, "false", "No"); }
      else control.options.forEach(function (name: string) { option(select, name, words(name)); });
      select.value = value === undefined ? "" : String(value);
      select.addEventListener("change", function () {
        var v = select.value;
        done(v === "" ? null : control.kind === "toggle" ? v === "true" : v);
      });
      return select;
    }
    if (control.kind === "number") {
      var wrap = el("span", { "data-look-control": "number" });
      // The browser sizes a number field for its largest number only; the grey theme value also carries its unit ("2 px").
      var field = el("input", { type: "number", min: String(control.min), max: String(control.max), step: String(control.step), style: "min-width:11ch" });
      var n = typeof value === "number" ? value : typeof value === "string" ? parseFloat(value) : NaN;
      field.value = isFinite(n) ? String(n) : "";
      if (greyValue !== undefined) field.setAttribute("placeholder", show(greyValue, control));
      field.addEventListener("change", function () {
        var text = String(field.value).trim();
        if (text === "") { done(null); return; }
        var v = Number(text);
        if (isFinite(v)) done(control.text ? v + control.unit : v);
      });
      track(field); // Commit first so ending the draft never disables Save mid-press.
      wrap.appendChild(field);
      if (control.unit) wrap.appendChild(el("span", {}, control.unit));
      return wrap;
    }
    if (control.kind === "switch") {
      // One choice per number unit, per enum word and per settings group; a number or a group draws its own field.
      var choices: Array<{ id: string; label: string; alt: any; word?: string }> = [];
      control.alts.forEach(function (alt: any, i: number) {
        if (alt.kind === "select") alt.options.forEach(function (word: string) { choices.push({ id: "w:" + word, label: words(word), alt: alt, word: word }); });
        else choices.push({ id: "a:" + i, label: alt.kind === "number" ? (alt.unit || "number") : "custom", alt: alt });
      });
      var picked = choices.filter(function (c) {
        if (c.word !== undefined) return value === c.word;
        if (c.alt.kind === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
        if (typeof value === "number") return !c.alt.text;
        return typeof value === "string" && c.alt.text && value.slice(-c.alt.unit.length) === c.alt.unit
          && isFinite(parseFloat(value));
      })[0];
      var span = el("span", { "data-look-control": "switch" });
      var unitPick = el("select", { "aria-label": "Unit" });
      option(unitPick, "", notSet);
      choices.forEach(function (c) { option(unitPick, c.id, c.label); });
      var slot = el("span");
      var drawAlt = function (c: any, v: unknown): void {
        clear(slot);
        if (c && c.word === undefined) slot.appendChild(input(c.alt, v, undefined, done));
      };
      unitPick.value = picked ? picked.id : "";
      drawAlt(picked, value);
      unitPick.addEventListener("change", function () {
        var c = choices.filter(function (x) { return x.id === unitPick.value; })[0];
        if (!c) { drawAlt(null, undefined); done(null); return; }
        if (c.word !== undefined) { drawAlt(null, undefined); done(c.word); return; }
        drawAlt(c, undefined);
      });
      span.appendChild(unitPick);
      span.appendChild(slot);
      return span;
    }
    // A group of settings (a state's shadow): reported once every setting has a value.
    var group = el("span", { "data-look-control": "object" });
    var parts: Record<string, unknown> = {};
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      Object.keys(value).forEach(function (k) { parts[k] = (value as Record<string, unknown>)[k]; });
    }
    Object.keys(control.fields).forEach(function (name) {
      var item = el("label", {}, words(name) + " ");
      item.appendChild(input(control.fields[name], parts[name], undefined, function (v) {
        if (v === null) delete parts[name]; else parts[name] = v;
        if (Object.keys(control.fields).every(function (k) { return parts[k] !== undefined; })) {
          var whole: Record<string, unknown> = {};
          Object.keys(control.fields).forEach(function (k) { whole[k] = parts[k]; });
          done(whole);
        }
      }));
      group.appendChild(item);
    });
    return group;
  }

  // A row of chips: one button per option, pressed while isOn(option index).
  function chipRow(labels: string[], isOn: (i: number) => boolean, pick: (i: number) => void): { nodes: any[]; refresh(): void } {
    var nodes = labels.map(function (label, i) {
      var chip = el("button", { type: "button", "data-look-chip": label }, label);
      chip.addEventListener("click", function () { pick(i); });
      return chip;
    });
    function refresh(): void { nodes.forEach(function (chip, i) { chip.setAttribute("aria-pressed", String(isOn(i))); }); }
    refresh();
    return { nodes: nodes, refresh: refresh };
  }

  // What a kind gets for one value (kinds/index.ts KindCtx). "raw" is the model's control, "twin" the row's desktop switch.
  function context(key: string, raw: any, holder: any, onDesktop: boolean, twin: any): any {
    var full = onDesktop ? key + DESKTOP : key;
    var all: any[] = raw.kind === "switch" ? raw.alts : [raw];
    var numbers = all.filter(function (alt: any) { return alt.kind === "number"; });
    // The number form a value is written in: "50%" is the % form, a plain number the form stored without its unit.
    function formOf(v: unknown): any {
      return numbers.filter(function (alt: any) {
        return typeof v === "number" ? !alt.text : typeof v === "string" && alt.text && /^-?[\d.]+/.test(v) && v.replace(/^-?[\d.]+/, "") === alt.unit;
      })[0];
    }
    var number = formOf(values[full]) || formOf(grey[full]) || numbers[0] || {};
    var options = raw.kind === "toggle" ? [{ value: true, label: "Yes" }, { value: false, label: "No" }]
      : all.flatMap(function (alt: any) { return alt.options || []; }).map(function (name: string) { return { value: name, label: words(name) }; });
    var roles = all.flatMap(function (alt: any) { return alt.roles || Object.keys(alt.fields || {}).flatMap(function (name) { return alt.fields[name].roles || []; }); });
    var helpers = {
      el: el,
      field: function (ctx: any): void { ctx.field.appendChild(input(raw, ctx.value, ctx.themeValue, ctx.onChange)); },
      numberInput: function (ctx: any, more?: { unit?: string }): any {
        var unit = more && more.unit !== undefined ? more.unit : ctx.control.unit;
        var form = numbers.filter(function (alt: any) { return alt.unit === unit; })[0];
        var range = unit === ctx.control.unit ? ctx.control : form || {};
        return input({ kind: "number", unit: unit || "", text: !!form && form.text, min: range.min ?? "", max: range.max ?? "",
          step: range.step ?? "any" }, formOf(ctx.value) === form ? ctx.value : undefined, ctx.themeValue, ctx.onChange);
      },
      select: function (ctx: any): any {
        var list = ctx.control.options || [];
        var node = el("select", { "data-look-control": "select" });
        option(node, "", unset(ctx.themeValue, raw));
        list.forEach(function (item: any, i: number) { option(node, String(i), item.label); });
        node.value = "";
        list.forEach(function (item: any, i: number) { if (same(item.value, ctx.value)) node.value = String(i); });
        node.addEventListener("change", function () { ctx.onChange(node.value === "" ? null : list[Number(node.value)].value); });
        return node;
      },
      swatch: function (ctx: any): any {
        return input({ kind: "colour", roles: ctx.control.colourRoles || [] }, ctx.value, ctx.themeValue, ctx.onChange);
      },
      chips: function (ctx: any, more: { multi?: boolean }): any {
        var list = ctx.control.options || [];
        var multi = !!(more && more.multi);
        var chosen: unknown[] = !multi ? [ctx.value] : Array.isArray(ctx.value) ? ctx.value : [];
        function isOn(i: number): boolean { return chosen.some(function (v) { return same(v, list[i].value); }); }
        var box = el("span", { "data-look-control": "chips" });
        chipRow(list.map(function (item: any) { return item.label; }), isOn, function (i) {
          if (!multi) { ctx.onChange(list[i].value); return; }
          var next = isOn(i) ? chosen.filter(function (v) { return !same(v, list[i].value); }) : chosen.concat([list[i].value]);
          ctx.onChange(next.length ? next : null);
        }).nodes.forEach(function (chip) { box.appendChild(chip); });
        return box;
      },
      desktopToggle: function (): any { return twin; },
    };
    return {
      field: holder, value: values[full], themeValue: grey[full], widthKey: onDesktop ? DESKTOP : "", scope: o.scope || "part",
      onChange: function (next: unknown) { set(full, next); }, helpers: helpers,
      control: { key: key, options: options, unit: number.unit, min: number.min, max: number.max, step: number.step, colourRoles: roles },
    };
  }

  // With kinds given, "field" is the only fallback: a page that lost it shows no control instead of a stale one.
  function kindOf(control: any): any { return o.kinds && (o.kinds[control.kind] || o.kinds.field); }
  // One faulty kind or hook must not take the other rows away; its value falls back to the built-in input and words.
  function guarded(run: () => any, otherwise?: () => any): any {
    try { return run(); } catch (error) { console.error("Look panel:", error); return otherwise && otherwise(); }
  }
  function said(value: unknown, control: any): string {
    var kind = kindOf(control);
    return (kind && guarded(function () { return kind.summary(value); })) || show(value, control);
  }
  var hooks: any[] = (o.kinds && o.kinds.$hooks) || [];

  // One row of tabs above the open body, without a style sheet: each section's children join one wrapping flex box.
  var HEAD = "order:0;flex:1 1 0;overflow-wrap:normal;width:auto;margin:0;padding:5px 2px;border:solid #E1E6EE;"
    + "font-size:10.5px;font-weight:600;text-align:center;cursor:pointer;";
  function edge(i: number): string { // one box around the row: only its ends are round and have a side border
    var first = i === 0, last = i === groups.length - 1;
    return "border-width:1px " + (last ? 1 : 0) + "px 1px " + (first ? 1 : 0) + "px;border-radius:"
      + (first ? 7 : 0) + "px " + (last ? "7px 7px " : "0 0 ") + (first ? 7 : 0) + "px;";
  }
  var ROW = "order:1;flex:0 0 100%;min-width:0;";
  var tabRow = el("div", { "data-look-tabs": "", style: "display:flex;flex-wrap:wrap;margin:6px 0" });
  var groups = o.model.tabs.map(function (tab) { return tab.group; });
  // The open group stays open when the host redraws the same box (after a save, or for another element).
  var openGroup: string = host.getAttribute("data-look-open") || "";
  if (!groups.some(function (group) { return group === openGroup; })) openGroup = groups[0] || "";
  var openers: Array<() => void> = [];
  var heads: any[] = [];

  clear(host);
  host.appendChild(tabRow);
  o.model.tabs.forEach(function (tab) {
    var section = el("section", { "data-look-tab": tab.group, style: "display:contents" });
    var head = el("button", { type: "button", "data-look-tab-toggle": tab.group, "aria-expanded": "false" });
    var title = el("span", { "data-look-tab-label": "" }, tab.label);
    var body = el("div", { "data-look-tab-body": "", style: ROW });
    head.appendChild(title);
    function place(): void {
      var open = openGroup === tab.group;
      body.hidden = !open;
      head.setAttribute("aria-expanded", String(open));
      head.setAttribute("style", HEAD + edge(groups.indexOf(tab.group)) + (open ? "background:var(--c-primary);color:#fff" : "background:#fff;color:#6B7486"));
      head.setAttribute("title", open || !anySet() ? "" : summary());
    }
    openers.push(place);
    head.addEventListener("click", function () {
      openGroup = tab.group;
      host.setAttribute("data-look-open", openGroup);
      openers.forEach(function (fn) { fn(); });
    });
    heads.push(head);
    // The open body stands between two tabs in the page, so the arrow keys walk the row.
    head.addEventListener("keydown", function (event: any) {
      var step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      var next = heads[(heads.indexOf(head) + step + heads.length) % heads.length];
      event.preventDefault();
      next.focus();
      next.click();
    });
    [head, body].forEach(function (node) { section.appendChild(node); });
    tabRow.appendChild(section);

    function anySet(): boolean {
      return tab.keys.some(function (k) { return values[k.key] !== undefined || values[k.key + DESKTOP] !== undefined; });
    }
    function summary(): string {
      var parts: string[] = [];
      tab.keys.forEach(function (k) {
        [k.key, k.key + DESKTOP].forEach(function (key) {
          if (values[key] === undefined || (k.key === "size.min_height" && values[key] === 0)) return;
          parts.push((key === k.key ? k.label : k.label + " on desktop") + " " + said(values[key], k.control));
        });
      });
      return parts.length ? parts.join(", ") : "Nothing set";
    }
    refreshers.push(place);
    place();
    hooks.forEach(function (hook) { guarded(function () { hook.beforeGroup(body, o.role); }); });

    // key -> the preset row that also holds this key's exact field; end = "@desktop" while the row edits that twin.
    var shared: Record<string, { row: any; preset: any; end: string; refresh(): void; on(): any; own(): string[] }> = {};
    tab.presets.forEach(function (preset) {
      var line = { row: null as any, preset: preset as any, end: "", refresh: function () {}, on: function (): any {}, own: function (): string[] { return []; } };
      var row = el("div", { "data-look-preset": preset.control });
      row.appendChild(el("span", {}, preset.label));
      var picks = preset.options.map(function (choice) {
        var keys = Object.keys(choice.values);
        // An empty choice matches unset values and resets every key used by this preset.
        if (!keys.length) keys = Array.from(new Set(preset.options.flatMap(function (option) { return Object.keys(option.values); })));
        return keys;
      });
      // A preset writes several keys, so it uses the chips' own row, not ctx (one value).
      var chips = chipRow(preset.options.map(function (choice) { return choice.label; }), function (i) {
        return picks[i]!.every(function (key) { return same(values[key + line.end], preset.options[i]!.values[key]); });
      }, function (i) {
        picks[i]!.forEach(function (key) { set(key + line.end, preset.options[i]!.values[key] ?? null, true); });
      });
      line.row = row;
      line.refresh = chips.refresh;
      // What Reset takes back: the chips' main value, and everything the picked chip wrote.
      line.on = function () {
        return preset.options.filter(function (choice) {
          return Object.keys(choice.values).length > 0 && Object.keys(choice.values).every(function (key) { return same(values[key + line.end], choice.values[key]); });
        })[0];
      };
      line.own = function () {
        var on = line.on();
        return (on ? Object.keys(on.values) : preset.pair ? [preset.pair[0]] : []).map(function (key) { return key + line.end; });
      };
      if (preset.field) shared[preset.field] = line;
      refreshers.push(chips.refresh);
      chips.nodes.forEach(function (chip) { row.appendChild(chip); });
      body.appendChild(row);
    });
    if (!tab.keys.length) body.appendChild(el("p", { "data-look-empty": "" }, "This element has nothing to set here."));

    tab.keys.forEach(function (k) {
      if (tab.presets.some(function (p) { return p.pair && p.pair[0] === k.key && p.field !== k.key; })) return; // held by the chips' row
      var line = shared[k.key];
      var row = line ? line.row : el("div");
      // The chips' own value where the field edits another one (a minimum height beside the exact height).
      var hiddenKey: string = line && line.preset.pair && line.preset.pair[0] !== k.key ? line.preset.pair[0] : "";
      row.setAttribute("data-look-key", k.key);
      var label = el("span", {}, k.label);
      var holder = el("span", { "data-look-input": "" });
      var desktop = el("button", { type: "button", "data-look-desktop": "", "aria-pressed": "false",
        title: "Desktop value", "aria-label": "Edit the desktop value of " + k.label }, "🖥︎");
      var reset = el("button", { type: "button", "data-look-reset": "" }, "Reset");
      var onDesktop = false;
      function key(): string { return onDesktop ? k.key + DESKTOP : k.key; }
      /** The stored values this row shows. */
      function held(): string[] {
        return [key()].concat(line ? line.own() : []).filter(function (name, i, all) { return values[name] !== undefined && all.indexOf(name) === i; });
      }
      function draw(): void {
        // A kind that placed the desktop switch in its field gives it back before each drawing.
        function empty(): void {
          if (desktop.parentNode !== row) row.insertBefore(desktop, reset);
          clear(holder);
        }
        function builtIn(): void {
          empty();
          holder.appendChild(input(k.control, values[key()], grey[key()], function (v) { set(key(), v); }));
        }
        if (o.kinds) {
          empty();
          var kind = kindOf(k.control);
          if (kind) guarded(function () { kind.render(context(k.key, k.control, holder, onDesktop, desktop)); }, builtIn);
        } else builtIn();
        // A minimum that no chip means and no exact value replaces would else be stored and not seen.
        var least: any = hiddenKey ? values[hiddenKey + line!.end] : undefined;
        if (least && values[key()] === undefined && !line!.on()) holder.appendChild(el("span", { "data-look-note": "" }, "At least " + show(least, { kind: "number", unit: "px" })));
        var note = held().filter(function (name) { return o.notes && o.notes[name] && same(values[name], o.values[name]); })[0];
        if (note) holder.appendChild(el("span", { "data-look-note": "" }, o.notes![note]));
        reset.hidden = !held().length;
        row.setAttribute("data-look-editing", [key()].concat(hiddenKey ? [hiddenKey + line!.end] : []).join(" "));
      }
      desktop.addEventListener("click", function () {
        onDesktop = !onDesktop;
        if (line) { line.end = onDesktop ? DESKTOP : ""; line.refresh(); }
        desktop.setAttribute("aria-pressed", String(onDesktop));
        draw();
        if (desktop.parentNode !== row) desktop.focus(); // moving it lost the focus
      });
      reset.addEventListener("click", function () { held().forEach(function (name) { set(name, null); }); });
      refreshers.push(draw);
      (line ? [holder, desktop, reset] : [label, holder, desktop, reset]).forEach(function (node) { row.appendChild(node); });
      draw();
      if (!line) body.appendChild(row);
    });
    hooks.forEach(function (hook) { guarded(function () { hook.afterGroup(body, o.role); }); });
  });
  // A readback during typing must keep the native input (even "-" has a caret but no value yet).
  return function keepEditing(next: Record<string, unknown>, model: LookPanelRole, pending: boolean): boolean {
    if (!editing && !(pending && down && waiting)) return false;
    values = next;
    own = Object.assign({}, model.levels ? model.levels.own : next);
    waiting = true;
    return true;
  };
}
