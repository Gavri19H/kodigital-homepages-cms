// The look panel shell (draw-api v1 §10 CR-S6-1): ONE function that draws the tabs of one element kind from given
// values and reports each edit. The theme look panel (panel.ts) uses it; S6's "different here" panel reuses it with the
// theme's values in grey. It runs in the browser: it is embedded with embedFn, so it reads nothing outside itself.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
//
// lookTabs(host, { role, model, values, grey?, onChange(key, value | null) }):
//   model  = lookPanelRole(role) (model.ts): tabs Box, Text, Size, Placement, States, Motion;
//   values = the look values shown (key → value; "@desktop" twins included);
//   grey   = values shown in grey where `values` has none (S6: the theme's values);
//   onChange(key, value) on every edit; null = back to not set (reset).
// A closed tab shows one line listing its set values in plain words; a preset chip writes its option's keys; the
// monitor button on a value edits its "@desktop" twin. The shell stores nothing: the caller saves.
import type { LookPanelRole } from "./model";

export interface LookTabsOptions {
  role: string;
  model: LookPanelRole;
  values: Record<string, unknown>;
  grey?: Record<string, unknown>;
  onChange(key: string, value: unknown): void;
}

// The DOM is typed loosely on purpose: the Worker build has no DOM types, and the panel test runs a small fake one.
export function lookTabs(host: any, o: LookTabsOptions): void {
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
  function set(key: string, value: unknown): void {
    if (value === null || value === undefined) delete values[key];
    else values[key] = value;
    o.onChange(key, value === undefined ? null : value);
    refreshers.forEach(function (fn) { fn(); });
  }

  // One input for one control; done(value) on an edit, done(null) when cleared.
  function input(control: any, value: unknown, greyValue: unknown, done: (v: unknown) => void): any {
    var notSet = greyValue === undefined ? "Not set" : "As the theme: " + show(greyValue, control);
    if (control.kind === "colour") {
      var box = el("span", { "data-look-control": "colour" });
      var roles = el("select", { "aria-label": "Theme colour" });
      option(roles, "", notSet);
      control.roles.forEach(function (role: string) { option(roles, role, words(role)); });
      var hex = el("input", { type: "text", placeholder: "#RRGGBB", "aria-label": "Hex colour" });
      roles.value = typeof value === "string" && !HEX.test(value) ? value : "";
      hex.value = typeof value === "string" && HEX.test(value) ? value : "";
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
      var field = el("input", { type: "number", min: String(control.min), max: String(control.max), step: String(control.step) });
      var n = typeof value === "number" ? value : typeof value === "string" ? parseFloat(value) : NaN;
      field.value = isFinite(n) ? String(n) : "";
      if (greyValue !== undefined) field.setAttribute("placeholder", show(greyValue, control));
      field.addEventListener("change", function () {
        var text = String(field.value).trim();
        if (text === "") { done(null); return; }
        var v = Number(text);
        if (isFinite(v)) done(control.text ? v + control.unit : v);
      });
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

  clear(host);
  o.model.tabs.forEach(function (tab) {
    var section = el("section", { "data-look-tab": tab.group });
    var head = el("button", { type: "button", "data-look-tab-toggle": tab.group, "aria-expanded": "false" });
    var title = el("span", { "data-look-tab-label": "" }, tab.label);
    var line = el("span", { "data-look-summary": "" });
    var body = el("div", { "data-look-tab-body": "" });
    var open = false;
    body.hidden = true;
    head.appendChild(title);
    head.appendChild(line);
    head.addEventListener("click", function () {
      open = !open;
      body.hidden = !open;
      line.hidden = open;
      head.setAttribute("aria-expanded", String(open));
    });
    section.appendChild(head);
    section.appendChild(body);
    host.appendChild(section);

    var controls: Record<string, any> = {};
    tab.keys.forEach(function (k) { controls[k.key] = k.control; });
    function summary(): string {
      var parts: string[] = [];
      tab.keys.forEach(function (k) {
        [k.key, k.key + DESKTOP].forEach(function (key) {
          if (values[key] === undefined) return;
          parts.push((key === k.key ? k.label : k.label + " on desktop") + " " + show(values[key], k.control));
        });
      });
      return parts.length ? parts.join(", ") : "Nothing set";
    }
    refreshers.push(function () { line.textContent = summary(); });
    line.textContent = summary();

    tab.presets.forEach(function (preset) {
      var row = el("div", { "data-look-preset": preset.control });
      row.appendChild(el("span", {}, preset.label));
      preset.options.forEach(function (choice) {
        var chip = el("button", { type: "button", "data-look-chip": choice.label }, choice.label);
        var keys = Object.keys(choice.values);
        if (!keys.length) {
          // An empty choice matches unset values and resets every key used by this preset.
          keys = Array.from(new Set(preset.options.flatMap(function (option) { return Object.keys(option.values); })));
        }
        function pressed(): void {
          var on = keys.every(function (key) { return same(values[key], choice.values[key]); });
          chip.setAttribute("aria-pressed", String(on));
        }
        chip.addEventListener("click", function () {
          keys.forEach(function (key) { set(key, choice.values[key] ?? null); });
        });
        refreshers.push(pressed);
        pressed();
        row.appendChild(chip);
      });
      body.appendChild(row);
    });
    if (!tab.keys.length) body.appendChild(el("p", { "data-look-empty": "" }, "This element has nothing to set here."));

    tab.keys.forEach(function (k) {
      var row = el("div", { "data-look-key": k.key });
      var label = el("span", {}, k.label);
      var holder = el("span", { "data-look-input": "" });
      var desktop = el("button", { type: "button", "data-look-desktop": "", "aria-pressed": "false",
        title: "Desktop value", "aria-label": "Edit the desktop value of " + k.label }, "🖥︎");
      var reset = el("button", { type: "button", "data-look-reset": "" }, "Reset");
      var onDesktop = false;
      function key(): string { return onDesktop ? k.key + DESKTOP : k.key; }
      function draw(): void {
        clear(holder);
        holder.appendChild(input(k.control, values[key()], grey[key()], function (v) { set(key(), v); }));
        reset.hidden = values[key()] === undefined;
        row.setAttribute("data-look-editing", key());
      }
      desktop.addEventListener("click", function () {
        onDesktop = !onDesktop;
        desktop.setAttribute("aria-pressed", String(onDesktop));
        draw();
      });
      reset.addEventListener("click", function () { set(key(), null); });
      refreshers.push(draw);
      draw();
      row.appendChild(label);
      row.appendChild(holder);
      row.appendChild(desktop);
      row.appendChild(reset);
      body.appendChild(row);
    });
  });
}
