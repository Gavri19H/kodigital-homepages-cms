import { createDynRegistry } from "../../../public/leadgen/dynamic/registry";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { dynInspectorGroups } from "../dynamic/slots";
import { styleControls, styleMembers } from "./spec/exact-style";
import { presetId } from "./spec/exact-style/groups";
import type { InspectorWidgetDef, LegacyUse, WidgetBinding } from "./types";

const widgets = createDynRegistry<InspectorWidgetDef>("inspector widget", def => def.id);

export function registerInspectorWidget(def: InspectorWidgetDef): void {
  widgets.register(def);
}

export function inspectorWidgets(): readonly InspectorWidgetDef[] {
  return widgets.read();
}

export function widgetServerHtml(def: InspectorWidgetDef, config?: WidgetBinding["config"]): string {
  const source = def.source;
  switch (source.kind) {
    case "dyn-group": {
      const key = source.groupKey === "$config" ? config?.groupKey : source.groupKey;
      return dynInspectorGroups().find(group => group.key === key)?.html(true) ?? "";
    }
    case "legacy-dom":
      return "";
    case "script":
      return source.html();
  }
}

// Function names come from widget definitions and resolve inside the Studio island.
function islandFunction(name: string): string {
  if (!name) return "null";
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error(`Invalid Studio function name "${name}"`);
  return `(typeof ${name} === 'function' ? ${name} : null)`;
}

function legacyUseScript(use: LegacyUse): string {
  const options = { selector: use.roots.join(","), fill: use.fill ?? ["record"], save: use.save ?? [], direct: !!use.direct };
  return `Object.assign(${jsonForScriptTag(options)}, { populate: ${islandFunction(use.populate)}, collect: ${islandFunction(use.collect)} })`;
}

// FULL-FD (ruling C-18 size watch): the full-editor widgets (ids "r6-…", +932 KB of script since 5a324205) load as one
// separately cached chunk on the served Studio page. The page's inline inspector script keeps every other widget; the
// chunk is evaluated inside the same inspector closure (engine.ts).
// FULL-FK (ruling C-25): the chunk is a script file at a content-hashed URL (GET /inspector-widgets.<hash>.js, cached
// immutable), referenced by a <script src> just before the page's inline script, so its widgets are registered before
// any panel renders.
export function isLazyWidget(def: InspectorWidgetDef): boolean {
  return def.id.startsWith("r6-") && def.source.kind === "script" && !!def.source.script;
}

function scriptRegistration(source: { script?: string }): string {
  return source.script ? `(function () {\n${source.script.replace(/<\/script/gi, "<\\/script")}\n}());` : "";
}

/** The global the chunk file stores its code in; the inline inspector script evaluates it and deletes it. */
export const LAZY_WIDGETS_GLOBAL = "__LG_INSPECTOR_WIDGETS__";

// X11 (R13 speed): engine.ts provides the record-independent bootstrap JSON (#lg-inspector-bootstrap) the served page
// reads from this file instead of its own HTML, so a repeat visit does not download it again.
let chunkBootstrap: (() => string) | undefined;
const BOOTSTRAP_ID = "lg-inspector-bootstrap";
export function provideChunkBootstrap(source: () => string): void {
  chunkBootstrap = source;
  chunkMemo = undefined;
}

// One build per set of registered widgets (the registry only grows; tests may reset it).
let chunkMemo: { defs: readonly InspectorWidgetDef[]; code: string; file: string; version: string } | undefined;
function chunkBuild() {
  // The bootstrap describes every registered widget, so the file is rebuilt when any of them changes.
  const defs = chunkBootstrap ? inspectorWidgets() : inspectorWidgets().filter(isLazyWidget);
  if (chunkMemo && chunkMemo.defs.length === defs.length && chunkMemo.defs.every((def, i) => def === defs[i])) return chunkMemo;
  const code = defs.filter(isLazyWidget).map(def => scriptRegistration(def.source as { script?: string })).filter(Boolean).join("\n  ");
  const file = `window.${LAZY_WIDGETS_GLOBAL} = ${jsonForScriptTag(code)};\n`
    // X11: run just before the page's inline script, the file fills the page's empty #lg-inspector-bootstrap.
    + (chunkBootstrap ? `(function (boot) {\n  if (boot && !boot.textContent) boot.textContent = ${JSON.stringify(chunkBootstrap())};\n}(typeof document === "object" && document ? document.getElementById(${JSON.stringify(BOOTSTRAP_ID)}) : null));\n` : "");
  chunkMemo = { defs: defs.slice(), code, file, version: contentHash(file) };
  return chunkMemo;
}

