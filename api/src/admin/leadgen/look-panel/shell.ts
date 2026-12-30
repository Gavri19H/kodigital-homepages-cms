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
import type { LookPanelRole, shadowEdit } from "./model";

export interface LookTabsOptions {
  role: string;
  model: LookPanelRole;
  values: Record<string, unknown>;
  grey?: Record<string, unknown>;
  /** key -> a sentence under a stored value, shown while that value stands in the row. */
  notes?: Record<string, string>;
  /** `takenBack`: the null takes an edit back and never clears a setting of another panel that lies below. */
  onChange(key: string, value: unknown, takenBack?: boolean): void;
  /** Save must be a press target before leaving a number commits it. */
  onTyping?(active: boolean): void;
  /** Decorations which can move the next control must wait for the rows. */
  onRedraw?(): void;
  onReady?(set: (key: string, value: unknown) => void): void;
  /** model.ts shadowEdit: what an edit of one shadow value changes beside it. Without it each value is stored alone. */
  shadowEdit?: typeof shadowEdit;
  /** The object kindsSource() writes into the page script. */
  kinds?: any;
  /** Which level is edited; a kind reads it as ctx.scope. Default "part". */
  scope?: "theme" | "part" | "section";
}

// The DOM is typed loosely on purpose: the Worker build has no DOM types, and the panel test runs a small fake one.
export function lookTabs(host: any, o: LookTabsOptions) {
  var doc = host.ownerDocument;
  var studioPart = host.closest && host.closest("[data-builder-studio] [data-insp-entry^=part-]");
  // The mark "own" says that a level draws its shadow numbers: the list of the step has no such choice.
  function shown(from: any): Record<string, unknown> {
    var out: Record<string, unknown> = {};
    Object.keys(from || {}).forEach(function (k) { if (from[k] !== "own" || k.indexOf("box.shadow.step") !== 0) out[k] = from[k]; });
    return out;
  }
  var values = shown(o.values), grey = shown(o.grey);
  var levels: any = o.model.levels || { own: Object.assign({}, o.values), below: {}, steps: {} };
  var DESKTOP = "@desktop";
  function inherited(key: string): unknown {
    if (!studioPart || !key.endsWith(DESKTOP)) return grey[key];
    var base = key.slice(0, -DESKTOP.length);
    return grey[key] ?? values[base] ?? grey[base];
  }
  var HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
  var refreshers: Array<() => void> = [];

  function el(tag: string, attrs?: Record<string, string>, text?: string): any {
    var node = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, attrs![name]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function clear(node: any): void { while (node.firstChild) node.removeChild(node.firstChild); }
  function words(s: string): string {
    var text = String(s).replace(/[._]/g, " ");
    if (!studioPart) return text;
    var names: Record<string, string> = {
      xs: "Extra small", s: "Small", sm: "Small", m: "Medium", md: "Medium", l: "Large", lg: "Large", xl: "Extra large", xxl: "Huge",
      "-xs": "Overlap extra small", "-sm": "Overlap small", "-md": "Overlap medium",
      "-lg": "Overlap large", "-xl": "Overlap extra large", "-xxl": "Overlap huge",
      center: "Centre", list: "List with circles", cards: "Tall cards", picture_right: "Picture on right",
      brand_primary: "Brand", brand_secondary: "Second brand", surface_wash: "Soft fill", text_primary: "Text",
      text_muted: "Muted text", card_background: "Card", page_background: "Page", border: "Border",
      button_primary_bg: "Button", button_primary_text: "Button text", button_secondary_bg: "Second button",
      antialiased: "Thin", line_through: "Strike-through", border_box: "Include border", content_box: "Content only",
    };
    return names[s] || text.charAt(0).toUpperCase() + text.slice(1);
  }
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
      // A list like px / Own / Screen has one numeric unit, even before a local choice.
      if (control?.kind === "switch") {
        var numbers = control.alts.filter(function (alt: any) { return alt.kind === "number"; });
        if (numbers.length === 1) control = numbers[0];
      }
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
  function set(key: string, value: unknown): void {
    var end = key.slice(-DESKTOP.length) === DESKTOP ? DESKTOP : "";
    var base = end ? key.slice(0, -end.length) : key, given = value !== null && value !== undefined;
    var cards = levels.cards, edit = o.shadowEdit && o.shadowEdit(key, given ? value : null, levels);
    if (edit) {
      // Only a Reset of Cards' own number takes the Cards setting away. Every other one leaves what lies below, and that is shown.
      var kept = levels.cards === cards;
      Object.keys(edit).forEach(function (name) {
        var now = edit![name];
        if (now === null) delete levels.own[name]; else levels.own[name] = now;
        if (now === null && kept && o.model.levels) now = (cards || shown(levels.below))[name];
        if (now === null || now === undefined || now === "own") delete values[name]; else values[name] = now;
        o.onChange(name, edit![name], kept);
      });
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
    // The answer steps and their pixel fields replace one another, including
    // on Reset. A zero here would leave a second, editable minimum behind.
    var answerHeight = studioPart?.isAnswerHeight?.(o.role, key);
    if (given || answerHeight) others.forEach(function (name) {
      var other = name + end;
      if (values[other] === undefined) return;
      if (!answerHeight && other.indexOf("size.min_height") === 0) values[other] = 0; else delete values[other];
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
    // Tab can land on a hex field while the previous number commits. Keep its
    // caret and let the existing blur handler finish the pending redraw.
    if (!first && tracked.has(field) && field.getAttribute("type") === "text") { field.select(); return; }
    var row = (host.contains(field) || studioPart && studioPart.contains(field)) ? field.closest("[data-look-key]") : null;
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
  function input(control: any, value: unknown, greyValue: unknown, done: (v: unknown) => void, resetGroup?: () => void): any {
    var notSet = unset(greyValue, control);
    if (control.kind === "colour") {
      var box = el("span", { "data-look-control": "colour" });
      var roles = el("select", { "aria-label": "Theme colour" });
      option(roles, "", notSet);
      control.roles.forEach(function (role: string) { option(roles, role, words(role)); });
      var hex = el("input", { type: "text", placeholder: "#RRGGBB", "aria-label": "Hex colour" });
      hex.value = typeof value === "string" && HEX.test(value) ? value : "";
      // Layout shortens literal colour options to the code. Keep this display-only choice distinct from Theme.
      if (hex.value) option(roles, "off-theme", "Off theme · " + hex.value.toUpperCase());
      roles.value = hex.value ? "off-theme" : typeof value === "string" ? value : "";
      if (studioPart) {
        box.setAttribute("data-inherited", typeof greyValue === "string" ? greyValue : "");
        hex.placeholder = !hex.value && roles.value ? words(roles.value) : "Theme";
      }
      track(hex);
      roles.addEventListener("change", function () {
        if (roles.value === "off-theme") return;
        if (!roles.value && hex.value && resetGroup) resetGroup();
        else done(roles.value || null);
      });
      hex.addEventListener("change", function () {
        if (hex.readOnly) return;
        var v = String(hex.value).trim();
        if (v === "" && studioPart && resetGroup) resetGroup();
        else if (v === "") done(null);
        else if (HEX.test(v)) done(v.toUpperCase());
      });
      if (!studioPart) {
        var swatch = el("i", { "data-insp-swatch": "", "aria-hidden": "true" });
        var paint = function () {
          var colour = hex.value || (!roles.value && typeof greyValue === "string" ? greyValue : "");
          swatch.setAttribute("style", HEX.test(colour) ? "background-color:" + colour : "");
        };
        paint();
        hex.addEventListener("input", paint);
        box.appendChild(swatch);
      }
      box.appendChild(roles);
      box.appendChild(hex);
      if (studioPart) hex.readOnly = !hex.value;
      return box;
    }
    if (control.kind === "toggle" && !studioPart) {
      var toggle = el("input", { type: "checkbox", role: "switch", "data-look-control": "toggle" });
      toggle.checked = (value ?? greyValue) === true;
      toggle.addEventListener("change", function () { done(toggle.checked); });
      return toggle;
    }
    if (control.kind === "select" || control.kind === "toggle") {
      var select = el("select", { "data-look-control": control.kind });
      option(select, "", notSet);
      if (control.kind === "toggle") { option(select, "true", "Yes"); option(select, "false", "No"); }
      else control.options.forEach(function (name: string) { option(select, name, words(name)); });
      select.value = value === undefined ? "" : String(value);
      select.addEventListener("change", function () {
        var v = select.value;
        if (control.curve && v === "custom") return;
        done(v === "" ? null : control.kind === "toggle" ? v === "true" : v);
      });
      if (control.curve) {
        var pair = el("div", { style: "display:grid;gap:4px;min-width:0" });
        var custom = el("input", { type: "text", "aria-label": "Custom curve", placeholder: "0.2, 0.8, 0.2, 1" });
        custom.value = Array.isArray(value) ? value.join(", ") : "";
        if (Array.isArray(value)) { option(select, "custom", "Custom"); select.value = "custom"; }
        function points() {
          const raw = String(custom.value).trim();
          const parts = raw.split(",").map(x => x.trim());
          const valid = parts.length === 4 && parts.every((x, i) =>
            /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(x) && (i % 2 ? +x >= -2 && +x <= 3 : +x >= 0 && +x <= 1));
          custom.setCustomValidity(!raw || valid ? "" : "Enter four curve values.");
          custom.setAttribute("aria-invalid", String(!!raw && !valid));
          return valid ? parts.map(Number) : null;
        }
        custom.addEventListener("input", points);
        custom.addEventListener("change", () => {
          const value = points();
          if (value || !custom.value.trim()) done(value);
        });
        track(custom);
        pair.appendChild(select);
        pair.appendChild(custom);
        return pair;
      }
      return select;
    }
    if (control.kind === "number") {
      var wrap = el("span", { "data-look-control": "number" });
      // The browser sizes a number field for its largest number only; the grey theme value also carries its unit ("2 px").
      var field = el("input", { type: "number", min: String(control.min), max: String(control.max), step: String(control.step), style: "min-width:11ch" });
      var n = typeof value === "number" ? value : typeof value === "string" ? parseFloat(value) : NaN;
      field.value = isFinite(n) ? String(n) : "";
      if (studioPart && greyValue === undefined) field.placeholder = "Not set";
      if (greyValue !== undefined) field.setAttribute("placeholder", studioPart ? String(greyValue) : show(greyValue, control));
      field.addEventListener("change", function () {
        var text = String(field.value).trim();
        if (studioPart?.isAnswerHeight?.(o.role, field.closest("[data-look-key]")?.dataset.lookKey)) {
          if (!field.validity.valid) { field.value = isFinite(n) ? String(n) : ""; return; }
          if (!text && !isFinite(n)) return;
        }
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
      // Only letter spacing starts with an empty px box. Text size waits for a choice.
      if (!picked && o.model.tabs.some(tab => tab.keys.some(k => k.key === "text.letter_spacing" && k.control === control)))
        picked = choices.find(c => c.label === "px");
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
      }, function () { done(null); })); // A state shadow is one value. Theme resets it like the row's Reset.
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
    var number = formOf(values[full]) || formOf(inherited(full)) || numbers[0] || {};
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
      field: holder, value: values[full], themeValue: inherited(full), widthKey: onDesktop ? DESKTOP : "", scope: o.scope || "part",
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
  var baseRows: Record<string, any> = {};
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
      function matches(i: number): boolean {
        return picks[i]!.every(function (key) { return same(values[key + line.end], preset.options[i]!.values[key]); });
      }
      var chips = chipRow(preset.options.map(function (choice) { return choice.label; }), function (i) {
        // Leave a stored step selectable when an older number stands beside it.
        if (!line.end && studioPart?.isAnswerHeight?.(o.role, preset.field) &&
            (values["size.height"] !== undefined || studioPart.hasAnswerNumber())) return false;
        // A plain answer uses the normal scale. An exact size supersedes
        // it, even when the number happens to match the default size.
        if (studioPart && o.role === "answer_text" && preset.field === "text.scale" && !line.end &&
            values["text.scale"] === undefined && values["text.size"] === undefined) {
          return preset.options[i]!.values["text.scale"] === 1;
        }
        // Outline and transparent share the fill. Prefer the full match.
        return matches(i) && (!studioPart || !picks.some(function (keys, j) {
          return (keys.length > picks[i]!.length || keys.length === picks[i]!.length && j < i) && matches(j);
        }));
      }, function (i) {
        if (studioPart && picks[i]!.includes("box.border.colour") &&
            !Object.keys(preset.options[i]!.values).length && matches(i)) return;
        picks[i]!.forEach(function (key) { set(key + line.end, preset.options[i]!.values[key] ?? null); });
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
      // Only the choices share a bar. Exact fields, desktop and Reset stay outside.
      var bar = studioPart ? el("span", { "data-look-control": "chips" }) : row;
      if (studioPart) row.appendChild(bar);
      chips.nodes.forEach(function (chip) { bar.appendChild(chip); });
      body.appendChild(row);
    });
    if (!tab.keys.length) body.appendChild(el("p", { "data-look-empty": "" }, "This element has nothing to set here."));

    var padding: any;
    var diagram = !studioPart && ["top", "left", "right", "bottom"].every(function (side) {
      return tab.keys.some(function (k) { return k.key === "box.pad." + side; });
    });
    var states: Record<string, any> = {};
    if (tab.group === "state" && !studioPart && tab.keys.length) {
      var names = Array.from(new Set(["normal"].concat(tab.keys.map(function (k) { return k.key.split(".")[1]!; }))));
      var bar = el("div", { "data-look-states": "" });
      body.appendChild(bar);
      var current = host.getAttribute("data-look-state") || "normal";
      if (!names.includes(current)) current = "normal";
      var buttons = chipRow(names.map(function (s) { return s.charAt(0).toUpperCase() + s.slice(1); }), function (i) {
        return names[i] === current;
      }, function (i) {
        current = names[i];
        host.setAttribute("data-look-state", current);
        names.forEach(function (s) { states[s].hidden = current !== s; });
        buttons.refresh();
      });
      names.forEach(function (s, i) {
        bar.appendChild(buttons.nodes[i]);
        var group = el("div", { "data-look-state-group": s });
        group.hidden = s !== current;
        states[s] = group;
        body.appendChild(group);
      });
      var bases: Record<string, string[]> = {
        fill: ["box.fill.colour"], border_colour: ["box.border.colour"], border_width: ["box.border.width"],
        text_colour: ["text.colour"], text_weight: ["text.weight"], visible: ["box.visible"],
        shadow: Object.keys(baseRows).filter(key => key.startsWith("box.shadow.")),
        above: ["place.above"], min_height: ["size.min_height"], pad_y: ["box.pad.top", "box.pad.bottom"],
        left: ["place.left"], right: ["place.right"], max_width: ["size.max_width"]
      };
      new Set(tab.keys.flatMap(k => bases[k.key.split(".")[2]!] || [])).forEach(function (key) {
        var row = baseRows[key], slot = el("span", { hidden: "" });
        if (!row) return;
        function move(): void {
          if (openGroup === "state" && !slot.parentNode) {
            row.parentNode.insertBefore(slot, row);
            states.normal.appendChild(row);
          } else if (openGroup !== "state" && slot.parentNode) {
            slot.parentNode.insertBefore(row, slot);
            slot.parentNode.removeChild(slot);
          }
        }
        openers.push(move);
        move();
      });
    }
    tab.keys.forEach(function (k) {
      if (tab.presets.some(function (p) { return p.pair && p.pair[0] === k.key && p.field !== k.key; })) return; // held by the chips' row
      var line = shared[k.key];
      var row = line ? line.row : el("div");
      // The chips' own value where the field edits another one (a minimum height beside the exact height).
      var hiddenKey: string = line && line.preset.pair && line.preset.pair[0] !== k.key ? line.preset.pair[0] : "";
      row.setAttribute("data-look-key", k.key);
      if (!studioPart && tab.group !== "state") baseRows[k.key] = row;
      var label = el("span", {}, k.label);
      var seconds = studioPart && k.key.endsWith("_ms") && k.control.kind === "number";
      var holder = el("span", { "data-look-input": "" });
      var desktop = el("button", { type: "button", "data-look-desktop": "", "aria-pressed": "false",
        title: "Desktop value", "aria-label": "Edit the desktop value of " + k.label }, studioPart ? "" : "🖥︎");
      if (studioPart) desktop.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="2" width="13" height="9" rx="1.5"/><path d="M8 11v3m-4 0h8"/></svg>';
      var reset = el("button", { type: "button", "data-look-reset": "" }, "Reset");
      var onDesktop = false;
      function key(): string { return onDesktop ? k.key + DESKTOP : k.key; }
      /** The stored values this row shows. */
      function held(): string[] {
        return [key()].concat(line ? line.own() : []).filter(function (name, i, all) { return values[name] !== undefined && all.indexOf(name) === i; });
      }
      // Progress has no words. Its size row stays solely for Reset, even for a phone-only value.
      function resetKeys(): string[] {
        var active = held();
        if (active.length || (k.key !== "text.size" && k.key !== "text.scale") ||
            studioPart?.getAttribute("data-insp-entry") !== "part-in-page-progress") return active;
        var stored = [k.key + "@phone", k.key, k.key + DESKTOP].find(function (name) { return values[name] !== undefined; });
        return stored ? [stored] : [];
      }
      function draw(): void {
        var focusedSwitch = k.control.kind === "toggle" && holder.contains?.(doc.activeElement);
        // A kind that placed the desktop switch in its field gives it back before each drawing.
        function empty(): void {
          if (desktop.parentNode !== row) row.insertBefore(desktop, reset);
          clear(holder);
        }
        function builtIn(): void {
          empty();
          holder.appendChild(input(k.control, values[key()], inherited(key()), function (v) { set(key(), v); }));
        }
        if (seconds) {
          empty();
          var scale = function (value: unknown) { return typeof value === "number" ? value / 1000 : value; };
          var control = k.control as any;
          holder.appendChild(input(Object.assign({}, control, { min: scale(control.min), max: scale(control.max),
            step: scale(control.step), unit: "s" }), scale(values[key()]), scale(inherited(key())),
            function (v) { set(key(), v == null ? null : Math.round(Number(v) * 1000)); }));
        } else if (o.kinds) {
          empty();
          var kind = kindOf(k.control);
          if (kind) guarded(function () { kind.render(context(k.key, k.control, holder, onDesktop, desktop)); }, builtIn);
        } else builtIn();
        // A minimum that no chip means and no exact value replaces would else be stored and not seen.
        var least: any = hiddenKey ? values[hiddenKey + line!.end] : undefined;
        if (least && values[key()] === undefined && !line!.on()) holder.appendChild(el("span", { "data-look-note": "" }, "At least " + show(least, { kind: "number", unit: "px" })));
        var note = held().filter(function (name) { return o.notes && o.notes[name] && same(values[name], o.values[name]); })[0];
        if (note) holder.appendChild(el("span", { "data-look-note": "" }, o.notes![note]));
        if (studioPart) holder.querySelectorAll("input,select").forEach(function (field: any) {
          if (!field.hasAttribute("aria-label")) field.setAttribute("aria-label", k.label);
        });
        if (!studioPart && k.control.kind === "toggle") {
          var toggle = holder.querySelector?.("input");
          if (toggle) {
            toggle.setAttribute("aria-label", k.label);
            if (focusedSwitch) toggle.focus();
          }
        }
        if (k.key === "size.width") {
          var bleedKey = "place.bleed" + (onDesktop ? DESKTOP : "");
          var bleed = values[bleedKey] ?? inherited(bleedKey);
          if (typeof bleed === "boolean") holder.appendChild(el("span", { "data-look-note": "" },
            "Edge to edge " + (bleed ? "Yes" : "No") + " wins. Clear it for Exact width."));
        }
        reset.hidden = !resetKeys().length;
        row.setAttribute("data-look-editing", [key()].concat(hiddenKey ? [hiddenKey + line!.end] : []).join(" "));
      }
      desktop.addEventListener("click", function () {
        onDesktop = !onDesktop;
        if (line) { line.end = onDesktop ? DESKTOP : ""; line.refresh(); }
        desktop.setAttribute("aria-pressed", String(onDesktop));
        draw();
        if (desktop.parentNode !== row) desktop.focus(); // moving it lost the focus
      });
      reset.addEventListener("click", function () { resetKeys().forEach(function (name) { set(name, null); }); });
      refreshers.push(draw);
      (line ? [holder, desktop, reset] : [label, holder, desktop, reset]).forEach(function (node) { row.appendChild(node); });
      draw();
      if (line) return;
      var state = k.key.split(".")[1]!;
      if (diagram && k.key.startsWith("box.pad.")) {
        if (!padding) {
          padding = el("div", { "data-look-padding": "", "aria-label": "Inner space" });
          padding.appendChild(el("span", { style: "grid-area:centre" }, "Content"));
          body.appendChild(padding);
        }
        row.setAttribute("style", "grid-area:" + k.key.slice(8));
        padding.appendChild(row);
      } else if (states[state]) {
        label.textContent = k.key.endsWith(".time_ms") ? "Change time" : k.key.endsWith(".curve") ? "Curve" : k.label;
        states[state].appendChild(row);
      } else body.appendChild(row);
    });
    hooks.forEach(function (hook) { guarded(function () { hook.afterGroup(body, o.role); }); });
  });
  o.onReady?.(set);
  // A readback during typing must keep the native input (even "-" has a caret but no value yet).
  return function keepEditing(next: Record<string, unknown>, pending: boolean, read?: unknown): boolean {
    if (!editing && !(pending && down && waiting)) return false;
    values = shown(next);
    if (read) levels = read; else levels.own = Object.assign({}, next);
    waiting = true;
    return true;
  };
}