// FNV-1a over the exact file served at this immutable URL.
function contentHash(file: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < file.length; i++) hash = Math.imul(hash ^ file.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

// Only mark the controls that can open Custom. Keep the member map, roles,
// property menus and editors together, in the separately cached script.
function styleLaunchers() {
  const ids = new Set(Object.keys(styleMembers));
  for (const [entry, spec] of Object.entries(styleControls)) {
    for (const target of spec.targets) for (const group of target.groups) {
      for (const name of Object.keys(group.links)) ids.add(presetId(entry, name));
    }
  }
  return ids;
}

function styleRegistration(source: { script?: string }): string {
  return `Object.assign(styleMembers, ${jsonForScriptTag(styleMembers)});
  Object.keys(data.bindings).forEach(function (id) {
    var b = data.bindings[id];
    if (b.widget === 'exact-style') b.config = { entry:id.split('/')[0], path:b.owns[0] };
  });
  ${scriptRegistration(source)}`;
}

let styleMemo: { def: InspectorWidgetDef; file: string; url: string; launchers: Set<string> } | undefined;
export function styleWidgetChunk() {
  const def = inspectorWidgets().find(item => item.id === "exact-style");
  if (!def || def.source.kind !== "script") return;
  if (styleMemo?.def === def) return styleMemo;
  const file = styleRegistration(def.source);
  const url = "/api/admin/leadgen/inspector-styles." + contentHash(file) + ".js";
  return styleMemo = { def, file, url, launchers: styleLaunchers() };
}

/** The lazily loaded widget chunk: the script registrations of the full-editor widgets, in registration order. */
export function lazyWidgetChunk(): string {
  return chunkBuild().code;
}

/** The served chunk file: it stores lazyWidgetChunk() in window.__LG_INSPECTOR_WIDGETS__ (a JSON string). */
export function lazyWidgetChunkFile(): string {
  return chunkBuild().file;
}

/** A short content hash of the served chunk file (FNV-1a, 8 hex digits). */
export function lazyWidgetChunkVersion(): string {
  return chunkBuild().version;
}

/** The chunk's URL: /api/admin/leadgen/inspector-widgets.<hash>.js. */
export function lazyWidgetChunkUrl(): string {
  return "/api/admin/leadgen/inspector-widgets." + lazyWidgetChunkVersion() + ".js";
}

export function widgetClientTable(lazy = false): string {
  const registrations = inspectorWidgets().map(def => {
    const { id, owns, source } = def;
    if (lazy && (isLazyWidget(def) || def.id === "exact-style")) return "";
    const key = jsonForScriptTag(id);
    switch (source.kind) {
      case "dyn-group": {
        const group = dynInspectorGroups().find(item => item.key === source.groupKey);
        const title = group?.title ?? (source.groupKey === "$config" ? "" : source.groupKey);
        return `inspector.widget(${key}, dynGroupWidget(${jsonForScriptTag(source.groupKey)}, ${jsonForScriptTag(title)}));`;
      }
      case "legacy-dom": {
        const fallback = legacyUseScript({ roots: [source.selector], populate: source.populate, collect: source.collect });
        const uses = Object.entries(source.uses ?? {}).map(([name, use]) =>
          `[${jsonForScriptTag(name)}, ${legacyUseScript(use)}]`);
        return `inspector.widget(${key}, legacyWidget(${jsonForScriptTag(owns)}, ${fallback}, new Map([${uses.join(", ")}])));`;
      }
      case "script":
        return id === "exact-style" ? styleRegistration(source) : scriptRegistration(source);
    }
  });

  // Runs inside the inspector closure, after widget() is available. Each dyn
  // group gets a stable scratch identity: existing collectors such as
  // l6_visual_kind repopulate (discarding edits) if given a different object.
  return `
  function failureReason(error, fallback) {
    var detail = typeof error === 'string' ? error : error && error.message;
    if (typeof detail !== 'string' || !detail.trim()) return fallback;
    detail = detail.trim();
    return /[.!?…]$/.test(detail) ? detail : detail + '.';
  }
  function clearFieldError(slot) {
    var alert = slot.querySelector('[data-insp-group-error]');
    if (alert) slot.removeChild(alert);
  }
  function showError(slot, title, action, alert, reason) {
    var caption = slot.closest('[data-insp-control]').querySelector('.form-label');
    var name = (caption && caption.textContent.trim()) || title;
    var message = 'Could not ' + action + ' “' + name + '”. ' + reason;
    if (!alert) {
      clearFieldError(slot);
      alert = document.createElement('p');
      alert.setAttribute('data-insp-group-error', '');
      alert.setAttribute('role', 'alert');
      alert.className = 'alert alert-error';
      slot.appendChild(alert);
    }
    alert.textContent = message;
    alert.hidden = false;
    return message;
  }
  function saveError(slot, title, reason) {
    var save = document.getElementById('lg-section-save');
    var moved = typeof selectedNode === 'function' && selectedNode() !== activeRecord;
    if (save) save.disabled = moved;
    slot.inspectorBlockedSave = moved && save;
    var message = showError(slot, title, 'save', document.getElementById('lg-section-error'),
      reason + (moved ? ' Reselect the part to try again.' : ''));
    // FULL-U4 (sweep B3b): the page alert names this field until the field reads again (collectedField).
    slot.inspectorPageError = message;
    var failure = new Error(message);
    failure.name = 'InspectorSaveError';
    return failure;
  }
  function collectedField(slot) {
    // A canvas read of the same draft is not a correction or a Save retry.
    if (primary && primary.previewError && slot.inspectorPageError === primary.previewError.message) return;
    clearFieldError(slot);
    // FULL-U4 (sweep B3b): once the half-filled field reads (e.g. Show when's condition gets its field), its reason
    // leaves the page alert — never a stale red message over a valid field. Other messages stay.
    if (slot.inspectorPageError) {
      var pageAlert = document.getElementById('lg-section-error');
      if (pageAlert && pageAlert.textContent === slot.inspectorPageError) { pageAlert.textContent = ''; pageAlert.hidden = true; }
      slot.inspectorPageError = null;
    }
    if (slot.inspectorBlockedSave) {
      slot.inspectorBlockedSave.disabled = false;
      slot.inspectorBlockedSave = null;
    }
  }
  function ownedValues(record, paths) {
    var values = Object.create(null);
    paths.forEach(function (path) {
      var value = readPath(record, path);
      values[path] = value === undefined ? undefined : cloneRecord(value);
    });
    return values;
  }
  // Apply only what a successful collector changed. Another control can edit
  // a sibling inside the same owned object between two passes. Arrays are
  // ordered collections and their edits replace the collection as a whole.
  function replayValue(before, after, current) {
    if (JSON.stringify(before) === JSON.stringify(after)) return current;
    if (JSON.stringify(before) === JSON.stringify(current)) return after;
    function objectOrAbsent(value) {
      return value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value));
    }
    if (!objectOrAbsent(before) || !objectOrAbsent(after) || !objectOrAbsent(current)) return after;
    var merged = current || {};
    var keys = new Set(Object.keys(before || {}).concat(Object.keys(after || {})));
    keys.forEach(function (key) {
      var value = replayValue(own(before, key) ? before[key] : undefined,
        own(after, key) ? after[key] : undefined, own(merged, key) ? merged[key] : undefined);
      if (value === undefined) delete merged[key];
      else put(merged, key, value);
    });
    return after === undefined && !Object.keys(merged).length ? undefined : merged;
  }
  function widgetInput(record, paths, accepted) {
    if (!accepted) return record;
    var input = cloneRecord(record);
    paths.forEach(function (path) {
      var current = readPath(input, path);
      var value = replayValue(accepted.before[path], accepted.after[path], current);
      if (value !== current) writePath(input, path, value === undefined ? undefined : cloneRecord(value));
    });
    return input;
  }
  function groupRadioOwner(slot, ctx) {
    var radios = slot.querySelectorAll('input[type="radio"][name]');
    if (!radios.length) return;
    // Keep the names used by the group's selectors, with a separate native
    // radio group from every other slot and the hidden classic inspector.
    var form = slot.inspectorRadioForm;
    if (!form) {
      form = document.createElement('form');
      form.setAttribute('id', 'lg-insp-radios-' + ctx.controlId);
      form.hidden = true;
      slot.appendChild(form);
      slot.inspectorRadioForm = form;
    }
    Array.prototype.forEach.call(radios, function (radio) { radio.setAttribute('form', form.id); });
  }
  var nextGroupSlot = 0;
  function rememberGroupIds(slot) {
    if (slot.inspectorAuthoredIds) return;
    slot.inspectorIdPrefix = 'lg-insp-group-' + (++nextGroupSlot) + '-';
    slot.inspectorAuthoredIds = new Set();
    function remember(container) {
      each(container, '[id]', function (el) { slot.inspectorAuthoredIds.add(el.id); });
      each(container, 'template', function (el) { if (el.content) remember(el.content); });
    }
    remember(slot);
  }
  function scopePickerTargets(slot) {
    // The shared picker resolves its input document-wide. Keep literal group
    // selectors intact and scope generated row IDs and their local references.
    var targets = [];
    each(slot, '[data-dyn-var-target]', function (button) {
      var id = button.getAttribute('data-dyn-var-target');
      if (id && !slot.inspectorAuthoredIds.has(id) && id.indexOf(slot.inspectorIdPrefix) !== 0) targets.push(id);
    });
    if (!targets.length) return;
    var renamed = Object.create(null);
    each(slot, '[id]', function (el) {
      var id = el.id;
      if (!slot.inspectorAuthoredIds.has(id) && targets.some(function (base) { return id === base || id.indexOf(base + '-') === 0; })) {
        renamed[id] = slot.inspectorIdPrefix + id;
        el.setAttribute('id', renamed[id]);
      }
    });
    ['data-dyn-var-target', 'for', 'list', 'aria-labelledby', 'aria-describedby', 'aria-controls'].forEach(function (attr) {
      each(slot, '[' + attr + ']', function (el) {
        var ids = el.getAttribute(attr);
        var scoped = ids.replace(/\\S+/g, function (id) { return renamed[id] || id; });
        if (ids !== scoped) el.setAttribute(attr, scoped);
      });
    });
  }
  // Some groups use a literal target selector when binding their controls.
  // The document-level variable picker resolves the visible field during this
  // activation (dynamic/var-picker.ts:259-268). The island keeps its literal ID.
  root.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-dyn-var-target]');
    var slot = button && button.closest('[data-insp-widget-slot]');
    if (!slot || !slot.inspectorAuthoredIds || slot.closest('[data-insp-entry]') !== panel) return;
    var id = button.getAttribute('data-dyn-var-target');
    if (!slot.inspectorAuthoredIds.has(id)) return;
    var field = Array.prototype.find.call(slot.querySelectorAll('input[id], textarea[id]'), function (el) { return el.id === id; });
    if (!field || document.getElementById(id) === field) return;
    var scoped = slot.inspectorIdPrefix + id;
    field.setAttribute('id', scoped);
    button.setAttribute('data-dyn-var-target', scoped);
    function restore(click) {
      if (click && click !== event) return;
      if (field.id === scoped) field.setAttribute('id', id);
      if (button.getAttribute('data-dyn-var-target') === scoped) button.setAttribute('data-dyn-var-target', id);
      if (document.removeEventListener) document.removeEventListener('click', restore);
    }
    document.addEventListener('click', restore, { once: true });
    // Also restore if a later handler stops the click before it reaches the picker.
    if (typeof setTimeout === 'function') setTimeout(restore, 0);
  });
  function dynGroupWidget(sourceKey, title) {
    var configured = sourceKey === '$config';
    function groupKey(ctx) {
      return configured ? ctx.config && ctx.config.groupKey : sourceKey;
    }
    function group(key) {
      var registry = window.__LG_STUDIO_DYN__;
      return typeof key === 'string' && registry && registry._groups[key];
    }
    // Z1 (review A2 M1, ruling C-15: one control per catalogue row, every row works). config.rows maps a covered
    // catalogue row to the group field that stores the same setting ({ "<control id>": "<selector in the slot>" }).
    // The catalogue row is the one control: the group's own copy stays in the slot (its collect reads it) but is not
    // shown; an edit of the row is written into it before the group collects. The row shows exactly when the group
    // shows that field, and with config.rowNeeds[id] only once the named slot field has a value. The widget's own row
    // maps to its field only to drop the repeated caption.
    function mappedRows(slot, ctx) {
      var rows = configured && ctx.config && ctx.config.rows;
      if (!rows) return [];
      return Object.keys(rows).map(function (id) {
        var source = slot.querySelector(rows[id]);
        if (!source) return null;
        return { id: id, source: source, wrap: source.closest('.form-group') || source.parentNode,
          field: id === ctx.controlId ? null : ctx.covered && ctx.covered[id] };
      }).filter(function (row) { return row && (row.field || row.id === ctx.controlId); });
    }
    function rowsFromSlot(slot, ctx) {
      mappedRows(slot, ctx).forEach(function (row) {
        if (!row.field) {
          var caption = row.wrap.querySelector('label');
          if (caption) caption.hidden = true;
          return;
        }
        row.wrap.setAttribute('data-insp-row-elsewhere', '');
        var needs = ctx.config.rowNeeds && ctx.config.rowNeeds[row.id];
        var needed = needs ? slot.querySelector(needs) : null;
        row.field.hidden = !!row.wrap.hidden || !!(needed && !needed.value);
        var input = row.field.querySelector('select[data-insp-input]');
        row.field.inspectorRowSynced = row.source.value;
        if (input && row.source.tagName === 'SELECT') {
          each(row.source, 'option', function (option) {
            var known = false;
            each(input, 'option', function (mine) { if (mine.value === option.value) known = true; });
            if (known) return;
            var copy = document.createElement('option');
            copy.setAttribute('value', option.value);
            copy.textContent = option.textContent;
            if (option.value === '') copy.setAttribute('data-insp-absent', '');
            if (input.insertBefore && input.firstChild) input.insertBefore(copy, input.firstChild);
            else input.appendChild(copy);
          });
          input.value = row.source.value;
          return;
        }
        var text = '';
        each(row.source, 'option', function (option) { if (option.value === row.source.value) text = option.textContent.trim(); });
        each(row.field, '[data-insp-option]', function (button) {
          button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === text));
        });
      });
    }
    function rowsToSlot(slot, ctx) {
      mappedRows(slot, ctx).forEach(function (row) {
        if (!row.field || row.field.hidden) return;
        // Only an edit of the row itself is written into the group (an edit made in the group's own field stands).
        var input = row.field.querySelector('select[data-insp-input]');
        var value = input ? input.value : null;
        if (!input) {
          var pressed = row.field.querySelector('[data-insp-option][aria-pressed="true"]');
          var label = pressed && pressed.getAttribute('data-insp-option');
          each(row.source, 'option', function (option) { if (label && option.textContent.trim() === label) value = option.value; });
        }
        if (value !== null && value !== row.field.inspectorRowSynced) setColour(row.source, value);
      });
    }
    return {
      title: title,
      populate: function (record, slot, ctx) {
        var key = groupKey(ctx);
        var impl = group(key);
        var drafts = slot.inspectorGroupDrafts || (slot.inspectorGroupDrafts = Object.create(null));
        var session = configured && inputSessions[ctx.controlId];
        var previous = session && drafts[key] && drafts[key].session === session && drafts[key];
        var draft = drafts[key] = { session: session, scratch: null, failure: '', accepted: previous && previous.accepted };
        // The existing Units widget checks this reference before collecting input.
        slot.inspectorGroupDraft = null;
        clearFieldError(slot);
        if (!impl) return;
        if (configured) {
          slot.setAttribute('data-dyn-group', key);
          if (ctx.quoteId !== null) {
            slot.setAttribute('data-quote-id', String(ctx.quoteId));
            slot.setAttribute('data-lg-quote-id', String(ctx.quoteId));
          }
          rememberGroupIds(slot);
          groupRadioOwner(slot, ctx);
        }
        try {
          var scratch = previous && previous.scratch;
          if (scratch) replaceFields(scratch, cloneRecord(record));
          else scratch = cloneRecord(record);
          if (key === 'card_colour') {
            var card = readPath(scratch, 'props.dyn.card_colour') || {};
            setColour(slot.querySelector('#lg-l3-card_colour'), card.colour || '');
            setColour(slot.querySelector('#lg-l3-card_colour_text'), card.text || '');
          }
          impl.populate(scratch, slot);
          if (key === 'highlight') {
            // The shared L3 editor knows only role names. Annotate its V2 table without changing the classic island.
            var table = ctx.covered['part-text/content/highlight-words/highlighted'];
            var colours = slot.querySelector('[data-l3-highlight-colours]');
            function showPicks() {
              var values = JSON.parse(colours.value || '{}');
              var words = JSON.parse(slot.querySelector('[data-l3-highlight-words]').value || '[]');
              var rows = table.querySelectorAll('tbody tr');
              words.forEach(function (word, index) {
                var hex = ownHex(values[word]);
                if (hex && rows[index]) rows[index].children[2].textContent = 'Off theme · ' + hex.toUpperCase();
              });
            }
            if (table && colours) {
              if (!colours.inspectorPicks) {
                slot.addEventListener('change', showPicks);
                colours.inspectorPicks = true;
              }
              showPicks();
            }
          }
          if (configured) {
            scopePickerTargets(slot);
            groupRadioOwner(slot, ctx);
            rowsFromSlot(slot, ctx);
          }
          draft.scratch = slot.inspectorGroupDraft = scratch;
        } catch (error) {
          console.error('Studio group', key, 'populate', error);
          draft.failure = failureReason(error, 'The saved settings could not be read.');
          showError(slot, title || key, 'load', null, draft.failure);
        }
      },
      collect: function (record, slot, ctx) {
        var key = groupKey(ctx);
        var impl = group(key);
        var draft = slot.inspectorGroupDrafts && slot.inspectorGroupDrafts[key];
        var scratch = draft && draft.scratch;
        if (!impl) throw new Error('The editor for this control is unavailable. Reload the section to try again.');
        if (!scratch) throw new Error('The settings did not load. ' + ((draft && draft.failure) || 'Reselect the part to try again.'));
        var paths = configured && data.bindings[ctx.controlId].owns;
        // Some groups skip an already-collected DOM state (l2/units.ts:249-263).
        var input = widgetInput(record, paths, draft.accepted);
        replaceFields(scratch, cloneRecord(input));
        // studio-slots.ts:168-188. Publish only a successful collection.
        if (configured) rowsToSlot(slot, ctx);
        try {
          impl.collect(scratch, slot);
          if (configured) rowsFromSlot(slot, ctx);
          if (configured) draft.accepted = { before: ownedValues(record, paths), after: ownedValues(scratch, paths) };
          replaceFields(record, scratch);
        } catch (error) {
          replaceFields(scratch, cloneRecord(input));
          console.error('Studio group', key, 'collect', error);
          throw error;
        }
      }
    };
  }

  function legacyWidget(owns, fallback, uses) {
    function useFor(ctx) {
      return ctx.config && own(ctx.config, 'use') ? uses.get(ctx.config.use) : fallback;
    }
    function move(slot, use) {
      if (!use) return;
      if (!use.elements || !use.elements.length) {
        if (use === fallback) {
          var first = document.querySelector(use.selector);
          use.elements = first ? [first] : [];
        } else {
          // One selector list deduplicates matches and keeps document order.
          use.elements = use.selector ? document.querySelectorAll(use.selector) : [];
        }
      }
      Array.prototype.forEach.call(use.elements, function (element) {
        if (element.parentNode !== slot) slot.appendChild(element);
      });
    }
    function mirrorAttributes(source, copy, names) {
      names.forEach(function (name) {
        var value = source.getAttribute(name);
        if (value === copy.getAttribute(name)) return;
        if (value === null) copy.removeAttribute(name);
        else copy.setAttribute(name, value);
      });
    }
    function copyFormValue(from, to) {
      var changed = false;
      if (from.tagName === 'INPUT' && from.checked !== to.checked) {
        to.checked = from.checked;
        changed = true;
      }
      if (from.tagName === 'SELECT' && from.multiple) {
        Array.prototype.forEach.call(from.options || [], function (option, i) {
          if (!to.options || !to.options[i] || to.options[i].selected === option.selected) return;
          to.options[i].selected = option.selected;
          changed = true;
        });
      } else if (/^(INPUT|SELECT|TEXTAREA)$/.test(from.tagName) && from.type !== 'file' && to.value !== from.value) {
        to.value = from.value;
        changed = true;
      }
      return changed;
    }
    // A compound editor (e.g. featured makes) builds its own controls and handles
    // clicks by delegation. Keep those originals, IDs and Studio selectors in the
    // slot. The row holds display elements linked directly to their originals.
    function mirrorNodes(nodes, host) {
      var index = 0;
      Array.prototype.forEach.call(nodes, function (child) {
        if (child.nodeType !== 1 && child.nodeType !== 3) return;
        var copy = host.childNodes[index++];
        if (!copy || copy.inspectorLegacyTarget !== child || (child.nodeType === 3 && copy.textContent !== child.textContent)) {
          var tag = /^(INPUT|SELECT|TEXTAREA|OPTION|OPTGROUP|BUTTON|LABEL|P|DIV|UL|OL|LI|TABLE|THEAD|TBODY|TR|TD|TH)$/.test(child.tagName)
            ? child.tagName : 'span';
          var replacement = child.nodeType === 3 ? child.cloneNode(false) : document.createElement(tag);
          if (copy) host.replaceChild(replacement, copy);
          else host.appendChild(replacement);
          copy = replacement;
          copy.inspectorLegacyTarget = child;
        }
        if (child.nodeType === 3) return;
        mirrorAttributes(child, copy, ['class', 'title', 'aria-label', 'aria-pressed', 'role', 'type', 'value', 'label',
          'min', 'max', 'step', 'maxlength', 'placeholder', 'readonly', 'multiple', 'hidden']);
        if (child.tagName === 'BUTTON') copy.type = 'button';
        if (!copy.hasAttribute('aria-label') && child.labels && child.labels[0]) {
          copy.setAttribute('aria-label', child.labels[0].textContent.trim());
        }
        mirrorNodes(child.childNodes, copy);
        copy.disabled = child.disabled;
        copyFormValue(child, copy);
        if (child.tagName === 'OPTION') copy.selected = child.selected;
      });
      while (host.childNodes.length > index) host.removeChild(host.childNodes[index]);
    }
    function mountRows(slot, use, ctx) {
      var selectors = ctx.config && ctx.config.rows;
      if (!selectors) return;
      var ids = Object.keys(ctx.covered);
      if (!ids.length) return;
      function sourcesFor(id) {
        var matches = [];
        if (own(selectors, id) && selectors[id]) Array.prototype.forEach.call(use.elements, function (scope) {
          if (scope.parentNode !== slot) return;
          if (scope.closest(selectors[id]) === scope) matches.push(scope);
          else each(scope, selectors[id], function (match) { matches.push(match); });
        });
        return matches;
      }
      function paint(id) {
        var field = ctx.covered[id];
        // X3: a row mirrors the Studio controls Studio shows. Studio draws some only while their rule is in force
        // (a box's custom check message; a make's "Send as" beside its offer mapping), so the row shows exactly
        // when Studio does — never a disabled row with an excuse.
        var matches = sourcesFor(id).filter(function (el) {
          var hidden = el.closest('[hidden]');
          return !(hidden && hidden.closest('[data-insp-widget-slot]') === slot);
        });
        var source = matches[0];
        availability(field, null);
        field.hidden = !source;
        if (!source) return;
        var input = field.querySelector('[data-insp-input]');
        if (input && matches.length === 1 && /^(INPUT|SELECT|TEXTAREA)$/.test(source.tagName)) {
          // Some catalogue lookups have a text drawing but Studio supplies a
          // select with distinct display names and stored IDs. Keep that picker.
          if (input.tagName !== source.tagName) {
            var picker = document.createElement(source.tagName);
            picker.className = source.tagName === 'SELECT' ? 'form-select' : 'form-input';
            picker.setAttribute('data-insp-input', '');
            picker.setAttribute('aria-label', input.getAttribute('aria-label'));
            input.parentNode.replaceChild(picker, input);
            input = picker;
          }
          mirrorAttributes(source, input, ['type', 'placeholder', 'min', 'max', 'step', 'maxlength', 'readonly', 'multiple']);
          if (source.tagName === 'SELECT') mirrorNodes(source.childNodes, input);
          input.inspectorLegacyTarget = source;
          input.disabled = !!(source.disabled || source.closest('[disabled], [inert]'));
          copyFormValue(source, input);
          return;
        }
        var buttons = field.querySelectorAll('[data-insp-option], [data-insp-action]');
        var choices = source.closest('button, input[type="radio"], option') === source ? matches
          : source.querySelectorAll('button, input[type="radio"], option');
        if (buttons.length && buttons.length === choices.length) {
          Array.prototype.forEach.call(buttons, function (button, index) {
            var choice = choices[index];
            button.inspectorLegacyTarget = choice;
            button.disabled = !!(choice.disabled || choice.closest('[disabled]'));
            var pressed = choice.getAttribute('aria-pressed') === 'true' || choice.checked || choice.selected;
            if (button.hasAttribute('data-insp-option')) button.setAttribute('aria-pressed', String(!!pressed));
          });
          return;
        }
        var body = field.querySelector('[data-insp-widget-slot]') || field.inspectorLegacyBody;
        if (!body) {
          // The Studio editor may be a compound control even when the drawing is a single field.
          var drawn = input || field.querySelector('.lg-insp-chips, .lg-insp-pics, .lg-insp-buttons');
          body = document.createElement('div');
          if (drawn) drawn.parentNode.replaceChild(body, drawn);
          else field.appendChild(body);
          field.inspectorLegacyBody = body;
        }
        // X3: several Studio controls for one row (e.g. "Send as" beside each mapped offer) are drawn one group per
        // owner, captioned with the owner's name (config.captions[id] = { from: owner selector, name: its name node }).
        var caption = ctx.config.captions && ctx.config.captions[id];
        if (caption) {
          var groups = [];
          matches.forEach(function (el) {
            var owner = el.closest(caption.from);
            var group = groups.filter(function (item) { return item.owner === owner; })[0];
            if (!group) groups.push(group = { owner: owner, nodes: [] });
            group.nodes.push(el);
          });
          if (groups.length > 1) {
            while (body.childNodes.length > groups.length) body.removeChild(body.lastChild);
            groups.forEach(function (item, index) {
              var host = body.childNodes[index];
              if (!host || !host.inspectorCaptionGroup) {
                host = document.createElement('div');
                host.inspectorCaptionGroup = true;
                host.className = 'lg-insp-caption-group';
                host.appendChild(document.createElement('span')).className = 'form-help';
                var choices = host.appendChild(document.createElement('div'));
                choices.className = 'studio-segmented lg-insp-chips';
                choices.setAttribute('role', 'group');
                if (body.childNodes[index]) body.replaceChild(host, body.childNodes[index]);
                else body.appendChild(host);
              }
              var name = item.owner && item.owner.querySelector(caption.name);
              host.firstChild.textContent = name ? name.textContent : '';
              mirrorNodes(item.nodes, host.lastChild);
            });
            return;
          }
        }
        mirrorNodes(matches, body);
      }
      function refresh() {
        if (slot.closest('[data-insp-entry]') === panel && inputSessions[ctx.controlId]) ids.forEach(paint);
      }
      function forward(event) {
        // Forward one edit through the owning use before the root sees the catalogue event.
        event.stopPropagation();
        var field = event.target.closest('[data-insp-covered-by]');
        var control = event.target.closest('input, select, textarea, button');
        var target = control && control.inspectorLegacyTarget;
        if (populating || !target || field.hidden || control.disabled || target.disabled || target.closest('[disabled], [inert]') ||
            field.closest('[data-insp-entry]') !== panel || !inputSessions[ctx.controlId] ||
            typeof selectedNode !== 'function' || selectedNode() !== activeRecord ||
            target.closest('[data-insp-widget-slot]') !== slot) return;
        if (event.type === 'click') {
          if (control.tagName !== 'BUTTON') return;
          if (target.tagName === 'OPTION') {
            var select = target.closest('select');
            select.value = target.value;
            changed(select, 'change');
          } else {
            slot.inspectorLegacyRowButton = target;
            try { target.click(); } finally { slot.inspectorLegacyRowButton = null; }
          }
        } else {
          if (target.type === 'file') target.files = control.files;
          else if (!copyFormValue(control, target) && !use.direct && !slot.inspectorLegacyFailure) return;
          changed(target, event.type);
        }
      }
      function changed(target, type) {
        if (use.direct) target.dispatchEvent(new Event(type, { bubbles: true }));
        else {
          // The save function can also be registered as a native Studio listener
          // (collectPhoneFormat). Run it once against the binder's scratch.
          slot.inspectorChanged = target;
          onInput(ctx.controlId);
          refresh();
        }
      }
      ids.forEach(function (id) {
        ['input', 'change', 'click'].forEach(function (type) { ctx.covered[id].addEventListener(type, forward); });
      });
      ['input', 'change', 'click'].forEach(function (type) { slot.addEventListener(type, refresh); });
      // Studio can fill a link picker or a lookup result after populate returns.
      if (typeof MutationObserver === 'function') {
        new MutationObserver(refresh).observe(slot, { subtree: true, childList: true, attributes: true, characterData: true });
      }
      slot.inspectorSyncLegacyRows = refresh;
    }
    function callArgs(args, record, slot, ctx) {
      return args.map(function (arg) {
        if (arg === 'record') return record;
        if (arg === 'slot') return slot;
        if (arg === 'changed') return slot.inspectorChanged;
        if (own(arg, 'config')) return own(ctx.config, arg.config) ? ctx.config[arg.config] : undefined;
        return arg.value;
      });
    }
    function ownedPaths(use, ctx) {
      if (use === fallback) return owns;
      var bound = data.bindings[ctx.controlId].owns;
      if (!owns.length) return bound;
      var paths = new Set();
      bound.forEach(function (path) {
        owns.forEach(function (allowed) {
          if (path === allowed || path.indexOf(allowed + '.') === 0) paths.add(path);
          else if (allowed.indexOf(path + '.') === 0) paths.add(allowed);
        });
      });
      return Array.from(paths);
    }
    function keepDirectParents(node, path, ctx) {
      // A Studio writer can clean up the last leaf's parent or create an empty
      // parent on a no-op. Match the binder's treatment of the loaded shape.
      var original = inputSessions[ctx.controlId].owner.snapshot;
      path = resolveRowPath(original, path, ctx.row);
      if (path === undefined) return;
      var keys = path.split('.');
      function keep(parent, loaded, index) {
        if (index === keys.length - 1) return;
        var key = keys[index];
        var saved = own(loaded, key) ? loaded[key] : undefined;
        if (!own(parent, key)) {
          if (!saved || typeof saved !== 'object') return;
          put(parent, key, Array.isArray(saved) ? [] : {}, loaded);
        }
        var current = parent[key];
        if (!current || typeof current !== 'object') return;
        keep(current, saved, index + 1);
        if (!Array.isArray(current) && !Object.keys(current).length && (!saved || typeof saved !== 'object')) {
          if (saved === undefined) delete parent[key];
          else put(parent, key, saved, loaded);
        }
      }
      keep(node, original, 0);
    }
    function readOwned(scratch, slot, ctx, editing) {
      var use = useFor(ctx);
      if (!use || (use === fallback && !use.elements.length) || (!use.direct && !use.collect)) return null;
      var paths = slot.inspectorLegacyPaths;
      // contract scr-answer-offer-map "edited on the question's own Action tab", L3-39: a direct section use reads the live section, not the part
      if (ctx.owner === 'section' && use.direct) {
        var studio = window.__LG_INSPECTOR__.studio;
        var section = studio && typeof studio.state === 'function' && studio.state();
        return section ? ownedValues(section, paths) : null;
      }
      if (ctx.owner !== 'part' || typeof selectedNode !== 'function') return null;
      var node = selectedNode();
      if (!node || node !== activeRecord) return null;
      if (use.direct) {
        paths.forEach(function (path) {
          if (readPath(node, path) === undefined) keepDirectParents(node, path, ctx);
        });
        var liveValues = ownedValues(node, paths);
        if (!slot.inspectorSyncLegacyRows) return liveValues;
        // A preview-only control can fire after another binding edited a sibling.
        // Only the direct editor's changes since selection belong to this use.
        var loaded = inputSessions[ctx.controlId].state.snapshot;
        var accepted = { before: ownedValues(loaded, paths), after: liveValues };
        if (editing) slot.inspectorLegacyEdits = accepted;
        return ownedValues(widgetInput(scratch, paths, accepted), paths);
      }
      // Studio's collectPhoneFormat writes selectedNode() (ui-section-studio.ts:12693).
      // Keep the original subtrees, including references held by the canvas.
      var incremental = use.save.indexOf('changed') !== -1;
      var input = widgetInput(scratch, paths, slot.inspectorLegacyEdits);
      // A mirrored event already ran this Studio collector with its actual target.
      // Preview, Save and selection flush replay just the accepted edits.
      if (slot.inspectorSyncLegacyRows && !editing && slot.inspectorLegacyEdits && !slot.inspectorLegacyFailure) {
        return ownedValues(input, paths);
      }
      // Repainting the same selection resets the event target. An incremental
      // editor has already accepted those edits and needs a new element to run.
      if (incremental && !slot.inspectorChanged && slot.inspectorLegacyEdits) return ownedValues(input, paths);
      var original = Object.assign(Object.create(null), node);
      var remember = incremental || slot.inspectorSyncLegacyRows;
      var before = remember && ownedValues(scratch, paths);
      try {
        replaceFields(node, cloneRecord(input));
        use.collect.apply(undefined, callArgs(use.save, node, slot, ctx));
        var values = ownedValues(node, paths);
        if (remember) slot.inspectorLegacyEdits = { before: before, after: values };
        return values;
      } finally { replaceFields(node, original); }
    }
    return {
      mount: function (slot, ctx) {
        var use = useFor(ctx);
        move(slot, use);
        if (!use) return;
        slot.inspectorLegacyPaths = ownedPaths(use, ctx);
        if (use.direct) slot.setAttribute('data-insp-direct', '');
        mountRows(slot, use, ctx);
        // selectComponent calls populateInspector before inspectorApi.select.
        // Capture a legacy edit while its controls still show this owner.
        slot.inspectorRememberEdit = function () {
          try {
            // A target handler may already have edited the live node. Replay a
            // changed-element collector against the binder snapshot so all its
            // individual edits survive a subsequent collect or selection flush.
            var fromSnapshot = slot.inspectorCollectFromSnapshot || use.save.indexOf('changed') !== -1;
            var base = fromSnapshot ? inputSessions[ctx.controlId].state.snapshot : activeRecord;
            var values = readOwned(base, slot, widgetContext(ctx.controlId), true);
            if (values) {
              slot.inspectorLegacyValues = values;
              slot.inspectorLegacyFailure = '';
              clearFieldError(slot);
            }
          } catch (error) {
            slot.inspectorLegacyFailure = failureReason(error, 'The edited settings could not be read.');
            showError(slot, ctx.controlId, 'read', null, slot.inspectorLegacyFailure);
          }
        };
      },
      populate: function (record, slot, ctx) {
        var use = useFor(ctx);
        move(slot, use);
        var session = inputSessions[ctx.controlId];
        if ((use === fallback && !slot.inspectorSyncLegacyRows) || slot.inspectorLegacySession !== session) {
          slot.inspectorLegacyEdits = null;
          slot.inspectorLegacyValues = null;
        }
        slot.inspectorLegacySession = session;
        slot.inspectorLegacyFailure = '';
        if (use && use.populate && (use !== fallback || use.elements.length)) {
          use.populate.apply(undefined, callArgs(use.fill, record, slot, ctx));
        }
        if (slot.inspectorSyncLegacyRows) slot.inspectorSyncLegacyRows();
      },
      collect: function (scratch, slot, ctx) {
        if (!useFor(ctx)) throw new Error('The editor for this control is unavailable. Reload the section to try again.');
        var values = readOwned(scratch, slot, ctx);
        if (!values && slot.inspectorLegacyFailure) throw new Error(slot.inspectorLegacyFailure);
        if (values) slot.inspectorLegacyValues = values;
        else if (slot.inspectorLegacyEdits) {
          var paths = slot.inspectorLegacyPaths;
          values = ownedValues(widgetInput(scratch, paths, slot.inspectorLegacyEdits), paths);
        } else values = slot.inspectorLegacyValues;
        if (values) slot.inspectorLegacyPaths.forEach(function (path) { writePath(scratch, path, values[path]); });
        slot.inspectorLegacyFailure = '';
      }
    };
  }
  var inspector = window.__LG_INSPECTOR__;
  inspector.widget = function (id, impl) {
    if (!impl.collect) { widget(id, impl); return; }
    widget(id, {
      mount: function (slot, ctx) {
        Object.defineProperty(ctx, 'changed', { value: null, configurable: true });
        function remember(event) {
          if (populating || slot.closest('[data-insp-entry]') !== panel || event.target.disabled) return;
          slot.inspectorChanged = event.target;
          // Input and change already reach onInput through the inspector root.
          // contract part-address "drag to reorder", L3-12 (dragend) + L1-34 (legacy row button) — combined by the integrator
          if ((event.type === 'click' || event.type === 'dragend') && (slot.hasAttribute('data-insp-direct') || slot.inspectorLegacyRowButton === event.target)) onInput(ctx.controlId);
          // contract scr-answer-offer-map, L3-39: Studio redrew the row during its own change handler, so the root never sees a control; commit from the slot
          if ((event.type === 'input' || event.type === 'change') && slot.hasAttribute('data-insp-direct') && slot.contains && !slot.contains(event.target)) onInput(ctx.controlId);
        }
        if (!slot.inspectorTracksChanges) {
          slot.inspectorTracksChanges = true;
          ['input', 'change', 'click', 'dragend'].forEach(function (type) { slot.addEventListener(type, remember); });
        }
        if (impl.mount) impl.mount(slot, ctx);
      },
      populate: function (record, slot, ctx) {
        slot.inspectorChanged = null;
        Object.defineProperty(ctx, 'changed', { value: null, configurable: true });
        if (impl.populate) impl.populate(record, slot, ctx);
      },
      collect: function (record, slot, ctx) {
        Object.defineProperty(ctx, 'changed', { value: slot.inspectorChanged, configurable: true });
        try { impl.collect(record, slot, ctx); }
        catch (error) {
          // FULL-U4 (sweep B3b): a nested widget (Create account's Show when draws the funnel-screen rule editor) has
          // already named its field and reason; keep that one message ("Could not save “X”. <reason>"), not twice.
          if (error && error.name === 'InspectorSaveError') { slot.inspectorPageError = error.message; throw error; }
          throw saveError(slot, impl.title || ctx.controlId,
            failureReason(error, 'The edited settings could not be read. Check this control and try again.'));
        }
        collectedField(slot);
      }
    });
  };
  // Studio constructs the request inside its Save listener. Collect during this
  // click's capture phase so a failed draft can cancel the click before any write.
  var saveButton = document.getElementById('lg-section-save');
  if (saveButton) {
    var checkedSave;
    saveButton.addEventListener('click', function (event) {
      checkedSave = null;
      var node = inspector.studio && inspector.studio.selected();
      if (!state || !state.touched.size || node !== activeRecord) return;
      try {
        // Report the failed read on this click and collect afresh on retry.
        if (primary.previewError) throw primary.previewError;
        checkedSave = { owner: node, result: collectRecord(node) };
      } catch (error) {
        primary.previewError = null;
        event.stopImmediatePropagation();
        var alert = document.getElementById('lg-section-error');
        if (alert) {
          alert.textContent = error && error.name === 'InspectorSaveError' ? error.message
            : 'Could not save the selected part. ' + failureReason(error, 'Its settings could not be read.');
          alert.hidden = false;
        }
      }
    }, true);
    inspector.collect = function (node) {
      var checked = checkedSave;
      checkedSave = null;
      // Studio disables Save after migration confirmation and before collectSection
      // (ui-section-studio.ts:20735-20746). A cancelled click leaves it enabled.
      if (checked && saveButton.disabled && checked.owner === node) return checked.result;
      return collectRecord(node);
    };
    inspector.select = function (node) {
      checkedSave = null;
      try { select(node); } catch (error) {
        if (!error || error.name !== 'InspectorSaveError') throw error;
      }
    };
  }
  ${registrations.filter(Boolean).join("\n  ")}`;
}
